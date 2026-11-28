// Person gate: the coach only runs when a real human is in frame.
// Pure functions over MediaPipe results, so they can be unit-tested without a camera.
//
// Rule: a face with confidence ≥ 0.7, OR a body (pose confidence ≥ 0.7) with ≥ 8
// keypoints at visibility ≥ 0.5 that spans ≥ 25% of the frame height, seen for
// 3 frames in a row. Anything else (sunsets, landscapes, pets, empty rooms)
// keeps guidance, scoring and auto-capture off.
//
// The body-size and pose-confidence conditions are stricter than PRODUCT_PLAN.md §5:
// with the plan's rule, 7 of 100 people-free sunset/landscape photos passed as a
// "person" (the pose model hallucinates bodies in snow, waves and trees). With
// these conditions it was 0/100, and 0 on a fresh set of 300. Keep in sync with
// ml/src/shutterml/people.py.

// The face confidence threshold is applied inside the detector
// (minFaceDetectionConfidence), so any face it returns has passed it.
export const FACE_MIN_CONFIDENCE = 0.7;
export const KEYPOINT_MIN_VISIBILITY = 0.5;
export const MIN_KEYPOINTS = 8;
export const POSE_MIN_CONFIDENCE = 0.7;
export const MIN_BODY_HEIGHT = 0.25; // fraction of the frame height
export const FRAMES_TO_ACTIVATE = 3;
export const FRAMES_TO_DEACTIVATE = 3;

// Outer eye corners and inner eye corners of the 478-point face mesh.
const LEFT_EYE = [33, 133];
const RIGHT_EYE = [362, 263];

const inFrame = (p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
const mid = (pts, idx) => {
  const ps = idx.map((i) => pts[i]).filter(Boolean);
  if (!ps.length) return null;
  return {
    x: ps.reduce((s, p) => s + p.x, 0) / ps.length,
    y: ps.reduce((s, p) => s + p.y, 0) / ps.length,
  };
};

function describeFace(landmarks) {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const p of landmarks) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const left = mid(landmarks, LEFT_EYE);
  const right = mid(landmarks, RIGHT_EYE);
  const eyes = left && right ? { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2, left, right } : null;
  return {
    box: { x: clamp(minX), y: clamp(minY), w: clamp(maxX) - clamp(minX), h: clamp(maxY) - clamp(minY) },
    eyes,
  };
}

/**
 * Summarise one frame's detections for the subject.
 * In a group, `faceIndex` / `poseIndex` name the locked subject (see subject.js);
 * `faceIndex: null` means the subject is hidden this frame, so no face is used even
 * if someone else is visible. Without options the first face and body are used.
 * @param {{faceLandmarks?: Array<Array<{x:number,y:number}>>}} faceResult FaceLandmarker result
 * @param {{landmarks?: Array<Array<{x:number,y:number,visibility?:number}>>}} poseResult PoseLandmarker result
 * @param {{faceIndex?: number|null, poseIndex?: number|null}} [choice]
 */
export function summarizePeople(faceResult, poseResult, choice = {}) {
  const faceList = faceResult?.faceLandmarks ?? [];
  const poses = poseResult?.landmarks ?? [];
  const fi = 'faceIndex' in choice ? choice.faceIndex : faceList.length ? 0 : null;
  const pi = 'poseIndex' in choice ? choice.poseIndex : poses.length ? 0 : null;

  const faces = faceList.map(describeFace);
  const face = fi != null && faces[fi] ? faces[fi] : null;
  const subjectPose = pi != null ? (poses[pi] ?? null) : null;
  const visible = subjectPose
    ? subjectPose.filter((p) => (p.visibility ?? 0) >= KEYPOINT_MIN_VISIBILITY && inFrame(p))
    : [];
  const keypoints = visible.length;
  const bodyHeight = keypoints
    ? Math.max(...visible.map((p) => p.y)) - Math.min(...visible.map((p) => p.y))
    : 0;
  const body = keypoints >= MIN_KEYPOINTS && bodyHeight >= MIN_BODY_HEIGHT;

  const categories = face ? faceResult?.faceBlendshapes?.[fi]?.categories : null;
  const blendshapes = categories
    ? Object.fromEntries(categories.map((c) => [c.categoryName, c.score]))
    : null;

  return {
    isPerson: face != null || body,
    faceCount: faceList.length,
    faces, // every face this frame (box, eyes), for the overlay and tap-to-lock
    subject: face ? fi : null,
    face,
    keypoints,
    bodyHeight,
    faceLandmarks: face ? faceList[fi] : null,
    blendshapes,
    pose: subjectPose,
  };
}

/**
 * Debounces the per-frame decision so one noisy frame can't switch the coach on.
 * Returns update(isPerson) → whether the coach is active.
 */
export function createPersonGate({ on = FRAMES_TO_ACTIVATE, off = FRAMES_TO_DEACTIVATE } = {}) {
  let active = false;
  let streak = 0;
  return function update(isPerson) {
    if (isPerson === active) {
      streak = 0;
    } else if (++streak >= (active ? off : on)) {
      active = isPerson;
      streak = 0;
    }
    return active;
  };
}

const PAUSED_TEXT = {
  loading: 'Loading person detector…',
  error: 'Person detector unavailable',
  none: 'No person in frame',
};

/**
 * Applies the gate to rule guidance. Without an active person, nothing is
 * coached: no hints, score 0 (so auto-capture can't fire) and no exposure nudges.
 * @param {object} guidance output of evaluate()
 * @param {{active: boolean, status: 'loading'|'ready'|'error'}} gate
 */
export function gateGuidance(guidance, { active, status }) {
  if (status === 'ready' && active) return { ...guidance, person: true };
  // No person: nothing to coach, nothing to capture.
  const reason = status === 'ready' ? 'none' : status;
  return {
    primary: { direction: 'noperson', text: PAUSED_TEXT[reason] ?? PAUSED_TEXT.none },
    hints: [],
    score: 0,
    evDelta: 0,
    ready: false,
    person: false,
  };
}
