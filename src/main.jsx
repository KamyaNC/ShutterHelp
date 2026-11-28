import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/sofia-sans-extra-condensed/200.css';
import '@fontsource/sofia-sans-extra-condensed/400.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import App from './App.jsx';
import './styles.css';

// iPhone (Safari 17.4+) has a native switch control that plays the system haptic when
// flipped; keep it native there and draw our own elsewhere.
if ('switch' in HTMLInputElement.prototype) document.documentElement.classList.add('switch-native');

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
