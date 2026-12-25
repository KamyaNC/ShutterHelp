import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_MS, bodyView, createPoseCoach, GIVE_UP_MS, HOLD_MS, POSES } from './pose-coach.js';

// A standing person facing the camera, arms down (image coordinates, y grows downward).
function body(over = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const set = (i, x, y) => (lm[i] = { x, y, visibility: 0.95 });
  set(0, 0.5, 0.2); // nose
  set(7, 0.56, 0.2); // left ear (person's left = image right when facing us)
  set(8, 0.44, 0.2);
  set(9, 0.52, 0.24);
  set(10, 0.48, 0.24);
  set(11, 0.6, 0.32); // shoulders
  set(12, 0.4, 0.32);
  set(13, 0.63, 0.45); // elbows
  set(14, 0.37, 0.45);
  set(15, 0.63, 0.57); // wrists
  set(16, 0.37, 0.57);
  set(23, 0.56, 0.6); // hips
  set(24, 0.44, 0.6);
  set(25, 0.56, 0.75); // knees
  set(26, 0.44, 0.75);
  set(27, 0.56, 0.92); // ankles
  set(28, 0.44, 0.92);
  for (const [i, v] of Object.entries(over)) lm[i] = v ? { visibility: 0.95, ...v } : { x: 0, y: 0, visibility: 0 };
  return lm;
}
const pose = (id) => POSES.find((p) => p.id === id);

test('what is in frame decides which poses are offered', () => {
  assert.deepEqual(bodyView(body()), { head: true, shoulders: true, hips: true, legs: true });
  const headAndShoulders = body({ 23: null, 24: null, 25: null, 26: null, 27: null, 28: null });
  const v = bodyView(headAndShoulders);
  assert.equal(v.legs, false);
  assert.deepEqual(POSES.filter((p) => p.needs(v)).map((p) => p.id).sort(), ['chin', 'look', 'turn']);
});

test('arms down matches none of the poses', () => {
  const lm = body();
  for (const p of POSES) assert.equal(p.done(lm, { shoulders: 0.2 }), false, p.id);
});

test('each pose is recognised from the landmarks', () => {
  assert.ok(pose('chin').done(body({ 15: { x: 0.53, y: 0.27 } })));
  assert.ok(pose('hip').done(body({ 15: { x: 0.57, y: 0.58 }, 13: { x: 0.7, y: 0.45 } })));
  assert.ok(pose('turn').done(body({ 11: { x: 0.56, y: 0.32 }, 12: { x: 0.44, y: 0.32 } }), { shoulders: 0.2 }));
  assert.ok(pose('cross').done(body({ 27: { x: 0.47, y: 0.92 }, 28: { x: 0.53, y: 0.92 } })));
  assert.ok(pose('arms').done(body({ 15: { x: 0.42, y: 0.42 }, 16: { x: 0.58, y: 0.42 } })));
  assert.ok(pose('look').done(body({ 0: { x: 0.555, y: 0.2 } })));
});

test('a session: suggest, see it done, hold, then the photo', () => {
  const c = createPoseCoach({ random: () => 0 });
  const say = c.suggest(body(), 0);
  assert.deepEqual(say, [POSES[0].say]);
  assert.equal(c.update(body(), 1000).achieved, false);
  const chin = body({ 15: { x: 0.53, y: 0.27 } });
  assert.equal(c.update(chin, 2000).achieved, false, 'must be held');
  const r = c.update(chin, 2000 + HOLD_MS);
  assert.equal(r.achieved, true);
  assert.match(r.say[0], /hold/i);
});

test('gentle retry, then move on to another pose', () => {
  const c = createPoseCoach({ random: () => 0 });
  c.suggest(body(), 0);
  assert.deepEqual(c.update(body(), ASK_MS).say, [POSES[0].retry]);
  assert.equal(c.update(body(), ASK_MS + 100).say, null);
  const moved = c.update(body(), GIVE_UP_MS);
  assert.match(moved.say[0], /another/);
  assert.notEqual(c.active.pose.id, 'chin');
});

test('poses are not repeated until all have been tried', () => {
  const c = createPoseCoach({ random: () => 0 });
  const seen = new Set();
  for (let i = 0; i < POSES.length; i++) {
    c.suggest(body(), i);
    seen.add(c.active.pose.id);
  }
  assert.equal(seen.size, POSES.length);
});
