const pad = (n) => String(n).padStart(2, '0');

export function photoName(d = new Date()) {
  return `ShutterHelp_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.jpg`;
}

function browserDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function savePhoto(
  blob,
  name,
  { nav = globalThis.navigator, File: FileCtor = globalThis.File, download = browserDownload } = {},
) {
  const file = new FileCtor([blob], name, { type: 'image/jpeg' });
  if (nav?.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file] });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, name);
  return 'downloaded';
}

export async function savePhotos(
  items,
  { nav = globalThis.navigator, File: FileCtor = globalThis.File, download = browserDownload } = {},
) {
  const files = items.map(({ blob, name }) => new FileCtor([blob], name, { type: 'image/jpeg' }));
  if (files.length && nav?.canShare?.({ files })) {
    try {
      await nav.share({ files });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
    }
  }
  items.forEach(({ blob, name }) => download(blob, name));
  return 'downloaded';
}
