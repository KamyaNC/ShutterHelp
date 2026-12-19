export const ASK_LINE = 'What would you like to capture?';
export const MISSED_LINE = 'Sorry, I did not catch that';
export const STEADY_ON_LINE = 'Extra steady on. I will wait for a still moment';
export const STEADY_OFF_LINE = 'Extra steady off';

export const MODES = [
  { id: 'portrait', label: 'Portrait', hint: 'Back camera. I frame the person and take it at the right moment', facing: 'environment', shotId: 'auto', setup: 'auto', line: 'Portrait. Point the camera at the person' },
  { id: 'selfie', label: 'Selfie', hint: 'Front camera. I guide you into the best spot', facing: 'user', shotId: 'auto', setup: 'auto', line: 'Selfie. Look at the camera' },
  { id: 'motion', label: 'Motion blur', hint: 'Either camera. Pan slowly, and I take it when the speed is right', facing: null, shotId: 'auto', setup: 'motion', line: 'Motion blur. I will guide the pan, and take it at the right speed' },
];

// Kept empty: only the three modes above are offered.
export const MORE_SHOTS = [];

export const CONTROL_LINES = {
  brighter: 'A little brighter.',
  darker: 'A little darker.',
  brightest: "That's as bright as it goes.",
  darkest: "That's as dark as it goes.",
  gridOn: 'Grid on.',
  gridOff: 'Grid off.',
  autoOn: 'Auto capture on. I will take it at the right moment.',
  autoOff: 'Auto capture off. Say take it when you are ready.',
  assistantOn: 'Assistant on.',
  assistantOff: 'Assistant off. Voice commands still work.',
  posesOff: 'Okay, no more pose ideas.',
  poseNeedsPerson: 'Step into the frame so I can see you, and I will suggest a pose.',
  portraitOnly: 'I am made for photos of people... put someone in the frame, and I will help you get it right.',
  look: { natural: 'Natural look.', rich: 'Rich colours.', warm: 'Warm look.', cool: 'Cool look.', mono: 'Black and white.', noir: 'Moody black and white.' },
};

export const MODE_LINES = [...Object.values(CONTROL_LINES).filter((v) => typeof v === 'string'), ...Object.values(CONTROL_LINES.look),ASK_LINE, MISSED_LINE, STEADY_ON_LINE, STEADY_OFF_LINE, ...MODES.map((m) => m.line), ...MORE_SHOTS.map((m) => m.line)];

export function modeOf({ facing, cameraSetup }) {
  if (cameraSetup === 'motion') return 'motion';
  if (facing === 'user') return 'selfie';
  return 'portrait';
}

export function modeLabel(settings, facing) {
  const id = modeOf({ ...settings, facing });
  return MODES.find((m) => m.id === id)?.label ?? MORE_SHOTS.find((m) => m.id === id)?.label ?? 'Portrait';
}

export function modePatch(id) {
  const m = MODES.find((x) => x.id === id);
  if (m) return { facing: m.facing, patch: { shotId: m.shotId, cameraSetup: m.setup } };
  const s = MORE_SHOTS.find((x) => x.id === id);
  if (s) return { facing: 'environment', patch: { shotId: s.id, cameraSetup: 'auto' } };
  return null;
}

export function modeLine(id) {
  return MODES.find((m) => m.id === id)?.line ?? MORE_SHOTS.find((m) => m.id === id)?.line ?? null;
}
