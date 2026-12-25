import argparse
import json
import random
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "runs" / "blur_quality"

CACHE = OUT / "cache"
THREADS = 5
_ZIP = {}
CLASSES = ["sharp", "motion", "defocus", "haze", "noise"]
WORK = 320
CROP = 160
FEATURES = [
    "lap_log",
    "lap_norm_log",
    "scale_ratio_log",
    "coherence",
    "noise_log",
    "contrast",
    "range",
    "dark",
    "saturation",
    "mean",
    "edges",
    "fine_share",
    "dir_max_log",
    "dir_ratio_log",
    "reblur_max",
    "reblur_min",
]


def luma(rgb):
    return 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]


def lap_var(g):
    lap = g[1:-1, :-2] + g[1:-1, 2:] + g[:-2, 1:-1] + g[2:, 1:-1] - 4 * g[1:-1, 1:-1]
    return float(lap.var())


def half(g):
    h, w = (g.shape[0] // 2) * 2, (g.shape[1] // 2) * 2
    g = g[:h, :w]
    return (g[0::2, 0::2] + g[1::2, 0::2] + g[0::2, 1::2] + g[1::2, 1::2]) / 4


def reblur(g, axis):
    if axis == 1:
        g = g.T
    h = g.shape[0]
    c = np.concatenate([np.zeros((1, g.shape[1])), np.cumsum(g, axis=0)])
    lo = np.clip(np.arange(h) - 4, 0, h)
    hi = np.clip(np.arange(h) + 5, 0, h)
    b = (c[hi] - c[lo]) / (hi - lo)[:, None]
    df = np.abs(np.diff(g, axis=0))
    db = np.abs(np.diff(b, axis=0))
    sf = df.sum()
    sv = np.maximum(0, df - db).sum()
    return float((sf - sv) / sf) if sf > 0 else 1.0


def directional(g):
    c = g[1:-1, 1:-1]
    d = [
        g[1:-1, :-2] + g[1:-1, 2:] - 2 * c,
        g[:-2, 1:-1] + g[2:, 1:-1] - 2 * c,
        g[:-2, :-2] + g[2:, 2:] - 2 * c,
        g[:-2, 2:] + g[2:, :-2] - 2 * c,
    ]
    e = [float((x * x).mean()) for x in d]
    e[2] /= 2
    e[3] /= 2
    return np.log(max(e) + 1), np.log((min(e) + 1) / (max(e) + 1))


def features(rgb):
    rgb = rgb.astype(np.float64)
    g = luma(rgb)
    var_g = float(g.var())
    lv = lap_var(g)
    lv_half = lap_var(half(g))
    gx = (g[1:-1, 2:] - g[1:-1, :-2]) / 2
    gy = (g[2:, 1:-1] - g[:-2, 1:-1]) / 2
    jxx = float((gx * gx).mean())
    jyy = float((gy * gy).mean())
    jxy = float((gx * gy).mean())
    coh = float(np.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / (jxx + jyy + 1e-6))
    k = g[:-2, :-2] - 2 * g[:-2, 1:-1] + g[:-2, 2:] - 2 * g[1:-1, :-2] + 4 * g[1:-1, 1:-1] - 2 * g[1:-1, 2:]
    k = k + g[2:, :-2] - 2 * g[2:, 1:-1] + g[2:, 2:]
    sigma = float(np.sqrt(np.pi / 2) * np.abs(k).mean() / 6)
    hist = np.bincount(np.clip(g, 0, 255).astype(np.int64).ravel(), minlength=256)
    cdf = np.cumsum(hist) / hist.sum()
    p2 = int(np.searchsorted(cdf, 0.02))
    p98 = int(np.searchsorted(cdf, 0.98))
    mx = rgb.max(axis=2)
    mn = rgb.min(axis=2)
    mag = np.sqrt(gx * gx + gy * gy)
    return np.array(
        [
            np.log(lv + 1),
            np.log(lv / (var_g + 1) + 1e-4),
            np.log((lv + 1) / (lv_half + 1)),
            coh,
            np.log(sigma + 0.5),
            np.sqrt(var_g) / 255,
            (p98 - p2) / 255,
            float(mn.mean()) / 255,
            float(((mx - mn) / (mx + 1)).mean()),
            float(g.mean()) / 255,
            float((mag > 12).mean()),
            float((mag > 30).sum() / max(1, (mag > 12).sum())),
            *directional(g),
            max(rb := (reblur(g, 0), reblur(g, 1))),
            min(rb),
        ]
    )


def to_crop(img):
    h, w = img.shape[:2]
    out_h = max(3, round(CROP * h / w))
    return cv2.resize(img, (CROP, out_h), interpolation=cv2.INTER_AREA)


def motion_kernel(rng, length):
    size = int(length) | 1
    size = max(size, 3) + 2
    k = np.zeros((size, size), np.float32)
    if rng.random() < 0.5:
        a = rng.uniform(0, np.pi)
        c = size // 2
        dx, dy = np.cos(a) * length / 2, np.sin(a) * length / 2
        cv2.line(k, (round(c - dx), round(c - dy)), (round(c + dx), round(c + dy)), 1.0, 1, cv2.LINE_AA)
    else:
        pts = [np.array([size / 2, size / 2])]
        v = rng.normal(size=2)
        v /= np.linalg.norm(v) + 1e-6
        step = length / 12
        for _ in range(12):
            v = v + rng.normal(scale=0.5, size=2)
            v /= np.linalg.norm(v) + 1e-6
            pts.append(np.clip(pts[-1] + v * step, 1, size - 2))
        for a, b in zip(pts, pts[1:]):
            cv2.line(k, tuple(np.round(a).astype(int)), tuple(np.round(b).astype(int)), 1.0, 1, cv2.LINE_AA)
    return k / max(k.sum(), 1e-6)


def disk_kernel(r):
    size = int(np.ceil(r)) * 2 + 1
    yy, xx = np.mgrid[:size, :size] - size // 2
    k = np.clip(r + 0.5 - np.sqrt(xx * xx + yy * yy), 0, 1).astype(np.float32)
    return k / k.sum()


def jpeg(img, rng):
    q = int(rng.integers(70, 96))
    ok, buf = cv2.imencode(".jpg", img[..., ::-1].astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, q])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)[..., ::-1]


