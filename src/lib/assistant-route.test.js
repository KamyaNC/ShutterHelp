import test from 'node:test';
import assert from 'node:assert/strict';
import { lineForActions, routeSpeech, wantsLook } from './assistant-route.js';
import { parseCommand } from './commands.js';

const route = (t, o) => routeSpeech(t, parseCommand(t), o);

test('quick commands stay on the phone, instant and free', () => {
  for (const t of ['take it', 'switch camera', 'back camera', 'full body', 'can you shift it to the back camera']) {
    assert.equal(route(t, { aiOn: true }), 'local', t);
  }
});

test('a capture goal starts scene guidance directly', () => {
  const t = 'I want to capture this sunset properly along with the cat';
  assert.deepEqual(parseCommand(t), { action: 'goal', value: t });
  assert.equal(route(t, { aiOn: true }), 'local');
});

test('"I want to capture this sunset" never fires the shutter', () => {
  assert.notEqual(parseCommand('I want to capture this sunset')?.action, 'shoot');
  assert.equal(parseCommand('capture it').action, 'shoot');
});

test('frame, light and blur questions are answered on the phone', () => {
  assert.equal(route('is the frame looking good', { aiOn: true }), 'local');
  assert.equal(route('why is it blurry', { aiOn: true }), 'local');
  assert.equal(route('make it brighter', { aiOn: true }), 'local');
});

test('open questions and long requests go to the AI', () => {
  assert.equal(route('how does my outfit look', { aiOn: true }), 'ai');
  assert.equal(route('what do you think, should I stand near the window', { aiOn: true }), 'local');
  assert.equal(route('switch to the back camera and make it warmer and moodier please', { aiOn: true }), 'ai');
});

test('background chatter is ignored', () => {
  assert.equal(route('yeah yeah', { aiOn: true }), 'ignore');
  assert.equal(route('okay', { aiOn: true }), 'ignore');
});

test('a reply to its own question is always heard', () => {
  assert.equal(route('the sunset', { aiOn: true, followUp: true }), 'ai');
  assert.equal(route('my dog', { aiOn: true, followUp: true }), 'ai');
});

test('without AI every command still works locally', () => {
  assert.equal(route('is the frame good', { aiOn: false }), 'local');
  assert.equal(route('hello there', { aiOn: false }), 'ignore');
});

test('only looks through the camera when the question is about the picture', () => {
  assert.equal(wantsLook('is the frame looking good', parseCommand('is the frame looking good')), true);
  assert.equal(wantsLook('does my hair look okay', parseCommand('does my hair look okay')), true);
  assert.equal(wantsLook('what can you do', parseCommand('what can you do')), false);
});

test('a silent tool call still gets a spoken reply', () => {
  assert.equal(lineForActions([{ name: 'switch_camera', args: { to: 'back' } }]), 'BACK_ASK');
  assert.equal(lineForActions([{ name: 'switch_camera', args: { to: 'back' } }], { goal: true }), 'BACK_DONE');
  assert.equal(lineForActions([{ name: 'set_look', args: { look: 'warm' } }]), 'DONE');
  assert.equal(lineForActions([]), null);
});

test('it understands meaning, not just keywords', async () => {
  const { parseCommand } = await import('./commands.js');
  assert.equal(route("don't switch the camera", { aiOn: true }), 'ai', 'a negative is not a command');
  assert.equal(route("don't take it yet", { aiOn: true }), 'ai');
  assert.equal(route('thank you', { aiOn: true }), 'ai', 'thanks get a reply');
  assert.equal(route('hello', { aiOn: true }), 'ai');
  assert.deepEqual(parseCommand('wait'), { action: 'hush' });
  assert.equal(route('hold on', { aiOn: true }), 'local');
  assert.equal(route('switch the camera', { aiOn: true }), 'local');
});
