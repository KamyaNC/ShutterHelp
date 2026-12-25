import { FACE_CAMERA, PLACED_OK, placedChecks } from './placed.js';
const TILT_TOLERANCE = 1.5;
const JOINT_BAND = 0.08;
const JOINT_NAMES = ['shoulders', 'waist', 'knees', 'ankles'];
export const BLINK_CLOSED = 0.5;
const STILL_LIMIT = 0.01;
const FRONTAL_YAW = 0.6;
const POSE_TURN_YAW = 1.0;
const LEAD_SHIFT = 0.07;
const CENTRE_TOLERANCE = 0.06;
const PITCH_LOW = 0.2;
const PITCH_HIGH = 0.52;
const FACE_DARK = 0.15;
const FACE_BRIGHT = 0.78;
const FACE_CLIP = 0.04;
const BACKLIT_SCENE = 0.6;
const BACKLIT_GAP = 0.3;
const BACKLIT_FACE = 0.35;

const WEIGHTS = { level: 0.15, distance: 0.25, crop: 0.05, eyes: 0.25, horizontal: 0.15, angle: 0.05, exposure: 0.1 };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const outside = (v, [lo, hi]) => (v < lo ? v - lo : v > hi ? v - hi : 0);
const near = (err, margin) => clamp01(1 - Math.abs(err) / margin);
const little = (err, small) => (Math.abs(err) < small ? ' a little' : '');

// Hysteresis. Once a check is fine it takes a clearly bigger error to complain about it, and
// once a tip is given "nearly there" counts as there. Without it, measurement jitter at the edge
// of a band says "left", "fine", "right" about a person who has not moved.
const SLACK = {
  level: { ok: 1.5, hint: 0.5 },
  distance: { ok: 0.1, hint: 0.03 },
  span: { ok: 0.05, hint: 0.015 },
  eyes: { ok: 0.03, hint: 0.01 },
  horizontal: { ok: 0.04, hint: 0.015 },
  angle: { ok: 0.04, hint: 0.015 },
};
const slack = (was, id, key = id) => SLACK[key][was?.[id]] ?? 0;
const widen = ([lo, hi], by) => [lo - by, hi + by];

function levelCheck(tilt, was) {
  if (tilt == null) return null;
  const hint =
    Math.abs(tilt) > TILT_TOLERANCE + slack(was, 'level')
      ? tilt > 0
        ? { direction: 'ccw', text: 'Rotate the phone left to level it' }
        : { direction: 'cw', text: 'Rotate the phone right to level it' }
      : null;
  return { id: 'level', closeness: near(tilt, 10), hint };
}

function distanceCheck(f, t, was) {
  if (f.faceH == null) return null;
  const err = outside(Math.log(f.faceH), widen([Math.log(t.faceH[0]), Math.log(t.faceH[1])], slack(was, 'distance')));
  let hint = null;
  if (err < 0) hint = { direction: 'closer', text: err < -0.35 ? 'Step closer' : 'Step a little closer' };
  if (err > 0) hint = { direction: 'back', text: err > 0.35 ? 'Step back' : 'Step back a little' };
  return { id: 'distance', closeness: near(err, 0.4), hint };
}

function cropCheck(f, shot, was) {
  if (!shot.crop || f.cropPos == null) return null;
  const joint = Math.round(f.cropPos);
  const onJoint = joint >= 1 && joint <= 3 && Math.abs(f.cropPos - joint) < JOINT_BAND + (was?.crop === 'ok' ? -0.02 : was?.crop === 'hint' ? 0.02 : 0);
  if (!onJoint) return { id: 'crop', closeness: 1, hint: null };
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

function eyeLineCheck(f, t, was) {
  if (!f.eyes) return null;
  const err = outside(f.eyes.y, widen(t.eyes, slack(was, 'eyes')));
  let hint = null;
  if (err < 0) hint = { direction: 'up', text: `Tilt the phone up${little(err, 0.05)}` };
  if (err > 0) hint = { direction: 'down', text: `Tilt the phone down${little(err, 0.05)}` };
  return { id: 'eyes', closeness: near(err, 0.12), hint };
}

function fullBodyChecks(f, t, was) {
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
    const err = outside(f.span, widen(t.span, slack(was, 'distance', 'span')));
    let hint = null;
    if (err < 0) hint = { direction: 'closer', text: err < -0.15 ? 'Step closer' : 'Step a little closer' };
    if (err > 0) hint = { direction: 'back', text: 'Step back a little' };
    out.push({ id: 'distance', closeness: near(err, 0.3), hint });
  }
  if (f.headTop != null) {
    const err = outside(f.headTop, widen(t.headTop, slack(was, 'eyes')));
    let hint = null;
    if (err < 0) hint = { direction: 'up', text: 'Tilt the phone up: leave room above the head' };
    if (err > 0) hint = { direction: 'down', text: `Tilt the phone down${little(err, 0.05)}` };
    out.push({ id: 'eyes', closeness: near(err, 0.12), hint });
  }
  return out;
}

