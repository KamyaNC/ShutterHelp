import { useCallback, useEffect, useRef, useState } from 'react';

const SOFTWARE_EXPOSURE = { mode: 'software', min: -2, max: 2, step: 0.5, value: 0 };

// Opens the rear or the selfie camera and exposes EV control. Uses the hardware exposureCompensation
// track constraint when the browser supports it (Chrome on Android); otherwise falls back
// to a software gain applied to the preview and to captured photos.
export function useCamera() {
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const [status, setStatus] = useState('idle'); // idle | starting | live | error
  const [error, setError] = useState(null);
  const [size, setSize] = useState({ width: 16, height: 9 });
  const [exposure, setExposure] = useState(SOFTWARE_EXPOSURE);
  const [facing, setFacing] = useState('environment'); // environment = back, user = selfie
  const [canSwitch, setCanSwitch] = useState(false);
  const facingRef = useRef(facing);
  // Paused = the camera is off (e.g. while looking at photos) but the camera screen stays.
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  const start = useCallback(async (want = facingRef.current) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setError('This browser cannot open the camera. Use HTTPS or localhost.');
      return;
    }
    const switching = trackRef.current?.readyState === 'live' || pausedRef.current;
    if (!switching) setStatus('starting'); // a camera switch keeps the camera screen up
    setError(null);
    // Most phones cannot open two cameras at once: release the current one first.
    if (switching && trackRef.current) {
      trackRef.current.stop();
      trackRef.current = null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: want }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;

      const actual = track.getSettings?.().facingMode;
      const now = actual === 'user' || actual === 'environment' ? actual : want;
      facingRef.current = now;
      setFacing(now);
      setExposure(SOFTWARE_EXPOSURE);

      const caps = track.getCapabilities?.() ?? {};
      if (caps.exposureCompensation) {
        const { min, max, step } = caps.exposureCompensation;
        const value = track.getSettings().exposureCompensation ?? 0;
        setExposure({ mode: 'hardware', min, max, step: step || 0.1, value });
      }

      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setSize({ width: video.videoWidth || 16, height: video.videoHeight || 9 });
      pausedRef.current = false;
      setPaused(false);
      setStatus('live');
      // Only offer the switch when there is a second camera to switch to.
      navigator.mediaDevices
        .enumerateDevices?.()
        .then((d) => setCanSwitch(d.filter((x) => x.kind === 'videoinput').length >= 2))
        .catch(() => {});
      return true;
    } catch (e) {
      // A failed switch: the caller reopens the camera that was working.
      if (switching) return false;
      setStatus('error');
      setError(
        e.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow it in your browser settings and try again.'
          : `Could not open the camera (${e.name || e.message}).`,
      );
      return false;
    }
  }, []);

  // Back ⇄ selfie. If the other camera will not open, reopen the one that worked and hide the switch.
  const switchFacing = useCallback(async () => {
    const from = facingRef.current;
    const ok = await start(from === 'user' ? 'environment' : 'user');
    if (!ok) {
      setCanSwitch(false);
      await start(from);
    }
  }, [start]);

  // Back to the start screen: turn the camera (and its indicator light) off.
  const stop = useCallback(() => {
    trackRef.current?.stop();
    trackRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    setExposure(SOFTWARE_EXPOSURE);
    setError(null);
    pausedRef.current = false;
    setPaused(false);
    setStatus('idle');
  }, []);

  // Turn the camera off without leaving the camera screen, and back on.
  const suspend = useCallback(() => {
    if (!trackRef.current) return;
    trackRef.current.stop();
    trackRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    pausedRef.current = true;
    setPaused(true);
  }, []);
  const resume = useCallback(() => {
    if (pausedRef.current) start(facingRef.current);
  }, [start]);

  // Stop the camera when the component unmounts.
  useEffect(() => () => trackRef.current?.stop(), []);

  const setEv = useCallback(
    (v) => {
      const value = Math.min(exposure.max, Math.max(exposure.min, v));
      if (exposure.mode === 'hardware') {
        trackRef.current
          ?.applyConstraints({ advanced: [{ exposureMode: 'continuous', exposureCompensation: value }] })
          .catch(() => {});
      }
      setExposure((prev) => ({ ...prev, value }));
    },
    [exposure],
  );

  // Software gain: each EV step doubles or halves brightness.
  const softGain = exposure.mode === 'software' ? 2 ** exposure.value : 1;

  return { videoRef, status, error, start, stop, size, exposure, setEv, softGain, facing, canSwitch, switchFacing, paused, suspend, resume };
}
