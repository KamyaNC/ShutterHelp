// Sentences a tester said to the real app that got no answer or a wrong one (2026-12-25).
import test from 'node:test';
import assert from 'node:assert/strict';
import { staysPrivate } from './chat.js';
import { readFileSync } from 'node:fs';
import { parseCommand } from './commands.js';
import { setMoodModel, setTalkModel } from './friend.js';
import { routeSpeech, smallTalk } from './assistant-route.js';

setTalkModel(JSON.parse(readFileSync(new URL('./intent-model.json', import.meta.url))));
setMoodModel(JSON.parse(readFileSync(new URL('./mood-model.json', import.meta.url))));
const route = (s, o) => routeSpeech(s, parseCommand(s), { aiOn: true, ...o });
const obeys = (want, list) => {
  for (const s of list) {
    assert.deepEqual(parseCommand(s), want, s);
    assert.equal(route(s), 'local', s);
  }
};

test('natural words for known commands', () => {
  obeys({ action: 'switch' }, ['flip it back', 'switch it back', 'switch back', 'flip back please', 'flip the camera back']);
  obeys({ action: 'close' }, ['close the camera', 'close camera', 'exit the camera', 'stop the camera', 'turn off the camera', 'turn the camera off please']);
  obeys({ action: 'settings' }, ['open settings', 'open the settings', 'go to settings', 'show me the settings', 'can you open the settings please']);
  obeys({ action: 'voice', value: true }, ['you can talk again', 'you can speak now', 'start speaking again']);
  obeys({ action: 'option', name: 'grid', value: false }, ['lose the grid lines', 'close the grid', 'clear the gridlines', 'stop showing the grid', 'get rid of the grid', "i don't want the grid"]);
  obeys({ action: 'ev', value: -1 }, ['its way too bright in here', "it's way too bright", 'turn the brightness down a notch']);
  obeys({ action: 'ev', value: 1 }, ["it's way too dark", 'make it a touch brighter']);
  obeys({ action: 'shoot' }, ['go on shoot', 'come on take it']);
  obeys({ action: 'shoot', count: 3 }, ['take three photos', 'take 3 photos']);
  obeys({ action: 'shoot', count: 2 }, ['click two pictures please', 'take a couple of photos']);
  obeys({ action: 'photos', value: 'delete' }, ['yes delete it', 'yes please delete it']);
  obeys({ action: 'photos', value: 'open' }, ['how many photos do i have', 'how many pictures did we take']);
});

test('short ways to ask for silence', () => {
  obeys({ action: 'voice', value: false }, ['shush', 'please dont speak', 'stop speaking to me', 'zip it please', 'enough talking', 'dont speak now', 'no more talking', 'chup karo']);
});

test('the same words said about something else change nothing', () => {
  for (const s of ['close the door', 'switch it back on', 'he flipped it back to me', 'the window was left open', 'open the settings on your phone', 'you can talk to your brother', 'take two tablets', 'take three plates', 'lose the attitude', 'turn off the tv', 'we close the shop at nine', 'the kids are still asleep', 'the soup is still warm'])
    assert.ok(['ignore'].includes(route(s)), `${s}: ${route(s)}`);
});

test('goodbye in two parts is goodbye', () => {
  assert.ok(smallTalk('goodbye see you tomorrow', {})?.kinds.includes('bye'));
});

test('private matters stay on the phone, also with Open conversation on', () => {
  const open = { chat: true, talking: true, openTalk: true };
  for (const s of ['they laid me off this morning', 'my mom has stage four lymphoma', 'i am drowning in loans', 'i am seeing a therapist for it', 'i got made redundant in september', 'my green card got denied'])
    for (const followUp of [false, true, 'app']) assert.notEqual(route(s, { ...open, followUp }), 'ai', s);
  assert.equal(staysPrivate('good morning'), false);
});

test('a command in a private sentence is obeyed on the phone, the sentence is not sent', () => {
  assert.equal(route('take a picture of me i have been crying all night since the divorce'), 'local');
});

test('without the small models nothing everyday is sent', () => {
  const open = { chat: true, talking: true, openTalk: true };
  setMoodModel(null);
  try {
    for (const s of ['we painted the kitchen green on sunday', 'my sister ran away from home']) assert.notEqual(route(s, open), 'ai', s);
  } finally {
    setMoodModel(JSON.parse(readFileSync(new URL('./mood-model.json', import.meta.url))));
  }
});

test('with Open conversation on, only a light question may go, never a statement about somebody', () => {
  const open = { chat: true, talking: true, openTalk: true };
  for (const s of ['do you know any good movies', 'what is the weather like']) assert.equal(route(s, open), 'ai', s);
  for (const s of ["my husband's gambling again", 'honestly what is even the point', 'i found a lump yesterday', 'things at home are not great', 'yes she passed', 'will he ever call back'])
    for (const followUp of [false, true, 'app']) assert.notEqual(route(s, { ...open, followUp }), 'ai', s);
});
