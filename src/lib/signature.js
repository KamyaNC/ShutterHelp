// Appearance signature: how to recognise "our" person again in a crowd, on the phone,
// without a face-recognition model (the good ones are research-only licensed).
// It combines what a photographer would use to spot someone: hair colour, skin tone,
// the colours of their clothes just below the face, and the proportions of the face.
// Pure functions over a small ImageData. Nothing is stored; it lives for the session.

const HUE_BINS = 8;
const SAT_BINS = 3;
const GREY_BINS = 4;
const BINS = HUE_BINS * SAT_BINS + GREY_BINS;
// The aligned face template is the strongest cue when the face is visible; clothes
// next (they are often out of frame up close); hair and skin help; proportions least.
const WEIGHTS = { face: 0.4, clothes: 0.3, hair: 0.1, skin: 0.05, shape: 0.15 };
const T = 16; // face template is T × T

/** Where to look for hair, skin and clothes, relative to a face box (fractions of the frame). */
export function regionsFor(b) {
  return {
    hair: { x: b.x + 0.1 * b.w, y: b.y - 0.3 * b.h, w: 0.8 * b.w, h: 0.32 * b.h },
    skin: { x: b.x + 0.2 * b.w, y: b.y + 0.45 * b.h, w: 0.6 * b.w, h: 0.25 * b.h },
    clothes: { x: b.x - 0.5 * b.w, y: b.y + 1.35 * b.h, w: 2 * b.w, h: 1.0 * b.h },
  };
}

// Hue × saturation histogram, with separate bins for greys, blacks and whites.
function regionHist(image, r) {
  const { data, width: W, height: H } = image;
  const x0 = Math.max(0, Math.floor(r.x * W));
  const y0 = Math.max(0, Math.floor(r.y * H));
  const x1 = Math.min(W, Math.ceil((r.x + r.w) * W));
  const y1 = Math.min(H, Math.ceil((r.y + r.h) * H));
  const inside = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const full = Math.max(1, r.w * W * r.h * H);
  if (inside < 12 || inside / full < 0.6) return null; // mostly out of frame: unknown
  const h = new Float32Array(BINS);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      const rr = data[i] / 255;
      const gg = data[i + 1] / 255;
      const bb = data[i + 2] / 255;
      const max = Math.max(rr, gg, bb);
      const min = Math.min(rr, gg, bb);
      const s = max > 0 ? (max - min) / max : 0;
      if (s < 0.2 || max < 0.15) {
        h[HUE_BINS * SAT_BINS + Math.min(GREY_BINS - 1, Math.floor(max * GREY_BINS))]++;
        continue;
      }
      let hue;
      const d = max - min;
      if (max === rr) hue = ((gg - bb) / d + 6) % 6;
      else if (max === gg) hue = (bb - rr) / d + 2;
      else hue = (rr - gg) / d + 4;
      const hb = Math.min(HUE_BINS - 1, Math.floor((hue / 6) * HUE_BINS));
      const sb = s < 0.45 ? 0 : s < 0.7 ? 1 : 2;
      h[hb * SAT_BINS + sb]++;
    }
  }
  for (let k = 0; k < BINS; k++) h[k] /= inside;
  return h;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Face proportions from the 478-point mesh, in units of the distance between the eyes.
function faceShape(lm) {
  if (!lm || lm.length < 455) return null;
  const eyes = dist(lm[33], lm[263]);
  if (eyes < 1e-4) return null;
  return [
    dist(lm[10], lm[152]) / eyes, // face height
    dist(lm[234], lm[454]) / eyes, // jaw width
    dist(lm[168], lm[1]) / eyes, // nose length
    dist(lm[61], lm[291]) / eyes, // mouth width
    dist(lm[33], lm[133]) / eyes, // eye width
    dist(lm[1], lm[152]) / eyes, // nose to chin
  ];
}

