import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captionOf, cleanReply, createTts, failedGeneration, gateActions, parseActions, parseReply, parseScene, validImage } from './ai.js';

test('replies are short enough for one spoken breath and end on a sentence', () => {
  const long = 'Lovely light here. '.repeat(20);
  const out = cleanReply(long);
  assert.ok(out.length <= 190);
  assert.match(out, /\.$/);
  assert.equal(cleanReply('**Move** the phone _left_'), 'Move the phone left');
});

test('vocal directions are spoken but not shown', () => {
  assert.equal(captionOf('[warm] Hmm... nearly there.'), 'Hmm... nearly there.');
});

test('only known tools with valid arguments are acted on', () => {
  const calls = [
    { function: { name: 'switch_camera', arguments: '{"to":"back"}' } },
    { function: { name: 'switch_camera', arguments: '{"to":"sideways"}' } },
    { function: { name: 'delete_everything', arguments: '{}' } },
    { function: { name: 'set_mode', arguments: '{"mode":"motion"}' } },
    { function: { name: 'set_mode', arguments: '{"mode":"full"}' } },
    { function: { name: 'set_option', arguments: '{"name":"smile","on":"yes"}' } },
    { function: { name: 'take_photo', arguments: 'not json' } },
  ];
  assert.deepEqual(parseActions(calls), [
    { name: 'switch_camera', args: { to: 'back' } },
    { name: 'set_mode', args: { mode: 'motion' } },
  ]);
});

test('scene replies are read safely and clamped', () => {
  const r = parseScene('{"good":false,"move_x":3,"move_y":-0.1,"zoom":"closer","say":"Move the phone a little to the right."}');
  assert.equal(r.moveX, 0.5);
  assert.equal(r.moveY, -0.1);
  assert.equal(r.zoom, 'closer');
  assert.equal(parseScene('no json here'), null);
});

test('only small inline camera images are accepted', () => {
  assert.equal(validImage('data:image/jpeg;base64,AAAA'), true);
  assert.equal(validImage('https://example.com/a.jpg'), false);
  assert.equal(validImage('data:image/jpeg;base64,' + 'A'.repeat(2_000_000)), false);
});

test('a JSON reply always yields something to say plus safe actions', () => {
  const r = parseReply('{"say":"Okay... back camera. What would you like to capture?","actions":[{"name":"switch_camera","value":"back","on":false},{"name":"set_look","value":"purple","on":false},{"name":"set_option","value":"grid","on":true}]}');
  assert.equal(r.say, 'Okay... back camera. What would you like to capture?');
  assert.deepEqual(r.actions, [
    { name: 'switch_camera', args: { to: 'back' } },
    { name: 'set_option', args: { name: 'grid', on: true } },
  ]);
  assert.deepEqual(parseReply('Just words, no JSON.'), { say: 'Just words, no JSON.', actions: [] });
});

test('actions the user did not ask for are dropped', () => {
  const padded = [
    { name: 'switch_camera', args: { to: 'back' } },
    { name: 'take_photo', args: {} },
    { name: 'start_scene_goal', args: { goal: '' } },
    { name: 'stop_scene_goal', args: {} },
    { name: 'set_option', args: { name: 'voice_guide', on: false } },
    { name: 'stop_listening', args: {} },
  ];
  assert.deepEqual(gateActions(padded, 'can you switch to the back camera please'), [{ name: 'switch_camera', args: { to: 'back' } }]);
  assert.deepEqual(gateActions([{ name: 'take_photo', args: {} }], 'take the photo now').length, 1);
  assert.deepEqual(gateActions([{ name: 'stop_listening', args: {} }], 'whats two plus two'), []);
  assert.deepEqual(gateActions([{ name: 'start_scene_goal', args: { goal: 'the sunset' } }], 'capture the sunset'), [], 'people photos only');
});

test('a plain-words reply that failed JSON checks is still spoken', () => {
  const e = { status: 400, body: JSON.stringify({ error: { code: 'json_validate_failed', failed_generation: 'Hmm... the light on your jacket looks good.' } }) };
  assert.equal(parseReply(failedGeneration(e)).say, 'Hmm... the light on your jacket looks good.');
  assert.equal(failedGeneration({ status: 429, body: '' }), null);
  assert.equal(failedGeneration({ status: 400, body: '{"error":{"code":"other"}}' }), null);
});

test('paraphrased look and brightness requests survive the intent gate', () => {
  const acts = [{ name: 'set_look', args: { look: 'warm' } }, { name: 'set_brightness', args: { direction: 'up' } }];
  assert.equal(gateActions(acts, 'it looks a bit gloomy can you lighten it up and add some warmth').length, 2);
  assert.deepEqual(parseActions([{ function: { name: 'set_brightness', arguments: '{"direction":"sideways"}' } }]), []);
});

test('a request for the recorded voice is never answered by another one', async () => {
  await assert.rejects(createTts('key', '/nonexistent')('Take a step back.', 'male', 'kokoro'), { status: 503 });
});

test('a dropped line is skipped only when nobody is still waiting for it', async () => {
  const seen = [];
  const local = async (_text, _voice, abandoned) => {
    await new Promise((r) => setTimeout(r, 20));
    seen.push(abandoned());
    return Buffer.from('wav');
  };
  const dir = await mkdtemp(join(tmpdir(), 'sh-tts-'));
  const speak = createTts('key', dir, { local });
  await Promise.all([speak('One.', 'male', 'kokoro', () => true), speak('One.', 'male', 'kokoro', () => false)]);
  await speak('Two.', 'male', 'kokoro', () => true);
  assert.deepEqual(seen, [false, true]);
});
