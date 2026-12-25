import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { AiError, chat, createTts } from './ai.js';
import { createKokoro } from './kokoro.js';

const BODY_LIMIT = 2_000_000;
const PER_MINUTE = 40;
const SPEAK_PER_MINUTE = 120; // the local voice is free, and each sentence of a reply is one request

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > BODY_LIMIT) {
        reject(new AiError(413, 'Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new AiError(400, 'Bad JSON'));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (Buffer.isBuffer(body)) {
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.end(body);
  } else {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  }
}

function limiter(perMinute) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(ip, list);
    return list.length <= perMinute;
  };
}

function middleware(key, httpServer) {
  const cacheDir = fileURLToPath(new URL('../node_modules/.cache/shutterhelp-tts/', import.meta.url));
  const local = process.env.SH_NO_KOKORO ? null : createKokoro(fileURLToPath(new URL('../ml/', import.meta.url)));
  const speak = createTts(key, cacheDir, { local });
  httpServer?.once('listening', () => local?.warm());
  httpServer?.once('close', () => local?.close());
  const allow = limiter(PER_MINUTE);
  const allowSpeak = limiter(SPEAK_PER_MINUTE);
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/ai/')) return next();
    const route = req.url.split('?')[0].slice('/api/ai/'.length);
    if (route === 'status') {
      local?.warm(); // not awaited: the model loads while the page is still opening
      return send(res, 200, { enabled: Boolean(key) });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
    if (!key && route !== 'speak') return send(res, 503, { error: 'The assistant has no API key on the server' });
    const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'local';
    if (!(route === 'speak' ? allowSpeak : allow)(ip)) return send(res, 429, { error: 'Slow down a little' }, { 'Retry-After': '20' });
    try {
      const body = await readJson(req);
      if (route === 'chat') return send(res, 200, await chat(key, body));
      if (route === 'speak') return send(res, 200, await speak(body.text, body.voice, body.engine === 'kokoro' ? 'kokoro' : 'orpheus', () => res.destroyed));
      return send(res, 404, { error: 'Unknown route' });
    } catch (e) {
      const status = e instanceof AiError ? e.status : 500;
      if (res.destroyed) return undefined; // the page stopped waiting
      const limited = status === 429;
      if (!limited) console.warn(`[ai] ${route} ${status}: ${String(e.message).slice(0, 200)}`);
      return send(res, limited ? 429 : status >= 400 && status < 600 ? status : 500, { error: limited ? 'The AI is busy. Try again shortly' : 'The assistant could not answer' }, e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {});
    }
  };
}

export function aiPlugin() {
  let key = '';
  return {
    name: 'shutterhelp-ai',
    configResolved(config) {
      key = loadEnv(config.mode, config.envDir ?? config.root, '').GROQ_API_KEY || process.env.GROQ_API_KEY || '';
    },
    configureServer(server) {
      server.middlewares.use(middleware(key, server.httpServer));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(key, server.httpServer));
    },
  };
}
