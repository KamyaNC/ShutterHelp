import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { allVoiceLines } from '../src/lib/voice-lines.js';

// Measures the recorded voice with ffmpeg: every line has a clip, loudness spread, true peak, clean edges.
const run = promisify(execFile);
const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../public/voice/male', import.meta.url)));
const RATE = 24_000;

const db = (x) => (x > 0 ? 20 * Math.log10(x) : -120);

async function measure(name) {
  const file = join(dir, `${name}.mp3`);
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', `${RATE}`, '-'], { encoding: 'buffer', maxBuffer: 1 << 26 });
  const x = new Float32Array(stdout.buffer, stdout.byteOffset, stdout.length >> 2);
  const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const edge = Math.round(0.005 * RATE);
  const loops = Math.ceil((8 * RATE) / x.length);
  // Short clips are looped so the gated loudness has enough 400 ms blocks to work with.
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-stream_loop', `${loops - 1}`, '-i', file, '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-']);
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  return {
    name,
    seconds: x.length / RATE,
    lufs: Number(summary.match(/I:\s+(-?[\d.]+) LUFS/)?.[1]),
    truePeak: Number(summary.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1]),
    head: db(peak(x.subarray(0, edge))),
    tail: db(peak(x.subarray(x.length - edge))),
  };
}

const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const missing = allVoiceLines().filter((t) => !manifest.lines[t] || !existsSync(join(dir, `${manifest.lines[t]}.mp3`)));
const files = readdirSync(dir).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4));
const used = new Set(Object.values(manifest.lines));
const orphans = files.filter((f) => !used.has(f));

const rows = [];
for (let i = 0; i < files.length; i += 8) rows.push(...(await Promise.all(files.slice(i, i + 8).map(measure))));
const lufs = rows.map((r) => r.lufs);
const out = {
  voice: manifest.voice,
  clips: files.length,
  lines: allVoiceLines().length,
  missing: missing.length,
  orphans: orphans.length,
  megabytes: +(files.reduce((n, f) => n + statSync(join(dir, `${f}.mp3`)).size, 0) / 1e6).toFixed(2),
  lufsMin: Math.min(...lufs),
  lufsMax: Math.max(...lufs),
  spread: +(Math.max(...lufs) - Math.min(...lufs)).toFixed(1),
  truePeakMax: Math.max(...rows.map((r) => r.truePeak)),
  headMax: +Math.max(...rows.map((r) => r.head)).toFixed(1),
  tailMax: +Math.max(...rows.map((r) => r.tail)).toFixed(1),
};
console.log(JSON.stringify(out));
if (process.argv.includes('--rows')) console.log(JSON.stringify(rows));
const bad = out.missing || out.orphans || out.spread > 3 || out.truePeakMax > -1 || out.headMax > -35 || out.tailMax > -35;
if (bad) process.exitCode = 1;
