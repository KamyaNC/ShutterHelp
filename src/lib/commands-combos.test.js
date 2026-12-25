import test from 'node:test';
import assert from 'node:assert/strict';
import { splitCommands, createEarlyCommands } from './early-command.js';
import { isNegative, parseCommand } from './commands.js';
import { routeSpeech, wantsLook } from './assistant-route.js';

// Every command said many ways, built from parts rather than listed: verbs x objects x polite
// forms x fillers x mis-hearings x word order. No phrase here appears in the parser.
const cross = (...lists) => lists.reduce((acc, list) => acc.flatMap((a) => list.map((b) => `${a} ${b}`.replace(/\s+/g, ' ').trim())), ['']);

const GO = ['switch to', 'go to', 'change to', 'use', 'open', 'give me', 'i want', 'flip to', 'turn on'];
const MAKE = ['make it', 'make the picture', 'make this'];

const COMMANDS = {
  'camera:user': [...cross(GO, ['the', ''], ['front camera', 'selfie camera', 'front cam', 'front facing camera', 'frond camera', 'front camra']), 'front camera', 'camera to the front', 'turn the camera to the front', 'front side camera'],
  'camera:environment': [...cross(GO, ['the', ''], ['back camera', 'rear camera', 'main camera', 'back cam', 'rear facing camera', 'back camra']), 'back camera', 'camera to the back', 'turn the camera to the back'],
  switch: [...cross(['switch', 'flip', 'change', 'reverse'], ['the camera', 'my camera', 'camera', 'the cameras']), 'switch', 'flip', 'flip it', 'switch it', 'turn the camera around', 'other camera', 'the other camera', 'use the other camera', 'camera switch', 'swap the camera', 'swap cameras'],
  'mode:portrait': [...cross(GO, ['', 'the'], ['portrait', 'portrait mode']), 'portrait', 'portrait please', 'headshot', 'head shot', 'portrait mode on', 'potrait mode'],
  'camera:user|mode:selfie': [...cross(GO, ['', 'the'], ['selfie mode']), ...cross(GO, ['selfie', 'a selfie', 'selfy']), 'selfie', 'selfie time', 'take a selfie', 'selfie mode on'],
  'mode:motion': [...cross(GO, ['', 'the'], ['motion blur', 'motion mode', 'motion blur mode', 'panning']), 'motion blur', 'blur effect', 'long exposure', 'motion blur on'],
  'ev:1': [...cross(MAKE, ['', 'a bit', 'a little', 'much'], ['brighter', 'lighter']), ...cross(['increase', 'raise', 'turn up', 'up', 'boost', 'bump up'], ['', 'the'], ['brightness', 'exposure']), ...cross(['increase', 'turn', 'raise'], ['the brightness', 'brightness'], ['', 'up']).filter((s) => !s.startsWith('turn') || s.endsWith('up')), 'brighter', 'brighten', 'brighten it', 'brighten it up', 'brighten up the picture', 'more light', 'more brightness', 'brightness up', 'exposure up', 'it is too dark', 'a bit brighter', 'add more light', 'more bright', 'higher brightness'],
  'ev:-1': [...cross(MAKE, ['', 'a bit', 'a little', 'much'], ['darker', 'dimmer']), ...cross(['decrease', 'reduce', 'lower', 'turn down', 'down'], ['', 'the'], ['brightness', 'exposure']), ...cross(['turn', 'bring'], ['the brightness', 'brightness', 'the exposure'], ['down']), 'darker', 'dim it', 'less light', 'less brightness', 'brightness down', 'exposure down', 'it is too bright', 'a bit darker', 'dim the picture', 'less bright'],
  'look:mono': [...cross(['make it', 'use', 'switch to', 'apply', 'change to', 'turn it'], ['black and white', 'mono', 'monochrome', 'grayscale', 'black n white']), 'black and white', 'black and white filter', 'mono look', 'gray scale', 'b and w'],
  'look:warm': [...cross(['make it', 'make it a bit', 'use the', 'apply the'], ['warm', 'warmer']), 'warm', 'warmer', 'warm filter', 'warm look'],
  'look:cool': [...cross(['make it', 'make it a bit', 'use the', 'apply the'], ['cool', 'cooler', 'colder']), 'cooler', 'cool filter', 'cool look', 'cool tone'],
  'look:rich': [...cross(['make it', 'use the', 'apply the'], ['rich', 'vivid', 'vibrant']), 'vivid', 'rich colours', 'more colour', 'more color', 'vivid filter'],
  'look:noir': [...cross(['make it', 'use the', 'apply the'], ['noir', 'moody', 'dramatic']), 'noir', 'noir filter', 'moody look'],
  'look:natural': ['natural', 'natural look', 'natural filter', 'no filter', 'remove the filter', 'remove filter', 'make it natural', 'normal colours', 'back to natural', 'turn off the filter', 'filter off'],
  'grid:true': [...cross(['show', 'turn on', 'enable', 'add', 'display', 'give me', 'put on'], ['the grid', 'grid', 'the grid lines', 'gridlines']), 'grid on', 'grid', 'turn the grid on', 'the grid on', 'gridlines on'],
  'grid:false': [...cross(['hide', 'turn off', 'disable', 'remove', 'stop', 'switch off'], ['the grid', 'grid', 'the grid lines', 'gridlines']), 'grid off', 'no grid', 'turn the grid off', 'the grid off', 'gridlines off'],
  'autoCapture:true': [...cross(['turn on', 'enable', 'start', 'use', 'switch on'], ['auto capture', 'autocapture', 'auto shoot', 'automatic capture', 'auto-capture']), 'auto capture on', 'turn auto capture on'],
  'autoCapture:false': [...cross(['turn off', 'disable', 'stop', 'switch off'], ['auto capture', 'autocapture', 'auto shoot', 'automatic capture', 'auto-capture']), 'auto capture off', 'turn auto capture off', 'no auto capture'],
  'assistant:true': [...cross(['turn on', 'enable', 'start', 'switch on'], ['the assistant', 'assistant', 'smart mode']), 'assistant on'],
  'assistant:false': [...cross(['turn off', 'disable', 'stop', 'switch off'], ['the assistant', 'assistant', 'smart mode']), 'assistant off', 'turn the assistant off'],
  'pose:true': [...cross(['give me', 'suggest', 'show me', 'try'], ['a pose', 'another pose', 'a new pose', 'some poses', 'a pose idea']), 'another pose', 'next pose', 'new pose', 'pose ideas', 'what pose', 'how should i pose'],
  'pose:false': ['no more poses', 'stop the poses', 'stop posing', 'no poses', 'enough poses', 'stop the pose ideas', 'pose ideas off', 'no more pose ideas', 'turn off pose ideas', 'stop suggesting poses'],
  'steady:true': ['steady mode on', 'turn on extra steady', 'extra steady', 'my hands are shaky', 'my hands are shaking', 'hold it steady', 'i am shaking', 'steady please'],
  'steady:false': ['steady mode off', 'turn off extra steady', 'extra steady off', 'no steady mode', 'stop steady mode'],
  'voice:false': ['be quiet', 'mute', 'stop talking', 'quiet', 'shut up', 'quiet please', 'silence', 'stay quiet', 'mute yourself', 'voice off', 'turn off the voice', 'turn the voice off'],
  'voice:true': ['unmute', 'talk to me', 'voice on', 'turn on the voice', 'turn the voice on'],
  shoot: [...cross(['take', 'click', 'snap', 'capture'], ['it', 'the photo', 'a photo', 'a picture', 'the picture', 'a pic', 'one more', 'the shot', 'a foto']), 'shoot', 'snap', 'cheese', 'say cheese', 'take it now', 'click', 'capture now'],
};

