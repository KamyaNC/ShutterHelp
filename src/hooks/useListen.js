import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
const RESTART_MS = 250;
// Android Chrome, in continuous mode, marks every growing guess final with confidence 0.
// Treat those as partial results, and as the final one once nothing newer arrives.
const UNSURE_FINAL_MS = 900;

export function useListen({ onText, onPartial, active, lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US' }) {
  const [state, setState] = useState(!Recognition ? 'unsupported' : Recognition.available ? 'checking' : 'ready');
  const [local, setLocal] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const timer = useRef(null);
  const cb = useRef(onText);
  cb.current = onText;
  const partialCb = useRef(onPartial);
  partialCb.current = onPartial;
  const want = useRef(false);
  const backoff = useRef(RESTART_MS);
  const unsure = useRef(null);
  want.current = active && (state === 'ready' || state === 'downloadable');

  useEffect(() => {
    if (!Recognition?.available) return;
    Recognition.available({ langs: [lang], processLocally: true })
      .then((r) => {
        setLocal(r === 'available');
        setState(r === 'downloadable' || r === 'downloading' ? 'downloadable' : 'ready');
      })
      .catch(() => {
        setLocal(false);
        setState('ready');
      });
  }, [lang]);

  const flush = useCallback(() => {
    const u = unsure.current;
    if (!u) return;
    clearTimeout(u.timer);
    unsure.current = null;
    if (want.current) cb.current?.(u.alternatives);
  }, []);

  const halt = useCallback(() => {
    clearTimeout(timer.current);
    clearTimeout(unsure.current?.timer);
    unsure.current = null;
    const r = rec.current;
    rec.current = null;
    try {
      r?.abort();
    } catch {
    }
    setListening(false);
  }, []);

  const begin = useCallback(() => {
    if (!want.current || rec.current) return;
    const r = new Recognition();
    r.lang = lang;
    if (local) r.processLocally = true;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.onresult = (e) => {
      backoff.current = RESTART_MS;
      if (!want.current) return;
      const from = e.resultIndex ?? e.results.length - 1;
      const interim = [];
      // Chrome may split one unfinished sentence over several results, so read them together.
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res) continue;
        if (res.isFinal === false) {
          interim.push(res[0]?.transcript ?? '');
          continue;
        }
        if (i < from) continue;
        const alternatives = [...res].map((a) => a.transcript);
        if (res[0]?.confidence !== 0) {
          clearTimeout(unsure.current?.timer);
          unsure.current = null;
          cb.current?.(alternatives);
          continue;
        }
        const text = alternatives[0].trim().toLowerCase();
        const held = unsure.current?.alternatives[0].trim().toLowerCase();
        if (held && !text.startsWith(held)) flush();
        clearTimeout(unsure.current?.timer);
        unsure.current = { alternatives, timer: setTimeout(flush, UNSURE_FINAL_MS) };
        partialCb.current?.(alternatives[0]);
      }
      if (interim.length) partialCb.current?.(interim.join(' ').replace(/\s+/g, ' ').trim());
    };
    r.onerror = (e) => {
      backoff.current = e.error === 'network' || e.error === 'audio-capture' ? Math.min(backoff.current * 2, 8000) : RESTART_MS;
      if (['language-not-supported', 'service-not-allowed', 'not-allowed'].includes(e.error)) {
        want.current = false;
        setState(e.error === 'not-allowed' ? 'denied' : 'unsupported');
      }
    };
    r.onend = () => {
      if (rec.current !== r) return;
      flush();
      rec.current = null;
      setListening(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(begin, backoff.current);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      backoff.current = Math.min(backoff.current * 2, 8000);
      clearTimeout(timer.current);
      timer.current = setTimeout(begin, backoff.current);
    }
  }, [lang, local, flush]);

  useEffect(() => {
    halt();
    if (active && (state === 'ready' || state === 'downloadable')) begin();
  }, [active, state, begin, halt]);

  useEffect(() => halt, [halt]);

  const enable = useCallback(async () => {
    if (state !== 'downloadable') return state === 'ready';
    setState('installing');
    const ok = await Recognition.install({ langs: [lang], processLocally: true }).catch(() => false);
    setLocal(Boolean(ok));
    setState('ready');
    return true;
  }, [state, lang]);

  return {
    supported: ['ready', 'downloadable', 'installing'].includes(state),
    state: state === 'downloadable' ? 'ready' : state,
    listening,
    enable,
  };
}
