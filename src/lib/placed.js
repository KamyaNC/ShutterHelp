const RAD = Math.PI / 180;

const STILL_MS = 1500;
const STILL_DEG = 0.4;
const SETTLING_MS = 400;
const SWAY_SHARE = 0.6;
const MOVED_DEG = 2;

function gravity({ beta, gamma }) {
  const b = beta * RAD;
  const g = gamma * RAD;
  return [Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}
const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / RAD;

export function createSteadySensor() {
  let history = [];
  let steady = false;
  let settling = false;
  let rest = null;
  function update(o, t) {
    settling = false;
    if (!Number.isFinite(o?.beta) || !Number.isFinite(o?.gamma)) {
      history = [];
      steady = false;
      return null;
    }
    const g = gravity(o);
    history.push({ g, t });
    while (history.length > 1 && t - history[1].t >= STILL_MS) history.shift();
    if (steady) {
      const swaying = history.filter((x) => angleBetween(x.g, rest) > STILL_DEG).length;
      if (angleBetween(g, rest) > MOVED_DEG || swaying > history.length * SWAY_SHARE) {
        steady = false;
        history = [{ g, t }];
      }
      return steady;
    }
    const stillSince = (ms) => t - history[0].t >= ms && history.every((x) => t - x.t > ms || angleBetween(x.g, g) <= STILL_DEG);
    if (stillSince(STILL_MS)) {
      steady = true;
      rest = g;
      history = [{ g, t }];
    } else settling = stillSince(SETTLING_MS);
    return steady;
  }
  update.settling = () => settling;
  return update;
}

const MOVING_MS = 5000;
const IMAGE_LOST_MS = 1500;

export function createPlacement() {
  let phase = null;
  let since = null;
  return function update({ sensor = null, image = false, setup = 'auto' }, t) {
    if (setup === 'handheld') {
      phase = 'hand';
      return { phase, justPlaced: false };
    }
    if (phase == null || (setup === 'stand' && phase === 'hand')) {
      phase = setup === 'stand' ? 'placed' : 'hand';
      since = null;
    }
    const still = sensor ?? image;
    let justPlaced = false;
    if (phase === 'placed') {
      if (sensor === true || (sensor == null && (image || setup === 'stand'))) since = null;
      else if (sensor === false) {
        if (setup !== 'stand' || since !== 'shaky') {
          phase = 'moving';
          since = t;
        }
      } else if (since == null) since = t;
      else if (t - since >= IMAGE_LOST_MS) phase = 'hand';
    } else if (still) {
      phase = 'placed';
      since = null;
      justPlaced = true;
    } else if (phase === 'moving' && t - since >= MOVING_MS) {
      phase = setup === 'stand' ? 'placed' : 'hand';
      since = setup === 'stand' ? 'shaky' : null;
    }
    return { phase, justPlaced };
  };
}

export const STEADY_LINE = 'Good. The phone is steady now';
export const MOVING_TEXT = 'Set the phone down and let it rest';

const some = (hint) => / a little\b/.test(hint.text);
const MOVE = {
  closer: (h) => ['come-closer', some(h) || /step a little closer/.test(h.text) ? 'Come a little closer' : 'Come closer'],
  back: (h) => ['go-back', / a little$/.test(h.text) ? 'Take a small step back' : 'Take a step back'],
  exposure: (h) => {
    if (/bright$/.test(h.text)) return ['light-less', 'Turn slightly away from the light'];
    return ['light-more', /^Backlit/.test(h.text) ? 'Turn toward the light' : 'Move toward the light'];
  },
};
const LEVEL = 'Please set the phone up straight';
const HEIGHT = (dir, little) => `Please set the phone up ${little ? 'a little ' : ''}${dir}`;
const HEIGHT_OK = 0.5;

function sideways(hint, swap) {
  const person = hint.direction === 'right' ? 'right' : 'left';
  const phone = person === 'right' ? 'left' : 'right';
  return swap
    ? [`setup-${phone}`, `Please set the phone up ${some(hint) ? 'a little' : 'more'} to your ${phone}`]
    : [`move-${person}`, `Move ${some(hint) ? 'a little ' : ''}to your ${person}`];
}

function translate(check, swapSide) {
  const h = check.hint;
  if (check.id === 'horizontal') return sideways(h, swapSide);
  if (check.id === 'level') return ['setup-level', LEVEL];
  const little = check.closeness > 0;
  if (h.direction === 'up') return ['setup-higher', HEIGHT('higher', little)];
  if (h.direction === 'down') return ['setup-lower', HEIGHT('lower', check.id === 'crop' || little)];
  if (h.direction === 'raise') return ['setup-higher', HEIGHT('higher', true)];
  if (h.direction === 'lower') return ['setup-lower', HEIGHT('lower', true)];
  return MOVE[h.direction]?.(h) ?? [h.direction, h.text];
}

export function placedChecks(checks, { swapSide = false, acceptSetup = false } = {}) {
  return checks.map((c) => {
    if (!c.hint) return c;
    if (c.id === 'eyes' && c.closeness >= HEIGHT_OK) return { ...c, closeness: 1, hint: null };
    const [direction, text] = translate(c, swapSide);
    if (acceptSetup && c.id !== 'horizontal' && direction.startsWith('setup-')) return { ...c, closeness: 1, hint: null };
    return { ...c, hint: { direction, text } };
  });
}

const ACCEPT_MS = 12000;
const PERSON_MS = 6000;
const PHONE_MS = 8000;

export function createSetupCoach() {
  let asked = 0;
  let last = null;
  let sideSince = null;
  let acceptSetup = false;
  return {
    update(hints, t) {
      const top = hints[0];
      const side = top?.check === 'horizontal';
      if (top?.direction.startsWith('setup-') && !side && last != null) asked += t - last;
      last = t;
      if (asked >= ACCEPT_MS) acceptSetup = true;
      if (!side) sideSince = null;
      else if (sideSince == null) sideSince = t;
      const swapSide = side && (t - sideSince) % (PERSON_MS + PHONE_MS) >= PERSON_MS;
      return { swapSide, acceptSetup };
    },
    reset() {
      asked = 0;
      last = null;
      sideSince = null;
      acceptSetup = false;
    },
  };
}

export const PLACED_OK = 'Great. Hold that pose';
export const FACE_CAMERA = 'Turn your face slightly toward the camera';

export function placedLines() {
  const out = [STEADY_LINE, PLACED_OK, FACE_CAMERA, LEVEL];
  out.push('Come closer', 'Come a little closer', 'Take a step back', 'Take a small step back');
  out.push('Turn slightly away from the light', 'Turn toward the light', 'Move toward the light');
  for (const dir of ['higher', 'lower']) out.push(HEIGHT(dir, true), HEIGHT(dir, false));
  for (const direction of ['left', 'right']) {
    for (const text of ['Pan', 'Pan a little']) {
      out.push(sideways({ direction, text }, false)[1], sideways({ direction, text }, true)[1]);
    }
  }
  return out;
}