// Polite forms, fillers and tails that change nothing about what is being asked.
const BEFORE = ['', 'please', 'can you', 'could you', 'can you please', 'would you', 'hey', 'okay', 'um', 'uh', 'so', 'okay now', 'and', 'now', 'just'];
const AFTER = ['', 'please', 'now', 'for me', 'thanks'];
// Phrases that are not orders after "can you" ("can you it is too dark"), and bare words whose
// meaning depends on nothing else being said.
const FIXED = /^(it is|i |my hands|what|how|selfie time|cheese|say cheese|quiet|no |enough|b and w|grid$|switch$|flip$)/;

const name = (cmd) => {
  if (!cmd) return 'nothing';
  if (cmd.action === 'switch' || cmd.action === 'shoot') return cmd.action;
  if (cmd.action === 'option') return `${cmd.name}:${cmd.value}`;
  return `${cmd.action}:${cmd.value}`;
};

let total = 0;
function* combos() {
  let i = 0;
  for (const [want, phrases] of Object.entries(COMMANDS)) {
    for (const phrase of phrases) {
      const fixed = FIXED.test(phrase);
      // Every phrase bare, and each with a rotating pair of polite forms.
      yield [want, phrase];
      for (let k = 0; k < (fixed ? 0 : 3); k++) {
        i++;
        const said = `${BEFORE[(i * 7) % BEFORE.length]} ${phrase} ${AFTER[(i * 3) % AFTER.length]}`.replace(/\s+/g, ' ').trim();
        yield [want, said];
      }
    }
  }
}

