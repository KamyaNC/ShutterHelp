import { useCallback, useEffect, useRef, useState } from 'react';

function rollFrom(e) {
  const angle = screen.orientation?.angle ?? window.orientation ?? 0;
  if (e.gamma == null || e.beta == null) return null;
  if (angle === 90) return -e.beta;
  if (angle === -90 || angle === 270) return e.beta;
  return e.gamma;
}

export function useDeviceTilt() {
  const needsRequest =
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function';
  const [granted, setGranted] = useState(!needsRequest);
  const [tilt, setTilt] = useState(null);
  const orientation = useRef(null);

  useEffect(() => {
    if (!granted) return undefined;
    const onOrient = (e) => {
      const r = rollFrom(e);
      orientation.current = r == null ? null : { beta: e.beta, gamma: e.gamma };
      setTilt(r == null ? null : Math.round(r * 10) / 10);
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [granted]);

  const requestPermission = useCallback(async () => {
    try {
      const orientation = await DeviceOrientationEvent.requestPermission();
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        await DeviceMotionEvent.requestPermission().catch(() => 'denied');
      }
      setGranted(orientation === 'granted');
    } catch {
      setGranted(false);
    }
  }, []);

  return { tilt, orientation, needsPermission: !granted, requestPermission };
}
