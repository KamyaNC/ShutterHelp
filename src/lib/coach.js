export const SHOW_AFTER_MS = 300;
export const SPEAK_AFTER_MS = 500;
export const REPEAT_AFTER_MS = 3000;

const keyOf = (p) => (p ? `${p.check ?? ''}:${p.direction}` : 'none');

const IMMEDIATE = new Set(['noperson', 'ok']);

export function createHintStabilizer({ showAfterMs = SHOW_AFTER_MS } = {}) {
  let shown = null;
  let candidate = null;
  let since = 0;
  return function update(primary, t) {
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
    } else if (t - since >= showAfterMs) {
      shown = primary;
      candidate = null;
    }
    return shown;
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
