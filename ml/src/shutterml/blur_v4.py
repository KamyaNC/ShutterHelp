"""Fourth training round of the frame quality model: more kinds of blur and real portraits.

Same network, input and output as version 3 (blur_quality.py). The 6,665 test images and the E20
portraits are never read here. Tuning uses its own validation sets with differently made blur:
FairFace photos no earlier step used, and Unsplash portraits of photographers that are not held out.

    cd ml && uv run python -m shutterml.blur_portraits            # once: the portrait list
    cd ml && uv run python -m shutterml.blur_v4 build             # once: training and validation sets
    cd ml && uv run python -m shutterml.blur_v4 train --name candidate_v4
"""

import argparse
import json
import time
from concurrent.futures import ProcessPoolExecutor

import cv2
import numpy as np

from shutterml import blur_portraits as bp
from shutterml import blur_quality as bq

CACHE = bq.CACHE
SEED = 7
USED = 88000  # FairFace names taken by the baseline set (16,000) and the version 3 pool (72,000)


# --- damage used for training ---


def aperture(rng, r, shape):
    """A lens spot of radius r, drawn 4 times larger and averaged down."""
    n = int(np.ceil(r * 1.15)) * 2 + 1
    yy, xx = (np.mgrid[: n * 4, : n * 4] + 0.5) / 4 - n / 2
    squeeze, turn = rng.uniform(0.85, 1.0), rng.uniform(0, np.pi)
    u = xx * np.cos(turn) + yy * np.sin(turn)
    v = (yy * np.cos(turn) - xx * np.sin(turn)) / squeeze
    d = np.hypot(u, v)
    if shape == "polygon":
        blades, start = int(rng.integers(5, 10)), rng.uniform(0, 2 * np.pi)
        k = np.ones_like(d, bool)
        round_off = rng.uniform(0, 0.5)
        for i in range(blades):
            t = start + i * 2 * np.pi / blades
            k &= u * np.cos(t) + v * np.sin(t) <= r * (np.cos(np.pi / blades) + round_off * 0.15)
        k = (k & (d <= r)).astype(np.float32)
    elif shape == "ring":
        inner = rng.uniform(0.4, 0.75)
        k = np.where(d <= r, np.where(d < r * inner, rng.uniform(0.3, 0.8), 1.0), 0).astype(np.float32)
    elif shape == "cateye":
        off = rng.uniform(0.15, 0.5) * r
        k = ((np.hypot(u - off / 2, v) <= r) & (np.hypot(u + off / 2, v) <= r)).astype(np.float32)
    elif shape == "gauss":
        k = np.exp(-(d**2) / (2 * (r * rng.uniform(0.42, 0.6)) ** 2)).astype(np.float32)
    else:
        k = (d <= r).astype(np.float32)
    k = cv2.resize(k.astype(np.float32), (n, n), interpolation=cv2.INTER_AREA)
    return k / k.sum()


def path_kernel(points, weights):
    """Kernel from a camera path: each point spreads its time over the 4 pixels around it."""
    points = points - (points * weights[:, None]).sum(0) / weights.sum()
    half = int(np.ceil(np.abs(points).max())) + 2
    k = np.zeros((2 * half + 1, 2 * half + 1), np.float32)
    q = points + half
    low = np.floor(q).astype(int)
    f = q - low
    for dx in (0, 1):
        for dy in (0, 1):
            w = weights * np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1])
            np.add.at(k, (low[:, 1] + dy, low[:, 0] + dx), w.astype(np.float32))
    return k / k.sum()


