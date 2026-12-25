import { useEffect, useRef, useState } from 'react';
import { photoName, savePhoto, savePhotos } from '../lib/save.js';
import { haptic } from '../lib/haptics.js';
import { burstText, proofRows } from '../lib/proof.js';
import { QUALITY_TEXT, QUALITY_THRESHOLD } from '../lib/quality.js';

const LOOK_NAMES = { natural: 'Natural', rich: 'Rich', warm: 'Warm', cool: 'Cool', mono: 'Mono', noir: 'Noir' };

export default function Viewer({ photos, index, onIndex, onClose, onDelete, remote }) {
  const photo = photos[index];
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const [asked, setWhy] = useState(false);
  const rows = proofRows(photo);
  const why = asked && rows.length > 0; // an older photo has nothing to show
  const start = useRef(null);
  const flaw = photo.quality && photo.quality.label !== 'sharp' && photo.quality.confidence >= QUALITY_THRESHOLD ? QUALITY_TEXT[photo.quality.label]?.photo : null;
  const ref = useRef(null);

  useEffect(() => {
    setConfirm(false);
    setNote('');
  }, [photo.id]); // after a delete the next photo has the same index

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

  const remove = () => {
    if (!confirm) return setConfirm(true);
    haptic('tap');
    onDelete(photo.id);
  };
  useEffect(() => {
    // "Yes" and "no" count only while the question is open.
    if (remote) remote.current = { remove, answer: (yes) => confirm && (yes ? remove() : setConfirm(false)) };
  });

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
        onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
        onPointerCancel={() => (start.current = null)}
        onPointerUp={(e) => {
          if (start.current == null) return;
          const dx = e.clientX - start.current.x;
          const dy = e.clientY - start.current.y;
          start.current = null;
          if (dy > 90 && dy > Math.abs(dx) * 1.5) return onClose();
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

      <div className="viewer-foot">
        {why && (
          <section className="viewer-why" id="why" aria-label="Why this shot">
            <h2>
              Framing <b>{photo.proof.score}</b> of 100
            </h2>
            <ul>
              {rows.map((r) => (
                <li key={r.text} className={r.ok ? 'ok' : 'off'}>
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path d={r.ok ? 'M5 12.5l4.5 4.5L19 7.5' : 'M6 12h12'} />
                  </svg>
                  {r.text}
                </li>
              ))}
            </ul>
            <p>{burstText(photo.proof)} Measured on this phone.</p>
          </section>
        )}

        {flaw && !note && !why && <p className="viewer-flaw">{flaw}</p>}

        <div className="viewer-actions">
          <button
            type="button"
            className={`btn ${confirm ? 'btn-danger' : 'btn-quiet'}`}
            onClick={remove}
          >
            {confirm ? 'Tap again to delete' : 'Delete'}
          </button>
          {rows.length > 0 && (
            <button type="button" className="btn btn-quiet" aria-expanded={why} aria-controls="why" onClick={() => setWhy(!why)}>
              Why this shot
            </button>
          )}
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
    </div>
  );
}
