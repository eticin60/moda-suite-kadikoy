import React, { useEffect, useState } from 'react';
import { QrCode, Search, CheckCircle2, Gift, BarChart3, Camera } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const COUPON_API = 'https://moda-suite-kadikoy.vercel.app/api/coupon';

export function CouponsPanel({ staffName = 'Personel' }) {
  const [coupons, setCoupons] = useState([]);
  const [searchCode, setSearchCode] = useState('');
  const [msg, setMsg] = useState('');
  const [scanning, setScanning] = useState(false);

  const loadCoupons = async () => {
    const { data } = await supabase
      .from('automation_logs')
      .select('id,status,details,created_at')
      .eq('job_name', 'guest_coupon')
      .order('created_at', { ascending: false })
      .limit(100);
    if (Array.isArray(data)) setCoupons(data);
  };

  useEffect(() => { void loadCoupons(); }, []);

  const handleRedeem = async (code) => {
    setMsg('');
    const r = await fetch(COUPON_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'redeem', code, staff_name: staffName }),
    });
    const d = await r.json();
    if (!r.ok || !d.ok) { setMsg(`⚠️ ${d.error || 'İşlem başarısız'}`); return; }
    setMsg(`✅ ${code} kuponu kullanıldı olarak işaretlendi!`);
    void loadCoupons();
  };

  const handleQrPhotoScan = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setMsg('');
    try {
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const bmp = await createImageBitmap(file);
        const res = await det.detect(bmp);
        if (res?.[0]?.rawValue) {
          const raw = res[0].rawValue;
          const m = raw.match(/MS-VIP-[A-Z0-9]+/i);
          const code = (m ? m[0] : raw).toUpperCase();
          setSearchCode(code);
          setMsg(`📷 QR Okundu: ${code}`);
          return;
        }
      }
      setMsg('⚠️ Bu tarayıcıda kamera QR okuyucu desteklenmiyor; kupon kodunu kutuya yazarak arayabilirsiniz.');
    } catch {
      setMsg('⚠️ QR okunamadı, kodu manuel girin.');
    } finally {
      setScanning(false);
      ev.target.value = '';
    }
  };

  const filtered = coupons.filter((c) => {
    const q = searchCode.trim().toLowerCase();
    if (!q) return true;
    const d = c.details || {};
    return [d.code, d.guest_name, d.phone, d.email, d.reward_title].join(' ').toLowerCase().includes(q);
  });

  return (
    <div className="rounded-3xl bg-[#182a50]/90 border border-amber-400/35 p-5 space-y-4 text-xs shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <h2 className="font-serif text-lg sm:text-xl font-bold text-amber-300 flex items-center gap-2">
            <Gift className="w-5 h-5" /> Kuponlar, QR Hediye Kartları &amp; İndirimler
          </h2>
          <p className="text-gray-300 text-[11px]">Resepsiyon ve Mutfak personeli buradan misafir QR kodunu okutup indirimi/ikramı doğrulayabilir.</p>
        </div>
        <label className="cursor-pointer px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1.5">
          <Camera className="w-4 h-4" />
          <span>{scanning ? 'Okunuyor...' : '📷 QR Okut / Fotoğraf Yükle'}</span>
          <input type="file" accept="image/*" className="hidden" onChange={handleQrPhotoScan} />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
          <input
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            placeholder="Kupon kodu (MS-VIP-...), misafir adı veya telefon ara..."
            className="w-full rounded-xl bg-black/40 border border-white/15 pl-8 pr-3 py-2 text-white"
          />
        </div>
        <button type="button" onClick={loadCoupons} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold">🔄 Yenile</button>
      </div>

      {msg && <div className="rounded-xl bg-amber-400/15 border border-amber-400/40 px-3 py-2 text-amber-200 font-bold">{msg}</div>}

      <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="text-gray-400 py-4 text-center">Henüz kupon kaydı yok.</div>
        ) : filtered.map((c) => {
          const d = c.details || {};
          const expired = d.expires_at && new Date(d.expires_at).getTime() < Date.now();
          const st = c.status === 'redeemed' ? 'redeemed' : expired ? 'expired' : 'active';
          return (
            <div key={c.id} className="rounded-2xl bg-black/35 border border-white/10 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-extrabold text-amber-300">{d.code}</span>
                  <span className="font-bold text-white">{d.guest_name}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st === 'active' ? 'bg-emerald-500/20 text-emerald-300' : st === 'redeemed' ? 'bg-sky-500/20 text-sky-300' : 'bg-rose-500/20 text-rose-300'}`}>
                    {st === 'active' ? '✅ Geçerli (Aktif)' : st === 'redeemed' ? '🎟️ Kullanıldı' : '⌛ Süresi Doldu'}
                  </span>
                </div>
                <div className="text-emerald-300 font-semibold">{d.reward_title}</div>
                <div className="text-[10px] text-gray-400">
                  {d.phone || '—'} • {d.email || '—'} • Son Geçerlilik: {d.expires_at ? new Date(d.expires_at).toLocaleDateString('tr-TR') : '—'}
                  {d.redeemed_by ? ` • Kullandıran: ${d.redeemed_by}` : ''}
                </div>
              </div>
              {st === 'active' && (
                <button
                  type="button"
                  onClick={() => handleRedeem(d.code)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1 shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Kullanıldı İşaretle
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SiteAnalyticsPanel() {
  const [events, setEvents] = useState([]);

  useEffect(() => {
    supabase
      .from('automation_logs')
      .select('id,status,details,created_at')
      .eq('job_name', 'site_analytics')
      .order('created_at', { ascending: false })
      .limit(200)
      .then(({ data }) => {
        if (Array.isArray(data)) setEvents(data);
      });
  }, []);

  const totalViews = events.filter((e) => e.status === 'page_view').length;
  const mobileViews = events.filter((e) => e.status === 'page_view' && e.details?.device === 'mobile').length;
  const modalOpens = events.filter((e) => e.status === 'booking_modal_open');
  const submits = events.filter((e) => e.status === 'booking_submit').length;
  const abandoned = Math.max(0, modalOpens.length - submits);

  const suiteCounts = {};
  const dateCounts = {};
  modalOpens.forEach((e) => {
    const s = e.details?.meta?.suiteId || 'Belirsiz';
    const d = e.details?.meta?.checkInDate;
    suiteCounts[s] = (suiteCounts[s] || 0) + 1;
    if (d) dateCounts[d] = (dateCounts[d] || 0) + 1;
  });
  const topSuites = Object.entries(suiteCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topDates = Object.entries(dateCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return (
    <div className="rounded-3xl bg-[#182a50]/90 border border-sky-400/35 p-5 space-y-4 text-xs shadow-xl">
      <div className="border-b border-white/10 pb-2">
        <h2 className="font-serif text-lg font-bold text-sky-300 flex items-center gap-2">
          <BarChart3 className="w-5 h-5" /> Ana Site Çerez &amp; Müşteri Davranış Analizi
        </h2>
        <p className="text-gray-300 text-[11px]">Siteye giren ziyaretçilerin çerez onaylı gezinme, süit ilgisi ve terk edilen rezervasyon verileri.</p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-2xl bg-black/30 p-3 border border-white/10"><div className="text-gray-400 text-[10px]">Sayfa Ziyareti</div><div className="text-lg font-extrabold text-white">{totalViews}</div></div>
        <div className="rounded-2xl bg-black/30 p-3 border border-white/10"><div className="text-gray-400 text-[10px]">Mobil Ziyaretçi</div><div className="text-lg font-extrabold text-sky-300">{mobileViews} / {totalViews}</div></div>
        <div className="rounded-2xl bg-black/30 p-3 border border-white/10"><div className="text-gray-400 text-[10px]">Rezervasyon İlgisi</div><div className="text-lg font-extrabold text-amber-300">{modalOpens.length}</div></div>
        <div className="rounded-2xl bg-black/30 p-3 border border-white/10"><div className="text-gray-400 text-[10px]">Terk Edilen Form</div><div className="text-lg font-extrabold text-rose-300">{abandoned}</div></div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-black/25 p-3 border border-white/10 space-y-1">
          <div className="font-bold text-amber-300">🏨 En Çok İncelenen Süitler</div>
          {topSuites.length === 0 ? <div className="text-gray-400">Veri toplanıyor...</div> : topSuites.map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><strong>{v} kez</strong></div>)}
        </div>
        <div className="rounded-2xl bg-black/25 p-3 border border-white/10 space-y-1">
          <div className="font-bold text-emerald-300">📅 En Çok Aranan Giriş Tarihleri</div>
          {topDates.length === 0 ? <div className="text-gray-400">Veri toplanıyor...</div> : topDates.map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><strong>{v} arama</strong></div>)}
        </div>
      </div>
    </div>
  );
}
