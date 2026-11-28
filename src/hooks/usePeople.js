import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { FACE_MIN_CONFIDENCE, POSE_MIN_CONFIDENCE } from '../lib/person.js';

// Everything is served from our own origin (copied in by scripts/setup-mediapipe.mjs),
// so frames are processed on the device and nothing is fetched from a third party.
const BASE = `${import.meta.env.BASE_URL}mediapipe`;
// Outdoors there are often several people in frame. Detect a few, then lock onto one.
export const MAX_FACES = 5;
export const MAX_BODIES = 3;

async function createLandmarkers(delegate) {
  const vision = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const face = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: `${BASE}/face_landmarker.task`, delegate },
    runningMode: 'VIDEO',
    numFaces: MAX_FACES, // a crowd: the subject lock picks and follows one of them
    outputFaceBlendshapes: true, // eyeBlinkLeft/Right for the "eyes open" check
    minFaceDetectionConfidence: FACE_MIN_CONFIDENCE,
    minFacePresenceConfidence: FACE_MIN_CONFIDENCE,
    minTrackingConfidence: 0.5,
  });
  const pose = await PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: `${BASE}/pose_landmarker_lite.task`, delegate },
    runningMode: 'VIDEO',
    numPoses: MAX_BODIES,
    minPoseDetectionConfidence: POSE_MIN_CONFIDENCE,
    minPosePresenceConfidence: POSE_MIN_CONFIDENCE,
    minTrackingConfidence: 0.5,
  });
  return { face, pose };
}

/**
 * Loads MediaPipe Face + Pose Landmarker once the camera is live.
 * status: 'idle' | 'loading' | 'ready' | 'error'
 * detect(video, timestampMs) → { face, pose } raw MediaPipe results (every person in
 * frame), or null when not ready. The caller picks the subject (subject.js) and
 * summarises with summarizePeople().
 */
export function usePeople(enabled) {
  const [status, setStatus] = useState('idle');
  const models = useRef(null);
  const lastTs = useRef(-1);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setStatus('loading');
    (async () => {
      let m;
      try {
        m = await createLandmarkers('GPU');
      } catch (gpuErr) {
        console.warn('[people] GPU delegate failed, falling back to CPU', gpuErr);
        try {
          m = await createLandmarkers('CPU');
        } catch (err) {
          console.error('[people] could not load MediaPipe', err);
          if (!cancelled) setStatus('error');
          return;
        }
      }
      if (cancelled) {
        m.face.close();
        m.pose.close();
        return;
      }
      models.current = m;
      setStatus('ready');
    })();
    return () => {
      cancelled = true;
      if (models.current) {
        models.current.face.close();
        models.current.pose.close();
        models.current = null;
      }
      setStatus('idle');
    };
  }, [enabled]);

  const detect = useCallback((video, timestampMs) => {
    const m = models.current;
    if (!m) return null;
    // MediaPipe VIDEO mode requires strictly increasing timestamps.
    const ts = Math.max(timestampMs, lastTs.current + 1);
    lastTs.current = ts;
    try {
      return { face: m.face.detectForVideo(video, ts), pose: m.pose.detectForVideo(video, ts) };
    } catch (err) {
      console.warn('[people] detection failed for a frame', err);
      return null;
    }
  }, []);

  return { status, detect };
}