def motion_path(rng, length):
    n = 96
    t = np.linspace(0, 1, n)
    a = rng.uniform(0, 2 * np.pi)
    d = np.array([np.cos(a), np.sin(a)])
    side = np.array([-d[1], d[0]])
    kind = rng.integers(0, 4)
    if kind == 0:  # straight
        pts = d * (t * length)[:, None]
    elif kind == 1:  # one bend or an S
        bend, s = rng.uniform(-0.35, 0.35), rng.uniform(-0.15, 0.15)
        pts = d * (t * length)[:, None] + side * (length * (bend * 4 * t * (1 - t) + s * np.sin(2 * np.pi * t)))[:, None]
    else:  # hand tremor: a direction that wanders
        heading = a + np.cumsum(rng.normal(scale=rng.uniform(0.04, 0.22), size=n))
        pts = np.cumsum(np.stack([np.cos(heading), np.sin(heading)], 1), 0) * length / n
    speed = np.exp(rng.uniform(0, 0.8) * np.sin(2 * np.pi * (rng.uniform(0.3, 1.8) * t + rng.random())))
    if rng.random() < 0.25:  # mostly still, then a weak tail (or the other way round)
        cut = int(n * rng.uniform(0.25, 0.55))
        speed[cut:] *= rng.uniform(0.15, 0.55)
        if rng.random() < 0.5:
            speed = speed[::-1].copy()
    return path_kernel(pts, speed)


def filt(img, k):
    return cv2.filter2D(img, -1, k, borderType=cv2.BORDER_REFLECT)


def rotate_blur(img, degrees):
    size = (img.shape[1], img.shape[0])
    c = (size[0] / 2 + size[0] * 0.3, size[1] / 2 + size[1] * 0.3)
    total = 0
    for s in np.linspace(-0.5, 0.5, 9):
        m = cv2.getRotationMatrix2D(c, degrees * s, 1.0)
        total = total + cv2.warpAffine(img, m, size, borderMode=cv2.BORDER_REFLECT)
    return total / 9


def finish(img, rng):
    """What the phone does after the blur: smaller size, noise, sharpening, JPEG."""
    crop = bq.to_crop(img.astype(np.float32))
    if rng.random() < 0.2:
        s = rng.uniform(0.6, 0.95)
        small = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        crop = cv2.resize(small, (crop.shape[1], crop.shape[0]), interpolation=cv2.INTER_LINEAR)
    crop = bq.phone_noise(crop, rng, rng.uniform(0, 4)).astype(np.float32)
    if rng.random() < 0.3:
        crop = crop + rng.uniform(0.3, 1.2) * (crop - cv2.GaussianBlur(crop, (0, 0), rng.uniform(0.6, 1.4)))
    _, buf = cv2.imencode(
        ".jpg", np.clip(crop[..., ::-1], 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, int(rng.integers(62, 97))]
    )
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)[..., ::-1]


def damage(work, label, rng):
    """Training damage. A quarter of the blur stays the version 3 recipe."""
    if label in ("haze", "noise"):
        return bq.degrade_train(work, label, rng)
    if label != "sharp" and rng.random() < 0.25:
        return bq.degrade_train(work, label, rng)
    img = bq.relight(work, rng).astype(np.float32)
    if label == "sharp":
        if rng.random() < 0.4:
            img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.3, 0.75))
        return finish(img, rng)
    gamma = 1.0 if rng.random() < 0.25 else rng.uniform(1.8, 2.4)
    lin = (img / 255) ** gamma
    if rng.random() < 0.3:  # bright spots are brighter than the photo could store
        lin = lin * (1 + rng.uniform(0.5, 3) * np.clip((lin - 0.75) / 0.25, 0, 1))
    lin = lin.astype(np.float32)
    mixed = rng.random() < 0.15
    if label == "defocus":
        r = rng.uniform(3.0, 10.5)
        shape = rng.choice(["disc", "polygon", "gauss", "ring", "cateye"], p=[0.3, 0.3, 0.15, 0.13, 0.12])
        lin = filt(lin, aperture(rng, r, shape))
        if mixed:  # a little shake on top: still mostly out of focus
            lin = filt(lin, motion_path(rng, rng.uniform(1.5, 0.8 * r)))
    else:
        length = rng.uniform(9, 36)
        if rng.random() < 0.12:
            lin = rotate_blur(lin, rng.uniform(2, 7))
            lin = filt(lin, motion_path(rng, rng.uniform(5, 16)))
        else:
            lin = filt(lin, motion_path(rng, length))
        if mixed:  # a little out of focus on top: still mostly shake
            lin = filt(lin, aperture(rng, rng.uniform(0.6, max(0.8, 0.13 * length)), "disc"))
    return finish(255 * np.clip(lin, 0, 1) ** (1 / gamma), rng)


