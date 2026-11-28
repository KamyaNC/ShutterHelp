// Last photo, shutter, camera switch: where the thumb already is.
const R = 44;
const C = 2 * Math.PI * R;

export default function ShutterRow({ onShutter, holdProgress, ready, latest, onOpenLatest, canSwitch, selfie, onSwitch }) {
  return (
    <div className="shutter-row">
      <button
        type="button"
        className="thumb"
        onClick={onOpenLatest}
        disabled={!latest}
        aria-label={latest ? 'Open your photos' : 'No photos yet'}
      >
        {latest && <img key={latest.id} src={latest.url} alt="" />}
      </button>

      <button
        type="button"
        className={`shutter ${ready ? 'shutter-ready' : ''}`}
        onClick={onShutter}
        aria-label="Take photo"
      >
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r={R} className="ring-track" />
          <circle
            cx="50"
            cy="50"
            r={R}
            className="ring-hold"
            style={{ strokeDasharray: C, strokeDashoffset: C * (1 - holdProgress) }}
          />
        </svg>
        <span className="shutter-core" />
      </button>

      <button
        type="button"
        className="glass icon-btn switch-btn"
        onClick={onSwitch}
        hidden={!canSwitch}
        aria-label={selfie ? 'Switch to the back camera' : 'Switch to the selfie camera'}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2" />
          <path d="M20 4v4h-4M4 20v-4h4" />
        </svg>
      </button>
    </div>
  );
}
