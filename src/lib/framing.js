// Portrait framing engine: what a portrait photographer checks, in the order they
// check it. Returns ONE instruction (the first problem), a 0–1 score and whether
// this is the decisive moment to press the shutter.
//
// Order (Documentation/PORTRAIT_ENGINE_PLAN.md §2):
//   level → distance → body crop → eye line → left/right → camera height → light
//   → moment (eyes open, still, exposure settled)
// Hints are for the photographer holding the phone (back camera).

export const TILT_TOLERANCE = 1.5; // degrees
const JOINT_BAND = 0.08; // never let the frame edge sit this close to a joint
const JOINT_NAMES = ['shoulders', 'waist', 'knees', 'ankles'];
export const BLINK_CLOSED = 0.5; // pros: 90% of faces below 0.62
export const STILL_LIMIT = 0.01; // eye movement per 100 ms, fraction of the frame
const FRONTAL_YAW = 0.6; // |yaw| below this counts as facing the camera
const LEAD_SHIFT = 0.07; // strongly turned face: shift it this far, leaving space in front
const CENTRE_TOLERANCE = 0.06; // pros centre frontal faces at 0.47–0.53
// Camera height from the nose position between eyes and chin (pros, middle 80%: 0.21–0.48).
const PITCH_LOW = 0.2; // below: camera is low, looking up the nose
const PITCH_HIGH = 0.52; // above: camera is high, looking down
// Face exposure must never push one skin tone toward another. Measured skin
// brightness on FairFace (ml: uv run sh-skin-exposure) has a median of 0.32 for
// Black faces and 0.49 for East Asian faces; a 0.28 "too dark" limit would have
// brightened ~40% of Black faces but ~10% of White ones. So "too dark" means truly
// underexposed (below every group's 5th percentile, 0.16) or backlit (face much
// darker than the scene). The trained model (PIQ23) will refine this.
// Values are 0–1 sRGB brightness.
export const FACE_DARK = 0.15;
export const FACE_BRIGHT = 0.78; // above every group's 95th percentile (max 0.73)
const FACE_CLIP = 0.04;
// Backlit = a bright scene (sky, window) behind a face that is much darker. The scene
// must itself be bright, or darker skin in an ordinary room would count as backlit.
const BACKLIT_SCENE = 0.6;
const BACKLIT_GAP = 0.3;
const BACKLIT_FACE = 0.35;

const WEIGHTS = { level: 0.15, distance: 0.25, crop: 0.05, eyes: 0.25, horizontal: 0.15, angle: 0.05, exposure: 0.1 };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
// Signed distance outside a band (0 inside).
const outside = (v, [lo, hi]) => (v < lo ? v - lo : v > hi ? v - hi : 0);
const near = (err, margin) => clamp01(1 - Math.abs(err) / margin);
const little = (err, small) => (Math.abs(err) < small ? ' a little' : '');

function levelCheck(tilt) {
  if (tilt == null) return null;
  const hint =
    Math.abs(tilt) > TILT_TOLERANCE
      ? tilt > 0
        ? { direction: 'ccw', text: 'Rotate the phone left to level it' }
        : { direction: 'cw', text: 'Rotate the phone right to level it' }
      : null;
  return { id: 'level', closeness: near(tilt, 10), hint };
}

function distanceCheck(f, t) {
  if (f.faceH == null) return null;
  // Compare sizes on a log scale: stepping back halves the size, whatever the size.
  const lo = Math.log(t.faceH[0]);
  const hi = Math.log(t.faceH[1]);
  const err = outside(Math.log(f.faceH), [lo, hi]);
  let hint = null;
  if (err < 0) hint = { direction: 'closer', text: err < -0.35 ? 'Step closer' : 'Step a little closer' };
  if (err > 0) hint = { direction: 'back', text: err > 0.35 ? 'Step back' : 'Step back a little' };
  return { id: 'distance', closeness: near(err, 0.4), hint };
}

function cropCheck(f, shot) {
  if (!shot.crop || f.cropPos == null) return null;
  const joint = Math.round(f.cropPos);
  const onJoint = joint >= 1 && joint <= 3 && Math.abs(f.cropPos - joint) < JOINT_BAND;
  if (!onJoint) return { id: 'crop', closeness: 1, hint: null };
  // Move the edge toward the shot's crop band: down the body = step back.
  const goDown = f.cropPos < (shot.crop[0] + shot.crop[1]) / 2;
  return {
    id: 'crop',
    closeness: 0.3,
    hint: {
      direction: goDown ? 'back' : 'closer',
      text: `The frame cuts at the ${JOINT_NAMES[joint]}: ${goDown ? 'step back a little' : 'step a little closer'}`,
    },
  };
}

