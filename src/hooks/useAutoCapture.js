import { useEffect, useRef, useState } from 'react';

export const CAPTURE_THRESHOLD = 0.85;
export const HOLD_MS = 700;
const COOLDOWN_MS = 2000;
// One shot per moment, like a photographer: after a capture it waits for the moment
// to end (blink, movement, reframing) before arming again, or REARM_MS if the
// subject holds the pose on purpose.
export const REARM_MS = 6000;

// Fires onCapture once the score has stayed at or above the threshold for HOLD_MS.
// Returns hold progress (0–1) for the ring around the shutter button.
//
// The hold is timed with animation frames, not by re-running on score changes:
// a perfectly steady shot (score unchanged frame to frame) must still fire.
export function useAutoCapture({ score, enabled, onCapture }) {
  const [progress, setProgress] = useState(0);
  const lastShot = useRef(0);
  const armed = useRef(true);
  const cb = useRef(onCapture);
  cb.current = onCapture;

  const holding = enabled && score != null && score >= CAPTURE_THRESHOLD;

  useEffect(() => {
    if (!holding) {
      armed.current = true; // the moment ended; the next one may be captured
      setProgress(0);
      return undefined;
    }
    let raf;
    let since = null;
    const tick = () => {
      const now = performance.now();
      if (!armed.current && now - lastShot.current >= REARM_MS) armed.current = true;
      if (!armed.current || now - lastShot.current < COOLDOWN_MS) {
        since = null;
        setProgress(0);
      } else {
        if (since == null) since = now;
        const p = Math.min(1, (now - since) / HOLD_MS);
        setProgress(p);
        if (p >= 1) {
          lastShot.current = now;
          armed.current = false;
          since = null;
          setProgress(0);
          cb.current();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [holding]);

  return progress;
}
