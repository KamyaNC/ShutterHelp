import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ttsChunks } from './ai-client.js';
import { FADE_OUT, SENTENCE_GAP, createSpeech } from './voice-chain.js';

// Just enough of the Web Audio API to see what gets scheduled.
function fakeCtx() {
  const log = [];
  const param = () => ({
    value: 0,
    setValueAtTime: (v, t) => log.push(['set', v, t]),
    linearRampToValueAtTime: (v, t) => log.push(['ramp', v, t]),
    cancelScheduledValues: () => {},
  });
  return {
    log,
    currentTime: 1,
    createGain: () => ({ gain: param(), connect: () => {} }),
    createBufferSource: () => ({ connect: () => {}, start: (t) => log.push(['start', t]), stop: (t) => log.push(['stop', t]) }),
  };
}

test('pieces follow each other on the audio clock, and stop fades before it cuts', async () => {
  const ctx = fakeCtx();
  const speech = createSpeech(ctx, {});
  const a = speech.add({ duration: 1 });
  const b = speech.add({ duration: 1 });
  const starts = ctx.log.filter((e) => e[0] === 'start').map((e) => e[1]);
  assert.ok(Math.abs(starts[1] - (starts[0] + 1 + SENTENCE_GAP)) < 1e-9);
  const free = speech.stop();
  assert.equal(free, 1 + FADE_OUT);
  assert.deepEqual(ctx.log.filter((e) => e[0] === 'ramp').at(-1), ['ramp', 0, free]);
  assert.ok(ctx.log.filter((e) => e[0] === 'stop').every((e) => e[1] === free));
  await Promise.all([a, b]);
});

test('a context that never finishes still lets the line resolve', async () => {
  await createSpeech(fakeCtx(), {}).add({ duration: 0 });
});

test('a reply is split by sentence, losing no words', () => {
  assert.deepEqual(ttsChunks('Nearly there, just a touch more. Now hold it still.'), ['Nearly there, just a touch more.', 'Now hold it still.']);
  assert.deepEqual(ttsChunks('Yes. That works well.'), ['Yes. That works well.']);
  const long = 'and then '.repeat(60).trim();
  assert.equal(ttsChunks(long).join(' '), long);
  assert.ok(ttsChunks(long).every((c) => c.length <= 200));
  assert.deepEqual(ttsChunks(''), []);
});
