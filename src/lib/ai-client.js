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
    .catch(() => false);
  return statusPromise;
}

async function post(route, body, { audio = false, timeoutMs = 12000 } = {}) {
  const ctl = new AbortController();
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
export const sceneAi = (body) => post('scene', body);
export const speakAi = (text, voice, engine) => post('speak', { text, voice, engine }, { audio: true, timeoutMs: 15000 });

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

export function ttsChunks(text, max = 200) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return [];
  if (s.length <= max) return [s];
  const parts = s.match(/[^.!?…]+(?:\.\.\.|[.!?…]+)?\s*/g) ?? [s];
  const out = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).trim().length <= max) cur += p;
    else {
      if (cur.trim()) out.push(cur.trim());
      cur = p.length > max ? p.slice(0, max) : p;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
