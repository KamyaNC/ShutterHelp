// "Is this view good?" answered like a friend on a video call, from what the on-device
// models see right now: framing score and next fix, light, shake and focus. No network.
import { spokenForm } from './spoken.js';

const pick = (list, turn) => list[turn % list.length];

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const fixOf = (hint) => lower(spokenForm(hint).replace(/[.!]+$/, '').replace(/\.\.\.\s*/g, ', '));

const GREAT = ['Yeah, honestly, it looks really good.', "Yes, that's a nice frame.", 'It looks good to me.'];
const NEARLY = ['Yeah, nearly there.', "It's close.", 'Almost.'];
const NOT_YET = ['Not quite yet.', 'Hmm, not yet.', 'Getting there.'];
const HOLD = ['Hold it right there.', 'Just hold that.', "Stay like that, and I'll take it."];

const LIGHT = {
  backlit: "The light's behind you though, so turn a little toward it.",
  lowlight: "It's a bit dark, so face a window or a lamp if you can.",
  golden: 'And the warm light really helps.',
  overcast: 'The soft light is nice on the face.',
  indoor: 'If you can, face the window for nicer light.',
};

// state: { face, ready, score, hint, light, shaking, quality, motionMode }
export function talkAboutView(s = {}, turn = 0) {
  if (s.motionMode) return 'For the blur, just move the phone slowly and evenly, and I will take it when the speed is right.';
  if (!s.face) return "Hmm, I can't see anyone yet. Point the camera at the person, and I'll have a look.";
  if (s.shaking) return "It's a bit shaky right now. Hold the phone with both hands, and keep your elbows in.";
  if (s.quality === 'defocus') return "It's a little soft. Tap on the face, so it focuses.";
  if (s.quality === 'motion') return "It's a bit blurry from movement. Keep the phone still for a second.";

  const light = LIGHT[s.light];
  const badLight = s.light === 'backlit' || s.light === 'lowlight';
  if (s.ready || (s.score >= 0.85 && !s.hint)) {
    return [pick(GREAT, turn), badLight ? light : light && !['indoor'].includes(s.light) ? light : null, pick(HOLD, turn)].filter(Boolean).join(' ');
  }
  if (!s.hint) return [pick(NEARLY, turn), 'Give me a second to check the light and focus.'].join(' ');
  const fix = fixOf(s.hint);
  if (s.score >= 0.6) return [pick(NEARLY, turn), `Just ${fix}, and it'll be perfect.`, badLight ? light : null].filter(Boolean).join(' ');
  return [pick(NOT_YET, turn), `First, ${fix}.`, badLight ? light : null, "Then we're good."].filter(Boolean).join(' ');
}
