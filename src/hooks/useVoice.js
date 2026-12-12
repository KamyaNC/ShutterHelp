import { useCallback, useEffect, useRef } from 'react';
import { pickVoice, speakable } from '../lib/voice-pick.js';

const BASE = `${import.meta.env.BASE_URL}voice/`;

export function useVoice(enabled) {
  const supported =
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window || 'speechSynthesis' in window);
  const ctxRef = useRef(null);
  const manifest = useRef(null);
  const buffers = useRef(new Map());
  const playing = useRef(null);
  const fallbackVoice = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const pick = () => {
      fallbackVoice.current = pickVoice(window.speechSynthesis.getVoices(), navigator.language || 'en-US');
    };
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pick);
  }, []);

  const load = useCallback(async (name) => {
    const ctx = ctxRef.current;
    if (!ctx) return null;
    const have = buffers.current.get(name);
    if (have) return have;
    const p = fetch(`${BASE}${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => {
        buffers.current.set(name, buf);
        return buf;
      })
      .catch(() => {
        buffers.current.delete(name);
        return null;
      });
    buffers.current.set(name, p);
    return p;
  }, []);

  const stop = useCallback(() => {
    try {
      playing.current?.stop();
    } catch {
    }
    playing.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);

  const say = useCallback(
    async (text) => {
      if (!enabled || !text) return;
      const spoken = speakable(text);
      stop();
      const name = manifest.current?.[spoken];
      const ctx = ctxRef.current;
      if (name && ctx) {
        const buf = await load(name);
        if (buf instanceof AudioBuffer) {
          stop();
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(ctx.destination);
          playing.current = src;
          return new Promise((resolve) => {
            src.onended = resolve;
            src.start();
          });
        }
      }
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(spoken);
      if (fallbackVoice.current) {
        u.voice = fallbackVoice.current;
        u.lang = fallbackVoice.current.lang;
      }
      u.rate = 0.96;
      u.volume = 0.9;
      return new Promise((resolve) => {
        u.onend = resolve;
        u.onerror = resolve;
        window.speechSynthesis.speak(u);
      });
    },
    [enabled, load, stop],
  );

  const prime = useCallback(() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !ctxRef.current) ctxRef.current = new AC();
    ctxRef.current?.resume?.().catch(() => {});
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
    if (!manifest.current) {
      fetch(`${BASE}manifest.json`)
        .then((r) => r.json())
        .then((m) => {
          manifest.current = m.lines ?? {};
          Object.values(manifest.current).forEach((n) => load(n));
        })
        .catch(() => {
          manifest.current = {};
        });
    }
  }, [load]);

  return { supported, say, prime, stop };
}
