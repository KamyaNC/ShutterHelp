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
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default="af_bella", help="Kokoro voice id: af_bella (female, clear) or am_michael (male)")
    ap.add_argument("--speed", type=float, default=0.92)
    ap.add_argument("--only", nargs="*", help="record only these texts (for previews)")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    from kokoro import KPipeline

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


def serve() -> None:
    import sys

    from kokoro import KPipeline

    pipelines: dict[str, KPipeline] = {}
    out_dir = Path(tempfile.mkdtemp(prefix="sh-kokoro-"))
    print(json.dumps({"ready": True}), flush=True)
    for raw in sys.stdin:
        try:
            req = json.loads(raw)
            voice = req.get("voice") or "af_bella"
            lang = "a" if voice.startswith("a") else "b"
            pipe = pipelines.get(lang) or pipelines.setdefault(lang, KPipeline(lang_code=lang))
            wav = out_dir / f"{req['id']}.wav"
            sf.write(wav, synth(pipe, str(req["text"])[:400], voice, float(req.get("speed", 0.92))), RATE)
            print(json.dumps({"id": req["id"], "path": str(wav)}), flush=True)
        except Exception as e:  # noqa: BLE001
            print(json.dumps({"id": req.get("id") if isinstance(req, dict) else None, "error": str(e)[:200]}), flush=True)
