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
    crop: [0.45, 0.9],
  },
  half: {
    id: 'half',
    label: 'Half body',
    upright: { faceH: [0.14, 0.2], eyes: [0.28, 0.38] },
    wide: { faceH: [0.19, 0.24], eyes: [0.24, 0.36] },
    crop: [1.25, 1.8],
  },
  threeQuarter: {
    id: 'threeQuarter',
    label: 'Three-quarter',
    upright: { faceH: [0.11, 0.15], eyes: [0.28, 0.4] },
    wide: { faceH: [0.13, 0.17], eyes: [0.22, 0.36] },
    crop: [2.2, 2.8],
  },
  full: {
    id: 'full',
    label: 'Full body',
    upright: { headTop: [0.03, 0.12], feetMargin: [0.02, 0.1], span: [0.72, 0.92] },
    wide: { headTop: [0.03, 0.12], feetMargin: [0.02, 0.1], span: [0.72, 0.92] },
    crop: null,
  },
};

export const SHOT_LIST = [
  { id: 'auto', label: 'Auto' },
  ...['headshot', 'closeup', 'half', 'threeQuarter', 'full'].map((id) => SHOTS[id]),
];

export const orientationOf = (width, height) => (height >= width ? 'upright' : 'wide');

const mid = ([lo, hi]) => (lo + hi) / 2;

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
