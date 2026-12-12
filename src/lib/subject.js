import { similarity as appearance } from './signature.js';

const MATCH_LEARNED = 0.7;
const KEEP_LEARNED = 0.4;
const SWITCH_MARGIN = 0.1;

const centre = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function iou(a, b) {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

export function pickSubject(faces) {
  let best = null;
  let bestScore = -Infinity;
  faces.forEach((f, i) => {
    const c = centre(f.box);
    const d = Math.hypot(c.x - 0.5, c.y - 0.45);
    const score = f.box.h * (1.25 - d);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

const MATCH_IOU = 0.2;
const MATCH_DIST = 0.6;

function follow(faces, last) {
  let best = null;
  let bestScore = 0;
  const lc = centre(last);
  const reach = Math.max(0.02, last.w);
  faces.forEach((f, i) => {
    const overlap = iou(f.box, last);
    const c = centre(f.box);
    const dist = Math.hypot(c.x - lc.x, c.y - lc.y) / reach;
    if (overlap < MATCH_IOU && dist > MATCH_DIST) return;
    const s = overlap + (1 - Math.min(1, dist));
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  });
  return best;
}

export function createSubjectLock({ lostMs = 1000, manualLostMs = 3000 } = {}) {
  let box = null;
  let seenAt = 0;
  let manual = false;
  let target = null;
  let sim = appearance;

  const findTarget = (faces) => {
    let best = null;
    let bestS = MATCH_LEARNED;
    faces.forEach((f, i) => {
      const s = f.signature ? sim(target, f.signature) : 0;
      if (s >= bestS) {
        bestS = s;
        best = i;
      }
    });
    return best;
  };

  return {
    update(faces, t) {
      if (box) {
        let i = follow(faces, box);
        if (i != null && target && faces[i].signature) {
          const here = sim(target, faces[i].signature);
          if (here < KEEP_LEARNED) i = null;
          const j = findTarget(faces);
          if (j != null && j !== i && sim(target, faces[j].signature) >= here + SWITCH_MARGIN) i = j;
        }
        if (i != null) {
          box = faces[i].box;
          seenAt = t;
          return i;
        }
        if (!target && t - seenAt < (manual ? manualLostMs : lostMs)) return null;
        box = null;
        if (!target) manual = false;
      }
      const i = target ? findTarget(faces) : pickSubject(faces);
      if (i != null) {
        box = faces[i].box;
        seenAt = t;
      }
      return i;
    },
    tap(p, faces) {
      const pad = 0.04;
      const i = faces.findIndex(
        (f) => p.x >= f.box.x - pad && p.x <= f.box.x + f.box.w + pad && p.y >= f.box.y - pad && p.y <= f.box.y + f.box.h + pad * 3,
      );
      if (i < 0) return null;
      box = faces[i].box;
      manual = true;
      if (target && faces[i].signature) target = faces[i].signature;
      return i;
    },
    setTarget(signature, compare = appearance) {
      target = signature;
      sim = compare;
      box = null;
      manual = true;
    },
    clearTarget() {
      target = null;
      sim = appearance;
      manual = false;
    },
    get target() {
      return target;
    },
    get manual() {
      return manual;
    },
    get box() {
      return box;
    },
  };
}

export function poseForFace(poses, faceBox) {
  if (!poses?.length) return null;
  if (!faceBox) {
    let best = 0;
    let bestH = -1;
    poses.forEach((p, i) => {
      const ys = p.filter((k) => (k.visibility ?? 0) >= 0.5).map((k) => k.y);
      const h = ys.length ? Math.max(...ys) - Math.min(...ys) : 0;
      if (h > bestH) {
        bestH = h;
        best = i;
      }
    });
    return best;
  }
  const fc = centre(faceBox);
  let best = 0;
  let bestD = Infinity;
  poses.forEach((p, i) => {
    const nose = p[0];
    if (!nose) return;
    const d = Math.hypot(nose.x - fc.x, nose.y - fc.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}
