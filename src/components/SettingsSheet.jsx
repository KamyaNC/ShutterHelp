import { haptic } from '../lib/haptics.js';
import Sheet, { Toggle } from './Sheet.jsx';

const GRIDS = [
  { id: 'thirds', label: 'Thirds' },
  { id: 'golden', label: 'Golden' },
  { id: 'off', label: 'Off' },
];
const EXPRESSIONS = [
  { id: 'smile', label: 'Smile' },
  { id: 'natural', label: 'Natural' },
  { id: 'off', label: 'Off' },
];
const CAMERA_MODES = [
  { id: 'auto', label: 'Auto' },
  { id: 'manual', label: 'Manual' },
];
const CAMERA_SETUPS = [
  { id: 'auto', label: 'Auto' },
  { id: 'handheld', label: 'Handheld' },
  { id: 'stand', label: 'Stand' },
];

// One choice out of a few, shown side by side.
function Choice({ label, hint, options, value, onPick }) {
  return (
    <div className="row">
      <span className="row-text">
        <span className="row-label">{label}</span>
        {hint && <span className="row-hint">{hint}</span>}
      </span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            className={value === option.id ? 'on' : ''}
            onClick={() => {
              haptic('tick');
              onPick(option.id);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SettingsSheet({ open, onClose, settings, update, voiceSupported, exposure, onEv, tiltNeedsPermission, onEnableTilt }) {
  const auto = settings.cameraMode === 'auto';

  return (
    <Sheet open={open} onClose={onClose} titleId="sheet-title" title="Settings" closeLabel="Done">
      <Choice label="Camera mode" hint="Manual turns off coaching and automatic controls" options={CAMERA_MODES} value={settings.cameraMode} onPick={(cameraMode) => update({ cameraMode })} />

      <section className="group">
        <h3>Taking the photo</h3>
        {auto && <Toggle
          id="t-capture"
          label="Auto-capture"
          hint="Takes the photo when the frame is right and their eyes are open"
          checked={settings.autoCapture}
          onChange={(v) => update({ autoCapture: v })}
        />}
        {auto && <Toggle
          id="t-steady"
          label="Shaky hands"
          hint="Waits for a still moment and takes a longer burst"
          checked={settings.steady}
          onChange={(v) => update({ steady: v })}
        />}
        {auto && <Choice label="Expression" hint="Smile asks for one and waits a moment" options={EXPRESSIONS} value={settings.expression} onPick={(expression) => update({ expression })} />}
        {auto && <Choice label="Camera setup" hint="Choose Stand if the phone is propped up" options={CAMERA_SETUPS} value={settings.cameraSetup} onPick={(cameraSetup) => update({ cameraSetup })} />}
        {auto && <Toggle
          id="t-ask"
          label="Ask what we are shooting"
          hint="Opens the mode list each time the camera starts"
          checked={settings.askMode}
          onChange={(v) => update({ askMode: v })}
        />}
      </section>
      <section className="group">
        <h3>Light and picture</h3>
        {auto && <Toggle
          id="t-exposure"
          label="Auto exposure"
          hint="Sets the brightness for the face"
          checked={settings.autoExposure}
          onChange={(v) => update({ autoExposure: v })}
        />}
        {auto && <Toggle
          id="t-look"
          label="Auto look"
          hint="Picks the colour look from the light around you"
          checked={settings.autoLook}
          onChange={(v) => update({ autoLook: v })}
        />}
        {(settings.cameraMode === 'manual' || !settings.autoExposure) && (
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
        <Choice label="Grid" options={GRIDS} value={settings.grid} onPick={(grid) => update({ grid })} />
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
      </section>
      <section className="group">
        <h3>Voice and assistant</h3>
        {auto && <Toggle
          id="t-voice"
          label="Voice guide"
          hint={voiceSupported ? 'Says each instruction out loud' : 'This browser cannot speak'}
          checked={settings.voice && voiceSupported}
          onChange={(v) => update({ voice: v })}
          disabled={!voiceSupported}
        />}
        <Toggle
          id="t-assistant"
          label="Assistant"
          hint="Only open questions go to Groq AI, plus a small picture if you ask about looks."
          checked={settings.assistant}
          onChange={(v) => update({ assistant: v })}
        />
        {settings.assistant && (
          <Toggle
            id="t-opentalk"
            label="Open conversation"
            hint="Light questions that are not about photos may go to Groq too, words only."
            checked={settings.openTalk}
            onChange={(v) => update({ openTalk: v })}
          />
        )}
      </section>
    </Sheet>
  );
}