function eyeLineCheck(f, t) {
  if (!f.eyes) return null;
  const err = outside(f.eyes.y, t.eyes);
  let hint = null;
  // Subject too high in the frame → tilt up, which moves the scene down.
  if (err < 0) hint = { direction: 'up', text: `Tilt the phone up${little(err, 0.05)}` };
  if (err > 0) hint = { direction: 'down', text: `Tilt the phone down${little(err, 0.05)}` };
  return { id: 'eyes', closeness: near(err, 0.12), hint, band: t.eyes };
}

// Full body: feet inside with a margin, figure filling the frame, a little headroom.
function fullBodyChecks(f, t) {
  const out = [];
  if (f.feetY != null) {
    const margin = 1 - f.feetY;
    const cut = !f.feetInFrame || margin < t.feetMargin[0];
    let hint = null;
    if (cut) {
      hint =
        f.span != null && f.span > t.span[1]
          ? { direction: 'back', text: 'Step back to fit the feet in' }
          : { direction: 'down', text: 'Tilt the phone down to include the feet' };
    }
    out.push({ id: 'crop', closeness: cut ? 0.2 : 1, hint });
  }
  if (f.span != null) {
    const err = outside(f.span, t.span);
    let hint = null;
    if (err < 0) hint = { direction: 'closer', text: err < -0.15 ? 'Step closer' : 'Step a little closer' };
    if (err > 0) hint = { direction: 'back', text: 'Step back a little' };
    out.push({ id: 'distance', closeness: near(err, 0.3), hint });
  }
  if (f.headTop != null) {
    const err = outside(f.headTop, t.headTop);
    let hint = null;
    if (err < 0) hint = { direction: 'up', text: 'Tilt the phone up: leave room above the head' };
    if (err > 0) hint = { direction: 'down', text: `Tilt the phone down${little(err, 0.05)}` };
    out.push({ id: 'eyes', closeness: near(err, 0.12), hint, band: null });
  }
  return out;
}

function horizontalCheck(f) {
  if (!f.eyes) return null;
  // A frontal face is centred; a strongly turned face gets space in front of it.
  const turned = f.yaw != null && Math.abs(f.yaw) >= FRONTAL_YAW;
  const target = turned ? 0.5 - LEAD_SHIFT * Math.sign(f.yaw) : 0.5;
  const err = outside(f.eyes.x, [target - CENTRE_TOLERANCE, target + CENTRE_TOLERANCE]);
  let hint = null;
  // Subject right of target → pan right, which moves the subject left in the frame.
  if (err > 0) hint = { direction: 'right', text: `Pan right${little(err, 0.06)}` };
  if (err < 0) hint = { direction: 'left', text: `Pan left${little(err, 0.06)}` };
  if (hint && turned) hint.text += ', leave space where they look';
  return { id: 'horizontal', closeness: near(err, 0.15), hint, targetX: target };
}

function angleCheck(f, shot) {
  if (f.pitchRatio == null || shot.id === 'full' || shot.id === 'threeQuarter') return null;
  let hint = null;
  if (f.pitchRatio < PITCH_LOW) hint = { direction: 'raise', text: 'Raise the phone to eye level' };
  if (f.pitchRatio > PITCH_HIGH) hint = { direction: 'lower', text: 'Lower the phone a little' };
  return { id: 'angle', closeness: hint ? 0.4 : 1, hint };
}

function exposureCheck(faceMeter, frame) {
  if (faceMeter) {
    let evDelta = 0;
    let text = null;
    if (faceMeter.clipHigh > FACE_CLIP || faceMeter.mean > FACE_BRIGHT) {
      evDelta = -1;
      text = 'The face is too bright';
    } else if (
      frame &&
      frame.mean >= BACKLIT_SCENE &&
      faceMeter.mean < BACKLIT_FACE &&
      frame.mean - faceMeter.mean >= BACKLIT_GAP
    ) {
      evDelta = 1;
      text = 'Backlit: brighten the face or turn them to the light';
    } else if (faceMeter.mean < FACE_DARK) {
      evDelta = 1;
      text = 'The face is too dark';
    }
    const err = outside(faceMeter.mean, [FACE_DARK, FACE_BRIGHT]);
    return {
      id: 'exposure',
      closeness: faceMeter.clipHigh > FACE_CLIP ? 0.3 : near(err, 0.2),
      hint: text ? { direction: 'exposure', text } : null,
      evDelta,
    };
  }
  if (!frame) return null;
  const err = outside(frame.mean, [0.3, 0.65]);
  const evDelta = err < 0 ? 1 : err > 0 || frame.clipHigh > 0.2 ? -1 : 0;
  return {
    id: 'exposure',
    closeness: near(err, 0.25),
    hint: evDelta ? { direction: 'exposure', text: evDelta > 0 ? 'Too dark' : 'Too bright' } : null,
    evDelta,
  };
}

