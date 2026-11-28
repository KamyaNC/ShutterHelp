// "This is who I'm photographing": the subject walks right up to the back camera and
// holds for two seconds; the camera learns their appearance and follows them after.
// Very close means the face fills over 40% of the frame height, closer than any shot
// type (a headshot tops out near 32%), so normal shooting never triggers it.
import { averageSignatures } from './signature.js';

export const ENROL_FACE_H = 0.4;
export const ENROL_HOLD_MS = 2000;

/**
 * @returns {{update(faces: Array<{box, signature}>, t: number):
 *   {state: 'idle'|'learning'|'done', progress: number, signature?: object}}}
 */
export function createEnroller({ closeH = ENROL_FACE_H, holdMs = ENROL_HOLD_MS, dominance = 1.6 } = {}) {
  let start = null;
  let samples = [];
  let armed = true; // after learning, the person must step back before it can start again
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
      // The same face must stay put; a different person stepping in starts over.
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
