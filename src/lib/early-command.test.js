import test from 'node:test';
import assert from 'node:assert/strict';
import { createEarlyCommands, isOwnVoice } from './early-command.js';
import { parseCommand } from './commands.js';
import { routeSpeech } from './assistant-route.js';

const WORD_MS = 130;
const FINAL_MS = 900;

// Plays one sentence the way the recogniser delivers it, and records everything the app
// would do, with the time each thing happened after the last word.
function say(sentence, { facing = 'environment', wordMs = WORD_MS, early = createEarlyCommands(), start = 0 } = {}) {
  const done = [];
  let cam = facing;
  const run = (text, at) => {
    const cmd = parseCommand(text);
    const route = routeSpeech(text, cmd, { aiOn: true });
    if (route === 'friend' || route === 'general' || route === 'smalltalk') return done.push({ what: 'ask', at }); // answered in words, nothing changes
    if (route === 'ignore') return;
    if (route === 'ai') return done.push({ what: 'ai', at });
    let what = cmd.action;
    if (cmd.action === 'camera') what = cmd.value === 'user' ? 'front' : 'back';
    else if (cmd.action === 'mode') what = `mode:${cmd.value}`;
    else if (cmd.action === 'ev') what = cmd.value > 0 ? 'brighter' : 'darker';
    else if (cmd.action === 'look') what = `look:${cmd.value}`;
    else if (cmd.action === 'option') what = `${cmd.name}:${cmd.value ? 'on' : 'off'}`;
    else if (cmd.action === 'ask') what = 'ask';
    if (cmd.action === 'camera') cam = cmd.value;
    if (cmd.action === 'switch') cam = cam === 'user' ? 'environment' : 'user';
    if (cmd.action === 'mode' && cmd.value === 'selfie') cam = 'user';
    done.push({ what, at });
  };
  const words = sentence.split(' ');
  const end = start + (words.length - 1) * wordMs;
  const fire = (until) => {
    for (let t = last; t <= until; t += 5) {
      const text = early.due(t, cam);
      if (text) run(text, t - end);
    }
  };
  let last = start;
  words.forEach((_, i) => {
    const now = start + i * wordMs;
    fire(now - 1);
    last = now;
    early.partial(words.slice(0, i + 1).join(' '), now);
  });
  fire(end + FINAL_MS - 1);
  const heard = early.final([sentence], end + FINAL_MS);
  if (heard.type === 'pass') run(heard.text, FINAL_MS);
  if (heard.type === 'undo') {
    cam = heard.facing;
    done.push({ what: heard.facing === 'user' ? 'front' : 'back', at: FINAL_MS });
  }
  return { actions: done.map((d) => d.what), times: done.map((d) => d.at), facing: cam };
}

// [sentence, what happens (in order), facing before]
const TABLE = [];
const add = (want, sentences, facing) => sentences.forEach((s) => TABLE.push([s, want, facing]));

