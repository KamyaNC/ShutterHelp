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
APP_MODEL = ROOT.parent / "src" / "lib" / "quality-model.json"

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
        with zipfile.ZipFile(RAW / "fairface" / "fairface-img-margin025-trainval.zip") as z:
            img = cv2.imdecode(np.frombuffer(z.read(ref), np.uint8), cv2.IMREAD_COLOR)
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
    with ProcessPoolExecutor() as pool:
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


def norm_patch(p):
    p = p.astype(np.float32)
    m = p.mean(axis=(1, 2), keepdims=True)
    s = p.std(axis=(1, 2), keepdims=True)
    return (p - m) / (s + 8)


CHANNELS = [1, 8, 16, 24, 32]


def make_net(n_features, hidden):
    import torch
    from torch import nn

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.convs = nn.ModuleList(
                nn.Conv2d(a, b, 3, stride=2, padding=1) for a, b in zip(CHANNELS, CHANNELS[1:])
            )
            self.fc1 = nn.Linear(CHANNELS[-1] + n_features, hidden)
            self.fc2 = nn.Linear(hidden, len(CLASSES))

        def forward(self, patch, feats):
            h = patch
            for conv in self.convs:
                h = torch.relu(conv(h))
            h = torch.cat([h.mean(dim=(2, 3)), feats], dim=1)
            return self.fc2(torch.relu(self.fc1(h)))

    return Net()


def train_net(p, z, y, hidden, epochs, seed, val=None):
    import torch

    torch.manual_seed(seed)
    torch.set_num_threads(8)
    net = make_net(z.shape[1], hidden)
    opt = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-3, total_steps=epochs * ((len(y) + 255) // 256))
    tp = torch.from_numpy(norm_patch(p))[:, None]
    tz = torch.from_numpy(z.astype(np.float32))
    ty = torch.from_numpy(y.astype(np.int64))
    gen = torch.Generator().manual_seed(seed)
    for epoch in range(epochs):
        net.train()
        order = torch.randperm(len(ty), generator=gen)
        total = 0.0
        for s in range(0, len(ty), 256):
            b = order[s : s + 256]
            bp = tp[b]
            if torch.rand(1, generator=gen) < 0.5:
                bp = bp.flip(3)
            k = int(torch.randint(0, 4, (1,), generator=gen))
            bp = torch.rot90(bp, k, (2, 3))
            loss = torch.nn.functional.cross_entropy(net(bp, tz[b]), ty[b], label_smoothing=0.05)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            total += float(loss.detach()) * len(b)
        if val is not None and (epoch % 5 == 4 or epoch == epochs - 1):
            acc = (net_predict(net, *val[:2]).argmax(1) == val[2]).mean()
            print(f"  epoch {epoch + 1}: loss {total / len(ty):.4f}, validation accuracy {acc:.4f}", flush=True)
    return net


def net_predict(net, p, z):
    import torch

    net.eval()
    with torch.no_grad():
        logits = net(torch.from_numpy(norm_patch(p))[:, None], torch.from_numpy(z.astype(np.float32)))
        return torch.softmax(logits, 1).numpy()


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


def export(net, mean, std):
    sd = {k: v.detach().numpy() for k, v in net.state_dict().items()}
    convs = []
    for i in range(len(CHANNELS) - 1):
        convs.append({"w": sd[f"convs.{i}.weight"].round(5).ravel().tolist(), "b": sd[f"convs.{i}.bias"].round(5).tolist()})
    return {
        "version": 2,
        "classes": CLASSES,
        "features": FEATURES,
        "crop": CROP,
        "patch": PATCH,
        "channels": CHANNELS,
        "mean": mean.round(6).tolist(),
        "std": std.round(6).tolist(),
        "convs": convs,
        "fc1": {"w": sd["fc1.weight"].round(5).ravel().tolist(), "b": sd["fc1.bias"].round(5).tolist()},
        "fc2": {"w": sd["fc2.weight"].round(5).ravel().tolist(), "b": sd["fc2.bias"].round(5).tolist()},
        "hidden": int(sd["fc1.bias"].shape[0]),
    }


def main():
    ap = argparse.ArgumentParser(description="Train the blur, shake, haze and low-light frame classifier")
    ap.add_argument("--unsplash", type=int, default=0)
    ap.add_argument("--fairface", type=int, default=16000)
    ap.add_argument("--keep", type=float, default=0.5, help="share of the sharpest source images kept")
    ap.add_argument("--hidden", type=int, default=32)
    ap.add_argument("--epochs", type=int, default=24)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--no-export", action="store_true")
    a = ap.parse_args()

    started = time.time()
    x, p, y, group, sources, kept = build(a.unsplash, a.fairface, a.seed, a.keep)
    print(f"sources {sources}, kept {kept} sharpest, samples {len(y)} in {time.time() - started:.0f}s", flush=True)
    rng = np.random.default_rng(a.seed)
    ids = np.unique(group)
    rng.shuffle(ids)
    n_test = len(ids) // 6
    test_ids = set(ids[:n_test].tolist())
    val_ids = set(ids[n_test : 2 * n_test].tolist())
    is_test = np.array([g in test_ids for g in group])
    is_val = np.array([g in val_ids for g in group])
    is_train = ~is_test & ~is_val

    mean = x[is_train].mean(0)
    std = x[is_train].std(0) + 1e-6
    z = (x - mean) / std
    net = train_net(p[is_train], z[is_train], y[is_train], a.hidden, a.epochs, a.seed, val=(p[is_val], z[is_val], y[is_val]))
    test = report(net_predict(net, p[is_test], z[is_test]), y[is_test])
    print(json.dumps(test, indent=2))

    OUT.mkdir(parents=True, exist_ok=True)
    model = export(net, mean, std)
    summary = {
        "trained": time.strftime("%Y-%m-%d %H:%M"),
        "seconds": round(time.time() - started),
        "sources": sources,
        "sources_kept": kept,
        "samples": int(len(y)),
        "split_by_source_image": {"train": int(is_train.sum()), "val": int(is_val.sum()), "test": int(is_test.sum())},
        "args": vars(a),
        "test": test,
        "data": "FairFace face crops (CC BY 4.0), optionally Unsplash Lite, with synthetic shake, defocus, haze/smudge and low-light noise",
    }
    (OUT / "model.json").write_text(json.dumps(model))
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))
    fixture = fixture_cases(net, mean, std)
    (OUT / "fixture.json").write_text(json.dumps(fixture))
    if not a.no_export:
        APP_MODEL.write_text(json.dumps(model))
        (ROOT.parent / "src" / "lib" / "quality-fixture.json").write_text(json.dumps(fixture))
        print(f"exported {APP_MODEL}")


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
