import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorStats, classifyScene, sceneParams, createSceneTracker } from './scene.js';

function image(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

const stats = (o) => ({ r: 0.5, g: 0.5, b: 0.5, luma: 0.5, sat: 0.3, clipHigh: 0, ...o });

test('the face is left out of the scene colour', () => {
  // Grey scene with a pure red face in the middle.
  const img = image(20, 20, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? [255, 0, 0] : [128, 128, 128]));
  const s = colorStats(img, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  assert.ok(Math.abs(s.r - s.b) < 0.01);
  assert.ok(colorStats(img, null).r > colorStats(img, null).b + 0.1);
});

test('scene kinds', () => {
  assert.equal(classifyScene(stats({ luma: 0.08 }), null), 'lowlight');
  assert.equal(classifyScene(stats({ r: 0.6, b: 0.4, luma: 0.45, sat: 0.35 }), null), 'golden');
  assert.equal(classifyScene(stats({ r: 0.4, b: 0.296, luma: 0.3, sat: 0.2 }), null), 'indoor');
  assert.equal(classifyScene(stats({ luma: 0.7 }), { mean: 0.25 }), 'backlit');
  assert.equal(classifyScene(stats({ luma: 0.6 }), null), 'daylight');
  assert.equal(classifyScene(stats({ r: 0.5, b: 0.56, luma: 0.55, sat: 0.1 }), null), 'overcast');
});

test('white balance corrects a blue cast, but only partly', () => {
  const s = stats({ r: 0.4, g: 0.5, b: 0.6 });
  const { wb } = sceneParams('daylight', s);
  assert.ok(wb.r > 1 && wb.b < 1);
  const full = 0.5 / 0.4 / (0.5 / 0.6); // a full gray-world correction ratio
  // 60% of the correction, measured in stops.
  assert.ok(Math.abs(wb.r / wb.b - full ** 0.6) < 0.01, 'corrected 60%, not fully');
});

test('suggested looks and shadow lift follow the scene', () => {
  assert.equal(sceneParams('golden', stats()).look, 'warm');
  assert.equal(sceneParams('lowlight', stats()).look, 'mono');
  assert.equal(sceneParams('daylight', stats()).look, 'natural');
  assert.equal(sceneParams('backlit', stats()).lift, 0.08);
  assert.equal(sceneParams('daylight', stats()).lift, 0.03);
});

test('the scene only changes after a second of agreement', () => {
  const track = createSceneTracker();
  assert.equal(track('indoor', 0), 'indoor');
  assert.equal(track('daylight', 100), 'indoor');
  assert.equal(track('daylight', 600), 'indoor');
  assert.equal(track('indoor', 700), 'indoor');
  assert.equal(track('daylight', 800), 'indoor');
  assert.equal(track('daylight', 1800), 'daylight');
});
