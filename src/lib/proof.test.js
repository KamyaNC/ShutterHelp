import test from 'node:test';
import assert from 'node:assert/strict';
import { burstText, proofRows, shotProof } from './proof.js';
import { evaluatePortrait } from './framing.js';
import { resolveShot } from './shots.js';

test('nothing is claimed when no person was measured', () => {
  assert.equal(shotProof(null), null);
  assert.equal(shotProof({ state: {}, score: 0 }), null);
  assert.deepEqual(proofRows({}), []);
  assert.equal(burstText(), null);
});

test('each row says what was measured, good or not', () => {
  const proof = shotProof({ score: 0.914, state: { level: 'ok', distance: 'hint', exposure: 'ok' } }, { of: 5, eyesOpen: true });
  assert.equal(proof.score, 91);
  const rows = proofRows({ proof, quality: { label: 'sharp', confidence: 0.9 } });
  assert.deepEqual(rows.map((r) => [r.ok, r.text]), [[true, 'Phone held level'], [false, 'Distance could be better'], [true, 'Face well lit'], [true, 'Eyes open'], [true, 'Sharp']]);
  assert.match(burstText(proof), /from 5 pictures/);
});

test('a blurry photo is not called sharp, and a doubtful reading claims nothing', () => {
  const proof = shotProof({ score: 0.9, state: { level: 'ok' } });
  assert.deepEqual(proofRows({ proof, quality: { label: 'motion', confidence: 0.95 } }).at(-1), { ok: false, text: 'A little shaken' });
  assert.equal(proofRows({ proof, quality: { label: 'motion', confidence: 0.3 } }).length, 1);
  assert.equal(burstText(proof), null);
});

test('every check of the framing coach has its own words', () => {
  assert.equal(typeof evaluatePortrait, 'function');
  for (const id of ['level', 'distance', 'crop', 'eyes', 'horizontal', 'angle', 'exposure']) for (const s of ['ok', 'hint']) assert.equal(proofRows({ proof: { state: { [id]: s } } }).length, 1, id);
});

test('the words say no more than was measured', () => {
  const rowsOf = (g, burst) => proofRows({ proof: shotProof(g, burst) }).map((r) => r.text);
  const f = { faceBox: { x: 0.4, y: 0.2, w: 0.2, h: 0.1 }, feetY: 1.1, feetInFrame: false, span: 0.8, headTop: 0.1, eyes: { x: 0.5, y: 0.2 }, hasFace: true };
  const full = evaluatePortrait({ features: f, shot: resolveShot('full', {}, 'upright'), orientation: 'upright', tilt: null, faceMeter: null, frame: { mean: 0.5 } });
  const rows = rowsOf(full);
  assert.ok(rows.includes('Feet cut off'), rows.join());
  assert.ok(rows.includes('Good room above the head'), rows.join());
  assert.ok(rows.includes('Good light in the picture'), rows.join());
  assert.ok(!rows.some((r) => /joint|eyes at|face well/i.test(r)), rows.join());
  assert.match(burstText({ burst: { of: 5, eyesOpen: null } }), /^Picked from 5 pictures: the clearest one\.$/);
  assert.match(burstText({ burst: { of: 5, eyesOpen: true, smile: true } }), /smile/);
});
