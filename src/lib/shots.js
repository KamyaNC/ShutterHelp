// Portrait shot types and their framing targets.
//
// Targets come from professional photos (Unsplash Lite framing study, see
// Documentation/PORTRAIT_ENGINE_PLAN.md §3 and ml/data/derived/framing_targets.json).
// All values are fractions of the frame height (0 = top). "upright" is a portrait-
// orientation frame; "wide" is landscape orientation, where the same crop makes the
// face a larger fraction of the (shorter) frame height.
//
// faceH  = chin to forehead (face-mesh points 152 → 10)
// eyes   = height of the eye line
// crop   = where the bottom edge falls on the body chain
//          shoulder 0 → hip 1 → knee 2 → ankle 3 (1.5 = mid-thigh)

export const SHOTS = {
  headshot: {
    id: 'headshot',
    label: 'Headshot',
    upright: { faceH: [0.22, 0.32], eyes: [0.3, 0.42] },
    wide: { faceH: [0.28, 0.45], eyes: [0.3, 0.42] },
    crop: null,
  },
  closeup: {
    id: 'closeup',
    label: 'Close-up',
    upright: { faceH: [0.17, 0.25], eyes: [0.3, 0.4] },
    wide: { faceH: [0.23, 0.31], eyes: [0.3, 0.42] },
    crop: [0.45, 0.9], // chest to waist
  },
  half: {
    id: 'half',
    label: 'Half body',
    upright: { faceH: [0.14, 0.2], eyes: [0.28, 0.38] },
    wide: { faceH: [0.19, 0.24], eyes: [0.24, 0.36] },
    crop: [1.25, 1.8], // mid-thigh, as pros and guides do
  },
  threeQuarter: {
    id: 'threeQuarter',
    label: 'Three-quarter',
    upright: { faceH: [0.11, 0.15], eyes: [0.28, 0.4] },
    wide: { faceH: [0.13, 0.17], eyes: [0.22, 0.36] },
    crop: [2.2, 2.8], // mid-shin
  },
  full: {
    id: 'full',
    label: 'Full body',
    // Full body is framed by the whole figure, not the face: head near the top with a
    // little headroom, feet inside the frame with a margin, figure filling most of it.
    upright: { headTop: [0.03, 0.12], feetMargin: [0.02, 0.1], span: [0.72, 0.92] },
    wide: { headTop: [0.03, 0.12], feetMargin: [0.02, 0.1], span: [0.72, 0.92] },
    crop: null,
  },
};

export const SHOT_LIST = [
  { id: 'auto', label: 'Auto' },
  ...['headshot', 'closeup', 'half', 'threeQuarter', 'full'].map((id) => SHOTS[id]),
];

// Upright frames are taller than wide.
export const orientationOf = (width, height) => (height >= width ? 'upright' : 'wide');

const mid = ([lo, hi]) => (lo + hi) / 2;

/**
 * Auto mode: pick the shot type the photographer is closest to already.
 * Feet in frame with a tall figure → full body; otherwise the nearest face size
 * (compared on a log scale, since sizes multiply as you step back).
 */
export function pickShot(features, orientation) {
  if (!features) return SHOTS.closeup;
  if (features.feetInFrame && features.span >= 0.55) return SHOTS.full;
  if (features.faceH == null) return features.feetInFrame ? SHOTS.full : SHOTS.half;
  let best = SHOTS.closeup;
  let bestErr = Infinity;
  for (const id of ['headshot', 'closeup', 'half', 'threeQuarter']) {
    const target = mid(SHOTS[id][orientation].faceH);
    const err = Math.abs(Math.log(features.faceH / target));
    if (err < bestErr) {
      bestErr = err;
      best = SHOTS[id];
    }
  }
  return best;
}

export function resolveShot(shotId, features, orientation) {
  return shotId === 'auto' ? pickShot(features, orientation) : SHOTS[shotId] ?? SHOTS.closeup;
}
