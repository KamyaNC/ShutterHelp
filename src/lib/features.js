// Turns MediaPipe face + pose landmarks into the measurements a portrait
// photographer looks at. Pure functions; all positions are fractions of the frame
// (x: 0 = left, y: 0 = top).
//
// Calibration (Unsplash Lite framing study, 110 photos with both face and pose):
//   face height ≈ 0.98 × (shoulder line − eye line)
//   eye line ≈ forehead + 0.32 × face height

// Face-mesh points.
const FM = { forehead: 10, chin: 152, nose: 1, cheekL: 234, cheekR: 454 };
const EYE_PTS = [33, 133, 362, 263];
// Pose points.
const P = { nose: 0, eyeL: 2, eyeR: 5, shoulders: [11, 12], hips: [23, 24], knees: [25, 26], ankles: [27, 28], heels: [29, 30] };

export const FACE_PER_SHOULDER_GAP = 0.98;
export const EYES_BELOW_FOREHEAD = 0.32; // × face height
export const HAIR_ABOVE_FOREHEAD = 0.25; // × face height, top of head above the forehead point
const VIS = 0.5;

const avg = (pts) => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});
const pair = (pose, [a, b]) => {
  const pa = pose[a];
  const pb = pose[b];
  return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, v: Math.min(pa.visibility ?? 0, pb.visibility ?? 0) };
};
const inside = (p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/**
 * Where the bottom frame edge (y = 1) falls on the body chain
 * shoulder 0 → hip 1 → knee 2 → ankle 3. Null when the whole chain is in frame
 * or the edge is above the shoulders.
 */
export function cropPosition(chainY) {
  for (let i = 0; i < chainY.length - 1; i++) {
    const a = chainY[i];
    const b = chainY[i + 1];
    if (b > a && a <= 1 && b >= 1) return i + (1 - a) / (b - a);
  }
  return null;
}

/**
 * @param {object} p
 * @param {Array<{x:number,y:number}>|null} p.face 478-point face mesh, or null
 * @param {Record<string, number>|null} p.blendshapes face blendshape scores by name
 * @param {Array<{x:number,y:number,visibility?:number}>|null} p.pose 33 pose points, or null
 */
export function buildFeatures({ face, blendshapes, pose }) {
  const f = {
    hasFace: false,
    eyes: null,
    faceH: null,
    foreheadY: null,
    chinY: null,
    headTop: null,
    faceBox: null,
    yaw: null,
    pitchRatio: null,
    blink: null,
    shoulderY: null,
    cropPos: null,
    feetInFrame: false,
    feetY: null,
    span: null,
  };

  if (face?.length >= 468) {
    const eyes = avg(EYE_PTS.map((i) => face[i]));
    const forehead = face[FM.forehead];
    const chin = face[FM.chin];
    const nose = face[FM.nose];
    const cl = face[FM.cheekL];
    const cr = face[FM.cheekR];
    const faceH = chin.y - forehead.y;
    let minX = 1;
    let maxX = 0;
    for (const p of face) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
    }
    Object.assign(f, {
      hasFace: true,
      eyes,
      faceH,
      foreheadY: forehead.y,
      chinY: chin.y,
      headTop: forehead.y - HAIR_ABOVE_FOREHEAD * faceH,
      faceBox: { x: minX, y: forehead.y, w: maxX - minX, h: faceH },
      // < 0: the face turns toward the frame's left; > 0: toward the right.
      yaw: (nose.x - (cl.x + cr.x) / 2) / Math.max(1e-6, (cr.x - cl.x) / 2),
      // Nose position between eyes (0) and chin (1); pros: middle 80% is 0.21–0.48.
      pitchRatio: (nose.y - eyes.y) / Math.max(1e-6, chin.y - eyes.y),
    });
    if (blendshapes) {
      f.blink = Math.max(blendshapes.eyeBlinkLeft ?? 0, blendshapes.eyeBlinkRight ?? 0);
    }
  }

  if (pose?.length >= 33) {
    const shoulders = pair(pose, P.shoulders);
    const chain = [shoulders, pair(pose, P.hips), pair(pose, P.knees), pair(pose, P.ankles)];
    if (shoulders.v >= VIS) {
      f.shoulderY = shoulders.y;
      f.cropPos = cropPosition(chain.map((c) => c.y));
    }
    const feet = [pose[P.ankles[0]], pose[P.ankles[1]], pose[P.heels[0]], pose[P.heels[1]]];
    f.feetY = Math.max(...feet.map((p) => p.y));
    f.feetInFrame = P.ankles.every((i) => (pose[i].visibility ?? 0) >= VIS && inside(pose[i]));

    // No usable face (far away or turned): estimate the head from the body.
    if (!f.hasFace) {
      const el = pose[P.eyeL];
      const er = pose[P.eyeR];
      if ((el.visibility ?? 0) >= VIS && (er.visibility ?? 0) >= VIS && shoulders.v >= VIS) {
        const eyes = avg([el, er]);
        const faceH = FACE_PER_SHOULDER_GAP * (shoulders.y - eyes.y);
        if (faceH > 0) {
          const foreheadY = eyes.y - EYES_BELOW_FOREHEAD * faceH;
          Object.assign(f, {
            eyes,
            faceH,
            foreheadY,
            chinY: foreheadY + faceH,
            headTop: foreheadY - HAIR_ABOVE_FOREHEAD * faceH,
          });
        }
      }
    }
  }

  if (f.headTop != null && f.feetY != null) f.span = f.feetY - f.headTop;
  return f;
}

// Fields smoothed between frames so hints do not flicker.
const SMOOTHED = ['faceH', 'foreheadY', 'chinY', 'headTop', 'yaw', 'pitchRatio', 'shoulderY', 'cropPos', 'feetY', 'span'];

/**
 * Exponential smoothing of the numeric features. Resets when a value appears or
 * disappears, so a new subject is not blended with the last one.
 */
export function createSmoother(alpha = 0.45) {
  let prev = null;
  const mix = (a, b) => (a == null || b == null ? b : a + alpha * (b - a));
  return function smooth(next) {
    if (!next) {
      prev = null;
      return null;
    }
    if (!prev) {
      prev = next;
      return next;
    }
    const out = { ...next };
    for (const k of SMOOTHED) out[k] = mix(prev[k], next[k]);
    if (prev.eyes && next.eyes) out.eyes = { x: mix(prev.eyes.x, next.eyes.x), y: mix(prev.eyes.y, next.eyes.y) };
    if (out.headTop != null && out.feetY != null) out.span = out.feetY - out.headTop;
    prev = out;
    return out;
  };
}

/**
 * Subject stillness: how far the eye line moved, as a fraction of the frame, per
 * 100 ms, averaged over the recent history. Keep `history` short (≈ 0.5 s).
 */
export function createMotionMeter(windowMs = 500) {
  const hist = [];
  return function update(eyes, t) {
    if (!eyes) {
      hist.length = 0;
      return null;
    }
    hist.push({ x: eyes.x, y: eyes.y, t });
    while (hist.length > 2 && t - hist[0].t > windowMs) hist.shift();
    if (hist.length < 2) return null;
    let dist = 0;
    for (let i = 1; i < hist.length; i++) dist += Math.hypot(hist[i].x - hist[i - 1].x, hist[i].y - hist[i - 1].y);
    const dt = hist[hist.length - 1].t - hist[0].t;
    return dt > 0 ? (dist / dt) * 100 : null;
  };
}
