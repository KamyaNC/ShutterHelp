import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSignature, averageSignatures, similarity, regionsFor, faceTemplate, templateSimilarity } from './signature.js';
import { createEnroller } from './enrol.js';
import { createSubjectLock } from './subject.js';

// A 100×100 frame painted with a person: hair, face, clothes, on a grey background.
function scene(people, bg = [120, 120, 120]) {
  const W = 100;
  const H = 100;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([...bg, 255], i * 4);
  const paint = (box, rgb) => {
    for (let y = Math.max(0, Math.floor(box.y * H)); y < Math.min(H, Math.ceil((box.y + box.h) * H)); y++) {
      for (let x = Math.max(0, Math.floor(box.x * W)); x < Math.min(W, Math.ceil((box.x + box.w) * W)); x++) {
        data.set([...rgb, 255], (y * W + x) * 4);
      }
    }
  };
  for (const p of people) {
    const r = regionsFor(p.face);
    paint(r.clothes, p.clothes);
    paint(r.hair, p.hair);
    paint(p.face, p.skin);
  }
  return { data, width: W, height: H };
}

const anna = { hair: [200, 160, 60], skin: [220, 170, 140], clothes: [40, 60, 200] }; // blonde, blue top
const ben = { hair: [40, 30, 25], skin: [150, 100, 70], clothes: [200, 40, 40] }; // dark hair, red top
const at = (p, x, y, s) => ({ ...p, face: { x, y, w: s * 0.8, h: s } });

test('the same person, seen again smaller and elsewhere, matches; someone else does not', () => {
  const close = at(anna, 0.3, 0.15, 0.42);
  const sigAnna = makeSignature(scene([close]), close.face, null);
  const crowd = [at(anna, 0.6, 0.3, 0.14), at(ben, 0.2, 0.3, 0.15)];
  const img = scene(crowd);
  const again = similarity(sigAnna, makeSignature(img, crowd[0].face, null));
  const other = similarity(sigAnna, makeSignature(img, crowd[1].face, null));
  assert.ok(again > 0.85, `same person ${again.toFixed(2)}`);
  assert.ok(other < 0.5, `other person ${other.toFixed(2)}`);
});

test('a region outside the frame is skipped, not counted against the match', () => {
  const close = at(anna, 0.3, 0.55, 0.42); // clothes would be below the frame
  const sig = makeSignature(scene([close]), close.face, null);
  assert.equal(sig.clothes, null);
  const far = at(anna, 0.5, 0.2, 0.15);
  assert.ok(similarity(sig, makeSignature(scene([far]), far.face, null)) > 0.85);
});

test('averaging signatures keeps them comparable', () => {
  const a = at(anna, 0.3, 0.15, 0.42);
  const s1 = makeSignature(scene([a]), a.face, null);
  const avg = averageSignatures([s1, s1, s1]);
  assert.ok(similarity(avg, s1) > 0.99);
});

test('learning a person needs one face very close for 2 seconds', () => {
  const sig = { tag: 'anna' };
  const e = createEnroller({ holdMs: 2000 });
  const close = { box: { x: 0.3, y: 0.1, w: 0.36, h: 0.45 }, signature: sig };
  assert.equal(e.update([close], 0).state, 'learning');
  assert.ok(e.update([close], 1000).progress > 0.4);
  // Stepping back before 2 s resets it.
  assert.equal(e.update([{ ...close, box: { ...close.box, h: 0.2 } }], 1200).state, 'idle');
  e.update([close], 1300);
  const done = e.update([close], 3400);
  assert.equal(done.state, 'done');
  assert.ok(done.signature);
});

test('a normal headshot (face ~30% of the frame) never starts learning', () => {
  const e = createEnroller();
  assert.equal(e.update([{ box: { x: 0.35, y: 0.2, w: 0.24, h: 0.3 }, signature: {} }], 0).state, 'idle');
});

test('two faces equally close do not start learning (whose would it be?)', () => {
  const e = createEnroller();
  const f = (x) => ({ box: { x, y: 0.1, w: 0.34, h: 0.44 }, signature: {} });
  assert.equal(e.update([f(0.05), f(0.55)], 0).state, 'idle');
});

