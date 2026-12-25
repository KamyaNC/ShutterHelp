import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maleVoices, pickVoice, speakable } from './voice-pick.js';

const v = (name, lang = 'en-US', localService = true) => ({ name, lang, localService });

test('a premium or natural voice beats the robotic default', () => {
  const voices = [v('Fred'), v('Alex'), v('Samantha'), v('Ava (Premium)')];
  assert.equal(pickVoice(voices, 'en-US').name, 'Ava (Premium)');
});

test('novelty voices are never chosen', () => {
  assert.equal(pickVoice([v('Zarvox'), v('Bad News'), v('Karen', 'en-AU')], 'en-US').name, 'Karen');
});

test("Chrome's Google voices beat the plain local ones", () => {
  assert.equal(pickVoice([v('eSpeak English'), v('Google UK English Female', 'en-GB', false)], 'en-IN').name, 'Google UK English Female');
});

test("the person's own language comes first", () => {
  assert.equal(pickVoice([v('Samantha', 'en-US'), v('Rishi', 'en-IN')], 'en-IN').name, 'Rishi');
});

test('nothing to pick from gives null', () => {
  assert.equal(pickVoice([], 'en-US'), null);
});

test('spoken lines are gentler than the on-screen ones', () => {
  assert.equal(speakable('Perfect. Hold it'), 'Perfect, hold it right there.');
  assert.equal(speakable('Step back a little'), 'Step back, just a little.');
  assert.equal(speakable('The face is too dark'), 'A little more light on the face, please.');
});

test('the browser fallback never uses a female voice', () => {
  const voices = [v('Samantha'), v('Google UK English Female', 'en-GB'), v('Daniel', 'en-GB'), v('Google UK English Male', 'en-GB')];
  assert.deepEqual(maleVoices(voices).map((x) => x.name), ['Daniel', 'Google UK English Male']);
  assert.equal(pickVoice(maleVoices([v('Samantha')]), 'en-US'), null);
});

test('no line is spoken with a trailing-off pause', () => {
  assert.equal(speakable('Hmm... nearly... I think... Now hold…'), 'Hmm, nearly, I think. Now hold.');
  assert.equal(speakable('Ready?... Let me look...'), 'Ready? Let me look.');
  assert.equal(speakable('I will wait. It is dark'), "I'll wait. It's dark.");
});