def phone_noise(img, rng, sigma):
    return np.clip(img + rng.normal(scale=sigma, size=img.shape), 0, 255)


def degrade(work, label, rng):
    img = work.astype(np.float32)
    if label == "sharp":
        if rng.random() < 0.5:
            img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.3, 0.7))
        crop = to_crop(img)
        crop = crop * rng.uniform(0.85, 1.15)
        crop = phone_noise(crop, rng, rng.uniform(0, 3.5))
    elif label == "motion":
        img = cv2.filter2D(img, -1, motion_kernel(rng, rng.uniform(10, 34)), borderType=cv2.BORDER_REFLECT)
        crop = phone_noise(to_crop(img), rng, rng.uniform(0, 3))
    elif label == "defocus":
        img = cv2.filter2D(img, -1, disk_kernel(rng.uniform(3.5, 9)), borderType=cv2.BORDER_REFLECT)
        crop = phone_noise(to_crop(img), rng, rng.uniform(0, 3))
    elif label == "haze":
        if rng.random() < 0.5:
            t = rng.uniform(0.35, 0.68)
            air = rng.uniform(190, 245) * np.array([1, rng.uniform(0.97, 1.03), rng.uniform(0.95, 1.08)])
            img = img * t + air * (1 - t)
        else:
            a = rng.uniform(0.45, 0.8)
            glow = cv2.GaussianBlur(img, (0, 0), rng.uniform(6, 16))
            img = img * (1 - a) + glow * a
            img = img * rng.uniform(0.75, 0.9) + rng.uniform(25, 60)
        crop = phone_noise(to_crop(img), rng, rng.uniform(0, 3))
    else:
        gain = rng.uniform(0.12, 0.35)
        crop = to_crop(img) * gain
        crop = crop + rng.normal(scale=np.sqrt(np.maximum(crop, 0) * rng.uniform(0.25, 0.6)) + rng.uniform(0.8, 2.0))
        crop = np.clip(crop, 0, 255) / gain
        crop = cv2.GaussianBlur(crop.astype(np.float32), (0, 0), rng.uniform(0.0001, 0.5))
    return jpeg(np.clip(crop, 0, 255), rng)


