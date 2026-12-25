// Decides when the coach speaks and in which words, like a friend standing beside you:
// one suggestion, said once more in other words if ignored, then let go. Never one way and
// straight back the other, and a quiet "that's it" when you get there.

export const PROGRESS_LINES = ["That's better, a bit more.", 'Nearly there.', 'Getting there, a touch more.'];
export const REPEAT_LINES = ['Same way, just a bit more.', 'Still a little more that way, no rush.'];
export const OVERSHOOT_LINE = 'A bit far now, come back a touch.';
export const SETTLED_LINES = ["Yep, that's it. Hold it there.", "There you go, that's the spot.", "That's it, hold it right there.", 'Nice, that works. Stay like that.'];
export const READY_LINES = ["That's looking good, hold it there.", 'Nice frame, stay just like that.'];

// Other words for the same instruction, keyed by the on-screen text, so who moves stays right.
export const VARIANTS = {
  'Pan right': ['Bring the phone round to the right.', 'Swing it over to the right.'],
  'Pan right a little': ['Just a touch to the right.', 'Nudge it right a bit.'],
  'Pan left': ['Bring the phone round to the left.', 'Swing it over to the left.'],
  'Pan left a little': ['Just a touch to the left.', 'Nudge it left a bit.'],
  'Tilt the phone up': ['Tip it up a bit.'],
  'Tilt the phone up a little': ['Tip it up a touch.'],
  'Tilt the phone down': ['Tip it down a bit.'],
  'Tilt the phone down a little': ['Tip it down a touch.'],
  'Step closer': ['Move in a bit closer.'],
  'Step a little closer': ['In a touch closer.', 'Edge in a little.'],
  'Step back': ['Back up a bit.'],
  'Step back a little': ['Back a touch.', 'Ease back a little.'],
  'Move right': ['Shift over to the right.'],
  'Move right a little': ['A touch to the right.', 'Slide right a little.'],
  'Move left': ['Shift over to the left.'],
  'Move left a little': ['A touch to the left.', 'Slide left a little.'],
  'Bring the phone closer': ['Bring it in a bit.'],
  'Bring the phone a little closer': ['Bring it in a touch.'],
  'Hold the phone further away': ['Stretch it out a bit more.'],
  'Hold the phone a little further away': ['Out a touch more.'],
  'Move to your left': ['Shift over to your left.'],
  'Move a little to your left': ['A touch to your left.'],
  'Move to your right': ['Shift over to your right.'],
  'Move a little to your right': ['A touch to your right.'],
  'Come closer': ['Come on in a bit.'],
  'Come a little closer': ['A touch closer.'],
  'Take a step back': ['Back up a step for me.'],
  'Take a small step back': ['Just a touch further back.'],
};

// A reason is only offered for the check that measured it, so it is always true.
const REASONS = {
  'eyes:Tilt the phone up': 'Tip it up, so there is some room above the head.',
  'eyes:Tilt the phone up a little': 'Up a touch, so there is some room above the head.',
  'eyes:Tilt the phone down': 'Tip it down, there is a lot of empty space up top.',
  'eyes:Tilt the phone down a little': 'Down a touch, there is some spare space up top.',
  'distance:Step closer': 'Come in closer, there is a lot of empty space around.',
  'distance:Step a little closer': 'In a little, so there is less empty space around.',
  'distance:Step back': 'Step back, it is very tight in the frame.',
  'distance:Step back a little': 'Back a little, so it is not so tight.',
  'distance:Bring the phone closer': 'Bring it in, there is a lot of empty space around.',
  'distance:Bring the phone a little closer': 'In a little, so there is less empty space around.',
  'distance:Hold the phone further away': 'Hold it further out, it is very tight in the frame.',
  'distance:Hold the phone a little further away': 'Out a little, so it is not so tight.',
};

export const COACH_LINES = [...Object.values(VARIANTS).flat(), ...Object.values(REASONS)];

export const SETTLE_MS = 1200;
export const OK_SETTLE_MS = 500;
export const BLIP_MS = 400; // a shorter change of mind is measurement noise
export const GAP_MS = 2200;
export const OK_GAP_MS = 800;
export const BETWEEN_MS = 4000;
export const REPEAT_MS = 6000;
export const PROGRESS_MS = 4500;
export const OPPOSITE_MS = 6500;
export const RESOLVED_MS = 3000;
export const OK_AGAIN_MS = 10000;
export const FIXED_RECENTLY_MS = 20000;
export const TIPS_PER_MINUTE = 6;
export const LINES_PER_MINUTE = 8;
const MAX_PROGRESS = 1; // one follow-up per tip: either this or the reminder
const IMPROVED = 0.05; // smaller changes in the score are only the measurement moving
export const COMPLIMENT_AFTER_MS = 4000;

const SILENT = new Set(['noperson', 'loading', 'wait']);
const PAIRS = [['left', 'right'], ['up', 'down'], ['closer', 'back'], ['raise', 'lower'], ['cw', 'ccw'], ['move-left', 'move-right'], ['setup-left', 'setup-right'], ['setup-higher', 'setup-lower'], ['come-closer', 'go-back'], ['light-more', 'light-less']];
const OPPOSITE = Object.fromEntries(PAIRS.flatMap(([a, b]) => [[a, b], [b, a]]));

