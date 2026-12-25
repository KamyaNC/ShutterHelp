import { spawn } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';

export const KOKORO_VOICES = { female: 'af_bella', male: 'am_michael' };
// Also read by scripts/voice-record.mjs, so live replies and recorded clips always match.
export const KOKORO_SPEED = 0.95; // a friend talking, not an announcer
const START_MS = 90_000;
const SPEAK_MS = 20_000;

export function createKokoro(mlDir) {
  let proc = null;
  let ready = null;
  let seq = 0;
  let buf = '';
  let tail = Promise.resolve();
  let warmed = null;
  const waiting = new Map();

  function start() {
    proc = spawn('uv', ['run', '--quiet', '--group', 'voice', 'sh-voice-serve'], { cwd: mlDir, stdio: ['pipe', 'pipe', 'ignore'] });
    const self = proc;
    buf = '';
    proc.stdin.on('error', () => {}); // a write to a process that just died is reported by 'exit'
    let markReady;
    let fail;
    ready = new Promise((res, rej) => {
      markReady = res;
      fail = rej;
    });
    ready.catch(() => {});
    const timer = setTimeout(() => {
      fail(new Error('Kokoro did not start'));
      self.kill();
    }, START_MS);
    proc.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.ready) {
          clearTimeout(timer);
          markReady();
          continue;
        }
        const w = waiting.get(msg.id);
        if (!w) continue;
        waiting.delete(msg.id);
        if (msg.error) w.reject(new Error(msg.error));
        else w.resolve(msg.path);
      }
    });
    const down = () => {
      clearTimeout(timer);
      fail(new Error('Kokoro stopped'));
      if (proc !== self) return;
      proc = null;
      warmed = null;
      for (const w of waiting.values()) w.reject(new Error('Kokoro stopped'));
      waiting.clear();
    };
    proc.on('exit', down);
    proc.on('error', down);
  }

  async function run(text) {
    if (!proc) start();
    await ready;
    const id = `r${++seq}`;
    const self = proc;
    let timer;
    const path = await new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      self.stdin.write(`${JSON.stringify({ id, text: String(text).replace(/\[[^\]]{1,24}\]\s*/g, ''), voice: KOKORO_VOICES.male, speed: KOKORO_SPEED })}\n`);
      timer = setTimeout(() => {
        if (!waiting.delete(id)) return;
        reject(new Error('Kokoro timed out'));
        self.kill(); // stuck: the next request starts a fresh one
      }, SPEAK_MS);
    }).finally(() => clearTimeout(timer));
    const wav = await readFile(path);
    unlink(path).catch(() => {});
    return wav;
  }

  // One at a time, so each request's time limit covers only its own work.
  function speak(text, voiceName, abandoned) {
    // A line the page has already dropped is not worth making when its turn comes.
    const job = tail.then(() => (abandoned?.() ? Promise.reject(new Error('Dropped')) : run(text)));
    tail = job.catch(() => {});
    return job;
  }

  // Loads the model before the first question: "ready" alone only means Python has started.
  speak.warm = () => (warmed ??= speak('Ready.').then(() => {}, () => void (warmed = null)));
  speak.close = () => proc?.kill();
  process.once('exit', speak.close);
  return speak;
}
