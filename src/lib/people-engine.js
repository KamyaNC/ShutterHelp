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

async function loadFiles() {
  const files = NAMES.map((name) => {
    const { v, size, gz } = INFO[name];
    return { url: `${BASE}/${name}?v=${v}`, gzUrl: gz ? `${BASE}/${name}.gz.bin?v=${v}` : null, size, weight: gz || size };
  });
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE).catch(() => null);
  const report = createProgress(
    files.map((f) => f.weight),
    (progress) => set({ progress }),
  );
  const bytes = await Promise.all(files.map((f, i) => loadFile(f, { cache, onFraction: (x) => report(i, x) })));
  if (cache) pruneCache(cache, files.map((f) => f.url)).catch(() => {});
  return bytes;
}

async function create(delegate, [wasm, face, pose]) {
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  const made = [];
  try {
    const vision = { ...(await FilesetResolver.forVisionTasks(`${BASE}/wasm`)), wasmBinaryPath: wasmUrl };
    const f = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetBuffer: face, delegate },
      runningMode: 'VIDEO',
      numFaces: MAX_FACES,
      outputFaceBlendshapes: true,
      minFaceDetectionConfidence: FACE_MIN_CONFIDENCE,
      minFacePresenceConfidence: FACE_MIN_CONFIDENCE,
      minTrackingConfidence: 0.5,
    });
    made.push(f);
    const p = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetBuffer: pose, delegate },
      runningMode: 'VIDEO',
      numPoses: MAX_BODIES,
      minPoseDetectionConfidence: POSE_MIN_CONFIDENCE,
      minPosePresenceConfidence: POSE_MIN_CONFIDENCE,
      minTrackingConfidence: 0.5,
    });
    made.push(p);
    const blank = document.createElement('canvas');
    blank.width = 640;
    blank.height = 480;
    blank.getContext('2d', { alpha: false }).fillRect(0, 0, 640, 480);
    const ts = nextTs(performance.now());
    f.detectForVideo(blank, ts);
    p.detectForVideo(blank, ts);
    return { face: f, pose: p };
  } catch (err) {
    made.forEach((m) => m.close());
    throw err;
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
}

function nextTs(t) {
  lastTs = Math.max(t, lastTs + 1);
  return lastTs;
}

export function load() {
  if (models || loading) return loading;
  set({ status: 'loading', progress: 0 });
  loading = (async () => {
    try {
      const bytes = await loadFiles();
      try {
        models = await create('GPU', bytes);
      } catch (gpuErr) {
        console.warn('[people] GPU delegate failed, falling back to CPU', gpuErr);
        models = await create('CPU', bytes);
      }
      set({ status: 'ready', progress: 1 });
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
    return { face: models.face.detectForVideo(canvas, ts), pose: models.pose.detectForVideo(canvas, ts) };
  } catch (err) {
    console.error('[people] detector failed at runtime', err);
    const broken = models;
    models = null;
    for (const m of [broken.face, broken.pose]) {
      try {
        m.close();
      } catch {
      }
    }
    set({ status: 'error' });
    return null;
  }
}
