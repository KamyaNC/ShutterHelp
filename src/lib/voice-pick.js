import { spokenForm } from './spoken.js';

const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|junior|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox|fred)\b/i;
const ROBOTIC = /espeak|compact|festival|mbrola/i;
const PREMIUM = /premium|enhanced|neural|natural|siri/i;
const PLEASANT = /\b(ava|samantha|zoe|allison|susan|karen|moira|tessa|serena|kate|daniel|rishi|veena|aria|jenny|sonia|libby|neerja)\b/i;

function score(voice, lang) {
  const name = voice.name ?? '';
  if (NOVELTY.test(name)) return -1000;
  const vLang = (voice.lang ?? '').replace('_', '-').toLowerCase();
  const want = (lang ?? 'en-US').toLowerCase();
  let s = 0;
  if (vLang === want) s += 200;
  else if (vLang.split('-')[0] === want.split('-')[0]) s += 100;
  else if (vLang.startsWith('en')) s += 50;
  if (ROBOTIC.test(name)) s -= 300;
  if (PREMIUM.test(name)) s += 60;
  if (/^google/i.test(name)) s += 45;
  if (PLEASANT.test(name)) s += 40;
  if (voice.localService) s += 5;
  return s;
}

export function pickVoice(voices, lang) {
  let best = null;
  let bestScore = -Infinity;
  for (const v of voices ?? []) {
    const s = score(v, lang);
    if (s > bestScore) {
      best = v;
      bestScore = s;
    }
  }
  return bestScore > -1000 ? best : null;
}

const MALE = /\b(aaron|alex|andrew|arthur|brian|christopher|daniel|david|davis|eddy|eric|evan|george|gordon|guy|james|mark|nathan|oliver|prabhat|ravi|reed|rishi|ryan|thomas|tom|male)\b/i;

// The last-resort browser voice must be a man's too; with none installed the line stays unspoken.
export function maleVoices(voices) {
  return [...(voices ?? [])].filter((v) => MALE.test(v.name ?? '') && !/female/i.test(v.name));
}

export function speakable(text) {
  return spokenForm(text);
}
