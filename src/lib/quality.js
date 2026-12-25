const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function grayOf({ data, width, height }) {
  const g = new Float64Array(width * height);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = luma(data[p], data[p + 1], data[p + 2]);
  return g;
}

function variance(values) {
  let s = 0;
  let s2 = 0;
  for (const v of values) {
    s += v;
    s2 += v * v;
  }
  const m = s / values.length;
  return s2 / values.length - m * m;
}

function lapVar(g, w, h) {
  const out = new Float64Array((w - 2) * (h - 2));
  let k = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      out[k++] = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
    }
  }
  return variance(out);
}

function half(g, w, h) {
  const hw = w >> 1;
  const hh = h >> 1;
  const out = new Float64Array(hw * hh);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < hw; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * hw + x] = (g[i] + g[i + w] + g[i + 1] + g[i + w + 1]) / 4;
    }
  }
  return { g: out, w: hw, h: hh };
}

function reblur(g, w, h, vertical) {
  const len = vertical ? h : w;
  const lines = vertical ? w : h;
  const at = vertical ? (line, i) => g[i * w + line] : (line, i) => g[line * w + i];
  let sf = 0;
  let sv = 0;
  const c = new Float64Array(len + 1);
  const b = new Float64Array(len);
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < len; i++) c[i + 1] = c[i] + at(line, i);
    for (let i = 0; i < len; i++) {
      const lo = Math.max(0, i - 4);
      const hi = Math.min(len, i + 5);
      b[i] = (c[hi] - c[lo]) / (hi - lo);
    }
    for (let i = 0; i < len - 1; i++) {
      const df = Math.abs(at(line, i + 1) - at(line, i));
      const db = Math.abs(b[i + 1] - b[i]);
      sf += df;
      sv += Math.max(0, df - db);
    }
  }
  return sf > 0 ? (sf - sv) / sf : 1;
}

export function qualityFeatures(image) {
  const { data, width: w, height: h } = image;
  const g = grayOf(image);
  const varG = variance(g);
  const lv = lapVar(g, w, h);
  const hf = half(g, w, h);
  const lvHalf = lapVar(hf.g, hf.w, hf.h);

  let jxx = 0;
  let jyy = 0;
  let jxy = 0;
  let kSum = 0;
  let edges = 0;
  let strong = 0;
  const e = [0, 0, 0, 0];
  const n = (w - 2) * (h - 2);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const c = g[i];
      const gx = (g[i + 1] - g[i - 1]) / 2;
      const gy = (g[i + w] - g[i - w]) / 2;
      jxx += gx * gx;
      jyy += gy * gy;
      jxy += gx * gy;
      const mag = Math.sqrt(gx * gx + gy * gy);
      if (mag > 12) edges++;
      if (mag > 30) strong++;
      const k =
        g[i - w - 1] - 2 * g[i - w] + g[i - w + 1] - 2 * g[i - 1] + 4 * c - 2 * g[i + 1] + g[i + w - 1] - 2 * g[i + w] + g[i + w + 1];
      kSum += Math.abs(k);
      const d0 = g[i - 1] + g[i + 1] - 2 * c;
      const d1 = g[i - w] + g[i + w] - 2 * c;
      const d2 = g[i - w - 1] + g[i + w + 1] - 2 * c;
      const d3 = g[i - w + 1] + g[i + w - 1] - 2 * c;
      e[0] += d0 * d0;
      e[1] += d1 * d1;
      e[2] += d2 * d2;
      e[3] += d3 * d3;
    }
  }
  jxx /= n;
  jyy /= n;
  jxy /= n;
  const dirE = [e[0] / n, e[1] / n, e[2] / n / 2, e[3] / n / 2];
  const coh = Math.sqrt((jxx - jyy) ** 2 + 4 * jxy * jxy) / (jxx + jyy + 1e-6);
  const sigma = (Math.sqrt(Math.PI / 2) * (kSum / n)) / 6;

  const hist = new Float64Array(256);
  let minSum = 0;
  let satSum = 0;
  let gSum = 0;
  for (let i = 0, p = 0; i < g.length; i++, p += 4) {
    hist[Math.max(0, Math.min(255, Math.floor(g[i])))]++;
    const mx = Math.max(data[p], data[p + 1], data[p + 2]);
    const mn = Math.min(data[p], data[p + 1], data[p + 2]);
    minSum += mn;
    satSum += (mx - mn) / (mx + 1);
    gSum += g[i];
  }
  const pct = (q) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc / g.length >= q) return i;
    }
    return 255;
  };
  const rbV = reblur(g, w, h, true);
  const rbH = reblur(g, w, h, false);
  const dMax = Math.max(...dirE);
  const dMin = Math.min(...dirE);

  return [
    Math.log(lv + 1),
    Math.log(lv / (varG + 1) + 1e-4),
    Math.log((lv + 1) / (lvHalf + 1)),
    coh,
    Math.log(sigma + 0.5),
    Math.sqrt(varG) / 255,
    (pct(0.98) - pct(0.02)) / 255,
    minSum / g.length / 255,
    satSum / g.length,
    gSum / g.length / 255,
    edges / n,
    strong / Math.max(1, edges),
    Math.log(dMax + 1),
    Math.log((dMin + 1) / (dMax + 1)),
    Math.max(rbV, rbH),
    Math.min(rbV, rbH),
  ];
}

