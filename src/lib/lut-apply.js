// CPU path for the 3D LUT: grades a photo when WebGL2 is unavailable.
// LUT layout matches grade.js buildLut(): index ((b·size + g)·size + r)·4.

export function identityLut(size) {
  const lut = new Uint8Array(size ** 3 * 4);
  const s = size - 1;
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        lut[i++] = Math.round((r / s) * 255);
        lut[i++] = Math.round((g / s) * 255);
        lut[i++] = Math.round((b / s) * 255);
        lut[i++] = 255;
      }
    }
  }
  return lut;
}

/** Grade ImageData in place with trilinear interpolation. */
export function applyLut(image, lut, size) {
  const { data } = image;
  const s = size - 1;
  const k = s / 255;
  const plane = size * size;
  for (let p = 0; p < data.length; p += 4) {
    const fr = data[p] * k;
    const fg = data[p + 1] * k;
    const fb = data[p + 2] * k;
    const r0 = Math.min(s - 1, fr | 0);
    const g0 = Math.min(s - 1, fg | 0);
    const b0 = Math.min(s - 1, fb | 0);
    const dr = fr - r0;
    const dg = fg - g0;
    const db = fb - b0;
    const base = (b0 * plane + g0 * size + r0) * 4;
    for (let c = 0; c < 3; c++) {
      const at = (o) => lut[base + o + c];
      const c00 = at(0) + (at(4) - at(0)) * dr;
      const c10 = at(size * 4) + (at(size * 4 + 4) - at(size * 4)) * dr;
      const c01 = at(plane * 4) + (at(plane * 4 + 4) - at(plane * 4)) * dr;
      const c11 = at((plane + size) * 4) + (at((plane + size) * 4 + 4) - at((plane + size) * 4)) * dr;
      const c0 = c00 + (c10 - c00) * dg;
      const c1 = c01 + (c11 - c01) * dg;
      data[p + c] = Math.round(c0 + (c1 - c0) * db);
    }
  }
  return image;
}
