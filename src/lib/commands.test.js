import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, soundsLikeEcho } from './commands.js';
import { MODES, modeLabel, modeOf, modePatch } from './modes.js';

const cases = [
  ['Take it', { action: 'shoot' }],
  ['click a photo', { action: 'shoot' }],
  ['photo khicho', { action: 'shoot' }],
  ['Cheese!', { action: 'shoot' }],
  ['take a selfie', { action: 'mode', value: 'selfie' }],
  ['portrait', { action: 'mode', value: 'portrait' }],
  ['click portrait photo', { action: 'mode', value: 'portrait' }],
  ['full body please', { action: 'mode', value: 'portrait' }],
  ['headshot', { action: 'mode', value: 'portrait' }],
  ['motion blur', { action: 'mode', value: 'motion' }],
  ['give me that blurry effect', { action: 'mode', value: 'motion' }],
  ['click a blurry selfie', { action: 'mode', value: 'motion', facing: 'user' }],
  ['blur selfie', { action: 'mode', value: 'motion', facing: 'user' }],
  ['take a blurred photo', { action: 'mode', value: 'motion' }],
  ['make it brighter', { action: 'ev', value: 1 }],
  ['it is too bright', { action: 'ev', value: -1 }],
  ['turn the grid off', { action: 'option', name: 'grid', value: false }],
  ['grid on', { action: 'option', name: 'grid', value: true }],
  ['turn off auto capture', { action: 'option', name: 'autoCapture', value: false }],
  ['switch the assistant off', { action: 'option', name: 'assistant', value: false }],
  ['make it black and white', { action: 'look', value: 'mono' }],
  ['warmer', { action: 'look', value: 'warm' }],
  ['switch camera', { action: 'switch' }],
  ['my hands are shaky', { action: 'steady', value: true }],
  ['steady off', { action: 'steady', value: false }],
  ['be quiet', { action: 'voice', value: false }],
  ['show me the options', { action: 'menu' }],
  ['why is my photo blurry', { action: 'ask', value: 'blur' }],
  ['is the lighting okay', { action: 'ask', value: 'light' }],
  ['how should I pose', { action: 'pose', value: true }],
  ['give me a pose', { action: 'pose', value: true }],
  ['next pose', { action: 'pose', value: true }],
  ['no more poses', { action: 'pose', value: false }],
  ['how does it look', { action: 'ask', value: 'check' }],
  ['is the frame good', { action: 'ask', value: 'check' }],
  ['should I move closer', { action: 'ask', value: 'move' }],
  ['am I too far', { action: 'ask', value: 'move' }],
  ['is the framing okay', { action: 'ask', value: 'check' }],
  ['is it good enough to take now', { action: 'ask', value: 'check' }],
  ['help', { action: 'ask', value: 'help' }],
  ['what is 2 plus 2', { action: 'offtopic' }],
  ['what is the capital of India', { action: 'offtopic' }],
  ['who won the match', { action: 'offtopic' }],
  ['stop listening', { action: 'listen', value: false }],
  ['now switch from blurry to portrait', { action: 'mode', value: 'portrait' }],
  ['switch to selfie', { action: 'mode', value: 'selfie' }],
  ['it is blurry', { action: 'ask', value: 'blur' }],
];

for (const [said, want] of cases) {
  test(`"${said}"`, () => assert.deepEqual(parseCommand(said), want));
}

test('unrelated speech does nothing', () => {
  assert.equal(parseCommand('the weather is nice'), null);
  assert.equal(parseCommand(''), null);
  assert.equal(parseCommand(null), null);
});

test('modes round-trip through settings', () => {
  for (const m of MODES) {
    const { facing, patch } = modePatch(m.id);
    assert.equal(modeOf({ facing, ...patch }), m.id);
  }
  assert.equal(modeLabel({ shotId: 'closeup', cameraSetup: 'auto' }, 'environment'), 'Portrait');
  assert.equal(modePatch('nope'), null);
});
test('whole on its own is not a mode', () => assert.equal(parseCommand('the whole thing'), null));

test('chatter that is not a question is ignored', () => {
  assert.equal(parseCommand('yeah I went there yesterday'), null);
});

test('the app hearing its own voice is recognised as an echo', () => {
  assert.equal(soundsLikeEcho('portrait point the camera at the person', 'Portrait. Point the camera at the person'), true);
  assert.equal(soundsLikeEcho('step back', 'Step back a little'), true);
  assert.equal(soundsLikeEcho('switch to portrait', 'Step back a little'), false);
  assert.equal(soundsLikeEcho('take it', ''), false);
});
