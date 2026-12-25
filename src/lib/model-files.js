async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function download(url, fetchFn, onFraction) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const expected = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !expected) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onFraction?.(Math.min(1, got / expected));
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

async function stored(file, cache) {
  try {
    const hit = await cache?.match(file.url);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (bytes.length === file.size) return bytes;
    }
  } catch {
  }
  return null;
}

function keep(file, bytes, cache) {
  if (cache) Promise.resolve(cache.put(file.url, new Response(bytes))).catch(() => {});
}

export async function loadFile(file, { fetchFn = fetch, cache = null, onFraction } = {}) {
  const hit = await stored(file, cache);
  if (hit) {
    onFraction?.(1);
    return hit;
  }

  let bytes = null;
  if (file.gzUrl && typeof DecompressionStream !== 'undefined') {
    try {
      const raw = await download(file.gzUrl, fetchFn, onFraction);
      const out = raw[0] === 0x1f && raw[1] === 0x8b ? await gunzip(raw) : raw;
      if (out.length === file.size) bytes = out;
    } catch {
    }
  }
  if (!bytes) {
    bytes = await download(file.url, fetchFn, onFraction);
    if (bytes.length !== file.size) throw new Error(`${file.url}: got ${bytes.length} bytes, expected ${file.size}`);
  }
  onFraction?.(1);
  keep(file, bytes, cache);
  return bytes;
}

async function compileWhileDownloading(file, { fetchFn = fetch, cache, onFraction, wasm }) {
  const res = await fetchFn(file.gzUrl);
  if (!res.ok || !res.body) throw new Error(`${file.gzUrl}: HTTP ${res.status}`);
  const expected = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  let next = await reader.read();
  const packed = next.value?.[0] === 0x1f && next.value[1] === 0x8b;
  let got = 0;
  const raw = new ReadableStream({
    async pull(controller) {
      const { done, value } = next ?? (await reader.read());
      next = null;
      if (done) return controller.close();
      got += value.length;
      if (expected) onFraction?.(Math.min(1, got / expected));
      controller.enqueue(value);
    },
  });
  const [forCompile, forStore] = (packed ? raw.pipeThrough(new DecompressionStream('gzip')) : raw).tee();
  const [module, buffer] = await Promise.all([
    wasm.compileStreaming(new Response(forCompile, { headers: { 'content-type': 'application/wasm' } })),
    new Response(forStore).arrayBuffer(),
  ]);
  if (buffer.byteLength !== file.size) throw new Error(`${file.gzUrl}: wrong size`);
  onFraction?.(1);
  keep(file, buffer, cache);
  return module;
}

export async function compileFile(file, { wasm = WebAssembly, ...options } = {}) {
  const { cache = null, onFraction } = options;
  const hit = await stored(file, cache);
  if (hit) {
    try {
      const module = await wasm.compile(hit);
      onFraction?.(1);
      return module;
    } catch {
      await cache.delete(file.url);
    }
  }
  if (file.gzUrl && typeof DecompressionStream !== 'undefined') {
    try {
      return await compileWhileDownloading(file, { ...options, wasm });
    } catch {
    }
  }
  return wasm.compile(await loadFile(file, options));
}

export function createProgress(sizes, onChange) {
  const total = sizes.reduce((a, b) => a + b, 0);
  const done = sizes.map(() => 0);
  let last = 0;
  return (i, fraction) => {
    done[i] = Math.max(done[i], fraction);
    const v = done.reduce((sum, f, k) => sum + f * sizes[k], 0) / total;
    if (v <= last) return;
    last = v;
    onChange(v);
  };
}

export async function pruneCache(cache, keepUrls) {
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (!keepUrls.includes(u.pathname + u.search) && !keepUrls.includes(req.url)) await cache.delete(req);
  }
}
