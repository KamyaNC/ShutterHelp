import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanTracker, estimateShift, toGray } from './pan-track.js';

function scene(w, h, offsetX = 0, offsetY = 0) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x + offsetX;
      const sy = y + offsetY;
      const v = 128 + 60 * Math.sin(sx * 0.37) * Math.cos(sy * 0.23) + 40 * Math.sin((sx + 2 * sy) * 0.11);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

test('turning the phone right is measured as a pan to the right', () => {
  const a = toGray(scene(160, 90, 0));
  const b = toGray(scene(160, 90, 8));
  const s = estimateShift(a, b);
  assert.ok(s.panX > 0.04 && s.panX < 0.06, `panX ${s.panX}`);
  assert.ok(Math.abs(s.panY) < 0.02, `panY ${s.panY}`);
});

test('tilting down is measured as a positive vertical pan', () => {
  const s = estimateShift(toGray(scene(160, 90, 0, 0)), toGray(scene(160, 90, 0, 6)));
  assert.ok(s.panY > 0.05, `panY ${s.panY}`);
});

test('a still phone reads as no movement', () => {
  const s = estimateShift(toGray(scene(160, 90)), toGray(scene(160, 90)));
  assert.equal(s.panX, 0);
  assert.equal(s.panY, 0);
});

test('a blank wall gives no false movement', () => {
  const flat = { data: new Uint8ClampedArray(160 * 90 * 4).fill(120), width: 160, height: 90 };
  const s = estimateShift(toGray(flat), toGray(flat));
  assert.equal(s.panX, 0);
});

test('the tracker adds up a slow pan over many frames', () => {
  const t = createPanTracker();
  for (let i = 0; i <= 10; i++) t.update(scene(160, 90, i * 4));
  assert.ok(t.pan.x > 0.2 && t.pan.x < 0.3, `x ${t.pan.x}`);
  t.reset();
  assert.equal(t.pan.x, 0);
});

test('the two-level search measures shifts larger than the fine search radius', async () => {
  const { estimateShiftPyramid } = await import('./pan-track.js');
  const W = 128;
  const H = 96;
  const tex = (x, y) => 128 + 60 * Math.sin(x * 0.37) * Math.cos(y * 0.23) + 40 * Math.sin((x + 2 * y) * 0.11);
  const frame = (off) => ({ width: W, height: H, data: Float32Array.from({ length: W * H }, (_, i) => tex((i % W) + off, Math.floor(i / W))) });
  for (const shift of [3, 9, 14]) {
    const r = estimateShiftPyramid(frame(0), frame(shift));
    assert.ok(Math.abs(Math.abs(r.panX) * W - shift) <= 1, `${shift} → ${r.panX * W}`);
  }
});
