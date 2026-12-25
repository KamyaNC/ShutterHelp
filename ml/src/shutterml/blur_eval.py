"""Evals E18 to E20 for the frame quality model, old model against new, and the only way to ship one.

    cd ml && uv run python -m shutterml.blur_eval                 # the model the app ships now
    cd ml && uv run python -m shutterml.blur_eval --candidate candidate [--ship]

The baseline is runs/blur_quality/previous/quality-model.json. Needs the cache that sh-train-blur builds.
"""

import argparse
import json
import random
import shutil
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np

from shutterml import blur_quality as bq

PREVIOUS = bq.OUT / "previous"
LIB = bq.ROOT.parent / "src" / "lib"
PORTRAITS = 300


def predict(model, p, x):
    """Run an exported model file (any version) in PyTorch: exactly the weights the browser gets."""
    import torch
    from torch.nn import functional as F

    device = "mps" if torch.backends.mps.is_available() else "cpu"

    def t(values, *shape):
        return torch.tensor(values, dtype=torch.float32, device=device).reshape(*shape)

    ch = model["channels"]
    convs = [
        (t(c["w"], ch[i + 1], ch[i], 3, 3), t(c["b"], ch[i + 1])) for i, c in enumerate(model["convs"])
    ]
    n_in = len(model["fc1"]["w"]) // model["hidden"]
    fc1 = (t(model["fc1"]["w"], model["hidden"], n_in), t(model["fc1"]["b"], -1))
    fc2 = (t(model["fc2"]["w"], len(model["classes"]), model["hidden"]), t(model["fc2"]["b"], -1))
    z = ((x - np.array(model["mean"])) / np.array(model["std"])).astype(np.float32)
    out = []
    for s in range(0, len(p), 512):
        h = bq.add_inputs(bq.patch_tensor(p[s : s + 512], device), ch[0])
        for w, b in convs:
            h = F.relu(F.conv2d(h, w, b, stride=2, padding=1))
        pooled = [h.mean(dim=(2, 3))] + ([h.amax(dim=(2, 3))] if model["version"] >= 3 else [])
        h = torch.cat([*pooled, torch.from_numpy(z[s : s + 512]).to(device)], 1)
        out.append(torch.softmax(F.linear(F.relu(F.linear(h, *fc1)), *fc2), 1).cpu().numpy())
    return np.concatenate(out)


# --- E20: real portraits, never used in training ---


def independent_blur(work, kind, rng):
    """Shake and defocus made in another way than the training recipe, in linear light."""
    lin = (work.astype(np.float32) / 255) ** 2.2
    size = (lin.shape[1], lin.shape[0])
    if kind == "motion":
        length, a = rng.uniform(10, 34), rng.uniform(0, 2 * np.pi)
        bend, turn = rng.uniform(-0.25, 0.25) * length, rng.uniform(-1.5, 1.5)
        d = np.array([np.cos(a), np.sin(a)])
        total = np.zeros_like(lin)
        for s in np.linspace(-0.5, 0.5, 33):
            shift = d * length * s + np.array([-d[1], d[0]]) * bend * (4 * s * s - 1 / 3)
            m = cv2.getRotationMatrix2D((size[0] / 2, size[1] / 2), turn * s, 1.0)
            m[:, 2] += shift
            total += cv2.warpAffine(lin, m, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        lin = total / 33
    else:
        r, start = rng.uniform(3.8, 9.5), rng.uniform(0, np.pi / 3)
        n = int(np.ceil(r)) * 2 + 1
        yy, xx = (np.mgrid[: n * 4, : n * 4] + 0.5) / 4 - n / 2
        inside = np.ones_like(xx, bool)
        for k in range(6):  # a six-blade aperture
            t = start + k * np.pi / 3
            inside &= xx * np.cos(t) + yy * np.sin(t) <= r * 0.93
        kernel = cv2.resize(inside.astype(np.float32), (n, n), interpolation=cv2.INTER_AREA)
        lin = cv2.filter2D(lin, -1, kernel / kernel.sum(), borderType=cv2.BORDER_REFLECT)
    return 255 * np.clip(lin, 0, 1) ** (1 / 2.2)


def find_portraits(want=PORTRAITS):
    """Unsplash photos with exactly one face, large enough that the app's crop is not upscaled."""
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    cache = bq.CACHE / f"portraits_{want}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    detector = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(bq.RAW / "mediapipe" / "face_landmarker.task")),
            num_faces=3,
        )
    )
    files = sorted((bq.RAW / "unsplash_lite" / "images_640").glob("*.jpg"))
    random.Random(20).shuffle(files)
    found = []
    for f in files:
        img = cv2.imread(str(f))
        if img is None:
            continue
        h, w = img.shape[:2]
        faces = detector.detect(
            mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        ).face_landmarks
        if len(faces) != 1:
            continue
        pts = faces[0]
        xs = [q.x for q in pts]
        # The face box of src/lib/features.js, then the crop of qualityRegion() in src/lib/capture.js.
        box_x, box_w, box_y, box_h = min(xs), max(xs) - min(xs), pts[10].y, pts[152].y - pts[10].y
        side = min(w, h, max(box_w * w, box_h * h) * 1.15)
        if side < bq.CROP:
            continue
        cx, cy = (box_x + box_w / 2) * w, (box_y + box_h / 2) * h
        sx = round(max(0, min(w - side, cx - side / 2)))
        sy = round(max(0, min(h - side, cy - side / 2)))
        found.append([f.name, sx, sy, round(side)])
        if len(found) == want:
            break
    cache.write_text(json.dumps(found))
    return found


