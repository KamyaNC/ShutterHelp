import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPersonGate, gateGuidance, summarizePeople, MIN_KEYPOINTS } from './person.js';

// A 478-point face mesh centred at (cx, cy); eye corners placed explicitly.
function faceMesh(cx = 0.5, cy = 0.4) {
  const pts = Array.from({ length: 478 }, (_, i) => ({
    x: cx + 0.1 * Math.cos(i),
    y: cy + 0.12 * Math.sin(i),
  }));
  pts[33] = { x: cx - 0.06, y: cy - 0.02 };
  pts[133] = { x: cx - 0.02, y: cy - 0.02 };
  pts[362] = { x: cx + 0.02, y: cy - 0.02 };
  pts[263] = { x: cx + 0.06, y: cy - 0.02 };
  return pts;
}

// 33 pose landmarks spread from `top` to `top + height`; the first `visible` are visible.
function pose(visible, { top = 0.2, height = 0.6 } = {}) {
  return Array.from({ length: 33 }, (_, i) => ({
    x: 0.5,
    y: top + (height * Math.min(i, visible - 1)) / Math.max(1, visible - 1),
    visibility: i < visible ? 0.9 : 0.1,
  }));
}

// What the framing engine returns for a perfectly framed shot.
const perfectRules = {
  primary: { direction: 'ok', text: 'Perfect. Hold it' },
  hints: [],
  score: 0.97,
  evDelta: 0,
  ready: true,
};

test('empty detections are not a person', () => {
  const s = summarizePeople({ faceLandmarks: [] }, { landmarks: [] });
  assert.equal(s.isPerson, false);
  assert.equal(s.face, null);
});

test('a face is a person, with box and eye line', () => {
  const s = summarizePeople({ faceLandmarks: [faceMesh(0.5, 0.4)] }, { landmarks: [] });
  assert.equal(s.isPerson, true);
  assert.ok(Math.abs(s.face.eyes.y - 0.38) < 1e-9);
  assert.ok(Math.abs(s.face.eyes.x - 0.5) < 1e-9);
  assert.ok(s.face.box.w > 0 && s.face.box.h > 0);
});

test('a body needs at least 8 visible keypoints', () => {
  assert.equal(summarizePeople({}, { landmarks: [pose(MIN_KEYPOINTS - 1)] }).isPerson, false);
  assert.equal(summarizePeople({}, { landmarks: [pose(MIN_KEYPOINTS)] }).isPerson, true);
});

test('a tiny body (distant figure or pose hallucinated in scenery) is not a person', () => {
  // 33 visible points, but spanning only 10% of the frame height.
  const s = summarizePeople({}, { landmarks: [pose(33, { top: 0.6, height: 0.1 })] });
  assert.equal(s.keypoints, 33);
  assert.equal(s.isPerson, false);
});

test('keypoints outside the frame do not count', () => {
  const p = pose(33).map((pt) => ({ ...pt, x: 1.4 }));
  assert.equal(summarizePeople({}, { landmarks: [p] }).keypoints, 0);
});

test('gate needs 3 person frames in a row to turn on', () => {
  const gate = createPersonGate();
  assert.equal(gate(true), false);
  assert.equal(gate(true), false);
  assert.equal(gate(true), true);
});

test('a single noisy frame does not turn the gate on or off', () => {
  const gate = createPersonGate();
  assert.equal(gate(true), false);
  assert.equal(gate(false), false); // streak broken
  assert.equal(gate(true), false);
  assert.equal(gate(true), false);
  assert.equal(gate(true), true);
  assert.equal(gate(false), true); // one miss keeps it on
  assert.equal(gate(true), true);
});

test('gate turns off after 3 frames without a person', () => {
  const gate = createPersonGate();
  [1, 2, 3].forEach(() => gate(true));
  gate(false);
  gate(false);
  assert.equal(gate(false), false);
});

test('without a person the coach is off: score 0, no hints, not ready', () => {
  const g = gateGuidance(null, { active: false, status: 'ready' });
  assert.equal(g.score, 0);
  assert.equal(g.evDelta, 0);
  assert.deepEqual(g.hints, []);
  assert.equal(g.ready, false);
  assert.equal(g.person, false);
  assert.equal(g.primary.text, 'No person in frame');
});

test('the coach stays off while the detector loads or fails', () => {
  for (const status of ['idle', 'loading', 'error']) {
    const g = gateGuidance(perfectRules, { active: true, status });
    assert.equal(g.score, 0, status);
    assert.equal(g.ready, false, status);
    assert.equal(g.person, false, status);
  }
});

test('with a person present the guidance passes through', () => {
  const g = gateGuidance(perfectRules, { active: true, status: 'ready' });
  assert.equal(g.score, perfectRules.score);
  assert.equal(g.ready, true);
  assert.equal(g.person, true);
});

test('blendshapes are passed through by name', () => {
  const s = summarizePeople(
    { faceLandmarks: [faceMesh()], faceBlendshapes: [{ categories: [{ categoryName: 'eyeBlinkLeft', score: 0.8 }] }] },
    {},
  );
  assert.equal(s.blendshapes.eyeBlinkLeft, 0.8);
  assert.equal(s.faceLandmarks.length, 478);
});

test('in a group, the chosen face and its body are the subject; the others are listed', () => {
  const faces = { faceLandmarks: [faceMesh(0.2, 0.4), faceMesh(0.6, 0.4)], faceBlendshapes: [
    { categories: [{ categoryName: 'eyeBlinkLeft', score: 0.9 }] },
    { categories: [{ categoryName: 'eyeBlinkLeft', score: 0.1 }] },
  ] };
  const poses = { landmarks: [pose(20), pose(20)] };
  const s = summarizePeople(faces, poses, { faceIndex: 1, poseIndex: 1 });
  assert.equal(s.faceLandmarks, faces.faceLandmarks[1]);
  assert.equal(s.blendshapes.eyeBlinkLeft, 0.1);
  assert.equal(s.pose, poses.landmarks[1]);
  assert.equal(s.faces.length, 2);
  assert.equal(s.faceCount, 2);
  assert.equal(s.subject, 1);
});

test('a hidden subject means no face this frame, even if someone else is visible', () => {
  const s = summarizePeople({ faceLandmarks: [faceMesh(0.2, 0.4)] }, { landmarks: [] }, { faceIndex: null });
  assert.equal(s.face, null);
  assert.equal(s.isPerson, false);
  assert.equal(s.faces.length, 1);
});
