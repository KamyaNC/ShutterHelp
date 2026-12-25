"""Sharp real portraits for training and tuning the blur model, from Unsplash Lite (its terms allow
model training; the photos are never redistributed).

Held out, never touched: every E20 portrait, every other photo by the same photographers, and every
near-duplicate (perceptual hash). The rest is split by photographer into training and validation.

    cd ml && uv run python -m shutterml.blur_portraits
"""

import csv
import hashlib
import io
import json
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

from shutterml import blur_quality as bq

ARCHIVE = bq.RAW / "unsplash_lite" / "unsplash-research-dataset-lite-latest.zip"
SMALL = bq.RAW / "unsplash_lite" / "images_640"
BIG = bq.RAW / "unsplash_lite" / "people_1600"
LIST = bq.CACHE / "portraits_train.json"
WIDTH = 1600
SMALLEST = 112  # px of the app's face crop; FairFace faces are enlarged from 123 to 180 px
NEAR = 8  # perceptual hashes this close (of 64 bits) count as the same picture


def phash(path):
    g = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    d = cv2.dct(cv2.resize(g, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32))[:8, :8].ravel()
    return np.packbits(d > np.median(d[1:]))


def distance(a, b):
    return int(np.unpackbits(a ^ b).sum())


def fetch(job):
    pid, url = job
    target = BIG / f"{pid}.jpg"
    if target.exists():
        return True
    if not url.startswith("https://images.unsplash.com/"):
        return False
    req = urllib.request.Request(f"{url}?w={WIDTH}&q=90&fm=jpg&fit=max", headers={"User-Agent": "dataset-fetch"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            target.write_bytes(r.read())
    except OSError:
        return False
    return True


def main():
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    BIG.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(ARCHIVE).open("photos.tsv000") as f:
        rows = csv.DictReader(io.TextIOWrapper(f, "utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)
        meta = {r["photo_id"]: (r["photo_image_url"], r["photographer_username"]) for r in rows}
    held = {row[0][: -len(".jpg")] for row in json.loads((bq.CACHE / "portraits_300.json").read_text())}
    held_people = {meta[i][1] for i in held}
    held_hashes = [phash(SMALL / f"{i}.jpg") for i in sorted(held)]
    with (bq.ROOT / "data" / "derived" / "framing_features.csv").open() as f:
        people = sorted(r["photo_id"] for r in csv.DictReader(f))
    allowed = [i for i in people if i not in held and meta[i][1] not in held_people]
    with ThreadPoolExecutor(8) as pool:
        got = [i for i, ok in zip(allowed, pool.map(fetch, [(i, meta[i][0]) for i in allowed])) if ok]
    def nearest(pid):
        mine = phash(SMALL / f"{pid}.jpg")
        return min(distance(mine, h) for h in held_hashes)

    apart = {i: nearest(i) for i in got}
    near = [i for i in got if apart[i] <= NEAR]
    got = [i for i in got if apart[i] > NEAR]
    closest = min(apart[i] for i in got)

    detector = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(bq.RAW / "mediapipe" / "face_landmarker.task")),
            num_faces=6,
        )
    )
    faces = []
    for pid in got:
        img = cv2.imread(str(BIG / f"{pid}.jpg"))
        if img is None:
            continue
        h, w = img.shape[:2]
        seen = []
        # The whole photo, then overlapping parts of it: the detector misses faces that are small in the frame.
        tiles = [(0, 0, 1.0)] + [(ox, oy, 0.6) for ox in (0, 0.4) for oy in (0, 0.4)]
        tiles += [(ox, oy, 0.4) for ox in (0, 0.3, 0.6) for oy in (0, 0.3, 0.6)]
        for ox, oy, share in tiles:
            x0, y0 = int(ox * w), int(oy * h)
            part = img[y0 : y0 + int(share * h), x0 : x0 + int(share * w)]
            ph, pw = part.shape[:2]
            rgb = np.ascontiguousarray(part[..., ::-1])
            for pts in detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).face_landmarks:
                xs = [q.x * pw + x0 for q in pts]
                top, chin = pts[10].y * ph + y0, pts[152].y * ph + y0
                # Same crop as the app (and as the held-out portraits).
                side = min(w, h, max(max(xs) - min(xs), chin - top) * 1.15)
                cx, cy = (min(xs) + max(xs)) / 2, (top + chin) / 2
                if side < SMALLEST or any(np.hypot(cx - a, cy - b) < 0.5 * max(side, c) for a, b, c in seen):
                    continue
                seen.append((cx, cy, side))
        for cx, cy, side in seen:
            sx = round(max(0, min(w - side, cx - side / 2)))
            sy = round(max(0, min(h - side, cy - side / 2)))
            val = hashlib.sha256(meta[pid][1].encode()).digest()[0] % 3 == 0
            faces.append({"id": pid, "box": [sx, sy, round(side)], "val": val})
    proof = {
        "held_out_photos": len(held),
        "held_out_photographers": len(held_people),
        "people_photos": len(people),
        "downloaded": len(got),
        "near_duplicates_removed": len(near),
        "closest_hash_distance_to_held_out": closest,
        "shared_ids": len(held & {f["id"] for f in faces}),
        "shared_photographers": len(held_people & {meta[f["id"]][1] for f in faces}),
        "faces_train": sum(not f["val"] for f in faces),
        "faces_val": sum(f["val"] for f in faces),
        "held_out_id_hash": hashlib.sha256("\n".join(sorted(held)).encode()).hexdigest()[:16],
    }
    LIST.write_text(json.dumps({"proof": proof, "faces": faces}))
    print(json.dumps(proof, indent=1))


if __name__ == "__main__":
    main()