test('over 1,000 ways of saying each command do exactly that command, once', () => {
  const wrong = [];
  for (const [want, said] of combos()) {
    total++;
    const parts = splitCommands(said);
    const got = parts.map((p) => (routeSpeech(p.text, p.cmd, { aiOn: true }) === 'local' ? name(p.cmd) : 'not local'));
    if (got.length !== 1 || !want.split('|').includes(got[0])) wrong.push(`${said} → ${got.join(', ')} (wanted ${want})`);
  }
  assert.ok(total > 3000, String(total));
  assert.deepEqual(wrong.slice(0, 80), [], `${wrong.length} of ${total}`);
});

test('the same words with "don\'t" never act', () => {
  const acted = [];
  let n = 0;
  for (const [want, phrases] of Object.entries(COMMANDS)) {
    for (const phrase of phrases) {
      if (FIXED.test(phrase) || /^(stop|no|remove|hide|disable|turn off|enough|switch off|quiet|mute|voice|be quiet|shut|silence|stay)/.test(phrase)) continue;
      for (const not of ["don't", 'do not', 'please never']) {
        n++;
        const said = `${not} ${phrase}`;
        const parts = splitCommands(said);
        for (const p of parts) {
          const route = routeSpeech(p.text, p.cmd, { aiOn: false });
          if (route === 'local' && !['hush', 'ask'].includes(p.cmd.action)) acted.push(`${said} → ${name(p.cmd)} (${want})`);
        }
      }
    }
  }
  assert.ok(n > 500, String(n));
  assert.deepEqual(acted.slice(0, 20), []);
});

test('talk and questions change nothing', () => {
  const things = ['the front camera', 'the back camera', 'the grid', 'the brightness', 'portrait mode', 'the selfie', 'the filter', 'auto capture'];
  const chatter = [
    ...cross(['i love', 'we saw', 'they broke', 'he had', 'she bought', 'i forgot about'], things),
    ...cross(['is', 'what is', 'why is', 'how is', 'does', 'did you change'], things),
    ...cross(things, ['is broken', 'was nice yesterday', 'seems fine', 'does not work']),
    'we went to the back of the shop', 'my front door is open', 'it was a dark night', 'she has a warm smile', 'turn off the lights in the kitchen', 'can you switch off the fan',
    'i will take it tomorrow', 'take care of yourself', 'that movie was too dark', 'the weather is cool and nice', 'he is a natural', 'let us go back home', 'the other day', 'i need to change my shirt',
    'open the window and close the door', 'switch on the tv and sit down', 'brighter days are ahead and we know it', 'the power grid was down and so was the lift',
  ];
  const changed = [];
  for (const said of chatter) {
    for (const p of splitCommands(said)) {
      if (p.cmd && !['ask', 'offtopic', 'goal'].includes(p.cmd.action) && routeSpeech(p.text, p.cmd, { aiOn: true }) === 'local') changed.push(`${said} → ${name(p.cmd)}`);
    }
  }
  assert.deepEqual(changed, []);
});

// Spoken word by word, with the early path, as the app hears it.
function run(sentence, wordMs = 130) {
  const early = createEarlyCommands();
  const done = [];
  const act = (text) => splitCommands(text).forEach((p) => routeSpeech(p.text, p.cmd, { aiOn: true }) === 'local' && done.push(name(p.cmd)));
  const words = sentence.split(' ');
  let last = 0;
  const fire = (until) => {
    for (let t = last; t <= until; t += 5) {
      const text = early.due(t, 'environment');
      if (text) act(text);
    }
  };
  words.forEach((_, i) => {
    fire(i * wordMs - 1);
    last = i * wordMs;
    early.partial(words.slice(0, i + 1).join(' '), last);
  });
  fire(last + 899);
  const heard = early.final([sentence], last + 900);
  if (heard.type === 'pass') act(heard.text);
  return done;
}

