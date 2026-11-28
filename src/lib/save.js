// Getting a photo into the phone's Photos. A website cannot write there directly;
// the share sheet is the shortest path ("Save Image" on iPhone, "Save" / Photos on
// Android). Where the share sheet cannot take files, the photo downloads instead.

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

/**
 * @returns {Promise<'shared'|'downloaded'|'cancelled'>}
 */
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
      // Share failed for another reason (e.g. not allowed here): fall back to a download.
    }
  }
  download(blob, name);
  return 'downloaded';
}
