import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setCommandModel, understand } from './command-model.js';
import { parseCommand } from './commands.js';
import { routeSpeech } from './assistant-route.js';

const json = JSON.parse(readFileSync(new URL('./command-model.json', import.meta.url)));
test('without the model the rules work as before', () => {
  assert.deepEqual(understand('flip the camera'), parseCommand('flip the camera'));
  assert.equal(understand('settings please'), null);
});

test('with it, wordings nobody listed are obeyed on the phone', () => {
  setCommandModel(json);
  for (const [s, action, value] of [['settings please', 'settings'], ['can you do it in black and white', 'look', 'mono'], ['no more talking', 'voice', false], ['pull up the photos we took', 'photos', 'open'], ['change to the other side camera', 'switch'], ['could you lighten the image', 'ev', 1]]) {
    const c = understand(s);
    assert.equal(c?.action, action, s);
    if (value !== undefined) assert.equal(c.value, value, s);
    assert.equal(routeSpeech(s, c, { aiOn: true }), 'local', s);
  }
});

test('what the rules know stays with the rules, and a "no" is never turned into a yes', () => {
  assert.equal(understand('take a photo').guess, undefined);
  for (const s of ['dont take it yet', 'hold the shot', 'do not switch the camera', 'wait before you take it', 'please dont open the settings']) {
    const c = understand(s);
    assert.ok(!c?.guess, `${s}: ${JSON.stringify(c)}`);
  }
});

test('words for people in the room change nothing', () => {
  for (const s of ['switch off the kitchen light', 'close the door behind you', 'did you take your medicine', 'he took a great shot in the match', 'my phone settings are messed up again', 'turn left at the signal', 'the lines at the bank were so long', 'it was dark when we got there', 'be quiet kids the baby is sleeping', 'wear something warm its chilly', 'take the dog out before its dark', 'taken'])
    assert.ok(!understand(s)?.guess, `${s}: ${JSON.stringify(understand(s))}`);
});

test('a question, a "rather not" and talk about other things are no commands', () => {
  for (const s of ['should i use the front camera', 'is this the front camera', 'can this take black and white photos', 'how does the back camera look', "i wouldn't make it brighter", 'try to avoid making it brighter', 'i love black and white movies', 'the kitchen needs a brighter bulb', 'use the rear entrance of the building', 'he painted the fence black and white', 'flip the pancake over'])
    assert.ok(!understand(s)?.guess, `${s}: ${JSON.stringify(understand(s))}`);
});

test('"don\'t close the camera" keeps it open, and so on', () => {
  for (const s of ["don't close the camera", 'dont shut the camera', 'please do not turn off the camera', "don't mute yourself", 'dont stop listening', 'dont remove the lines', 'what does the mute option do', 'no motion blur for me']) {
    const c = understand(s);
    assert.ok(!c || ['offtopic', 'ask'].includes(c.action) || routeSpeech(s, c, { aiOn: false }) !== 'local', `${s}: ${JSON.stringify(c)}`);
  }
  for (const s of ["i don't want those lines", 'i dont want those lines', 'i don’t want those lines']) assert.equal(understand(s)?.value, false, s);
});
