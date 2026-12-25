import { useLayoutEffect, useRef, useState } from 'react';

// The words sit above the face, or below it when that covers less of it, measured on screen.
// Changing place takes a clear gain, so a face near the line does not make them jump to and fro.
function useBelow(face, card) {
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const el = card.current;
    const stage = el?.closest('main')?.querySelector('.stage');
    if (!face || !stage) return setBelow(false);
    const r = stage.getBoundingClientRect();
    const words = el.getBoundingClientRect();
    // Beside the picture there is nothing to get out of the way of.
    if (words.right < r.left + face.x * r.width || words.left > r.left + (face.x + face.w) * r.width) return undefined;
    const css = getComputedStyle(el);
    const faceTop = r.top + face.y * r.height;
    const faceBottom = faceTop + face.h * r.height;
    const covered = (top, spare = 0) => Math.max(0, Math.min(faceBottom + spare, top + words.height) - Math.max(faceTop - spare, top));
    const top = parseFloat(css.getPropertyValue('--words-end')) || 0;
    const low = window.innerHeight - (parseFloat(css.getPropertyValue('--words-low')) || 0) - words.height;
    // Going back up asks for some clear air, not just a bare miss.
    return setBelow((was) => (was ? covered(low) < covered(top, 24) : covered(low) < covered(top)));
  });
  return below;
}

export default function Instruction({ guidance, progress = 0, loaded = 0, stand = false, tag = null, face = null }) {
  const card = useRef(null);
  const below = useBelow(face, card);
  const primary = guidance?.primary ?? { direction: 'wait', text: 'Point the camera at a person' };
  const tone = primary.direction === 'ok' ? 'ok' : ['noperson', 'loading'].includes(primary.direction) ? 'idle' : 'hint';
  return (
    <div className={`instruction instruction-${tone}${stand ? ' instruction-stand' : ''}${below ? ' instruction-below' : ''}`}>
      <div className="say-card" ref={card}>
      {stand && <span className="mode-tag">Stand mode · for them</span>}
      {tag && <span className="mode-tag">{tag}</span>}
      {primary.direction === 'loading' && <span className="detector-loader" aria-hidden="true" />}
      <p key={primary.text} role="status" aria-live="polite">
        {primary.text}
      </p>
      {primary.direction === 'loading' && loaded > 0 && loaded < 1 && (
        <span className="learn-bar" role="progressbar" aria-label="Preparing person detector" aria-valuenow={Math.round(loaded * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${loaded})` }} />
        </span>
      )}
      {progress > 0 && (
        <span className="learn-bar" role="progressbar" aria-label="Learning who to follow" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </span>
      )}
      </div>
      {guidance?.advice && (
        <span className="advice" key={guidance.advice}>
          {guidance.advice}
        </span>
      )}
    </div>
  );
}
