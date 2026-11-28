import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSubjectLock, pickSubject, poseForFace } from './subject.js';

const face = (x, y, s) => ({ box: { x: x - s / 2, y: y - s / 2, w: s, h: s } });

test('the subject is the big face near the centre, not a small one or one at the edge', () => {
  const faces = [face(0.1, 0.3, 0.12), face(0.52, 0.4, 0.2), face(0.8, 0.35, 0.08)];
  assert.equal(pickSubject(faces), 1);
  // A slightly bigger face at the very edge loses to a central one.
  assert.equal(pickSubject([face(0.05, 0.4, 0.22), face(0.5, 0.4, 0.2)]), 1);
  assert.equal(pickSubject([]), null);
});

test('once locked, the subject is followed even when a bigger face walks in', () => {
  const lock = createSubjectLock();
  assert.equal(lock.update([face(0.5, 0.4, 0.2)], 0), 0);
  // A passer-by, bigger and listed first, appears; our subject moved a little.
  assert.equal(lock.update([face(0.25, 0.4, 0.3), face(0.53, 0.41, 0.2)], 100), 1);
  assert.equal(lock.update([face(0.3, 0.4, 0.3), face(0.55, 0.42, 0.2)], 200), 1);
});

test('a subject hidden for a moment is waited for, then a new one is picked', () => {
  const lock = createSubjectLock({ lostMs: 1000 });
  lock.update([face(0.5, 0.4, 0.2)], 0);
  // Someone else is visible, but our subject is briefly hidden: wait.
  assert.equal(lock.update([face(0.15, 0.4, 0.15)], 300), null);
  assert.equal(lock.update([face(0.15, 0.4, 0.15)], 900), null);
  // Gone for over a second: the photographer moves on to who is there.
  assert.equal(lock.update([face(0.15, 0.4, 0.15)], 1400), 0);
});

test('tapping a person locks onto them, and they stay the subject', () => {
  const lock = createSubjectLock();
  const faces = [face(0.25, 0.4, 0.15), face(0.5, 0.4, 0.22)];
  assert.equal(lock.update(faces, 0), 1);
  assert.equal(lock.tap({ x: 0.25, y: 0.4 }, faces), 0);
  assert.equal(lock.update(faces, 100), 0);
  assert.equal(lock.manual, true);
  // A tap on empty space changes nothing.
  assert.equal(lock.tap({ x: 0.9, y: 0.9 }, faces), null);
  assert.equal(lock.update(faces, 200), 0);
});

test('the body that goes with the subject is the one under their face', () => {
  const body = (cx) => Array.from({ length: 33 }, (_, i) => ({ x: cx, y: 0.3 + i * 0.02, visibility: 0.9 }));
  const poses = [body(0.2), body(0.55)];
  assert.equal(poseForFace(poses, face(0.55, 0.32, 0.1).box), 1);
  assert.equal(poseForFace(poses, null), 0);
  assert.equal(poseForFace([], face(0.5, 0.3, 0.1).box), null);
});

test('a friend standing shoulder to shoulder is not mistaken for the hidden subject', () => {
  const lock = createSubjectLock({ lostMs: 1000 });
  lock.update([face(0.45, 0.4, 0.18), face(0.65, 0.4, 0.17)], 0); // subject on the left
  // The subject turns away (face not detected); the friend is ~1 face-width away.
  assert.equal(lock.update([face(0.65, 0.4, 0.17)], 100), null);
});
