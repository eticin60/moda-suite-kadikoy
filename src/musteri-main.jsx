import React from 'react';
import ReactDOM from 'react-dom/client';
import MusteriApp from './pages/MusteriApp.jsx';
import './index.css';

// BAKIM MODU (16.12.2026, sahibi istedi): Arka Bahçe / otel misafiri girişi güncelleme bitene kadar kapalı.
// Misafirlere gönderilmiş linkler çalışmaya devam eder: masa QR menüsü (?masa), oda QR (?oda),
// online check-in (?checkin) ve hediye kartı (?odul). Açmak için PORTAL_MAINTENANCE = false.
const PORTAL_MAINTENANCE = true;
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

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {PORTAL_MAINTENANCE && !allowedLink ? <Maintenance /> : <MusteriApp />}
  </React.StrictMode>
);
