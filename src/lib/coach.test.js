import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHintStabilizer, createSpeechPolicy, SHOW_AFTER_MS, SPEAK_AFTER_MS, REPEAT_AFTER_MS } from './coach.js';
import { sharpness, pickBest } from './burst.js';

const back = { check: 'distance', direction: 'back', text: 'Step back' };
const backLittle = { check: 'distance', direction: 'back', text: 'Step back a little' };
const up = { check: 'eyes', direction: 'up', text: 'Tilt the phone up' };
const ok = { direction: 'ok', text: 'Perfect. Hold it' };
const none = { direction: 'noperson', text: 'No person in frame' };

test('a one-frame flicker does not change the shown hint', () => {
  const s = createHintStabilizer();
  assert.equal(s(back, 0), back);
  assert.equal(s(up, 100), back);
  assert.equal(s(back, 200), back);
});

test('a hint that persists replaces the old one', () => {
  const s = createHintStabilizer();
  s(back, 0);
  s(up, 100);
  assert.equal(s(up, 100 + SHOW_AFTER_MS), up);
});

test('same instruction with new wording updates at once', () => {
  const s = createHintStabilizer();
  s(back, 0);
  assert.equal(s(backLittle, 100).text, 'Step back a little');
});

test('"Perfect" and "No person" show immediately', () => {
  const s = createHintStabilizer();
  s(back, 0);
  assert.equal(s(ok, 50), ok);
  assert.equal(s(none, 60), none);
});

test('a hint is spoken once it has lasted, and only once', () => {
  const p = createSpeechPolicy();
  assert.equal(p(back, 0), null);
  assert.equal(p(back, SPEAK_AFTER_MS - 1), null);
  assert.equal(p(back, SPEAK_AFTER_MS), 'Step back');
  assert.equal(p(back, SPEAK_AFTER_MS + 2000), null);
});

test('the same words are not repeated within 3 s', () => {
  const p = createSpeechPolicy();
  p(back, 0);
  p(back, SPEAK_AFTER_MS);
  p(up, 1000);
  p(up, 1000 + SPEAK_AFTER_MS);
  p(back, 1600);
  assert.equal(p(back, 1600 + SPEAK_AFTER_MS), null, 'too soon to repeat');
  assert.equal(p(back, SPEAK_AFTER_MS + REPEAT_AFTER_MS), 'Step back');
});

test('"No person in frame" and waiting states are never spoken', () => {
  const p = createSpeechPolicy();
  p(none, 0);
  assert.equal(p(none, 5000), null);
  const wait = { direction: 'wait', text: 'Hold still…' };
  p(wait, 6000);
  assert.equal(p(wait, 9000), null);
});

function image(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

test('sharpness is higher for an edgy image than a flat or blurred one', () => {
  const sharp = sharpness(image(32, 32, (x, y) => ((x + y) % 2 ? 255 : 0)));
  const soft = sharpness(image(32, 32, (x) => (x / 31) * 255));
  const flat = sharpness(image(32, 32, () => 128));
  assert.ok(sharp > soft && soft >= flat);
  assert.equal(flat, 0);
});

test('best frame: open eyes beat sharpness, then the sharpest wins', () => {
  assert.equal(
    pickBest([
      { sharpness: 900, blink: 0.9 },
      { sharpness: 300, blink: 0.1 },
      { sharpness: 500, blink: 0.2 },
    ]),
    2,
  );
  assert.equal(pickBest([{ sharpness: 1, blink: null }, { sharpness: 2, blink: null }]), 1);
});

test('pickBest prefers a frame the model does not call blurred', () => {
  const blurred = { sharpness: 9, blink: 0.1, quality: { motion: 0.8, defocus: 0.1 } };
  const clean = { sharpness: 3, blink: 0.1, quality: { motion: 0.1, defocus: 0.1 } };
  assert.equal(pickBest([blurred, clean]), 1);
  assert.equal(pickBest([{ ...blurred, blink: 0.9 }, { ...clean, blink: 0.9 }, { sharpness: 1, blink: 0.1 }]), 2);
});
