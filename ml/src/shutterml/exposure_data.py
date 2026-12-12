from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

VARIANT = re.compile(r"_(N1\.5|N1|0|P1|P1\.5)$", re.IGNORECASE)
IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
SPLITS = ("training", "validation", "testing")


def _scene_key(member: str) -> str | None:
    path = Path(member)
    if path.suffix.lower() not in IMAGE_SUFFIXES:
        return None
    return VARIANT.sub("", path.stem)


def _audit_archive(path: Path, split: str) -> dict:
    with ZipFile(path) as archive:
        inputs: dict[str, set[str]] = {}
        targets: set[str] = set()
        expert: dict[str, set[str]] = {}
        variants: Counter[str] = Counter()

        for member in archive.namelist():
            parts = Path(member).parts
            if len(parts) < 2 or Path(member).suffix.lower() not in IMAGE_SUFFIXES:
                continue
            folder = parts[0]
            key = _scene_key(member)
            if key is None:
                continue
            if folder == "INPUT_IMAGES":
                match = VARIANT.search(Path(member).stem)
                variant = match.group(1).upper() if match else "UNRECOGNIZED"
                variants[variant] += 1
                inputs.setdefault(key, set()).add(variant)
            elif folder == "GT_IMAGES":
                targets.add(Path(member).stem)
            elif folder.startswith("expert_"):
                expert.setdefault(folder, set()).add(Path(member).stem)

    input_scenes = set(inputs)
    expected_variants = {"N1.5", "N1", "0", "P1", "P1.5"}
    missing_variants = sorted(k for k, v in inputs.items() if v != expected_variants)
    result = {
        "archive": path.name,
        "split": split,
        "input_scenes": len(input_scenes),
        "input_images": sum(map(len, inputs.values())),
        "variant_counts": dict(sorted(variants.items())),
        "scenes_with_wrong_variant_count": len(missing_variants),
        "gt_reference_scenes": len(targets),
        "input_without_gt": len(input_scenes - targets) if split != "testing" else None,
        "gt_without_input": len(targets - input_scenes) if split != "testing" else None,
        "expert_folders": {name: len(scenes) for name, scenes in sorted(expert.items())},
        "expert_scene_counts_match_inputs": all(scenes == input_scenes for scenes in expert.values()),
    }
    if missing_variants:
        result["first_scenes_with_wrong_variant_count"] = missing_variants[:10]
    return result


def audit(data_dir: Path) -> dict:
    reports = []
    for split in SPLITS:
        archive = data_dir / f"{split}.zip"
        if not archive.is_file():
            raise FileNotFoundError(archive)
        reports.append(_audit_archive(archive, split))

    scenes_by_split = {}
    for split, report in zip(SPLITS, reports, strict=True):
        with ZipFile(data_dir / f"{split}.zip") as archive:
            scenes_by_split[split] = {
                key
                for name in archive.namelist()
                if name.startswith("INPUT_IMAGES/")
                if (key := _scene_key(name)) is not None
            }
    overlaps = {
        f"{a}_and_{b}": sorted(scenes_by_split[a] & scenes_by_split[b])
        for i, a in enumerate(SPLITS)
        for b in SPLITS[i + 1 :]
    }
    return {
        "dataset": "Afifi Learning Multi-Scale Photo Exposure Correction",
        "scene_split_overlap_counts": {name: len(scenes) for name, scenes in overlaps.items()},
        "scene_split_overlap_examples": {name: scenes[:10] for name, scenes in overlaps.items() if scenes},
        "splits": reports,
        "interpretation": (
            "Input filename suffixes identify rendered exposure variants. They are not scalar expert EV labels. "
            "Training and validation use paired GT_IMAGES references; testing uses expert rating folders."
        ),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "data/raw/exposure_afifi",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "data/derived/exposure_afifi_audit.json",
    )
    args = parser.parse_args()
    report = audit(args.data_dir)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    print(f"\nWrote {args.out}")


if __name__ == "__main__":
    main()
