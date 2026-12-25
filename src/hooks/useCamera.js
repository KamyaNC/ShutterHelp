import { useCallback, useEffect, useRef, useState } from 'react';

const SOFTWARE_EXPOSURE = { mode: 'software', min: -2, max: 2, step: 0.5, value: 0 };
const PICTURE = { width: { ideal: 1920 }, height: { ideal: 1080 } };
const FULL_PHOTO_MS = 4000;
const evStep = ({ step }) => Math.max(step, 0.3);

// A phone opens one camera at a time, and opening takes a moment. So there is one worker
// (`pump`) that moves the camera toward the latest request, one step at a time: a newer
// request simply changes where it is heading, and a stream nobody wants is closed at once.
const RETRY_MS = 250;
const FIRST_FRAME_MS = 400;
const LOST_LIMIT = 3;
const other = (facing) => (facing === 'user' ? 'environment' : 'user');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const nextFrame = (video, wake) =>
  new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      wake.current = null;
      resolve();
    };
    const timer = setTimeout(done, FIRST_FRAME_MS);
    wake.current = done;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(done);
    else done();
  });

const openError = (e) =>
  e.name === 'NotAllowedError' ? 'Camera permission was denied. Allow it in your browser settings and try again.' : `Could not open the camera (${e.name || e.message}).`;

