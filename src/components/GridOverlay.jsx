// Viewfinder overlay: composition grid, where the eyes should go (from the framing
// engine), where they are (from MediaPipe), who the subject is, and the phone's level.

const GRID_LINES = {
  thirds: [100 / 3, (100 * 2) / 3],
  golden: [38.2, 61.8],
};

export default function GridOverlay({ grid, guides, people, tilt }) {
  const lines = GRID_LINES[grid];
  const level = tilt != null && Math.abs(tilt) <= 1.5;
  const face = people?.face;
  const band = guides?.eyeBand;
  const targetX = guides?.targetX;

  return (
    <div className="overlay" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {lines &&
          lines.flatMap((p) => [
            <line key={`v${p}`} x1={p} y1="0" x2={p} y2="100" className="grid-line" />,
            <line key={`h${p}`} x1="0" y1={p} x2="100" y2={p} className="grid-line" />,
          ])}
        {/* Where the eyes should sit for this shot type. */}
        {band && (
          <rect x="0" y={band[0] * 100} width="100" height={(band[1] - band[0]) * 100} className="eye-band" />
        )}
        {targetX != null && (
          <line x1={targetX * 100} y1="0" x2={targetX * 100} y2="100" className="target-line" />
        )}
        {/* Everyone else in frame: faint, so you can see who you could tap to lock. */}
        {people?.faces
          ?.filter((_, i) => i !== people.subject)
          .map((f) => (
            <rect
              key={`${f.box.x.toFixed(3)}-${f.box.y.toFixed(3)}`}
              x={f.box.x * 100}
              y={f.box.y * 100}
              width={f.box.w * 100}
              height={f.box.h * 100}
              className="face-other"
            />
          ))}
        {/* The subject: the person the camera is shooting. Amber once you tapped them. */}
        {face && (
          <rect
            x={face.box.x * 100}
            y={face.box.y * 100}
            width={face.box.w * 100}
            height={face.box.h * 100}
            className={people?.locked ? 'face-box face-locked' : 'face-box'}
          />
        )}
        {face?.eyes && (
          <line
            x1={face.eyes.left.x * 100}
            y1={face.eyes.left.y * 100}
            x2={face.eyes.right.x * 100}
            y2={face.eyes.right.y * 100}
            className="eye-line"
          />
        )}
      </svg>

      <i className="corner tl" />
      <i className="corner tr" />
      <i className="corner bl" />
      <i className="corner br" />

      {tilt != null && (
        <div className={`level ${level ? 'level-ok' : ''}`}>
          <span className="level-label">
            {tilt > 0 ? '+' : ''}
            {tilt.toFixed(1)}°
          </span>
          <div className="level-line" style={{ transform: `rotate(${-tilt}deg)` }} />
        </div>
      )}
    </div>
  );
}
