const BASE = `${import.meta.env?.BASE_URL ?? '/'}api/ai/`;

export class AiCallError extends Error {
  constructor(status, retryAfter) {
    super(`AI ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

let statusPromise = null;
export function aiStatus() {
  statusPromise ??= fetch(`${BASE}status`)
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((j) => j.enabled === true)
    .catch(() => {
      statusPromise = null; // not reachable now: ask again next time
      return false;
    });
  return statusPromise;
}

async function post(route, body, { audio = false, timeoutMs = 12000, signal } = {}) {
  const ctl = new AbortController();
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  if (signal?.aborted) ctl.abort();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${BASE}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok) throw new AiCallError(r.status, Number(r.headers.get('retry-after')) || undefined);
    return audio ? r.arrayBuffer() : r.json();
  } catch (e) {
    if (e instanceof AiCallError) throw e;
    throw new AiCallError(0);
  } finally {
    clearTimeout(timer);
  }
}

export const askAi = (body) => post('chat', body);
export const speakAi = (text, voice, engine, signal) => post('speak', { text, voice, engine }, { audio: true, timeoutMs: 20000, signal });

export function captionOf(text) {
  return String(text ?? '').replace(/\[[^\]]{1,24}\]\s*/g, '').trim();
}

export function frameDataUrl(video, { maxWidth = 512, mirror = false } = {}) {
  if (!video?.videoWidth) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  const ctx = c.getContext('2d');
  if (mirror) {
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}

// One piece per sentence, so the first one can be heard while the rest are still being made.
export function ttsChunks(text, max = 200) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  const sentences = s.match(/.+?(?:[.!?…]+(?=\s|$)|$)/g) ?? [];
  const out = [];
  let cur = '';
  for (let part of sentences) {
    part = part.trim();
    if (cur && (cur.length >= 12 || cur.length + part.length >= max)) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur} ${part}` : part;
    while (cur.length > max) {
      const cut = cur.lastIndexOf(' ', max);
      out.push(cur.slice(0, cut > 0 ? cut : max));
      cur = cur.slice(cut > 0 ? cut + 1 : max);
    }
  }
  if (cur) out.push(cur);
  return out;
}
