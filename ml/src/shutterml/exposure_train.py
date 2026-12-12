from __future__ import annotations

import argparse
import io
import json
import os
import random
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageOps
from torch import nn
from torch.nn import functional as F
from torch.utils.data import DataLoader, Dataset

VARIANTS = ("N1.5", "N1", "0", "P1", "P1.5")
CORRECTION_EV = {"N1.5": 1.5, "N1": 1.0, "0": 0.0, "P1": -1.0, "P1.5": -1.5}
SIZE = 128


def scene_key(name: str) -> str:
    stem = Path(name).stem
    for suffix in ("_N1.5", "_N1", "_0", "_P1", "_P1.5"):
        if stem.endswith(suffix):
            return stem[: -len(suffix)]
    raise ValueError(f"Unrecognized exposure variant: {name}")


def tensor_image(image: Image.Image) -> torch.Tensor:
    array = np.asarray(image, dtype=np.float32) / 255.0
    return torch.from_numpy(array.copy()).permute(2, 0, 1)


class AfifiPairs(Dataset):

    def __init__(self, archive: Path, training: bool, limit_scenes: int | None = None):
        self.archive_path = archive
        self.training = training
        self.epoch = 0
        self._zip: ZipFile | None = None
        with ZipFile(archive) as zf:
            members = zf.namelist()
        refs = {
            Path(n).stem: n
            for n in members
            if n.startswith("GT_IMAGES/") and Path(n).suffix.lower() in {".jpg", ".jpeg", ".png"}
        }
        inputs: dict[str, dict[str, str]] = defaultdict(dict)
        for n in members:
            if not n.startswith("INPUT_IMAGES/") or Path(n).suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                continue
            key = scene_key(n)
            suffix = Path(n).stem[len(key) + 1 :]
            inputs[key][suffix] = n
        self.scenes = [
            (key, refs[key], paths)
            for key, paths in sorted(inputs.items())
            if key in refs and all(v in paths for v in VARIANTS)
        ]
        if limit_scenes is not None:
            self.scenes = self.scenes[:limit_scenes]
        if not self.scenes:
            raise ValueError(f"No complete input/reference scenes found in {archive}")

    def __getstate__(self):
        state = self.__dict__.copy()
        state["_zip"] = None
        return state

    def set_epoch(self, epoch: int) -> None:
        self.epoch = epoch

    def __len__(self) -> int:
        return len(self.scenes) if self.training else len(self.scenes) * len(VARIANTS)

    def _read(self, member: str) -> Image.Image:
        if self._zip is None:
            self._zip = ZipFile(self.archive_path)
        return Image.open(io.BytesIO(self._zip.read(member))).convert("RGB")

    def __getitem__(self, index: int):
        if self.training:
            scene_index = index
            variant = VARIANTS[(index + self.epoch) % len(VARIANTS)]
        else:
            scene_index, variant_index = divmod(index, len(VARIANTS))
            variant = VARIANTS[variant_index]
        _, reference_name, variants = self.scenes[scene_index]
        source = self._read(variants[variant])
        target = self._read(reference_name)
        if source.size != target.size:
            raise ValueError(f"Pair dimensions differ: {source.size} vs {target.size}")

        if self.training:
            w, h = source.size
            scale = max(SIZE / w, SIZE / h, 1.0)
            nw, nh = max(SIZE, round(w * scale)), max(SIZE, round(h * scale))
            source = source.resize((nw, nh), Image.Resampling.BILINEAR)
            target = target.resize((nw, nh), Image.Resampling.BILINEAR)
            left = random.randint(0, nw - SIZE)
            top = random.randint(0, nh - SIZE)
            crop = (left, top, left + SIZE, top + SIZE)
            source, target = source.crop(crop), target.crop(crop)
            if random.random() < 0.5:
                source, target = ImageOps.mirror(source), ImageOps.mirror(target)
        else:
            source = ImageOps.fit(source, (SIZE, SIZE), method=Image.Resampling.BILINEAR)
            target = ImageOps.fit(target, (SIZE, SIZE), method=Image.Resampling.BILINEAR)

        correction = CORRECTION_EV[variant]
        return tensor_image(source), tensor_image(target), torch.tensor(correction, dtype=torch.float32), variant


class ResidualBlock(nn.Module):
    def __init__(self, channels: int):
        super().__init__()
        self.layers = nn.Sequential(
            nn.Conv2d(channels, channels, 3, padding=1), nn.SiLU(),
            nn.Conv2d(channels, channels, 3, padding=1),
        )

    def forward(self, x):
        return F.silu(x + self.layers(x) * 0.2)


