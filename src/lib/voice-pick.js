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

const GENTLE = {
  'Perfect. Hold it': 'Perfect. Hold it right there.',
  'The face is too dark': 'A little more light on the face, please.',
  'The face is too bright': 'The face is a bit bright.',
  'Too dark': 'It’s a little dark.',
  'Too bright': 'It’s a little bright.',
  'Raise the phone to eye level': 'Bring the phone up to eye level.',
};

export function speakable(text) {
  if (!text) return text;
  if (GENTLE[text]) return GENTLE[text];
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}
