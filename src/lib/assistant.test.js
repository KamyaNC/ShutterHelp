import test from 'node:test';
import assert from 'node:assert/strict';
import { ANSWERS, answerFor } from './assistant.js';

test('blur answers come from what the camera measured', () => {
  assert.equal(answerFor('blur', { face: true, shaking: true, quality: 'defocus' }), ANSWERS.shaking);
  assert.equal(answerFor('blur', { face: true, quality: 'defocus' }), ANSWERS.defocus);
  assert.equal(answerFor('blur', { face: true, quality: 'haze' }), ANSWERS.haze);
  assert.equal(answerFor('blur', { face: true }), ANSWERS.sharp);
  assert.equal(answerFor('blur', {}), ANSWERS.noFace);
});

test('light answers follow the scene', () => {
  assert.equal(answerFor('light', { scene: 'backlit' }), ANSWERS.backlit);
  assert.equal(answerFor('light', {}), ANSWERS.lightGeneric);
});

test('a check repeats the current instruction', () => {
  assert.equal(answerFor('check', { face: true, ready: false, hint: 'Step back a little' }), 'Step back a little');
  assert.equal(answerFor('check', { face: true, ready: true }), ANSWERS.ready);
});

test('anything else is politely declined', () => {
  assert.equal(answerFor('offtopic'), ANSWERS.offtopic);
});

test('move and frame questions answer from the live guidance', () => {
  assert.equal(answerFor('move', { face: true, ready: true }), ANSWERS.ready);
  assert.equal(answerFor('move', { face: true, ready: false, hint: 'Step a little closer' }), 'Step a little closer');
  assert.equal(answerFor('move', { face: true, ready: false, hint: null }), ANSWERS.placed);
  assert.equal(answerFor('move', {}), ANSWERS.noFace);
});