class ExposureNet(nn.Module):

    def __init__(self):
        super().__init__()
        self.stem = nn.Sequential(nn.Conv2d(3, 24, 3, padding=1), nn.SiLU())
        self.down1 = nn.Sequential(nn.Conv2d(24, 40, 3, stride=2, padding=1), nn.SiLU())
        self.down2 = nn.Sequential(nn.Conv2d(40, 64, 3, stride=2, padding=1), nn.SiLU())
        self.body = nn.Sequential(ResidualBlock(64), ResidualBlock(64))
        self.up1 = nn.Sequential(nn.Conv2d(104, 40, 3, padding=1), nn.SiLU())
        self.up2 = nn.Sequential(nn.Conv2d(64, 24, 3, padding=1), nn.SiLU())
        self.rgb = nn.Conv2d(24, 3, 3, padding=1)
        nn.init.zeros_(self.rgb.weight)
        nn.init.zeros_(self.rgb.bias)
        self.ev = nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Flatten(), nn.Linear(64, 1), nn.Tanh())

    def forward(self, x):
        a = self.stem(x)
        b = self.down1(a)
        features = self.body(self.down2(b))
        c = features
        c = F.interpolate(c, size=b.shape[-2:], mode="bilinear", align_corners=False)
        c = self.up1(torch.cat((c, b), dim=1))
        c = F.interpolate(c, size=a.shape[-2:], mode="bilinear", align_corners=False)
        c = self.up2(torch.cat((c, a), dim=1))
        corrected = (x + self.rgb(c)).clamp(0, 1)
        ev = self.ev(features) * 2.0
        return corrected, ev.squeeze(1)


def metrics(model: nn.Module, loader: DataLoader, device: torch.device) -> dict:
    model.eval()
    sums = defaultdict(float)
    counts = defaultdict(int)
    with torch.inference_mode():
        for source, target, ev, variant in loader:
            source, target, ev = source.to(device), target.to(device), ev.to(device)
            corrected, predicted_ev = model(source)
            for name, result in (("baseline", source), ("model", corrected)):
                err = (result - target).abs().flatten(1).mean(1)
                mse = (result - target).square().flatten(1).mean(1).clamp_min(1e-10)
                for i, tag in enumerate(variant):
                    sums[f"{tag}.{name}.mae"] += err[i].item()
                    sums[f"{tag}.{name}.psnr"] += (-10 * torch.log10(mse[i])).item()
                    counts[f"{tag}.{name}"] += 1
            ev_err = (predicted_ev - ev).abs()
            direction_ok = torch.sign(predicted_ev) == torch.sign(ev)
            for i, tag in enumerate(variant):
                sums[f"{tag}.ev_mae"] += ev_err[i].item()
                sums[f"{tag}.ev_direction_accuracy"] += float(direction_ok[i].item())
                counts[f"{tag}.ev"] += 1
    result = {}
    for key, count in counts.items():
        if key.endswith(".ev"):
            tag = key[:-3]
            result[f"{tag}.ev_mae"] = sums[f"{tag}.ev_mae"] / count
            result[f"{tag}.ev_direction_accuracy"] = sums[f"{tag}.ev_direction_accuracy"] / count
        else:
            for metric_name in ("mae", "psnr"):
                result[f"{key}.{metric_name}"] = sums[f"{key}.{metric_name}"] / count
    return result


