import { useEffect, useRef, useState } from 'react';
import { estimateShiftPyramid, toGray } from '../lib/pan-track.js';
import { createMotionCoach, createPanMeter, MOTION_LINES, MOTION_TEXT, subjectEllipse } from '../lib/motion-coach.js';

const TRACK_W = 112;
const STACK_FRAMES = 12;
const MAX_SIDE = 1600;
const STEP_PX = 2; // largest gap between in-between copies: keeps streaks smooth
const MAX_SUB = 16;

const FRAME_GAP_MS = 25; // a 60 a second camera gives every other picture: the pan is followed for as long as at 30

const anyFrame = (video) =>
  new Promise((resolve) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => resolve()) : requestAnimationFrame(() => resolve())));

async function nextFrame(video, since) {
  do await anyFrame(video);
  while (performance.now() - since < FRAME_GAP_MS);
}

// Simulated slow shutter: averages consecutive frames while the phone pans, then lays the
// sharp last frame back over the person so they stay crisp against the streaked background.
async function stackBlur(video, { frames = STACK_FRAMES, gain = 1, faceBox, onFrame }) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(1, MAX_SIDE / Math.max(vw, vh));
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  const sharp = document.createElement('canvas');
  sharp.width = w;
  sharp.height = h;
  const sctx = sharp.getContext('2d');
  if (gain !== 1) ctx.filter = sctx.filter = `brightness(${gain})`;
  // Each frame is laid down along the pan, back to where the previous frame was, with just
  // enough copies that no gap is wider than STEP_PX: smooth streaks even at low frame rates.
  // Two-stage average (copies of one frame, then frames) keeps 8-bit rounding from banding.
  const one = document.createElement('canvas');
  one.width = w;
  one.height = h;
  const octx = one.getContext('2d');
  let last = performance.now();
  for (let i = 0; i < frames; i++) {
    await nextFrame(video, last);
    const t = performance.now();
    const r = onFrame?.() ?? { vx: 0, vy: 0 };
    const dt = i === 0 ? 0 : (t - last) / 1000;
    last = t;
    const gx = r.vx * dt * w;
    const gy = r.vy * dt * h;
    const sub = Math.min(MAX_SUB, Math.max(1, Math.ceil(Math.hypot(gx, gy) / STEP_PX)));
    if (gain !== 1) octx.filter = `brightness(${gain})`;
    for (let j = 0; j < sub; j++) {
      octx.globalAlpha = 1 / (j + 1);
      octx.drawImage(video, (gx * j) / sub, (gy * j) / sub, w, h);
    }
    octx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.globalAlpha = 1 / (i + 1);
    ctx.drawImage(one, 0, 0);
    if (i === Math.floor(frames / 2)) sctx.drawImage(video, 0, 0, w, h);
  }
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  const e = subjectEllipse(faceBox);
  if (e) {
    const mask = sctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.72, 'rgba(0,0,0,1)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.globalCompositeOperation = 'destination-in';
    sctx.save();
    sctx.translate(e.cx * w, e.cy * h);
    sctx.scale(e.rx * w, e.ry * h);
    sctx.fillStyle = mask;
    sctx.fillRect(-1, -1, 2, 2);
    sctx.restore();
    sctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(sharp, 0, 0);
  }
  return out;
}

export function useMotionBlur({ active, selfie = false, videoRef, say, quiet, getFaceBox, getGain, onShot }) {
  const [text, setText] = useState(MOTION_TEXT.start);
  const cb = useRef({});
  cb.current = { say, quiet, getFaceBox, getGain, onShot };

  useEffect(() => {
    if (!active) return undefined;
    const coach = createMotionCoach({ selfie });
    const meter = createPanMeter();
    const small = document.createElement('canvas');
    const sctx = small.getContext('2d', { willReadFrequently: true });
    let prev = null;
    let stop = false;
    let shooting = false;
    let shownText = null;

    const sample = (t) => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth) return null;
      small.width = TRACK_W;
      small.height = Math.max(8, Math.round((TRACK_W * video.videoHeight) / video.videoWidth));
      sctx.drawImage(video, 0, 0, small.width, small.height);
      const g = toGray(sctx.getImageData(0, 0, small.width, small.height), 1);
      const s = estimateShiftPyramid(prev, g);
      prev = g;
      return meter.add(s.panX, s.panY, t);
    };

    const show = (value) => {
      if (value !== shownText) setText((shownText = value));
    };

    const loop = async () => {
      let last = 0;
      while (!stop) {
        const video = videoRef.current;
        if (video) await nextFrame(video, last);
        else await new Promise((r) => setTimeout(r, 100));
        if (stop) break;
        const t = (last = performance.now());
        const reading = sample(t);
        if (!reading || shooting) continue;
        const step = coach(reading, t, { quiet: cb.current.quiet?.() });
        show(step.text);
        if (step.say) cb.current.say(step.say);
        if (step.shoot) {
          shooting = true;
          show(MOTION_TEXT.shooting);
          try {
            const canvas = await stackBlur(video, { gain: cb.current.getGain?.() ?? 1, faceBox: cb.current.getFaceBox?.(), onFrame: () => sample(performance.now()) ?? meter.read() });
            if (!stop) {
              await cb.current.onShot(canvas);
              coach.taken(performance.now());
              show(MOTION_TEXT.taken);
              cb.current.say(MOTION_LINES.taken);
            }
          } finally {
            shooting = false;
          }
        }
      }
    };
    loop();
    return () => {
      stop = true;
    };
  }, [active, selfie, videoRef]);

  return { text };
}
