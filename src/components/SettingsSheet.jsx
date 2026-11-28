import { useEffect, useRef } from 'react';
import { haptic } from '../lib/haptics.js';

const GRIDS = [
  { id: 'thirds', label: 'Thirds' },
  { id: 'golden', label: 'Golden' },
  { id: 'off', label: 'Off' },
];

// A native switch: iPhone plays its own haptic tick when it flips; Android vibrates.
function Toggle({ id, label, hint, checked, onChange, disabled }) {
  return (
    <label className="row toggle-row" htmlFor={id}>
      <span className="row-text">
        <span className="row-label">{label}</span>
        <span className="row-hint">{hint}</span>
      </span>
      <input
        id={id}
        type="checkbox"
        switch=""
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          haptic('tick');
          onChange(e.target.checked);
        }}
      />
    </label>
  );
}

export default function SettingsSheet({ open, onClose, settings, update, voiceSupported, exposure, onEv, tiltNeedsPermission, onEnableTilt, gpu }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="sheet-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 id="sheet-title">Camera</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            Done
          </button>
        </div>

        <Toggle
          id="t-capture"
          label="Auto-capture"
          hint="Takes the photo when the frame is right and their eyes are open"
          checked={settings.autoCapture}
          onChange={(v) => update({ autoCapture: v })}
        />
        <Toggle
          id="t-exposure"
          label="Auto exposure"
          hint="Meters the face and sets the light"
          checked={settings.autoExposure}
          onChange={(v) => update({ autoExposure: v })}
        />
        <Toggle
          id="t-look"
          label="Auto look"
          hint="Picks the colour look from the light around you"
          checked={settings.autoLook}
          onChange={(v) => update({ autoLook: v })}
        />
        <Toggle
          id="t-voice"
          label="Voice guide"
          hint={voiceSupported ? 'Says each instruction out loud' : 'This browser cannot speak'}
          checked={settings.voice && voiceSupported}
          onChange={(v) => update({ voice: v })}
          disabled={!voiceSupported}
        />

        {!settings.autoExposure && (
          <label className="row ev-row" htmlFor="ev">
            <span className="row-text">
              <span className="row-label">Exposure</span>
              <span className="row-hint">
                {exposure.value > 0 ? '+' : ''}
                {exposure.value.toFixed(1)} EV
              </span>
            </span>
            <input
              id="ev"
              type="range"
              min={exposure.min}
              max={exposure.max}
              step={exposure.step}
              value={exposure.value}
              onChange={(e) => onEv(Number(e.target.value))}
            />
          </label>
        )}

        <div className="row">
          <span className="row-text">
            <span className="row-label">Grid</span>
          </span>
          <div className="seg" role="radiogroup" aria-label="Grid">
            {GRIDS.map((g) => (
              <button
                key={g.id}
                type="button"
                role="radio"
                aria-checked={settings.grid === g.id}
                className={settings.grid === g.id ? 'on' : ''}
                onClick={() => {
                  haptic('tick');
                  update({ grid: g.id });
                }}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        {tiltNeedsPermission && (
          <div className="row">
            <span className="row-text">
              <span className="row-label">Level</span>
              <span className="row-hint">Lets the camera tell you when the phone is straight</span>
            </span>
            <button type="button" className="text-btn" onClick={onEnableTilt}>
              Turn on
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
