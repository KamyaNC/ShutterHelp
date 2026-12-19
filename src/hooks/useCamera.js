import { useCallback, useEffect, useRef, useState } from 'react';

const SOFTWARE_EXPOSURE = { mode: 'software', min: -2, max: 2, step: 0.5, value: 0 };

export function useCamera() {
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [size, setSize] = useState({ width: 16, height: 9 });
  const [exposure, setExposure] = useState(SOFTWARE_EXPOSURE);
  const [facing, setFacing] = useState('environment');
  const [canSwitch, setCanSwitch] = useState(false);
  const facingRef = useRef(facing);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);

  const start = useCallback(async (want = facingRef.current) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setError('This browser cannot open the camera. Use HTTPS or localhost.');
      return;
    }
    const switching = trackRef.current?.readyState === 'live' || pausedRef.current;
    if (!switching) setStatus('starting');
    setError(null);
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
      navigator.mediaDevices
        .enumerateDevices?.()
        .then((d) => setCanSwitch(d.filter((x) => x.kind === 'videoinput').length >= 2))
        .catch(() => {});
      return true;
    } catch (e) {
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

  const switchFacing = useCallback(async () => {
    const from = facingRef.current;
    const ok = await start(from === 'user' ? 'environment' : 'user');
    if (!ok) {
      setCanSwitch(false);
      await start(from);
    }
  }, [start]);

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

  const softGain = exposure.mode === 'software' ? 2 ** exposure.value : 1;

  const focusTimer = useRef(null);
  const refocus = useCallback((point) => {
    const track = trackRef.current;
    if (!track?.applyConstraints) return false;
    const caps = track.getCapabilities?.() ?? {};
    const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
    const settings = track.getSettings?.() ?? {};
    const advanced = {};
    if (modes.includes('single-shot')) advanced.focusMode = 'single-shot';
    else if (modes.includes('continuous')) advanced.focusMode = 'continuous';
    if (point && ('pointsOfInterest' in settings || 'pointsOfInterest' in caps)) {
      advanced.pointsOfInterest = [{ x: Math.min(1, Math.max(0, point.x)), y: Math.min(1, Math.max(0, point.y)) }];
    }
    if (!Object.keys(advanced).length) return false;
    track.applyConstraints({ advanced: [advanced] }).catch(() => {});
    clearTimeout(focusTimer.current);
    if (advanced.focusMode === 'single-shot' && modes.includes('continuous')) {
      focusTimer.current = setTimeout(() => {
        if (trackRef.current === track) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }, 1500);
    }
    return true;
  }, []);

  const canFullPhoto = typeof ImageCapture !== 'undefined';
  const takeFullPhoto = useCallback(async () => {
    const track = trackRef.current;
    if (typeof ImageCapture === 'undefined' || track?.readyState !== 'live') return null;
    try {
      const blob = await new ImageCapture(track).takePhoto();
      return blob?.size ? blob : null;
    } catch {
      return null;
    }
  }, []);

  return { videoRef, status, error, start, stop, size, exposure, setEv, softGain, facing, canSwitch, switchFacing, paused, suspend, resume, refocus, canFullPhoto, takeFullPhoto };
}
