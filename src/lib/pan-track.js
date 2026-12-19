export function toGray(img, step = 2) {
  const w = Math.floor(img.width / step);
  const h = Math.floor(img.height / step);
  const out = new Float32Array(w * h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y * step) * img.width + x * step) * 4;
      out[y * w + x] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
  }
  return { data: out, width: w, height: h };
}

function sad(a, b, dx, dy, margin, stride = 1) {
  const { width: w, height: h } = a;
  let sum = 0;
  let n = 0;
  for (let y = margin; y < h - margin; y += stride) {
    const yb = y + dy;
    const row = y * w;
    const rowB = yb * w;
    for (let x = margin; x < w - margin; x += stride) {
      sum += Math.abs(a.data[row + x] - b.data[rowB + x + dx]);
      n++;
    }
  }
  return n ? sum / n : Infinity;
}

export function estimateShift(prev, next, radius = 6, stride = 1) {
  if (!prev || !next || prev.width !== next.width || prev.height !== next.height) return { panX: 0, panY: 0, ok: false };
  const margin = radius + 1;
  const still = sad(prev, next, 0, 0, margin, stride);
  let best = { dx: 0, dy: 0, err: still };
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!dx && !dy) continue;
      const err = sad(prev, next, dx, dy, margin, stride);
      if (err < best.err) best = { dx, dy, err };
    }
  }
  const texture = still > 1.5 || best.err < still * 0.8;
  if (!texture || best.err > still * 0.95) return { panX: 0, panY: 0, ok: still < 4 };
  return { panX: -best.dx / prev.width, panY: -best.dy / prev.height, ok: true };
}

export function createPanTracker() {
  let prev = null;
  let x = 0;
  let y = 0;
  return {
    update(img) {
      const g = toGray(img);
      const s = estimateShift(prev, g);
      prev = g;
      x += s.panX;
      y += s.panY;
      return { x, y, moved: Math.hypot(s.panX, s.panY) };
    },
    reset() {
      prev = null;
      x = 0;
      y = 0;
    },
    get pan() {
      return { x, y };
    },
  };
}

function halve(g) {
  const w = Math.floor(g.width / 2);
  const h = Math.floor(g.height / 2);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.width + 2 * x;
      out[y * w + x] = (g.data[i] + g.data[i + 1] + g.data[i + g.width] + g.data[i + g.width + 1]) / 4;
    }
  }
  return { data: out, width: w, height: h };
}

// Two-level search: a coarse match on a half-size image catches big shifts (slow frame
// rates, fast pans), then a fine match around it keeps the precision of the full size.
export function estimateShiftPyramid(prev, next, { coarseRadius = 8, fineRadius = 2 } = {}) {
  if (!prev || !next || prev.width !== next.width || prev.height !== next.height) return { panX: 0, panY: 0, ok: false };
  const c = estimateShift(halve(prev), halve(next), coarseRadius, 2);
  const cx = Math.round(-c.panX * Math.floor(prev.width / 2)) * 2;
  const cy = Math.round(-c.panY * Math.floor(prev.height / 2)) * 2;
  const margin = Math.max(Math.abs(cx), Math.abs(cy)) + fineRadius + 1;
  if (margin * 2 >= Math.min(prev.width, prev.height)) return { panX: 0, panY: 0, ok: false };
  const still = sad(prev, next, 0, 0, margin);
  let best = { dx: 0, dy: 0, err: still };
  for (let dy = cy - fineRadius; dy <= cy + fineRadius; dy++) {
    for (let dx = cx - fineRadius; dx <= cx + fineRadius; dx++) {
      const err = sad(prev, next, dx, dy, margin);
      if (err < best.err) best = { dx, dy, err };
    }
  }
  const texture = still > 1.5 || best.err < still * 0.8;
  if (!texture || best.err > still * 0.95) return { panX: 0, panY: 0, ok: still < 4 };
  return { panX: -best.dx / prev.width, panY: -best.dy / prev.height, ok: true };
}
