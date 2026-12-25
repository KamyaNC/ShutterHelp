// One command for the recorded voice: `node scripts/voice-record.mjs`.
// Records only lines that are new or reworded (all of them if the voice, speed or mastering
// changed), removes clips no line uses, writes the manifest and measures the result.
// Needs uv and ffmpeg.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KOKORO_SPEED, KOKORO_VOICES } from '../server/kokoro.js';
import { allVoiceLines, clipName } from '../src/lib/voice-lines.js';

const MASTERING = 2; // raise when the mastering in voice_clips.py changes
const voice = KOKORO_VOICES.male;
const recipe = `${voice}@${KOKORO_SPEED}/${MASTERING}`;
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const out = at('../public/voice/male');
const stage = at('../public/voice/.staging-male');
const todoFile = at('../ml/data/derived/voice_todo.json');

function run(cmd, args, cwd) {
  const { status } = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

let old = {};
try {
  old = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
} catch {
  // no manifest yet: record everything
}
const lines = allVoiceLines().map((text) => ({ text, name: clipName(text) }));
const todo = lines.filter((l) => old.recipe !== recipe || !existsSync(join(out, `${l.name}.mp3`)));
console.log(`${lines.length} lines, ${todo.length} to record (${recipe})`);

mkdirSync(out, { recursive: true });
if (todo.length) {
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(at('../ml/data/derived/'), { recursive: true });
  writeFileSync(todoFile, JSON.stringify(todo));
  run('uv', ['run', '--group', 'voice', 'sh-voice', '--voice', voice, '--speed', String(KOKORO_SPEED), '--lines', todoFile, '--out', stage], at('../ml/'));
  // Nothing in the app's folder changes until every new clip exists.
  for (const l of todo) renameSync(join(stage, `${l.name}.mp3`), join(out, `${l.name}.mp3`));
  rmSync(stage, { recursive: true, force: true });
  rmSync(todoFile);
}
const used = new Set(lines.map((l) => `${l.name}.mp3`));
const orphans = readdirSync(out).filter((f) => f.endsWith('.mp3') && !used.has(f));
for (const f of orphans) rmSync(join(out, f));
console.log(`${orphans.length} unused clips removed`);
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ voice, speed: KOKORO_SPEED, recipe, lines: Object.fromEntries(lines.map((l) => [l.text, l.name])) }, null, 1));
run(process.execPath, [at('./voice-check.mjs'), out]);