def portrait_set():
    rows = {}
    for i, (name, sx, sy, side) in enumerate(find_portraits()):
        img = cv2.imread(str(bq.RAW / "unsplash_lite" / "images_640" / name))[..., ::-1]
        region = img[sy : sy + side, sx : sx + side].copy()
        rng = np.random.default_rng(2000 + i)
        work = cv2.resize(region, (bq.WORK, bq.WORK), interpolation=cv2.INTER_CUBIC)
        crops = {"clean": cv2.resize(region, (bq.CROP, bq.CROP), interpolation=cv2.INTER_AREA)}
        for label in bq.CLASSES[1:]:
            crops[label] = bq.degrade(work, label, rng)
        for label in ("motion", "defocus"):
            crop = bq.phone_noise(bq.to_crop(independent_blur(work, label, rng)), rng, rng.uniform(0, 3))
            crops[f"{label}_indep"] = bq.jpeg(crop, rng)
        for k, c in crops.items():
            rows.setdefault(k, []).append((bq.features(c), bq.patch_of(c), c))
    return rows


def portrait_scores(model, rows, threshold):
    out = {}
    for k, v in rows.items():
        prob = predict(model, np.array([r[1] for r in v]), np.array([r[0] for r in v]))
        best, conf = prob.argmax(1), prob.max(1)
        warned = (best != 0) & (conf >= threshold)
        cls = bq.CLASSES.index(k.split("_")[0]) if k != "clean" else 0
        row = {"warned_at_threshold": round(float(warned.mean()), 4)}
        if k == "clean":
            row["warned_blurry_at_threshold"] = round(float((warned & np.isin(best, (1, 2))).mean()), 4)
        else:
            row["recall"] = round(float((best == cls).mean()), 4)
        if cls in (1, 2):
            row["blurry_caught"] = round(float((prob[:, 1] + prob[:, 2] >= 0.5).mean()), 4)
        out[k] = row
    return out


# --- JavaScript: parity and speed ---

NODE = """
import { readFileSync } from 'node:fs';
const q = await import(process.argv[2]);
const model = JSON.parse(readFileSync(process.argv[3]));
const cases = JSON.parse(readFileSync(process.argv[4]));
const images = cases.map((c) => {
  const data = new Uint8ClampedArray(c.w * c.h * 4).fill(255);
  for (let i = 0; i < c.w * c.h; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = c.rgb[i * 3 + k];
  return { data, width: c.w, height: c.h };
});
const probs = images.map((im) => Array.from(q.predictQuality(model, q.qualityFeatures(im), q.centerPatch(im, model.patch))));
for (let i = 0; i < 60; i++) q.assessQuality(model, images[i % images.length]);
const ms = [];
for (let i = 0; i < 200; i++) {
  const t = performance.now();
  q.assessQuality(model, images[i % images.length]);
  ms.push(performance.now() - t);
}
ms.sort((a, b) => a - b);
console.log(JSON.stringify({ probs, median: ms[100], p95: ms[190] }));
"""


def in_node(model_path, crops):
    with tempfile.TemporaryDirectory() as d:
        script, cases = Path(d) / "run.mjs", Path(d) / "cases.json"
        script.write_text(NODE)
        cases.write_text(
            json.dumps([{"w": c.shape[1], "h": c.shape[0], "rgb": c.ravel().tolist()} for c in crops])
        )
        cmd = ["node", str(script), (LIB / "quality.js").as_uri(), str(model_path), str(cases)]
        return json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True).stdout)


