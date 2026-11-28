// Portrait looks. One pure function defines each look; it is baked into a 3D LUT that
// the GPU applies to the live preview AND to the saved photo, so what you see is what
// you get. Values are display-referred (0–1 sRGB).
//
// Skin is protected: tone and saturation act on luminance and chroma separately, which
// leaves hue unchanged, and tints are softened on skin hues.

export const LOOKS = [
  { id: 'natural', name: 'Natural' },
  { id: 'rich', name: 'Rich' },
  { id: 'warm', name: 'Warm' },
  { id: 'cool', name: 'Cool' },
  { id: 'mono', name: 'Mono' },
  { id: 'noir', name: 'Noir' },
];

const LOOK_TABLE = {
  natural: { contrast: 1.04, sat: 1.0, tint: [0, 0, 0] },
  rich: { contrast: 1.14, sat: 1.12, tint: [0, 0, 0], split: 0.025 },
  warm: { contrast: 1.05, sat: 1.04, tint: [0.035, 0.012, -0.035] },
  cool: { contrast: 1.03, sat: 0.95, tint: [-0.025, 0.002, 0.03] },
  mono: { contrast: 1.08, mono: true },
  noir: { contrast: 1.45, mono: true, lift: 0 },
};

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** @returns {{look:string, wb:{r:number,g:number,b:number}, lift:number, contrast:number, sat:number, tint:number[], split:number, mono:boolean}} */
export function gradeParams({ look = 'natural', wb = { r: 1, g: 1, b: 1 }, lift = 0.03 } = {}) {
  const t = LOOK_TABLE[look] ?? LOOK_TABLE.natural;
  return {
    look: LOOK_TABLE[look] ? look : 'natural',
    wb,
    lift: t.lift ?? lift,
    contrast: t.contrast,
    sat: t.sat ?? 1,
    tint: t.tint ?? [0, 0, 0],
    split: t.split ?? 0,
    mono: Boolean(t.mono),
  };
}

// S-curve through (0,0), (0.5,0.5), (1,1) with slope `c` at the middle; monotone for c > 0.
function sCurve(x, c) {
  return 0.5 + ((x - 0.5) * c) / (1 + (c - 1) * Math.abs(2 * x - 1));
}

function tone(y, p) {
  const s = sCurve(clamp01(y), p.contrast);
  return clamp01(s + p.lift * (1 - s) ** 4); // lifts only the deep shadows
}

// 1 on skin hues (≈ 15–55° in HSV), fading out to 0 by 5–65°.
function skinWeight(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max !== r || max - min < 0.04) return 0;
  const h = (60 * (g - b)) / (max - min);
  if (h < 5 || h > 65) return 0;
  if (h < 15) return (h - 5) / 10;
  if (h > 55) return (65 - h) / 10;
  return 1;
}

/** Grade one pixel. @param {number[]} rgb 0–1 */
export function gradePixel([r0, g0, b0], p) {
  let r = clamp01(r0 * p.wb.r);
  let g = clamp01(g0 * p.wb.g);
  let b = clamp01(b0 * p.wb.b);

  if (p.mono) {
    // Red-leaning mix: flattering to skin, like a red filter on black-and-white film.
    const y = tone(0.4 * r + 0.45 * g + 0.15 * b, p);
    return [y, y, y];
  }

  // Tone on luminance, then scale RGB by the same ratio, so hue does not move.
  const l = luma(r, g, b);
  const lt = tone(l, p);
  const k = l > 1e-6 ? lt / l : 0;
  r *= k;
  g *= k;
  b *= k;
  if (l <= 1e-6) r = g = b = lt;

  // Saturation around luminance; skin never gets more saturated than it was.
  const skin = skinWeight(r0, g0, b0);
  const sat = p.sat > 1 ? p.sat + (1 - p.sat) * skin : p.sat;
  r = lt + (r - lt) * sat;
  g = lt + (g - lt) * sat;
  b = lt + (b - lt) * sat;

  // Look tint (softened on skin) and a split tone: cool shadows, warm highlights.
  // Tints live in the midtones and fade out at black and white, like film.
  const soften = (1 - 0.6 * skin) * Math.min(1, 4.8 * lt * (1 - lt));
  const [tr, tg, tb] = p.tint;
  const sp = p.split * (lt - 0.5) * 2;
  r += (tr + sp) * soften;
  g += tg * soften;
  b += (tb - sp) * soften;

  // Highlights that overflow roll back toward their luminance, not clip per channel.
  const max = Math.max(r, g, b);
  if (max > 1) {
    const t = (max - 1) / (max - lt + 1e-6);
    r += (lt - r) * t;
    g += (lt - g) * t;
    b += (lt - b) * t;
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

/**
 * Bake a look into an RGBA 3D LUT: index ((b·size + g)·size + r)·4, so it uploads
 * directly as a WebGL2 TEXTURE_3D of width = height = depth = size.
 */
export function buildLut(p, size = 33) {
  const lut = new Uint8Array(size ** 3 * 4);
  const s = size - 1;
  let i = 0;
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const [r, g, b] = gradePixel([ri / s, gi / s, bi / s], p);
        lut[i++] = Math.round(r * 255);
        lut[i++] = Math.round(g * 255);
        lut[i++] = Math.round(b * 255);
        lut[i++] = 255;
      }
    }
  }
  return lut;
}
