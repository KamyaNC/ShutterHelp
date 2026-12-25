const FM = { forehead: 10, chin: 152, nose: 1, cheekL: 234, cheekR: 454 };
const EYE_PTS = [33, 133, 362, 263];
const P = { nose: 0, eyeL: 2, eyeR: 5, shoulders: [11, 12], hips: [23, 24], knees: [25, 26], ankles: [27, 28], heels: [29, 30] };

const FACE_PER_SHOULDER_GAP = 0.98;
const EYES_BELOW_FOREHEAD = 0.32;
const HAIR_ABOVE_FOREHEAD = 0.25;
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

export function cropPosition(chainY) {
  for (let i = 0; i < chainY.length - 1; i++) {
    const a = chainY[i];
    const b = chainY[i + 1];
    if (b > a && a <= 1 && b >= 1) return i + (1 - a) / (b - a);
  }
  return null;
}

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
    roll: null,
    pitchRatio: null,
    blink: null,
    smile: null,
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
      yaw: (nose.x - (cl.x + cr.x) / 2) / Math.max(1e-6, (cr.x - cl.x) / 2),
      roll: (Math.atan2(face[263].y - face[33].y, face[263].x - face[33].x) * 180) / Math.PI, // the head to one side, degrees
      pitchRatio: (nose.y - eyes.y) / Math.max(1e-6, chin.y - eyes.y),
    });
    if (blendshapes) {
      f.blink = Math.max(blendshapes.eyeBlinkLeft ?? 0, blendshapes.eyeBlinkRight ?? 0);
      const left = blendshapes.mouthSmileLeft;
      const right = blendshapes.mouthSmileRight;
      if (Number.isFinite(left) && Number.isFinite(right)) f.smile = (left + right) / 2;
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

export function createSmileMeter({ windowMs = 1000, threshold = 0.14, holdMs = 300 } = {}) {
  const samples = [];
  let smilingSince = null;
  return function update(score, t) {
    if (!Number.isFinite(score)) {
      samples.length = 0;
      smilingSince = null;
      return { smiling: false, delta: 0 };
    }
    samples.push({ score, t });
    while (samples.length && t - samples[0].t > windowMs) samples.shift();
    const sorted = samples.map((s) => s.score).sort((a, b) => a - b);
    const baseline = sorted[Math.floor((sorted.length - 1) * 0.2)] ?? score;
    const delta = Math.max(0, score - baseline);
    if (samples.length < 3 || delta < threshold) smilingSince = null;
    else if (smilingSince == null) smilingSince = t;
    return { smiling: smilingSince != null && t - smilingSince >= holdMs, delta };
  };
}

export function createCameraStabilityMeter({ stableMs = 1500, pixelDelta = 16, stillFraction = 0.82, sampleStep = 3 } = {}) {
  let previous = null;
  let stableSince = null;
  let width = 0;
  let height = 0;
  return function update(image, personBox, t) {
    if (!image?.data || !image.width || !image.height) {
      previous = null;
      stableSince = null;
      return false;
    }
    const { data, width: w, height: h } = image;
    if (!previous || width !== w || height !== h) {
      previous = new Uint8ClampedArray(data);
      width = w;
      height = h;
      stableSince = null;
      return false;
    }
    const box = personBox
      ? {
          x0: Math.max(0, Math.floor((personBox.x - personBox.w * 0.12) * w)),
          x1: Math.min(w, Math.ceil((personBox.x + personBox.w * 1.12) * w)),
          y0: Math.max(0, Math.floor((personBox.y - personBox.h * 0.12) * h)),
          y1: Math.min(h, Math.ceil((personBox.y + personBox.h * 1.12) * h)),
        }
      : null;
    let same = 0;
    let total = 0;
    for (let y = 0; y < h; y += sampleStep) {
      for (let x = 0; x < w; x += sampleStep) {
        if (box && x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) continue;
        const i = (y * w + x) * 4;
        const oldLuma = (previous[i] * 3 + previous[i + 1] * 6 + previous[i + 2]) / 10;
        const newLuma = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10;
        if (Math.abs(newLuma - oldLuma) <= pixelDelta) same++;
        total++;
      }
    }
    previous.set(data);
    const fixed = total >= 250 && same / total >= stillFraction;
    if (fixed) {
      if (stableSince == null) stableSince = t;
    } else {
      stableSince = null;
    }
    return stableSince != null && t - stableSince >= stableMs;
  };
}

const SMOOTHED = ['faceH', 'foreheadY', 'chinY', 'headTop', 'yaw', 'pitchRatio', 'shoulderY', 'cropPos', 'feetY', 'span'];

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
