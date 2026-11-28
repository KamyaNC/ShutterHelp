// Guidance drawn like a real viewfinder: an arrow on the edge of the frame that points
// the way to move, and a readout strip along the bottom with a lamp and score ticks.

const ROTATIONS = { right: 0, down: 90, left: 180, up: 270 };

function EdgeArrow({ direction }) {
  return (
    <div className={`edge edge-${direction}`} aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        width="44"
        height="44"
        style={{ transform: `rotate(${ROTATIONS[direction]}deg)` }}
      >
        <path d="M8 3l9 9-9 9" />
      </svg>
    </div>
  );
}

function TurnArrow({ direction }) {
  return (
    <div className={`turn turn-${direction}`} aria-hidden="true">
      <svg viewBox="0 0 48 48" width="56" height="56">
        <path d="M10 28a15 15 0 1 0 6-13" />
        <path d="M8 8l8 7-9 4" />
      </svg>
    </div>
  );
}

// Arrows drawn on the camera view.
export default function HintArrows({ guidance }) {
  if (!guidance) return null;
  const { primary } = guidance;
  return (
    <>
      {['left', 'right', 'up', 'down'].includes(primary.direction) && (
        <EdgeArrow direction={primary.direction} />
      )}
      {(primary.direction === 'cw' || primary.direction === 'ccw') && (
        <TurnArrow direction={primary.direction} />
      )}
    </>
  );
}
