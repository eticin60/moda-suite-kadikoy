import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import MusteriApp from './pages/MusteriApp.jsx';
import { supabase } from './lib/supabaseClient';
import './index.css';
import { keepFullscreen } from './lib/appShell';

// BAKIM EKRANI (16.12.2026, sahibi istedi): üye/misafir girişi, yeni giriş sistemi veritabanına kurulana kadar kapalı.
// 052_after_publish_guest_sessions.sql çalışınca guest_session_info bulunur ve sayfa kendiliğinden açılır.
// Misafirlere gönderilmiş linkler her durumda çalışır: ?masa, ?oda, ?checkin, ?odul.
const params = new URLSearchParams(window.location.search);
const allowedLink = ['masa', 'oda', 'checkin', 'odul'].some((k) => params.get(k));

function Maintenance() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0b1426] text-white px-6">
      <div className="max-w-md w-full text-center space-y-4">
        <div className="text-5xl" aria-hidden="true">🛠️</div>
        <h1 className="text-2xl font-bold">Misafir girişi kısa süreliğine kapalı</h1>
        <p className="text-gray-300">
          Arka Bahçe ve otel misafiri girişini yeniliyoruz. Bu sürede rezervasyon ve sorularınız için bize WhatsApp'tan ya da resepsiyondan ulaşabilirsiniz.
        </p>
        <p className="text-gray-400 text-sm">
          Guest and café login is temporarily closed for an update. Please contact us via WhatsApp or the reception.
        </p>
        <a href="/" className="inline-block mt-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold">Ana sayfaya dön</a>
      </div>
    </main>
  );
}

function Portal() {
  const [state, setState] = useState(allowedLink ? 'open' : 'checking');
  useEffect(() => {
    if (state !== 'checking') return;
    // PGRST202: işlev veritabanında yok (052 henüz çalışmadı). Bağlantı hatasında sayfa kapatılmaz.
    supabase.rpc('guest_session_info', { p_token: '' })
      .then(({ error }) => setState(error?.code === 'PGRST202' ? 'closed' : 'open'), () => setState('open'));
  }, [state]);
  if (state === 'checking') return <main className="min-h-screen bg-[#0b1426]" aria-busy="true" />;
  return state === 'closed' ? <Maintenance /> : <MusteriApp />;
}

keepFullscreen();
ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Portal />
  </React.StrictMode>
);
