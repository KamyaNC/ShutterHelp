// Scene sense: what kind of light is this, and what would a photographer do about it?
// Pure functions over a small ImageData, so they are unit-testable.

const BACKLIT_SCENE = 0.6; // same rule as the framing engine's backlit check
const BACKLIT_GAP = 0.3;

/**
 * Mean colour of the frame with the face left out (so skin never biases white balance).
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image
 * @param {{x:number,y:number,w:number,h:number}|null} exclude fractions of the frame
 */
export function colorStats(image, exclude) {
  const { data, width, height } = image;
  const ex = exclude
    ? {
        x0: Math.floor(exclude.x * width),
        x1: Math.ceil((exclude.x + exclude.w) * width),
        y0: Math.floor(exclude.y * height),
        y1: Math.ceil((exclude.y + exclude.h) * height),
      }
    : null;
  let r = 0;
  let g = 0;
  let b = 0;
  let sat = 0;
  let clip = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (ex && x >= ex.x0 && x < ex.x1 && y >= ex.y0 && y < ex.y1) continue;
      const i = (y * width + x) * 4;
      const pr = data[i] / 255;
      const pg = data[i + 1] / 255;
      const pb = data[i + 2] / 255;
      const max = Math.max(pr, pg, pb);
      r += pr;
      g += pg;
      b += pb;
      sat += max > 0 ? (max - Math.min(pr, pg, pb)) / max : 0;
      if (0.2126 * pr + 0.7152 * pg + 0.0722 * pb > 0.98) clip++;
      n++;
    }
  }
  n = Math.max(1, n);
  r /= n;
  g /= n;
  b /= n;
  return { r, g, b, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b, sat: sat / n, clipHigh: clip / n };
}

/** @returns {'daylight'|'golden'|'overcast'|'indoor'|'lowlight'|'backlit'} */
export function classifyScene(s, faceMeter) {
  const warmth = s.r / Math.max(0.01, s.b);
  if (s.luma < 0.15) return 'lowlight';
  if (faceMeter && s.luma >= BACKLIT_SCENE && s.luma - faceMeter.mean >= BACKLIT_GAP) return 'backlit';
  if (warmth >= 1.4 && s.luma >= 0.35 && s.sat >= 0.25) return 'golden';
  if (warmth >= 1.2 && s.luma < 0.4) return 'indoor';
  if (s.sat < 0.15 && warmth < 1.05 && s.luma >= 0.35) return 'overcast';
  return 'daylight';
}

// How much of the colour cast to remove: golden hour keeps most of its warmth.
const WB_STRENGTH = { daylight: 0.6, overcast: 0.6, indoor: 0.6, backlit: 0.6, lowlight: 0.4, golden: 0.25 };
// What a photographer would reach for in this light.
const SCENE_LOOK = { daylight: 'natural', overcast: 'rich', indoor: 'natural', backlit: 'natural', lowlight: 'mono', golden: 'warm' };

/** @returns {{wb:{r:number,g:number,b:number}, lift:number, look:string}} */
export function sceneParams(kind, s) {
  const k = WB_STRENGTH[kind] ?? 0.6;
  const grey = (s.r + s.g + s.b) / 3;
  const gain = (c) => Math.min(1.35, Math.max(0.75, (grey / Math.max(0.01, c)) ** k));
  let wb = { r: gain(s.r), g: gain(s.g), b: gain(s.b) };
  // Keep overall brightness: white balance changes colour, not exposure.
  const l = 0.2126 * wb.r + 0.7152 * wb.g + 0.0722 * wb.b;
  wb = { r: wb.r / l, g: wb.g / l, b: wb.b / l };
  return {
    wb,
    lift: kind === 'backlit' || kind === 'lowlight' ? 0.08 : 0.03,
    look: SCENE_LOOK[kind] ?? 'natural',
  };
}

/** Steady scene: a new kind must hold for `holdMs` before it replaces the current one. */
export function createSceneTracker({ holdMs = 1000 } = {}) {
  let current = null;
  let candidate = null;
  let since = 0;
  return (kind, t) => {
    if (current == null || kind === current) {
      current = kind;
      candidate = null;
      return current;
    }
    if (kind !== candidate) {
      candidate = kind;
      since = t;
    }
    if (t - since >= holdMs) {
      current = kind;
      candidate = null;
    }
    return current;
  };
}
