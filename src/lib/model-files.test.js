import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { compileFile, createProgress, loadFile, pruneCache } from './model-files.js';

const data = new Uint8Array(5000).map((_, i) => i % 7);
const zipped = new Uint8Array(gzipSync(data));
const file = { url: '/m/face.task?v=1', gzUrl: '/m/face.task.gz.bin?v=1', size: data.length };

function fakeCache() {
  const m = new Map();
  return {
    m,
    match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined),
    put: async (k, r) => void m.set(k, new Uint8Array(await r.arrayBuffer())),
    keys: async () => [...m.keys()].map((k) => ({ url: `http://x${k}` })),
    delete: async (r) => m.delete(typeof r === 'string' ? r : r.url.replace('http://x', '')),
  };
}
const stored = () => new Promise((r) => setTimeout(r, 20));
function server(files) {
  const calls = [];
  const fetchFn = async (u) => {
    calls.push(u);
    return files[u] ? new Response(files[u]) : new Response('<html>', { status: 404 });
  };
  return { calls, fetchFn };
}

test('the compressed copy is downloaded and unpacked to the exact file', async () => {
  const s = server({ [file.gzUrl]: zipped });
  assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn }), data);
  assert.deepEqual(s.calls, [file.gzUrl]);
});

test('a second load comes from the phone, with no download', async () => {
  const cache = fakeCache();
  const s = server({ [file.gzUrl]: zipped });
  await loadFile(file, { fetchFn: s.fetchFn, cache });
  await stored();
  assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn, cache }), data);
  assert.equal(s.calls.length, 1);
});

test('a missing or wrong compressed copy falls back to the plain file', async () => {
  for (const bad of [undefined, gzipSync(data.slice(1)), new Uint8Array([60, 104])]) {
    const s = server({ [file.gzUrl]: bad, [file.url]: data });
    assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn }), data);
  }
});

test('a host that already unpacked the compressed copy still works', async () => {
  const s = server({ [file.gzUrl]: data });
  assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn }), data);
});

test('a damaged stored copy is ignored and replaced', async () => {
  const cache = fakeCache();
  cache.m.set(file.url, new Uint8Array(3));
  const s = server({ [file.gzUrl]: zipped });
  assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn, cache }), data);
  await stored();
  assert.equal(cache.m.get(file.url).length, data.length);
});

test('full or broken phone storage never blocks loading', async () => {
  const cache = { match: async () => { throw new Error('no'); }, put: async () => { throw new Error('quota'); } };
  const s = server({ [file.gzUrl]: zipped });
  assert.deepEqual(await loadFile(file, { fetchFn: s.fetchFn, cache }), data);
});

test('a wrong plain file is an error, not a broken model', async () => {
  const s = server({ [file.url]: new Uint8Array(2) });
  await assert.rejects(loadFile({ ...file, gzUrl: null }, { fetchFn: s.fetchFn }));
});

test('progress is the share of all bytes and never goes backwards', async () => {
  const seen = [];
  const p = createProgress([100, 300], (v) => seen.push(v));
  p(0, 1);
  p(1, 0.5);
  p(1, 0.2);
  p(1, 1);
  assert.deepEqual(seen, [0.25, 0.625, 1]);
});

test('files from an older version are removed', async () => {
  const cache = fakeCache();
  cache.m.set('/m/old?v=0', data);
  cache.m.set(file.url, data);
  await pruneCache(cache, [file.url]);
  assert.deepEqual([...cache.m.keys()], [file.url]);
});

const wasmBytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const engine = { url: '/m/e.wasm?v=1', gzUrl: '/m/e.wasm.gz.bin?v=1', size: wasmBytes.length };
const packedEngine = new Uint8Array(gzipSync(wasmBytes));

test('the engine is compiled from the compressed download and stored unpacked', async () => {
  const cache = fakeCache();
  const s = server({ [engine.gzUrl]: packedEngine });
  assert.ok((await compileFile(engine, { fetchFn: s.fetchFn, cache })) instanceof WebAssembly.Module);
  await stored();
  assert.deepEqual(cache.m.get(engine.url), wasmBytes);
  assert.ok((await compileFile(engine, { fetchFn: s.fetchFn, cache })) instanceof WebAssembly.Module);
  assert.deepEqual(s.calls, [engine.gzUrl]);
});

test('a damaged stored engine of the right size is downloaded again', async () => {
  const cache = fakeCache();
  cache.m.set(engine.url, new Uint8Array(wasmBytes.length));
  const s = server({ [engine.gzUrl]: packedEngine });
  await compileFile(engine, { fetchFn: s.fetchFn, cache });
  await stored();
  assert.deepEqual(cache.m.get(engine.url), wasmBytes);
});

test('the engine falls back to the plain file and fails only when that fails too', async () => {
  for (const bad of [undefined, new Uint8Array(gzipSync(wasmBytes.slice(1))), wasmBytes]) {
    const s = server({ [engine.gzUrl]: bad, [engine.url]: wasmBytes });
    assert.ok((await compileFile(engine, { fetchFn: s.fetchFn })) instanceof WebAssembly.Module);
  }
  await assert.rejects(compileFile(engine, { fetchFn: server({}).fetchFn }));
});
