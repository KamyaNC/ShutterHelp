"""Face-exposure fairness check on FairFace.

Measures skin brightness exactly like the app's face meter (src/lib/analyze.js
skinBox + measureRegion, Rec.709 luma on sRGB values) for each FairFace race
group, so "face too dark / too bright" limits never push one skin tone to look
like another.

Usage:
    uv run sh-skin-exposure [--per-group 150]
"""

from __future__ import annotations

import argparse
import io
import json
import random
import zipfile
from pathlib import Path

import mediapipe as mp
import numpy as np
import pandas as pd
from mediapipe.tasks import python as mp_tasks
from mediapipe.tasks.python import vision
from PIL import Image

from shutterml.people import FACE_MIN_CONFIDENCE, MODEL_DIR

ML_ROOT = Path(__file__).resolve().parents[2]
FF = ML_ROOT / "data" / "raw" / "fairface"
EYES = [33, 133, 362, 263]


def skin_mean(rgb: np.ndarray, lm) -> float | None:
    h, w, _ = rgb.shape
    xs = [p.x for p in lm]
    eyes_y = float(np.mean([lm[i].y for i in EYES]))
    chin_y = lm[152].y
    bx, bw = min(xs), max(xs) - min(xs)
    x0, x1 = bx + 0.22 * bw, bx + 0.78 * bw
    y0, y1 = eyes_y, eyes_y + 0.8 * (chin_y - eyes_y)
    region = rgb[max(0, int(y0 * h)) : int(np.ceil(y1 * h)), max(0, int(x0 * w)) : int(np.ceil(x1 * w))]
    if region.size == 0:
        return None
    luma = 0.2126 * region[..., 0] + 0.7152 * region[..., 1] + 0.0722 * region[..., 2]
    return float(np.minimum(luma, 255).mean() / 255)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-group", type=int, default=150)
    ap.add_argument("--out", type=Path, default=ML_ROOT / "data" / "derived" / "skin_exposure.json")
    args = ap.parse_args()
    labels = pd.read_csv(FF / "fairface-labels-val.csv")
    random.seed(0)
    det = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(
            base_options=mp_tasks.BaseOptions(model_asset_path=str(MODEL_DIR / "face_landmarker.task")),
            running_mode=vision.RunningMode.IMAGE,
            num_faces=1,
            min_face_detection_confidence=FACE_MIN_CONFIDENCE,
            min_face_presence_confidence=FACE_MIN_CONFIDENCE,
        )
    )
    zf = zipfile.ZipFile(FF / "fairface-img-margin025-trainval.zip")
    out = {}
    for race, g in labels.groupby("race"):
        vals = []
        for name in g["file"].sample(min(args.per_group, len(g)), random_state=0):
            rgb = np.asarray(Image.open(io.BytesIO(zf.read(name))).convert("RGB"))
            res = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
            if res.face_landmarks:
                m = skin_mean(rgb.astype(np.float32), res.face_landmarks[0])
                if m is not None:
                    vals.append(m)
        s = pd.Series(vals)
        out[race] = {
            "n": len(s),
            **{f"p{q}": round(float(s.quantile(q / 100)), 3) for q in (5, 10, 25, 50, 75, 90, 95)},
        }
        print(race, out[race], flush=True)
    args.out.write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
