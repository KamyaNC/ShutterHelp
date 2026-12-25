import { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';
import createWasmModule from '@mediapipe/tasks-vision/vision_wasm_module_internal.js';
import { compileFile, createProgress, loadFile, pruneCache } from './model-files.js';

let face = null;
let pose = null;
let blank = null;
let lastTs = -1;
// The face model misses a face that nearly fills the picture (phone at arm's length or closer). While no
// face is found, every other look is at a shrunk copy with a grey border; a view that finds one is kept.
const SHRUNK = 0.6;
const EDGE = (1 - SHRUNK) / 2;
let small = null;
let shrunk = false;

function shrink(image) {
  const { width: w, height: h } = image;
  small ??= new OffscreenCanvas(w, h);
  if (small.width !== w || small.height !== h) Object.assign(small, { width: w, height: h });
  const g = small.getContext('2d', { alpha: false });
  g.fillStyle = '#777';
  g.fillRect(0, 0, w, h);
  g.drawImage(image, EDGE * w, EDGE * h, SHRUNK * w, SHRUNK * h);
  return small;
}

// Landmarks of the shrunk copy, put back onto the real picture.
const unshrink = (points) => points.map((p) => ({ ...p, x: (p.x - EDGE) / SHRUNK, y: (p.y - EDGE) / SHRUNK, z: p.z / SHRUNK }));

function nextTs() {
  lastTs = Math.max(performance.now(), lastTs + 1);
  return lastTs;
}

// The library's own loader works once per worker, so hand it the engine and the compiled module before every task.
function arm(module) {
  return new Promise((_, reject) => {
    self.ModuleFactory = createWasmModule;
    self.Module = {
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(module, imports).then((instance) => done(instance, module), reject);
        return {};
      },
    };
  });
}

async function makeTask(Task, module, options, model, delegate) {
  const failed = arm(module);
  const task = await Promise.race([
    Task.createFromOptions(
      { wasmLoaderPath: '', wasmBinaryPath: 'vision.wasm' },
      { ...options, baseOptions: { modelAssetBuffer: model, delegate }, canvas: new OffscreenCanvas(1, 1) },
    ),
    failed,
  ]);
  task.detectForVideo(blank, nextTs());
  return task;
}

async function loadBody(module, file, options, cache, bytes) {
  // On the CPU: the GPU version compiles its shaders for about six seconds on a first visit, and the
  // face model, the preview and the first photo all wait for it.
  const make = (model) => makeTask(PoseLandmarker, module, options, model, 'CPU');
  try {
    return await make(await bytes);
  } catch {
    await cache?.delete(file.url);
    return make(await loadFile(file, { cache }));
  }
}

async function init({ files, options, cacheName, keepUrls }) {
  let stage = 'download';
  try {
    blank = new OffscreenCanvas(640, 480);
    blank.getContext('2d', { alpha: false }).fillRect(0, 0, 640, 480);
    const cache = typeof caches === 'undefined' ? null : await caches.open(cacheName).catch(() => null);
    const report = createProgress([files.wasm.weight, files.face.weight], (value) => postMessage({ type: 'progress', value }));
    const [module, faceModel] = await Promise.all([
      compileFile(files.wasm, { cache, onFraction: (x) => report(0, x) }),
      loadFile(files.face, { cache, onFraction: (x) => report(1, x) }),
    ]);
    // Fetched only now, so it does not slow down what the face model needs.
    const poseBytes = loadFile(files.pose, { cache });
    poseBytes.catch(() => {});
    stage = 'init';
    face = await makeTask(FaceLandmarker, module, options.face, faceModel, 'CPU');
    postMessage({ type: 'ready' });
    if (cache) pruneCache(cache, keepUrls).catch(() => {});
    try {
      await poseBytes.catch(() => {});
      // Let a waiting camera frame go first.
      await new Promise((resolve) => setTimeout(resolve));
      pose = await loadBody(module, files.pose, options.pose, cache, poseBytes);
    } catch (err) {
      console.warn('[people] body model unavailable', err);
    }
    postMessage({ type: 'settled' });
  } catch (err) {
    postMessage({ type: 'failed', stage, message: String(err?.message ?? err) });
  }
}

function run(image) {
  const ts = nextTs();
  const f = face.detectForVideo(shrunk ? shrink(image) : image, ts);
  const faceLandmarks = shrunk ? f.faceLandmarks.map(unshrink) : f.faceLandmarks;
  if (!faceLandmarks.length) shrunk = !shrunk;
  const p = pose?.detectForVideo(image, ts);
  return {
    face: { faceLandmarks, faceBlendshapes: f.faceBlendshapes },
    pose: p ? { landmarks: p.landmarks } : null,
  };
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') return init(data);
  try {
    // A blank picture makes both models forget who they were following.
    if (data.type === 'reset') {
      if (face) run(blank);
      shrunk = false;
      return;
    }
    postMessage({ type: 'result', id: data.id, ...run(data.bitmap) });
  } catch (err) {
    postMessage({ type: 'failed', stage: 'run', message: String(err?.message ?? err) });
  } finally {
    data.bitmap?.close();
  }
};

postMessage({ type: 'started' });