function lumaAt(image, x, y) {
  const { data, width: W, height: H } = image;
  const x0 = Math.max(0, Math.min(W - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(H - 1, Math.floor(y)));
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const l = (xx, yy) => {
    const i = (yy * W + xx) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const top = l(x0, y0) + (l(x1, y0) - l(x0, y0)) * fx;
  const bot = l(x0, y1) + (l(x1, y1) - l(x0, y1)) * fx;
  return top + (bot - top) * fy;
}

/**
 * The face, straightened and scaled by the eyes (outer corners 33 and 263), sampled
 * T × T from brows to chin and normalised for brightness and contrast. Comparing two
 * of these tells faces apart regardless of where they stand, how big, or head tilt.
 */
export function faceTemplate(image, lm) {
  if (!lm?.[33] || !lm?.[263]) return null;
  const { width: W, height: H } = image;
  const lx = lm[33].x * W;
  const ly = lm[33].y * H;
  const rx = lm[263].x * W;
  const ry = lm[263].y * H;
  const d = Math.hypot(rx - lx, ry - ly);
  if (d < 4) return null; // too small to say anything
  const ux = (rx - lx) / d;
  const uy = (ry - ly) / d;
  const cx = (lx + rx) / 2;
  const cy = (ly + ry) / 2;
  const t = new Float32Array(T * T);
  let mean = 0;
  for (let j = 0; j < T; j++) {
    const v = -0.6 + (2.4 * j) / (T - 1);
    for (let i = 0; i < T; i++) {
      const u = -1 + (2 * i) / (T - 1);
      const val = lumaAt(image, cx + d * (u * ux - v * uy), cy + d * (u * uy + v * ux));
      t[j * T + i] = val;
      mean += val;
    }
  }
  mean /= T * T;
  let norm = 0;
  for (let k = 0; k < t.length; k++) {
    t[k] -= mean;
    norm += t[k] * t[k];
  }
  norm = Math.sqrt(norm);
  if (norm < 1e-6) return null;
  for (let k = 0; k < t.length; k++) t[k] /= norm;
  return t;
}

/** Normalised correlation of two face templates, 0 (unlike) … 1 (same). */
export function templateSimilarity(a, b) {
  if (!a || !b) return 0;
  let s = 0;
  for (let k = 0; k < a.length; k++) s += a[k] * b[k];
  return Math.max(0, s);
}

/** @returns {{face: Float32Array|null, hair: Float32Array|null, skin: Float32Array|null, clothes: Float32Array|null, shape: number[]|null}} */
export function makeSignature(image, faceBox, landmarks) {
  const r = regionsFor(faceBox);
  return {
    face: faceTemplate(image, landmarks),
    hair: regionHist(image, r.hair),
    skin: regionHist(image, r.skin),
    clothes: regionHist(image, r.clothes),
    shape: faceShape(landmarks),
  };
}

function averageArrays(list) {
  const got = list.filter(Boolean);
  if (!got.length) return null;
  const out = new Float32Array(got[0].length);
  for (const a of got) for (let i = 0; i < out.length; i++) out[i] += a[i] / got.length;
  return out;
}

/** Average several frames' signatures (steadier than one frame). */
export function averageSignatures(list) {
  const shapes = list.map((s) => s.shape).filter(Boolean);
  const face = averageArrays(list.map((s) => s.face));
  if (face) {
    let n = 0;
    for (const v of face) n += v * v;
    n = Math.sqrt(n) || 1;
    for (let k = 0; k < face.length; k++) face[k] /= n;
  }
  return {
    face,
    hair: averageArrays(list.map((s) => s.hair)),
    skin: averageArrays(list.map((s) => s.skin)),
    clothes: averageArrays(list.map((s) => s.clothes)),
    shape: shapes.length ? shapes[0].map((_, i) => shapes.reduce((t, s) => t + s[i], 0) / shapes.length) : null,
  };
}

const bhattacharyya = (p, q) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += Math.sqrt(p[i] * q[i]);
  return Math.min(1, s);
};

/** 0 (different people) … 1 (same appearance). Parts seen in only one are skipped. */
export function similarity(a, b) {
  if (!a || !b) return 0;
  let total = 0;
  let weight = 0;
  if (a.face && b.face) {
    total += WEIGHTS.face * templateSimilarity(a.face, b.face);
    weight += WEIGHTS.face;
  }
  for (const k of ['clothes', 'hair', 'skin']) {
    if (a[k] && b[k]) {
      total += WEIGHTS[k] * bhattacharyya(a[k], b[k]);
      weight += WEIGHTS[k];
    }
  }
  if (a.shape && b.shape) {
    const d = Math.hypot(...a.shape.map((v, i) => v - b.shape[i])) / a.shape.length;
    total += WEIGHTS.shape * Math.exp(-d / 0.06);
    weight += WEIGHTS.shape;
  }
  return weight > 0 ? total / weight : 0;
}
