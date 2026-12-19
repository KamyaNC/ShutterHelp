import { PROGRESS_LINES, OVERSHOOT_LINE, REPEAT_LINES, SETTLED_LINES } from './humanize.js';
import { HOLD_LOOK_LINE, LOOKING_LINE, sceneLines } from './scene-coach.js';

export const GREETING = 'Hi... what would you like to capture today?';
export const BACK_ASK = 'Okay... back camera. What would you like to capture?';
export const BACK_DONE = 'Okay... back camera.';
export const ALREADY_BACK = "You're already on the back camera... what would you like to capture?";
export const HOLD_STILL = 'Okay... hold still.';
export const TAKEN = 'Got it... thank you.';
export const DONE = 'Done.';
export const LISTEN_OFF = "Okay... I'll stop listening.";
export const SCENE_STOP = "Okay... I'll stop guiding.";
export const SCENE_GOOD = 'That looks good... please hold still.';
export const SCENE_ENOUGH = "That looks good to me... say take it whenever you're ready.";
export const AI_BUSY = "Give me a moment... I'm a little busy right now.";
export const AI_DOWN = "I can't think that through right now... but I can still guide your framing.";
export const NEED_AI = 'I need the smart assistant switched on for that.';

export const ASSISTANT_LINES = [
  GREETING,
  BACK_ASK,
  BACK_DONE,
  ALREADY_BACK,
  HOLD_STILL,
  TAKEN,
  DONE,
  LISTEN_OFF,
  SCENE_STOP,
  SCENE_GOOD,
  SCENE_ENOUGH,
  AI_BUSY,
  AI_DOWN,
  NEED_AI,
  LOOKING_LINE,
  HOLD_LOOK_LINE,
  OVERSHOOT_LINE,
  ...PROGRESS_LINES,
  ...REPEAT_LINES,
  ...SETTLED_LINES,
  ...sceneLines(),
];
