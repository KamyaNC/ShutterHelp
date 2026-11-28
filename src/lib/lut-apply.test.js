import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLut, identityLut } from './lut-apply.js';
import { buildLut, gradeParams } from './grade.js';

function sample() {
  const values = [0, 17, 64, 128, 200, 255, 90, 33, 250, 5, 140, 77];
  const data = new Uint8ClampedArray(16);
  values.forEach((v, i) => (data[Math.floor(i / 3) * 4 + (i % 3)] = v));
  for (let i = 3; i < 16; i += 4) data[i] = 255;
  return { data, width: 2, height: 2 };
}

test('an identity LUT leaves pixels unchanged', () => {
  const img = sample();
  const before = Array.from(img.data);
  applyLut(img, identityLut(17), 17);
  img.data.forEach((v, i) => assert.ok(Math.abs(v - before[i]) <= 1, `channel ${i}: ${before[i]} → ${v}`));
});

test('a mono LUT makes every pixel grey', () => {
  const img = sample();
  applyLut(img, buildLut(gradeParams({ look: 'mono' }), 33), 33);
  for (let i = 0; i < img.data.length; i += 4) {
    assert.ok(Math.abs(img.data[i] - img.data[i + 1]) <= 1 && Math.abs(img.data[i + 1] - img.data[i + 2]) <= 1);
  }
});
