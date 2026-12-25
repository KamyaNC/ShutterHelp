import { isNegative, parseCommand, soundsLikeEcho } from './commands.js';
import { routeSpeech } from './assistant-route.js';
import { modePatch } from './modes.js';

// Acts on a command while the sentence is still being heard, so the camera does not wait
// about a second for the final result. Only things that are cheap to undo run early.
export const STABLE_MS = 200;
// "switch" alone may still become "switch off the fan", so it gets longer.
export const BARE_STABLE_MS = 600;
const UTTERANCE_GAP_MS = 4000;
// Android ends a sentence twice (the held guess, then the real final) with no new words between.
const SAME_FINAL_MS = 2000;
const EARLY = new Set(['camera', 'switch', 'mode', 'ev', 'look', 'hush', 'option']);
const BARE = /^(?:(?:please|now|ok|okay) )*(?:switch|flip)$/;
const DANGLING = /\b(to|the|a|an|and|or|of|my|your|for|with|at|more|less|very|no|not)$/;

const clean = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const other = (facing) => (facing === 'user' ? 'environment' : 'user');

// Where the camera ends up after a command, given where it is now.
function facingAfter(cmd, facing) {
  if (cmd.action === 'switch') return other(facing);
  if (cmd.action === 'camera') return cmd.value;
  if (cmd.action === 'mode') return modePatch(cmd.value)?.facing ?? cmd.facing ?? facing;
  return facing;
}

const keyOf = (cmd) => (cmd.action === 'mode' && cmd.value === 'selfie' ? 'camera:user' : `${cmd.action}:${cmd.name ?? ''}:${cmd.value}:${cmd.facing ?? ''}`.replace('camera::', 'camera:').replace(/:$/, ''));

// True when `cmd` asks for what was already done for this sentence.
function alreadyDone(cmd, fired) {
  if (!cmd || !fired) return false;
  const turned = fired.cmd.action === 'switch' || fired.cmd.action === 'camera' || keyOf(fired.cmd) === 'camera:user';
  if (turned && cmd.action === 'switch') return true;
  if (turned && cmd.action === 'camera') return cmd.value === fired.after;
  return keyOf(cmd) === keyOf(fired.cmd);
}

// An echo arrives while the app is talking. Words first heard this long after it stopped are the user's.
export const ECHO_TAIL_MS = 600;
// The voice says about 14 characters a second and never more than this.
const FASTEST_CHARS = 20;
const plain = (t) => ` ${clean(t)} `;

// The app hearing itself. A command is only an echo if the app just said those words in that
// order, and the sentence did not begin after it had finished. A camera request that would
// actually turn the camera is let through as well.
export function isOwnVoice(alternatives, spoken, facing, parse = parseCommand, { startedAt, endedAt, playing = true, lineAt = -Infinity } = {}) {
  if (!alternatives.some((a) => soundsLikeEcho(a, spoken))) return false;
  const commands = alternatives.filter((a) => parse(a));
  if (!commands.length) return true;
  if (!playing && startedAt != null && startedAt > endedAt + ECHO_TAIL_MS) return false;
  // "Take it" while the app is still at the start of "... Say take it to shoot": it was not there yet.
  if (startedAt != null && commands.some((a) => startedAt - lineAt < (plain(spoken).indexOf(plain(a)) / FASTEST_CHARS) * 1000)) return false;
  // A short order has to match word for word; a long one may have been slightly misheard.
  if (!commands.some((a) => plain(spoken).includes(plain(a)) || clean(a).split(' ').length > 3)) return false;
  return !alternatives.some((a) => {
    const cmd = parse(a);
    return cmd?.action === 'camera' && cmd.value !== facing && /\b(camera|cam)\b/i.test(a);
  });
}

// Commands that can follow one another in a single sentence.
const CHAINED = new Set(['camera', 'switch', 'mode', 'ev', 'look', 'option', 'shoot', 'pose', 'steady', 'voice', 'menu', 'hush', 'listen', 'ask']);
const JOIN = /(?:[,;.!]|\b(?:and then|and also|and|then|also|plus)\b)+/i;
const TOGETHER = /\b(black|nice|straight|up|down) and (white|even|level|down|up)\b/gi;
const AGAIN = /\b(brighter|darker|warmer|cooler)(?=[ ,]+\1\b)/gi;
const POLITE = /^(?:(?:please|thanks|thank you|for me|now|too|as well|again|okay|ok|yeah|hey|so) ?)*$/;
const CORRECTING = /^(?:no\b(?! (?:grid|filter|auto|more))|actually|wait|sorry|i mean|rather)\b/;
const SWITCHED = /\b(on|off|show|hide|remove|no|stop|enable|disable|start|without)\b/i;

// "flip the camera and make it brighter" → one part per command, in order. Anything that is
// not clearly a list of commands stays one sentence. `open` drops a last piece that is still
// being said.
export function splitCommands(text, parse = parseCommand, { open = false } = {}) {
  const one = [{ text, cmd: parse(text) }];
  const pieces = String(text ?? '')
    .replace(TOGETHER, '$1_$2')
    .replace(AGAIN, '$1,')
    .split(JOIN)
    .map((p) => p.replace(/_/g, ' and ').trim())
    .filter((p) => !POLITE.test(clean(p)));
  const parts = [];
  for (const [i, piece] of pieces.entries()) {
    const cmd = parse(piece);
    if (isNegative(piece)) {
      if (!parts.length) return one;
      break;
    }
    if (parts.length && CORRECTING.test(clean(piece))) return one;
    if (cmd && CHAINED.has(cmd.action)) parts.push({ text: piece, cmd });
    else if (!(open && parts.length && i === pieces.length - 1)) return one;
  }
  // "turn the grid and auto capture off": the on or off belongs to both.
  for (const [i, p] of parts.entries()) {
    if (p.cmd.action !== 'option' || SWITCHED.test(p.text)) continue;
    // A piece with its own "turn" may still be going to say "off": it only borrows from what follows.
    const near = [parts[i + 1], /\b(turn|switch)\b/i.test(p.text) ? null : parts[i - 1]].find((q) => q?.cmd.action === 'option' && SWITCHED.test(q.text));
    if (near) parts[i] = { text: `${p.text} ${near.cmd.value ? 'on' : 'off'}`, cmd: { ...p.cmd, value: near.cmd.value } };
  }
  if (parts.length > 1) return parts;
  return pieces.length > 1 && parts.length === 1 && open ? parts : one;
}