export function useCamera() {
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [size, setSize] = useState({ width: 16, height: 9 });
  const [exposure, showExposure] = useState(SOFTWARE_EXPOSURE);
  const exposureRef = useRef(SOFTWARE_EXPOSURE);
  const setExposure = useCallback((next) => {
    exposureRef.current = next;
    showExposure(next);
  }, []);
  // Steps of brightness asked for while the camera turns: the new camera starts with them.
  const owedEv = useRef(0);
  const keptEv = useRef(null); // { facing, value } of a paused camera
  const [facing, setFacing] = useState('environment');
  const [canSwitch, setCanSwitch] = useState(false);
  const [paused, setPaused] = useState(false);
  const [turning, setTurning] = useState(false);
  // Where the camera is heading, for the switch button: it answers the tap, not the camera.
  const [aim, setAim] = useState('environment');
  // What was last asked for. Everything else follows it.
  const wanted = useRef({ on: false, paused: false, facing: 'environment' });
  // What is on screen: the preview draws only while `fresh`, mirrored by `shownRef`.
  const freshRef = useRef(false);
  const setEvRef = useRef(null);
  const shownRef = useRef('environment');
  const openFacing = useRef(null);
  const goodFacing = useRef(null);
  const working = useRef(null);
  const wake = useRef(null);
  const losses = useRef([]);
  const slowed = useRef(null); // the track that was set to 30 pictures a second
  const pumpRef = useRef(null);

  // The same camera comes back as bright as it was.
  const keepEv = () => {
    if (freshRef.current) keptEv.current = { facing: openFacing.current, value: exposureRef.current.value };
  };

  const isOpenWanted = () => wanted.current.on && !wanted.current.paused;

  // Stops the camera. The picture already drawn stays on the preview canvas.
  const release = useCallback(() => {
    freshRef.current = false;
    openFacing.current = null;
    const track = trackRef.current;
    trackRef.current = null;
    track?.stop();
  }, []);

  const clearVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.srcObject = null;
  }, []);

  const pausedState = useCallback((value) => {
    wanted.current.paused = value;
    setPaused(value);
  }, []);

  const fail = useCallback(
    (e) => {
      wanted.current.on = false;
      owedEv.current = 0;
      keptEv.current = null;
      release();
      clearVideo();
      pausedState(false);
      setStatus('error');
      setError(openError(e));
    },
    [release, clearVideo, pausedState],
  );

  const pump = useCallback(() => {
    if (working.current) return working.current;
    let done = false;
    const run = (async () => {
      // While a camera is open, requests made in the same moment collapse into the last one.
      // A first opening does not wait: the rest of the tap can hold the page up.
      if (trackRef.current) await null;
      let tries = 0;
      try {
        while (isOpenWanted()) {
          const want = wanted.current.facing;
          if (trackRef.current?.readyState === 'live' && openFacing.current === want && freshRef.current) break;
          release();
          let stream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode: { ideal: want }, ...PICTURE, frameRate: { ideal: 60 } },
            });
          } catch (e) {
            if (!isOpenWanted() || wanted.current.facing !== want) continue;
            // A camera that was only just closed can take a moment to come free.
            if ((e.name === 'NotReadableError' || e.name === 'AbortError') && tries < 2) {
              await sleep(RETRY_MS * ++tries);
              continue;
            }
            tries = 0;
            if (goodFacing.current && goodFacing.current !== want) {
              wanted.current.facing = goodFacing.current;
              setAim(goodFacing.current);
              continue;
            }
            fail(e);
            break;
          }
          if (!isOpenWanted() || wanted.current.facing !== want) {
            stream.getTracks().forEach((t) => t.stop());
            continue;
          }
          const track = stream.getVideoTracks()[0];
          const reported = track.getSettings?.().facingMode;
          const got = reported === 'user' || reported === 'environment' ? reported : want;
          trackRef.current = track;
          openFacing.current = got;
          // The browser may hand back the only camera there is: accept it, do not loop.
          wanted.current.facing = got;
          // Taken by another app, or unplugged. Not fired by our own stop().
          track.addEventListener?.('ended', () => {
            if (trackRef.current !== track) return;
            keepEv();
            release();
            const now = performance.now();
            losses.current = [...losses.current.filter((at) => now - at < 10000), now];
            if (losses.current.length > LOST_LIMIT) fail({ name: 'the camera stopped' });
            else pumpRef.current();
          });
          const video = videoRef.current;
          video.srcObject = stream;
          try {
            await video.play();
          } catch (e) {
            if (trackRef.current !== track) continue;
            fail(e);
            break;
          }
          await nextFrame(video, wake);
          if (trackRef.current !== track || !isOpenWanted() || wanted.current.facing !== got) continue;

          const caps = track.getCapabilities?.() ?? {};
          let nextExposure = SOFTWARE_EXPOSURE;
          if (caps.exposureCompensation) {
            const { min, max, step } = caps.exposureCompensation;
            const value = track.getSettings().exposureCompensation ?? 0;
            nextExposure = { mode: 'hardware', min, max, step: step || 0.1, value };
          }
          const owed = owedEv.current;
          const kept = keptEv.current?.facing === got ? keptEv.current.value : nextExposure.value;
          owedEv.current = 0;
          keptEv.current = null;
          // Mirroring, size and exposure change together with the first new frame.
          goodFacing.current = got;
          shownRef.current = got;
          freshRef.current = true;
          setFacing(got);
          setAim(got);
          setExposure(nextExposure);
          if (owed || kept !== nextExposure.value) setEvRef.current(kept + owed * evStep(nextExposure));
          setSize({ width: video.videoWidth || 16, height: video.videoHeight || 9 });
          pausedState(false);
          setStatus('live');
          navigator.mediaDevices
            .enumerateDevices?.()
            .then((d) => setCanSwitch(d.filter((x) => x.kind === 'videoinput').length >= 2))
            .catch(() => {});
          break;
        }
      } finally {
        done = true;
        working.current = null;
        setTurning(false);
      }
    })();
    // With nothing to open it is over already. Kept, it would block every later request.
    if (!done) working.current = run;
    return run;
  }, [release, fail]);
  pumpRef.current = pump;

  // Points the worker at the new request and resolves once it has settled.
  const settle = useCallback(async () => {
    wake.current?.();
    await pump();
    return trackRef.current?.readyState === 'live' && openFacing.current === wanted.current.facing;
  }, [pump]);

  const start = useCallback(
    (want = wanted.current.facing) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setError('This browser cannot open the camera. Use HTTPS or localhost.');
        return Promise.resolve(false);
      }
      if (!wanted.current.on) {
        setStatus('starting');
        goodFacing.current = null;
        wanted.current.paused = document.visibilityState === 'hidden';
        setPaused(wanted.current.paused);
      }
      wanted.current.on = true;
      wanted.current.facing = want;
      setAim(want);
      setError(null);
      return settle();
    },
    [settle],
  );

  // Turn to 'user' or 'environment'. Ignored while the camera is closed.
  const request = useCallback(
    (want) => {
      if (!wanted.current.on) return Promise.resolve(false);
      if (wanted.current.facing !== want) {
        owedEv.current = 0;
        keptEv.current = null;
      }
      wanted.current.facing = want;
      setAim(want);
      if (openFacing.current !== want && !wanted.current.paused) setTurning(true);
      return settle();
    },
    [settle],
  );

  // In the dark, 60 pictures a second leave too little light for each. Stays until the camera
  // opens again: a brighter picture must not switch it back and forth.
  const slowForDark = useCallback(() => {
    const track = trackRef.current;
    if (!track?.applyConstraints || slowed.current === track || !((track.getSettings?.().frameRate ?? 0) > 31)) return;
    slowed.current = track;
    track.applyConstraints({ ...PICTURE, frameRate: { ideal: 30 } }).catch(() => {});
  }, []);

  const switchFacing = useCallback(() => request(other(wanted.current.facing)), [request]);
  const wantedFacing = useCallback(() => (wanted.current.on ? wanted.current.facing : shownRef.current), []);

  const stop = useCallback(() => {
    wanted.current.on = false;
    owedEv.current = 0;
    keptEv.current = null;
    release();
    clearVideo();
    wake.current?.();
    setExposure(SOFTWARE_EXPOSURE);
    setError(null);
    pausedState(false);
    setTurning(false);
    setStatus('idle');
  }, [release, clearVideo]);

  const suspend = useCallback(() => {
    if (!wanted.current.on) return;
    keepEv();
    pausedState(true);
    release();
    clearVideo();
    wake.current?.();
  }, [release, clearVideo]);

  const resume = useCallback(() => {
    if (!wanted.current.on || !wanted.current.paused) return;
    // `paused` state stays true until the new picture is in.
    wanted.current.paused = false;
    settle();
  }, [settle]);

  useEffect(
    () => () => {
      wanted.current.on = false;
      release();
    },
    [release],
  );

  const setEv = useCallback(
    (v) => {
      const now = exposureRef.current;
      const value = Math.min(now.max, Math.max(now.min, v));
      if (now.mode === 'hardware') {
        trackRef.current
          ?.applyConstraints({ advanced: [{ exposureMode: 'continuous', exposureCompensation: value }] })
          .catch(() => {});
      }
      setExposure({ ...now, value });
    },
    [setExposure],
  );
  setEvRef.current = setEv;

  // One step brighter (1) or darker (-1). False when it is already at its limit.
  const stepEv = useCallback(
    (dir) => {
      if (wanted.current.on && !freshRef.current) {
        owedEv.current += dir;
        return true;
      }
      const before = exposureRef.current.value;
      setEv(before + dir * evStep(exposureRef.current));
      return exposureRef.current.value !== before;
    },
    [setEv],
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
      // Some phones never answer. Then the picture on the screen is used.
      const blob = await Promise.race([new ImageCapture(track).takePhoto(), sleep(FULL_PHOTO_MS)]);
      return blob?.size ? blob : null;
    } catch {
      return null;
    }
  }, []);

  return { videoRef, status, error, start, stop, size, exposure, setEv, stepEv, softGain, facing, canSwitch, switchFacing, request, wantedFacing, aim, turning, freshRef, shownRef, paused, suspend, resume, refocus, canFullPhoto, takeFullPhoto, slowForDark };
}
