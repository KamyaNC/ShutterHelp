import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, SETTINGS_KEY } from './settings.js';

const store = (value) => {
  const m = new Map(value == null ? [] : [[SETTINGS_KEY, value]]);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
};

test('defaults: every automatic thing on, back camera', () => {
  assert.deepEqual(loadSettings(null), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.autoCapture && DEFAULT_SETTINGS.autoExposure && DEFAULT_SETTINGS.autoLook && DEFAULT_SETTINGS.voice, true);
  assert.equal(DEFAULT_SETTINGS.facing, 'environment');
});

test('stored values merge over defaults and unknown keys are dropped', () => {
  const s = loadSettings(store(JSON.stringify({ voice: false, junk: 1 })));
  assert.deepEqual(s, { ...DEFAULT_SETTINGS, voice: false });
});

test('corrupt storage and invalid values fall back to defaults', () => {
  assert.deepEqual(loadSettings(store('{nope')), DEFAULT_SETTINGS);
  assert.equal(loadSettings(store(JSON.stringify({ look: 'sepia', facing: 'side', voice: 'yes' }))).look, 'natural');
  assert.equal(loadSettings(store(JSON.stringify({ facing: 'side' }))).facing, 'environment');
  assert.equal(loadSettings(store(JSON.stringify({ voice: 'yes' }))).voice, true);
});

test('saving round-trips', () => {
  const s = store(null);
  saveSettings(s, { ...DEFAULT_SETTINGS, look: 'mono' });
  assert.equal(loadSettings(s).look, 'mono');
});
