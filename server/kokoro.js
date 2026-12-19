import { spawn } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';

export const KOKORO_VOICES = { female: 'af_bella', male: 'am_michael' };
const START_MS = 90_000;
const SPEAK_MS = 20_000;

export function createKokoro(mlDir) {
  let proc = null;
  let ready = null;
  let seq = 0;
  let buf = '';
  const waiting = new Map();

  function start() {
    proc = spawn('uv', ['run', '--quiet', '--group', 'voice', 'sh-voice-serve'], { cwd: mlDir, stdio: ['pipe', 'pipe', 'ignore'] });
    let markReady;
    let fail;
    ready = new Promise((res, rej) => {
      markReady = res;
      fail = rej;
    });
    const timer = setTimeout(() => fail(new Error('Kokoro did not start')), START_MS);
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
      proc = null;
      for (const w of waiting.values()) w.reject(new Error('Kokoro stopped'));
      waiting.clear();
    };
    proc.on('exit', down);
    proc.on('error', down);
  }

  async function speak(text, voiceName) {
    if (!proc) start();
    await ready;
    const id = `r${++seq}`;
    const path = await new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      proc.stdin.write(`${JSON.stringify({ id, text: String(text).replace(/\[[^\]]{1,24}\]\s*/g, ''), voice: KOKORO_VOICES.male, speed: 1 })}\n`);
      setTimeout(() => waiting.delete(id) && reject(new Error('Kokoro timed out')), SPEAK_MS);
    });
    const wav = await readFile(path);
    unlink(path).catch(() => {});
    return wav;
  }

  speak.close = () => proc?.kill();
  return speak;
}
