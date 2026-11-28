import { useCallback, useState } from 'react';
import { loadSettings, saveSettings } from '../lib/settings.js';

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** @returns {[import('../lib/settings.js').DEFAULT_SETTINGS, (patch: object) => void]} */
export function useSettings() {
  const [settings, setSettings] = useState(() => loadSettings(storage()));
  const update = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(storage(), next);
      return next;
    });
  }, []);
  return [settings, update];
}
