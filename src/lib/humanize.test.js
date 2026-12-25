import test from 'node:test';
import assert from 'node:assert/strict';
import { createHumanCoach, GAP_MS, OVERSHOOT_LINE, PROGRESS_LINES, REPEAT_LINES, REPEAT_MS, SETTLE_MS, SETTLED_LINES, COACH_LINES, OPPOSITE_MS, VARIANTS } from './humanize.js';

const right = { direction: 'right', check: 'horizontal', text: 'Pan right a little' };
const left = { direction: 'left', check: 'horizontal', text: 'Pan left a little' };
const ok = { direction: 'ok', text: 'Perfect. Hold it' };

test('waits for an instruction to settle before speaking it', () => {
  const c = createHumanCoach();
  assert.equal(c(right, { t: 0 }), null);
  assert.equal(c(right, { t: SETTLE_MS - 100 }), null);
  assert.equal(c(right, { t: SETTLE_MS }), 'Pan right a little');
});

test('never talks over itself and leaves a breath between lines', () => {
  const c = createHumanCoach();
  c(right, { t: 0 });
  assert.equal(c(right, { t: SETTLE_MS, busy: true }), null);
  assert.equal(c(right, { t: SETTLE_MS + 10, endedAt: SETTLE_MS }), null);
  assert.equal(c(right, { t: SETTLE_MS + GAP_MS, endedAt: SETTLE_MS }), 'Pan right a little');
});

test('says "a bit more" instead of repeating when the user is getting closer', () => {
  const c = createHumanCoach();
  c(right, { t: 0, score: 0.2 });
  c(right, { t: SETTLE_MS, score: 0.2 });
  const t = SETTLE_MS + REPEAT_MS;
  assert.ok(PROGRESS_LINES.includes(c(right, { t, score: 0.6 })));
});

test('an ignored tip is said once more in other words, then dropped', () => {
  const c = createHumanCoach();
  c(right, { t: 0, score: 0.2 });
  assert.equal(c(right, { t: SETTLE_MS, score: 0.2 }), 'Pan right a little');
  let t = SETTLE_MS + REPEAT_MS;
  assert.ok(VARIANTS['Pan right a little'].includes(c(right, { t, score: 0.2 })));
  // Every tenth of a second for the two minutes after the reminder, then for much longer.
  for (let ms = 100; ms <= 120000; ms += 100) assert.equal(c(right, { t: t + ms, score: 0.2 }), null, 'no second reminder');
  for (let k = 1; k <= 20; k++) assert.equal(c(right, { t: t + k * 10 * REPEAT_MS, score: 0.2 }), null, 'never nags');
});

test('no line sounds intimate or pushy', () => {
  const all = [...PROGRESS_LINES, ...REPEAT_LINES, ...SETTLED_LINES, ...COACH_LINES, OVERSHOOT_LINE].join(' ').toLowerCase();
  for (const w of ['keep going', 'lovely', 'oops', 'baby', 'sexy', 'gorgeous']) assert.ok(!all.includes(w), w);
});

test('an overshoot gets "too far, come back" instead of a robotic opposite order', () => {
  const c = createHumanCoach();
  c(right, { t: 0 });
  c(right, { t: SETTLE_MS });
  c(left, { t: SETTLE_MS + 500 });
  assert.equal(c(left, { t: SETTLE_MS + 500 + SETTLE_MS }), null, 'never the other way straight after');
  assert.equal(c(left, { t: SETTLE_MS + OPPOSITE_MS }), OVERSHOOT_LINE);
});

test('a quick flicker to the opposite direction is never spoken', () => {
  const c = createHumanCoach();
  c(right, { t: 0 });
  c(right, { t: SETTLE_MS });
  assert.equal(c(left, { t: SETTLE_MS + 300 }), null);
  assert.equal(c(right, { t: SETTLE_MS + 600 }), null);
});

test('after a correction, reaching the target sounds like a person noticing it', () => {
  const c = createHumanCoach();
  c(right, { t: 0 });
  c(right, { t: SETTLE_MS });
  c(ok, { t: SETTLE_MS + 3000 });
  assert.ok(SETTLED_LINES.includes(c(ok, { t: SETTLE_MS + 3500 })));
  assert.equal(c(ok, { t: SETTLE_MS + 9000 }), null);
});

test('waiting and no-person states stay silent', () => {
  const c = createHumanCoach();
  for (const direction of ['wait', 'noperson', 'loading']) assert.equal(c({ direction, text: 'x' }, { t: 99999 }), null);
});

test('prime makes the coach treat a line as already said', () => {
  const c = createHumanCoach();
  c.prime(right, 0, 0.1);
  assert.equal(c(right, { t: SETTLE_MS + 100, score: 0.1 }), null);
});
