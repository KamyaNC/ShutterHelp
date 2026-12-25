import { POSE_TALK_LINES } from './pose-talk.js';
import { forSelfie } from './framing.js';
import { placedLines } from './placed.js';
import { speakable } from './voice-pick.js';
import { MODE_LINES } from './modes.js';
import { COACH_LINES } from './humanize.js';
import { CHAT_LINES } from './chat.js';
import { FRESH_LINES } from './fresh.js';
import { FRIEND_LINES } from './friend.js';
import { VIEW_LINES } from './view-talk.js';
import { ANSWER_LINES } from './assistant.js';
import { ASSISTANT_LINES } from './assistant-lines.js';
import { MOTION_VOICE_LINES } from './motion-coach.js';
import { POSE_VOICE_LINES } from './pose-coach.js';

const LITTLE = ['', ' a little'];
export const LEARNED_LINE = 'Got you. Step back for the photo';
export const EXTRA_LINES = [
  'Hold the phone steady',
  'Hold still for a moment',
  'Out of focus: tap the face or step back a little',
  'Lovely. Now smile',
];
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

export function allVoiceLines() {
  const rear = rearLines();
  const selfie = rear.map((text) => forSelfie({ text }).text);
  return [...new Set([...rear, ...selfie, ...placedLines(), LEARNED_LINE, ...EXTRA_LINES, ...MODE_LINES, ...ANSWER_LINES, ...ASSISTANT_LINES, ...MOTION_VOICE_LINES, ...POSE_VOICE_LINES, ...POSE_TALK_LINES, ...COACH_LINES, ...VIEW_LINES, ...FRIEND_LINES, ...FRESH_LINES, ...CHAT_LINES].map(speakable))];
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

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
