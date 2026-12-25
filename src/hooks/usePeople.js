import { useEffect, useSyncExternalStore } from 'react';
import * as engine from '../lib/people-engine.js';

export function usePeople(enabled, { preload = false } = {}) {
  const { status, progress } = useSyncExternalStore(engine.subscribe, engine.getState);

  const early = preload && !navigator.connection?.saveData;
  useEffect(() => {
    if (early) engine.load();
  }, [early]);

  useEffect(() => {
    if (enabled) engine.load();
  }, [enabled]);

  return { status: enabled && status === 'idle' ? 'loading' : status, progress, detect: engine.detect, reset: engine.reset };
}