/**
 * @param {object} p
 * @param {object} p.features   output of buildFeatures (smoothed)
 * @param {object} p.shot       resolved shot type from shots.js
 * @param {'upright'|'wide'} p.orientation
 * @param {number|null} p.tilt  device roll in degrees
 * @param {object|null} p.faceMeter  measureRegion() over the skin
 * @param {object|null} p.frame analyzeFrame() output (frame mean, clipping)
 * @param {number|null} p.motion eye movement per 100 ms (createMotionMeter)
 * @param {boolean} p.exposureSettled
 */
// Selfie camera: the person in the photo is holding the phone, and the preview is a
// mirror. "Pan right" on the rear camera means the subject should sit further right of
// their own body in the frame, which in a mirror is simply "Move right".
const SELFIE_WORDING = [
  [/^Step a little closer$/, 'Bring the phone a little closer'],
  [/^Step closer$/, 'Bring the phone closer'],
  [/^Step back a little$/, 'Hold the phone a little further away'],
  [/^Step back$/, 'Hold the phone further away'],
  [/^Step back to fit the feet in$/, 'Hold the phone further away to fit your feet in'],
  [/step back a little$/, 'hold the phone further away'],
  [/step a little closer$/, 'bring the phone a little closer'],
  [/^Pan right/, 'Move right'],
  [/^Pan left/, 'Move left'],
  [/, leave space where they look$/, ', leave space where you look'],
  [/turn them to the light$/, 'turn toward the light'],
];

/** Reword one hint for the selfie camera. */
export function forSelfie(hint) {
  if (!hint?.text) return hint;
  let text = hint.text;
  for (const [re, to] of SELFIE_WORDING) text = text.replace(re, to);
  return text === hint.text ? hint : { ...hint, text };
}

export function evaluatePortrait({ features: f, shot, orientation, tilt, faceMeter, frame, motion, exposureSettled = true, mode = 'rear' }) {
  const t = shot[orientation];
  const checks = [
    levelCheck(tilt),
    ...(shot.id === 'full' ? fullBodyChecks(f, t) : [distanceCheck(f, t), cropCheck(f, shot), eyeLineCheck(f, t)]),
    horizontalCheck(f),
    angleCheck(f, shot),
    exposureCheck(faceMeter, frame),
  ].filter(Boolean);

  const word = mode === 'selfie' ? forSelfie : (h) => h;
  const hints = checks.filter((c) => c.hint).map((c) => word({ ...c.hint, check: c.id }));

  let total = 0;
  let weight = 0;
  for (const c of checks) {
    const w = WEIGHTS[c.id] ?? 0;
    total += w * c.closeness;
    weight += w;
  }
  const placed = checks.some((c) => c.id === 'eyes');
  const score = placed && weight > 0 ? total / weight : 0;
  const evDelta = checks.find((c) => c.id === 'exposure')?.evDelta ?? 0;

  // The decisive moment: framing is right AND the person is ready.
  const eyesOpen = f.blink == null || f.blink < BLINK_CLOSED;
  const still = motion == null || motion < STILL_LIMIT;
  const ready = hints.length === 0 && eyesOpen && still && exposureSettled;

  let primary = hints[0];
  if (!primary) {
    if (!placed) primary = { direction: 'wait', text: 'Show the face or the whole body' };
    else if (!eyesOpen) primary = { direction: 'wait', text: 'Waiting for open eyes' };
    else if (!still) primary = { direction: 'wait', text: 'Hold still…' };
    else if (!exposureSettled) primary = { direction: 'wait', text: 'Setting the light…' };
    else primary = { direction: 'ok', text: 'Perfect. Hold it' };
  }

  const eyeCheck = checks.find((c) => c.id === 'eyes');
  const hor = checks.find((c) => c.id === 'horizontal');
  return {
    primary,
    hints,
    score,
    evDelta,
    ready,
    shotId: shot.id,
    guides: { eyeBand: eyeCheck?.band ?? null, targetX: hor?.targetX ?? null },
  };
}
