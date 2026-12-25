import { haptic } from '../lib/haptics.js';
import { ASK_LINE, MODES } from '../lib/modes.js';
import Sheet, { Toggle } from './Sheet.jsx';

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
  const pick = (id) => {
    haptic('tick');
    onPick(id);
  };

  return (
    <Sheet open={open} onClose={onClose} className="sheet picker" titleId="picker-title" title={ASK_LINE} closeLabel="Close">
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
      <Toggle id="steady-toggle" label="Shaky hands" hint="Waits for a still moment and takes a longer burst" checked={steady} onChange={onSteady} />
      <MicNote listen={listen} handsFree={handsFree} onHandsFree={onHandsFree} />
    </Sheet>
  );
}
