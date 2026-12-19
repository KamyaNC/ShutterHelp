import { useEffect, useRef, useState } from 'react';
import { photoName, savePhoto, savePhotos } from '../lib/save.js';
import { haptic } from '../lib/haptics.js';
import { QUALITY_TEXT, QUALITY_THRESHOLD } from '../lib/quality.js';

const LOOK_NAMES = { natural: 'Natural', rich: 'Rich', warm: 'Warm', cool: 'Cool', mono: 'Mono', noir: 'Noir' };

export default function Viewer({ photos, index, onIndex, onClose, onDelete }) {
  const photo = photos[index];
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const start = useRef(null);
  const flaw = photo.quality && photo.quality.label !== 'sharp' && photo.quality.confidence >= QUALITY_THRESHOLD ? QUALITY_TEXT[photo.quality.label]?.photo : null;
  const ref = useRef(null);

  useEffect(() => {
    setConfirm(false);
    setNote('');
  }, [index]);

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onIndex(Math.min(photos.length - 1, index + 1));
      if (e.key === 'ArrowLeft') onIndex(Math.max(0, index - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length, onClose, onIndex]);

  const save = async () => {
    haptic('tap');
    const r = await savePhoto(photo.blob, photoName(new Date(photo.createdAt)));
    if (r === 'shared') setNote('Saved');
    if (r === 'downloaded') setNote('Downloaded');
  };

  const saveAll = async () => {
    haptic('tap');
    const r = await savePhotos(photos.map((p) => ({ blob: p.blob, name: photoName(new Date(p.createdAt)) })));
    if (r === 'shared') setNote(`Saved ${photos.length} photos`);
    if (r === 'downloaded') setNote('Downloaded');
  };

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Your photos" ref={ref} tabIndex={-1}>
      <div
        className="viewer-stage"
        onPointerDown={(e) => (start.current = e.clientX)}
        onPointerUp={(e) => {
          if (start.current == null) return;
          const dx = e.clientX - start.current;
          start.current = null;
          if (dx < -50 && index < photos.length - 1) onIndex(index + 1);
          if (dx > 50 && index > 0) onIndex(index - 1);
        }}
      >
        <img key={photo.id} src={photo.url} alt={`Photo ${index + 1} of ${photos.length}`} draggable="false" />
      </div>

      <div className="viewer-top">
        <button type="button" className="glass icon-btn" onClick={onClose} aria-label="Back to the camera">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </button>
        <span className="viewer-count">
          {index + 1} of {photos.length}
          {photo.look ? `, ${LOOK_NAMES[photo.look] ?? photo.look}` : ''}
        </span>
        <span className="viewer-note" role="status" aria-live="polite">
          {note}
        </span>
      </div>

      {flaw && !note && <p className="viewer-flaw">{flaw}</p>}

      <div className="viewer-actions">
        <button
          type="button"
          className={`btn ${confirm ? 'btn-danger' : 'btn-quiet'}`}
          onClick={() => {
            if (!confirm) return setConfirm(true);
            haptic('tap');
            onDelete(photo.id);
          }}
        >
          {confirm ? 'Tap again to delete' : 'Delete'}
        </button>
        {photos.length > 1 && (
          <button type="button" className="btn btn-quiet" onClick={saveAll}>
            Save all ({photos.length})
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={save}>
          Save to Photos
        </button>
      </div>
    </div>
  );
}
