import { FaceLandmarker, FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { FACE_MIN_CONFIDENCE, POSE_MIN_CONFIDENCE } from './person.js';
import { createProgress, loadFile, pruneCache } from './model-files.js';

const BASE = `${import.meta.env.BASE_URL}mediapipe`;
const CACHE = 'shutterhelp-detector';
const MAX_FACES = 5;
const MAX_BODIES = 3;
const NAMES = ['wasm/vision_wasm_internal.wasm', 'face_landmarker.task', 'pose_landmarker_lite.task'];

const INFO = __DETECTOR_FILES__;

let state = { status: 'idle', progress: 0 };
let models = null;
let loading = null;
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
  return { url: `${BASE}/${name}?v=${v}`, gzUrl: gz ? `${BASE}/${name}.gz.bin?v=${v}` : null, size, weight: gz || size };
}

const openCache = () => (typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(CACHE).catch(() => null));

async function loadFiles(names, onProgress) {
  const files = names.map(fileInfo);
  const cache = await openCache();
  const report = createProgress(
    files.map((f) => f.weight),
    onProgress,
  );
  return Promise.all(files.map((f, i) => loadFile(f, { cache, onFraction: (x) => report(i, x) })));
}

async function makeTask(Task, wasm, options) {
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  try {
    const vision = { ...(await FilesetResolver.forVisionTasks(`${BASE}/wasm`)), wasmBinaryPath: wasmUrl };
    const task = await Task.createFromOptions(vision, options);
    const blank = document.createElement('canvas');
    blank.width = 640;
    blank.height = 480;
    blank.getContext('2d', { alpha: false }).fillRect(0, 0, 640, 480);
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

const faceOptions = (buffer, delegate) => ({
  baseOptions: { modelAssetBuffer: buffer, delegate },
  runningMode: 'VIDEO',
  numFaces: MAX_FACES,
  outputFaceBlendshapes: true,
  minFaceDetectionConfidence: FACE_MIN_CONFIDENCE,
  minFacePresenceConfidence: FACE_MIN_CONFIDENCE,
  minTrackingConfidence: 0.5,
});

const poseOptions = (buffer, delegate) => ({
  baseOptions: { modelAssetBuffer: buffer, delegate },
  runningMode: 'VIDEO',
  numPoses: MAX_BODIES,
  minPoseDetectionConfidence: POSE_MIN_CONFIDENCE,
  minPosePresenceConfidence: POSE_MIN_CONFIDENCE,
  minTrackingConfidence: 0.5,
});

function nextTs(t) {
  lastTs = Math.max(t, lastTs + 1);
  return lastTs;
}

export function load() {
  if (models || loading) return loading;
  set({ status: 'loading', progress: 0 });
  loading = (async () => {
    try {
      const poseBytes = loadFiles([NAMES[2]], () => {});
      const [wasm, face] = await loadFiles(NAMES.slice(0, 2), (progress) => set({ progress }));
      const faceTask = await withFallback((d) => makeTask(FaceLandmarker, wasm, faceOptions(face, d)));
      models = { face: faceTask, pose: null };
      set({ status: 'ready', progress: 1 });
      poseBytes
        .then(([pose]) => withFallback((d) => makeTask(PoseLandmarker, wasm, poseOptions(pose, d))))
        .then((poseTask) => {
          if (models?.face === faceTask) models = { ...models, pose: poseTask };
          else poseTask.close();
        })
        .catch((err) => console.warn('[people] body model unavailable', err));
      openCache().then((cache) => cache && pruneCache(cache, NAMES.map((n) => fileInfo(n).url))).catch(() => {});
    } catch (err) {
      console.error('[people] could not load MediaPipe', err);
      set({ status: 'error' });
    } finally {
      loading = null;
    }
  })();
  return loading;
}

export function detect(canvas, timestampMs) {
  if (!models) return null;
  const ts = nextTs(timestampMs);
  try {
    return { face: models.face.detectForVideo(canvas, ts), pose: models.pose ? models.pose.detectForVideo(canvas, ts) : null };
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
