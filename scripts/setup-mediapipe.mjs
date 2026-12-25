import { copyFile, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'mediapipe');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const localModels = join(root, 'ml', 'data', 'raw', 'mediapipe');

const MODELS = {
  'face_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'pose_landmarker_lite.task':
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
};

async function main() {
  await mkdir(join(out, 'wasm'), { recursive: true });

  if (!existsSync(wasmSrc)) {
    console.warn('[mediapipe] @mediapipe/tasks-vision not installed yet; skipping WASM copy.');
  } else {
    for (const f of await readdir(wasmSrc)) {
      await copyFile(join(wasmSrc, f), join(out, 'wasm', f));
    }
    console.log('[mediapipe] WASM copied to public/mediapipe/wasm/');
  }

  for (const [name, url] of Object.entries(MODELS)) {
    const dest = join(out, name);
    if (existsSync(dest) && (await stat(dest)).size > 0) continue;
    const local = join(localModels, name);
    if (existsSync(local)) {
      await copyFile(local, dest);
      console.log(`[mediapipe] ${name} copied from ml/data/raw/mediapipe/`);
      continue;
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`[mediapipe] download failed for ${name}: HTTP ${res.status}`);
    await writeFile(dest, Buffer.from(await res.arrayBuffer()));
    console.log(`[mediapipe] ${name} downloaded`);
  }

  for (const name of ['wasm/vision_wasm_module_internal.wasm', 'wasm/vision_wasm_internal.wasm', ...Object.keys(MODELS)]) {
    const src = join(out, name);
    if (!existsSync(src)) continue;
    await writeFile(`${src}.gz.bin`, gzipSync(await readFile(src), { level: 9 }));
  }
  console.log('[mediapipe] compressed copies written');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
