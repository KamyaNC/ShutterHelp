// Grab a full-resolution JPEG from the live video, applying the software gain if any.
export function captureFrame(video, { gain = 1, quality = 0.92 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  if (gain !== 1) ctx.filter = `brightness(${gain})`;
  ctx.drawImage(video, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Capture failed'))), 'image/jpeg', quality);
  });
}
