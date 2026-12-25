// Pose coach: suggests a pose that fits what the camera can see, then checks it with the
// pose landmarks (MediaPipe, 33 points, 0..1 image coordinates) before the photo is taken.
// Runs on the phone: no network.

export const P = { nose: 0, lEar: 7, rEar: 8, mouthL: 9, mouthR: 10, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28 };
const SEEN = 0.5;

export const pt = (lm, i) => (lm?.[i] && (lm[i].visibility ?? 1) >= SEEN ? lm[i] : null);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// What the frame shows decides which poses make sense.
export function bodyView(lm) {
  const sh = pt(lm, P.lSh) && pt(lm, P.rSh);
  const hips = pt(lm, P.lHip) && pt(lm, P.rHip);
  const legs = pt(lm, P.lAnk) && pt(lm, P.rAnk) && pt(lm, P.lKnee) && pt(lm, P.rKnee);
  return { head: Boolean(pt(lm, P.nose)), shoulders: Boolean(sh), hips: Boolean(hips), legs: Boolean(legs) };
}

const shoulderWidth = (lm) => {
  const a = pt(lm, P.lSh);
  const b = pt(lm, P.rSh);
  return a && b ? dist(a, b) : null;
};

const torso = (lm) => {
  const s = pt(lm, P.lSh) && pt(lm, P.rSh) ? mid(lm[P.lSh], lm[P.rSh]) : null;
  const h = pt(lm, P.lHip) && pt(lm, P.rHip) ? mid(lm[P.lHip], lm[P.rHip]) : null;
  return s && h ? dist(s, h) : null;
};

// Each pose: what it needs to see, what to say, and how to tell it is done.
// `base` is the body when the pose was suggested (for "turn" style poses).
export const POSES = [
  {
    id: 'chin',
    needs: (v) => v.head && v.shoulders,
    say: 'Bring one hand up, near your chin... nice and relaxed.',
    retry: 'Just rest your fingers lightly along your jaw.',
    text: 'Hand near your chin',
    done: (lm) => {
      const m = pt(lm, P.mouthL) && pt(lm, P.mouthR) ? mid(lm[P.mouthL], lm[P.mouthR]) : pt(lm, P.nose);
      const w = shoulderWidth(lm);
      if (!m || !w) return false;
      return [P.lWr, P.rWr].some((i) => {
        const wr = pt(lm, i);
        return wr && dist(wr, m) < w * 0.45 && wr.y > m.y - w * 0.15;
      });
    },
  },
  {
    id: 'hip',
    needs: (v) => v.shoulders && v.hips,
    say: 'Put one hand on your hip... and let the elbow point out.',
    retry: 'Hand on the hip, elbow out to the side.',
    text: 'One hand on your hip',
    done: (lm) =>
      [
        [P.lWr, P.lHip, P.lEl, P.lSh],
        [P.rWr, P.rHip, P.rEl, P.rSh],
      ].some(([w, h, e, s]) => {
        const wr = pt(lm, w);
        const hip = pt(lm, h);
        const el = pt(lm, e);
        const sh = pt(lm, s);
        const t = torso(lm);
        if (!wr || !hip || !el || !sh || !t) return false;
        const out = Math.abs(el.x - sh.x) > t * 0.18;
        return dist(wr, hip) < t * 0.35 && out;
      }),
  },
  {
    id: 'turn',
    needs: (v) => v.shoulders,
    say: 'Turn your shoulders a little to the side... and look back at me.',
    retry: 'A little more to the side with the shoulders, face still to me.',
    text: 'Shoulders to the side, face to me',
    done: (lm, base) => {
      const w = shoulderWidth(lm);
      return Boolean(w && base?.shoulders && w < base.shoulders * 0.8);
    },
  },
  {
    id: 'cross',
    needs: (v) => v.legs && v.hips,
    say: 'Cross one leg in front of the other... and shift your weight back.',
    retry: 'Step one foot across the other, like you are mid stride.',
    text: 'Cross one leg over',
    done: (lm) => {
      const la = pt(lm, P.lAnk);
      const ra = pt(lm, P.rAnk);
      const lh = pt(lm, P.lHip);
      const rh = pt(lm, P.rHip);
      if (!la || !ra || !lh || !rh) return false;
      return Math.sign(la.x - ra.x) !== Math.sign(lh.x - rh.x) || Math.abs(la.x - ra.x) < Math.abs(lh.x - rh.x) * 0.25;
    },
  },
  {
    id: 'arms',
    needs: (v) => v.shoulders && v.hips,
    say: 'Fold your arms... loosely, not tight.',
    retry: 'Cross the arms in front, relaxed shoulders.',
    text: 'Arms folded, relaxed',
    done: (lm) => {
      const lw = pt(lm, P.lWr);
      const rw = pt(lm, P.rWr);
      const ls = pt(lm, P.lSh);
      const rs = pt(lm, P.rSh);
      if (!lw || !rw || !ls || !rs) return false;
      const side = Math.sign(ls.x - rs.x);
      const crossed = Math.sign(lw.x - rw.x) !== side;
      const t = torso(lm) ?? dist(ls, rs);
      const chest = Math.max(ls.y, rs.y);
      return crossed && lw.y > chest - t * 0.1 && rw.y > chest - t * 0.1 && lw.y < chest + t * 0.8;
    },
  },
  {
    id: 'look',
    needs: (v) => v.head && v.shoulders,
    say: 'Look off to the side for a moment... like something caught your eye.',
    retry: 'Turn just your eyes and chin away from me.',
    text: 'Look off to the side',
    done: (lm) => {
      const n = pt(lm, P.nose);
      const l = pt(lm, P.lEar);
      const r = pt(lm, P.rEar);
      if (!n) return false;
      if (!l || !r) return Boolean(l || r); // one ear hidden: head is turned
      const ears = Math.abs(l.x - r.x);
      return ears > 0 && Math.abs(n.x - (l.x + r.x) / 2) > ears * 0.3;
    },
  },
];

