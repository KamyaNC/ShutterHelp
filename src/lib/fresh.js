// The same thing said a little differently each time, like a person would. What was said last is
// remembered on the phone, so the app does not open with the same words twice in a row.
import { ALREADY_BACK, BACK_ASK, TAKEN } from './assistant-lines.js';
import { ASK_LINE, modeLine } from './modes.js';

const KEY = 'shutterhelp.fresh.v1';
const SETS = {
  [BACK_ASK]: [BACK_ASK, 'Okay. Who are we photographing?', "There we are. Who's in this one?"],
  [ALREADY_BACK]: [ALREADY_BACK],
  [ASK_LINE]: [ASK_LINE, "What are we making today?", "Who's in the picture today?"],
  [TAKEN]: [TAKEN, "Nice, we've got that one.", 'And done. Nice one.', "There, that one's in your photos."],
  [modeLine('portrait')]: [modeLine('portrait'), 'Okay, bring them into the frame.', "Great, let's see them."],
  [modeLine('selfie')]: [modeLine('selfie'), "Okay, let's see you.", 'Nice, come into the frame.'],
};
export const TAKEN_LINES = SETS[TAKEN];
export const FRESH_LINES = Object.values(SETS).flat();

const phone = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined; // storage blocked: still changes within this visit
  }
};
let said = null;
// One of the list at random, but none of the last half of them.
export function pick(name, list, { store = phone(), rnd = Math.random } = {}) {
  if (list.length < 2) return list[0];
  if (!said) {
    try {
      said = JSON.parse(store?.getItem(KEY)) ?? {};
    } catch {
      said = {};
    }
  }
  const last = Array.isArray(said[name]) ? said[name] : [];
  const free = list.map((_, i) => i).filter((i) => !last.includes(i));
  const i = free[Math.floor(rnd() * free.length)] ?? 0;
  said[name] = [...last, i].slice(-Math.max(1, Math.floor(list.length / 2)));
  try {
    store?.setItem(KEY, JSON.stringify(said));
  } catch {
    // private mode
  }
  return list[i];
}
export const fresh = (line, options) => (SETS[line] ? pick(line, SETS[line], options) : line);
