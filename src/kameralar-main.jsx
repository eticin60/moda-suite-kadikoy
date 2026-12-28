import React from 'react';
import ReactDOM from 'react-dom/client';
import KameralarApp from './pages/KameralarApp.jsx';
import './index.css';
import { keepFullscreen } from './lib/appShell';

keepFullscreen();
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <KameralarApp />
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
