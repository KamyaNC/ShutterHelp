// Every line the coach can say out loud, built from the same wording rules the
// framing engine uses. A natural voice reads each one once, offline
// (`npm run voice:lines`, then `uv run sh-voice` in ml/), and the app plays the
// recordings. A line without a recording falls back to the phone's voice.
import { forSelfie } from './framing.js';
import { speakable } from './voice-pick.js';

const LITTLE = ['', ' a little'];
// Said once the camera has learned who to follow (the subject came up close).
export const LEARNED_LINE = 'Got you. Step back for the photo';
const JOINTS = ['shoulders', 'waist', 'knees', 'ankles'];

function rearLines() {
  const out = [
    'Rotate the phone left to level it',
    'Rotate the phone right to level it',
    'Step closer',
    'Step a little closer',
    'Step back',
    'Step back a little',
    'Step back to fit the feet in',
    'Tilt the phone down to include the feet',
    'Tilt the phone up: leave room above the head',
    'Raise the phone to eye level',
    'Lower the phone a little',
    'The face is too bright',
    'The face is too dark',
    'Backlit: brighten the face or turn them to the light',
    'Too dark',
    'Too bright',
    'Perfect. Hold it',
  ];
  for (const l of LITTLE) {
    out.push(`Tilt the phone up${l}`, `Tilt the phone down${l}`);
    for (const dir of ['right', 'left']) {
      out.push(`Pan ${dir}${l}`, `Pan ${dir}${l}, leave space where they look`);
    }
  }
  for (const j of JOINTS) {
    out.push(`The frame cuts at the ${j}: step back a little`, `The frame cuts at the ${j}: step a little closer`);
  }
  return out;
}

/** The spoken form of every line, rear and selfie, without duplicates. */
export function allVoiceLines() {
  const rear = rearLines();
  const selfie = rear.map((text) => forSelfie({ text }).text);
  return [...new Set([...rear, ...selfie, LEARNED_LINE].map(speakable))];
}

// FNV-1a, so a file name never depends on list order.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** File-safe, stable name for a spoken line. */
export function clipName(spoken) {
  const slug = spoken
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
    .replace(/-$/, '');
  return `${slug}-${hash(spoken)}`;
}