export function createEarlyCommands(parse = parseCommand) {
  let heardAt = -Infinity;
  let pending = null;
  let fired = []; // what this sentence has already done: [{ cmd, before, after }]
  let snapshot; // the app's settings from before the first of them
  let ended = { said: null, at: -Infinity };

  const reset = () => {
    heardAt = -Infinity;
    pending = null;
    fired = [];
    snapshot = undefined;
  };
  const expire = (now) => {
    if (now - heardAt > UTTERANCE_GAP_MS) reset();
  };
  // How many of the leading parts were already done.
  const doneCount = (parts) => {
    let n = 0;
    while (n < parts.length && n < fired.length && alreadyDone(parts[n].cmd, fired[n])) n++;
    return n;
  };
  const eligible = ({ text, cmd }) =>
    cmd &&
    EARLY.has(cmd.action) &&
    (cmd.action !== 'option' || (cmd.name === 'grid' && (SWITCHED.test(text) || !/\b(turn|switch)\b/i.test(text)))) && // "turn the grid" may still end in "off"
    !isNegative(text) &&
    !DANGLING.test(clean(text)) &&
    routeSpeech(text, cmd, { aiOn: true }) === 'local';

  return {
    reset,
    acted: () => fired.length > 0,
    // Returns how many ms from now `due` should be asked, or null.
    partial(text, now) {
      expire(now);
      heardAt = now;
      const parts = splitCommands(text, parse, { open: true });
      const from = doneCount(parts);
      const fresh = [];
      for (const p of parts.slice(from)) {
        if (!eligible(p) || (parts.length === 1 && fired.length > 1 && fired.some((f) => alreadyDone(p.cmd, f)))) break;
        fresh.push(p);
      }
      if (!fresh.length) {
        pending = null;
        return null;
      }
      const said = fresh.map((p) => clean(p.text)).join(' and ');
      if (pending?.said !== said) {
        const wait = BARE.test(said) ? BARE_STABLE_MS : STABLE_MS;
        pending = { parts: fresh, from, said, text: fresh.map((p) => p.text).join(' and '), at: now + wait };
      }
      return Math.max(0, pending.at - now);
    },
    // The words to act on now, once they have stood still long enough.
    // `state` is handed back by an 'undo', to restore what a camera turn alone does not.
    due(now, facing, state) {
      if (!pending || now < pending.at) return null;
      const { parts, from, text } = pending;
      pending = null;
      if (!fired.length) snapshot = state;
      const before = fired[0]?.before ?? facing;
      let cam = fired.at(-1)?.after ?? facing;
      parts.forEach(({ cmd }, i) => {
        cam = facingAfter(cmd, cam);
        fired[from + i] = { cmd, before, after: cam };
      });
      return text;
    },
    // The finished sentence: 'pass' (handle it as usual), 'skip' (already done) or
    // 'undo' (it turned into something that was never a command).
    final(alternatives, now) {
      const unheard = heardAt === -Infinity;
      const said = clean(alternatives[0]);
      const again = unheard && now - ended.at < SAME_FINAL_MS && said === ended.said;
      ended = { said, at: now };
      if (again) return { type: 'skip' };
      expire(now);
      const done = fired;
      const state = snapshot;
      const count = (a) => doneCount(splitCommands(a, parse));
      const text = alternatives.find((a) => parse(a)) ?? alternatives[0] ?? '';
      const parts = splitCommands(text, parse);
      const n = count(text);
      const chained = done.length > 1 || parts.length > 1;
      // Heard again: any of the recogniser's guesses asks only for what was already done.
      const repeats = alternatives.some((a) => {
        const list = splitCommands(a, parse);
        return list.every((p) => p.cmd && !isNegative(p.text)) && count(a) === list.length;
      });
      reset();
      if (!done.length) return { type: 'pass', text };
      // A list whose first part was a command keeps what it did.
      if (chained && (parts.length > 1 || parse(text.split(JOIN)[0]))) {
        const rest = parts.slice(n).filter((p) => p.cmd && !isNegative(p.text));
        return rest.length && !repeats ? { type: 'pass', text: rest.map((p) => p.text).join(' and ') } : { type: 'skip' };
      }
      const cmd = parse(text);
      const last = done[0];
      if (repeats && (!cmd || alreadyDone(cmd, last)) && !isNegative(text)) return { type: 'skip' };
      if (!cmd || cmd.action === 'offtopic' || isNegative(text)) {
        const turned = done.at(-1).after !== last.before;
        return turned || state !== undefined ? { type: 'undo', facing: last.before, ...(state !== undefined && { state }) } : { type: 'skip' };
      }
      return alreadyDone(cmd, last) ? { type: 'skip' } : { type: 'pass', text };
    },
  };
}
