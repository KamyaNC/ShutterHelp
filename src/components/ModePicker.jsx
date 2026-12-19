import { useEffect, useRef } from 'react';
import { haptic } from '../lib/haptics.js';
import { ASK_LINE, MODES } from '../lib/modes.js';

function MicNote({ listen, handsFree, onHandsFree }) {
  if (!listen.supported && listen.state !== 'denied') return <p className="picker-note">Tap to choose. Voice control needs on-device speech, which this browser does not offer.</p>;
  if (listen.state === 'denied') return <p className="picker-note">Microphone is blocked. Allow it in the browser settings to talk to the camera.</p>;
  if (!handsFree)
    return (
      <button type="button" className="btn btn-quiet picker-mic" onClick={onHandsFree}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
        {listen.state === 'installing' ? 'Getting voice ready…' : 'Talk to me instead'}
      </button>
    );
  return (
    <p className="picker-note picker-live">
      <span className={listen.listening ? 'mic-dot on' : 'mic-dot'} aria-hidden="true" />
      {listen.listening ? 'Listening. Say “portrait”, “selfie” or “motion blur”' : 'Voice is on'}
    </p>
  );
}

export default function ModePicker({ open, current, onPick, onClose, steady, onSteady, listen, handsFree, onHandsFree }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const pick = (id) => {
    haptic('tick');
    onPick(id);
  };

  return (
    <dialog ref={ref} className="sheet picker" aria-labelledby="picker-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id="picker-title">{ASK_LINE}</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            Close
          </button>
        </div>
        <ul className="modes" role="list">
          {MODES.map((m) => (
            <li key={m.id}>
              <button type="button" className={`mode-row${current === m.id ? ' on' : ''}`} aria-pressed={current === m.id} onClick={() => pick(m.id)}>
                <span className="row-text">
                  <span className="row-label">{m.label}</span>
                  <span className="row-hint">{m.hint}</span>
                </span>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d={current === m.id ? 'M5 12l5 5 9-10' : 'M9 6l6 6-6 6'} />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <label className="row toggle-row" htmlFor="steady-toggle">
          <span className="row-text">
            <span className="row-label">Shaky hands</span>
            <span className="row-hint">Waits for a still moment and takes a longer burst</span>
          </span>
          <input id="steady-toggle" type="checkbox" switch="" role="switch" className="switch" checked={steady} onChange={(e) => onSteady(e.target.checked)} />
        </label>
        <MicNote listen={listen} handsFree={handsFree} onHandsFree={onHandsFree} />
      </div>
    </dialog>
  );
}
