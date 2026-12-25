import { FACE_MIN_CONFIDENCE, POSE_MIN_CONFIDENCE } from './person.js';
import { createProgress, loadFile, pruneCache } from './model-files.js';

const BASE = `${import.meta.env.BASE_URL}mediapipe`;
const CACHE = 'shutterhelp-detector';
const MAX_FACES = 5;
const MAX_BODIES = 3;
const SIDE = 640;
const REPLY_MS = 1500;
const HANG_MS = 6000;
const BODY_MS = 25000; // the body model may keep a slow phone busy this long after the face model is ready
const BOOT_MS = 30000;
const FILES = {
  wasm: 'wasm/vision_wasm_module_internal.wasm',
  mainWasm: 'wasm/vision_wasm_internal.wasm',
  face: 'face_landmarker.task',
  pose: 'pose_landmarker_lite.task',
};

const INFO = __DETECTOR_FILES__;

const FACE_OPTIONS = {
  runningMode: 'VIDEO',
  numFaces: MAX_FACES,
  outputFaceBlendshapes: true,
  minFaceDetectionConfidence: FACE_MIN_CONFIDENCE,
  minFacePresenceConfidence: FACE_MIN_CONFIDENCE,
  minTrackingConfidence: 0.5,
};

const POSE_OPTIONS = {
  runningMode: 'VIDEO',
  numPoses: MAX_BODIES,
  minPoseDetectionConfidence: POSE_MIN_CONFIDENCE,
  minPosePresenceConfidence: POSE_MIN_CONFIDENCE,
  minTrackingConfidence: 0.5,
};

let state = { status: 'idle', progress: 0 };
let worker = null;
let boot = 0;
let deaths = 0;
let settled = false;
let models = null;
let canvas = null;
let slot = null;
let frames = 0;
let generation = 0;
let lastTs = -1;
const listeners = new Set();

function set(next) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export const getState = () => state;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function fileInfo(name) {
  const { v, size, gz } = INFO[name];
  const at = (path) => {
    const u = new URL(`${BASE}/${path}?v=${v}`, document.baseURI);
    return u.origin === location.origin ? u.pathname + u.search : u.href;
  };
  return { url: at(name), gzUrl: gz ? at(`${name}.gz.bin`) : null, size, weight: gz || size };
}

const keepUrls = () => Object.values(FILES).map((name) => fileInfo(name).url);

const openCache = () => (typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(CACHE).catch(() => null));

function release(s) {
  clearTimeout(s.late);
  clearTimeout(s.hang);
  s.resolve(null);
  if (slot === s) slot = null;
}

function stopWorker() {
  clearTimeout(boot);
  worker?.terminate();
  worker = null;
  if (slot) release(slot);
}

function workerDied(reason, stage) {
  console.warn('[people] detector worker stopped:', reason);
  stopWorker();
  deaths += 1;
  set({ status: 'loading' });
  const next = () => (deaths < 2 ? startWorker() : loadOnMainThread());
  // Files that downloaded but would not start may be damaged on the phone: fetch them again.
  if (stage === 'init' && typeof caches !== 'undefined') caches.delete(CACHE).then(next, next);
  else next();
}

function onReply(data) {
  if (data.type === 'progress') {
    watchBoot();
    set({ progress: data.value });
  } else if (data.type === 'ready') {
    clearTimeout(boot);
    set({ status: 'ready', progress: 1 });
  } else if (data.type === 'settled') {
    settled = true;
  } else if (data.type === 'result' && slot?.id === data.id) {
    if (slot.generation === generation) slot.resolve({ face: data.face, pose: data.pose });
    release(slot);
  } else if (data.type === 'failed') {
    workerDied(data.message, data.stage);
  }
}

function watchBoot() {
  clearTimeout(boot);
  boot = setTimeout(() => workerDied('no answer while loading'), BOOT_MS);
}

function startWorker() {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    loadOnMainThread();
    return;
  }
  let started = false;
  let w;
  const cannotStart = (err) => {
    console.warn('[people] detector worker cannot start', err);
    stopWorker();
    loadOnMainThread();
  };
  try {
    w = new Worker(new URL('./people-worker.js', import.meta.url), { type: 'module' });
  } catch (err) {
    cannotStart(err);
    return;
  }
  worker = w;
  settled = false;
  w.onmessage = ({ data }) => {
    if (w !== worker) return;
    if (data.type === 'started') started = true;
    else onReply(data);
  };
  w.onerror = (event) => {
    event.preventDefault?.();
    if (w !== worker) return;
    if (started) workerDied(event.message);
    else cannotStart(event.message);
  };
  watchBoot();
  w.postMessage({
    type: 'init',
    files: { wasm: fileInfo(FILES.wasm), face: fileInfo(FILES.face), pose: fileInfo(FILES.pose) },
    options: { face: FACE_OPTIONS, pose: POSE_OPTIONS },
    cacheName: CACHE,
    keepUrls: keepUrls(),
  });
}

