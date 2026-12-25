import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/sofia-sans-extra-condensed/200.css';
import '@fontsource/sofia-sans-extra-condensed/400.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import App from './App.jsx';
import * as detector from './lib/people-engine.js';
import { loadSettings } from './lib/settings.js';
import './styles.css';

if ('switch' in HTMLInputElement.prototype) document.documentElement.classList.add('switch-native');

let storage = null;
try {
  storage = window.localStorage;
} catch {
}
if (loadSettings(storage).cameraMode === 'auto' && !navigator.connection?.saveData) detector.load();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
