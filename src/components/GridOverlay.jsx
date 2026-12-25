const GRID_LINES = {
  thirds: [100 / 3, (100 * 2) / 3],
  golden: [38.2, 61.8],
};

const CORNERS = ['tl', 'tr', 'bl', 'br'];

// Four corner brackets moved by transform only, so they glide with the face without layout work.
function FaceMarks({ box, on }) {
  return (
    <div className={`marks${on ? ' marks-on' : ''}`}>
      {CORNERS.map((c) => (
        <i
          key={c}
          className={`mark-at mark-${c}`}
          style={{ transform: `translate(${(box.x + (c[1] === 'r' ? box.w : 0)) * 100}%, ${(box.y + (c[0] === 'b' ? box.h : 0)) * 100}%)` }}
        />
      ))}
    </div>
  );
}

export default function GridOverlay({ grid, guides, people, tilt, ready }) {
  const lines = GRID_LINES[grid];
  const level = tilt != null && Math.abs(tilt) <= 1.5;
  const face = people?.face;
  const targetX = guides?.targetX;

  return (
    <div className="overlay" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        {lines &&
          lines.flatMap((p) => [
            <line key={`v${p}`} x1={p} y1="0" x2={p} y2="100" className="grid-line" />,
            <line key={`h${p}`} x1="0" y1={p} x2="100" y2={p} className="grid-line" />,
          ])}
        {targetX != null && (
          <line x1={targetX * 100} y1="0" x2={targetX * 100} y2="100" className="target-line" />
        )}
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
        {face && (
          <rect
            x={face.box.x * 100}
            y={face.box.y * 100}
            width={face.box.w * 100}
            height={face.box.h * 100}
            // Not drawn (the marks below are); it keeps the box's place for the test rig.
            className={people?.locked ? 'face-box face-locked' : 'face-box'}
          />
        )}
      </svg>

      {face && <FaceMarks box={face.box} on={ready || people?.locked} />}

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
