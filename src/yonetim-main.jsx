import React from 'react';
import ReactDOM from 'react-dom/client';
import YonetimApp from './pages/YonetimApp.jsx';
import './index.css';
import { keepFullscreen } from './lib/appShell';
import { watchTables } from './lib/mobileTables';
import './yonetim.css';

keepFullscreen();
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <YonetimApp />
  </React.StrictMode>
);
watchTables();
