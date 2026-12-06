import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QrCode, Search, CheckCircle2, Gift, BarChart3, Camera, PlusCircle, Send, X, ShieldCheck, UserCheck } from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabaseClient';

const COUPON_API = '/api/coupon';

const normDigits10 = (v = '') => String(v || '').replace(/\D/g, '').slice(-10);
const normDoc = (v = '') => String(v || '').trim().toUpperCase();
const normName = (v = '') => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

function findMatchedGuestForCoupon(details = {}, reservations = [], rooms = []) {
  const roomMap = new Map((rooms || []).map((rm) => [rm.id, rm.room_number]));
  const allEntries = [];
  for (const r of reservations || []) {
    for (const g of r.reservation_guests || []) {
      allEntries.push({ r, g, roomNo: r.rooms?.room_number || roomMap.get(r.room_id) || r.room_id });
    }
  }
  const cDoc = normDoc(details.id_number);
  const cTel = normDigits10(details.phone);
  const cEmail = String(details.email || '').trim().toLowerCase();
  const cName = normName(details.guest_name);

  return (
    (cDoc && allEntries.find((x) => normDoc(x.g.id_number) === cDoc)) ||
    (cTel.length >= 10 && allEntries.find((x) => normDigits10(x.g.phone) === cTel)) ||
    (cEmail && allEntries.find((x) => String(x.g.email || '').trim().toLowerCase() === cEmail)) ||
    (cName && allEntries.find((x) => normName(x.g.full_name) === cName)) ||
    null
  );
}