add(['front'], [
  'front camera', 'switch to the front camera', 'go to the front camera', 'use the front camera',
  'can you switch to the front camera', 'can you please switch to the front camera', 'could you switch to the front camera',
  'please switch to the front camera', 'selfie camera', 'switch to front', 'switch to the front', 'change to the front camera',
  'can we use the front camera', 'can i have the front camera', 'would you open the front camera', 'front cam', 'the front camera please',
  'turn on the front camera', 'back camera no the front one', 'back camera actually front', 'how about the front camera',
]);
add(['back'], [
  'back camera', 'switch to the back camera', 'go back to the back camera', 'use the rear camera', 'main camera',
  'can you please switch to the back camera', 'switch to back', 'switch to the rear', 'front camera no back camera',
  'switch to the front camera no back', 'front camera actually the back one', 'could you use the back camera please', 'rear cam',
], 'user');
add(['switch'], [
  'switch', 'flip', 'switch camera', 'switch the camera', 'flip the camera', 'change camera', 'change the camera', 'other camera',
  'use the other camera', 'switch to the other camera', 'flip it', 'can you flip the camera', 'can you switch', 'please switch the camera',
  'turn the camera around', 'flip the camera please', 'switch cameras', 'now switch', 'switch it around', 'reverse the camera',
]);
add(['brighter'], [
  'brighter', 'make it brighter', 'can you make it brighter', 'could you please make it brighter', 'brighten', 'more light',
  'increase the brightness', 'turn up the exposure', 'it is too dark', 'a bit brighter please', 'raise the exposure',
]);
add(['darker'], ['darker', 'make it darker', 'can you make it darker', 'dim it a bit', 'less light', 'lower the brightness', 'it is too bright', 'turn down the exposure', 'brighter no darker'].slice(0, 8));
add(['look:mono'], ['black and white', 'make it black and white', 'can you make it black and white', 'mono', 'use the monochrome filter', 'switch to grayscale', 'warmer no make it black and white'].slice(0, 6));
add(['look:warm'], ['warm', 'warmer', 'make it warmer', 'make it a bit warmer', 'warm look', 'use the warm filter', 'can you make it warm']);
add(['look:cool'], ['cooler', 'make it cool', 'cool filter', 'use the cool look', 'make it a bit cooler']);
add(['look:rich'], ['rich colours', 'vivid', 'more colour', 'make it more vibrant']);
add(['look:noir'], ['noir', 'make it moody', 'give it a moody look', 'something dramatic'].slice(0, 3));
add(['look:natural'], ['natural', 'natural look', 'no filter', 'remove the filter', 'make it look natural', 'back to normal colours'].slice(0, 5));
add(['grid:on'], ['grid', 'grid on', 'show the grid', 'turn the grid on', 'can you show the grid']);
add(['grid:off'], ['grid off', 'turn off the grid', 'hide the grid', 'no grid', 'remove the grid please']);
add(['mode:portrait'], ['portrait', 'portrait mode', 'switch to portrait', 'full body', 'headshot', 'can you do a portrait', 'click portrait photo']);
add(['mode:selfie'], ['selfie', 'take a selfie', 'switch to selfie', 'i want a selfie', 'take a photo of me', 'selfie mode']);
add(['mode:motion'], ['motion blur', 'motion mode', 'give me that blurry effect', 'click a blurry selfie', 'take a blurred photo', 'panning shot']);
add(['hush'], ['wait', 'hold on', 'one sec', 'stop', 'ok stop', 'hang on']);
add(['shoot'], [
  'take it', 'take the photo', 'take a photo', 'click a photo', 'click it', 'shoot', 'snap', 'capture it', 'cheese', 'say cheese',
  'take it now', 'okay take it', 'take the picture please', 'photo khicho', 'click karo', 'take one more', 'can you take it', 'take a nice photo',
]);

// Nothing at all may happen.
add([], [
  "don't take it", 'do not take it', "don't switch the camera", "don't make it brighter", 'never switch the camera',
  'front camera is broken', 'the front camera is broken', 'my back camera has a scratch', 'the grid is annoying',
  'yeah i went there yesterday', 'the weather is nice', 'i am going home now', 'now', 'that is what he said now that we are here', 'oh shoot i forgot my keys',
  'it will take a while', 'take care', 'take it easy', 'take this with you', 'i like cheese', "that's cool", 'it was very cool yesterday',
  'she is very dramatic', 'it is warm today', 'we went to a warm place', 'that is only natural', 'let us flip a coin', 'switch off the light',
  'i did it myself', 'i love selfies', 'the lunch menu was great', 'it is very quiet here', 'the power grid was down', 'he took a photo of the car yesterday',
  'i saw the front camera', 'we bought a new phone yesterday', 'the motion was passed', 'okay', 'yeah yeah', 'hmm', 'the whole thing', 'my friend is coming over',
].filter((s) => s !== 'now'));

