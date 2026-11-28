// Writes every spoken line and its clip name for the offline voice recorder.
import { writeFileSync, mkdirSync } from 'node:fs';
import { allVoiceLines, clipName } from '../src/lib/voice-lines.js';

const out = new URL('../ml/data/derived/voice_lines.json', import.meta.url);
mkdirSync(new URL('.', out), { recursive: true });
const lines = allVoiceLines().map((text) => ({ text, name: clipName(text) }));
writeFileSync(out, JSON.stringify(lines, null, 2));
console.log(`${lines.length} lines → ml/data/derived/voice_lines.json`);
