"""People-only filter: the same person-gate rule the web app uses.

Rule (mirrors ShutterHelp/src/lib/person.js; keep the constants in sync):
a face with confidence >= 0.7, OR a body (pose confidence >= 0.7) with >= 8
keypoints at visibility >= 0.5 spanning >= 25% of the image height.
Stricter than PRODUCT_PLAN.md section 5, whose rule let 7/100 people-free
landscape photos through.

Usage:
    uv run sh-filter <image-folder> [--out people.csv] [--limit N]
"""

from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass
from pathlib import Path

import mediapipe as mp
from mediapipe.tasks import python as mp_tasks
from mediapipe.tasks.python import vision

FACE_MIN_CONFIDENCE = 0.7
KEYPOINT_MIN_VISIBILITY = 0.5
MIN_KEYPOINTS = 8
POSE_MIN_CONFIDENCE = 0.7
MIN_BODY_HEIGHT = 0.25

ML_ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ML_ROOT / "data" / "raw" / "mediapipe"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


@dataclass
class PersonResult:
    is_person: bool
    faces: int
    keypoints: int


class PeopleDetector:
    """Face + pose landmarkers in IMAGE mode, configured like the web app."""

    def __init__(self, model_dir: Path = MODEL_DIR):
        self.face = vision.FaceLandmarker.create_from_options(
            vision.FaceLandmarkerOptions(
                base_options=mp_tasks.BaseOptions(model_asset_path=str(model_dir / "face_landmarker.task")),
                running_mode=vision.RunningMode.IMAGE,
                num_faces=1,
                min_face_detection_confidence=FACE_MIN_CONFIDENCE,
                min_face_presence_confidence=FACE_MIN_CONFIDENCE,
            )
        )
        self.pose = vision.PoseLandmarker.create_from_options(
            vision.PoseLandmarkerOptions(
                base_options=mp_tasks.BaseOptions(
                    model_asset_path=str(model_dir / "pose_landmarker_lite.task")
                ),
                running_mode=vision.RunningMode.IMAGE,
                num_poses=1,
                min_pose_detection_confidence=POSE_MIN_CONFIDENCE,
                min_pose_presence_confidence=POSE_MIN_CONFIDENCE,
            )
        )

    def check(self, image: mp.Image) -> PersonResult:
        faces = len(self.face.detect(image).face_landmarks)
        poses = self.pose.detect(image).pose_landmarks
        visible = []
        if poses:
            visible = [
                p
                for p in poses[0]
                if (p.visibility or 0) >= KEYPOINT_MIN_VISIBILITY and 0 <= p.x <= 1 and 0 <= p.y <= 1
            ]
        height = (max(p.y for p in visible) - min(p.y for p in visible)) if visible else 0.0
        body = len(visible) >= MIN_KEYPOINTS and height >= MIN_BODY_HEIGHT
        return PersonResult(faces > 0 or body, faces, len(visible))

    def check_file(self, path: Path) -> PersonResult:
        return self.check(mp.Image.create_from_file(str(path)))

    def close(self) -> None:
        self.face.close()
        self.pose.close()


def main() -> None:
    ap = argparse.ArgumentParser(description="Mark which images contain a person.")
    ap.add_argument("folder", type=Path)
    ap.add_argument("--out", type=Path, default=Path("people.csv"))
    ap.add_argument("--limit", type=int, default=None)
    args = ap.parse_args()

    files = sorted(p for p in args.folder.rglob("*") if p.suffix.lower() in IMAGE_EXTS)[: args.limit]
    det = PeopleDetector()
    kept = 0
    with args.out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["path", "is_person", "faces", "keypoints"])
        for i, path in enumerate(files, 1):
            try:
                r = det.check_file(path)
            except (OSError, RuntimeError, ValueError) as err:  # unreadable image: skip it
                print(f"skip {path}: {err}")
                continue
            kept += r.is_person
            w.writerow([path, int(r.is_person), r.faces, r.keypoints])
            if i % 500 == 0:
                print(f"{i}/{len(files)} checked, {kept} with people")
    det.close()
    print(f"done: {kept}/{len(files)} images contain a person -> {args.out}")


if __name__ == "__main__":
    main()
