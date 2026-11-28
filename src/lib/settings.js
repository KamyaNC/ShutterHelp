// Camera settings, remembered between visits. Every automatic feature has a toggle.
import { LOOKS } from './grade.js';

export const SETTINGS_KEY = 'shutterhelp.settings.v1';

export const DEFAULT_SETTINGS = {
  autoCapture: true, // take the photo at the decisive moment
  autoExposure: true, // meter the face and set the light
  autoLook: true, // pick the colour look from the scene
  voice: true, // speak the instructions
  look: 'natural', // the look used when autoLook is off
  facing: 'environment', // environment = back camera, user = selfie
  grid: 'thirds',
  shotId: 'auto',
};

const VALID = {
  look: new Set(LOOKS.map((l) => l.id)),
  facing: new Set(['environment', 'user']),
  grid: new Set(['off', 'thirds', 'golden']),
  shotId: new Set(['auto', 'headshot', 'closeup', 'half', 'threeQuarter', 'full']),
};

export function loadSettings(storage) {
  let stored = {};
  try {
    stored = JSON.parse(storage?.getItem(SETTINGS_KEY) ?? '{}') ?? {};
  } catch {
    stored = {};
  }
  const out = { ...DEFAULT_SETTINGS };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = stored[k];
    if (typeof def === 'boolean' ? typeof v === 'boolean' : VALID[k]?.has(v)) out[k] = v;
  }
  return out;
}

export function saveSettings(storage, settings) {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage full or blocked: settings simply are not remembered */
  }
}
