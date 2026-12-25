// "Is this view good?" answered like a friend on a video call, from what the on-device
// models see right now: the answer first (yes, nearly, not yet), then one helpful thing.
// Every line is fixed, or is the coach's own instruction, so each has a recorded clip.
import { spokenForm } from './spoken.js';

const pick = (list, turn) => list[turn % list.length];

const GREAT = ['It looks really good, hold it right there.', "That's a nice frame, just hold that.", 'It looks good to me, stay like that.'];
const NEARLY = ['Nearly there.', "It's close.", 'Almost.'];
const NOT_YET = ['Not quite yet.', 'Hmm, not yet.', 'Getting there.'];
const CHECKING = "It's close, give me a second to check the light and focus.";
const BLUR_HELP = "For the blur, move the phone slowly and evenly, and I'll shoot when the speed is right.";
const NOBODY = "I can't see anyone yet, point the camera at the person.";
const SHAKY = "Not yet, it's a bit shaky. Hold the phone with both hands.";
const SOFT = "Not quite, it's a little soft. Tap on the face to focus.";
const MOVED = "Not quite, there's some movement blur. Keep the phone still for a second.";

const LIGHT = {
  backlit: "The light's behind you though, so turn a little toward it.",
  lowlight: "It's a bit dark, so face a window or a lamp if you can.",
  golden: 'And the warm light really helps.',
  overcast: 'The soft light is nice on the face.',
};

export const VIEW_LINES = [...GREAT, ...NEARLY, ...NOT_YET, CHECKING, BLUR_HELP, NOBODY, SHAKY, SOFT, MOVED, ...Object.values(LIGHT)];

// state: { face, ready, score, hint, light, shaking, quality, motionMode }
export function viewLines(s = {}, turn = 0) {
  if (s.motionMode) return [BLUR_HELP];
  if (!s.face) return [NOBODY];
  if (s.shaking) return [SHAKY];
  if (s.quality === 'defocus') return [SOFT];
  if (s.quality === 'motion') return [MOVED];
  if (s.ready || (s.score >= 0.85 && !s.hint)) return [pick(GREAT, turn), LIGHT[s.light]].filter(Boolean);
  if (!s.hint) return [CHECKING];
  return [pick(s.score >= 0.6 ? NEARLY : NOT_YET, turn), s.hint];
}

// The same answer as one string, as it is heard.
export const talkAboutView = (s, turn) => viewLines(s, turn).map(spokenForm).join(' ');
