// Motion-blur (panning) coach. Everything runs on the phone: the pan speed comes from
// block matching between video frames (pan-track.js), not from a server.
//
// Speeds are in frame widths per second. A slow, even sweep of about a third to two
// thirds of the frame per second gives a clear blur over the ~0.4 s the shot stacks.

export const SPEED_MIN = 0.07; // below this the phone counts as still
export const SPEED_LO = 0.22;
export const SPEED_HI = 0.75;
export const SMOOTH_MIN = 0.8; // direction consistency, 1 = perfectly straight
export const STEADY_MS = 500; // in the sweet spot this long → take the shot
export const REACT_MS = 300; // a problem must last this long before it is mentioned
export const SWITCH_GAP_MS = 900; // a new correction can follow the last line this soon
export const REPEAT_GAP_MS = 2000; // the same correction is repeated while it lasts
export const REST_MS = 3500; // after a shot, wait before coaching the next one
export const SAY_GAP_MS = REPEAT_GAP_MS;

// Short, live lines: said while the phone moves, so they must be quick to hear.
export const MOTION_LINES = {
  start: 'Ask them to stay still... then pan the phone slowly, right to left, top to bottom, or diagonally.',
  startSelfie: 'Hold still yourself... and move the phone slowly, right to left, or top to bottom.',
  slow: ['A bit faster.', 'Faster... keep it even.'],
  fast: ['Slower...', 'A little slower, please.'],
  jerky: ['Smoother...', 'Nice and even...'],
  good: 'Yes... hold that speed.',
  stopped: 'Keep moving, slowly.',
  taken: 'Got it... thank you. Move again for another one.',
};

export const MOTION_TEXT = {
  start: 'Model stays still. Pan slowly: across, down or diagonal',
  startSelfie: 'Hold still. Move the phone slowly across or down',
  still: 'Start a slow, even pan',
  slow: 'A bit faster',
  fast: 'Slower',
  jerky: 'Smoother, nice and even',
  good: 'Hold that speed',
  shooting: 'Capturing the blur…',
  taken: 'Got it. Pan again for another',
};

export const MOTION_VOICE_LINES = Object.values(MOTION_LINES).flat();

// Smooths per-frame shifts into a speed and a straightness measure.
export function createPanMeter({ halfLifeMs = 180 } = {}) {
  let vx = 0;
  let vy = 0;
  let ux = 0;
  let uy = 0;
  let last = null;
  return {
    add(panX, panY, t) {
      if (last == null) {
        last = t;
        return this.read();
      }
      const dt = Math.max(1, t - last);
      last = t;
      const k = 1 - 0.5 ** (dt / halfLifeMs);
      const sx = (panX * 1000) / dt;
      const sy = (panY * 1000) / dt;
      vx += (sx - vx) * k;
      vy += (sy - vy) * k;
      const m = Math.hypot(sx, sy);
      if (m > 0.02) {
        ux += (sx / m - ux) * k;
        uy += (sy / m - uy) * k;
      }
      return this.read();
    },
    read() {
      return { vx, vy, speed: Math.hypot(vx, vy), straight: Math.min(1, Math.hypot(ux, uy)), axis: Math.abs(vx) >= Math.abs(vy) ? 'horizontal' : 'vertical' };
    },
    reset() {
      vx = vy = ux = uy = 0;
      last = null;
    },
  };
}

export function phaseOf({ speed, straight }) {
  if (speed < SPEED_MIN) return 'still';
  if (speed < SPEED_LO) return 'slow';
  if (speed > SPEED_HI) return 'fast';
  if (straight < SMOOTH_MIN) return 'jerky';
  return 'good';
}

// Decides what to show, what to say and when to shoot. Talks like someone watching the pan:
// a quick word as soon as the speed is off, repeated while it stays off, a "yes" when right.
export function createMotionCoach({ selfie = false } = {}) {
  let phase = null;
  let since = 0;
  let saidAt = -Infinity;
  let said = null;
  let turn = 0;
  let restUntil = 0;
  let started = false;
  let movedAt = -Infinity;

  function next(reading, t) {
    if (t < restUntil) return { text: MOTION_TEXT.taken, say: null, shoot: false };
    const p = phaseOf(reading);
    if (p !== phase) {
      phase = p;
      since = t;
    }
    if (p !== 'still') movedAt = t;
    const held = t - since;
    if (p === 'good' && held >= STEADY_MS) return { text: MOTION_TEXT.shooting, say: null, shoot: true };

    let say = null;
    const quiet = t - saidAt;
    if (!started) {
      say = selfie ? MOTION_LINES.startSelfie : MOTION_LINES.start;
      started = true;
      saidAt = t + 2500; // let the opening line finish before any correction
    } else if (p === 'good') {
      if (said !== 'good' && held >= 120 && quiet >= 0) say = MOTION_LINES.good;
    } else if (p === 'still') {
      if (said !== 'stopped' && t - movedAt < 3000 && held >= 800 && quiet >= SWITCH_GAP_MS) say = MOTION_LINES.stopped;
    } else if (held >= REACT_MS && quiet >= (said === p ? REPEAT_GAP_MS : SWITCH_GAP_MS)) {
      const options = MOTION_LINES[p];
      say = options[turn++ % options.length];
    }
    if (say && started && say !== MOTION_LINES.start && say !== MOTION_LINES.startSelfie) {
      saidAt = t;
      said = p === 'still' ? 'stopped' : p;
    }
    const text = p === 'still' && t - movedAt > 3000 ? MOTION_TEXT[selfie ? 'startSelfie' : 'start'] : MOTION_TEXT[p];
    return { text, say, shoot: false };
  }

  next.taken = (t) => {
    restUntil = t + REST_MS;
    phase = null;
    said = null;
    saidAt = t;
  };
  next.reset = () => {
    phase = null;
    said = null;
    saidAt = -Infinity;
    restUntil = 0;
    started = false;
  };
  return next;
}

// Where to keep the person sharp: an ellipse around the face, reaching down over the body.
// Boxes are in 0..1 video coordinates.
export function subjectEllipse(faceBox) {
  if (!faceBox || !(faceBox.w > 0) || !(faceBox.h > 0)) return null;
  const cx = faceBox.x + faceBox.w / 2;
  const top = Math.max(0, faceBox.y - faceBox.h * 0.6);
  const bottom = Math.min(1, faceBox.y + faceBox.h * 5);
  return { cx, cy: (top + bottom) / 2, rx: Math.min(0.5, faceBox.w * 1.6), ry: (bottom - top) / 2 };
}
