// A touch you can feel. Android: the Vibration API. iPhone Safari has no vibration
// API, but since iOS 18 toggling a native <input type="checkbox" switch> plays the
// system haptic tick, so a hidden switch is flipped for the same feel.

const PATTERNS = { tap: 8, tick: 4, success: [12, 40, 18] };
let iosSwitch = null;

function iosTick() {
  if (typeof document === 'undefined') return;
  if (!iosSwitch) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitch = label;
  }
  iosSwitch.click();
}

/** @param {'tap'|'tick'|'success'} kind */
export function haptic(kind = 'tap') {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(PATTERNS[kind] ?? PATTERNS.tap);
    } else {
      iosTick();
      if (kind === 'success') setTimeout(iosTick, 60);
    }
  } catch {
    /* haptics are a nicety */
  }
}
