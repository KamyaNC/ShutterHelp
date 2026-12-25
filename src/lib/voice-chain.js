// The one path every recorded and live line goes through: fades, a safety limiter and
// back-to-back scheduling on the audio clock.
export const FADE_OUT = 0.025;
export const FADE_IN = 0.008;
// Pieces already carry about 80 ms of silence, so the heard pause is about 160 ms.
export const SENTENCE_GAP = 0.08;
const THRESHOLD_DB = -2;
const RATIO = 20;

export function createOutput(ctx) {
  const input = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = THRESHOLD_DB;
  limiter.knee.value = 0;
  limiter.ratio.value = RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.1;
  // Browsers add make-up gain to every compressor; take it off so lines play at their own level.
  const makeupDb = -0.6 * THRESHOLD_DB * (1 - 1 / RATIO);
  input.gain.value = 10 ** (-makeupDb / 20);
  input.connect(limiter);
  limiter.connect(ctx.destination);
  return input;
}

// One utterance: any number of buffers played one after another. stop() fades it out.
export function createSpeech(ctx, output, notBefore = 0) {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(output);
  const playing = new Map();
  let end = 0;

  const done = (src) => {
    const p = playing.get(src);
    if (!p) return;
    playing.delete(src);
    clearTimeout(p.timer);
    p.resolve();
  };

  // Fades out and returns the time from which the next voice may start.
  function stop() {
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + FADE_OUT);
    for (const src of [...playing.keys()]) {
      src.stop(t + FADE_OUT);
      done(src);
    }
    return t + FADE_OUT;
  }

  // A suspended or closed context never fires "ended": give up instead of hanging, and drop
  // the sound so it cannot resume later on top of a newer line. While the clock still moves,
  // keep waiting, so a busy phone never has its sentence cut.
  function watch(src, until, seen) {
    playing.get(src).timer = setTimeout(() => {
      const now = ctx.currentTime;
      if (ctx.state !== 'running' || now <= seen) return stop();
      if (now >= until) return done(src);
      watch(src, until, now);
    }, Math.max(0, until - ctx.currentTime) * 1000 + 700);
  }

  function add(buffer) {
    const at = Math.max(ctx.currentTime + 0.01, end ? end + SENTENCE_GAP : notBefore);
    if (!end) {
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(1, at + FADE_IN);
    }
    end = at + buffer.duration;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);
    return new Promise((resolve) => {
      playing.set(src, { resolve });
      src.onended = () => done(src);
      src.start(at);
      watch(src, end, ctx.currentTime);
    });
  }

  return { add, stop };
}
