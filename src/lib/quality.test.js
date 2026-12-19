import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assessQuality, centerPatch, createQualityTracker, predictQuality, qualityFeatures } from './quality.js';

const model = JSON.parse(readFileSync(new URL('./quality-model.json', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('./quality-fixture.json', import.meta.url)));

function rgba({ w, h, rgb }) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[i * 3];
    data[i * 4 + 1] = rgb[i * 3 + 1];
    data[i * 4 + 2] = rgb[i * 3 + 2];
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
}

test('browser features match the Python training features', () => {
  for (const c of fixture) {
    const f = qualityFeatures(rgba(c));
    f.forEach((v, i) => assert.ok(Math.abs(v - c.features[i]) < 1e-4, `${model.features[i]}: ${v} vs ${c.features[i]}`));
  }
});

test('browser model gives the same answer as the trained PyTorch model', () => {
  for (const c of fixture) {
    const img = rgba(c);
    const probs = predictQuality(model, qualityFeatures(img), centerPatch(img, model.patch));
    probs.forEach((p, i) => assert.ok(Math.abs(p - c.probs[i]) < 2e-3, `${model.classes[i]}: ${p} vs ${c.probs[i]}`));
  }
});

test('assessQuality returns a label and per-class scores', () => {
  const q = assessQuality(model, rgba(fixture[0]));
  assert.ok(model.classes.includes(q.label));
  assert.ok(Math.abs(model.classes.reduce((s, c) => s + q[c], 0) - 1) < 1e-6);
  assert.equal(assessQuality(model, { data: new Uint8ClampedArray(4 * 10 * 10), width: 10, height: 10 }), null);
});

test('one blurry reading is not enough to warn', () => {
  const track = createQualityTracker();
  assert.equal(track({ label: 'motion', confidence: 0.9 }), null);
  assert.equal(track({ label: 'sharp', confidence: 0.9 }), null);
  assert.equal(track({ label: 'motion', confidence: 0.9 }), null);
  assert.equal(track({ label: 'motion', confidence: 0.9 }), 'motion');
  assert.equal(track({ label: 'motion', confidence: 0.3 }), 'motion');
  assert.equal(track(null), null);
  assert.equal(track({ label: 'motion', confidence: 0.9 }), null);
});
