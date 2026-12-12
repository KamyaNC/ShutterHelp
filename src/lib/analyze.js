const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function analyzeFrame(image, { gain = 1 } = {}) {
  const { data, width, height } = image;
  const n = width * height;
  const histogram = new Array(32).fill(0);
  const rowMean = new Float64Array(height);
  let sum = 0;
  let low = 0;
  let high = 0;
  let sunX = 0;
  let sunY = 0;
  let sunCount = 0;

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const l = Math.min(255, luma(data[i], data[i + 1], data[i + 2]) * gain);
      rowSum += l;
      histogram[Math.min(31, l >> 3)]++;
      if (l <= 8) low++;
      if (l >= 250) {
        high++;
        sunX += x;
        sunY += y;
        sunCount++;
      }
    }
    rowMean[y] = rowSum / width;
    sum += rowSum;
  }

  let best = 0;
  let bestRow = Math.floor(height / 2);
  const margin = Math.max(1, Math.floor(height * 0.05));
  for (let y = margin; y < height - margin; y++) {
    const edge = Math.abs(rowMean[y - 1] - rowMean[y]);
    if (edge > best) {
      best = edge;
      bestRow = y;
    }
  }

  const sunFrac = sunCount / n;
  const sunFound = sunCount >= 3 && sunFrac < 0.08;

  return {
    mean: sum / n / 255,
    clipLow: low / n,
    clipHigh: high / n,
    histogram: histogram.map((c) => c / n),
    horizon: { y: bestRow / height, confidence: Math.min(1, best / 40) },
    sun: sunFound
      ? { found: true, x: (sunX / sunCount + 0.5) / width, y: (sunY / sunCount + 0.5) / height }
      : { found: false, x: 0, y: 0 },
  };
}

export function measureRegion(image, box, { gain = 1 } = {}) {
  const { data, width, height } = image;
  const x0 = Math.max(0, Math.floor(box.x * width));
  const x1 = Math.min(width, Math.ceil((box.x + box.w) * width));
  const y0 = Math.max(0, Math.floor(box.y * height));
  const y1 = Math.min(height, Math.ceil((box.y + box.h) * height));
  let n = 0;
  let sum = 0;
  let high = 0;
  let low = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      const l = Math.min(255, luma(data[i], data[i + 1], data[i + 2]) * gain);
      sum += l;
      if (l >= 250) high++;
      if (l <= 8) low++;
      n++;
    }
  }
  if (!n) return null;
  return { mean: sum / n / 255, clipHigh: high / n, clipLow: low / n };
}

export function skinBox(features) {
  if (!features?.hasFace) return null;
  const { faceBox, eyes, chinY } = features;
  return {
    x: faceBox.x + faceBox.w * 0.22,
    y: eyes.y,
    w: faceBox.w * 0.56,
    h: Math.max(0.005, (chinY - eyes.y) * 0.8),
  };
}