const PAIRS = [
  ['switch to the front camera', 'camera:user'], ['make it brighter', 'ev:1'], ['black and white', 'look:mono'], ['turn the grid off', 'grid:false'],
  ['flip the camera', 'switch'], ['make it warmer', 'look:warm'], ['show the grid', 'grid:true'], ['darker', 'ev:-1'], ['take a photo', 'shoot'], ['give me a pose', 'pose:true'],
];

test('two or three commands in one sentence run once each, in order', () => {
  const wrong = [];
  let n = 0;
  for (const [a, x] of PAIRS) {
    for (const [b, y] of PAIRS) {
      if (a === b || (x === 'camera:user' && y === 'switch') || (x === 'switch' && y === 'camera:user')) continue;
      for (const join of ['and', 'then', 'and then', 'and also']) {
        for (const wordMs of [130, 450]) {
          n++;
          const said = `${a} ${join} ${b}`;
          // Spoken slowly, "switch" alone already turns the camera: from the back, that is the front.
          const got = run(said, wordMs).map((s) => (s === 'switch' && [x, y].includes('camera:user') ? 'camera:user' : s));
          if (got.join() !== [x, y].join()) wrong.push(`${said} @${wordMs}: ${got.join()}`);
        }
      }
    }
  }
  for (const wordMs of [130, 450, 900]) {
    assert.deepEqual(run('brighter brighter', wordMs), ['ev:1', 'ev:1']);
    assert.deepEqual(run('brighter brighter brighter', wordMs), ['ev:1', 'ev:1', 'ev:1']);
    assert.deepEqual(run('darker and darker', wordMs), ['ev:-1', 'ev:-1']);
    assert.deepEqual(run('black and white and turn the grid off', wordMs), ['look:mono', 'grid:false']);
    // Spoken slowly, "can you switch" already turns the camera: from the back, that is the front.
    const got = run('can you switch to the front camera and make it brighter and warmer', wordMs).map((s) => (s === 'switch' ? 'camera:user' : s));
    assert.deepEqual(got, ['camera:user', 'ev:1', 'look:warm']);
  }
  assert.deepEqual(run('turn the grid and auto capture off').filter((s) => s.endsWith('false')), ['grid:false', 'autoCapture:false']);
  assert.ok(n > 500);
  assert.deepEqual(wrong.slice(0, 30), [], `${wrong.length} of ${n}`);
});

// ---- From parts: orders, corrections, negations, chatter, and what may leave the phone. ----
const acted = (said, aiOn = true) =>
  splitCommands(said)
    .filter((p) => p.cmd && !['ask', 'offtopic', 'hush'].includes(p.cmd.action) && routeSpeech(p.text, p.cmd, { aiOn }) === 'local')
    .map((p) => name(p.cmd));
const nothing = (list) => assert.deepEqual(list.filter((s) => acted(s).length || acted(s, false).length).slice(0, 25), []);
const unsent = (list) => assert.deepEqual(list.filter((s) => routeSpeech(s, parseCommand(s), { aiOn: true }) === 'ai' || wantsLook(s, parseCommand(s))).slice(0, 25), []);

