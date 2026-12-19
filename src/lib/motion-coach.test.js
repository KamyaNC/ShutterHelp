import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionCoach, createPanMeter, MOTION_LINES, phaseOf, SAY_GAP_MS, STEADY_MS, subjectEllipse } from './motion-coach.js';

const feed = (meter, perFrameX, perFrameY, frames, t0 = 0) => {
  let r;
  for (let i = 0; i <= frames; i++) r = meter.add(perFrameX, perFrameY, t0 + i * 33);
  return r;
};

test('the pan meter turns frame shifts into widths per second', () => {
  const r = feed(createPanMeter(), 0.015, 0, 40); // 0.015 of the width per 33 ms ≈ 0.45 /s
  assert.ok(Math.abs(r.speed - 0.45) < 0.05, r.speed);
  assert.ok(r.straight > 0.95);
  assert.equal(r.axis, 'horizontal');
});

test('a zig-zag pan is not straight', () => {
  const m = createPanMeter();
  let r;
  for (let i = 0; i < 60; i++) r = m.add(i % 6 < 3 ? 0.015 : -0.015, 0.004, i * 33);
  assert.ok(r.straight < 0.8, r.straight);
});

test('speed bands', () => {
  assert.equal(phaseOf({ speed: 0.01, straight: 1 }), 'still');
  assert.equal(phaseOf({ speed: 0.12, straight: 1 }), 'slow');
  assert.equal(phaseOf({ speed: 0.45, straight: 1 }), 'good');
  assert.equal(phaseOf({ speed: 1.2, straight: 1 }), 'fast');
  assert.equal(phaseOf({ speed: 0.45, straight: 0.5 }), 'jerky');
});

test('greets once, then shoots after a steady, even pan', () => {
  const c = createMotionCoach();
  assert.equal(c({ speed: 0, straight: 0 }, 0).say, MOTION_LINES.start);
  const good = { speed: 0.45, straight: 0.97 };
  assert.equal(c(good, 3000).shoot, false);
  assert.equal(c(good, 3000 + STEADY_MS).shoot, true);
});

test('talks the pan through live: quick word, repeated while it lasts, switches at once', () => {
  const c = createMotionCoach();
  c({ speed: 0, straight: 0 }, 0);
  const fast = { speed: 1.4, straight: 1 };
  let t = 4000; // after the opening line
  c(fast, t);
  assert.ok(MOTION_LINES.fast.includes(c(fast, t + 350).say), 'reacts within a third of a second');
  assert.equal(c(fast, t + 1500).say, null, 'not every frame');
  assert.ok(MOTION_LINES.fast.includes(c(fast, t + 350 + 2100).say), 'repeats while still too fast');
  t += 3000;
  const slow = { speed: 0.12, straight: 1 };
  c(slow, t);
  assert.ok(MOTION_LINES.slow.includes(c(slow, t + 350).say), 'a new problem gets its word straight away');
  const good = { speed: 0.45, straight: 1 };
  c(good, t + 1400);
  assert.equal(c(good, t + 1550).say, MOTION_LINES.good);
});

test('rests after a shot', () => {
  const c = createMotionCoach();
  c({ speed: 0, straight: 0 }, 0);
  c.taken(1000);
  assert.equal(c({ speed: 0.45, straight: 1 }, 2000).shoot, false);
});

test('keeps the person sharp around the face and body', () => {
  const e = subjectEllipse({ x: 0.4, y: 0.2, w: 0.2, h: 0.15 });
  assert.ok(Math.abs(e.cx - 0.5) < 1e-9);
  assert.ok(e.cy > 0.2 && e.ry > 0.3);
  assert.equal(subjectEllipse(null), null);
});

test('selfie and helper get different directions', () => {
  assert.equal(createMotionCoach({ selfie: true })({ speed: 0, straight: 0 }, 0).say, MOTION_LINES.startSelfie);
  assert.match(MOTION_LINES.start, /stay still/);
  assert.match(MOTION_LINES.start, /diagonal/);
});