# --- damage used only for validation: built another way than the training damage ---


def val_damage(work, label, rng):
    if label not in ("motion", "defocus"):
        return bq.degrade(work, label, rng)
    gamma = rng.uniform(2.0, 2.4)
    lin = ((work.astype(np.float32) / 255) ** gamma).astype(np.float32)
    h, w = lin.shape[:2]
    if label == "defocus":
        r = rng.uniform(3.8, 9.5)
        kind = rng.integers(0, 3)
        canvas = np.zeros((256, 256), np.uint8)
        scale = 100 / r
        if kind == 0:  # 5 to 8 blades
            t = rng.uniform(0, 6.3) + np.arange(int(rng.integers(5, 9)))
            sides = len(t)
            t = t[0] + np.arange(sides) * 2 * np.pi / sides
            cv2.fillPoly(canvas, [np.int32(128 + 104 * np.stack([np.cos(t), np.sin(t)], 1))], 255)
        else:
            axes = (100, int(100 * rng.uniform(0.82, 1.0)))
            cv2.ellipse(canvas, (128, 128), axes, rng.uniform(0, 180), 0, 360, 255, -1)
            if kind == 2:
                cv2.circle(canvas, (128, 128), int(100 * rng.uniform(0.4, 0.65)), int(rng.uniform(90, 190)), -1)
        side = max(3, round(256 / scale) | 1)
        k = cv2.resize(canvas.astype(np.float32), (side, side), interpolation=cv2.INTER_AREA)
        lin = filt(lin, k / k.sum())
    else:
        length, a = rng.uniform(10, 34), rng.uniform(0, 2 * np.pi)
        d = np.array([np.cos(a), np.sin(a)])
        n = np.array([-d[1], d[0]])
        p = [np.zeros(2), d * 0.33 + n * rng.uniform(-0.3, 0.3), d * 0.66 + n * rng.uniform(-0.3, 0.3), d]
        u = np.linspace(0, 1, 48) ** rng.uniform(0.7, 1.5)
        path = sum(
            c * (u**i * (1 - u) ** (3 - i))[:, None] * p[i] for i, c in enumerate((1, 3, 3, 1))
        ) * length
        total = np.zeros_like(lin)
        for q in path - path.mean(0):
            m = np.float32([[1, 0, q[0]], [0, 1, q[1]]])
            total += cv2.warpAffine(lin, m, (w, h), borderMode=cv2.BORDER_REFLECT)
        lin = total / len(path)
    crop = bq.phone_noise(bq.to_crop(255 * np.clip(lin, 0, 1) ** (1 / gamma)), rng, rng.uniform(0, 3))
    return bq.jpeg(crop, rng)


# --- sets ---


def sample(work, fn, rng, variants):
    rows = []
    for _ in range(variants):
        for i, c in enumerate(bq.CLASSES):
            crop = fn(work, c, rng)
            rows.append((i, bq.features(crop), bq.patch_of(crop)))
    return rows


def fairface_job(args):
    ref, seed, cut, variants, val = args
    img = bq.read_source("fairface", ref)
    if img is None or min(img.shape[:2]) < 160:
        return None
    rng = np.random.default_rng(seed)
    if val:
        work = bq.face_crop(img, rng)
    else:  # also wider crops, which are enlarged less
        h, w = img.shape[:2]
        side = int(min(h, w) * rng.uniform(0.55, 1.0))
        x, y = int(rng.integers(0, w - side + 1)), int(rng.integers(0, h - side + 1))
        work = cv2.resize(img[y : y + side, x : x + side], (bq.WORK, bq.WORK), interpolation=cv2.INTER_AREA)
    if bq.features(bq.to_crop(work.astype(np.float32)))[1] < cut:
        return None
    return sample(work, val_damage if val else damage, rng, variants)


