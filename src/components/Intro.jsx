import Mark from './Mark.jsx';

// The start screen: what the camera does, shown with its own words. The viewfinder
// calls out instructions in turn until the moment is right, as it does live.
const CALLS = ['Step back a little', 'Tilt the phone down', 'Waiting for open eyes', 'Perfect. Hold it'];

function Viewfinder() {
  return (
    <div className="vf" aria-hidden="true">
      <i className="vf-corner tl" />
      <i className="vf-corner tr" />
      <i className="vf-corner bl" />
      <i className="vf-corner br" />
      <div className="vf-band" />
      <div className="vf-calls">
        {CALLS.map((c, i) => (
          <span key={c} className={`vf-call ${i === CALLS.length - 1 ? 'vf-call-ok' : ''}`} style={{ '--i': i }}>
            {c}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function Intro({ onStart, status, error }) {
  const opening = status === 'starting';
  return (
    <div className="intro grained">
      <header className="intro-brand">
        <Mark size={24} />
        <span>ShutterHelp</span>
      </header>

      <main className="intro-main">
        <div className="intro-copy">
          <h1>Portraits, taken at the right moment.</h1>
          <p className="intro-lede">It frames, lights and takes the photo when they’re ready.</p>
          <div className="intro-actions">
            <button type="button" className="btn btn-primary" onClick={() => onStart('environment')} disabled={opening}>
              {opening ? 'Opening camera…' : 'Open camera'}
            </button>
            <button type="button" className="btn" onClick={() => onStart('user')} disabled={opening}>
              Selfie
            </button>
          </div>
          {error && (
            <p className="intro-error" role="alert">
              {error}
            </p>
          )}
          <p className="intro-fine">People only. Your photos stay on this phone until you save them.</p>
        </div>
        <Viewfinder />
      </main>
    </div>
  );
}