def load_sources(n_unsplash, n_fairface, seed):
    rng = random.Random(seed)
    files = sorted((RAW / "unsplash_lite" / "images_640").glob("*.jpg"))
    rng.shuffle(files)
    sources = [("unsplash", str(p)) for p in files[:n_unsplash]]
    z = zipfile.ZipFile(RAW / "fairface" / "fairface-img-margin025-trainval.zip")
    names = sorted(n for n in z.namelist() if n.endswith(".jpg"))
    rng.shuffle(names)
    sources += [("fairface", n) for n in names[:n_fairface]]
    return sources


def read_source(kind, ref):
    if kind == "unsplash":
        img = cv2.imread(ref, cv2.IMREAD_COLOR)
    else:
        if "z" not in _ZIP:  # reading the index of 97k files takes 0.2 s, so open once per process
            _ZIP["z"] = zipfile.ZipFile(RAW / "fairface" / "fairface-img-margin025-trainval.zip")
        img = cv2.imdecode(np.frombuffer(_ZIP["z"].read(ref), np.uint8), cv2.IMREAD_COLOR)
    return None if img is None else img[..., ::-1]


def face_crop(img, rng):
    h, w = img.shape[:2]
    side = int(min(h, w) * rng.uniform(0.55, 0.8))
    cx = w / 2 + rng.uniform(-0.05, 0.05) * w
    cy = h / 2 + rng.uniform(-0.05, 0.05) * h
    x = int(np.clip(cx - side / 2, 0, w - side))
    y = int(np.clip(cy - side / 2, 0, h - side))
    return cv2.resize(img[y : y + side, x : x + side], (WORK, WORK), interpolation=cv2.INTER_AREA)


def work_crop(img, rng):
    h, w = img.shape[:2]
    frac = rng.uniform(0.45, 0.9)
    side = int(min(h, w) * frac)
    aspect = rng.uniform(0.75, 1.0)
    cw, ch = side, int(side / aspect) if h >= w else int(side * aspect)
    ch = min(ch, h)
    x = int(rng.integers(0, w - cw + 1))
    y = int(rng.integers(0, h - ch + 1))
    crop = img[y : y + ch, x : x + cw]
    return cv2.resize(crop, (WORK, max(3, round(WORK * ch / cw))), interpolation=cv2.INTER_AREA)


PATCH = 96


def patch_of(crop):
    g = luma(crop.astype(np.float32))
    h, w = g.shape
    y = (h - PATCH) // 2
    x = (w - PATCH) // 2
    return np.clip(g[y : y + PATCH, x : x + PATCH], 0, 255).astype(np.uint8)


def build_one(args):
    i, kind, ref, seed = args
    img = read_source(kind, ref)
    if img is None or min(img.shape[:2]) < 160:
        return None
    rng = np.random.default_rng(seed)
    work = face_crop(img, rng) if kind == "fairface" else work_crop(img, rng)
    clean = features(to_crop(work.astype(np.float32)))
    rows = []
    for c in CLASSES:
        crop = degrade(work, c, rng)
        rows.append((CLASSES.index(c), features(crop), patch_of(crop)))
    return i, kind, clean, rows


def build(n_unsplash, n_fairface, seed, keep_share):
    sources = load_sources(n_unsplash, n_fairface, seed)
    jobs = [(i, k, r, seed * 100003 + i) for i, (k, r) in enumerate(sources)]
    with ProcessPoolExecutor(THREADS, initializer=cv2.setNumThreads, initargs=(1,)) as pool:
        out = [r for r in pool.map(build_one, jobs, chunksize=32) if r is not None]
    lap_norm = np.array([o[2][1] for o in out])
    keep = []
    for kind in ("unsplash", "fairface"):
        idx = [j for j, o in enumerate(out) if o[1] == kind]
        if idx:
            cut = np.quantile(lap_norm[idx], 1 - keep_share)
            keep += [j for j in idx if lap_norm[j] >= cut]
    x, p, y, group = [], [], [], []
    for j in keep:
        i, _, _, rows = out[j]
        for label, f, patch in rows:
            x.append(f)
            p.append(patch)
            y.append(label)
            group.append(i)
    return np.array(x), np.array(p), np.array(y), np.array(group), len(out), len(keep)