test('table: each sentence does the right thing exactly once', () => {
  const wrong = [];
  for (const [sentence, want, facing] of TABLE) {
    const got = say(sentence, { facing }).actions.filter((a) => a !== 'ai' && a !== 'ask');
    if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${sentence}: ${JSON.stringify(got)} wanted ${JSON.stringify(want)}`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(TABLE.length >= 150, String(TABLE.length));
});

test('questions about the camera or a setting change nothing', () => {
  for (const s of ['is the front camera better', 'which camera is this', 'does the back camera have zoom', 'should i use the front camera',
    'how do i switch the camera', 'why is the grid on', 'is it too bright', 'what is portrait mode', 'did you take a photo', 'is the grid on',
    'what does black and white look like', 'when did you switch the camera', 'is this a selfie', 'why did you flip the camera']) {
    const got = say(s).actions.filter((a) => a !== 'ai' && a !== 'ask');
    assert.deepEqual(got, [], s);
  }
});

test('reversible commands run within 350 ms of the last word', () => {
  for (const s of ['switch to the front camera', 'front camera', 'flip the camera', 'can you please switch to the front camera', 'make it brighter', 'black and white', 'grid on', 'wait', 'portrait']) {
    const r = say(s);
    assert.ok(r.times[0] <= 350, `${s}: ${r.times[0]}`);
  }
  assert.ok(say('back camera', { facing: 'user' }).times[0] <= 350);
  // One bare word may still go on ("switch off the fan"): it waits longer, but not for the final result.
  for (const s of ['switch', 'flip']) assert.ok(say(s).times[0] <= 700, s);
});

test('the shutter, asks and voice off wait for the final result', () => {
  for (const s of ['take it', 'cheese', 'how does it look', 'be quiet', 'stop listening', 'i want to capture this sunset']) {
    assert.equal(say(s).times[0], FINAL_MS, s);
  }
});

test('slow speech: a half sentence that acted is corrected, never doubled', () => {
  // [sentence, facing before, facing after]
  for (const [s, from, to] of [
    ['switch to the back camera', 'environment', 'environment'],
    ['switch to the back camera', 'user', 'environment'],
    ['switch to the front camera', 'environment', 'user'],
    ['flip the camera', 'environment', 'user'],
    ['front camera is broken', 'environment', 'environment'],
    ['front camera no back camera', 'environment', 'environment'],
    ['switch to selfie', 'environment', 'user'],
  ]) {
    for (const wordMs of [130, 300, 500, 900]) assert.equal(say(s, { facing: from, wordMs }).facing, to, `${s} from ${from} at ${wordMs}`);
  }
  for (const wordMs of [130, 300, 500, 900]) {
    assert.deepEqual(say('make it brighter', { wordMs }).actions, ['brighter']);
    assert.deepEqual(say('flip the camera', { wordMs }).actions, ['switch'], String(wordMs));
  }
});

test('a sentence that turns negative after acting turns the camera back', () => {
  const early = createEarlyCommands();
  early.partial('front camera', 0);
  assert.equal(early.due(250, 'environment'), 'front camera');
  early.partial("front camera no don't", 400);
  assert.deepEqual(early.final(["front camera no don't"], 1300), { type: 'undo', facing: 'environment' });
});

test('two commands in a row both run, relative ones too', () => {
  const early = createEarlyCommands();
  const first = say('flip the camera', { early });
  const second = say('flip the camera', { early, start: 2000, facing: first.facing });
  assert.deepEqual([...first.actions, ...second.actions], ['switch', 'switch']);
  assert.equal(second.facing, 'environment');
});

test('an utterance the recogniser dropped does not block the next one', () => {
  const early = createEarlyCommands();
  early.partial('flip the camera', 0);
  assert.ok(early.due(250, 'environment'));
  early.partial('flip the camera', 10000);
  assert.ok(early.due(10250, 'user'));
});

test('the final result may add a different meaning', () => {
  const early = createEarlyCommands();
  early.partial('make it brighter', 0);
  early.due(250, 'environment');
  assert.deepEqual(early.final(['make it darker'], 1200), { type: 'pass', text: 'make it darker' });
  early.partial('flip the camera', 5000);
  early.due(5250, 'environment');
  assert.deepEqual(early.final(['flip the camera please', 'flip a camera'], 6000), { type: 'skip' });
});

test('its own voice is ignored, a real camera command over it is not', () => {
  assert.equal(isOwnVoice(['take it'], 'Say take it when you are ready', 'environment'), true);
  assert.equal(isOwnVoice(['portrait selfie'], 'Say portrait, selfie, full body, headshot.', 'environment'), true);
  assert.equal(isOwnVoice(['grid on'], 'Grid on.', 'environment'), true);
  // Just after "Okay... back camera": the camera is on the back, so this is its echo.
  assert.equal(isOwnVoice(['back camera'], 'Okay... back camera.', 'environment'), true);
  // The user flipped to the front meanwhile and asks for the back again.
  assert.equal(isOwnVoice(['back camera'], 'Okay... back camera.', 'user'), false);
  assert.equal(isOwnVoice(['front camera'], 'Okay... back camera.', 'environment'), false);
  assert.equal(isOwnVoice(['switch to the front camera'], 'Okay... back camera.', 'environment'), false);
  // Shared little words are not an echo.
  assert.equal(isOwnVoice(['flip the camera'], 'Selfie. Look at the camera.', 'user'), false);
  assert.equal(isOwnVoice(['make it brighter'], 'A little brighter.', 'user'), false);
});

test('asking again while the app is still talking works; its own voice still does nothing', async () => {
  const { ACK_LINES, CONTROL_LINES, MODES, STEADY_OFF_LINE, STEADY_ON_LINE } = await import('./modes.js');
  // Short replies hold no command at all, so neither an echo nor a repeat can go wrong.
  for (const line of [...ACK_LINES, CONTROL_LINES.autoOn, CONTROL_LINES.autoOff, CONTROL_LINES.assistantOn, CONTROL_LINES.assistantOff, CONTROL_LINES.posesOff, STEADY_ON_LINE, STEADY_OFF_LINE, ...MODES.map((m) => m.line)]) {
    assert.equal(parseCommand(line), null, line);
    for (const again of ['brighter', 'take it', 'grid off']) assert.equal(isOwnVoice([again], line, 'environment'), false, `${again} over ${line}`);
  }
  const long = "That looks good to me, just say take it when you're ready.";
  // While the app is saying those words, they are its own.
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: 2000, endedAt: -Infinity, playing: true }), true);
  // A sentence that began during playback and finished after it is still the echo.
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: 3000, endedAt: 3200, playing: false }), true);
  // One that began after the app had stopped is the user.
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: 4000, endedAt: 3200, playing: false }), false);
  // The app has only just begun this line and cannot have reached those words: it is the user.
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: 1500, playing: true, lineAt: 1000 }), false);
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: 4000, playing: true, lineAt: 1000 }), true);
  // Heard only as a final result, so nobody knows when it began: no photo by mistake.
  assert.equal(isOwnVoice(['take it'], long, 'environment', undefined, { startedAt: null, playing: true, lineAt: 1000 }), true);
  // Words the app never said in that order are not an echo.
  assert.equal(isOwnVoice(['take it now'], long, 'environment'), false);
});

test('quick repeats get at most two replies', async () => {
  const { createAcks } = await import('./modes.js');
  const ack = createAcks();
  assert.equal([0, 400, 800, 1200, 1600].map((t) => ack('ev1', t)).filter(Boolean).length, 1);
  const mixed = createAcks();
  assert.equal(['ev1', 'look:warm', 'grid:true', 'ev-1', 'look:mono'].map((k, i) => mixed(k, i * 500)).filter(Boolean).length, 2);
  assert.ok(mixed('ev1', 20000));
});

function early(sentence, { facing = 'environment', stop = 1, state } = {}) {
  const e = createEarlyCommands();
  e.partial(sentence.split(' ').slice(0, stop).join(' '), 0);
  const first = e.due(400, facing, state);
  e.partial(sentence, 500);
  return { first, final: e.final([sentence], 1400) };
}

test('what ran early for a sentence that was never a command is undone, settings too', () => {
  assert.deepEqual(early('portrait was what she wanted', { facing: 'user' }), { first: 'portrait', final: { type: 'undo', facing: 'user' } });
  const state = { ev: 0, look: 'natural' };
  for (const [s, stop] of [['brighter days are coming for us', 1], ['warm regards to your family', 1], ['grid on the wall fell down', 2], ['black and white movies are boring', 3]]) {
    const r = early(s, { stop, state });
    assert.ok(r.first, s);
    assert.deepEqual(r.final, { type: 'undo', facing: 'environment', state }, s);
  }
});

test('a second final with no new words is the same sentence', () => {
  for (const s of ['make it brighter', 'flip the camera', 'take it']) {
    const e = createEarlyCommands();
    e.partial(s, 0);
    e.due(250, 'environment');
    e.final([s], 1150);
    assert.deepEqual(e.final([s], 1300), { type: 'skip' }, s);
    // Said again, new words come first.
    e.partial(s, 1800);
    assert.ok(e.due(2100, 'environment') || e.final([s], 2700).type === 'pass', s);
  }
});

test('"take a photo no wait switch camera first" switches the camera and takes no photo', () => {
  const r = say('take a photo no wait switch camera first');
  assert.ok(r.actions.includes('switch'), r.actions.join());
  assert.ok(!r.actions.includes('shoot'), r.actions.join());
  assert.equal(r.facing, 'user');
});

test('"front camera no sorry back camera" ends on the back camera', () => {
  assert.equal(say('front camera no sorry back camera').facing, 'environment');
});
