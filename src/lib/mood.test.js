import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chatReply } from './chat.js';
import { parseCommand } from './commands.js';
import { friendLines, friendTopic, setMoodModel, setTalkModel } from './friend.js';
import { routeSpeech, smallTalk } from './assistant-route.js';

setTalkModel(JSON.parse(readFileSync(new URL('./intent-model.json', import.meta.url))));
setMoodModel(JSON.parse(readFileSync(new URL('./mood-model.json', import.meta.url))));
const route = (s, talking = true) => routeSpeech(s, parseCommand(s), { aiOn: true, chat: true, talking });
const says = (s) => (route(s) === 'smalltalk' ? chatReply(smallTalk(s, { talking: true }), { hour: 14 }, (_, l) => l[0]).join(' ') : '');
const CHEER = /sweet|how nice|glad|spirit|energy|sounds fun|like that|let it show|good (?:time|one)|for today|congrat|happy (?:birthday|ann)|the merrier|bring them|good to have|nice to meet|special|afternoon|normal/i;

test('sad news gets sympathy, never cheer', () => {
  for (const s of ['this is the first photo since my husband expired', 'im really scared about the surgery tomorrow', 'i feel so lonely nowadays', 'i have been crying all morning', 'i had a miscarriage', 'my friend met with an accident', 'everything is going wrong in my life', 'i feel like giving up', 'today is my mothers death anniversary', 'my visa got rejected', 'my sister and i are not talking', 'i fought with my dad', 'my nani is no more', 'mummy got diagnosed with cancer', 'my grandfather had a heart attack', 'we just broke up', 'she cheated on me', 'i didnt get the job', 'nobody likes me', 'my best friend forgot my birthday']) {
    assert.match(says(s), /sorry/i, s);
    assert.doesNotMatch(says(s), CHEER, s);
  }
});

test('a hard day gets a gentle word', () => {
  for (const s of ['i am not keeping well since two days', 'today i am feeling very low', 'i have fever still i have to take this photo', 'i am so stressed these days', 'i havent slept in three days', 'we are not able to pay the rent']) {
    assert.match(says(s), /hard|a lot|easy|rush/i, s);
    assert.doesNotMatch(says(s), CHEER, s);
  }
});

test('good news is good news', () => {
  for (const s of ['he said yes', 'i cleared the upsc', 'my daughter was born yesterday', 'my wife is pregnant', 'i got promoted', 'my didi is getting married next week']) assert.match(says(s), /congrat|wedding|nice/i, s);
  for (const s of ['the reports came back normal', 'dad is out of the icu now', 'my mom recovered from the surgery']) assert.match(says(s), /relief/i, s);
});

test('somebody who is not there is not invited into the frame', () => {
  for (const s of ['my parents are not here today', 'i wish my sister was here', 'i am sending this to my mother', 'my brother moved to canada i miss him']) {
    assert.match(says(s), /love/i, s);
    assert.doesNotMatch(says(s), CHEER, s);
  }
  for (const s of ['my daughter doesnt like photos', 'my kids are not listening to me', 'my dad never smiles in photos']) assert.doesNotMatch(says(s), /sweet|how nice|merrier|bring them/i, s);
  assert.match(says('can my son join the photo'), /them/i);
  assert.match(says('my sister is here with me'), /them|merrier/i);
  assert.doesNotMatch(says('it is my bhaiyas birthday today'), /to you/i);
});

test('polite words are heard for what they are', () => {
  assert.match(says('im good thank you'), /good to hear/i);
  assert.doesNotMatch(says('good to see you again'), /take care|see you soon|bye/i);
  assert.match(says('nice talking to you'), /you too|same/i);
});

test('machines and light are not grief', () => {
  for (const s of ['my phone died', 'the light died', 'my battery is dead', 'why are you not talking', 'not bad at all', "i can't stop laughing", "can't wait for this"]) assert.doesNotMatch(says(s), /sorry|hard|a lot/i, s);
});

test('sad words said to others stay unanswered outside a talk', () => {
  for (const s of ['my nani is no more', 'he said yes', 'i am so stressed these days', 'my visa got rejected', 'i am sending this to my mother']) assert.equal(route(s, false), 'ignore', s);
});

