// 60 s scenes replayed through the real framing, on-screen stabiliser and spoken coach, the
// way the camera screen chains them, ten times a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePortrait } from './framing.js';
import { createHumanCoach, OPPOSITE_MS, opposite } from './humanize.js';
import { createHintStabilizer } from './coach.js';
import { resolveShot } from './shots.js';
import { gateGuidance } from './person.js';

const SPEAK_MS = 1800;
const LINE_WAY = /\b(left|right|up|down)\b/;

let seed = 1;
const noise = (a) => {
  seed = (seed * 48271) % 2147483647;
  return (seed / 2147483647 - 0.5) * 2 * a;
};
const person = ({ x = 0.5, y = 0.36, h = 0.3, yaw = 0 } = {}) => ({ hasFace: true, eyes: { x, y }, faceH: h, yaw, blink: 0, pitchRatio: 0.35, cropPos: null, faceBox: { x: x - h / 3, y: y - h / 3, w: h / 1.5, h }, feetY: null, span: null, headTop: null });

// scene(t, last) → the features at time t (ms), or null when nobody is there.
function replay(scene, { mode = 'rear', talking = () => false } = {}) {
  seed = 7;
  const stabilize = createHintStabilizer();
  const coach = createHumanCoach();
  let was;
  let endedAt = -Infinity;
  let until = -Infinity;
  const said = [];
  const shown = [];
  for (let t = 0; t <= 60000; t += 100) {
    const f = scene(t, said);
    let g;
    if (f) {
      g = evaluatePortrait({ features: f, shot: resolveShot('headshot', f, 'upright'), orientation: 'upright', tilt: 0, faceMeter: { mean: 0.5, clipHigh: 0 }, frame: null, motion: 0, mode, was });
      was = g.state;
    } else g = gateGuidance(null, { active: false, status: 'ready' });
    const primary = stabilize(g.primary, t);
    if (shown.at(-1)?.direction !== primary.direction) shown.push({ t, direction: primary.direction, text: primary.text });
    if (until <= t && until > -Infinity) endedAt = until;
    if (talking(t)) continue;
    const words = coach(primary, { t, score: g.score ?? 0, busy: t < until, endedAt });
    if (words) {
      said.push({ t, words, direction: primary.direction });
      until = t + SPEAK_MS;
    }
  }
  return { said, shown };
}

const toward = (from, to, start, ms) => (t) => from + (to - from) * Math.max(0, Math.min(1, (t - start) / ms));
const SCENES = {
  'steady error, never fixed': [() => person({ x: 0.68 })],
  'off centre, slowly fixed': [(t) => person({ x: toward(0.72, 0.5, 4000, 20000)(t) + noise(0.008) })],
  'jitter around the edge of the target': [() => person({ x: 0.565 + noise(0.025) })],
  'jitter on both edges': [(t) => person({ x: 0.5 + Math.sin(t / 700) * 0.085 + noise(0.01) })],
  'a measurement that flips left and right': [(t) => person({ x: Math.floor(t / 2000) % 2 ? 0.32 : 0.68 })],
  'head turning about the threshold': [() => person({ x: 0.5 + noise(0.01), yaw: 0.6 + noise(0.08) })],
  'ignored tip, then another need': [(t) => (t < 30000 ? person({ x: 0.7 }) : person({ x: 0.5, h: 0.14 }))],
  'two things wrong, fixed one at a time': [(t) => person({ x: toward(0.7, 0.5, 5000, 6000)(t), h: toward(0.15, 0.3, 22000, 8000)(t) + noise(0.004) })],
  'person leaves and returns': [(t) => (t > 20000 && t < 32000 ? null : person({ x: 0.5 + noise(0.01) }))],
  'overshoots the target': [(t) => person({ x: t < 8000 ? 0.7 : t < 30000 ? 0.3 : 0.5 })],
  'eyes too high then fine': [(t) => person({ y: toward(0.2, 0.36, 8000, 4000)(t) + noise(0.008) })],
  'too close, hovering as they step back': [(t) => person({ h: toward(0.55, 0.36, 3000, 15000)(t) + noise(0.02) })],
  'everything good from the start': [() => person({ x: 0.5 + noise(0.02), y: 0.36 + noise(0.01) })],
  'fast wobble, frame by frame': [() => person({ x: 0.5 + noise(0.14) })],
};

test('no scene nags, repeats itself or says one way and then straight back', () => {
  for (const mode of ['rear', 'selfie', 'stand']) {
    for (const [name, [scene]] of Object.entries(SCENES)) {
      const { said, shown } = replay(scene, { mode });
      const at = `${mode}: ${name}: ${said.map((s) => `${s.t / 1000}s ${s.words}`).join(' | ')}`;
      assert.ok(said.length <= 8, at);
      for (let i = 1; i < said.length; i++) assert.notEqual(said[i].words, said[i - 1].words, at);
      const ways = said.filter((s) => s.direction !== 'ok');
      for (let i = 1; i < ways.length; i++) if (opposite(ways[i].direction, ways[i - 1].direction)) assert.ok(ways[i].t - ways[i - 1].t >= OPPOSITE_MS, at);
      // On screen too: no flip to the opposite instruction and back within a second.
      for (let i = 1; i < shown.length; i++) if (opposite(shown[i].direction, shown[i - 1].direction)) assert.ok(shown[i].t - shown[i - 1].t >= 1000, `${at} shown ${JSON.stringify(shown.slice(0, 8))}`);
    }
  }
});

test('when nothing changes it says little, and it says when the frame is good', () => {
  for (const mode of ['rear', 'selfie']) {
    for (const name of ['steady error, never fixed', 'jitter around the edge of the target', 'everything good from the start']) {
      const { said } = replay(SCENES[name][0], { mode });
      assert.ok(said.length <= 3, `${mode} ${name}: ${said.map((s) => s.words).join(' | ')}`);
    }
    for (const name of ['off centre, slowly fixed', 'two things wrong, fixed one at a time', 'everything good from the start', 'overshoots the target']) {
      const { said } = replay(SCENES[name][0], { mode });
      assert.ok(said.some((s) => s.direction === 'ok'), `${mode} ${name}: ${said.map((s) => s.words).join(' | ')}`);
    }
  }
});

test('an ignored tip is said twice at most, in different words', () => {
  const { said } = replay(SCENES['steady error, never fixed'][0]);
  assert.equal(said.length, 2);
  assert.notEqual(said[0].words, said[1].words);
  for (const s of said) assert.match(s.words, LINE_WAY);
});
