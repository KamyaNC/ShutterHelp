// The one instruction, set large over the top of the frame, the way a photographer
// would call it out. "Perfect. Hold it" lights in the safelight colour.
export default function Instruction({ guidance, progress = 0 }) {
  const primary = guidance?.primary ?? { direction: 'wait', text: 'Point the camera at a person' };
  const tone = primary.direction === 'ok' ? 'ok' : primary.direction === 'noperson' ? 'idle' : 'hint';
  return (
    <div className={`instruction instruction-${tone}`}>
      <p key={primary.text} role="status" aria-live="polite">
        {primary.text}
      </p>
      {progress > 0 && (
        <span className="learn-bar" role="progressbar" aria-label="Learning who to follow" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </span>
      )}
    </div>
  );
}
