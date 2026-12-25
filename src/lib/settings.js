import { LOOKS } from './grade.js';

export const SETTINGS_KEY = 'shutterhelp.settings.v1';

export const DEFAULT_SETTINGS = {
  autoCapture: true,
  autoExposure: true,
  autoLook: true,
  voice: true,
  look: 'natural',
  facing: 'environment',
  grid: 'thirds',
  shotId: 'auto',
  expression: 'natural',
  cameraMode: 'auto',
  cameraSetup: 'auto',
  askMode: true,
  steady: false,
  handsFree: false,
  voiceName: 'male',
  assistant: true,
  openTalk: false, // small talk may go to the cloud AI: only if the user wants that
  poseIdeas: true,
};

const VALID = {
  look: new Set(LOOKS.map((l) => l.id)),
  facing: new Set(['environment', 'user']),
  grid: new Set(['off', 'thirds', 'golden']),
  shotId: new Set(['auto']),
  expression: new Set(['smile', 'natural', 'off']),
  cameraMode: new Set(['auto', 'manual']),
  cameraSetup: new Set(['auto', 'handheld', 'stand', 'motion']),
  voiceName: new Set(['male']),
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
  }
}
