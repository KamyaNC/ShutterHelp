import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CHAT_LINES } from './chat.js';
import { FRESH_LINES, fresh } from './fresh.js';
import { friendLines, friendTopic, FRIEND_LINES, isOtherTalk, setTalkModel } from './friend.js';
import { TAKEN } from './assistant-lines.js';
import { allVoiceLines } from './voice-lines.js';
import { speakable } from './voice-pick.js';

setTalkModel(JSON.parse(readFileSync(new URL('./intent-model.json', import.meta.url))));
const kind = (t) => { const k = friendTopic(t); return k && (k.to ?? k.kind); };

test('everyday questions about the photo are understood', () => {
  for (const [t, k] of [['how am i looking', 'look'], ['should i keep the phone a little far', 'far'], ['should i keep the phone little far', 'far'],
    ['am i too close', 'far'], ['am i too far', 'near'], ['should i hold it higher', 'up'], ['where should i look', 'gaze'], ['what do i do with my hands', 'hands']]) assert.equal(kind(t), k, t);
});

test('sums, code and trivia are only turned down', () => {
  for (const t of ['what is 2 + 2', 'what is 2 plus 2', 'write me some python code', 'tell me a joke', 'who is the prime minister']) assert.equal(kind(t), 'general', t);
});

test('talk between people gets no answer', () => {
  for (const t of ['how far is the airport', 'my back hurts', 'please pass the light', 'what a lovely sunset', 'did you take your medicine']) assert.equal(friendTopic(t), null, t);
  assert.ok(isOtherTalk('did you take your medicine'));
});

test('"should I go back" agrees with what the coach sees', () => {
  const s = (hints) => ({ face: true, ready: false, score: 0.4, hint: 'x', hints });
  const far = { kind: 'move', to: 'far' };
  const yes = friendLines(far, s([{ direction: 'back', text: 'x' }]), 0), no = friendLines(far, s([{ direction: 'closer', text: 'x' }]), 0);
  assert.notDeepEqual(yes, no);
});

test('a line with several wordings never comes twice running, also after a restart', () => {
  const mem = {}, store = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
  const said = Array.from({ length: 13 }, () => fresh(TAKEN, { store }));
  said.forEach((l, i) => i && assert.notEqual(l, said[i - 1]));
  assert.ok(new Set(said).size >= 3);
  assert.equal(fresh('no variants', { store }), 'no variants');
});

test('every line it can say is in the list that gets recorded', () => {
  const all = new Set(allVoiceLines().map(speakable));
  for (const l of [...FRIEND_LINES, ...FRESH_LINES, ...CHAT_LINES]) assert.ok(all.has(speakable(l)), l);
});
