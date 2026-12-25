import test from 'node:test';
import assert from 'node:assert/strict';
import { IDEAS, POSE_TALK, judgeHead, judgePose, pickIdea, poseGuess, poseLines, poseQuestion } from './pose-talk.js';
import { routeSpeech } from './assistant-route.js';
import { understand } from './command-model.js';

function body(over = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  const at = { 0: [0.5, 0.2], 7: [0.56, 0.2], 8: [0.44, 0.2], 9: [0.52, 0.24], 10: [0.48, 0.24], 11: [0.58, 0.32], 12: [0.42, 0.32], 13: [0.7, 0.42], 14: [0.3, 0.42], 15: [0.6, 0.52], 16: [0.4, 0.52], 23: [0.56, 0.62], 24: [0.44, 0.62], 25: [0.56, 0.76], 26: [0.44, 0.76], 27: [0.56, 0.92], 28: [0.44, 0.92], ...over };
  for (const [i, v] of Object.entries(at)) lm[i] = v ? { x: v[0], y: v[1], visibility: 0.95 } : { x: 0, y: 0, visibility: 0 };
  return lm;
}
const faceOnly = body(Object.fromEntries([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map((i) => [i, null])));

test('the owner\'s own questions are answered on the phone, assistant on or off', () => {
  const judge = ['is this pose good', 'is this post good or something', 'Is this pose good?', 'how is my pose', 'does this pose look good', 'am i posing right', 'am i standing right', 'is my hand okay here', 'what about this pose'];
  const more = ['should i try with different poses as well', 'should I try with some different poses', 'should i try a different post', 'suggest me something', 'what else can i try', 'give me a pose idea', 'any other pose', 'how should i pose', 'what pose should i do', 'shall i change the pose', 'can you suggest some poses for sitting'];
  for (const [list, ask] of [[judge, 'judge'], [more, 'idea']]) for (const s of list) {
    assert.equal(poseQuestion(s)?.ask, ask, s);
    for (const aiOn of [true, false]) assert.equal(routeSpeech(s, understand(s), { aiOn, chat: aiOn }), understand(s)?.action === 'pose' ? 'local' : 'friend', `${s} aiOn ${aiOn}`);
  }
});

test('other talk is no pose question', () => {
  for (const s of ['did you see my post on instagram', 'she posed for a magazine', 'the post office is closed', 'no more poses', "don't pose like that", 'suggest a good restaurant', 'show me something on the tv', 'he is standing right there', 'stop suggesting poses', 'i will post this online', 'give me the keys']) assert.equal(poseQuestion(s), null, s);
});

test('the pose is judged from the body, and only what can be seen is said', () => {
  assert.equal(judgePose(faceOnly), 'face');
  assert.equal(judgePose(null), 'face');
  assert.equal(judgePose(body()), 'good');
  assert.equal(judgePose(body({ 13: [0.59, 0.45], 14: [0.41, 0.45], 15: [0.59, 0.59], 16: [0.41, 0.59] })), 'stiff');
  assert.equal(judgePose(body({ 11: [0.66, 0.32], 12: [0.34, 0.32], 13: [0.8, 0.42], 14: [0.2, 0.42] })), 'square');
  assert.equal(judgePose(body({ 12: [0.42, 0.37] })), 'uneven');
});

test('with only the face in the picture the head is judged, not excused', () => {
  assert.equal(judgeHead({ yaw: 0.02, roll: 1, smile: 0 }), 'headStraight');
  assert.equal(judgeHead({ yaw: 0.4, roll: 5, smile: 0.1 }), 'headGood');
  assert.equal(judgeHead({ yaw: 0.4, roll: 5, smile: 0.6 }), 'headSmile');
  assert.equal(judgeHead({ yaw: -1.6, roll: 0 }), 'headFar');
  assert.equal(judgeHead({ yaw: 0.2, roll: -25 }), 'headTilted');
  assert.equal(judgeHead({ yaw: null }), null);
  const s = { lm: faceOnly, people: 1, head: { yaw: 0.4, roll: 5, smile: 0 } };
  assert.ok(POSE_TALK.headGood.includes(poseLines({ ask: 'judge', about: null }, s)[0]));
  for (const about of ['legs', 'hands', 'stand']) assert.ok(POSE_TALK.unseen.includes(poseLines({ ask: 'judge', about }, s)[0]), `${about} cannot be seen: say so`);
  assert.equal(judgeHead({ yaw: 0.2, roll: 14, tall: 16 / 9 }), 'headTilted', 'a tall picture squeezes the angle');
});

test('every trained or listed wording that belongs to another job stays there', () => {
  for (const s of ['my boss fired me', "don't just stand there help me", 'i need to apply for that post', 'did you like my post or not', 'what did the post say', 'hold on mum im posing right now', 'mum the post man is here']) assert.equal(poseQuestion(s), null, s);
});

test('a command with the word pose in it stays that command', () => {
  for (const [s, action] of [['brighter for this pose', 'ev'], ['go back to portrait for my pose', 'mode'], ['turn on the grid so i can pose better', 'option']]) {
    assert.equal(understand(s)?.action, action, s);
    assert.equal(routeSpeech(s, understand(s), { aiOn: true }), 'local', s);
  }
});

test('poses never go to the AI, and a refusal gets no idea', () => {
  for (const s of ['not this pose another one', 'i do not like this pose give me another']) assert.equal(routeSpeech(s, understand(s), { aiOn: true }), 'friend', s);
  for (const s of ['dont give me poses', "don't suggest a pose"]) assert.equal(routeSpeech(s, understand(s), { aiOn: true }), 'ignore', s);
  assert.notEqual(routeSpeech('i dont want pose ideas', understand('i dont want pose ideas'), { aiOn: true }), 'friend');
  for (const s of ['i dont want pose ideas', "I don't need any poses"]) {
    assert.deepEqual(understand(s), { action: 'pose', value: false }, s);
    assert.equal(routeSpeech(s, understand(s), { aiOn: true }), 'local', s);
  }
  for (const s of ['okay i am posing take the photo', 'dont give me poses', 'i dont want pose ideas']) assert.notEqual(routeSpeech(s, understand(s), { aiOn: true }), 'ai', s);
});

test('talk that only sounds like it gets no pose advice', () => {
  for (const s of ['im stuck in traffic', 'tell me something funny', 'mum can you give me one more option', 'should we try something else for lunch', 'how should we stand in the queue', 'i want to post this', 'new post', 'my son is posing', 'he said pose', 'is my hand bleeding', 'is my hair okay']) {
    assert.equal(poseQuestion(s), null, s);
    assert.equal(poseGuess(s), null, s);
  }
});

test('nothing unsafe or impossible is offered unasked', () => {
  for (let k = 0; k < 300; k++) assert.doesNotMatch(pickIdea(body(), { used: new Set() }), /\b(?:wall|jump|walk|lie|lift|jacket|chair|floor)\b/i);
  const seated = body({ 25: [0.6, 0.66], 26: [0.4, 0.66], 27: [0.6, 0.85], 28: [0.4, 0.85] });
  for (let k = 0; k < 300; k++) assert.doesNotMatch(pickIdea(seated, { used: new Set() }), /\b(?:stand|knee|weight|foot|feet|pockets?)\b/i);
  assert.equal(poseQuestion('give me a pose for a wheelchair').about, 'wheelchair');
});

test('ideas are many, fit the picture and the question, and do not repeat', () => {
  assert.ok(IDEAS.length >= 50);
  const used = new Set();
  const seen = new Set(Array.from({ length: 12 }, () => pickIdea(body(), { used })));
  assert.equal(seen.size, 12);
  for (let k = 0; k < 40; k++) {
    const say = pickIdea(faceOnly);
    assert.equal(IDEAS.find((i) => i.say === say).see, 'head');
  }
  for (const [s, topic] of [['give me some sitting poses', 'sit'], ['any pose for a couple', 'couple'], ['suggest poses for my family', 'group'], ['how should i pose with my kid', 'kids'], ['what pose for my linkedin photo', 'formal'], ['any funny pose', 'funny'], ['what pose with sunglasses', 'glasses'], ['give me a pose by the wall', 'wall'], ['which pose for my hands', 'hands']]) {
    const q = poseQuestion(s);
    assert.equal(q?.about, topic, s);
    const say = pickIdea(body(), q);
    assert.ok(IDEAS.find((i) => i.say === say).topics.includes(topic), s);
  }
});

test('while the photo is taken it says so and still answers', () => {
  for (const ask of ['idea', 'judge']) {
    const lines = poseLines({ ask, about: null }, { lm: body(), people: 1, busy: true });
    assert.ok(POSE_TALK[ask === 'idea' ? 'busyIdea' : 'busy'].includes(lines[0]));
    assert.ok(lines.length >= 2);
  }
  assert.deepEqual(poseLines({ ask: 'judge' }, { lm: body(), people: 1, active: { done: false, retry: 'Hand on the hip.' } }), ['Not quite yet.', 'Hand on the hip.']);
  assert.deepEqual(poseLines({ ask: 'judge' }, { lm: body(), people: 1, hint: 'Step back, just a little.' }), ['Yes, that pose works.', 'Step back, just a little.']);
});