def save_preview(model: nn.Module, dataset: AfifiPairs, device: torch.device, path: Path, count: int = 8) -> None:
    model.eval()
    rows = []
    with torch.inference_mode():
        for i in range(min(count, len(dataset))):
            source, target, _, variant = dataset[i]
            corrected, _ = model(source.unsqueeze(0).to(device))
            pred = corrected[0].cpu().permute(1, 2, 0).numpy()
            src = (source.permute(1, 2, 0).numpy() * 255).astype(np.uint8)
            tgt = (target.permute(1, 2, 0).numpy() * 255).astype(np.uint8)
            pred = (np.clip(pred, 0, 1) * 255).astype(np.uint8)
            rows.append((variant, src, pred, tgt))
    sheet = Image.new("RGB", (SIZE * 3, (SIZE + 26) * len(rows)), "white")
    draw = ImageDraw.Draw(sheet)
    for i, (variant, src, pred, tgt) in enumerate(rows):
        y = i * (SIZE + 26)
        for j, (label, arr) in enumerate(((f"Input {variant}", src), ("Model", pred), ("Expert ref", tgt))):
            x = j * SIZE
            sheet.paste(Image.fromarray(arr), (x, y + 20))
            draw.text((x + 4, y + 3), label, fill="black")
    sheet.save(path)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[2] / "data/raw/exposure_afifi")
    parser.add_argument("--out-dir", type=Path, default=Path(__file__).resolve().parents[2] / "runs/exposure_research")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--workers", type=int, default=0)
    parser.add_argument("--threads", type=int, default=min(8, os.cpu_count() or 4))
    parser.add_argument("--limit-scenes", type=int, default=None, help="Small CPU benchmark; limits train and validation scenes")
    parser.add_argument("--seed", type=int, default=41)
    args = parser.parse_args()
    if args.epochs < 1 or args.batch_size < 1:
        parser.error("epochs and batch-size must be positive")

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.set_num_threads(args.threads)
    device = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    run_dir = args.out_dir / run_id
    run_dir.mkdir(parents=True, exist_ok=False)

    train = AfifiPairs(args.data_dir / "training.zip", True, args.limit_scenes)
    valid = AfifiPairs(args.data_dir / "validation.zip", False, args.limit_scenes)
    train_loader = DataLoader(train, batch_size=args.batch_size, shuffle=True, num_workers=args.workers, pin_memory=False)
    valid_loader = DataLoader(valid, batch_size=args.batch_size, shuffle=False, num_workers=args.workers, pin_memory=False)

    model = ExposureNet().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=2e-4, weight_decay=1e-5)
    history = []
    best = float("inf")
    started = time.perf_counter()
    print(f"device={device} threads={torch.get_num_threads()} train_scenes={len(train)} val_pairs={len(valid)}")

    for epoch in range(args.epochs):
        train.set_epoch(epoch)
        model.train()
        loss_sum = 0.0
        sample_count = 0
        epoch_start = time.perf_counter()
        for source, target, ev, _variant in train_loader:
            source, target, ev = source.to(device), target.to(device), ev.to(device)
            corrected, predicted_ev = model(source)
            image_loss = F.l1_loss(corrected, target)
            ev_loss = F.smooth_l1_loss(predicted_ev, ev)
            loss = image_loss + 0.15 * ev_loss
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            batch = source.shape[0]
            loss_sum += loss.item() * batch
            sample_count += batch
        scores = metrics(model, valid_loader, device)
        overall_mae = np.mean([scores[f"{v}.model.mae"] for v in VARIANTS])
        baseline_mae = np.mean([scores[f"{v}.baseline.mae"] for v in VARIANTS])
        ev_mae = np.mean([scores[f"{v}.ev_mae"] for v in VARIANTS])
        record = {
            "epoch": epoch + 1,
            "train_loss": loss_sum / max(1, sample_count),
            "validation_model_mae": float(overall_mae),
            "validation_baseline_mae": float(baseline_mae),
            "validation_ev_mae": float(ev_mae),
            "validation": scores,
            "seconds": time.perf_counter() - epoch_start,
        }
        history.append(record)
        print(json.dumps({k: record[k] for k in ("epoch", "train_loss", "validation_model_mae", "validation_baseline_mae", "validation_ev_mae", "seconds")}))
        if overall_mae < best:
            best = float(overall_mae)
            torch.save({"model": model.state_dict(), "epoch": epoch + 1, "seed": args.seed, "size": SIZE}, run_dir / "best.pt")
            save_preview(model, valid, device, run_dir / "validation_preview.png")
        (run_dir / "history.json").write_text(json.dumps(history, indent=2) + "\n")

    report = {
        "dataset": "Afifi Exposure Correction (MIT-Adobe FiveK-derived; research only)",
        "target_semantics": "EV head predicts correction toward the source exposure variant; image head predicts expert-retouched reference pixels.",
        "device": str(device),
        "torch_version": torch.__version__,
        "seed": args.seed,
        "image_size": SIZE,
        "epochs": args.epochs,
        "batch_size": args.batch_size,
        "workers": args.workers,
        "threads": torch.get_num_threads(),
        "limit_scenes": args.limit_scenes,
        "train_scenes": len(train),
        "validation_scenes": len(valid.scenes),
        "training_seconds": time.perf_counter() - started,
        "history": history,
        "checkpoint": "best.pt",
        "status": "research prototype; not for app integration",
    }
    (run_dir / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(f"run_dir={run_dir}")


if __name__ == "__main__":
    main()
