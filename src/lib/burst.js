// Burst + best frame: at the decisive moment take several frames and keep the one
// a photographer would keep — eyes open first, then the sharpest face.
// Pure functions; the browser side lives in capture.js.

export const BURST_FRAMES = 5;
export const BURST_GAP_MS = 80;

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Sharpness as the variance of the Laplacian (a standard focus measure): blur and
 * motion smear remove fine edges, so the variance drops.
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image RGBA pixels
 */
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

/**
 * @param {Array<{sharpness: number, blink: number|null}>} frames
 * @param {number} blinkClosed blink score at or above which eyes count as closed
 * @returns {number} index of the frame to keep
 */
export function pickBest(frames, blinkClosed = 0.5) {
  let best = 0;
  let bestKey = null;
  frames.forEach((f, i) => {
    const open = f.blink == null || f.blink < blinkClosed ? 1 : 0;
    // Open eyes beat any sharpness; among equals, the sharpest wins, then the less blinky.
    const key = [open, f.sharpness, -(f.blink ?? 0)];
    if (!bestKey || key[0] > bestKey[0] || (key[0] === bestKey[0] && (key[1] > bestKey[1] || (key[1] === bestKey[1] && key[2] > bestKey[2])))) {
      best = i;
      bestKey = key;
    }
  });
  return best;
}
