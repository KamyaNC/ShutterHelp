export const BURST_FRAMES = 5;
export const BURST_GAP_MS = 80;

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function sharpness({ data, width, height }) {
  if (width < 3 || height < 3) return 0;
  const g = new Float32Array(width * height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = luma(data[p], data[p + 1], data[p + 2]);
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = g[i - 1] + g[i + 1] + g[i - width] + g[i + width] - 4 * g[i];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

const BLURRED = 0.5;

export function pickBest(frames, blinkClosed = 0.5, expression = 'natural') {
  let best = 0;
  let bestKey = null;
  frames.forEach((f, i) => {
    const open = f.blink == null || f.blink < blinkClosed ? 1 : 0;
    const smile = expression === 'smile' ? (f.smile ?? 0) : 0;
    const clean = f.quality ? (f.quality.motion ?? 0) + (f.quality.defocus ?? 0) < BLURRED : 1;
    const key = [open, clean ? 1 : 0, smile, f.sharpness, -(f.blink ?? 0)];
    if (!bestKey || key.some((value, index) => value !== bestKey[index] && value > bestKey[index] && key.slice(0, index).every((prior, priorIndex) => prior === bestKey[priorIndex]))) {
      best = i;
      bestKey = key;
    }
  });
  return best;
}
