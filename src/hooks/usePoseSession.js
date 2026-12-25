import { useCallback, useEffect, useRef, useState } from 'react';
import { createPoseCoach } from '../lib/pose-coach.js';

const TICK_MS = 200;

// Runs a pose session on top of the live pose landmarks: suggest → watch → "hold it" → shot.
// `say` is for lines nobody asked for; `answer` for the pose the user just asked for.
export function usePoseSession({ enabled, getPose, seen, moreIdeas, say, answer = say, quiet, onAchieved }) {
  const [text, setText] = useState(null);
  const cb = useRef({});
  const coach = useRef(null);
  coach.current ??= createPoseCoach({ moreIdeas: (lm) => cb.current.moreIdeas(lm) });
  cb.current = { enabled, getPose, moreIdeas, seen, say, answer, quiet, onAchieved };

  const speakAll = useCallback(async (lines, voice = cb.current.say) => {
    for (const line of lines ?? []) await voice(line);
  }, []);

  const start = useCallback(
    ({ lead = false, asked = false } = {}) => {
      const lm = cb.current.getPose();
      if (!cb.current.enabled) return false;
      if (!lm && !cb.current.seen()) return false;
      const lines = coach.current.suggest(lm, performance.now(), { lead });
      if (!lines) return false;
      setText(coach.current.active?.pose.text ?? null);
      speakAll(lines, asked ? cb.current.answer : cb.current.say);
      return true;
    },
    [speakAll],
  );

  // Shows an idea that was just spoken as an answer.
  const show = useCallback((say) => {
    if (!cb.current.enabled) return;
    coach.current.free(say, performance.now());
    setText(coach.current.active.pose.text);
  }, []);
  const state = useCallback(() => {
    const a = coach.current.active;
    if (!a || a.free) return null;
    return { done: a.pose.done(cb.current.getPose(), a.base), retry: a.pose.retry };
  }, []);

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
      const r = coach.current.update(cb.current.getPose(), performance.now(), { quiet: cb.current.quiet?.() });
      setText(r.text);
      if (r.achieved) {
        setText(null);
        speakAll(r.say);
        setTimeout(() => cb.current.onAchieved(), 500);
      } else if (r.say) speakAll(r.say);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [enabled, stop, speakAll]);

  return { text, active: text != null, start, stop, show, state };
}
