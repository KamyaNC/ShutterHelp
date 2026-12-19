export default function Instruction({ guidance, progress = 0, loaded = 0, stand = false, tag = null }) {
  const primary = guidance?.primary ?? { direction: 'wait', text: 'Point the camera at a person' };
  const tone = primary.direction === 'ok' ? 'ok' : ['noperson', 'loading'].includes(primary.direction) ? 'idle' : 'hint';
  return (
    <div className={`instruction instruction-${tone}${stand ? ' instruction-stand' : ''}`}>
      {stand && <span className="mode-tag">Stand mode · directions are for the person</span>}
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
      {guidance?.advice && (
        <span className="advice" key={guidance.advice}>
          {guidance.advice}
        </span>
      )}
      {progress > 0 && (
        <span className="learn-bar" role="progressbar" aria-label="Learning who to follow" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </span>
      )}
    </div>
  );
}
