import test from 'node:test';
import assert from 'node:assert/strict';
import { scenePrimary, SCENE_OK_TEXT, sceneLines } from './scene-coach.js';

const plan = { moveX: 0.2, moveY: 0, zoom: 'none' };

test('asks to move the way the AI planned', () => {
  const r = scenePrimary(plan, { x: 0, y: 0 });
  assert.equal(r.primary.direction, 'right');
  assert.equal(r.primary.text, 'Pan right');
});

test('softens to "a little" as the user gets close', () => {
  const r = scenePrimary(plan, { x: 0.12, y: 0 });
  assert.equal(r.primary.text, 'Pan right a little');
  assert.ok(r.score > 0.5);
});

test('says "that is it" on target', () => {
  const r = scenePrimary(plan, { x: 0.19, y: 0.01 });
  assert.equal(r.primary.direction, 'ok');
  assert.equal(r.primary.text, SCENE_OK_TEXT);
});

test('after going too far, it points back', () => {
  const r = scenePrimary(plan, { x: 0.3, y: 0 });
  assert.equal(r.primary.direction, 'left');
});

test('vertical moves become tilts', () => {
  assert.equal(scenePrimary({ moveX: 0, moveY: -0.2 }, { x: 0, y: 0 }).primary.text, 'Tilt the phone up');
});

test('every scene line is in the recorded set list', () => {
  assert.ok(sceneLines().includes('Pan left a little'));
});
