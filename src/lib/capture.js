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

export const QUALITY_CROP = 160;

export function qualityRegion(box, w, h) {
  const cx = (box.x + box.w / 2) * w;
  const cy = (box.y + box.h / 2) * h;
  const side = Math.min(w, h, Math.max(box.w * w, box.h * h) * 1.15);
  if (side < 48) return null;
  const sx = Math.round(Math.max(0, Math.min(w - side, cx - side / 2)));
  const sy = Math.round(Math.max(0, Math.min(h - side, cy - side / 2)));
  return { sx, sy, side: Math.round(side) };
}

export function cropForQuality(source, box, canvas, size = QUALITY_CROP) {
  const w = source.videoWidth ?? source.width;
  const h = source.videoHeight ?? source.height;
  if (!w || !h || !box) return null;
  const r = qualityRegion(box, w, h);
  if (!r) return null;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, r.sx, r.sy, r.side, r.side, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

export async function captureBurst(video, { gain = 1, frames = 5, gapMs = 80, getState, sharpness, pickBest, assess }) {
  const qCanvas = assess ? document.createElement('canvas') : null;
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
    const { faceBox, blink, smile } = getState?.() ?? {};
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
    const qImage = assess && faceBox ? cropForQuality(canvas, faceBox, qCanvas) : null;
    shots.push({
      canvas,
      sharpness: sharpness(cctx.getImageData(0, 0, crop.width, crop.height)),
      blink: blink ?? null,
      smile: smile ?? null,
      quality: qImage ? assess(qImage) : null,
    });
  }
  const picked = pickBest(shots);
  return {
    canvas: shots[picked].canvas,
    picked,
    quality: shots[picked].quality,
    stats: shots.map(({ sharpness: s, blink: b, quality: q }) => ({ sharpness: s, blink: b, quality: q?.label ?? null })),
  };
}
