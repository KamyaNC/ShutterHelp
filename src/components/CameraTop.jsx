import { SHOT_LIST } from '../lib/shots.js';

const SCENE_NAMES = {
  daylight: 'Daylight',
  golden: 'Golden hour',
  overcast: 'Overcast',
  indoor: 'Indoors',
  lowlight: 'Low light',
  backlit: 'Backlit',
};

// The top of the viewfinder: close, the shot type, what light the camera reads, settings.
export default function CameraTop({ onBack, shotId, onShot, scene, onSettings }) {
  return (
    <header className="cam-top">
      <button type="button" className="glass icon-btn" onClick={onBack} aria-label="Close camera and go back">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      <label className="glass shot-pick">
        <span className="sr-only">Shot type</span>
        <select value={shotId} onChange={(e) => onShot(e.target.value)}>
          {SHOT_LIST.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </label>

      <span className="scene-chip" role="status" aria-live="polite" hidden={!scene}>
        {SCENE_NAMES[scene] ?? ''}
      </span>

      <button type="button" className="glass icon-btn" onClick={onSettings} aria-label="Camera settings">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
        </svg>
      </button>
    </header>
  );
}