function horizontalCheck(f, was) {
  if (!f.eyes) return null;
  const turned = f.yaw != null && Math.abs(f.yaw) >= FRONTAL_YAW;
  const target = turned ? 0.5 - LEAD_SHIFT * Math.sign(f.yaw) : 0.5;
  const reach = CENTRE_TOLERANCE + slack(was, 'horizontal');
  let err = outside(f.eyes.x, [target - reach, target + reach]);
  // A head turning slightly must not move the goalposts once it was centred.
  if (was?.horizontal === 'ok' && !outside(f.eyes.x, [0.5 - reach, 0.5 + reach])) err = 0;
  let hint = null;
  if (err > 0) hint = { direction: 'right', text: `Pan right${little(err, 0.06)}` };
  if (err < 0) hint = { direction: 'left', text: `Pan left${little(err, 0.06)}` };
  if (hint && turned) hint.text += ', leave space where they look';
  return { id: 'horizontal', closeness: near(err, 0.15), hint, targetX: target };
}

function angleCheck(f, shot, was) {
  if (f.pitchRatio == null || shot.id === 'full' || shot.id === 'threeQuarter') return null;
  let hint = null;
  const more = slack(was, 'angle');
  if (f.pitchRatio < PITCH_LOW - more) hint = { direction: 'raise', text: 'Raise the phone to eye level' };
  if (f.pitchRatio > PITCH_HIGH + more) hint = { direction: 'lower', text: 'Lower the phone a little' };
  return { id: 'angle', closeness: hint ? 0.4 : 1, hint };
}

function faceDirectionCheck(f) {
  if (!f.hasFace || !Number.isFinite(f.yaw) || Math.abs(f.yaw) < POSE_TURN_YAW) return null;
  return {
    id: 'faceDirection',
    closeness: 0,
    hint: { direction: 'face-camera', text: FACE_CAMERA },
  };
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
export function forSelfie(hint) {
  if (!hint?.text) return hint;
  let text = hint.text;
  for (const [re, to] of SELFIE_WORDING) text = text.replace(re, to);
  return text === hint.text ? hint : { ...hint, text };
}

export function evaluatePortrait({ features: f, shot, orientation, tilt, faceMeter, frame, motion, exposureSettled = true, mode = 'rear', stand, was }) {
  const t = shot[orientation];
  let checks = [
    levelCheck(tilt, was),
    ...(shot.id === 'full' ? fullBodyChecks(f, t, was) : [distanceCheck(f, t, was), cropCheck(f, shot, was), eyeLineCheck(f, t, was)]),
    horizontalCheck(f, was),
    angleCheck(f, shot, was),
    exposureCheck(faceMeter, frame),
  ].filter(Boolean);
  // Handed back as `was` with the next frame.
  const state = Object.fromEntries(checks.map((c) => [c.id, c.hint ? 'hint' : 'ok']));
  if (mode === 'stand') {
    checks = placedChecks(checks, stand);
    const faceDirection = faceDirectionCheck(f);
    if (faceDirection) checks.push(faceDirection);
  }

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

  const eyesOpen = f.blink == null || f.blink < BLINK_CLOSED;
  const still = motion == null || motion < STILL_LIMIT;
  const ready = hints.length === 0 && eyesOpen && still && exposureSettled;

  let primary = hints[0];
  if (!primary) {
    if (!placed) primary = { direction: 'wait', text: 'Show the face or the whole body' };
    else if (!eyesOpen) primary = { direction: 'wait', text: 'Waiting for open eyes' };
    else if (!still) primary = { direction: 'wait', text: 'Hold still…' };
    else if (!exposureSettled) primary = { direction: 'wait', text: 'Setting the light…' };
    else primary = { direction: 'ok', text: mode === 'stand' ? PLACED_OK : 'Perfect. Hold it' };
  }

  const hor = checks.find((c) => c.id === 'horizontal');
  return {
    primary,
    hints,
    state,
    score,
    evDelta,
    ready,
    shotId: shot.id,
    faceLit: Boolean(faceMeter),
    guides: { targetX: hor?.targetX ?? null },
  };
}
