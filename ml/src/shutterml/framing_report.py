"""Turn framing_features.csv into framing targets per shot type.

Shot type is decided by the lowest body joint visible in the photo:
  close-up  = shoulders in frame, hips not
  half      = hips in frame, knees not
  three-q   = knees in frame, ankles not
  full      = ankles in frame

"Crop position" places the bottom frame edge on the body chain
shoulder (0) -> hip (1) -> knee (2) -> ankle (3): 1.5 means mid-thigh.
Integers are joints, which portrait guides say not to crop at.

Usage:
    uv run sh-framing-report [--csv data/derived/framing_features.csv]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

ML_ROOT = Path(__file__).resolve().parents[2]
DERIVED = ML_ROOT / "data" / "derived"
VIS = 0.5
CHAIN = [(11, 12), (23, 24), (25, 26), (27, 28)]  # shoulders, hips, knees, ankles
Q = [0.1, 0.25, 0.5, 0.75, 0.9]


def _pt(pose, pair):
    a, b = pose[pair[0]], pose[pair[1]]
    return (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, min(a[2], b[2])


def _inside(p):
    return p[2] >= VIS and 0 <= p[0] <= 1 and 0 <= p[1] <= 1


def shot_type(pose) -> str | None:
    if not pose:
        return None
    sh, hip, knee, ankle = (_pt(pose, c) for c in CHAIN)
    if _inside(ankle):
        return "full"
    if _inside(knee):
        return "three_quarter"
    if _inside(hip):
        return "half"
    if _inside(sh):
        return "closeup"
    return None


def crop_position(pose) -> float | None:
    """Where the bottom edge (y = 1) falls on the shoulder→ankle chain."""
    ys = [_pt(pose, c)[1] for c in CHAIN]
    for i in range(3):
        a, b = ys[i], ys[i + 1]
        if a <= 1 <= b and b > a:
            return i + (1 - a) / (b - a)
    return None


def quant(s: pd.Series) -> dict:
    s = s.dropna()
    if s.empty:
        return {"n": 0}
    return {"n": len(s), **{f"p{int(q * 100)}": round(float(s.quantile(q)), 3) for q in Q}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", type=Path, default=DERIVED / "framing_features.csv")
    ap.add_argument("--out", type=Path, default=DERIVED / "framing_targets.json")
    args = ap.parse_args()

    df = pd.read_csv(args.csv)
    df["pose_pts"] = df["pose"].apply(lambda s: json.loads(s) if isinstance(s, str) and s != "[]" else None)
    df["shot"] = df["pose_pts"].apply(shot_type)
    # A face with no usable body pose is a tight headshot (no shoulders in frame).
    df.loc[df["shot"].isna() & df["forehead_y"].notna(), "shot"] = "headshot"
    df["portrait_orientation"] = df["h"] > df["w"]
    face = df["forehead_y"].notna()
    df["eyes_y"] = df[["eye_lo_y", "eye_li_y", "eye_ri_y", "eye_ro_y"]].mean(axis=1)
    df["eyes_x"] = df[["eye_lo_x", "eye_li_x", "eye_ri_x", "eye_ro_x"]].mean(axis=1)
    df["face_h"] = df["chin_y"] - df["forehead_y"]
    half_w = (df["cheek_r_x"] - df["cheek_l_x"]) / 2
    # yaw < 0: nose toward image-left (subject looks to frame left).
    df["yaw"] = (df["nose_x"] - (df["cheek_l_x"] + df["cheek_r_x"]) / 2) / half_w
    df["pitch_ratio"] = (df["nose_y"] - df["eyes_y"]) / (df["chin_y"] - df["eyes_y"])
    df["eye_roll_deg"] = np.degrees(
        np.arctan2(df["eye_ro_y"] - df["eye_lo_y"], df["eye_ro_x"] - df["eye_lo_x"])
    )
    df["crop_pos"] = df["pose_pts"].apply(lambda p: crop_position(p) if p else None)
    # Space in front of the face (direction it looks) minus space behind.
    df["lead_minus_back"] = np.where(
        df["yaw"] < 0, df["eyes_x"] - (1 - df["eyes_x"]), (1 - df["eyes_x"]) - df["eyes_x"]
    )

    single = df[(df["faces"] <= 1)]
    report = {
        "source": "Unsplash Lite 25k, people photos detected with the app's person rule",
        "counts": {
            "photos_with_people": len(df),
            "single_person": len(single),
            "multi_face": int((df["faces"] > 1).sum()),
            "by_shot": single["shot"].value_counts(dropna=False).to_dict(),
        },
        "shots": {},
        "global": {
            "yaw": quant(single.loc[face, "yaw"]),
            "pitch_ratio": quant(single.loc[face, "pitch_ratio"]),
            "eye_roll_deg": quant(single.loc[face, "eye_roll_deg"]),
            "blink_max": quant(single.loc[face, ["blink_l", "blink_r"]].max(axis=1)),
        },
    }
    report["counts"]["by_shot"] = {str(k): int(v) for k, v in report["counts"]["by_shot"].items()}
    for shot in ["headshot", "closeup", "half", "three_quarter", "full"]:
        s = single[(single["shot"] == shot) & single["forehead_y"].notna()]
        entry = {}
        for orient, g in (
            ("portrait", s[s["portrait_orientation"]]),
            ("landscape", s[~s["portrait_orientation"]]),
        ):
            turned = g[g["yaw"].abs() >= 0.25]
            entry[orient] = {
                "eyes_y": quant(g["eyes_y"]),
                "face_h": quant(g["face_h"]),
                "forehead_y": quant(g["forehead_y"]),
                "eyes_x_frontal": quant(g.loc[g["yaw"].abs() < 0.25, "eyes_x"]),
                "turned_n": len(turned),
                "turned_lead_room_share": round(float((turned["lead_minus_back"] > 0).mean()), 3)
                if len(turned)
                else None,
                "turned_lead_minus_back": quant(turned["lead_minus_back"]),
            }
        cp = single.loc[single["shot"] == shot, "crop_pos"].dropna()
        entry["crop_pos"] = quant(cp)
        if len(cp):
            frac = cp - np.floor(cp)
            dist = np.minimum(frac, 1 - frac)  # distance to nearest joint, in chain units
            entry["crop_near_joint_share"] = {
                "within_0.10": round(float((dist < 0.10).mean()), 3),
                "within_0.20": round(float((dist < 0.20).mean()), 3),
                "uniform_expectation_0.10": 0.2,
            }
        report["shots"][shot] = entry
    args.out.write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