test('new openings, endings and ways of naming things', () => {
  // Orders take any opening; descriptions only a filler.
  const openings = ['', 'please', 'can you', 'could you please', 'okay', 'hey', 'um', 'yaar', 'kindly', "can't you", "why don't you", 'bro', 'just'];
  const fillers = ['', 'please', 'okay', 'hey', 'um', 'yaar', 'bro'];
  const endings = ['', 'please', 'now', 'for me', 'thanks', 'na', 'once', 'yaar', 'quickly'];
  const orders = {
    'camera:user': [...cross(['use', 'go to', 'turn it to', 'switch to', 'turn the camera to', 'change to'], ['the front one', 'the front camera']), 'flip it around to the front', 'switch to the front kamera'],
    'camera:environment': cross(['use', 'go to', 'turn it to', 'switch to', 'move to'], ['the rear one', 'the back one', 'the back camera']),
    switch: ['flip it round', 'flip the camera round', 'switch the camera', 'turn the camera round', 'turn the camera around'],
    'ev:1': ['make it brighter', 'increase the brightness little bit', 'do it brighter', 'make the photo brighter', 'thoda brighter karo'],
    'look:mono': ['make it black and white', 'use black and white'],
    'look:rich': ['make the colors more vivid', 'make the colours rich'],
    'grid:false': ['remove the grid lines', 'turn off the grid', 'off the grid'],
    'steady:true': ['turn on extra steady'],
  };
  const sayings = {
    'camera:environment': ['the rear one'],
    'ev:1': ['it is too dark', 'the picture is too dark', 'too dark', 'my face is too dark', 'it is very dark make it brighter'],
    'look:mono': ['black and white', 'warmer no black and white', 'warm actually black and white'],
    'look:natural': ['warm no natural', 'black and white no natural'],
    'grid:false': ['grid off', 'grid on actually turn it off'],
    'grid:true': ['grid off no keep it on'],
    'steady:true': ['i have shaky hands', 'my hands are shaky'],
  };
  const wrong = [];
  let n = 0;
  for (const [set, starts] of [[orders, openings], [sayings, fillers]]) {
    for (const [want, list] of Object.entries(set)) {
      for (const phrase of list) {
        for (const start of starts) {
          const said = `${start} ${phrase} ${endings[n++ % endings.length]}`.replace(/\s+/g, ' ').trim();
          if (acted(said).join() !== want) wrong.push(`${said} → ${acted(said)} (${want})`);
        }
      }
    }
  }
  assert.ok(n > 600, String(n));
  assert.deepEqual(wrong.slice(0, 25), [], `${wrong.length} of ${n}`);
  assert.deepEqual(acted('back camera no stay on the front'), ['camera:user']);
});

test('a negated statement does nothing and is not sent; a negated request is a request', () => {
  const verbs = ['take a photo', 'take the picture yet', 'use black and white', 'see the grid', 'switch the camera', 'make it brighter', 'take it', 'use the front camera'];
  const list = [
    ...cross(["i can't", 'i cannot', "you shouldn't", "we won't", "i didn't say", "i wouldn't", "you can't", "they couldn't", 'i cant', 'we are not going to', "it doesn't"], verbs),
    ...cross(['avoid'], ['the front camera', 'black and white', 'the grid']),
    "i can't take a photo right now", "we won't take a photo here",
  ];
  nothing(list);
  unsent(list);
  assert.deepEqual(acted("can't you make it brighter"), ['ev:1']);
  assert.deepEqual(acted("why don't you switch the camera"), ['switch']);
  assert.equal(isNegative("why don't you switch the camera"), false);
  assert.equal(isNegative("don't switch the camera"), true);
});

test('talk near the phone changes nothing and never leaves it', () => {
  const talk = [
    ...cross(['this coffee is', 'the tea was', 'your room is', 'his mood is', 'that movie is', 'the curry is', 'the road ahead is'], ['too dark', 'too bright', 'very warm', 'so cool', 'getting brighter', 'darker than before']),
    ...cross(['the selfie stick', 'the camera guy', 'the other camera man', 'grid power', 'the portrait painter', 'the motion in parliament', 'front door', 'back pain'], ['is in the bag', 'left', 'went out', 'is coming tomorrow', 'is very costly']),
    ...cross(['mute', 'switch off', 'turn off', 'turn on', 'stop', 'switch', 'flip', 'take', 'click'], ['the television', 'the fan', 'the geyser', 'your dosa', 'the gas', 'the link', 'your medicine']),
    ...cross(['be quiet', 'talk to me', 'stop talking', 'wait', 'go to sleep'], ['the baby is sleeping', 'later', 'after dinner', 'about your marks']),
    'your future is looking brighter', 'grid power went out', 'the selfie stick is in the bag', 'the other camera guy left', 'mute the television', 'be quiet the baby is sleeping', 'talk to me later',
    'my friend has a really good front camera', 'the sun is brighter in summer',
  ];
  nothing(talk);
  unsent([
    ...talk,
    ...cross(['did you', 'do you', 'can you', 'will you', 'why did you', 'how did you'], ['call your mom today', 'eat your food', 'see my email', 'pay the bill', 'hear that noise', 'find my charger']),
    ...cross(['what is', 'where is', 'how is', 'who is'], ['that noise', 'my bag', 'your brother', 'the matter', 'the score']),
    'mom where are my keys', 'what do you want for dinner', 'how are you doing', 'i think you should go', 'please make me some tea',
  ]);
});
