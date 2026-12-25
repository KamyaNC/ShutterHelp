export const ASK_LINE = 'What would you like to capture?';
export const MISSED_LINE = 'Sorry, I did not catch that';
export const STEADY_ON_LINE = "Sure, I'll wait until it's still";
export const STEADY_OFF_LINE = "Okay, I won't wait around";

export const MODES = [
  { id: 'portrait', label: 'Portrait', hint: 'Back camera. I frame the person and take it at the right moment', facing: 'environment', shotId: 'auto', setup: 'auto', line: 'Sure, point me at them' },
  { id: 'selfie', label: 'Selfie', hint: 'Front camera. I guide you into the best spot', facing: 'user', shotId: 'auto', setup: 'auto', line: 'Sure, look right here' },
  { id: 'motion', label: 'Motion blur', hint: 'Either camera. Pan slowly, and I take it when the speed is right', facing: null, shotId: 'auto', setup: 'motion', line: "Okay, let's use some movement. I'll guide you" },
];

// Said after a command, while the change is already on screen. None of them contains a command
// word, so the app cannot mistake its own reply for a new order, or a real repeat for an echo.
export const ACK_LINES = ['There you go.', 'Sure.', 'You got it.', 'Sure thing.', 'Okay.'];
export const CONTROL_LINES = {
  brightest: "That's as far up as it goes.",
  darkest: "That's as far down as it goes.",
  autoOn: "Sure, I'll pick the moment.",
  autoOff: 'Okay, you call the shot.',
  assistantOn: "Sure, I'm with you.",
  assistantOff: "Okay, I'll keep it simple.",
  posesOff: 'Okay, just be yourself.',
  poseNeedsPerson: 'Step into the frame so I can see you.',
  noPhotos: "We don't have one yet.",
  micBlocked: "I can't hear you, the microphone is blocked. The buttons still work.",
  portraitOnly: 'I am made for photos of people, so put someone in the frame and I will help you get it right.',
};

const ACK_REPEAT_MS = 3000;
const ACK_WINDOW_MS = 5000;

// Quick commands must not queue up chatter: the same kind again soon, or a third reply within
// a few seconds, gets none. `ack(kind, t)` returns the words, or null to stay quiet.
export function createAcks() {
  const last = new Map();
  let said = [];
  let turn = 0;
  return (kind, t) => {
    const again = t - (last.get(kind) ?? -Infinity) < ACK_REPEAT_MS;
    last.set(kind, t);
    said = said.filter((at) => t - at < ACK_WINDOW_MS);
    if (again || said.length >= 2) return null;
    said.push(t);
    return ACK_LINES[turn++ % ACK_LINES.length];
  };
}

export const MODE_LINES = [...ACK_LINES, ...Object.values(CONTROL_LINES), ASK_LINE, MISSED_LINE, STEADY_ON_LINE, STEADY_OFF_LINE, ...MODES.map((m) => m.line)];

export function modeOf({ facing, cameraSetup }) {
  if (cameraSetup === 'motion') return 'motion';
  if (facing === 'user') return 'selfie';
  return 'portrait';
}

export function modeLabel(settings, facing) {
  const id = modeOf({ ...settings, facing });
  return MODES.find((m) => m.id === id)?.label ?? 'Portrait';
}

export function modePatch(id) {
  const m = MODES.find((x) => x.id === id);
  return m ? { facing: m.facing, patch: { shotId: m.shotId, cameraSetup: m.setup } } : null;
}

export function modeLine(id) {
  return MODES.find((m) => m.id === id)?.line ?? null;
}
