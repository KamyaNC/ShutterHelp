"""Measure how professional photos frame people (Unsplash Lite).

For every photo with a person, records face-mesh and pose geometry so the app's
framing targets (eye line, face size, headroom, crop points, lead room) come from
real pro photos instead of guesses.

Usage:
    uv run sh-framing-study [--limit N] [--out data/derived/framing_features.csv]
"""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

import mediapipe as mp
from mediapipe.tasks import python as mp_tasks
from mediapipe.tasks.python import vision

from shutterml.people import (
    FACE_MIN_CONFIDENCE,
    KEYPOINT_MIN_VISIBILITY,
    MIN_BODY_HEIGHT,
    MIN_KEYPOINTS,
    MODEL_DIR,
    POSE_MIN_CONFIDENCE,
)

ML_ROOT = Path(__file__).resolve().parents[2]
IMAGES = ML_ROOT / "data" / "raw" / "unsplash_lite" / "images_640"
# Face-mesh points: forehead top, chin, nose tip, cheek edges (image-left, image-right), eye corners.
FM = {
    "forehead": 10,
    "chin": 152,
    "nose": 1,
    "cheek_l": 234,
    "cheek_r": 454,
    "eye_lo": 33,
    "eye_li": 133,
    "eye_ri": 362,
    "eye_ro": 263,
}


def make_detectors():
    face = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(
            base_options=mp_tasks.BaseOptions(model_asset_path=str(MODEL_DIR / "face_landmarker.task")),
            running_mode=vision.RunningMode.IMAGE,
            num_faces=4,
            min_face_detection_confidence=FACE_MIN_CONFIDENCE,
            min_face_presence_confidence=FACE_MIN_CONFIDENCE,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=True,
        )
    )
    pose = vision.PoseLandmarker.create_from_options(
        vision.PoseLandmarkerOptions(
            base_options=mp_tasks.BaseOptions(model_asset_path=str(MODEL_DIR / "pose_landmarker_lite.task")),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=1,
            min_pose_detection_confidence=POSE_MIN_CONFIDENCE,
            min_pose_presence_confidence=POSE_MIN_CONFIDENCE,
        )
    )
    return face, pose


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--out", type=Path, default=ML_ROOT / "data" / "derived" / "framing_features.csv")
    args = ap.parse_args()
    files = sorted(IMAGES.glob("*.jpg"))[: args.limit]
    face_det, pose_det = make_detectors()
    cols = ["photo_id", "w", "h", "faces", "body"] + [f"{k}_{a}" for k in FM for a in ("x", "y")]
    cols += ["blink_l", "blink_r", "smile", "matrix", "pose"]
    kept = 0
    with args.out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for i, path in enumerate(files, 1):
            try:
                img = mp.Image.create_from_file(str(path))
            except (OSError, RuntimeError, ValueError):
                continue
            fr = face_det.detect(img)
            pr = pose_det.detect(img)
            pose = pr.pose_landmarks[0] if pr.pose_landmarks else []
            vis = [
                p
                for p in pose
                if (p.visibility or 0) >= KEYPOINT_MIN_VISIBILITY and 0 <= p.x <= 1 and 0 <= p.y <= 1
            ]
            height = (max(p.y for p in vis) - min(p.y for p in vis)) if vis else 0
            body = len(vis) >= MIN_KEYPOINTS and height >= MIN_BODY_HEIGHT
            if not fr.face_landmarks and not body:
                continue
            row = [path.stem, img.width, img.height, len(fr.face_landmarks), int(body)]
            if fr.face_landmarks:
                lm = fr.face_landmarks[0]
                row += [round(v, 4) for k in FM.values() for v in (lm[k].x, lm[k].y)]
                bs = {c.category_name: c.score for c in fr.face_blendshapes[0]} if fr.face_blendshapes else {}
                row += [
                    round(bs.get("eyeBlinkLeft", -1), 3),
                    round(bs.get("eyeBlinkRight", -1), 3),
                    round((bs.get("mouthSmileLeft", 0) + bs.get("mouthSmileRight", 0)) / 2, 3),
                ]
                m = fr.facial_transformation_matrixes[0] if fr.facial_transformation_matrixes else None
                row.append(json.dumps([round(float(v), 4) for v in m.flatten()]) if m is not None else "")
            else:
                row += [""] * (len(FM) * 2 + 4)
            row.append(
                json.dumps([[round(p.x, 4), round(p.y, 4), round(p.visibility or 0, 3)] for p in pose])
            )
            w.writerow(row)
            kept += 1
            if i % 1000 == 0:
                print(f"{i}/{len(files)} scanned, {kept} with people", flush=True)
    print(f"done: {kept}/{len(files)} photos with people -> {args.out}")


if __name__ == "__main__":
    main()
