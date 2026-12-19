export const PROGRESS_LINES = ["That's better... a little more, please.", 'Nearly there... just slightly more.', 'A little more, I think.'];
export const REPEAT_LINES = ['Just a little more, please.', 'Slightly more... no rush.'];
export const MAX_REPEATS = 3;
export const OVERSHOOT_LINE = "That's a little too far... back slightly, please.";
export const SETTLED_LINES = ["That's right, thank you... please hold it there.", "Perfect... that's the spot. Hold it there."];

export const SETTLE_MS = 1400;
export const GAP_MS = 2200;
export const REPEAT_MS = 4500;
export const OVERSHOOT_MS = 4500;
export const FIXED_RECENTLY_MS = 8000;

const SILENT = new Set(['noperson', 'loading', 'wait']);
const OPPOSITE = { left: 'right', right: 'left', up: 'down', down: 'up', closer: 'back', back: 'closer', raise: 'lower', lower: 'raise', cw: 'ccw', ccw: 'cw' };
const PLAIN_OK = new Set(['Perfect. Hold it']);

const keyOf = (p) => (p ? `${p.check ?? ''}:${p.direction}` : 'none');

export function createHumanCoach({ settleMs = SETTLE_MS, gapMs = GAP_MS, repeatMs = REPEAT_MS, overshootMs = OVERSHOOT_MS } = {}) {
  let current = null;
  let since = 0;
  let spoken = null;
  let turn = 0;

  const remember = (primary, t, score) => {
    const key = keyOf(primary);
    const repeats = spoken?.key === key ? spoken.repeats + 1 : 0;
    spoken = { key, dir: primary.direction, at: t, score, repeats };
  };

  function next(primary, { t, score = 0, busy = false, endedAt = -Infinity } = {}) {
    const key = keyOf(primary);
    if (key !== keyOf(current)) {
      current = primary;
      since = t;
    }
    if (!primary || SILENT.has(primary.direction)) return null;
    if (busy || t - endedAt < gapMs) return null;
    const ok = primary.direction === 'ok';
    if (t - since < (ok ? 400 : settleMs)) return null;

    if (ok) {
      if (spoken?.key === key) return null;
      const fixedRecently = spoken && spoken.dir !== 'ok' && t - spoken.at < FIXED_RECENTLY_MS;
      remember(primary, t, score);
      return fixedRecently && PLAIN_OK.has(primary.text) ? SETTLED_LINES[turn++ % SETTLED_LINES.length] : primary.text;
    }

    if (spoken?.key === key) {
      const improving = score > spoken.score + 0.03;
      if (!improving && spoken.repeats >= MAX_REPEATS - 1) return null;
      if (t - spoken.at < repeatMs * 2 ** spoken.repeats) return null;
      const line = improving ? PROGRESS_LINES[turn % PROGRESS_LINES.length] : REPEAT_LINES[turn % REPEAT_LINES.length];
      turn++;
      remember(primary, t, score);
      return line;
    }

    if (spoken && OPPOSITE[spoken.dir] === primary.direction && t - spoken.at < overshootMs) {
      remember(primary, t, score);
      return OVERSHOOT_LINE;
    }

    remember(primary, t, score);
    return primary.text;
  }

  next.prime = (primary, t, score = 0) => {
    current = primary;
    since = t;
    if (primary) remember(primary, t, score);
  };
  next.reset = () => {
    current = null;
    spoken = null;
  };
  return next;
}
