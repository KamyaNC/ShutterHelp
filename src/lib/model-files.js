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

export async function loadFile(file, { fetchFn = fetch, cache = null, onFraction } = {}) {
  try {
    const hit = await cache?.match(file.url);
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (bytes.length === file.size) {
        onFraction?.(1);
        return bytes;
      }
    }
  } catch {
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
  if (cache) Promise.resolve(cache.put(file.url, new Response(bytes))).catch(() => {});
  return bytes;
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
    if (!keepUrls.includes(u.pathname + u.search)) await cache.delete(req);
  }
}