def main():
    ap = argparse.ArgumentParser(description="Evals E18-E20 of the frame quality model")
    ap.add_argument("--candidate", help="folder under runs/blur_quality; default: the model in src/lib")
    ap.add_argument("--ship", action="store_true", help="copy the candidate into src/lib if it passes")
    ap.add_argument("--fairface", type=int, default=16000)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    cv2.setNumThreads(4)

    path = bq.OUT / a.candidate / "model.json" if a.candidate else LIB / "quality-model.json"
    model = json.loads(path.read_text())
    old = json.loads((PREVIOUS / "quality-model.json").read_text())
    base = np.load(bq.CACHE / f"base_{a.fairface}_{a.seed}.npz")
    test = base["split"] == 2
    p, x, y = base["p"][test], base["x"][test], base["y"][test]

    new18, old18 = bq.report(predict(model, p, x), y), bq.report(predict(old, p, x), y)

    def heads(r):
        return {
            "accuracy": r["accuracy"],
            "blurry_caught": r["blurry_vs_sharp"]["blurry_caught"],
            "sharp_false_alarm": r["sharp_false_alarm_at_threshold"],
            "degraded_caught": r["degraded_caught_at_threshold"],
            **{f"{c}_recall": r["recall"][c] for c in bq.CLASSES},
        }

    n, o = heads(new18), heads(old18)
    e18_pass = (
        n["accuracy"] > 0.860
        and n["blurry_caught"] >= 0.899
        and n["sharp_false_alarm"] <= 0.044
        and n["motion_recall"] > 0.714
    )
    no_worse = (
        all(n[k] >= o[k] for k in ("accuracy", "blurry_caught", "motion_recall", "defocus_recall"))
        and n["sharp_false_alarm"] <= o["sharp_false_alarm"]
        and all(n[k] >= o[k] - 0.005 for k in ("haze_recall", "noise_recall"))
    )

    rows = portrait_set()
    new20, old20 = portrait_scores(model, rows, 0.6), portrait_scores(old, rows, 0.6)
    blur_sets = ("motion", "defocus", "motion_indep", "defocus_indep")

    def caught(s):
        return round(float(np.mean([s[k]["blurry_caught"] for k in blur_sets])), 4)

    e20 = {"clean_warned": new20["clean"]["warned_at_threshold"], "blurry_caught": caught(new20), "sets": new20}
    e20_old = {"clean_warned": old20["clean"]["warned_at_threshold"], "blurry_caught": caught(old20), "sets": old20}
    e20_pass = e20["clean_warned"] <= e20_old["clean_warned"] and e20["blurry_caught"] >= e20_old["blurry_caught"]

    crops = [rows[k][i][2] for k in rows for i in range(4)]
    js = in_node(path, crops)
    py = predict(model, np.array([bq.patch_of(c) for c in crops]), np.array([bq.features(c) for c in crops]))
    gap = float(np.abs(np.array(js["probs"]) - py).max())
    size = path.stat().st_size
    js_old = in_node(PREVIOUS / "quality-model.json", crops)

    results = [
        {"id": "E18", "pass": bool(e18_pass), "measured": n, "baseline": o, "test_images": int(test.sum()),
         "no_headline_worse": bool(no_worse)},
        {"id": "E19", "pass": bool(gap <= 0.002), "measured": {"max_difference": gap, "crops": len(crops),
         "js_ms_median": js["median"], "js_ms_p95": js["p95"], "model_bytes": size},
         "baseline": {"js_ms_median": js_old["median"], "js_ms_p95": js_old["p95"],
         "model_bytes": (PREVIOUS / "quality-model.json").stat().st_size}},
        {"id": "E20", "pass": bool(e20_pass), "measured": e20, "baseline": e20_old,
         "portraits": len(rows["clean"])},
    ]
    out = (bq.OUT / a.candidate if a.candidate else bq.OUT) / "eval_e18_e20.json"
    out.write_text(json.dumps(results, indent=2))
    print(json.dumps(results, indent=1))

    good = e18_pass and no_worse and e20_pass and gap <= 0.002 and js["median"] < 12 and size < 900_000
    print(f"verdict: {'SHIP' if good else 'KEEP OLD'}")
    if a.ship and a.candidate and good:
        shutil.copy(path, LIB / "quality-model.json")
        shutil.copy(bq.OUT / a.candidate / "fixture.json", LIB / "quality-fixture.json")
        shutil.copy(out, bq.OUT / "eval_e18_e20.json")
        shutil.copy(bq.OUT / a.candidate / "summary.json", bq.OUT / "summary.json")
        shutil.copy(path, bq.OUT / "model.json")
        shutil.copy(bq.OUT / a.candidate / "fixture.json", bq.OUT / "fixture.json")
        print("shipped to src/lib")


if __name__ == "__main__":
    main()
