import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import * as engine from '../lib/people-engine.js';

export function usePeople(enabled, { preload = false } = {}) {
  const { status, progress } = useSyncExternalStore(engine.subscribe, engine.getState);
  const inputCanvas = useRef(null);

  const early = preload && !navigator.connection?.saveData;
  useEffect(() => {
    if (early) engine.load();
  }, [early]);

  useEffect(() => {
    if (enabled) engine.load();
  }, [enabled]);

  const detect = useCallback((video, timestampMs) => {
    const canvas = inputCanvas.current ?? (inputCanvas.current = document.createElement('canvas'));
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0, width, height);
    return engine.detect(canvas, timestampMs);
  }, []);

  return { status: enabled && status === 'idle' ? 'loading' : status, progress, detect };
}
