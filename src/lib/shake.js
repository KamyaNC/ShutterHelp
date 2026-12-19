export const SHAKE_DEG_PER_S = 6;
const WINDOW_MS = 300;
const CALM_MS = 250;

export function createShakeMeter({ limit = SHAKE_DEG_PER_S, windowMs = WINDOW_MS, calmMs = CALM_MS } = {}) {
  const samples = [];
  let calmSince = null;
  function update(rate, t) {
    if (!rate || ![rate.alpha, rate.beta, rate.gamma].every(Number.isFinite)) return null;
    samples.push({ v: rate.alpha ** 2 + rate.beta ** 2 + rate.gamma ** 2, t });
    while (samples.length > 1 && t - samples[0].t > windowMs) samples.shift();
    const rms = Math.sqrt(samples.reduce((s, x) => s + x.v, 0) / samples.length);
    if (rms < limit) {
      if (calmSince == null) calmSince = t;
    } else calmSince = null;
    return { rms, shaking: calmSince == null || t - calmSince < calmMs };
  }
  update.reset = () => {
    samples.length = 0;
    calmSince = null;
  };
  return update;
}

export function burstSize({ shaking = false, dark = false } = {}, base = 5) {
  return shaking || dark ? base + 3 : base;
}
