import { useCallback, useEffect, useRef, useState } from 'react';

const SOFTWARE_EXPOSURE = { mode: 'software', min: -2, max: 2, step: 0.5, value: 0 };

// Opens the rear camera and exposes EV control. Uses the hardware exposureCompensation
// track constraint when the browser supports it (Chrome on Android); otherwise falls back
// to a software gain applied to the preview and to captured photos.
export function useCamera() {
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const [status, setStatus] = useState('idle'); // idle | starting | live | error
  const [error, setError] = useState(null);
  const [size, setSize] = useState({ width: 16, height: 9 });
  const [exposure, setExposure] = useState(SOFTWARE_EXPOSURE);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setError('This browser cannot open the camera. Use HTTPS or localhost.');
      return;
    }
    setStatus('starting');
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      const track = stream.getVideoTracks()[0];
      trackRef.current = track;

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
      setStatus('live');
    } catch (e) {
      setStatus('error');
      setError(
        e.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow it in your browser settings and try again.'
          : `Could not open the camera (${e.name || e.message}).`,
      );
    }
  }, []);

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

  return { videoRef, status, error, start, size, exposure, setEv, softGain };
}
