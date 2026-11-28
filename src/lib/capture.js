// Grab a full-resolution JPEG from the live video, applying the software gain if any.
export function captureFrame(video, { gain = 1, quality = 0.92 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (gain !== 1) ctx.filter = `brightness(${gain})`;
  ctx.drawImage(video, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/jpeg', quality);
  });
}

/**
 * Grade the chosen frame with the look's LUT on the CPU (when WebGL2 is unavailable),
 * mirroring a selfie so the photo matches the preview, then encode it.
 */
export function gradeOnCpu(canvas, { lut, size, mirror = false, applyLut, quality = 0.93 }) {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (mirror) {
    ctx.translate(out.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(canvas, 0, 0);
  if (lut) {
    const img = ctx.getImageData(0, 0, out.width, out.height);
    applyLut(img, lut, size);
    ctx.putImageData(img, 0, 0);
  }
  return new Promise((resolve, reject) => {
    out.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/jpeg', quality);
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Burst + best frame. Grabs `frames` full-resolution frames `gapMs` apart, scores
 * each on the face (sharpness) and the blink score at that instant, then encodes
 * returns the best one as a full-resolution canvas (the caller grades and encodes it).
 * `getState()` returns { faceBox, blink } from the live analysis.
 * @returns {Promise<{canvas: HTMLCanvasElement, picked: number, stats: Array<{sharpness:number, blink:number|null}>}>}
 */
export async function captureBurst(video, { gain = 1, frames = 5, gapMs = 80, getState, sharpness, pickBest }) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  const shots = [];
  for (let i = 0; i < frames; i++) {
    if (i) await wait(gapMs);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (gain !== 1) ctx.filter = `brightness(${gain})`;
    ctx.drawImage(video, 0, 0);
    const { faceBox, blink } = getState?.() ?? {};
    // Score sharpness on the face (or the centre), scaled to at most 256 px wide.
    const box = faceBox ?? { x: 0.3, y: 0.2, w: 0.4, h: 0.4 };
    const sx = Math.max(0, Math.round(box.x * w));
    const sy = Math.max(0, Math.round(box.y * h));
    const sw = Math.max(3, Math.min(w - sx, Math.round(box.w * w)));
    const sh = Math.max(3, Math.min(h - sy, Math.round(box.h * h)));
    const scale = Math.min(1, 256 / sw);
    const crop = document.createElement('canvas');
    crop.width = Math.max(3, Math.round(sw * scale));
    crop.height = Math.max(3, Math.round(sh * scale));
    const cctx = crop.getContext('2d', { willReadFrequently: true });
    cctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
    shots.push({ canvas, sharpness: sharpness(cctx.getImageData(0, 0, crop.width, crop.height)), blink: blink ?? null });
  }
  const picked = pickBest(shots);
  return { canvas: shots[picked].canvas, picked, stats: shots.map(({ sharpness: s, blink: b }) => ({ sharpness: s, blink: b })) };
}