test('with a learned person, the lock finds them in a crowd and ignores the rest', () => {
  const lock = createSubjectLock();
  const sim = (a, b) => (a.who === b.who ? 0.95 : 0.2);
  lock.setTarget({ who: 'anna' }, sim);
  const crowd = [
    { box: { x: 0.4, y: 0.3, w: 0.2, h: 0.25 }, signature: { who: 'ben' } }, // big and central
    { box: { x: 0.75, y: 0.3, w: 0.1, h: 0.12 }, signature: { who: 'anna' } },
  ];
  assert.equal(lock.update(crowd, 0), 1);
  // Anna is gone: wait for her rather than switch to Ben.
  assert.equal(lock.update([crowd[0]], 2000), null);
  assert.equal(lock.update([crowd[0]], 9000), null);
  assert.equal(lock.update(crowd, 9100), 1);
  lock.clearTarget();
  assert.equal(lock.target, null);
});

test('a learned person is preferred over whoever is standing where they were', () => {
  const lock = createSubjectLock();
  const sim = (a, b) => ({ anna: 0.92, ben: 0.55 })[b.who] ?? 0;
  lock.setTarget({ who: 'anna' }, sim);
  // Anna up close, followed.
  assert.equal(lock.update([{ box: { x: 0.2, y: 0.1, w: 0.4, h: 0.5 }, signature: { who: 'anna' } }], 0), 0);
  // Cut: Ben's face now overlaps where Anna was; Anna is smaller, off to the side.
  const crowd = [
    { box: { x: 0.3, y: 0.15, w: 0.2, h: 0.25 }, signature: { who: 'ben' } },
    { box: { x: 0.72, y: 0.2, w: 0.15, h: 0.17 }, signature: { who: 'anna' } },
  ];
  assert.equal(lock.update(crowd, 100), 1);
  assert.equal(lock.update(crowd, 200), 1);
});

// Paint a "face" defined in eye-aligned coordinates (u along the eyes, v down to the
// chin, in units of the eye distance) into a frame at any position, size and tilt.
function paintFace(img, { cx, cy, eyeDist, angle = 0 }, pattern) {
  const { data, width: W, height: H } = img;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x / W - cx;
      const dy = y / H - cy;
      const u = (dx * cos + dy * sin) / eyeDist;
      const v = (-dx * sin + dy * cos) / eyeDist;
      if (u < -1.2 || u > 1.2 || v < -0.8 || v > 2) continue;
      const g = pattern(u, v);
      data.set([g, g, g, 255], (y * W + x) * 4);
    }
  }
  // Landmarks the template needs: outer eye corners 33 (left) and 263 (right).
  const lm = Array.from({ length: 478 }, () => ({ x: cx, y: cy }));
  lm[33] = { x: cx - (eyeDist / 2) * cos, y: cy - (eyeDist / 2) * sin };
  lm[263] = { x: cx + (eyeDist / 2) * cos, y: cy + (eyeDist / 2) * sin };
  return lm;
}
const blank = () => {
  const W = 200;
  const data = new Uint8ClampedArray(W * W * 4).fill(128);
  return { data, width: W, height: W };
};
// Two different faces: a beard and dark brows vs. light brows and a bright smile.
const bearded = (u, v) => (v > 1 && Math.abs(u) < 0.9 ? 40 : Math.abs(v + 0.25) < 0.08 ? 30 : 170 + 30 * Math.sin(u * 3));
const smiling = (u, v) => (Math.abs(v - 1.2) < 0.1 && Math.abs(u) < 0.5 ? 245 : Math.abs(v) < 0.1 && Math.abs(Math.abs(u) - 0.5) < 0.2 ? 60 : 200 - 40 * v);

test('the aligned face template knows the same face at another size and tilt, and tells two faces apart', () => {
  const a = blank();
  const lmA = paintFace(a, { cx: 0.5, cy: 0.35, eyeDist: 0.2 }, bearded);
  const tA = faceTemplate(a, lmA);
  const b = blank();
  const lmB = paintFace(b, { cx: 0.3, cy: 0.4, eyeDist: 0.09, angle: 0.15 }, bearded);
  const c = blank();
  const lmC = paintFace(c, { cx: 0.7, cy: 0.4, eyeDist: 0.09 }, smiling);
  const same = templateSimilarity(tA, faceTemplate(b, lmB));
  const diff = templateSimilarity(tA, faceTemplate(c, lmC));
  assert.ok(same > 0.8, `same face ${same.toFixed(2)}`);
  assert.ok(diff < 0.5, `different faces ${diff.toFixed(2)}`);
});