def portrait_job(args):
    face, seed, cut, variants, val = args
    img = cv2.imread(str(bp.BIG / f"{face['id']}.jpg"))
    if img is None:
        return None
    img = img[..., ::-1]
    sx, sy, side = face["box"]
    rng = np.random.default_rng(seed)

    def work_at(scale, dx, dy):
        h, w = img.shape[:2]
        s = int(min(w, h, max(bq.CROP, side * scale)))
        x = int(np.clip(sx + side / 2 + dx * side - s / 2, 0, w - s))
        y = int(np.clip(sy + side / 2 + dy * side - s / 2, 0, h - s))
        how = cv2.INTER_AREA if s >= bq.WORK else cv2.INTER_CUBIC
        return cv2.resize(img[y : y + s, x : x + s], (bq.WORK, bq.WORK), interpolation=how)

    # The same bar as FairFace: a face that is itself soft is not a "sharp" example.
    if bq.features(bq.to_crop(work_at(1, 0, 0).astype(np.float32)))[1] < cut:
        return None
    rows = []
    for _ in range(variants):
        if val:
            work = work_at(1, 0, 0)
        else:
            work = work_at(rng.uniform(0.85, 1.3), rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08))
        rows += sample(work, val_damage if val else damage, rng, 1)
    return rows


def collect(fn, jobs, name, most):
    """Fill arrays of the largest possible size as the photos come in: no second copy in memory."""
    if (CACHE / f"v4_{name}.npz").exists():
        return
    x = np.zeros((most, len(bq.FEATURES)), np.float32)
    p = np.zeros((most, bq.PATCH, bq.PATCH), np.uint8)
    y = np.zeros(most, np.int8)
    n, used, started = 0, 0, time.time()
    with ProcessPoolExecutor(bq.THREADS, initializer=cv2.setNumThreads, initargs=(1,)) as pool:
        for j, rows in enumerate(pool.map(fn, jobs, chunksize=4 if fn is portrait_job else 16)):
            if j % 5000 == 0:
                print(f"  {name} {j}/{len(jobs)}, {n} samples, {time.time() - started:.0f}s", flush=True)
            used += rows is not None
            for label, f, patch in rows or ():
                x[n], p[n], y[n] = f, patch, label
                n += 1
    np.savez(CACHE / f"v4_{name}.npz", x=x[:n], p=p[:n], y=y[:n])
    print(f"{name}: {used} photos, {n} samples, {time.time() - started:.0f}s", flush=True)


def sharpness_cut(names):
    values = []
    for i, ref in enumerate(names[:2000]):
        work = bq.face_crop(bq.read_source("fairface", ref), np.random.default_rng(SEED * 100003 + i))
        values.append(bq.features(bq.to_crop(work.astype(np.float32)))[1])
    return float(np.quantile(values, 0.5))


def build():
    names = [n for _, n in bq.load_sources(0, 10**6, SEED)]
    trained, spare = names[16000:USED], names[USED:]
    # The test and validation photos are the first 16,000 names: neither list below can hold one.
    assert not set(names[:16000]) & (set(trained) | set(spare))
    cut = sharpness_cut(names)
    faces = json.loads(bp.LIST.read_text())["faces"]
    train_faces = [f for f in faces if not f["val"]]
    val_faces = [f for f in faces if f["val"]]
    collect(fairface_job, [(r, 10**9 + i, cut, 1, True) for i, r in enumerate(spare[:3000])], "val_faces", 3000 * 5)
    collect(portrait_job, [(f, 2 * 10**9 + i, cut, 6, True) for i, f in enumerate(val_faces)], "val_portraits", len(val_faces) * 30)
    collect(portrait_job, [(f, 3 * 10**9 + i, cut, 40, False) for i, f in enumerate(train_faces)], "portraits", len(train_faces) * 200)
    collect(fairface_job, [(r, 4 * 10**9 + i, cut, 2, False) for i, r in enumerate(trained)], "pool", len(trained) * 10)


