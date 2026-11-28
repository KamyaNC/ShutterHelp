import { useCallback, useEffect, useState } from 'react';

// Roll angle in degrees (positive = rotated clockwise), or null when there is no sensor.
// iOS needs an explicit permission request from a user tap.
function rollFrom(e) {
  const angle = screen.orientation?.angle ?? window.orientation ?? 0;
  if (e.gamma == null || e.beta == null) return null;
  // Portrait: gamma is left/right roll. Landscape: beta plays that role (sign unverified).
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

  useEffect(() => {
    if (!granted) return undefined;
    const onOrient = (e) => {
      const r = rollFrom(e);
      setTilt(r == null ? null : Math.round(r * 10) / 10);
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [granted]);

  const requestPermission = useCallback(async () => {
    try {
      setGranted((await DeviceOrientationEvent.requestPermission()) === 'granted');
    } catch {
      setGranted(false);
    }
  }, []);

  return { tilt, needsPermission: !granted, requestPermission };
}
