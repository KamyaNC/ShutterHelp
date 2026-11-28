import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS, gradeParams, gradePixel, buildLut } from './grade.js';

const COLOUR_LOOKS = ['natural', 'rich', 'warm', 'cool'];
const ALL = LOOKS.map((l) => l.id);

function hue([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

test('looks are the six portrait looks, in order', () => {
  assert.deepEqual(ALL, ['natural', 'rich', 'warm', 'cool', 'mono', 'noir']);
});

test('every look keeps black near black, white near white, and stays in range', () => {
  for (const look of ALL) {
    const p = gradeParams({ look });
    assert.ok(Math.max(...gradePixel([0, 0, 0], p)) <= 0.06, `${look} black`);
    assert.ok(Math.min(...gradePixel([1, 1, 1], p)) >= 0.94, `${look} white`);
    for (const c of [[0.2, 0.9, 0.1], [1, 0, 0], [0, 0, 1], [0.5, 0.5, 0.5]]) {
      for (const v of gradePixel(c, p)) assert.ok(v >= 0 && v <= 1, `${look} range`);
    }
  }
});

test('mono and noir are black and white', () => {
  for (const look of ['mono', 'noir']) {
    const [r, g, b] = gradePixel([0.8, 0.4, 0.2], gradeParams({ look }));
    assert.ok(Math.abs(r - g) < 1e-9 && Math.abs(g - b) < 1e-9, look);
  }
});

test('no colour look shifts skin hue by more than 6 degrees', () => {
  const skin = [0.8, 0.6, 0.5];
  for (const look of COLOUR_LOOKS) {
    const shift = Math.abs(hue(gradePixel(skin, gradeParams({ look }))) - hue(skin));
    assert.ok(shift <= 6, `${look} shifted skin by ${shift.toFixed(1)}°`);
  }
});

test('white balance gains warm a grey', () => {
  const [r, , b] = gradePixel([0.5, 0.5, 0.5], gradeParams({ look: 'natural', wb: { r: 1.1, g: 1, b: 0.9 } }));
  assert.ok(r > b);
});

test('natural keeps mid grey near mid grey', () => {
  for (const v of gradePixel([0.5, 0.5, 0.5], gradeParams({ look: 'natural' }))) assert.ok(Math.abs(v - 0.5) <= 0.05);
});

test('noir is harder than mono', () => {
  const span = (look) => {
    const p = gradeParams({ look });
    return gradePixel([0.7, 0.7, 0.7], p)[0] - gradePixel([0.3, 0.3, 0.3], p)[0];
  };
  assert.ok(span('noir') > span('mono'));
});

test('the LUT is a 33-cube of RGBA and matches gradePixel', () => {
  const p = gradeParams({ look: 'rich' });
  const lut = buildLut(p);
  assert.equal(lut.length, 33 ** 3 * 4);
  const black = gradePixel([0, 0, 0], p).map((v) => Math.round(v * 255));
  assert.deepEqual([lut[0], lut[1], lut[2]], black);
  const last = (33 ** 3 - 1) * 4;
  const white = gradePixel([1, 1, 1], p).map((v) => Math.round(v * 255));
  assert.deepEqual([lut[last], lut[last + 1], lut[last + 2]], white);
});