# --- training ---


def shifted(prob, bias):
    z = np.log(prob + 1e-9) + bias
    z = np.exp(z - z.max(1, keepdims=True))
    return z / z.sum(1, keepdims=True)


def measures(probs, ys, bias):
    r = {k: bq.report(shifted(probs[k], bias), ys[k]) for k in probs}
    base, port = r["base"], r["val_portraits"]
    clean = shifted(probs["val_portraits"], bias)[ys["val_portraits"] == 0]
    return {
        "accuracy": base["accuracy"],
        "blurry_caught": base["blurry_vs_sharp"]["blurry_caught"],
        "sharp_false_alarm": base["sharp_false_alarm_at_threshold"],
        "degraded_caught": base["degraded_caught_at_threshold"],
        "motion": base["recall"]["motion"],
        "defocus": base["recall"]["defocus"],
        "haze": base["recall"]["haze"],
        "defocus_named_portraits": port["recall"]["defocus"],
        "motion_named_portraits": port["recall"]["motion"],
        "defocus_named_faces": r["val_faces"]["recall"]["defocus"],
        "motion_named_faces": r["val_faces"]["recall"]["motion"],
        "blurry_caught_portraits": port["blurry_vs_sharp"]["blurry_caught"],
        "clean_warned_portraits": round(float(((clean.argmax(1) != 0) & (clean.max(1) >= 0.6)).mean()), 4),
    }


# The limits of E33 on the test-like validation set. Each is moved by about the gap between validation and
# test of the version 3 model (degraded caught is 0.005 lower on test), so that a pass here should hold.
FLOORS = {"accuracy": 0.943, "blurry_caught": 0.964, "degraded_caught": 0.932, "motion": 0.857, "defocus": 0.93, "haze": 0.965}
CEILINGS = {"sharp_false_alarm": 0.019}


def score(m):
    """Headline limits first (each shortfall costs heavily), then the right name for both kinds of blur."""
    short = sum(max(0, v - m[k]) for k, v in FLOORS.items()) + sum(max(0, m[k] - v) * 3 for k, v in CEILINGS.items())
    named = 0.5 * m["defocus_named_portraits"] + 0.2 * m["defocus_named_faces"]
    named += 0.2 * m["motion_named_portraits"] + 0.1 * m["motion_named_faces"]
    return named + 0.5 * m["blurry_caught_portraits"] - 0.5 * m["clean_warned_portraits"] - 8 * short


def best_bias(probs, ys):
    """A constant added to the sharp, motion and defocus outputs, chosen on validation only."""
    best = (-1e9, np.zeros(5))
    steps = np.arange(-1.0, 1.01, 0.2)
    for s in steps:
        for d in np.arange(-0.6, 1.41, 0.2):
            for mo in (-0.4, -0.2, 0.0, 0.2, 0.4):
                bias = np.array([s, mo, d, 0, 0])
                value = score(measures(probs, ys, bias)) - 0.005 * np.abs(bias).sum()
                if value > best[0]:
                    best = (value, bias)
    return best[1]


def load(name):
    return dict(np.load(CACHE / f"v4_{name}.npz"))


