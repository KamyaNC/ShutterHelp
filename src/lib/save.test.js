import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoName, savePhoto, savePhotos } from './save.js';
import { createMemoryGallery } from './gallery-db.js';

const blob = { type: 'image/jpeg', size: 10 };
class FakeFile {
  constructor(parts, name, opts) {
    Object.assign(this, { parts, name, ...opts });
  }
}

test('photos are named by date and time', () => {
  assert.equal(photoName(new Date(2026, 10, 28, 9, 5, 7)), 'ShutterHelp_20261128_090507.jpg');
});

test('the share sheet is used when it can take files', async () => {
  let shared = null;
  const nav = { canShare: () => true, share: async (d) => (shared = d) };
  assert.equal(await savePhoto(blob, 'a.jpg', { nav, File: FakeFile }), 'shared');
  assert.equal(shared.files[0].name, 'a.jpg');
});

test('closing the share sheet is not an error', async () => {
  const nav = {
    canShare: () => true,
    share: async () => {
      throw Object.assign(new Error('x'), { name: 'AbortError' });
    },
  };
  assert.equal(await savePhoto(blob, 'a.jpg', { nav, File: FakeFile }), 'cancelled');
});

test('without file sharing the photo downloads', async () => {
  let downloaded = null;
  const r = await savePhoto(blob, 'a.jpg', { nav: {}, File: FakeFile, download: (b, n) => (downloaded = n) });
  assert.equal(r, 'downloaded');
  assert.equal(downloaded, 'a.jpg');
});

test('the memory gallery keeps the newest photos first and caps the count', async () => {
  const g = createMemoryGallery(3);
  for (let i = 0; i < 5; i++) await g.add(blob, { look: 'natural', createdAt: i });
  const list = await g.list();
  assert.deepEqual(list.map((p) => p.createdAt), [4, 3, 2]);
  await g.remove(list[0].id);
  assert.equal((await g.list()).length, 2);
});

test('save all shares every photo in one sheet, or downloads each', async () => {
  let shared = null;
  const nav = { canShare: () => true, share: async (d) => (shared = d) };
  const items = [{ blob, name: 'a.jpg' }, { blob, name: 'b.jpg' }];
  assert.equal(await savePhotos(items, { nav, File: FakeFile }), 'shared');
  assert.deepEqual(shared.files.map((f) => f.name), ['a.jpg', 'b.jpg']);
  const got = [];
  assert.equal(await savePhotos(items, { nav: {}, File: FakeFile, download: (_, n) => got.push(n) }), 'downloaded');
  assert.deepEqual(got, ['a.jpg', 'b.jpg']);
});
