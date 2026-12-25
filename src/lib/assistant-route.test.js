import test from 'node:test';
import assert from 'node:assert/strict';
import { lineForActions, routeSpeech, smallTalk, wantsLook } from './assistant-route.js';
import { readFileSync } from 'node:fs';
import { setTalkModel } from './friend.js';
import { chatReply } from './chat.js';
import { parseCommand } from './commands.js';

const route = (t, o) => routeSpeech(t, parseCommand(t), o);

// As in the app, a moment after the camera opens.
setTalkModel(JSON.parse(readFileSync(new URL('./intent-model.json', import.meta.url))));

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
  assert.equal(route('is the frame looking good', { aiOn: true }), 'friend');
  assert.equal(route('why is it blurry', { aiOn: true }), 'local');
  assert.equal(route('make it brighter', { aiOn: true }), 'local');
});

test('open questions and long requests go to the AI', () => {
  assert.equal(route('how does my outfit look', { aiOn: true }), 'ai');
  assert.equal(route('what do you think, should I stand near the window', { aiOn: true }), 'friend');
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

test('the answer to the greeting never leaves the phone', () => {
  const app = (t) => route(t, { aiOn: true, followUp: 'app' });
  for (const s of ['my little sister', 'a birthday party', 'my mom', 'our family', 'me and my friends', 'the whole group', 'some family photos', 'him', 'my friend rahul']) assert.equal(app(s), 'person', s);
  for (const s of ['the sunset', 'my dog', 'some flowers']) assert.equal(app(s), 'notperson', s);
  for (const s of ['me', 'just me']) assert.equal(app(s), 'me', s);
  assert.equal(app('myself'), 'local'); // already a command: it opens the selfie camera
  for (const s of ['my phone died', 'just leave it there', 'no way', 'some other day', 'a cup of tea please', 'the door', 'me too', 'friends forever', 'our train leaves at five', 'sure why not', 'no thanks', 'just a minute',
    'my god', 'i want a new dress', 'yes mom i know', 'i will call you back', 'the tv remote', 'my head hurts', 'lunch at two']) assert.equal(app(s), 'ignore', s);
  for (const s of ['how does my outfit look', 'is this a good angle for the photo']) assert.notEqual(app(s), 'ignore', s);
});

test('ordinary talk that names clothes, windows or lights is not sent', () => {
  for (const s of ['where is my jacket', 'are you wearing that dress tonight', 'can you see the sky from your office', 'please pass the light', 'how is your hair so long', 'i need a haircut and a shirt',
    'what a lovely sunset', 'check the stand outside', 'show me your pictures', 'is the window open', 'can you close the window', 'turn on the light', 'can you hang the picture in the hall', 'did you like the view from the hotel',
    'what is on your shirt', 'can you iron the dress', 'is there any light in the garage', 'should we buy a new camera', 'why is your camera off']) for (const followUp of [false, 'app']) assert.equal(route(s, { aiOn: true, followUp }), 'ignore', s);
  for (const s of ['does this jacket suit me', 'thoughts on my outfit', 'tell me how to make this look better', 'is the window light too harsh', 'what do you think of my dress', 'should i stand near the window for the photo',
    'does my hair look okay', 'which background is better', 'how can i pose better', 'is this shirt okay']) assert.notEqual(route(s, { aiOn: true }), 'ignore', s);
});

test('found by the last verifier', () => {
  for (const s of ['our team', 'my girlfriend please']) assert.equal(route(s, { aiOn: true, followUp: 'app' }), 'person', s);
  for (const s of ['this shoe', 'a product']) assert.equal(route(s, { aiOn: true, followUp: 'app' }), 'notperson', s);
  for (const s of ['how does it look on your end', 'i need to charge my camera', 'should i wear the blue shirt to work', 'is my camera battery dead']) assert.equal(route(s, { aiOn: true }), 'ignore', s);
  for (const s of ['am i in focus', 'is the horizon straight', 'how is my posture', 'is there anything distracting behind me']) assert.ok(['ai', 'friend'].includes(route(s, { aiOn: true })), s);
  for (const s of ['start guiding', 'please start guiding me again', 'guide me']) assert.deepEqual(parseCommand(s), { action: 'voice', value: true }, s);
});

test('words for another assistant, for a named person or about others stay unanswered and unsent', () => {
  for (const talking of [false, true]) for (const openTalk of [false, true])
    for (const s of ['hey siri never mind i was asking my friend', 'alexa stop the music', 'good morning sir may i come in', "i'm good how about you priya", "i'm tired of this traffic"])
      assert.equal(route(s, { aiOn: true, talking, openTalk }), 'ignore', s);
});

test('without AI every command still works locally', () => {
  assert.equal(route('is the frame good', { aiOn: false }), 'friend');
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
  // User decision 2026-12-24: free tier, so the phone answers small talk itself.
  assert.equal(route('thank you', { aiOn: true }), 'smalltalk', 'thanks get a reply');
  assert.equal(route('hello', { aiOn: true }), 'smalltalk');
  assert.deepEqual(parseCommand('wait'), { action: 'hush' });
  assert.equal(route('hold on', { aiOn: true }), 'local');
  assert.equal(route('switch the camera', { aiOn: true }), 'local');
});

test('small talk is only small talk when nothing else is said', () => {
  for (const [t, kind] of [['Thanks a lot!', 'thanks'], ['hi', 'hello'], ['hey there', 'hello'], ['sorry about that', 'sorry'], ['Good morning', 'morning'], ['bye', 'bye']]) {
    assert.ok(smallTalk(t).kinds.includes(kind), t);
    assert.equal(route(t, { aiOn: true, followUp: true }), 'smalltalk', t);
  }
  assert.equal(route('hey how does my outfit look', { aiOn: true }), 'ai');
  assert.equal(route('hi switch the camera', { aiOn: true }), 'local');
  assert.equal(route('sorry I mean the front camera', { aiOn: true }), 'local');
});

test('no picture is sent for a question that is not about this picture', () => {
  for (const t of ['what should i wear for a photo at the beach', 'what is a good photo', 'how do pictures become better']) assert.equal(wantsLook(t, parseCommand(t)), false, t);
  for (const t of ['how does my outfit look', 'does my hair look okay', 'is the background okay', 'what do you see', 'is this angle better']) assert.equal(wantsLook(t, parseCommand(t)), true, t);
});

test('a question or request about the picture reaches the app; only a short answer to its question does otherwise', () => {
  for (const s of ['how does my outfit look', 'how do i look', 'is this shirt good for the photo', 'can you check my makeup for the picture', 'where should i stand for this photo',
    'which pose suits this background', 'what should i wear for a photo at the beach']) assert.notEqual(route(s, { aiOn: true }), 'ignore', s);
  for (const s of ['the sunset', 'my dog', 'the flowers on the table']) assert.equal(route(s, { aiOn: true, followUp: true }), 'ai', s);
  for (const s of ['so anyway he told me that the office will be closed', 'i will call you back', 'come here please', 'the bus is late', 'my phone is dead', 'she left already', 'lunch at two', 'did you eat', 'the door is open']) assert.equal(route(s, { aiOn: true, followUp: true }), 'ignore', s);
  for (const s of ['yes', 'just me', 'a birthday party', 'my little sister', 'me and my friends', 'some family photos', 'i want a family photo', 'outside in the garden']) assert.equal(route(s, { aiOn: true, followUp: true }), 'ai', s);
  for (const s of ['is my shirt in the wash', 'i need to wash my hair now', 'did the laundry shrink my dress', 'can you iron my shirt']) assert.equal(route(s, { aiOn: true }), 'ignore', s);
});

const PRIVATE = ['my salary got credited today', 'my boss fired me', 'my ex texted me', 'my daughter failed her exam', 'our rent went up again', 'yeah my divorce papers'];
const NOT_APP = [...PRIVATE, 'my mom called me today', 'my son got a new job', 'my wife is sick', 'my husband lost his wallet', 'our landlord raised the rent', 'my bank sent a message', 'the doctor said i am fine',
  'my loan was approved', 'my friend broke up with her boyfriend', 'my teacher gave me a warning', 'my brother crashed his car', 'my team won the match', 'the electricity bill came', 'my uncle passed away',
  'yeah my password', 'yes my medical report', 'my phone number is nine eight seven', 'my boss is angry', 'my parents are fighting', 'my girlfriend dumped me', 'my cousin is getting married', 'our flight got cancelled',
  'my neighbour shouted at me', 'my sister borrowed money', 'my lawyer called', 'the bank account is empty', 'my exam results came', 'my manager promoted me', 'our dog died yesterday', 'my grandmother is in hospital'];

test('with Open conversation off, a private remark after the AI asked a question is not sent and changes no mode', () => {
  for (const s of NOT_APP) {
    for (const followUp of [true, 'app']) assert.ok(!['ai', 'person', 'me', 'notperson'].includes(route(s, { aiOn: true, followUp })), s);
  }
  for (const s of PRIVATE) assert.equal(route(s, { aiOn: true, followUp: true }), 'ignore', s);
});

test('the voice opens, deletes and leaves photos', () => {
  for (const s of ['show me the last photo', 'show my photos', 'open the gallery', 'can you show me my pictures']) {
    assert.deepEqual(parseCommand(s), { action: 'photos', value: 'open' }, s);
    assert.equal(route(s, { aiOn: true }), 'local', s);
    assert.equal(route(s, { aiOn: false }), 'local', s);
  }
  for (const s of ['delete this one', 'delete this photo', 'please delete it']) {
    assert.deepEqual(parseCommand(s), { action: 'photos', value: 'delete' }, s);
    assert.equal(route(s, { aiOn: true }), 'local', s);
  }
  for (const s of ['go back', 'close', 'close this', 'go back please']) {
    assert.deepEqual(parseCommand(s), { action: 'back' }, s);
    assert.equal(route(s, { aiOn: true }), 'local', s);
  }
  for (const s of ['go back to the back camera', 'dont delete this one', 'how do i delete a photo', 'get closer']) assert.notEqual(parseCommand(s)?.action, s.startsWith('go back to') ? 'back' : 'photos', s);
});

test('"go back" gives no distance advice', () => {
  assert.notEqual(route('go back', { aiOn: true }), 'friend');
  assert.notEqual(route('go back', { aiOn: false }), 'friend');
});

test('a question about a photo is not the answer to "how are you"', () => {
  for (const s of ['was that photo good', 'is this good']) {
    assert.ok(!smallTalk(s, { talking: true, asked: true }), s);
    assert.notEqual(route(s, { aiOn: true, chat: true, talking: true, asked: true }), 'smalltalk', s);
  }
  assert.equal(route('was that photo good', { aiOn: true, chat: true, talking: true, asked: true }), 'friend');
  assert.ok(smallTalk('good, how about you', { talking: true, asked: true }).kinds.includes('fine'));
});

test('"start talking" unmutes like "talk to me"', () => {
  for (const s of ['start talking again', 'start talking', 'please start talking']) assert.deepEqual(parseCommand(s), { action: 'voice', value: true }, s);
  assert.deepEqual(parseCommand('stop talking'), { action: 'voice', value: false });
});

const VERIFIER_25 = ['my wife hates me', 'my husband snores loudly', 'my mother loves chai', 'my father owes money', 'my brother earns more', 'my boss hates me', 'my parents want grandkids', 'my cousin owes rent', 'my family wants money', 'my boyfriend wants space', 'my girlfriend wants kids', 'my team wants overtime', 'my son hates school', 'my baby cries nightly', 'my mother in law again', 'everyone hates my work', 'everyone saw my bills', 'my husband drinks', 'my wife snores', "my sister's husband beats her", "my daughter's marriage", "my mom's surgery tomorrow", 'my wife wants a divorce', 'my neighbour hates us', 'everyone knows about my affair'];
const SENT = ['ai', 'person', 'me', 'notperson'];

test('with Open conversation off, only a plain photo-subject answer may follow a question', () => {
  for (const s of VERIFIER_25) {
    assert.ok(!SENT.includes(route(s, { aiOn: true, followUp: true })), s);
    assert.ok(!SENT.includes(route(s, { aiOn: true, followUp: 'app' })), s);
  }
  assert.equal(route('people', { aiOn: true, followUp: true }), 'ai');
  assert.equal(route('my friends at a birthday', { aiOn: true, followUp: true }), 'ai');
  assert.equal(route('the sunset', { aiOn: true, followUp: true }), 'ai');
  assert.equal(route('just me', { aiOn: true, followUp: true }), 'ai');
  assert.equal(route('just me', { aiOn: true, followUp: 'app' }), 'me');
  assert.equal(route('my friends at a birthday', { aiOn: true, followUp: 'app' }), 'person');
});

const EVERYDAY = ['my rent is due tomorrow', 'my salary is late again', 'i lost my job last week', 'my loan emi bounced', 'my credit card got blocked', 'i owe him five thousand', 'my tax refund came', 'my savings are gone', 'i am broke this month',
  'my boss shouted at me', 'my manager cancelled my leave', 'my colleague stole my idea', 'my promotion got delayed', 'work was terrible today', 'my interview went badly', 'my team is leaving',
  'my back hurts again', 'my doctor wants more tests', 'i have a headache', 'my father has cancer', 'my mom had a fever', 'my knee surgery is next week', 'i cannot sleep at night', 'my tablets ran out',
  'my wife is angry with me', 'my husband forgot our anniversary', 'my girlfriend ghosted me', 'my boyfriend cheated on me', 'we fight every night', 'my ex called me again', 'she wants a divorce', 'he is seeing someone else',
  'my kids are noisy', 'my son failed maths', 'my daughter has a crush', 'my parents are arguing', 'my in laws are visiting', 'my brother is in debt', 'my sister is pregnant', 'my uncle is in hospital', 'my aunt passed away',
  'my neighbour is loud', 'my landlord wants more rent', 'my flatmate left', 'my friend betrayed me', 'my best friend moved away', 'everyone is talking about me', 'nobody likes me', 'my phone bill is huge',
  'my bank blocked my card', 'my password is wrong', 'my otp is four five six', 'my visa got rejected', 'my passport expired', 'my exam is tomorrow', 'my teacher scolded me', 'my results are bad',
  'my dog is sick', 'my car broke down', 'my flight is delayed', 'my house is being sold', 'my mother cooks well', 'my father snores', 'my family is complicated', 'my wife earns more than me', 'my son lies to me', 'my baby is teething'];

test('with Open conversation off, nothing everyday and private is sent after a question', () => {
  assert.ok(EVERYDAY.length >= 60);
  let local = 0;
  for (const s of EVERYDAY) for (const followUp of [true, 'app']) {
    const r = route(s, { aiOn: true, followUp });
    assert.ok(!SENT.includes(r), `${s} -> ${r}`);
    if (followUp === true && r === 'smalltalk') local++;
  }
  console.log(`# local small-talk replies: ${local} of ${EVERYDAY.length}`);
});

test('a remark about family is only "sweet" when it is', () => {
  const says = (s) => chatReply(smallTalk(s, { talking: true }) ?? { kinds: [], text: s }, { hour: 14 }).join(' ');
  for (const s of ['my wife hates me', 'my husband is angry with me', 'my dad is in hospital', 'my son failed his exam', 'my mother cannot walk', 'my brother owes me money']) assert.doesNotMatch(says(s), /sweet|how nice/i, s);
  for (const s of ["it's for my mother", 'this one is for my grandparents', "it's a gift for my wife", 'my daughter loves photos']) assert.match(says(s), /sweet|how nice/i, s);
});

test('"my friend drinks" is no answer to "what are we shooting", a name is', () => {
  for (const s of ['my friend drinks', 'my colleague cheats', 'my teacher drinks', 'my friend snores', 'my friend quit']) assert.ok(!SENT.includes(route(s, { aiOn: true, followUp: 'app' })), s);
  for (const s of ['my friend rahul', 'my friend james', 'my colleague priya']) assert.equal(route(s, { aiOn: true, followUp: 'app' }), 'person', s);
});

test('sad news is never congratulated', () => {
  const says = (s) => { const k = smallTalk(s, { talking: true }); return k ? chatReply(k, { hour: 14 }).join(' ') : ''; };
  for (const s of ['my grandmother passed away', 'my dad died last month', 'i lost my job', 'my wife left me', 'my wife hates me', 'my father has cancer', 'i failed my exam', 'my dog died', 'we are getting a divorce', 'my mom is in hospital', 'my boss fired me']) assert.match(says(s), /sorry/i, s);
  for (const s of ['i passed my exam', 'we got married', "it's my birthday"]) assert.doesNotMatch(says(s), /sorry/i, s);
  for (const s of ['my grandmother passed away', 'my boss fired me']) assert.equal(route(s, { aiOn: true, chat: true }), 'ignore', s);
  for (const s of ["it's for my mom", 'its for my dad', "going to my sister's wedding"]) assert.match(says(s), /sweet|how nice|congrat|big day|occasion|keep/i, s);
});