def train(a):
    import torch

    torch.manual_seed(a.seed)
    torch.set_num_threads(bq.THREADS)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    rng = np.random.default_rng(a.seed)
    channels = [int(c) for c in a.channels.split(",")]

    base = np.load(CACHE / f"base_16000_{SEED}.npz")
    split = base["split"]
    y_base = base["y"]
    sources = [(name, share, repeat) for name, share, repeat in
               (("pool", a.pool, 1), ("portraits", a.portraits, a.repeat), ("old", a.old, 1)) if share > 0]
    files = {n: CACHE / ("pool_72000_2_7.npz" if n == "old" else f"v4_{n}.npz") for n, _, _ in sources}
    picks = {}
    for name, share, _ in sources:
        count = len(np.load(files[name])["y"])
        picks[name] = np.sort(rng.choice(count, int(count * share), replace=False))
    total = int((split == 0).sum()) + sum(len(picks[n]) * r for n, _, r in sources)
    # One array of each kind, filled part by part, so that the photos are held in memory only once.
    x = np.zeros((total, len(bq.FEATURES)), np.float32)
    p = np.zeros((total, bq.PATCH, bq.PATCH), np.uint8)
    y = np.zeros(total, np.int64)
    val, n = {}, 0
    for key, dest in (("x", x), ("p", p), ("y", y)):
        part = base[key]
        dest[: int((split == 0).sum())] = part[split == 0]
        if key == "x":
            val_x = part[split == 1]
        elif key == "p":
            val_p = part[split == 1]
        del part
    val["base"] = (val_x, val_p, y_base[split == 1])
    n = int((split == 0).sum())
    for name, _, repeat in sources:
        d = np.load(files[name])
        pick = picks[name]
        for key, dest in (("x", x), ("p", p), ("y", y)):
            part = d[key]
            for r in range(repeat):
                at = n + r * len(pick)
                dest[at : at + len(pick)] = part[pick]
            del part
        n += repeat * len(pick)
    for name in ("val_faces", "val_portraits"):
        d = load(name)
        val[name] = (d["x"], d["p"], d["y"])
    mean = x.mean(0, dtype=np.float64)
    std = x.std(0, dtype=np.float64) + 1e-6
    z = ((x - mean) / std).astype(np.float32)
    del x
    ys = {k: v[2] for k, v in val.items()}
    zval = {k: ((v[0] - mean) / std).astype(np.float32) for k, v in val.items()}
    print(f"training samples {len(y)}, validation " + ", ".join(f"{k} {len(v)}" for k, v in ys.items()), flush=True)

    net = bq.make_net(channels, z.shape[1], a.hidden).to(device)
    if a.warm:
        start = torch.load(bq.OUT / a.warm / "net.pt", weights_only=False)
        net.load_state_dict(start["net"])
    batch = a.batch
    steps = len(y) // batch
    opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=a.epochs * steps, pct_start=0.15)
    weight = torch.tensor([1.0, 1.0, a.wdef, 1.0, 1.0], device=device)
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}
    done, best = 0, (-1e9, None, None)
    for epoch in range(a.epochs):
        net.train()
        order = rng.permutation(len(y))
        total = torch.zeros((), device=device)
        started = time.time()
        for s in range(steps):
            b = order[s * batch : (s + 1) * batch]
            t = bq.patch_tensor(p[b], device)
            flip = torch.from_numpy(rng.random((3, len(b))) < 0.5).to(device)[..., None, None, None]
            t = torch.where(flip[0], t.flip(3), t)
            t = torch.where(flip[1], t.flip(2), t)
            t = torch.where(flip[2], t.transpose(2, 3), t)
            out = net(t, torch.from_numpy(z[b]).to(device))
            loss = torch.nn.functional.cross_entropy(
                out, torch.from_numpy(y[b]).to(device), weight=weight, label_smoothing=0.04
            )
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            total += loss.detach()
            done += 1
            if done % 5 == 0:
                decay = min(0.995, done / (done + 40))
                with torch.no_grad():
                    for k, v in net.state_dict().items():
                        if v.is_floating_point():
                            ema[k].lerp_(v, 1 - decay)
        line = f"epoch {epoch + 1}/{a.epochs}: loss {float(total) / steps:.4f} {time.time() - started:.0f}s"
        if epoch >= a.epochs // 3:
            live = {k: v.detach().clone() for k, v in net.state_dict().items()}
            net.load_state_dict(ema)
            probs = {k: bq.net_predict(net, v[1], zval[k]) for k, v in val.items()}
            m = measures(probs, ys, np.zeros(5))
            value = score(m)
            if value > best[0]:
                best = (value, {k: v.detach().clone() for k, v in ema.items()}, epoch + 1)
            net.load_state_dict(live)
            line += f" score {value:.4f} " + " ".join(f"{k} {v:.3f}" for k, v in m.items())
        print(line, flush=True)

    net.load_state_dict(best[1])
    probs = {k: bq.net_predict(net, v[1], zval[k]) for k, v in val.items()}
    bias = best_bias(probs, ys)
    before, after = measures(probs, ys, np.zeros(5)), measures(probs, ys, bias)
    net = net.cpu()
    with torch.no_grad():
        net.fc2.bias += torch.tensor(bias, dtype=torch.float32)
    out = bq.OUT / a.name
    out.mkdir(parents=True, exist_ok=True)
    torch.save({"net": net.state_dict(), "mean": mean, "std": std, "channels": channels}, out / "net.pt")
    (out / "model.json").write_text(json.dumps(bq.export(net, mean, std, channels), separators=(",", ":")))
    (out / "fixture.json").write_text(json.dumps(bq.fixture_cases(net, mean, std)))
    summary = {
        "trained": time.strftime("%Y-%m-%d %H:%M"),
        "args": vars(a),
        "train_samples": len(y),
        "best_epoch": best[2],
        "bias_sharp_motion_defocus": bias.round(2).tolist()[:3],
        "validation_before_bias": before,
        "validation": after,
        "data": "FairFace (CC BY 4.0) and Unsplash Lite portraits (Unsplash Dataset Terms), synthetic damage",
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=1), flush=True)


