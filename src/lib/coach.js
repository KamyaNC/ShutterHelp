// How a good photographer talks: one clear instruction, given once it is clearly
// needed, not repeated every second, and never contradicting itself as the subject
// moves around a boundary. Pure functions with injected time, so they are testable.

export const SHOW_AFTER_MS = 300; // a new hint must persist this long before it replaces the old one
export const SPEAK_AFTER_MS = 500; // and this long before it is spoken (PRODUCT_PLAN §6)
export const REPEAT_AFTER_MS = 3000; // the same words are not spoken again within this time

// Hints are compared by what they ask for, not by exact wording, so "Step back"
// becoming "Step back a little" is the same instruction.
const keyOf = (p) => (p ? `${p.check ?? ''}:${p.direction}` : 'none');

// Instructions that should never wait: the photographer must know at once.
const IMMEDIATE = new Set(['noperson', 'ok']);

/** Keeps the displayed hint steady: it changes only when the new one has lasted. */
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
      shown = primary; // same instruction, take the freshest wording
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

/**
 * Decides when to speak. Returns the text to say now, or null.
 * - a hint is spoken once it has been on screen for SPEAK_AFTER_MS,
 * - the same instruction is not spoken again within REPEAT_AFTER_MS,
 * - "No person in frame" and the loading states are never spoken (they would nag),
 * - "Perfect. Hold it" is spoken once per moment.
 */
export function createSpeechPolicy({ speakAfterMs = SPEAK_AFTER_MS, repeatAfterMs = REPEAT_AFTER_MS } = {}) {
  let current = null;
  let since = 0;
  let spokenForCurrent = false;
  const lastSaid = new Map(); // key → time
  return function update(primary, t) {
    const key = keyOf(primary);
    if (key !== keyOf(current)) {
      current = primary;
      since = t;
      spokenForCurrent = false;
    }
    if (!primary || spokenForCurrent || primary.direction === 'noperson' || primary.direction === 'wait') {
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
