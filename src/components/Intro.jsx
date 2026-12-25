import Mark from './Mark.jsx';

const CALLS = ['Step back a little', 'Tilt the phone down', 'Waiting for open eyes', 'Perfect. Hold it'];

// A drawn viewfinder that shows the whole idea: a person, the marks on their face, the advice.
function Viewfinder() {
  return (
    <div className="vf" aria-hidden="true">
      <svg className="vf-person" viewBox="0 0 120 160" preserveAspectRatio="xMidYMax meet">
        <path d="M14 160c2-34 20-50 46-50s44 16 46 50z" />
        <ellipse cx="60" cy="68" rx="26" ry="32" />
        <path className="vf-face" d="M26 46V30h16M78 30h16v16M94 92v16H78M42 108H26V92" />
        <path className="vf-face vf-face-ok" d="M26 46V30h16M78 30h16v16M94 92v16H78M42 108H26V92" />
      </svg>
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
    <div className="intro">
      <header className="intro-brand">
        <Mark size={24} />
        <span>ShutterHelp</span>
      </header>

      <main className="intro-main">
        <Viewfinder />
        <div className="intro-copy">
          <h1>Portraits, taken at the right moment.</h1>
          <p className="intro-lede">Tell it what you’re shooting. It tells you how to hold the phone and takes the photo when the frame is right.</p>
          {error && (
            <p className="intro-error" role="alert">
              {error}
            </p>
          )}
          <div className="intro-actions">
            <button type="button" className="btn btn-primary" onClick={() => onStart('environment')} disabled={opening}>
              {opening ? 'Opening camera…' : 'Open camera'}
            </button>
            <button type="button" className="btn" onClick={() => onStart('user')} disabled={opening}>
              Selfie
            </button>
          </div>
          <p className="intro-fine">People only. Your photos are kept on this phone.</p>
        </div>
      </main>
    </div>
  );
}
