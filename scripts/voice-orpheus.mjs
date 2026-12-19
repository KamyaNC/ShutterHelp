import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allVoiceLines, clipName } from '../src/lib/voice-lines.js';

const VOICES = { female: 'hannah', male: 'troy' };
const MAX_CHARS = 190;
const GAP_MS = 10_500;
const SEP = ' ... ';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const folder = args.voice ?? 'male';
const voice = VOICES[folder] ?? folder;
const limit = Number(args.limit ?? Infinity);
const root = fileURLToPath(new URL('../public/voice/', import.meta.url));
const stage = join(root, `.staging-${folder}`);
const out = join(root, folder);
const work = fileURLToPath(new URL(`../node_modules/.cache/shutterhelp-orpheus/${voice}/`, import.meta.url));

function apiKey() {
  if (process.env.GROQ_API_KEY) return process.env.GROQ_API_KEY;
  const env = fileURLToPath(new URL('../.env.local', import.meta.url));
  const m = existsSync(env) && readFileSync(env, 'utf8').match(/^GROQ_API_KEY=(.+)$/m);
  if (!m) throw new Error('GROQ_API_KEY missing: put it in .env.local');
  return m[1].trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tts(key, input) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await fetch('https://api.groq.com/openai/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'canopylabs/orpheus-v1-english', voice, input, response_format: 'wav' }),
    });
    if (r.ok) return Buffer.from(await r.arrayBuffer());
    const body = await r.text();
    if (r.status === 429 && /per day|RPD/i.test(body)) throw new Error(`Daily TTS limit reached. Run again tomorrow to finish (progress is kept). ${body.slice(0, 160)}`);
    if (r.status !== 429) throw new Error(`TTS ${r.status}: ${body.slice(0, 200)}`);
    const wait = (Number(r.headers.get('retry-after')) || 12) * 1000;
    console.log(`  rate limited, waiting ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
  throw new Error('TTS kept failing');
}

function duration(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
}

const letters = (t) => String(t).toLowerCase().replace(/[^a-z]/g, '');

async function words(key, wav) {
  const cache = wav.replace(/\.wav$/, '.words.json');
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  const form = new FormData();
  form.append('file', new Blob([readFileSync(wav)], { type: 'audio/wav' }), 'batch.wav');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('language', 'en');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) throw new Error(`Whisper ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const list = ((await r.json()).words ?? []).map((w) => ({ w: letters(w.word), start: w.start, end: w.end }));
  writeFileSync(cache, JSON.stringify(list));
  return list;
}

function alignCuts(texts, list, total) {
  if (texts.length === 1) return [[0, total]];
  const heard = list.filter((x) => x.w);
  const want = texts.map((t) => letters(t).length);
  const sumWant = want.reduce((a, b) => a + b, 0);
  const got = heard.reduce((n, x) => n + x.w.length, 0);
  if (!heard.length || Math.abs(got - sumWant) > 0.12 * sumWant + 4) return null;
  const scale = got / sumWant;
  const cuts = [];
  let target = 0;
  for (let i = 0; i < texts.length - 1; i++) {
    target += want[i] * scale;
    let acc = 0;
    let best = null;
    for (let k = 0; k < heard.length - 1; k++) {
      acc += heard[k].w.length;
      const off = Math.abs(acc - target);
      const gap = heard[k + 1].start - heard[k].end;
      if (!best || off < best.off || (off === best.off && gap > best.gap)) best = { off, gap, at: (heard[k].end + heard[k + 1].start) / 2 };
    }
    if (!best || best.off > 3) return null;
    cuts.push(best.at);
  }
  const bounds = [0, ...cuts, total];
  for (let i = 1; i < bounds.length; i++) if (bounds[i] <= bounds[i - 1] + 0.3) return null;
  return texts.map((_, i) => [bounds[i], bounds[i + 1]]);
}

function encode(wav, [from, to], mp3) {
  const filt = 'silenceremove=start_periods=1:start_threshold=-48dB,areverse,silenceremove=start_periods=1:start_threshold=-48dB,areverse,adelay=60,loudnorm=I=-16:TP=-1.5:LRA=7';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(from), '-to', String(to), '-i', wav, '-af', filt, '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '56k', mp3]);
}

function batches(lines) {
  const out = [];
  let cur = [];
  for (const l of lines) {
    const joined = [...cur, l].join(SEP);
    if (cur.length && (joined.length > MAX_CHARS || cur.length >= 5)) {
      out.push(cur);
      cur = [l];
    } else cur.push(l);
  }
  if (cur.length) out.push(cur);
  return out;
}

const done = (all) => all.filter((t) => existsSync(join(stage, `${clipName(t)}.mp3`))).length;

async function main() {
  const key = apiKey();
  mkdirSync(stage, { recursive: true });
  mkdirSync(work, { recursive: true });
  const all = allVoiceLines();
  const todo = all.filter((t) => !existsSync(join(stage, `${clipName(t)}.mp3`)));
  console.log(`${folder} → Orpheus "${voice}": ${all.length} lines, ${todo.length} still to record`);
  const queue = batches(todo);
  let requests = 0;
  let last = 0;
  while (queue.length) {
    const group = queue.shift();
    const input = group.join(SEP);
    const wav = join(work, `${createHash('sha1').update(input).digest('hex')}.wav`);
    if (!existsSync(wav)) {
      if (requests >= limit) break;
      const wait = last + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      requests++;
      writeFileSync(wav, await tts(key, input));
    }
    const segs = alignCuts(group, await words(key, wav), duration(wav));
    if (!segs) {
      console.log(`  split unsure for ${group.length} lines, recording them one by one`);
      queue.unshift(...group.map((t) => [t]));
      continue;
    }
    group.forEach((t, i) => encode(wav, segs[i], join(stage, `${clipName(t)}.mp3`)));
    console.log(`${done(all)}/${all.length} ${group.map((t) => `"${t}"`).join(' | ')}`);
  }
  if (done(all) < all.length) {
    console.log(`Recorded ${done(all)}/${all.length}. Run again to finish; nothing was replaced yet.`);
    return;
  }
  writeFileSync(join(stage, 'manifest.json'), JSON.stringify({ voice: `orpheus:${voice}`, lines: Object.fromEntries(all.map((t) => [t, clipName(t)])) }, null, 2));
  if (existsSync(out)) renameSync(out, join(root, `.previous-${folder}-${Date.now()}`));
  renameSync(stage, out);
  console.log(`Done: public/voice/${folder} now uses Orpheus "${voice}" (${all.length} clips).`);
  for (const d of readdirSync(root).filter((n) => n.startsWith(`.previous-${folder}-`)).sort().slice(0, -1)) rmSync(join(root, d), { recursive: true, force: true });
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
