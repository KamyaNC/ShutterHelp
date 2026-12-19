import { useEffect, useRef } from 'react';
import { createShakeMeter } from '../lib/shake.js';

export function useShake(enabled) {
  const state = useRef(null);
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const meter = createShakeMeter();
    const onMotion = (e) => {
      state.current = meter(e.rotationRate, performance.now());
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      state.current = null;
    };
  }, [enabled]);
  return state;
}
