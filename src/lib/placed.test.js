import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlacement, createSetupCoach, createSteadySensor, placedLines } from './placed.js';
import { evaluatePortrait } from './framing.js';
import { createSpeechPolicy } from './coach.js';
import { resolveShot } from './shots.js';

const run = (sensor, from, to, at) => {
  let r;
  for (let t = from; t <= to; t += 100) r = sensor(at(t), t);
  return r;
};

test('a phone standing still is steady, a hand is not, and no sensor is unknown', () => {
  const stand = (t) => ({ beta: 85 + (t % 200 ? 0.1 : 0), gamma: 1 });
  const hand = (t) => ({ beta: 85 + Math.sin(t / 250) * 0.8, gamma: 1 + Math.cos(t / 310) * 0.7 });
  assert.equal(run(createSteadySensor(), 0, 3000, stand), true);
  assert.equal(run(createSteadySensor(), 0, 3000, hand), false);
  assert.equal(run(createSteadySensor(), 0, 3000, () => null), null);
});

test('a phone standing straight up is not confused by gamma flipping', () => {
  const s = createSteadySensor();
  assert.equal(run(s, 0, 3000, (t) => (t % 200 ? { beta: 90, gamma: 60 } : { beta: 90, gamma: -60 })), true);
});

test('a small knock keeps it steady, picking it up does not', () => {
  const s = createSteadySensor();
  run(s, 0, 3000, () => ({ beta: 85, gamma: 0 }));
  assert.equal(s({ beta: 85.8, gamma: 0 }, 3100), true);
  assert.equal(s({ beta: 80, gamma: 4 }, 3200), false);
});

test('placing, moving and placing again is announced each time', () => {
  const p = createPlacement();
  assert.equal(p({ sensor: false }, 0).phase, 'hand');
  assert.deepEqual(p({ sensor: true }, 100), { phase: 'placed', justPlaced: true });
  assert.deepEqual(p({ sensor: true }, 200), { phase: 'placed', justPlaced: false });
  assert.equal(p({ sensor: false }, 300).phase, 'moving');
  assert.deepEqual(p({ sensor: true }, 3300), { phase: 'placed', justPlaced: true });
});

test('a phone that keeps moving is in a hand again', () => {
  const p = createPlacement();
  p({ sensor: true }, 0);
  p({ sensor: false }, 100);
  assert.equal(p({ sensor: false }, 5300).phase, 'hand');
});

test('without a sensor one changed frame does not end it', () => {
  const p = createPlacement();
  p({ sensor: null, image: true }, 0);
  assert.equal(p({ sensor: null, image: false }, 100).phase, 'placed');
  assert.equal(p({ sensor: null, image: true }, 200).phase, 'placed');
  p({ sensor: null, image: false }, 300);
  assert.equal(p({ sensor: null, image: false }, 2000).phase, 'hand');
});

test('the sensor wins over the picture, and the setting wins over both', () => {
  assert.equal(createPlacement()({ sensor: false, image: true }, 0).phase, 'hand');
  assert.equal(createPlacement()({ sensor: true, setup: 'handheld' }, 0).phase, 'hand');
  const p = createPlacement();
  assert.deepEqual(p({ sensor: null, image: false, setup: 'stand' }, 0), { phase: 'placed', justPlaced: false });
  p({ sensor: false, setup: 'stand' }, 100);
  assert.equal(p({ sensor: false, setup: 'stand' }, 6000).phase, 'placed');
});

const good = (t) => ({
  hasFace: true, eyes: { x: 0.5, y: (t.eyes[0] + t.eyes[1]) / 2 }, faceH: Math.sqrt(t.faceH[0] * t.faceH[1]),
  yaw: 0, pitchRatio: 0.35, blink: 0.1, cropPos: null,
});
const s = resolveShot('closeup', { faceH: 0.3 }, 'upright');
const base = good(s.upright);
const ask = (over, extra = {}) =>
  evaluatePortrait({ features: { ...base, ...over }, shot: s, orientation: 'upright', tilt: 0, faceMeter: null, frame: null, motion: 0, mode: 'stand', ...extra });

test('a placed phone is never told to tilt, pan, rotate, raise or lower', () => {
  for (const full of [false, true]) {
    for (const over of [
      { eyes: { x: 0.5, y: 0.1 } }, { eyes: { x: 0.5, y: 0.8 } }, { eyes: { x: 0.1, y: base.eyes.y } }, { eyes: { x: 0.9, y: base.eyes.y } },
      { faceH: 0.02 }, { faceH: 0.9 }, { pitchRatio: 0.01 }, { pitchRatio: 0.9 }, { cropPos: 2 },
      { eyes: { x: 0.9, y: base.eyes.y }, yaw: 0.8 }, { feetY: 1.2, feetInFrame: false, span: 0.2, headTop: 0.4 }, { feetY: 0.99, feetInFrame: true, span: 1, headTop: -0.1 },
    ]) {
      for (const tilt of [0, 8, -8]) {
        for (const swapSide of [false, true]) {
          const shotUsed = full ? resolveShot('full', {}, 'upright') : s;
          const g = evaluatePortrait({ features: { ...base, ...over }, shot: shotUsed, orientation: 'upright', tilt, faceMeter: null, frame: { mean: 0.9 }, motion: 0, mode: 'stand', stand: { swapSide } });
          for (const h of [g.primary, ...g.hints]) {
            assert.doesNotMatch(h.text, /\b(tilt|pan|rotate|raise|lower the|hold the phone|bring the phone)\b/i, h.text);
            assert.ok(!['up', 'down', 'left', 'right', 'cw', 'ccw'].includes(h.direction), `${h.text}: ${h.direction}`);
          }
        }
      }
    }
  }
});