export function centerPatch(image, size) {
  const { data, width: w, height: h } = image;
  const x0 = Math.floor((w - size) / 2);
  const y0 = Math.floor((h - size) / 2);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = ((y0 + y) * w + x0 + x) * 4;
      const v = Math.fround(Math.fround(0.2126 * data[p]) + Math.fround(0.7152 * data[p + 1]) + Math.fround(0.0722 * data[p + 2]));
      out[y * size + x] = Math.floor(Math.max(0, Math.min(255, v)));
    }
  }
  let s = 0;
  for (const v of out) s += v;
  const m = s / out.length;
  let s2 = 0;
  for (const v of out) s2 += (v - m) * (v - m);
  const sd = Math.sqrt(s2 / out.length);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - m) / (sd + 8);
  return out;
}

// 3x3 convolution, stride 2, zero padding, ReLU. The border of zeros in `pad` removes the
// bounds checks from the inner loop, which makes it several times faster.
function conv(input, size, cin, layer, cout) {
  const P = size + 2;
  const pad = new Float32Array(cin * P * P);
  for (let c = 0; c < cin; c++) {
    for (let y = 0; y < size; y++) {
      const from = (c * size + y) * size;
      pad.set(input.subarray(from, from + size), (c * P + y + 1) * P + 1);
    }
  }
  const out = Math.ceil(size / 2);
  const res = new Float32Array(cout * out * out);
  const { w, b } = layer;
  for (let o = 0; o < cout; o++) {
    const plane = res.subarray(o * out * out, (o + 1) * out * out);
    plane.fill(b[o]);
    for (let c = 0; c < cin; c++) {
      const k = (o * cin + c) * 9;
      const w0 = w[k], w1 = w[k + 1], w2 = w[k + 2], w3 = w[k + 3], w4 = w[k + 4];
      const w5 = w[k + 5], w6 = w[k + 6], w7 = w[k + 7], w8 = w[k + 8];
      for (let y = 0; y < out; y++) {
        let i = (c * P + 2 * y) * P;
        let j = y * out;
        for (let x = 0; x < out; x++, i += 2, j++) {
          const m = i + P;
          const n = m + P;
          plane[j] +=
            w0 * pad[i] + w1 * pad[i + 1] + w2 * pad[i + 2] +
            w3 * pad[m] + w4 * pad[m + 1] + w5 * pad[m + 2] +
            w6 * pad[n] + w7 * pad[n + 1] + w8 * pad[n + 2];
        }
      }
    }
    for (let j = 0; j < plane.length; j++) if (plane[j] < 0) plane[j] = 0;
  }
  return { data: res, size: out };
}

