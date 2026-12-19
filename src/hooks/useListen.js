import { useCallback, useEffect, useRef, useState } from 'react';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : undefined;
const RESTART_MS = 250;

export function useListen({ onText, onPartial, active, paused, lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US' }) {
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
  want.current = active && !paused && (state === 'ready' || state === 'downloadable');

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

  const halt = useCallback(() => {
    clearTimeout(timer.current);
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
      for (let i = e.resultIndex ?? e.results.length - 1; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res) continue;
        if (res.isFinal !== false) cb.current?.([...res].map((a) => a.transcript));
        else partialCb.current?.(res[0]?.transcript ?? '');
      }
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
    }
  }, [lang, local]);

  useEffect(() => {
    halt();
    if (active && !paused && (state === 'ready' || state === 'downloadable')) begin();
  }, [active, paused, state, begin, halt]);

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
    local,
    listening,
    enable,
  };
}
