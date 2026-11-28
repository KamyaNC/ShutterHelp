import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allVoiceLines, clipName } from './voice-lines.js';
import { speakable } from './voice-pick.js';

test('every line the engine can speak is in the list, rear and selfie', () => {
  const lines = new Set(allVoiceLines());
  for (const t of [
    'Perfect. Hold it',
    'Step back a little',
    'Tilt the phone down a little',
    'Pan right a little, leave space where they look',
    'Move left a little, leave space where you look',
    'The frame cuts at the knees: step a little closer',
    'The frame cuts at the waist: hold the phone further away',
    'Hold the phone a little further away',
    'Backlit: brighten the face or turn toward the light',
    'Rotate the phone left to level it',
  ]) {
    assert.ok(lines.has(speakable(t)), t);
  }
  assert.ok(lines.size >= 50 && lines.size <= 120, `size ${lines.size}`);
});

test('waiting and no-person lines are not recorded (they are never spoken)', () => {
  const lines = new Set(allVoiceLines());
  assert.ok(!lines.has(speakable('No person in frame')));
  assert.ok(!lines.has(speakable('Hold still…')));
});

test('clip names are stable, file-safe and unique', () => {
  const names = allVoiceLines().map(clipName);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.match(n, /^[a-z0-9-]+$/);
  assert.equal(clipName('Perfect. Hold it right there.'), clipName('Perfect. Hold it right there.'));
});
