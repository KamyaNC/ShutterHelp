import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeatures, cropPosition, createSmoother, createMotionMeter } from './features.js';
import { SHOTS, pickShot, resolveShot } from './shots.js';
import { evaluatePortrait, BLINK_CLOSED, forSelfie } from './framing.js';

// A face mesh: eyes at (cx, eyeY), face height h, head turn `yaw` (−1…1).
function face({ cx = 0.5, eyeY = 0.35, h = 0.21, yaw = 0, pitch = 0.36 } = {}) {
  const forehead = eyeY - 0.32 * h;
  const chin = forehead + h;
  const halfW = 0.38 * h;
  const pts = Array.from({ length: 478 }, () => ({ x: cx, y: eyeY }));
  pts[10] = { x: cx, y: forehead };
  pts[152] = { x: cx, y: chin };
  pts[234] = { x: cx - halfW, y: eyeY + 0.1 * h };
  pts[454] = { x: cx + halfW, y: eyeY + 0.1 * h };
  pts[1] = { x: cx + yaw * halfW, y: eyeY + pitch * (chin - eyeY) };
  pts[33] = { x: cx - 0.3 * halfW * 2, y: eyeY };
  pts[133] = { x: cx - 0.1 * halfW * 2, y: eyeY };
  pts[362] = { x: cx + 0.1 * halfW * 2, y: eyeY };
  pts[263] = { x: cx + 0.3 * halfW * 2, y: eyeY };
  return pts;
}

// 33 pose points with the shoulder/hip/knee/ankle chain at the given heights.
function pose({ shoulder = 0.5, hip = 0.85, knee = 1.2, ankle = 1.55, eyes = null, vis = 0.9 } = {}) {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  const set = (i, y) => (p[i] = { x: 0.5, y, visibility: y <= 1 ? vis : 0.2 });
  [11, 12].forEach((i) => set(i, shoulder));
  [23, 24].forEach((i) => set(i, hip));
  [25, 26].forEach((i) => set(i, knee));
  [27, 28, 29, 30].forEach((i) => set(i, ankle));
  if (eyes != null) [2, 5].forEach((i) => (p[i] = { x: 0.5, y: eyes, visibility: 0.9 }));
  return p;
}

const run = (f, { shot = 'closeup', tilt = 0, faceMeter = { mean: 0.5, clipHigh: 0 }, motion = 0, settled = true, blink } = {}) => {
  const features = buildFeatures({ face: f.face ?? null, blendshapes: blink != null ? { eyeBlinkLeft: blink, eyeBlinkRight: blink } : null, pose: f.pose ?? null });
  return evaluatePortrait({
    features,
    shot: resolveShot(shot, features, 'upright'),
    orientation: 'upright',
    tilt,
    faceMeter,
    frame: { mean: 0.45, clipHigh: 0 },
    motion,
    exposureSettled: settled,
  });
};

test('a well-framed close-up is the decisive moment', () => {
  const g = run({ face: face(), pose: pose({ shoulder: 0.62, hip: 1.15 }) });
  assert.equal(g.primary.direction, 'ok');
  assert.equal(g.ready, true);
  assert.ok(g.score >= 0.85, `score ${g.score}`);
});

test('the phone must be level first', () => {
  const g = run({ face: face({ eyeY: 0.6 }) }, { tilt: 6 });
  assert.equal(g.primary.check, 'level');
  assert.equal(g.primary.direction, 'ccw');
});

test('a small face asks to step closer, a huge face to step back', () => {
  assert.equal(run({ face: face({ h: 0.08 }) }).primary.direction, 'closer');
  assert.equal(run({ face: face({ h: 0.4 }) }).primary.direction, 'back');
  assert.equal(run({ face: face({ h: 0.08 }) }).primary.text, 'Step closer');
  assert.equal(run({ face: face({ h: 0.15 }) }).primary.text, 'Step a little closer');
});

test('eyes too low in the frame → tilt down; too high → tilt up', () => {
  assert.equal(run({ face: face({ eyeY: 0.55 }) }).primary.direction, 'down');
  assert.equal(run({ face: face({ eyeY: 0.18 }) }).primary.direction, 'up');
});

test('a frontal face right of centre → pan right', () => {
  const g = run({ face: face({ cx: 0.68 }) });
  assert.equal(g.primary.direction, 'right');
});

test('a face turned to the left gets space on the left', () => {
  // Centred but looking left: the face should sit right of centre.
  const g = run({ face: face({ cx: 0.5, yaw: -0.9 }) });
  assert.equal(g.primary.direction, 'left');
  assert.match(g.primary.text, /space where they look/);
  assert.ok(g.guides.targetX > 0.5);
});

test('a half-body frame that cuts at the knees asks to move', () => {
  // Bottom edge exactly at the knees (crop position 2.0).
  const g = run({ face: face({ h: 0.17, eyeY: 0.33 }), pose: pose({ shoulder: 0.5, hip: 0.75, knee: 1.0, ankle: 1.3 }) }, { shot: 'half' });
  assert.equal(g.primary.check, 'crop');
  assert.match(g.primary.text, /knees/);
});

test('crop position on the body chain', () => {
  assert.equal(cropPosition([0.5, 0.75, 1.0, 1.3]), 2);
  assert.ok(Math.abs(cropPosition([0.4, 0.8, 1.2, 1.6]) - 1.5) < 1e-9);
  assert.equal(cropPosition([0.2, 0.4, 0.6, 0.8]), null);
});

test('full body with the feet cut asks to include the feet', () => {
  const g = run({ pose: pose({ shoulder: 0.25, hip: 0.55, knee: 0.8, ankle: 1.04, eyes: 0.14 }) }, { shot: 'full' });
  assert.match(g.primary.text, /feet/);
});

