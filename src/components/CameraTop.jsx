const SCENE_NAMES = {
  daylight: 'Daylight',
  golden: 'Golden hour',
  overcast: 'Overcast',
  indoor: 'Indoors',
  lowlight: 'Low light',
  backlit: 'Backlit',
};

export default function CameraTop({ onBack, mode, onMode, scene, onSettings, mic, assistant }) {
  return (
    <header className="cam-top">
      <button type="button" className="glass icon-btn" onClick={onBack} aria-label="Close camera and go back">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>

      <button type="button" className="glass mode-btn" onClick={onMode} aria-label={`Mode: ${mode}. Change what we are shooting`}>
        {mode}
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      <span className="scene-chip" role="status" aria-live="polite" hidden={!scene}>
        {SCENE_NAMES[scene] ?? ''}
      </span>

      <span className="cam-top-end">
        {assistant && (
          <button
            type="button"
            className={`glass icon-btn ai-btn${assistant.on ? ' on' : ''}`}
            onClick={assistant.onToggle}
            aria-pressed={assistant.on}
            aria-label={assistant.on ? 'Turn the smart assistant off' : 'Turn the smart assistant on'}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
              <path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
              {!assistant.on && <path d="M4 4l16 16" />}
            </svg>
          </button>
        )}
        {mic.supported && (
          <button
            type="button"
            className={`glass icon-btn mic-btn${mic.on ? ' on' : ''}`}
            onClick={mic.onToggle}
            aria-pressed={mic.on}
            aria-label={mic.on ? 'Stop listening' : 'Talk to the camera'}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
              {!mic.on && <path d="M4 4l16 16" />}
            </svg>
          </button>
        )}
      <button type="button" className="glass icon-btn" onClick={onSettings} aria-label="Camera settings">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
        </svg>
      </button>
      </span>
    </header>
  );
}
