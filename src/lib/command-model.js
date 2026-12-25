// The rules in commands.js act first and at once. This small trained model understands the wordings
// nobody listed ("those lines are annoying, take them away"). It runs on the phone.
import { isNegative, parseCommand } from './commands.js';
import { loadIntent } from './intent.js';

const ACTIONS = {
  shoot: { action: 'shoot' },
  switch: { action: 'switch' },
  front: { action: 'camera', value: 'user' },
  back: { action: 'camera', value: 'environment' },
  brighter: { action: 'ev', value: 1 },
  darker: { action: 'ev', value: -1 },
  grid_on: { action: 'option', name: 'grid', value: true },
  grid_off: { action: 'option', name: 'grid', value: false },
  mono: { action: 'look', value: 'mono' },
  warm: { action: 'look', value: 'warm' },
  cool: { action: 'look', value: 'cool' },
  rich: { action: 'look', value: 'rich' },
  natural: { action: 'look', value: 'natural' },
  motion: { action: 'mode', value: 'motion' },
  portrait: { action: 'mode', value: 'portrait' },
  mute: { action: 'voice', value: false },
  unmute: { action: 'voice', value: true },
  photos_open: { action: 'photos', value: 'open' },
  settings_open: { action: 'settings' },
  camera_close: { action: 'close' },
  listen_off: { action: 'listen', value: false },
};
const SURE = 0.6;
const VERY_SURE = 0.85; // when the rules took it for a question, and for what is a nuisance when it is wrong
const HEAVY = new Set(['camera_close', 'listen_off']);
const ROOM = /\b(?:kids?|baby|children|boys|girls|mum|mom|dad|uncle|aunty|bhaiya|beta|honey|speaker|tv|music)\b/i;
const NOT_NOW = /\b(?:hold|wait|later|yet|before|taken)\b/i;
const ELSEWHERE = /\b(?:before|wear|jacket|sweater|chilly|weather|outside|dog|food|tea)\b/i; // weather and clothes, not the picture
// "Don't", "no more", "without" belong to these. In any other sentence they forbid.
const TAKES_AWAY = new Set(['mute', 'unmute', 'grid_off', 'natural', 'listen_off', 'camera_close']);
// "Is this the front camera?" wants an answer. "Can you", "why don't you" and "how about" want the thing itself.
const WANTS_TO_KNOW = /^\W*(?:(?:so|and|but|ok|okay|hey|wait) )*(?:is|are|am|was|were|does|did|has|should|shall|will|would (?:it|that|this|i)|which|when|where|who|do (?:i|you|we|they)|(?:can|could) (?:this|it|that)|what(?! about)|how(?! about)|why(?! (?:don'?t|not)))\b/i;
// "Don't close the camera", but not "I don't want the lines".
const KEEP = /\b(?:don'?t|do not|please not) (?:you )?(?:ever )?(?:close|shut|exit|quit|end|leave|mute|unmute|silence|stop|remove|hide|clear|delete|disable|lose|(?:turn|switch|take)\b.*\b(?:off|away|out|down))\b/i;
const RATHER_NOT = /\b(?:avoid|wouldn'?t|shouldn'?t|never|rather not)\b/i;

let model = null;
let words = null;
export const setCommandModel = (json) => {
  model = json && loadIntent(json);
  words = json && new Set(json.words.split(' '));
};
// Every word must be one that people use for these commands: nobody asks a camera for a pancake.
const known = (text) => text.toLowerCase().replace(/[’']/g, '').split(/[^a-z]+/).every((w) => w.length < 3 || words.has(w));

// The command in a finished sentence, or null. guess: it came from the model.
// "Okay I am posing, take the photo": the first half only says that they are ready.
const READY = /^(?:(?:ok|okay|so|now) )?(?:i am|i'm|im|we are|we're) (?:ready|posing|standing|sitting)(?: now| here)?,? (?=\w+ \w+)/i;
export function understand(said) {
  const text = String(said ?? '').replace(READY, '');
  const rule = parseCommand(text);
  if (rule && !['offtopic', 'ask'].includes(rule.action)) return rule;
  const m = model?.(text.replace(/[’']/g, '')); // it learned from sentences without apostrophes
  if (!m || !ACTIONS[m.label] || m.p < (rule?.action === 'ask' || HEAVY.has(m.label) ? VERY_SURE : SURE)) return rule;
  if (WANTS_TO_KNOW.test(text) || KEEP.test(text) || RATHER_NOT.test(text) || !known(text)) return rule;
  if (m.label === 'shoot' && NOT_NOW.test(text)) return rule;
  if (['warm', 'cool', 'darker', 'brighter'].includes(m.label) && ELSEWHERE.test(text)) return rule;
  if (['mute', 'unmute'].includes(m.label) && ROOM.test(text)) return rule;
  if (isNegative(text) && !TAKES_AWAY.has(m.label)) return rule;
  return { ...ACTIONS[m.label], guess: true };
}