test('sideways: the person moves their own way, then the phone is suggested instead', () => {
  const right = { eyes: { x: 0.9, y: base.eyes.y } };
  assert.equal(ask(right).primary.text, 'Move to your right');
  assert.equal(ask(right, { stand: { swapSide: true } }).primary.text, 'Please set the phone up more to your left');
  const left = { eyes: { x: 0.42, y: base.eyes.y } };
  assert.equal(ask(left).primary.text, 'Move a little to your left');
  assert.equal(ask(left, { stand: { swapSide: true } }).primary.text, 'Please set the phone up a little to your right');
});

test('height is a setup problem; a small height error is left alone', () => {
  assert.equal(ask({ eyes: { x: 0.5, y: s.upright.eyes[1] + 0.2 } }).primary.text, 'Please set the phone up lower');
  assert.equal(ask({ eyes: { x: 0.5, y: s.upright.eyes[0] - 0.2 } }).primary.text, 'Please set the phone up higher');
  const small = ask({ eyes: { x: 0.5, y: s.upright.eyes[1] + 0.03 } });
  assert.equal(small.hints.length, 0);
  assert.equal(small.ready, true);
  assert.ok(small.score >= 0.85);
});

test('a setup the person leaves alone stops blocking the photo', () => {
  const bad = { eyes: { x: 0.5, y: s.upright.eyes[1] + 0.2 } };
  const g = ask(bad, { stand: { acceptSetup: true } });
  assert.equal(g.hints.length, 0);
  assert.ok(g.ready && g.score >= 0.85);
});

test('setup coach: asks first, accepts after a while, starts over when the phone moves', () => {
  const c = createSetupCoach();
  const setup = [{ direction: 'setup-lower', check: 'eyes' }];
  assert.equal(c.update(setup, 0).acceptSetup, false);
  assert.equal(c.update(setup, 5000).acceptSetup, false);
  assert.equal(c.update(setup, 13000).acceptSetup, true);
  assert.equal(c.update([], 14000).acceptSetup, true);
  c.reset();
  assert.equal(c.update(setup, 15000).acceptSetup, false);
});

test('setup coach: sideways advice swaps to the phone after a while and back', () => {
  const c = createSetupCoach();
  const side = [{ direction: 'move-right', check: 'horizontal' }];
  assert.equal(c.update(side, 0).swapSide, false);
  assert.equal(c.update(side, 7000).swapSide, true);
  assert.equal(c.update(side, 15000).swapSide, false);
  assert.equal(c.update([], 15100).swapSide, false);
});

test('the new wording is spoken even right after the handheld one', () => {
  const speech = createSpeechPolicy();
  const hand = { check: 'eyes', direction: 'down', text: 'Tilt the phone down' };
  speech(hand, 0);
  assert.equal(speech(hand, 600), 'Tilt the phone down');
  const placed = ask({ eyes: { x: 0.5, y: 0.8 } }).primary;
  speech(placed, 700);
  assert.equal(speech(placed, 1300), placed.text);
});

test('every placed line is in the recording list', () => {
  const lines = new Set(placedLines());
  for (const over of [{ eyes: { x: 0.9, y: base.eyes.y } }, { faceH: 0.02 }, { faceH: 0.9 }, { pitchRatio: 0.01 }, { pitchRatio: 0.9 }, { yaw: 1.4 }]) {
    for (const swapSide of [false, true]) for (const h of ask(over, { stand: { swapSide } }).hints) assert.ok(lines.has(h.text), h.text);
  }
  assert.ok(lines.has(ask({}).primary.text), ask({}).primary.text);
});

test('a gentle hand at the same angle is noticed; one knock is not', () => {
  const s = createSteadySensor();
  run(s, 0, 3000, () => ({ beta: 85, gamma: 0 }));
  for (let t = 3100; t <= 3400; t += 100) s({ beta: 85.9, gamma: 0 }, t);
  assert.equal(run(s, 3500, 6000, () => ({ beta: 85, gamma: 0 })), true);
  assert.equal(run(s, 6100, 9000, (t) => ({ beta: 85 + Math.sin(t / 250), gamma: Math.cos(t / 300) * 0.8 })), false);
});

test('while it may be coming to rest, it says so, so nothing is spoken too early', () => {
  const s = createSteadySensor();
  s({ beta: 85, gamma: 0 }, 0);
  assert.equal(s.settling(), false);
  assert.equal(run(s, 100, 600, () => ({ beta: 85, gamma: 0 })), false);
  assert.equal(s.settling(), true);
  run(s, 700, 2000, () => ({ beta: 85, gamma: 0 }));
  assert.equal(s.settling(), false);
  const h = createSteadySensor();
  run(h, 0, 3000, (t) => ({ beta: 85 + Math.sin(t / 250), gamma: Math.cos(t / 300) }));
  assert.equal(h.settling(), false);
});