# --- training pool: more FairFace photos, never one of the validation or test photos ---


def relight(work, rng):
    """Mixed light, casts and contrast, so that the model reads blur and not the colour of the room."""
    img = work.astype(np.float32)
    if rng.random() < 0.6:
        img = 255 * (img / 255) ** rng.uniform(0.7, 1.45)
        img = img * rng.uniform(0.86, 1.14, size=3)
        grey = luma(img)[..., None]
        img = grey + (img - grey) * rng.uniform(0.65, 1.3)
    if rng.random() < 0.35:
        a = rng.uniform(0, 2 * np.pi)
        yy, xx = np.mgrid[: img.shape[0], : img.shape[1]] / WORK - 0.5
        img = img * (1 + (np.cos(a) * xx + np.sin(a) * yy) * rng.uniform(0.2, 0.9))[..., None]
    return np.clip(img, 0, 255).astype(np.uint8)


def degrade_train(work, label, rng):
    """`degrade` with wider ranges (milder and stronger cases) on relit photos. Training only."""
    img = relight(work, rng).astype(np.float32)
    if label == "motion":
        img = cv2.filter2D(img, -1, motion_kernel(rng, rng.uniform(8.5, 36)), borderType=cv2.BORDER_REFLECT)
        if rng.random() < 0.15:  # a shaken phone is often a little out of focus too
            img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.4, 1.0))
        crop = phone_noise(to_crop(img), rng, rng.uniform(0, 4))
    elif label == "defocus":
        img = cv2.filter2D(img, -1, disk_kernel(rng.uniform(3.2, 10)), borderType=cv2.BORDER_REFLECT)
        crop = phone_noise(to_crop(img), rng, rng.uniform(0, 4))
    else:
        return degrade(img.astype(np.uint8), label, rng)
    return jpeg(np.clip(crop, 0, 255), rng)


def pool_one(args):
    ref, seed, cut, variants = args
    img = read_source("fairface", ref)
    if img is None or min(img.shape[:2]) < 160:
        return None
    rng = np.random.default_rng(seed)
    work = face_crop(img, rng)
    if features(to_crop(work.astype(np.float32)))[1] < cut:
        return None
    rows = []
    for _ in range(variants):
        for c in CLASSES:
            crop = degrade_train(work, c, rng)
            rows.append((CLASSES.index(c), features(crop), patch_of(crop)))
    return rows


