import { opposite } from './humanize.js';

export const SHOW_AFTER_MS = 300;
export const SPEAK_AFTER_MS = 500;
export const REPEAT_AFTER_MS = 3000;

const keyOf = (p) => (p ? `${p.check ?? ''}:${p.direction}` : 'none');

const IMMEDIATE = new Set(['noperson', 'ok']);

export const REVERSE_AFTER_MS = 1500; // "left" straight after "right" must really be meant
const REVERSE_MEMORY_MS = 3000;

export function createHintStabilizer({ showAfterMs = SHOW_AFTER_MS } = {}) {
  let moved = null; // the last direction shown: { direction, at }
  let shown = null;
  let candidate = null;
  let since = 0;
  const update = (primary, t) => {
    if (!shown || IMMEDIATE.has(primary?.direction)) {
      shown = primary;
      candidate = null;
      return shown;
    }
    if (keyOf(primary) === keyOf(shown)) {
      shown = primary;
      candidate = null;
      return shown;
    }
    if (keyOf(primary) !== keyOf(candidate)) {
      candidate = primary;
      since = t;
    } else {
      const reversing = moved && opposite(moved.direction, primary?.direction) && t - moved.at < REVERSE_MEMORY_MS;
      if (t - since >= (reversing ? REVERSE_AFTER_MS : showAfterMs)) {
        shown = primary;
        candidate = null;
      }
    }
    return shown;
  };
  return (primary, t) => {
    const out = update(primary, t);
    if (out && !IMMEDIATE.has(out.direction)) moved = { direction: out.direction, at: t };
    return out;
  };
}

export function createSpeechPolicy({ speakAfterMs = SPEAK_AFTER_MS, repeatAfterMs = REPEAT_AFTER_MS } = {}) {
  let current = null;
  let since = 0;
  let spokenForCurrent = false;
  const lastSaid = new Map();
  return function update(primary, t) {
    const key = keyOf(primary);
    if (key !== keyOf(current)) {
      current = primary;
      since = t;
      spokenForCurrent = false;
    }
    if (!primary || spokenForCurrent || primary.direction === 'noperson' || primary.direction === 'loading' || primary.direction === 'wait') {
      return null;
    }
    if (t - since < speakAfterMs) return null;
    const last = lastSaid.get(key);
    if (last != null && t - last < repeatAfterMs) return null;
    spokenForCurrent = true;
    lastSaid.set(key, t);
    return primary.text;
  };
}