// Version 3 models read two planes: the patch and its Laplacian (edge pixels repeated), where blur shows.
function withLaplacian(patch, size) {
  const out = new Float32Array(2 * size * size);
  out.set(patch);
  for (let y = 0; y < size; y++) {
    const up = y > 0 ? -size : 0;
    const down = y < size - 1 ? size : 0;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const left = x > 0 ? 1 : 0;
      const right = x < size - 1 ? 1 : 0;
      out[size * size + i] = patch[i - left] + patch[i + right] + patch[i + up] + patch[i + down] - 4 * patch[i];
    }
  }
  return out;
}

function dense(x, { w, b }, outN) {
  const res = new Float64Array(outN);
  for (let o = 0; o < outN; o++) {
    let acc = b[o];
    for (let i = 0; i < x.length; i++) acc += w[o * x.length + i] * x[i];
    res[o] = acc;
  }
  return res;
}

export function predictQuality(model, features, patch) {
  let h = model.channels[0] === 2 ? withLaplacian(patch, model.patch) : patch;
  let size = model.patch;
  model.convs.forEach((layer, i) => {
    const r = conv(h, size, model.channels[i], layer, model.channels[i + 1]);
    h = r.data;
    size = r.size;
  });
  const cLast = model.channels[model.channels.length - 1];
  const pooled = [];
  for (let c = 0; c < cLast; c++) {
    let s = 0;
    for (let i = 0; i < size * size; i++) s += h[c * size * size + i];
    pooled.push(s / (size * size));
  }
  // Version 3 adds the strongest response of each channel after the averages.
  if (model.version >= 3) {
    for (let c = 0; c < cLast; c++) {
      let max = 0; // after ReLU nothing is below zero
      for (let i = 0; i < size * size; i++) if (h[c * size * size + i] > max) max = h[c * size * size + i];
      pooled.push(max);
    }
  }
  const z = features.map((f, i) => (f - model.mean[i]) / model.std[i]);
  const hidden = dense([...pooled, ...z], model.fc1, model.hidden).map((v) => (v > 0 ? v : 0));
  const logits = dense(hidden, model.fc2, model.classes.length);
  const top = Math.max(...logits);
  const ex = logits.map((v) => Math.exp(v - top));
  const sum = ex.reduce((a, v) => a + v, 0);
  return ex.map((v) => v / sum);
}

export function assessQuality(model, image) {
  if (!model || image.width < model.patch || image.height < model.patch) return null;
  const probs = predictQuality(model, qualityFeatures(image), centerPatch(image, model.patch));
  let best = 0;
  probs.forEach((p, i) => {
    if (p > probs[best]) best = i;
  });
  const out = { label: model.classes[best], confidence: probs[best], sharp: probs[0] };
  model.classes.forEach((c, i) => {
    out[c] = probs[i];
  });
  return out;
}

export const QUALITY_THRESHOLD = 0.6;

export const QUALITY_TEXT = {
  motion: { live: 'Hold the phone steady', photo: 'Blurred by shake' },
  defocus: { live: 'Out of focus: tap the face or step back a little', photo: 'Out of focus' },
  haze: { live: 'Looks hazy: wipe the lens', photo: 'Hazy: wipe the lens and retake' },
  noise: { live: 'Too dark for a clean photo: find more light', photo: 'Grainy: too dark' },
};

export function createQualityTracker({ need = 3, windowSize = 5, threshold = QUALITY_THRESHOLD } = {}) {
  const recent = [];
  return function update(q) {
    if (!q) {
      recent.length = 0;
      return null;
    }
    recent.push(q.confidence >= threshold ? q.label : 'unsure');
    while (recent.length > windowSize) recent.shift();
    const counts = {};
    for (const l of recent) counts[l] = (counts[l] ?? 0) + 1;
    for (const [label, count] of Object.entries(counts)) {
      if (label !== 'sharp' && label !== 'unsure' && count >= need) return label;
    }
    return null;
  };
}