def dataset(a):
    """Build once and keep on disk: the baseline set (same test photos, same damage) and the extra pool."""
    CACHE.mkdir(parents=True, exist_ok=True)
    base_file = CACHE / f"base_{a.fairface}_{a.seed}.npz"
    if not base_file.exists():
        x, p, y, group, sources, kept = build(a.unsplash, a.fairface, a.seed, a.keep)
        rng = np.random.default_rng(a.seed)
        ids = np.unique(group)
        rng.shuffle(ids)
        n_test = len(ids) // 6
        split = np.zeros(len(y), np.int8)  # 0 train, 1 validation, 2 test
        split[np.isin(group, ids[n_test : 2 * n_test])] = 1
        split[np.isin(group, ids[:n_test])] = 2
        np.savez(base_file, x=x, p=p, y=y, split=split, sources=sources, kept=kept)
        print(f"baseline set built: {len(y)} samples", flush=True)
    base = dict(np.load(base_file))

    pool_file = CACHE / f"pool_{a.extra}_{a.variants}_{a.seed}.npz"
    if not pool_file.exists():
        names = [n for _, n in load_sources(0, a.fairface + a.extra, a.seed)]
        used, extra = set(names[: a.fairface]), names[a.fairface :]
        assert not used & set(extra), "extra training photos overlap the baseline photos"
        # The same sharpness bar as the baseline: feature 1 of the sharpest half of its photos.
        cuts = []
        for i, ref in enumerate(names[:2000]):
            work = face_crop(read_source("fairface", ref), np.random.default_rng(a.seed * 100003 + i))
            cuts.append(features(to_crop(work.astype(np.float32)))[1])
        cut = float(np.quantile(cuts, 1 - a.keep))
        most = len(extra) * a.variants * len(CLASSES)
        x = np.zeros((most, len(FEATURES)), np.float32)
        p = np.zeros((most, PATCH, PATCH), np.uint8)
        y = np.zeros(most, np.int8)
        n = 0
        jobs = [(r, a.seed * 100003 + a.fairface + i, cut, a.variants) for i, r in enumerate(extra)]
        started = time.time()
        with ProcessPoolExecutor(THREADS, initializer=cv2.setNumThreads, initargs=(1,)) as pool:
            for j, rows in enumerate(pool.map(pool_one, jobs, chunksize=16)):
                if j % 5000 == 0:
                    print(f"  pool {j}/{len(jobs)}, {n} samples, {time.time() - started:.0f}s", flush=True)
                for label, f, patch in rows or ():
                    x[n], p[n], y[n] = f, patch, label
                    n += 1
        np.savez(pool_file, x=x[:n], p=p[:n], y=y[:n])
        print(f"pool built: {n} samples", flush=True)
    return base, dict(np.load(pool_file))


# --- network ---


def patch_tensor(p, device):
    """Same normalisation as quality.js, plus its Laplacian as a second channel when asked for."""
    import torch

    t = torch.from_numpy(np.ascontiguousarray(p)).to(device).float()[:, None]
    m = t.mean(dim=(2, 3), keepdim=True)
    s = t.std(dim=(2, 3), keepdim=True, unbiased=False)
    return (t - m) / (s + 8)


def add_inputs(t, inputs):
    import torch

    if inputs == 1:
        return t
    q = torch.nn.functional.pad(t, (1, 1, 1, 1), mode="replicate")
    lap = q[:, :, 1:-1, :-2] + q[:, :, 1:-1, 2:] + q[:, :, :-2, 1:-1] + q[:, :, 2:, 1:-1] - 4 * t
    return torch.cat([t, lap], 1)


def make_net(channels, n_features, hidden):
    import torch
    from torch import nn

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            pairs = list(zip(channels, channels[1:]))
            self.convs = nn.ModuleList(nn.Conv2d(a, b, 3, stride=2, padding=1, bias=False) for a, b in pairs)
            self.norms = nn.ModuleList(nn.BatchNorm2d(b) for _, b in pairs)
            self.fc1 = nn.Linear(2 * channels[-1] + n_features, hidden)
            self.drop = nn.Dropout(0.1)
            self.fc2 = nn.Linear(hidden, len(CLASSES))

        def forward(self, patch, feats):
            h = add_inputs(patch, channels[0])
            for conv, norm in zip(self.convs, self.norms):
                h = torch.relu(norm(conv(h)))
            h = torch.cat([h.mean(dim=(2, 3)), h.amax(dim=(2, 3)), feats], dim=1)
            return self.fc2(self.drop(torch.relu(self.fc1(h))))

    return Net()


