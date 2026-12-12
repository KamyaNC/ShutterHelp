import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/sofia-sans-extra-condensed/200.css';
import '@fontsource/sofia-sans-extra-condensed/400.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import App from './App.jsx';
import './styles.css';

if ('switch' in HTMLInputElement.prototype) document.documentElement.classList.add('switch-native');

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