// In stand mode "move to your right" and "set the phone up to your left" ask for the same thing.
const SAME_NEED = { 'setup-left': 'move-right', 'setup-right': 'move-left' };
const dirOf = (p) => SAME_NEED[p.direction] ?? p.direction;
const keyOf = (p) => `${p.check ?? ''}:${dirOf(p)}`;
const SCORE_SMOOTH_MS = 800;
export const opposite = (a, b) => OPPOSITE[a] === b;

export function createHumanCoach({ settleMs = SETTLE_MS, gapMs = GAP_MS, repeatMs = REPEAT_MS } = {}) {
  let held = null; // the instruction that has lasted: { key, since }
  let other = null; // a different one that may only be a blip
  let tips = new Map(); // key -> { count, progress, at, score }
  let lines = []; // { at, ok }
  let lastDir = null; // { dir, at }
  let lastText = null;
  let okSaidAt = -Infinity;
  let okSaid = false;
  let avg = null; // the score with the flicker taken out: { value, at }
  const used = new Map();

  const rotate = (slot, options) => {
    const n = used.get(slot) ?? 0;
    used.set(slot, n + 1);
    const text = options[n % options.length];
    return text === lastText && options.length > 1 ? rotate(slot, options) : text;
  };
  const wordings = (p) => {
    const why = REASONS[`${p.check}:${p.text}`];
    return [p.text, ...(why ? [why] : []), ...(VARIANTS[p.text] ?? [])];
  };

  const said = (text, t, ok = false) => {
    lines.push({ at: t, ok });
    lastText = text;
    return text;
  };

  function next(primary, { t, score = 0, busy = false, endedAt = -Infinity } = {}) {
    if (!primary) return null;
    const key = keyOf(primary);
    if (!held) held = { key, since: t };
    if (key === held.key) other = null;
    else {
      if (other?.key !== key) other = { key, since: t };
      if (t - other.since < BLIP_MS) return null;
      held = other;
      other = null;
    }
    const mix = avg && avg.key === key ? 1 - Math.exp(-(t - avg.at) / SCORE_SMOOTH_MS) : 1;
    avg = { key, at: t, value: mix === 1 ? score : avg.value + (score - avg.value) * mix };
    const level = avg.value;
    const lasted = t - held.since;
    const ok = primary.direction === 'ok';
    // Gone, or sorted out: what was said about it before no longer counts.
    if (lasted >= RESOLVED_MS && (ok || primary.direction === 'noperson')) {
      tips.clear();
      if (!ok) okSaid = false;
    } else if (lasted >= RESOLVED_MS && !SILENT.has(primary.direction)) okSaid = false;
    if (SILENT.has(primary.direction) || busy || t - endedAt < (ok ? OK_GAP_MS : gapMs)) return null;
    lines = lines.filter((l) => t - l.at < 60000);
    if (lines.length >= LINES_PER_MINUTE) return null;

    if (ok) {
      if (lasted < OK_SETTLE_MS || okSaid || t - okSaidAt < OK_AGAIN_MS) return null;
      okSaid = true;
      okSaidAt = t;
      if (lastDir && t - lastDir.at < FIXED_RECENTLY_MS) return said(rotate('settled', SETTLED_LINES), t, true);
      return said(rotate('ready', [primary.text, ...READY_LINES]), t, true);
    }

    if (lasted < settleMs) return null;
    const dir = dirOf(primary);
    if (lastDir && opposite(lastDir.dir, dir) && t - lastDir.at < OPPOSITE_MS) return null;
    const tip = tips.get(key);
    const prompt = primary.direction === 'prompt'; // "now smile" is part of taking the photo
    let text;
    if (!tip) {
      const recent = lines.at(-1)?.at ?? -Infinity;
      if (!prompt && (t - recent < BETWEEN_MS || lines.filter((l) => !l.ok).length >= TIPS_PER_MINUTE)) return null;
      const back = lastDir && opposite(lastDir.dir, dir) && t - lastDir.at < FIXED_RECENTLY_MS;
      text = back ? OVERSHOOT_LINE : rotate(primary.text, wordings(primary));
      if (text === lastText) return null;
      tips.set(key, { count: 1, progress: 0, at: t, score: level, text: primary.text });
    } else {
      const improving = level > tip.score + IMPROVED;
      if (improving && tip.count < 2 && tip.progress < MAX_PROGRESS && t - tip.at >= PROGRESS_MS) {
        text = rotate('progress', PROGRESS_LINES);
        tip.progress++;
      } else if (!improving && tip.count < 2 && !tip.progress && t - tip.at >= repeatMs) {
        const again = wordings(primary);
        // The screen may already be asking the same thing another way; that will do.
        if (primary.text !== tip.text && dir !== primary.direction) text = primary.text;
        else text = again.length > 1 ? rotate(primary.text, again) : rotate('again', REPEAT_LINES);
        if (text === lastText) return null;
        tip.count++;
      } else return null;
      tip.at = t;
      tip.score = level;
    }
    okSaid = false;
    lastDir = { dir, at: t };
    return said(text, t);
  }

  next.prime = (primary, t, score = 0) => {
    if (!primary) return;
    const key = keyOf(primary);
    held = { key, since: t };
    other = null;
    tips.set(key, { count: 1, progress: 0, at: t, score, text: primary.text });
    lastDir = { dir: dirOf(primary), at: t };
    avg = { key, at: t, value: score };
    said(primary.text, t);
  };
  return next;
}
