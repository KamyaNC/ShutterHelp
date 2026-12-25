import test from 'node:test';
import assert from 'node:assert/strict';
import { burstSize, createShakeMeter } from './shake.js';

test('a still phone is not shaking once calm for a moment', () => {
  const m = createShakeMeter();
  let r;
  for (let t = 0; t <= 600; t += 20) r = m({ alpha: 0.5, beta: 1, gamma: 0.8 }, t);
  assert.equal(r.shaking, false);
  assert.ok(r.rms < 2);
});

test('a hand shake is reported and clears only after it calms down', () => {
  const m = createShakeMeter();
  for (let t = 0; t <= 400; t += 20) m({ alpha: 1, beta: 1, gamma: 1 }, t);
  let r = m({ alpha: 12, beta: -9, gamma: 6 }, 420);
  for (let t = 440; t <= 600; t += 20) r = m({ alpha: 12, beta: -9, gamma: 6 }, t);
  assert.equal(r.shaking, true);
  for (let t = 620; t <= 1000; t += 20) r = m({ alpha: 0.5, beta: 0.5, gamma: 0.5 }, t);
  assert.equal(r.shaking, true, 'calm must last before it counts');
  for (let t = 1020; t <= 1400; t += 20) r = m({ alpha: 0.5, beta: 0.5, gamma: 0.5 }, t);
  assert.equal(r.shaking, false);
});

test('missing gyro data gives no reading', () => {
  const m = createShakeMeter();
  assert.equal(m(null, 0), null);
  assert.equal(m({ alpha: null, beta: 1, gamma: 1 }, 0), null);
});

test('the burst is longer when shaking or dark', () => {
  assert.equal(burstSize({}), 5);
  assert.equal(burstSize({ shaking: true }), 8);
  assert.equal(burstSize({ dark: true }), 8);
});
