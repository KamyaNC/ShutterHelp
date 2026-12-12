import { useEffect, useRef, useState } from 'react';

const CAPTURE_THRESHOLD = 0.85;
const HOLD_MS = 700;
const COOLDOWN_MS = 2000;
const REARM_MS = 6000;

export function useAutoCapture({ score, enabled, onCapture }) {
  const [progress, setProgress] = useState(0);
  const lastShot = useRef(0);
  const armed = useRef(true);
  const cb = useRef(onCapture);
  cb.current = onCapture;

  const holding = enabled && score != null && score >= CAPTURE_THRESHOLD;

  useEffect(() => {
    if (!holding) {
      armed.current = true;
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
