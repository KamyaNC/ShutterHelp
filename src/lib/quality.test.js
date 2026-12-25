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

test('the shipped weights match the layer sizes the model names, and the file stays small', () => {
  const ch = model.channels;
  model.convs.forEach((layer, i) => {
    assert.equal(layer.w.length, ch[i] * ch[i + 1] * 9);
    assert.equal(layer.b.length, ch[i + 1]);
  });
  const pooled = ch.at(-1) * (model.version >= 3 ? 2 : 1);
  assert.equal(model.fc1.w.length, (pooled + model.features.length) * model.hidden);
  assert.equal(model.fc2.w.length, model.hidden * model.classes.length);
  assert.ok(readFileSync(new URL('./quality-model.json', import.meta.url)).length < 900_000);
});

test('version 2 models (averages only, one input plane) still run', () => {
  // One 3x3 convolution that passes the middle pixel through, then two 1x1 layers.
  const tiny = {
    version: 2,
    classes: ['a', 'b'],
    features: ['f'],
    patch: 4,
    channels: [1, 1],
    mean: [0],
    std: [1],
    hidden: 1,
    convs: [{ w: [0, 0, 0, 0, 1, 0, 0, 0, 0], b: [0] }],
    fc1: { w: [1, 0], b: [0] },
    fc2: { w: [1, 0], b: [0, 0] },
  };
  const patch = Float32Array.from({ length: 16 }, (_, i) => i);
  const [a, b] = predictQuality(tiny, [0], patch);
  // Stride 2 reads pixels 0, 2, 8 and 10: their average is 5.
  assert.ok(Math.abs(Math.log(a / b) - 5) < 1e-9);
});
