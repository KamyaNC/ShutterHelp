import { BLINK_CLOSED } from './framing.js';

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

let gradeWorker;
const grading = new Map();
let gradeId = 0;

function dropGradeWorker() {
  gradeWorker?.terminate();
  gradeWorker = null;
  grading.forEach((job) => job.reject(new Error('grade worker stopped')));
  grading.clear();
}

// Ask the worker. Rejects where that cannot be done, so the caller does the work here.
function ask(message, transfer) {
  if (typeof Worker === 'undefined' || gradeWorker === null) return Promise.reject(new Error('no worker'));
  if (!gradeWorker) {
    gradeWorker = new Worker(new URL('./grade-worker.js', import.meta.url), { type: 'module' });
    gradeWorker.onerror = dropGradeWorker;
    gradeWorker.onmessage = ({ data: { id, value, error } }) => {
      const job = grading.get(id);
      grading.delete(id);
      if (error) job?.reject(new Error(error));
      else job?.resolve(value);
    };
  }
  const id = ++gradeId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(dropGradeWorker, 8000);
    grading.set(id, {
      resolve: (v) => (clearTimeout(timer), resolve(v)),
      reject: (e) => (clearTimeout(timer), reject(e)),
    });
    gradeWorker.postMessage({ id, ...message }, transfer);
  });
}

// Grade and encode in the worker. The source is copied, not handed over: it is still needed
// if the worker fails.
export async function gradeOffThread(source, { lut, size, mirror = false }) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('no worker');
  const image = await createImageBitmap(source);
  return ask({ image, lut, size, mirror }, [image]);
}

// The quality reading of a crop (see cropForQuality), scored in the worker.
export const assessOffThread = (crop) => ask({ score: crop }, []);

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

function scaleForQuality(source, x, y, side, canvas, size, gain = 1) {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (gain !== 1) ctx.filter = `brightness(${gain})`;
  ctx.drawImage(source, x, y, side, side, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

export function cropForQuality(source, box, canvas, size = QUALITY_CROP) {
  const w = source.videoWidth ?? source.width;
  const h = source.videoHeight ?? source.height;
  if (!w || !h || !box) return null;
  const r = qualityRegion(box, w, h);
  if (!r) return null;
  return scaleForQuality(source, r.sx, r.sy, r.side, canvas, size);
}

const scoreCanvas = (w, h, gain) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (gain !== 1) ctx.filter = `brightness(${gain})`;
  return ctx;
};

// A frame kept off the main thread's memory: nothing is read back until it is scored or saved.
// Where bitmaps are missing or fail, a plain canvas holds the frame instead.
async function grabFrame(video) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(video);
    } catch {
      // fall through
    }
  }
  const c = document.createElement('canvas');
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return c;
}

// Only the wanted part of a frame, so scoring never reads back the whole picture.
async function cutOut(frame, x, y, w, h) {
  if (typeof createImageBitmap === 'function') {
    try {
      return { image: await createImageBitmap(frame, x, y, w, h), x: 0, y: 0 };
    } catch {
      // fall through
    }
  }
  return { image: frame, x, y };
}

export async function captureBurst(video, { gain = 1, frames = 5, gapMs = 80, getState, sharpness, pickBest, assess, isLive = () => true }) {
  const qCanvas = assess ? document.createElement('canvas') : null;
  const w = video.videoWidth;
  const h = video.videoHeight;
  const shots = [];
  const grabbed = [];
  try {
    for (let i = 0; i < frames; i++) {
      if (i) await wait(gapMs);
      if (i && !isLive()) break; // the camera is turning: what comes next is another picture
      const frame = await grabFrame(video);
      grabbed.push(frame);
      const { faceBox, blink, smile } = getState?.() ?? {};
      const box = faceBox ?? { x: 0.3, y: 0.2, w: 0.4, h: 0.4 };
      const sx = Math.max(0, Math.round(box.x * w));
      const sy = Math.max(0, Math.round(box.y * h));
      const sw = Math.max(3, Math.min(w - sx, Math.round(box.w * w)));
      const sh = Math.max(3, Math.min(h - sy, Math.round(box.h * h)));
      const scale = Math.min(1, 256 / sw);
      const cw = Math.max(3, Math.round(sw * scale));
      const ch = Math.max(3, Math.round(sh * scale));
      const cut = await cutOut(frame, sx, sy, sw, sh);
      const cctx = scoreCanvas(cw, ch, gain);
      cctx.drawImage(cut.image, cut.x, cut.y, sw, sh, 0, 0, cw, ch);
      if (cut.image !== frame) cut.image.close?.();
      let qImage = null;
      const region = assess && faceBox ? qualityRegion(faceBox, w, h) : null;
      if (region) {
        const q = await cutOut(frame, region.sx, region.sy, region.side, region.side);
        qImage = scaleForQuality(q.image, q.x, q.y, region.side, qCanvas, QUALITY_CROP, gain);
        if (q.image !== frame) q.image.close?.();
      }
      // Scored while the next frames are taken; all are waited for before the pick.
      shots.push({
        sharpness: sharpness(cctx.getImageData(0, 0, cw, ch)),
        blink: blink ?? null,
        smile: smile ?? null,
        quality: qImage ? assess(qImage) : null,
      });
    }
    await Promise.all(shots.map(async (s) => (s.quality = await s.quality)));
    const picked = pickBest(shots);
    // Exposure the camera could not give is added to the one frame that is kept.
    let canvas = grabbed[picked];
    if (gain !== 1) {
      const ctx = scoreCanvas(w, h, gain);
      ctx.drawImage(canvas, 0, 0);
      canvas = ctx.canvas;
    }
    grabbed.forEach((f) => f !== canvas && f.close?.());
    return { canvas, quality: shots[picked].quality, burst: { of: shots.length, eyesOpen: shots[picked].blink == null ? null : shots[picked].blink < BLINK_CLOSED } };
  } catch (e) {
    grabbed.forEach((f) => f.close?.());
    throw e;
  }
}
