import { averageSignatures } from './signature.js';

const ENROL_FACE_H = 0.4;
const ENROL_HOLD_MS = 2000;

export function createEnroller({ closeH = ENROL_FACE_H, holdMs = ENROL_HOLD_MS, dominance = 1.6 } = {}) {
  let start = null;
  let samples = [];
  let armed = true;
  let lastBox = null;
  const reset = () => {
    start = null;
    samples = [];
    lastBox = null;
  };
  return {
    update(faces, t) {
      const sorted = [...faces].sort((a, b) => b.box.h - a.box.h);
      const near = sorted[0];
      const close = near && near.box.h >= closeH && (!sorted[1] || near.box.h >= dominance * sorted[1].box.h);
      if (!close) {
        armed = true;
        reset();
        return { state: 'idle', progress: 0 };
      }
      if (!armed) return { state: 'idle', progress: 0 };
      if (lastBox && Math.abs(near.box.x + near.box.w / 2 - (lastBox.x + lastBox.w / 2)) > 0.5 * near.box.w) reset();
      lastBox = near.box;
      if (start == null) start = t;
      if (near.signature) samples.push(near.signature);
      const progress = Math.min(1, (t - start) / holdMs);
      if (progress < 1) return { state: 'learning', progress };
      const signature = averageSignatures(samples.length ? samples : [near.signature]);
      armed = false;
      reset();
      return { state: 'done', progress: 1, signature };
    },
  };
}