test('a worried question about looks never starts with yes', () => {
  const view = { face: { x: 0.4 }, ready: false, score: 80, hint: 'Move a little left', hints: [{ text: 'Move a little left', direction: 'left' }], facing: 'user' };
  for (const s of ['is my forehead looking big', 'am i looking fat', 'do i look tired', 'am i looking tired', 'do i look old', 'is my nose too big', 'am i looking bad']) for (let i = 0; i < 6; i++) {
    const topic = friendTopic(s);
    assert.ok(topic, s);
    assert.equal(route(s), 'friend', s);
    assert.doesNotMatch(friendLines(topic, view, i).join(' '), /^(yes|yeah|almost|nearly|it's close)/i, s);
  }
});

test('smile, sit and stand get their own answers', () => {
  const line = (s, i) => friendLines(friendTopic(s), {}, i).join(' ');
  for (let i = 0; i < 4; i++) {
    assert.match(line('should i smile or not', i), /smile/i);
    assert.match(line('should i stand or sit', i), /stand|sit/i);
    assert.match(line('kindly tell me how to stand', i), /stand|weight/i);
    assert.match(line('what do i do with my hands', i), /hands/i);
  }
});

test('words for somebody in the room get no answer, also when they are kind', () => {
  for (const s of ['drive safe and text me when you land', 'get home safe and call me', 'say thank you to your teacher', 'can you say sorry to your brother', 'happy new year mrs kapoor come in please', 'happy holi verma ji gujiya lijiye'])
    assert.equal(route(s), 'ignore', s);
  for (const s of ['happy diwali', 'happy new year to you too', 'merry christmas can you take our photo', 'say hi to my friend', 'my girlfriend left me', 'thank you so much']) assert.notEqual(route(s), 'ignore', s);
});

test('a plain fact is not good or bad news', () => {
  for (const s of ['i am thinking of growing my hair out this year', 'i had pasta for lunch', 'my flat is on the third floor', 'my brother plays football', 'i cook on sundays', 'we painted our kitchen green'])
    assert.ok(!(smallTalk(s, { talking: true })?.kinds ?? []).some((k) => ['sad', 'hard', 'news', 'relief', 'miss'].includes(k)), s);
});

test('their own news is not turned down like homework', () => {
  for (const s of ['they made me team lead with a proper raise mate', 'a gallery wants to show my paintings in march']) assert.notEqual(route(s), 'general', s);
  for (const s of ['write a python function to sort a list', 'what is the capital of peru', 'what is 2 plus 2', 'solve this equation for me', 'explain recursion to me']) assert.equal(route(s), 'general', s);
});

test('breakfast is not a tragedy', () => {
  for (const s of ['i have got a meeting at half four', 'i wear contacts most days', 'tomorrow is my wedding', 'i had poha for breakfast this morning', 'i need to pick up groceries later tonight', 'i studied commerce and now do data entry', 'i have a meeting on thursday about the schedule']) assert.doesNotMatch(says(s), /sorry|hard|a lot|congrat/i, s);
});

test('work or trouble on a special day is not good news', () => {
  for (const s of ['they made me work on my birthday', 'i had to work on my anniversary', 'they forced me to come on my wedding day']) assert.doesNotMatch(says(s), CHEER, s);
});

test('news with trouble in it is never congratulated', () => {
  for (const s of ['i passed out at work today', 'my sister was born with a heart problem', 'my friend cleared the exam but i didnt', 'my ex is getting married', 'i got promoted but my dad passed away', 'my boss got promoted and fired me', 'the baby is in the nicu', 'we lost the baby', 'nobody came to my birthday', 'i buried my brother last week', "today is my late mother's birthday"])
    assert.doesNotMatch(says(s), CHEER, s);
  for (const s of ['i buried my brother last week', 'i passed out at work today', "today is my late mother's birthday"]) assert.match(says(s), /sorry|hard|a lot/i, s);
  for (const s of ['everyone in my batch passed the exam except me', 'i passed my driving test and then crashed the car', 'she passed the message about my leave', 'she got engaged to somebody else']) assert.doesNotMatch(says(s), CHEER, s);
  for (const s of ['i got the scholarship', 'he proposed last night and i said yes', 'i passed my driving test', "i can't believe i got the job", 'we bought our first house']) assert.match(says(s), /congrat/i, s);
});

test('painful matters never leave the phone, also when a photo is named', () => {
  for (const openTalk of [false, true]) for (const talking of [false, true]) for (const s of ['should i show them the photos of the accident', 'can i show you the last picture of my dad', 'my results are positive for hiv', 'can you look at the pictures from the funeral'])
    assert.notEqual(routeSpeech(s, parseCommand(s), { aiOn: true, talking, openTalk }), 'ai', s);
  for (const s of ['does the background look messy in this photo', 'should i wear a jacket in this photo']) assert.notEqual(route(s, false), 'ignore', s);
  assert.equal(route('we should talk about the divorce tonight'), 'ignore');
});

test('zoom gets an honest answer, and a check of the frame is a question', () => {
  for (const s of ['zoom in', 'can you zoom in a bit closer on my face', 'please zoom in a little', 'zoom it in']) {
    assert.equal(route(s, false), 'friend', s);
    assert.match(friendLines(friendTopic(s), {}, 0).join(' '), /no zoom.*closer/i, s);
  }
  for (const s of ['zoom out', 'can you zoom out a bit']) assert.match(friendLines(friendTopic(s), {}, 0).join(' '), /no zoom.*back/i, s);
  for (const s of ['i have a zoom call at five', 'join the zoom meeting', 'send me the zoom link']) assert.equal(route(s, false), 'ignore', s);
  for (const s of ['can you check if the frame is straight', 'check if the frame is straight', 'tell me if the picture looks okay']) assert.notEqual(route(s, false), 'ignore', s);
  for (const s of ['is there a glare on my glasses', 'check if my tie is crooked please']) assert.equal(route(s, false), 'ai', s);
  for (const s of ['check if the phone is charging', 'can you check if the door is locked', 'tell me if the food is ready', 'where are my glasses']) assert.equal(route(s, false), 'ignore', s);
});
