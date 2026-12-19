import { useCallback, useEffect, useRef } from 'react';
import { pickVoice, speakable } from '../lib/voice-pick.js';
import { speakAi, ttsChunks } from '../lib/ai-client.js';

const ROOT = `${import.meta.env.BASE_URL}voice/`;

export function useVoice(enabled, voiceName = 'male', { live = false } = {}) {
  const BASE = `${ROOT}${voiceName}/`;
  const supported =
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window || 'speechSynthesis' in window);
  const ctxRef = useRef(null);
  const manifest = useRef(null);
  const engine = useRef('kokoro');
  const manifestP = useRef(null);
  const buffers = useRef(new Map());
  const playing = useRef(null);
  const fallbackVoice = useRef(null);
  const token = useRef(0);
  const warmWanted = useRef(false);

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
  }, [BASE]);

  const loadManifest = useCallback(() => {
    manifestP.current = fetch(`${BASE}manifest.json`)
      .then((r) => r.json())
      .then((m) => {
        manifest.current = m.lines ?? {};
        engine.current = String(m.voice ?? '').startsWith('orpheus') ? 'orpheus' : 'kokoro';
        if (warmWanted.current) Object.values(manifest.current).forEach((n) => load(n));
      })
      .catch(() => {
        manifest.current = {};
      });
    return manifestP.current;
  }, [BASE, load]);

  useEffect(() => {
    buffers.current = new Map();
    if (!manifest.current || !ctxRef.current) return;
    manifest.current = null;
    loadManifest();
  }, [BASE]);

  const stop = useCallback(() => {
    token.current++;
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

  const playBuffer = useCallback((ctx, buf, mine) => {
    if (mine !== token.current) return Promise.resolve();
    try {
      playing.current?.stop();
    } catch {
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    playing.current = src;
    return new Promise((resolve) => {
      src.onended = resolve;
      src.start();
    });
  }, []);

  const liveVoice = useCallback(
    async (spoken, ctx, mine) => {
      const pending = ttsChunks(spoken).map((chunk) =>
        speakAi(chunk, voiceName, 'orpheus')
          .then((b) => ctx.decodeAudioData(b))
          .catch(() => null),
      );
      if (!pending.length) return false;
      const first = await pending[0];
      if (!first) return false;
      await playBuffer(ctx, first, mine);
      for (const p of pending.slice(1)) {
        const buf = await p;
        if (!buf || mine !== token.current) break;
        await playBuffer(ctx, buf, mine);
      }
      return true;
    },
    [voiceName, playBuffer],
  );

  const say = useCallback(
    async (text) => {
      if (!enabled || !text) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const spoken = speakable(text);
      stop();
      const mine = ++token.current;
      if (!manifest.current && manifestP.current) await Promise.race([manifestP.current, new Promise((r) => setTimeout(r, 1500))]);
      if (mine !== token.current) return;
      const name = manifest.current?.[spoken];
      const ctx = ctxRef.current;
      if (name && ctx) {
        const buf = await load(name);
        if (mine !== token.current) return;
        if (buf instanceof AudioBuffer) return playBuffer(ctx, buf, mine);
      }
      if (live && ctx) {
        if (await liveVoice(spoken, ctx, mine)) return;
        if (mine !== token.current) return;
      }
      if (!('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(spoken.replace(/\[[^\]]{1,24}\]\s*/g, ''));
      if (fallbackVoice.current) {
        u.voice = fallbackVoice.current;
        u.lang = fallbackVoice.current.lang;
      }
      u.rate = 0.92;
      u.volume = 0.9;
      return new Promise((resolve) => {
        u.onend = resolve;
        u.onerror = resolve;
        window.speechSynthesis.speak(u);
      });
    },
    [enabled, load, stop, live, liveVoice, playBuffer],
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
    if (!manifest.current && !manifestP.current) loadManifest();
  }, [loadManifest]);
  const warm = useCallback(() => {
    warmWanted.current = true;
    Object.values(manifest.current ?? {}).forEach((n) => load(n));
  }, [load]);

  return { supported, say, prime, stop, warm };
}
