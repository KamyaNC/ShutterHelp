import { useEffect, useRef, useState } from 'react';

export const CAPTURE_THRESHOLD = 0.85;
export const HOLD_MS = 700;
const COOLDOWN_MS = 2000;

// Fires onCapture once the score has stayed at or above the threshold for HOLD_MS.
// Returns hold progress (0–1) for the ring around the shutter button.
export function useAutoCapture({ score, enabled, onCapture }) {
  const [progress, setProgress] = useState(0);
  const since = useRef(null);
  const lastShot = useRef(0);
  const cb = useRef(onCapture);
  cb.current = onCapture;

  useEffect(() => {
    if (!enabled || score == null || score < CAPTURE_THRESHOLD) {
      since.current = null;
      setProgress(0);
      return;
    }
    const now = performance.now();
    if (now - lastShot.current < COOLDOWN_MS) return;
    if (since.current == null) since.current = now;
    const p = Math.min(1, (now - since.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      lastShot.current = now;
      since.current = null;
      setProgress(0);
      cb.current();
    }
  }, [score, enabled]);

  return progress;
}
