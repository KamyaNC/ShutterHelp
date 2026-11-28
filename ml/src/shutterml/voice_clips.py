"""Record every coach line with a natural voice (Kokoro-82M, Apache-2.0), offline.

Reads data/derived/voice_lines.json (from `npm run voice:lines`) and writes
public/voice/<name>.mp3 plus public/voice/manifest.json for the app.
"""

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


def synth(pipeline, text: str, voice: str, speed: float) -> np.ndarray:
    parts = [np.asarray(audio) for _, _, audio in pipeline(text, voice=voice, speed=speed) if audio is not None]
    return np.concatenate(parts) if parts else np.zeros(1, dtype=np.float32)


def encode(wav: Path, mp3: Path) -> None:
    # Trim silence at both ends, even out loudness, small mono MP3 every browser plays.
    filt = (
        "silenceremove=start_periods=1:start_threshold=-50dB,"
        "areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "loudnorm=I=-16:TP=-1.5:LRA=7"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(wav), "-af", filt, "-ar", "24000",
         "-ac", "1", "-c:a", "libmp3lame", "-b:a", "48k", str(mp3)],
        check=True,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--voice", default="af_heart", help="Kokoro voice id (af_heart is the warmest)")
    ap.add_argument("--speed", type=float, default=0.95)
    ap.add_argument("--only", nargs="*", help="record only these texts (for previews)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    from kokoro import KPipeline  # heavy import; only when recording

    lines = json.loads(LINES.read_text())
    if args.only:
        lines = [ln for ln in lines if ln["text"] in args.only] or [{"text": t, "name": f"preview-{i}"} for i, t in enumerate(args.only)]
    pipeline = KPipeline(lang_code="a" if args.voice.startswith("a") else "b")
    args.out.mkdir(parents=True, exist_ok=True)
    manifest = {}
    with tempfile.TemporaryDirectory() as tmp:
        for i, ln in enumerate(lines, 1):
            wav = Path(tmp) / f"{ln['name']}.wav"
            sf.write(wav, synth(pipeline, ln["text"], args.voice, args.speed), RATE)
            encode(wav, args.out / f"{ln['name']}.mp3")
            manifest[ln["text"]] = ln["name"]
            print(f"{i}/{len(lines)} {ln['text']}")
    if not args.only:
        (args.out / "manifest.json").write_text(
            json.dumps({"voice": args.voice, "speed": args.speed, "lines": manifest}, indent=1)
        )
    print(f"wrote {len(manifest)} clips to {args.out}")


if __name__ == "__main__":
    main()
