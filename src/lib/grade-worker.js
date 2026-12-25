// The heavy parts of a photo, away from the main thread: grading and encoding a taken picture
// (reading it back for the JPEG encoder would freeze the preview), and scoring its quality.
import { createGradeRenderer } from './gl-grade.js';
import { assessQuality } from './quality.js';

let renderer = null;
let model = null;

self.onmessage = async ({ data: { id, image, lut, size, mirror, score } }) => {
  try {
    if (score) {
      model ??= (await import('./quality-model.json')).default;
      self.postMessage({ id, value: assessQuality(model, score) });
      return;
    }
    renderer ??= createGradeRenderer(new OffscreenCanvas(1, 1));
    if (!renderer.supported) throw new Error('no webgl2');
    renderer.setLut(lut, size);
    self.postMessage({ id, value: await renderer.toBlob(image, { mirror }) });
  } catch (e) {
    self.postMessage({ id, error: String(e?.message ?? e) });
  } finally {
    image?.close?.();
  }
};
