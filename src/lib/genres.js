// Per-genre composition targets. All positions are fractions of the frame (0 = left/top).
// To add a genre, add an entry here; the UI and guidance engine pick it up automatically.
export const GENRES = {
  sunset: {
    id: 'sunset',
    label: 'Sunset / Sunrise',
    horizonTargets: [2 / 3, 1 / 3], // sky-heavy first
    sunTargets: [1 / 3, 2 / 3], // sun on a vertical third line
    exposureTarget: 0.42, // slightly dark keeps colour in the sky
    weights: { tilt: 0.25, horizon: 0.3, sun: 0.25, exposure: 0.2 },
  },
  landscape: {
    id: 'landscape',
    label: 'Landscape',
    horizonTargets: [1 / 3, 2 / 3],
    sunTargets: null,
    exposureTarget: 0.5,
    weights: { tilt: 0.3, horizon: 0.45, sun: 0, exposure: 0.25 },
  },
};

export const GENRE_LIST = Object.values(GENRES);