def train_net(data, val, channels, hidden, epochs, seed, lr=4e-3, batch=512):
    """data = (patches uint8, standardised features, labels). Returns the averaged (EMA) network."""
    import torch

    torch.manual_seed(seed)
    torch.set_num_threads(THREADS)
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    p, z, y = data
    net = make_net(channels, z.shape[1], hidden).to(device)
    steps = len(y) // batch
    opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=epochs * steps, pct_start=0.15)
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}
    rng = np.random.default_rng(seed)
    z = z.astype(np.float32)
    y = y.astype(np.int64)
    done = 0
    for epoch in range(epochs):
        net.train()
        order = rng.permutation(len(y))
        total = torch.zeros((), device=device)
        started = time.time()
        for s in range(steps):
            b = order[s * batch : (s + 1) * batch]
            bp = patch_tensor(p[b], device)
            # A different flip or quarter turn for every picture.
            flip = torch.from_numpy(rng.random((3, len(b))) < 0.5).to(device)[..., None, None, None]
            bp = torch.where(flip[0], bp.flip(3), bp)
            bp = torch.where(flip[1], bp.flip(2), bp)
            bp = torch.where(flip[2], bp.transpose(2, 3), bp)
            out = net(bp, torch.from_numpy(z[b]).to(device))
            loss = torch.nn.functional.cross_entropy(out, torch.from_numpy(y[b]).to(device), label_smoothing=0.04)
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
        line = f"  epoch {epoch + 1}/{epochs}: loss {float(total) / steps:.4f} {time.time() - started:.0f}s"
        if epoch % 3 == 2 or epoch == epochs - 1:
            live = {k: v.detach().clone() for k, v in net.state_dict().items()}
            for name, state in (("raw", live), ("ema", ema)):
                net.load_state_dict(state)
                r = report(net_predict(net, *val[:2]), val[2])
                line += (
                    f" | val {name} acc {r['accuracy']:.4f} caught {r['blurry_vs_sharp']['blurry_caught']:.4f}"
                    f" fa {r['sharp_false_alarm_at_threshold']:.4f} motion {r['recall']['motion']:.3f}"
                )
            net.load_state_dict(live)
        print(line, flush=True)
    net.load_state_dict(ema)
    return net.cpu()


def net_predict(net, p, z):
    import torch

    device = next(net.parameters()).device
    net.eval()
    out = []
    with torch.no_grad():
        for s in range(0, len(p), 512):
            feats = torch.from_numpy(z[s : s + 512].astype(np.float32)).to(device)
            out.append(torch.softmax(net(patch_tensor(p[s : s + 512], device), feats), 1).cpu().numpy())
    return np.concatenate(out)


def report(prob, y, threshold=0.6):
    pred = prob.argmax(1)
    conf = np.zeros((len(CLASSES), len(CLASSES)), int)
    for a, b in zip(y, pred):
        conf[a, b] += 1
    recall = {c: round(float(conf[i, i] / max(1, conf[i].sum())), 4) for i, c in enumerate(CLASSES)}
    precision = {c: round(float(conf[i, i] / max(1, conf[:, i].sum())), 4) for i, c in enumerate(CLASSES)}
    sharp = y == 0
    flagged = (pred != 0) & (prob.max(1) >= threshold)
    blur_true = (y == 1) | (y == 2)
    blur_prob = prob[:, 1] + prob[:, 2]
    blur_flag = blur_prob >= 0.5
    return {
        "accuracy": round(float((pred == y).mean()), 4),
        "blurry_vs_sharp": {
            "blurry_caught": round(float(blur_flag[blur_true].mean()), 4),
            "sharp_called_blurry": round(float(blur_flag[y == 0].mean()), 4),
        },
        "recall": recall,
        "precision": precision,
        "app_threshold": threshold,
        "sharp_false_alarm_at_threshold": round(float(flagged[sharp].mean()), 4),
        "degraded_caught_at_threshold": round(float(flagged[~sharp].mean()), 4),
        "confusion_rows_true_cols_pred": conf.tolist(),
    }


def fold(net):
    """Put each batch norm into the weights and bias of the convolution before it."""
    layers = []
    for conv, norm in zip(net.convs, net.norms):
        scale = (norm.weight / (norm.running_var + norm.eps).sqrt()).detach()
        w = conv.weight.detach() * scale[:, None, None, None]
        b = (norm.bias - norm.running_mean * scale).detach()
        layers.append((w.numpy(), b.numpy()))
    return layers


def rounded(a):
    return [round(float(v), 5) for v in np.ravel(a)]


def export(net, mean, std, channels):
    convs = [{"w": rounded(w), "b": rounded(b)} for w, b in fold(net)]
    return {
        "version": 3,
        "classes": CLASSES,
        "features": FEATURES,
        "crop": CROP,
        "patch": PATCH,
        "channels": channels,
        "mean": mean.round(6).tolist(),
        "std": std.round(6).tolist(),
        "convs": convs,
        "fc1": {"w": rounded(net.fc1.weight.detach()), "b": rounded(net.fc1.bias.detach())},
        "fc2": {"w": rounded(net.fc2.weight.detach()), "b": rounded(net.fc2.bias.detach())},
        "hidden": int(net.fc1.bias.shape[0]),
    }