test('without a face, the head is estimated from the body', () => {
  const f = buildFeatures({ face: null, blendshapes: null, pose: pose({ shoulder: 0.5, eyes: 0.3 }) });
  assert.ok(Math.abs(f.faceH - 0.98 * 0.2) < 1e-9);
  assert.equal(f.hasFace, false);
});

test('closed eyes block the shutter', () => {
  const g = run({ face: face(), pose: pose({ shoulder: 0.62, hip: 1.15 }) }, { blink: BLINK_CLOSED + 0.2 });
  assert.equal(g.ready, false);
  assert.equal(g.primary.text, 'Waiting for open eyes');
});

test('a moving subject blocks the shutter', () => {
  const g = run({ face: face(), pose: pose({ shoulder: 0.62, hip: 1.15 }) }, { motion: 0.05 });
  assert.equal(g.ready, false);
  assert.equal(g.primary.text, 'Hold still…');
});

test('exposure still changing blocks the shutter', () => {
  const g = run({ face: face(), pose: pose({ shoulder: 0.62, hip: 1.15 }) }, { settled: false });
  assert.equal(g.ready, false);
});

test('a dark face raises exposure; a clipped face lowers it', () => {
  assert.equal(run({ face: face() }, { faceMeter: { mean: 0.1, clipHigh: 0 } }).evDelta, 1);
  assert.equal(run({ face: face() }, { faceMeter: { mean: 0.6, clipHigh: 0.1 } }).evDelta, -1);
  assert.equal(run({ face: face() }, { faceMeter: { mean: 0.5, clipHigh: 0 } }).evDelta, 0);
});

test('Auto picks the shot type nearest the current framing', () => {
  const f = (h) => buildFeatures({ face: face({ h }), blendshapes: null, pose: null });
  assert.equal(pickShot(f(0.28), 'upright').id, 'headshot');
  assert.equal(pickShot(f(0.2), 'upright').id, 'closeup');
  assert.equal(pickShot(f(0.165), 'upright').id, 'half');
  assert.equal(pickShot(f(0.12), 'upright').id, 'threeQuarter');
  const full = buildFeatures({ face: null, blendshapes: null, pose: pose({ shoulder: 0.25, hip: 0.5, knee: 0.7, ankle: 0.92, eyes: 0.15 }) });
  assert.equal(pickShot(full, 'upright').id, 'full');
});

test('every shot type has targets for both orientations', () => {
  for (const s of Object.values(SHOTS)) {
    assert.ok(s.upright && s.wide, s.id);
  }
});

test('smoothing damps a one-frame jump', () => {
  const smooth = createSmoother(0.45);
  smooth({ faceH: 0.2, eyes: { x: 0.5, y: 0.35 } });
  const out = smooth({ faceH: 0.4, eyes: { x: 0.5, y: 0.35 } });
  assert.ok(out.faceH > 0.2 && out.faceH < 0.4);
});

test('motion meter reports eye movement per 100 ms', () => {
  const m = createMotionMeter();
  m({ x: 0.5, y: 0.5 }, 0);
  const v = m({ x: 0.52, y: 0.5 }, 100);
  assert.ok(Math.abs(v - 0.02) < 1e-9);
});

test('well-exposed darker skin is left alone (fairness)', () => {
  // FairFace: Black faces have a median skin brightness of 0.32 and a 10th percentile of 0.18.
  for (const mean of [0.18, 0.22, 0.32]) {
    assert.equal(run({ face: face() }, { faceMeter: { mean, clipHigh: 0 } }).evDelta, 0, `mean ${mean}`);
  }
});

test('a backlit face is brightened even if it is not very dark', () => {
  const features = buildFeatures({ face: face(), blendshapes: null, pose: null });
  const g = evaluatePortrait({
    features,
    shot: SHOTS.closeup,
    orientation: 'upright',
    tilt: 0,
    faceMeter: { mean: 0.3, clipHigh: 0 },
    frame: { mean: 0.75, clipHigh: 0.1 },
    motion: 0,
  });
  assert.equal(g.evDelta, 1);
  assert.match(g.hints.find((h) => h.check === 'exposure').text, /Backlit/);
});

test('selfie wording speaks to the person holding the phone', () => {
  const s = (direction, text) => forSelfie({ check: 'x', direction, text }).text;
  assert.equal(s('closer', 'Step closer'), 'Bring the phone closer');
  assert.equal(s('closer', 'Step a little closer'), 'Bring the phone a little closer');
  assert.equal(s('back', 'Step back'), 'Hold the phone further away');
  assert.equal(s('back', 'Step back a little'), 'Hold the phone a little further away');
  assert.equal(s('right', 'Pan right a little'), 'Move right a little');
  assert.equal(s('left', 'Pan left'), 'Move left');
  assert.equal(s('back', 'The frame cuts at the knees: step back a little'), 'The frame cuts at the knees: hold the phone further away');
  assert.equal(s('down', 'Tilt the phone down a little'), 'Tilt the phone down a little');
});

test('selfie mode rewrites the primary hint; rear mode is unchanged', () => {
  const big = { face: face({ h: 0.5, eyeY: 0.35 }) };
  const features = buildFeatures({ face: big.face, blendshapes: null, pose: null });
  const args = { features, shot: resolveShot('closeup', features, 'upright'), orientation: 'upright', tilt: 0, faceMeter: { mean: 0.5, clipHigh: 0 }, frame: null, motion: 0 };
  assert.match(evaluatePortrait(args).primary.text, /^Step back/);
  assert.match(evaluatePortrait({ ...args, mode: 'selfie' }).primary.text, /further away/);
});