def present():
    """The shipped model on the tuning sets, so that candidates have something to beat."""
    from shutterml import blur_eval as be

    model = json.loads((be.LIB / "quality-model.json").read_text())
    base = np.load(CACHE / f"base_16000_{SEED}.npz")
    k = base["split"] == 1
    sets = {"base": (base["x"][k], base["p"][k], base["y"][k])}
    for name in ("val_faces", "val_portraits"):
        d = load(name)
        sets[name] = (d["x"], d["p"], d["y"])
    probs = {n: be.predict(model, p, x) for n, (x, p, _) in sets.items()}
    m = measures(probs, {n: s[2] for n, s in sets.items()}, np.zeros(5))
    print(json.dumps(m, indent=1), "score", score(m))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("step", choices=["build", "train", "present"])
    ap.add_argument("--name", default="candidate_v4")
    ap.add_argument("--pool", type=float, default=1.0, help="share of the new FairFace pool")
    ap.add_argument("--portraits", type=float, default=1.0, help="share of the portrait set")
    ap.add_argument("--repeat", type=int, default=1, help="times the portrait set is used per epoch")
    ap.add_argument("--old", type=float, default=0.0, help="share of the version 3 pool")
    ap.add_argument("--wdef", type=float, default=1.0, help="loss weight of defocus photos")
    ap.add_argument("--channels", default="2,24,32,48,64")
    ap.add_argument("--hidden", type=int, default=64)
    ap.add_argument("--epochs", type=int, default=24)
    ap.add_argument("--batch", type=int, default=512)
    ap.add_argument("--lr", type=float, default=4e-3)
    ap.add_argument("--warm", help="start from net.pt of this run folder")
    ap.add_argument("--seed", type=int, default=SEED)
    a = ap.parse_args()
    cv2.setNumThreads(4)
    if a.step == "build":
        build()
    elif a.step == "present":
        present()
    else:
        train(a)


if __name__ == "__main__":
    main()