def main():
    ap = argparse.ArgumentParser(description="Train the blur, shake, haze and low-light frame classifier")
    ap.add_argument("--unsplash", type=int, default=0)
    ap.add_argument("--fairface", type=int, default=16000, help="photos of the fixed train/validation/test set")
    ap.add_argument("--extra", type=int, default=72000, help="further photos, used for training only")
    ap.add_argument("--variants", type=int, default=2, help="damaged versions of each extra photo per class")
    ap.add_argument("--keep", type=float, default=0.5, help="share of the sharpest source images kept")
    ap.add_argument("--channels", default="2,16,24,32,48,64")
    ap.add_argument("--hidden", type=int, default=64)
    ap.add_argument("--epochs", type=int, default=24)
    ap.add_argument("--limit", type=int, default=0, help="pilot: use only this many pool samples")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--name", default="candidate", help="output folder under runs/blur_quality")
    a = ap.parse_args()
    if a.unsplash:
        ap.error("Unsplash Lite is for evaluation only, never training")

    started = time.time()
    channels = [int(c) for c in a.channels.split(",")]
    base, pool = dataset(a)
    split = base["split"]
    n_pool = len(pool["y"])
    pick = np.arange(n_pool)
    if a.limit and a.limit < n_pool:
        pick = np.sort(np.random.default_rng(a.seed).choice(n_pool, a.limit, replace=False))
    train_x = np.concatenate([base["x"][split == 0], pool["x"][pick]])
    train_p = np.concatenate([base["p"][split == 0], pool["p"][pick]])
    train_y = np.concatenate([base["y"][split == 0], pool["y"][pick]])
    del pool
    mean = train_x.mean(0).astype(np.float64)
    std = train_x.std(0).astype(np.float64) + 1e-6

    def part(k):
        return base["p"][split == k], (base["x"][split == k] - mean) / std, base["y"][split == k]

    print(f"training samples {len(train_y)}", flush=True)
    val = part(1)
    net = train_net((train_p, (train_x - mean) / std, train_y), val, channels, a.hidden, a.epochs, a.seed)
    out = OUT / a.name
    out.mkdir(parents=True, exist_ok=True)
    import torch

    torch.save({"net": net.state_dict(), "mean": mean, "std": std, "channels": channels}, out / "net.pt")
    model = export(net, mean, std, channels)
    summary = {
        "trained": time.strftime("%Y-%m-%d %H:%M"),
        "seconds": round(time.time() - started),
        "args": vars(a),
        "train_samples": len(train_y),
        "validation": report(net_predict(net, *val[:2]), val[2]),
        "data": "FairFace face crops (CC BY 4.0) with synthetic shake, defocus, haze/smudge and low-light noise",
    }
    (out / "model.json").write_text(json.dumps(model, separators=(",", ":")))
    (out / "summary.json").write_text(json.dumps(summary, indent=2))
    (out / "fixture.json").write_text(json.dumps(fixture_cases(net, mean, std)))
    print(json.dumps(summary["validation"]), flush=True)
    print(f"written {out} (the app is changed only by: python -m shutterml.blur_eval --ship)", flush=True)


def fixture_cases(net, mean, std):
    r = np.random.default_rng(1)
    cases = []
    for sigma in (0.6, 1.5, 3.0):
        img = r.integers(0, 256, size=(120, 112, 3)).astype(np.uint8)
        img = np.clip(cv2.GaussianBlur(img.astype(np.float32), (0, 0), sigma), 0, 255).astype(np.uint8)
        f = features(img)
        prob = net_predict(net, patch_of(img)[None], ((f - mean) / std)[None])[0]
        cases.append({"w": 112, "h": 120, "rgb": img.ravel().tolist(), "features": f.round(6).tolist(), "probs": prob.round(5).tolist()})
    return cases


if __name__ == "__main__":
    main()
