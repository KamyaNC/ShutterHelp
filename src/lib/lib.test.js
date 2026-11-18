import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFrame } from './analyze.js';
import { evaluate } from './guidance.js';
import { GENRES } from './genres.js';

// Build a frame: bright sky above `horizon`, dark ground below, optional white sun.
function frame({ w = 60, h = 60, horizon = 0.5, sun = null, sky = 180, ground = 40 }) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = y < horizon * h ? sky : ground;
      if (sun && Math.hypot(x - sun.x * w, y - sun.y * h) < 2.5) v = 255;
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

test('finds the horizon row', () => {
  const a = analyzeFrame(frame({ horizon: 0.3 }));
  assert.ok(Math.abs(a.horizon.y - 0.3) < 0.03);
  assert.ok(a.horizon.confidence > 0.9);
});

test('finds the sun centroid', () => {
  const a = analyzeFrame(frame({ sun: { x: 0.8, y: 0.2 } }));
  assert.equal(a.sun.found, true);
  assert.ok(Math.abs(a.sun.x - 0.8) < 0.03);
});

test('gain brightens the measured mean', () => {
  const f = frame({});
  assert.ok(analyzeFrame(f, { gain: 1.5 }).mean > analyzeFrame(f).mean);
});

test('horizon above its line asks to tilt up', () => {
  const g = evaluate({ analysis: analyzeFrame(frame({ horizon: 0.2 })), tilt: 0, genre: GENRES.landscape });
  assert.equal(g.primary.direction, 'up');
});

test('sun right of its line asks to pan right', () => {
  const analysis = analyzeFrame(frame({ horizon: 2 / 3, sun: { x: 0.85, y: 0.3 } }));
  const g = evaluate({ analysis, tilt: 0, genre: GENRES.sunset });
  assert.equal(g.primary.direction, 'right');
});

test('tilt comes first', () => {
  const g = evaluate({ analysis: analyzeFrame(frame({ horizon: 0.2 })), tilt: 5, genre: GENRES.landscape });
  assert.equal(g.primary.direction, 'ccw');
});

test('no horizon means score 0 and a wait hint', () => {
  const g = evaluate({ analysis: analyzeFrame(frame({ sky: 128, ground: 128 })), tilt: null, genre: GENRES.landscape });
  assert.equal(g.primary.direction, 'wait');
  assert.equal(g.score, 0);
});
