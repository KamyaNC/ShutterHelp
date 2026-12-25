import { useCallback, useEffect, useRef } from 'react';
import { maleVoices, pickVoice, speakable } from '../lib/voice-pick.js';
import { aiStatus, captionOf, speakAi, ttsChunks } from '../lib/ai-client.js';
import { createOutput, createSpeech } from '../lib/voice-chain.js';
import { MODE_LINES } from '../lib/modes.js';
import { firstLines } from '../lib/chat.js';
import { ASSISTANT_LINES } from '../lib/assistant-lines.js';

const ROOT = `${import.meta.env.BASE_URL}voice/`;
// Greeting, camera and mode lines: decoded first, everything else when the page is idle.
const FIRST_LINES = () => [...firstLines(new Date().getHours()), ...ASSISTANT_LINES.slice(0, 4), ...MODE_LINES].map(speakable);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const idle = () => new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(r, { timeout: 500 }) : setTimeout(r, 30)));

export function useVoice(enabled, voiceName = 'male') {
  const BASE = `${ROOT}${voiceName}/`;
  const supported =
    typeof window !== 'undefined' && ('AudioContext' in window || 'webkitAudioContext' in window || 'speechSynthesis' in window);
  const ctxRef = useRef(null);
  const output = useRef(null);
  const manifest = useRef(null);
  const manifestP = useRef(null);
  const buffers = useRef(new Map());
  const clips = useRef(new Map());
  const warming = useRef(null);
  const speech = useRef(null);
  const freeAt = useRef(0);
  const pending = useRef(null);
  const fallbackVoice = useRef(null);
  const token = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const pick = () => {
      fallbackVoice.current = pickVoice(maleVoices(window.speechSynthesis.getVoices()), navigator.language || 'en-US');
    };
    pick();
    window.speechSynthesis.addEventListener('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', pick);
  }, []);

  const audio = useCallback(() => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && (!ctxRef.current || ctxRef.current.state === 'closed')) {
      ctxRef.current = new AC();
      output.current = createOutput(ctxRef.current);
      freeAt.current = 0;
    }
    return ctxRef.current;
  }, []);

  const loadManifest = useCallback(() => {
    manifestP.current ??= fetch(`${BASE}manifest.json`)
      .then((r) => r.json())
      .then((m) => {
        manifest.current = m.lines ?? {};
      })
      .catch(() => {
        manifestP.current = null; // try again on the next line
      });
    return manifestP.current;
  }, [BASE]);

  // Fetched before the first tap, so even the first line finds its clip.
  useEffect(() => {
    manifest.current = null;
    manifestP.current = null;
    buffers.current = new Map();
    clips.current = new Map();
    loadManifest();
    aiStatus(); // the server loads its live voice when asked this, even with the assistant off
  }, [loadManifest]);

  const fetchClip = useCallback(
    (name) => {
      const kept = clips.current;
      if (!kept.has(name)) {
        const got = fetch(`${BASE}${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
        got.catch(() => kept.delete(name));
        kept.set(name, got);
      }
      return kept.get(name);
    },
    [BASE],
  );

  const load = useCallback(
    (name) => {
      const ctx = ctxRef.current;
      const cache = buffers.current;
      if (!ctx) return Promise.resolve(null);
      if (!cache.has(name)) {
        cache.set(
          name,
          fetchClip(name)
            .then((b) => {
              clips.current.delete(name); // decoding uses the bytes up
              return ctx.decodeAudioData(b);
            })
            .catch(() => {
              cache.delete(name);
              return null;
            }),
        );
      }
      return cache.get(name);
    },
    [fetchClip],
  );

  const warm = useCallback(async () => {
    await loadManifest();
    const cache = buffers.current;
    if (!ctxRef.current || !manifest.current || warming.current === cache) return;
    warming.current = cache;
    const lines = manifest.current;
    await Promise.all(FIRST_LINES().map((t) => lines[t] && load(lines[t])));
    await sleep(4000); // the person detector loads first
    // The rest is only fetched. Decoded, all lines together take about 100 MB, too much for a phone.
    for (const name of Object.values(lines)) {
      await idle();
      if (buffers.current !== cache) return;
      if (!cache.has(name)) await fetchClip(name).catch(() => {});
    }
  }, [load, fetchClip, loadManifest]);

  const stop = useCallback(() => {
    token.current++;
    pending.current?.abort();
    pending.current = null;
    if (speech.current) freeAt.current = speech.current.stop();
    speech.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);

  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && stop();
    // iOS suspends or interrupts audio behind our back; any tap brings it back.
    const wake = () => {
      const ctx = ctxRef.current;
      if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
    };
    document.addEventListener('visibilitychange', hidden);
    document.addEventListener('pointerdown', wake);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      document.removeEventListener('pointerdown', wake);
      stop();
    };
  }, [stop]);

  const utterance = useCallback(() => {
    speech.current ??= createSpeech(ctxRef.current, output.current, freeAt.current);
    return speech.current;
  }, []);

  // Starting the audio engine blocks the page for about 0.2 s: do it before the first tap, not in it.
  useEffect(() => {
    const id = setTimeout(() => idle().then(audio), 1000);
    return () => clearTimeout(id);
  }, [audio]);

  // Sentence by sentence: the first one plays while the server is still making the rest.
  const liveVoice = useCallback(
    async (spoken, ctx, mine, signal) => {
      const pieces = ttsChunks(spoken).map((chunk) =>
        speakAi(chunk, voiceName, 'kokoro', signal)
          .then((b) => ctx.decodeAudioData(b))
          .catch(() => null),
      );
      let last = null;
      for (const piece of pieces) {
        const buf = await piece;
        if (mine !== token.current) return true;
        if (!buf) break;
        last = utterance().add(buf);
      }
      if (!last) return false;
      await last;
      return true;
    },
    [voiceName, utterance],
  );

  // Very last resort, when neither a clip nor the live voice can be had.
  const browserVoice = useCallback((text, spoken) => {
    if (!('speechSynthesis' in window) || !fallbackVoice.current) return undefined;
    const shown = captionOf(text);
    if (shown && document.body?.textContent?.includes(shown)) return undefined;
    const u = new SpeechSynthesisUtterance(captionOf(spoken));
    u.voice = fallbackVoice.current;
    u.lang = fallbackVoice.current.lang;
    u.rate = 0.95;
    u.volume = 0.9;
    return new Promise((resolve) => {
      u.onend = resolve;
      u.onerror = resolve;
      setTimeout(resolve, 3000 + spoken.length * 90); // some browsers never report the end
      window.speechSynthesis.speak(u);
    });
  }, []);

  const say = useCallback(
    async (text) => {
      if (!enabled || !text) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const spoken = speakable(text);
      stop();
      const mine = token.current;
      const ctl = new AbortController();
      pending.current = ctl;
      // Whatever it is waiting for, a stopped or replaced line resolves at once.
      const cancelled = new Promise((resolve) => ctl.signal.addEventListener('abort', () => resolve()));
      const run = async () => {
        const ctx = audio();
        if (ctx && ctx.state !== 'running') {
          await Promise.race([ctx.resume().catch(() => {}), sleep(600)]);
          if (mine !== token.current || ctx.state !== 'running') return;
        }
        if (!manifest.current) await Promise.race([loadManifest(), sleep(1500)]);
        if (mine !== token.current) return;
        const name = manifest.current?.[spoken];
        if (name && ctx) {
          const buf = await Promise.race([load(name), sleep(3000)]);
          if (mine !== token.current) return;
          if (buf) return utterance().add(buf);
        }
        if (ctx && (await liveVoice(spoken, ctx, mine, ctl.signal))) return;
        if (mine !== token.current) return;
        return browserVoice(text, spoken);
      };
      return Promise.race([run().catch(() => {}), cancelled]);
    },
    [enabled, stop, audio, loadManifest, load, utterance, liveVoice, browserVoice],
  );

  const prime = useCallback(() => {
    audio()?.resume?.().catch(() => {});
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
    warm();
  }, [audio, warm]);

  return { supported, say, prime, stop, warm };
}