export function load() {
  if (state.status === 'loading' || state.status === 'ready') return;
  set({ status: 'loading', progress: 0 });
  deaths = 0;
  startWorker();
}

function nextTs(t) {
  lastTs = Math.max(t, lastTs + 1);
  return lastTs;
}

function inputCanvas(width, height) {
  canvas ??= document.createElement('canvas');
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

function frameSize(video) {
  const scale = Math.min(1, SIDE / Math.max(video.videoWidth, video.videoHeight));
  return [Math.max(1, Math.round(video.videoWidth * scale)), Math.max(1, Math.round(video.videoHeight * scale))];
}

function draw(video) {
  const [width, height] = frameSize(video);
  const target = inputCanvas(width, height);
  target.getContext('2d', { alpha: false }).drawImage(video, 0, 0, width, height);
  return target;
}

async function grab(video) {
  const [width, height] = frameSize(video);
  try {
    const bitmap = await createImageBitmap(video, { resizeWidth: width, resizeHeight: height, resizeQuality: 'low' });
    if (bitmap.width === width && bitmap.height === height) return bitmap;
    bitmap.close();
  } catch {
  }
  return createImageBitmap(draw(video));
}

async function makeTask(Task, fileset, wasm, options) {
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  try {
    const task = await Task.createFromOptions({ ...fileset, wasmBinaryPath: wasmUrl }, options);
    const blank = inputCanvas(SIDE, 480);
    blank.getContext('2d', { alpha: false }).fillRect(0, 0, SIDE, 480);
    task.detectForVideo(blank, nextTs(performance.now()));
    return task;
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
}

async function withFallback(make) {
  try {
    return await make('GPU');
  } catch (gpuErr) {
    console.warn('[people] GPU delegate failed, falling back to CPU', gpuErr);
    return make('CPU');
  }
}

async function loadOnMainThread() {
  try {
    const { FaceLandmarker, FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const cache = await openCache();
    const [wasmFile, faceFile, poseFile] = [FILES.mainWasm, FILES.face, FILES.pose].map(fileInfo);
    const report = createProgress([wasmFile.weight, faceFile.weight], (progress) => set({ progress }));
    const poseBytes = loadFile(poseFile, { cache });
    poseBytes.catch(() => {});
    const [wasm, face] = await Promise.all(
      [wasmFile, faceFile].map((file, i) => loadFile(file, { cache, onFraction: (x) => report(i, x) })),
    );
    const fileset = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const make = (Task, model, options) =>
      withFallback((delegate) => makeTask(Task, fileset, wasm, { ...options, baseOptions: { modelAssetBuffer: model, delegate } }));
    const faceTask = await make(FaceLandmarker, face, FACE_OPTIONS);
    models = { face: faceTask, pose: null };
    set({ status: 'ready', progress: 1 });
    poseBytes
      .then((pose) => make(PoseLandmarker, pose, POSE_OPTIONS))
      .then((poseTask) => {
        if (models?.face === faceTask) models = { ...models, pose: poseTask };
        else poseTask.close();
      })
      .catch((err) => console.warn('[people] body model unavailable', err));
    if (cache) pruneCache(cache, keepUrls()).catch(() => {});
  } catch (err) {
    console.error('[people] could not load MediaPipe', err);
    set({ status: 'error' });
  }
}

function detectHere(image, timestampMs) {
  const ts = nextTs(timestampMs);
  try {
    return { face: models.face.detectForVideo(image, ts), pose: models.pose ? models.pose.detectForVideo(image, ts) : null };
  } catch (err) {
    console.error('[people] detector failed at runtime', err);
    const broken = models;
    models = null;
    for (const m of [broken.face, broken.pose]) {
      try {
        m?.close();
      } catch {
      }
    }
    set({ status: 'error' });
    return null;
  }
}

export function detect(video, timestampMs) {
  if (state.status !== 'ready' || slot || !video?.videoWidth) return Promise.resolve(null);
  if (models) {
    try {
      return Promise.resolve(detectHere(draw(video), timestampMs));
    } catch {
      return Promise.resolve(null);
    }
  }
  return new Promise((resolve) => {
    const s = { id: ++frames, generation, resolve, sent: false };
    slot = s;
    s.late = setTimeout(() => resolve(null), REPLY_MS);
    s.hang = setTimeout(() => (s.sent ? workerDied('no reply to a picture') : release(s)), settled ? HANG_MS : BODY_MS);
    grab(video).then(
      (bitmap) => {
        if (slot !== s || s.generation !== generation) {
          bitmap.close();
          release(s);
          return;
        }
        s.sent = true;
        worker.postMessage({ type: 'frame', id: s.id, bitmap }, [bitmap]);
      },
      () => release(s),
    );
  });
}

export function reset() {
  generation += 1;
  slot?.resolve(null);
  worker?.postMessage({ type: 'reset' });
  if (models) {
    const blank = inputCanvas(SIDE, 480);
    blank.getContext('2d', { alpha: false }).fillRect(0, 0, SIDE, 480);
    detectHere(blank, performance.now());
  }
}
