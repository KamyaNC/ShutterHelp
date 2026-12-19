import { useCallback, useEffect, useRef, useState } from 'react';
import { createPoseCoach } from '../lib/pose-coach.js';

const TICK_MS = 200;

// Runs a pose session on top of the live pose landmarks: suggest → watch → "hold it" → shot.
export function usePoseSession({ enabled, getPose, say, onAchieved }) {
  const coach = useRef(createPoseCoach());
  const [text, setText] = useState(null);
  const cb = useRef({});
  cb.current = { getPose, say, onAchieved };

  const speakAll = useCallback(async (lines) => {
    for (const line of lines ?? []) await cb.current.say(line);
  }, []);

  const start = useCallback(
    ({ lead = false } = {}) => {
      const lm = cb.current.getPose();
      if (!lm) return false;
      const lines = coach.current.suggest(lm, performance.now(), { lead });
      if (!lines) return false;
      setText(coach.current.active?.pose.text ?? null);
      speakAll(lines);
      return true;
    },
    [speakAll],
  );

  const stop = useCallback(() => {
    coach.current.stop();
    setText(null);
  }, []);

  useEffect(() => {
    if (!enabled) {
      stop();
      return undefined;
    }
    const id = setInterval(() => {
      if (!coach.current.active) return;
      const r = coach.current.update(cb.current.getPose(), performance.now());
      setText(r.text);
      if (r.achieved) {
        setText(null);
        speakAll(r.say);
        setTimeout(() => cb.current.onAchieved(), 500);
      } else if (r.say) speakAll(r.say);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [enabled, stop, speakAll]);

  return { text, active: text != null, start, stop };
}
