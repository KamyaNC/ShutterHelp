export const FACE_MIN_CONFIDENCE = 0.7;
const KEYPOINT_MIN_VISIBILITY = 0.5;
export const MIN_KEYPOINTS = 8;
export const POSE_MIN_CONFIDENCE = 0.7;
const MIN_BODY_HEIGHT = 0.25;
const FRAMES_TO_ACTIVATE = 3;
const FRAMES_TO_DEACTIVATE = 3;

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
    faces,
    subject: face ? fi : null,
    face,
    keypoints,
    bodyHeight,
    faceLandmarks: face ? faceList[fi] : null,
    blendshapes,
    pose: subjectPose,
  };
}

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
  loading: 'Preparing person detector…',
  error: 'Detector failed. Try reopening the camera',
  none: 'No person in frame',
};

export function gateGuidance(guidance, { active, status }) {
  if (status === 'ready' && active) return { ...guidance, person: true };
  const reason = status === 'ready' ? 'none' : status;
  return {
    primary: { direction: status === 'loading' ? 'loading' : 'noperson', text: PAUSED_TEXT[reason] ?? PAUSED_TEXT.none },
    hints: [],
    score: 0,
    evDelta: 0,
    ready: false,
    person: false,
  };
}
