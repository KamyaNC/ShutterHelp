from __future__ import annotations

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[3]
LINES = ROOT / "ml" / "data" / "derived" / "voice_lines.json"
OUT = ROOT / "public" / "voice"
RATE = 24_000
TARGET_LUFS = -17.0
CEILING_DB = -2.2  # leaves room for true peaks and MP3 overshoot


def synth(pipeline, text: str, voice: str, speed: float) -> np.ndarray:
    parts = [np.asarray(audio) for _, _, audio in pipeline(text, voice=voice, speed=speed) if audio is not None]
    return np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)


def loudness(x: np.ndarray) -> float:
    """Gated integrated loudness (ITU-R BS.1770), K-weighted in the frequency domain."""
    if len(x) < RATE * 3:  # short lines are looped so there are enough 400 ms blocks
        x = np.tile(x, int(np.ceil(RATE * 3 / len(x))))
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(len(x)))

    def biquad(f0: float, q: float, gain_db: float | None) -> np.ndarray:
        w = 2 * np.pi * f0 / RATE
        cos, alpha = np.cos(w), np.sin(w) / (2 * q)
        if gain_db is None:  # high-pass
            b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
            a = [1 + alpha, -2 * cos, 1 - alpha]
        else:  # high shelf
            g = 10 ** (gain_db / 40)
            r = 2 * np.sqrt(g) * alpha
            b = [g * ((g + 1) + (g - 1) * cos + r), -2 * g * ((g - 1) + (g + 1) * cos),
                 g * ((g + 1) + (g - 1) * cos - r)]
            a = [(g + 1) - (g - 1) * cos + r, 2 * ((g - 1) - (g + 1) * cos), (g + 1) - (g - 1) * cos - r]
        return (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)

    weighted = np.fft.irfft(np.fft.rfft(x) * biquad(1681.97, 0.7072, 3.999) * biquad(38.135, 0.5003, None), len(x))
    block, hop = int(0.4 * RATE), int(0.1 * RATE)
    power = np.array([np.mean(weighted[i : i + block] ** 2) for i in range(0, len(x) - block + 1, hop)])
    lufs = -0.691 + 10 * np.log10(power + 1e-12)
    gated = power[lufs > -70]
    if not len(gated):
        return -70.0
    keep = power[lufs > max(-70, -0.691 + 10 * np.log10(gated.mean()) - 10)]
    return float(-0.691 + 10 * np.log10(keep.mean()))


def trim(x: np.ndarray) -> np.ndarray:
    """Cut the silence around the speech, then give it soft edges and a little room."""
    frame = int(0.005 * RATE)
    n = len(x) // frame
    loud = np.flatnonzero(np.sqrt(np.mean(x[: n * frame].reshape(n, frame) ** 2, axis=1)) > 10 ** (-48 / 20))
    if not len(loud):
        return x
    y = x[max(0, loud[0] * frame - int(0.015 * RATE)) : (loud[-1] + 1) * frame + int(0.04 * RATE)].copy()
    fade_in, fade_out = int(0.008 * RATE), int(0.015 * RATE)
    y[:fade_in] *= np.linspace(0, 1, fade_in)
    y[-fade_out:] *= np.linspace(1, 0, fade_out)
    return np.concatenate([np.zeros(int(0.01 * RATE)), y, np.zeros(int(0.025 * RATE))])


def limit(x: np.ndarray, ceiling_db: float) -> np.ndarray:
    """Look-ahead peak limiter: turns down only the few milliseconds around each peak."""
    need = np.minimum(1.0, 10 ** (ceiling_db / 20) / np.maximum(np.abs(x), 1e-9))
    half = int(0.002 * RATE)
    held = np.lib.stride_tricks.sliding_window_view(np.pad(need, 2 * half, constant_values=1.0), 2 * half + 1).min(axis=1)
    return x * np.convolve(held, np.ones(2 * half + 1) / (2 * half + 1), mode="valid")


def master(x: np.ndarray, ceiling_db: float = CEILING_DB) -> np.ndarray:
    """Same treatment for recorded and live lines, so they sound equally loud."""
    x = trim(np.asarray(x, dtype=np.float64))
    for _ in range(3):  # limiting takes a little loudness away; put it back
        x = limit(x * 10 ** ((TARGET_LUFS - loudness(x)) / 20), ceiling_db)
    return x.astype(np.float32)


def encode(wav: Path, mp3: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-ar", str(RATE), "-ac", "1",
         "-c:a", "libmp3lame", "-b:a", "64k", str(mp3)],
        check=True,
    )


def true_peak(path: Path) -> float:
    log = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true:framelog=verbose",
         "-f", "null", "-"],
        check=True, capture_output=True, text=True,
    ).stderr
    return float(log.rsplit("Peak:", 1)[1].split()[0])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default="am_michael", help="Kokoro male voice id; the live server uses the same one")
    ap.add_argument("--speed", type=float, default=0.95)
    ap.add_argument("--lines", type=Path, default=LINES, help="JSON list of {text, name} to record")
    ap.add_argument("--out", type=Path, default=OUT / "male")
    args = ap.parse_args()

    from kokoro import KPipeline

    lines = json.loads(args.lines.read_text())
    pipeline = KPipeline(lang_code="a" if args.voice.startswith("a") else "b")
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for i, ln in enumerate(lines, 1):
            wav = Path(tmp) / f"{ln['name']}.wav"
            raw = synth(pipeline, ln["text"], args.voice, args.speed)
            mp3 = args.out / f"{ln['name']}.mp3"
            for ceiling_db in (CEILING_DB, -3.5, -5.0):  # MP3 can overshoot; then leave more room
                sf.write(wav, master(raw, ceiling_db), RATE)
                encode(wav, mp3)
                if true_peak(mp3) <= -1.2:
                    break
            print(f"{i}/{len(lines)} {ln['text']}", flush=True)
    print(f"wrote {len(lines)} clips to {args.out}")


if __name__ == "__main__":
    main()


def serve() -> None:
    import sys

    from kokoro import KPipeline

    pipelines: dict[str, KPipeline] = {}
    out_dir = Path(tempfile.mkdtemp(prefix="sh-kokoro-"))
    print(json.dumps({"ready": True}), flush=True)
    for raw in sys.stdin:
        try:
            req = json.loads(raw)
            voice = req.get("voice") or "am_michael"
            lang = "a" if voice.startswith("a") else "b"
            pipe = pipelines.get(lang) or pipelines.setdefault(lang, KPipeline(lang_code=lang))
            wav = out_dir / f"{req['id']}.wav"
            sf.write(wav, master(synth(pipe, str(req["text"])[:400], voice, float(req.get("speed", 0.95)))), RATE)
            print(json.dumps({"id": req["id"], "path": str(wav)}), flush=True)
        except Exception as e:  # noqa: BLE001
            print(json.dumps({"id": req.get("id") if isinstance(req, dict) else None, "error": str(e)[:200]}), flush=True)
