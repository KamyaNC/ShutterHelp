import test from 'node:test';
import assert from 'node:assert/strict';
import { talkAboutView } from './view-talk.js';

test('a good frame gets a natural yes and a hold', () => {
  const s = talkAboutView({ face: true, ready: true, score: 0.95, light: 'overcast' });
  assert.match(s, /good|nice/i);
  assert.match(s, /hold|stay/i);
});

test('a nearly-good frame gets one small, specific fix', () => {
  const s = talkAboutView({ face: true, score: 0.7, hint: 'Pan left a little' });
  assert.match(s, /nearly|close|almost/i);
  assert.match(s, /move the phone a little to the left\./i);
});

test('a far-off frame says what to do first', () => {
  const s = talkAboutView({ face: true, score: 0.3, hint: 'Step back a little', light: 'backlit' });
  assert.match(s, /not quite yet\. step back, just a little\./i);
  assert.doesNotMatch(s, /behind you/); // one helpful thing at a time
});

test('problems the models see come before framing', () => {
  assert.match(talkAboutView({ face: false }), /can't see anyone/);
  assert.match(talkAboutView({ face: true, shaking: true, ready: true }), /shaky/);
  assert.match(talkAboutView({ face: true, quality: 'defocus' }), /tap on the face/i);
});

test('replies vary so it does not sound like a recording', () => {
  const a = talkAboutView({ face: true, ready: true, score: 1 }, 0);
  const b = talkAboutView({ face: true, ready: true, score: 1 }, 1);
  assert.notEqual(a, b);
});