export function CouponsPanel({ staffName = 'Personel', reservations = [], rooms = [], onCouponChanged }) {
  const [coupons, setCoupons] = useState([]);
  const [searchCode, setSearchCode] = useState('');
  const [msg, setMsg] = useState('');
  const [scanning, setScanning] = useState(false);
  const [camOpen, setCamOpen] = useState(false);
  const [verifiedCard, setVerifiedCard] = useState(null);
  const [qrPreviews, setQrPreviews] = useState({});
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [guestPickQuery, setGuestPickQuery] = useState('');
  const [form, setForm] = useState({
    guestName: '',
    phone: '',
    email: '',
    idNumber: '',
    partySize: 2,
    didGoogleReview: true,
    didInstagram: false,
    didInstaStory: false,
    didTiktok: false,
    customGiftNote: '',
    validityDays: 30,
  });

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);

  const loadCoupons = async () => {
    const { data } = await supabase
      .from('automation_logs')
      .select('id,status,details,created_at')
      .eq('job_name', 'guest_coupon')
      .order('created_at', { ascending: false })
      .limit(150);
    if (Array.isArray(data)) setCoupons(data);
  };

  useEffect(() => {
    void loadCoupons();
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamOpen(false);
  };

  const verifyCodeLive = async (rawText) => {
    const raw = String(rawText || '').trim();
    const vipMatch = raw.match(/MS-VIP-[A-Z0-9]+/i);
    const odulMatch = raw.match(/[?&]odul=([^&]+)/i);
    const code = (vipMatch ? vipMatch[0] : odulMatch ? decodeURIComponent(odulMatch[1]) : raw).toUpperCase();
    setSearchCode(code);
    try {
      const r = await fetch(`${COUPON_API}?code=${encodeURIComponent(code)}`);
      const d = await r.json();
      if (r.ok && d.ok) {
        setVerifiedCard({ ok: true, status: d.status, coupon: d.coupon });
        setMsg(`✅ QR Doğrulandı: ${d.coupon?.code} (${d.coupon?.guest_name})`);
      } else {
        setVerifiedCard({ ok: false, code, error: d.error || 'Kayıtlı kupon bulunamadı!' });
        setMsg(`❌ ${d.error || 'Kupon bulunamadı!'}`);
      }
    } catch {
      setMsg('⚠️ Sunucu doğrulaması yapılamadı, listeden kontrol edin.');
    }
  };

  const startLiveCamera = async () => {
    setMsg('');
    setVerifiedCard(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCamOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 60);

      timerRef.current = setInterval(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) return;
        const w = video.videoWidth || 640;
        const h = video.videoHeight || 480;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
        if (decoded?.data) {
          stopCamera();
          void verifyCodeLive(decoded.data);
        }
      }, 220);
    } catch (err) {
      setMsg(`⚠️ Kamera açılamadı (${err?.message || 'İzin gerekli'}). Fotoğraf yükleyerek okutabilirsiniz.`);
    }
  };

  const handleQrPhotoScan = async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setScanning(true);
    setMsg('');
    try {
      const bmp = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, canvas.width, canvas.height);
      if (decoded?.data) {
        await verifyCodeLive(decoded.data);
        return;
      }
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const res = await det.detect(bmp);
        if (res?.[0]?.rawValue) {
          await verifyCodeLive(res[0].rawValue);
          return;
        }
      }
      setMsg('⚠️ Fotoğrafta QR kod bulunamadı, kodu manuel girin.');
    } catch {
      setMsg('⚠️ QR okunamadı, kodu manuel girin.');
    } finally {
      setScanning(false);
      ev.target.value = '';
    }
  };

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
    setVerifiedCard((prev) => (prev?.coupon?.code === code ? { ...prev, status: 'redeemed' } : prev));
    await loadCoupons();
    if (onCouponChanged) onCouponChanged();
  };

  const toggleQrImage = async (code) => {
    if (qrPreviews[code]) {
      setQrPreviews((p) => { const n = { ...p }; delete n[code]; return n; });
      return;
    }
    const url = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(code)}`;
    const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1, color: { dark: '#0b1426', light: '#ffffff' } });
    setQrPreviews((p) => ({ ...p, [code]: dataUrl }));
  };

  const handleSendCouponWhatsapp = async (c) => {
    const d = c.details || {};
    const phoneDigits = String(d.phone || '').replace(/\D/g, '');
    if (!phoneDigits) {
      setMsg('⚠️ Bu kuponda telefon numarası yok, WhatsApp gönderilemedi.');
      return;
    }
    const url = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(d.code)}`;
    const isTr = phoneDigits.startsWith('90') || phoneDigits.startsWith('05') || String(d.nationality || '').toUpperCase().includes('TR') || String(d.nationality || '').toUpperCase().includes('TÜRK');
    const message = isTr
      ? [
          `Sayın ${d.guest_name || 'Misafirimiz'},`,
          `Kadıköy Moda Suite Hotel'deki size özel VIP kuponunuz hazır! 🎁`,
          ``,
          `🎟️ *Kupon Kodu:* ${d.code}`,
          `✨ *Hediyeniz:* ${d.reward_title}`,
          `📅 *Son Geçerlilik:* ${d.expires_at ? new Date(d.expires_at).toLocaleDateString('tr-TR') : '—'}`,
          ``,
          `Resepsiyonumuzda QR kodunuzu veya bu kodu göstermeniz yeterlidir:`,
          url,
        ].join('\n')
      : [
          `Dear ${d.guest_name || 'Guest'},`,
          `Your exclusive VIP gift card from Kadıköy Moda Suite Hotel is ready! 🎁`,
          ``,
          `🎟️ *Coupon Code:* ${d.code}`,
          `✨ *Your Reward:* ${d.reward_title}`,
          `📅 *Valid Until:* ${d.expires_at ? new Date(d.expires_at).toLocaleDateString('en-GB') : '—'}`,
          ``,
          `Simply show your QR code or this code at our reception:`,
          url,
        ].join('\n');
    await supabase.from('automation_logs').insert({
      job_name: 'wa_outbox',
      status: 'pending',
      details: {
        phone: phoneDigits,
        source: 'coupon_qr',
        qr_code: d.code,
        qr_url: url,
        guest_name: d.guest_name || '',
        reward_title: d.reward_title || '',
        message,
      },
    });
    setMsg(`📲 ${d.guest_name} (${d.phone}) için QR Hediye Kartı WhatsApp kuyruğuna eklendi (15 sn içinde gider)!`);
  };

  const guestPickerMatches = useMemo(() => {
    const q = guestPickQuery.trim().toLowerCase();
    if (!q) return [];
    const out = [];
    for (const r of reservations || []) {
      for (const g of r.reservation_guests || []) {
        const hay = `${g.full_name || ''} ${g.phone || ''} ${g.id_number || ''} ${r.reservation_code || ''}`.toLowerCase();
        if (hay.includes(q)) {
          out.push({ r, g });
        }
      }
    }
    return out.slice(0, 6);
  }, [guestPickQuery, reservations]);

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    setCreating(true);
    setMsg('');
    try {
      const r = await fetch(COUPON_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        setMsg(`⚠️ ${d.error || 'Kupon oluşturulamadı'}`);
        return;
      }
      setMsg(`🎁 ${d.coupon.code} oluşturuldu ve misafir kimliğiyle eşleştirildi!`);
      setShowCreate(false);
      setForm({ guestName: '', phone: '', email: '', idNumber: '', partySize: 2, didGoogleReview: true, didInstagram: false, didInstaStory: false, didTiktok: false, customGiftNote: '', validityDays: 30 });
      await loadCoupons();
      if (onCouponChanged) onCouponChanged();
    } finally {
      setCreating(false);
    }
  };

  const enrichedCoupons = useMemo(() => {
    return coupons.map((c) => {
      const d = c.details || {};
      const liveMatch = findMatchedGuestForCoupon(d, reservations, rooms);
      const idNumber = d.id_number || liveMatch?.g?.id_number || '';
      const nationality = d.nationality || liveMatch?.g?.nationality || '';
      const birthDate = d.birth_date || liveMatch?.g?.birth_date || '';
      const phone = d.phone || liveMatch?.g?.phone || '';
      const email = d.email || liveMatch?.g?.email || '';
      const lastRoom = d.last_room_number || liveMatch?.roomNo || '';
      const lastResCode = d.last_reservation_code || liveMatch?.r?.reservation_code || '';
      const lastStay = d.last_stay_dates || (liveMatch?.r?.check_in ? `${liveMatch.r.check_in} → ${liveMatch.r.check_out || ''}` : '');
      const isIdentityMatched = Boolean(idNumber || liveMatch);
      return { ...c, enriched: { ...d, idNumber, nationality, birthDate, phone, email, lastRoom, lastResCode, lastStay, isIdentityMatched } };
    });
  }, [coupons, reservations, rooms]);

  const filtered = enrichedCoupons.filter((c) => {
    const q = searchCode.trim().toLowerCase();
    if (!q) return true;
    const e = c.enriched;
    return [e.code, e.guest_name, e.phone, e.email, e.idNumber, e.lastResCode, e.reward_title].join(' ').toLowerCase().includes(q);
  });

  return (
    <div className="rounded-3xl bg-[#182a50]/90 border border-amber-400/35 p-5 space-y-4 text-xs shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <h2 className="font-serif text-lg sm:text-xl font-bold text-amber-300 flex items-center gap-2">
            <Gift className="w-5 h-5" /> Kuponlar, Canlı QR Doğrulama &amp; Misafir Eşleştirme
          </h2>
          <p className="text-gray-300 text-[11px]">Kameradan QR okutun, gerçek kimlik &amp; eski oda kayıtlarıyla eşleşen ödülleri tek tıkla doğrulayın.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={camOpen ? stopCamera : startLiveCamera}
            className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4" />
            <span>{camOpen ? 'Kamerayı Kapat' : '📷 Canlı Kamera QR Okut'}</span>
          </button>
          <label className="cursor-pointer px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1.5">
            <QrCode className="w-4 h-4" />
            <span>{scanning ? 'Okunuyor...' : 'Fotoğraftan QR'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={handleQrPhotoScan} />
          </label>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1.5"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Yeni Kupon Tanımla</span>
          </button>
        </div>
      </div>

      {camOpen && (
        <div className="rounded-2xl bg-black/70 border border-amber-400/50 p-3 space-y-2">
          <div className="flex items-center justify-between text-amber-300 font-bold">
            <span>📷 QR Kodu Kameraya Tutun (Otomatik Tanır)</span>
            <button type="button" onClick={stopCamera} className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-white"><X className="w-4 h-4" /></button>
          </div>
          <video ref={videoRef} className="w-full max-w-sm mx-auto rounded-xl border border-white/20" muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}

      {verifiedCard && (
        <div className={`rounded-2xl p-4 border ${verifiedCard.ok && verifiedCard.status === 'active' ? 'bg-emerald-950/60 border-emerald-400/60' : 'bg-rose-950/60 border-rose-400/60'} space-y-2`}>
          {verifiedCard.ok ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-extrabold text-sm text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  {verifiedCard.coupon.code} • {verifiedCard.coupon.guest_name}
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-white/15">{verifiedCard.status === 'active' ? '✅ GERÇEK & GEÇERLİ' : verifiedCard.status === 'redeemed' ? '🎟️ DAHA ÖNCE KULLANILMIŞ' : '⌛ SÜRESİ DOLMUŞ'}</span>
                </div>
                <div className="text-emerald-300 font-bold mt-0.5">{verifiedCard.coupon.reward_title}</div>
                <div className="text-[11px] text-gray-300">Tel: {verifiedCard.coupon.phone || '—'} • TC/Pas: {verifiedCard.coupon.id_number || '—'} • Son Oda: {verifiedCard.coupon.last_room_number || '—'}</div>
              </div>
              {verifiedCard.status === 'active' && (
                <button type="button" onClick={() => handleRedeem(verifiedCard.coupon.code)} className="px-3 py-2 rounded-xl bg-emerald-400 text-slate-950 font-extrabold">✅ Kullanıldı İşaretle</button>
              )}
            </div>
          ) : (
            <div className="text-rose-200 font-bold">❌ SAHTE / GEÇERSİZ QR: {verifiedCard.code} — {verifiedCard.error}</div>
          )}
        </div>
      )}

      {showCreate && (
        <form onSubmit={handleCreateCoupon} className="rounded-2xl bg-black/40 border border-emerald-400/40 p-4 space-y-3">
          <div className="font-bold text-emerald-300 text-sm">➕ Gerçek Misafire Kupon / Hediye Tanımla</div>
          <div className="space-y-1">
            <input
              value={guestPickQuery}
              onChange={(e) => setGuestPickQuery(e.target.value)}
              placeholder="Eski/aktif misafirlerden hızlı seç (Ad, Telefon veya TC yazın)..."
              className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white"
            />
            {guestPickerMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {guestPickerMatches.map(({ r, g }) => (
                  <button
                    key={`${r.id}-${g.id}`}
                    type="button"
                    onClick={() => {
                      setForm((f) => ({ ...f, guestName: g.full_name || '', phone: g.phone || '', email: g.email || '', idNumber: g.id_number || '' }));
                      setGuestPickQuery('');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-200 hover:bg-amber-400/30 text-[11px]"
                  >
                    {g.full_name} ({g.id_number || g.phone || r.reservation_code})
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <input required placeholder="Ad Soyad *" value={form.guestName} onChange={(e) => setForm({ ...form, guestName: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <input placeholder="Telefon (905...)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <input placeholder="TC / Pasaport No" value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <input type="number" min="1" max="365" placeholder="Geçerlilik (Gün)" value={form.validityDays} onChange={(e) => setForm({ ...form, validityDays: Number(e.target.value || 30) })} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
          </div>
          <div className="flex flex-wrap gap-3 text-gray-200">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didGoogleReview} onChange={(e) => setForm({ ...form, didGoogleReview: e.target.checked })} /> ⭐ Google Yorum (%5 İndirim)</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didInstagram} onChange={(e) => setForm({ ...form, didInstagram: e.target.checked })} /> 📸 Instagram Takip (İkram)</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didInstaStory} onChange={(e) => setForm({ ...form, didInstaStory: e.target.checked })} /> 📲 @moda.suit34 Story Etiket (İçecek)</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didTiktok} onChange={(e) => setForm({ ...form, didTiktok: e.target.checked })} /> 🎵 TikTok Takip (İkram)</label>
          </div>
          <div className="flex flex-wrap gap-2">
            <input placeholder="Özel Hediye Notu (ör. Ücretsiz Geç Çıkış / Türk Kahvesi İkramı)" value={form.customGiftNote} onChange={(e) => setForm({ ...form, customGiftNote: e.target.value })} className="flex-1 min-w-[220px] rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <button type="submit" disabled={creating} className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-extrabold">{creating ? 'Oluşturuluyor...' : '💾 Kuponu Oluştur'}</button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
          <input
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            placeholder="Kupon kodu (MS-VIP-...), misafir adı, TC/Pasaport veya telefon ara..."
            className="w-full rounded-xl bg-black/40 border border-white/15 pl-8 pr-3 py-2 text-white"
          />
        </div>
        <button type="button" onClick={loadCoupons} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold">🔄 Yenile</button>
      </div>

      {msg && <div className="rounded-xl bg-amber-400/15 border border-amber-400/40 px-3 py-2 text-amber-200 font-bold">{msg}</div>}

      <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="text-gray-400 py-4 text-center">Henüz kupon kaydı yok.</div>
        ) : filtered.map((c) => {
          const e = c.enriched;
          const expired = e.expires_at && new Date(e.expires_at).getTime() < Date.now();
          const st = c.status === 'redeemed' ? 'redeemed' : expired ? 'expired' : 'active';
          return (
            <div key={c.id} className="rounded-2xl bg-black/35 border border-white/10 p-3.5 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-amber-300">{e.code}</span>
                    <span className="font-bold text-white text-sm">{e.guest_name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st === 'active' ? 'bg-emerald-500/20 text-emerald-300' : st === 'redeemed' ? 'bg-sky-500/20 text-sky-300' : 'bg-rose-500/20 text-rose-300'}`}>
                      {st === 'active' ? '✅ Geçerli (Aktif)' : st === 'redeemed' ? '🎟️ Kullanıldı' : '⌛ Süresi Doldu'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${e.isIdentityMatched ? 'bg-indigo-500/20 text-indigo-200' : 'bg-amber-500/15 text-amber-300'}`}>
                      <UserCheck className="w-3 h-3" /> {e.isIdentityMatched ? 'Kimlik & Oda Kaydı Eşleşti' : 'Kayıt Eşleşmedi'}
                    </span>
                  </div>
                  <div className="text-emerald-300 font-semibold">{e.reward_title}</div>
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {e.did_google_review && <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200">⭐ Google Yorum {e.google_reviewer_name ? `(${e.google_reviewer_name})` : ''}</span>}
                    {e.did_instagram && <span className="px-2 py-0.5 rounded bg-pink-500/20 text-pink-200">📸 Instagram {e.instagram_handle || ''}</span>}
                    {e.did_insta_story && <span className="px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-200">📲 @moda.suit34 Story</span>}
                    {e.did_tiktok && <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200">🎵 TikTok {e.tiktok_handle || ''}</span>}
                  </div>
                  <div className="text-[11px] text-gray-300 pt-0.5">
                    📞 {e.phone || '—'} • 🪪 TC/Pas: <strong>{e.idNumber || '—'}</strong> • 🌍 {e.nationality || '—'} • 🎂 {e.birthDate || '—'} • ✉️ {e.email || '—'}
                  </div>
                  <div className="text-[10px] text-gray-400">
                    🏨 Son Konaklama: {e.lastRoom ? `Oda ${e.lastRoom}` : '—'} {e.lastResCode ? `(${e.lastResCode})` : ''} {e.lastStay ? `• ${e.lastStay}` : ''} • Son Geçerlilik: {e.expires_at ? new Date(e.expires_at).toLocaleDateString('tr-TR') : '—'}
                    {e.redeemed_by ? ` • Kullandıran: ${e.redeemed_by}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 shrink-0">
                  <button type="button" onClick={() => toggleQrImage(e.code)} className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1">
                    <QrCode className="w-3.5 h-3.5" /> QR Göster
                  </button>
                  {st === 'active' && (
                    <>
                      <button type="button" onClick={() => handleSendCouponWhatsapp(c)} className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-bold flex items-center gap-1">
                        <Send className="w-3.5 h-3.5" /> WA QR Gönder
                      </button>
                      <button type="button" onClick={() => handleRedeem(e.code)} className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Kullanıldı İşaretle
                      </button>
                    </>
                  )}
                </div>
              </div>
              {qrPreviews[e.code] && (
                <div className="pt-2 flex items-center gap-3 border-t border-white/10">
                  <img src={qrPreviews[e.code]} alt={e.code} className="w-24 h-24 rounded-xl bg-white p-1" />
                  <div className="text-[11px] text-gray-300">
                    <div className="font-bold text-white">{e.code}</div>
                    <div>Bu QR kodu misafire gösterebilir veya "WA QR Gönder" ile doğrudan WhatsApp'tan iletebilirsiniz.</div>
                  </div>
                </div>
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