export const POSE_LINES = {
  achieved: ['Yes... perfect, hold that.', "That's it... hold it right there."],
  next: ['Nice one. Next...', 'Great shot. Now...'],
  skip: "No worries... let's try another.",
};

export const POSE_VOICE_LINES = [...POSES.flatMap((p) => [p.say, p.retry]), ...POSE_LINES.achieved, ...POSE_LINES.next, POSE_LINES.skip];

export const ASK_MS = 7000; // no luck after this → one gentle retry
export const GIVE_UP_MS = 15000; // still no luck → move on
export const HOLD_MS = 600; // pose kept this long → done
export const FREE_MS = 9000; // an idea the body points cannot check: time to get into it

// moreIdeas(lm): a sentence from the wide list in pose-talk.js. Two of three suggestions come from there.
export function createPoseCoach({ random = Math.random, moreIdeas = null } = {}) {
  let current = null; // { pose, at, base, retried, okSince }
  const used = new Set();
  let turn = 0;

  const choose = (lm) => {
    const v = bodyView(lm);
    const fits = POSES.filter((p) => p.needs(v));
    if (!fits.length) return null;
    let fresh = fits.filter((p) => !used.has(p.id));
    if (!fresh.length) {
      used.clear();
      fresh = fits;
    }
    return fresh[Math.floor(random() * fresh.length)];
  };

  return {
    get active() {
      return current;
    },
    // Start (or move to) the next pose. Returns the lines to say (recorded clips), or null.
    suggest(lm, t, { lead = false } = {}) {
      const checked = choose(lm);
      if (moreIdeas && (!checked || random() < 0.66)) return this.free(moreIdeas(lm), t, { lead });
      const pose = checked;
      if (!pose) return null;
      used.add(pose.id);
      current = { pose, at: t, base: { shoulders: shoulderWidth(lm) }, retried: false, okSince: null };
      return lead ? [POSE_LINES.next[turn++ % POSE_LINES.next.length], pose.say] : [pose.say];
    },
    // An idea in words only: shown for a while, then the app goes on as usual.
    free(say, t, { lead = false } = {}) {
      current = { pose: { text: say.split(/\.\.\.|, |\.$/)[0] }, at: t, free: true };
      return lead ? [POSE_LINES.next[turn++ % POSE_LINES.next.length], say] : [say];
    },
    // Called with fresh landmarks. Returns { say, text, achieved }.
    update(lm, t, { quiet = false } = {}) {
      if (!current) return { say: null, text: null, achieved: false };
      const { pose } = current;
      // While the user talks: nothing is said, and nothing counts as asked or given up.
      if (current.free) {
        if (t - current.at >= FREE_MS) current = null;
        return { say: null, text: current ? pose.text : null, achieved: false };
      }
      if (quiet) return { say: null, text: pose.text, achieved: false };
      if (lm && pose.done(lm, current.base)) {
        current.okSince ??= t;
        if (t - current.okSince >= HOLD_MS) {
          current = null;
          return { say: [POSE_LINES.achieved[turn++ % POSE_LINES.achieved.length]], text: 'Hold it', achieved: true };
        }
      } else current.okSince = null;
      const age = t - current.at;
      if (age >= GIVE_UP_MS) {
        const say = lm ? this.suggest(lm, t) : null;
        return { say: say ? [POSE_LINES.skip, ...say] : null, text: current?.pose.text ?? null, achieved: false };
      }
      if (age >= ASK_MS && !current.retried) {
        current.retried = true;
        return { say: [pose.retry], text: pose.text, achieved: false };
      }
      return { say: null, text: pose.text, achieved: false };
    },
    stop() {
      current = null;
    },
  };
}
