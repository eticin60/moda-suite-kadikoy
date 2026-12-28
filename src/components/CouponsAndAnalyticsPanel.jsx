import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  QrCode,
  Search,
  CheckCircle2,
  Gift,
  BarChart3,
  Camera,
  PlusCircle,
  Send,
  X,
  ShieldCheck,
  UserCheck,
  Sparkles,
  BedDouble,
  Clock,
  Phone,
  Mail,
  CreditCard,
} from 'lucide-react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { supabase } from '../lib/supabaseClient';
import LeadSourcesCard from './LeadSourcesCard';

const COUPON_API = 'https://panel.modasuitehotel.com/api/coupon';
// Personel işlemleri doğrulama ister: patron oturumu (Bearer) veya PIN bilgisi (apiAuth üst bileşenden gelir).
const couponAuth = async (apiAuth) => {
  if (apiAuth) return apiAuth();
  const token = (await supabase.auth.getSession())?.data?.session?.access_token || '';
  return { headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, creds: {} };
};

const SUITE_MEDIA_MAP = {
  '1': { name: 'Oda 1 — Uzun Dönem / Standart Süit', cover: '/og-preview.jpg' },
  '2': { name: 'Oda 2 — Bahçe & Dış Oturmalı Süit', cover: '/assets/hotel/2-numara/yatak-odasi.avif' },
  '3': { name: 'Oda 3 — Balkonlu & Bahçe Manzaralı Süit', cover: '/assets/hotel/3-numara/oda1.avif' },
  '4': { name: 'Oda 4 — Geniş Aile & Balkonlu Süit', cover: '/assets/hotel/4-numara/oda.jpg' },
  '5': { name: 'Oda 5 — Şehir Manzaralı Deluxe Süit', cover: '/assets/hotel/5-numara/yatak-odasi.avif' },
  '6': { name: 'Oda 6 — Geniş 1+1 Mutfaklı Süit', cover: '/assets/hotel/6-numara/yatak-odasi1.avif' },
  '7': { name: 'Oda 7 — Manzaralı 1+1 Mutfaklı Süit', cover: '/assets/hotel/7-numara/yatak-odasi1.avif' },
  '8': { name: 'Oda 8 — Köşe 1+1 Aydınlık Süit', cover: '/assets/hotel/8-numara/yatak-odasi1.avif' },
  '9': { name: 'Oda 9 — Çatı Katı & Özel Teraslı Süit', cover: '/assets/hotel/9-numara/yatak-odasi.avif' },
  '10': { name: 'Oda 10 — Büyük 2+1 Aile Süiti', cover: '/assets/hotel/10-numara/1.yatak-odasi.jpg' },
};

function resolveSuiteInfo(suiteId, roomNum, rooms = []) {
  const numFromSlug = String(suiteId || '').replace(/^oda[-_]?/i, '').trim();
  const num = String(roomNum || numFromSlug || '').trim();
  const rm = (rooms || []).find((r) => String(r.room_number) === num || String(r.slug || '').toLowerCase() === String(suiteId || '').toLowerCase());
  const media = SUITE_MEDIA_MAP[num] || null;
  return {
    name: rm ? `Oda ${rm.room_number} — ${rm.name}` : media?.name || suiteId || 'Genel Vitrin',
    cover: media?.cover || '/og-preview.jpg',
  };
}

const normDigits10 = (v = '') => String(v || '').replace(/\D/g, '').slice(-10);
const normDoc = (v = '') => String(v || '').trim().toUpperCase();
const normName = (v = '') => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');

function findMatchedGuestForRecord(details = {}, reservations = [], rooms = []) {
  const roomMap = new Map((rooms || []).map((rm) => [rm.id, rm]));
  const allEntries = [];
  for (const r of reservations || []) {
    const rmObj = roomMap.get(r.room_id);
    for (const g of r.reservation_guests || []) {
      allEntries.push({
        r,
        g,
        roomNumber: r.rooms?.room_number || rmObj?.room_number || r.room_id,
        roomName: r.rooms?.name || rmObj?.name || '',
      });
    }
  }
  const cDoc = normDoc(details.id_number);
  const cTel = normDigits10(details.phone);
  const cEmail = String(details.email || '').trim().toLowerCase();
  const cName = normName(details.guest_name);
  const cResCode = String(details.code || details.reservation_code || '').trim().toUpperCase();

  return (
    (cResCode && allEntries.find((x) => String(x.r.reservation_code || '').trim().toUpperCase() === cResCode)) ||
    (cDoc && allEntries.find((x) => normDoc(x.g.id_number) === cDoc)) ||
    (cTel.length >= 10 && allEntries.find((x) => normDigits10(x.g.phone) === cTel)) ||
    (cEmail && allEntries.find((x) => String(x.g.email || '').trim().toLowerCase() === cEmail)) ||
    (cName && allEntries.find((x) => normName(x.g.full_name) === cName)) ||
    null
  );
}

export function CouponsPanel({ staffName = 'Personel', reservations = [], rooms = [], onCouponChanged, apiAuth }) {
  const [coupons, setCoupons] = useState([]);
  const [sentInvites, setSentInvites] = useState([]);
  const [searchCode, setSearchCode] = useState('');
  const [subFilter, setSubFilter] = useState('all'); // 'all' | 'active' | 'invited' | 'redeemed'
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

  const loadAll = async () => {
    const [cRes, invRes] = await Promise.all([
      supabase
        .from('automation_logs')
        .select('id,status,details,created_at')
        .eq('job_name', 'guest_coupon')
        .order('created_at', { ascending: false })
        .limit(150),
      supabase
        .from('automation_logs')
        .select('id,job_name,status,details,created_at')
        .in('job_name', ['wa_1h_review_sent', 'wa_checkout_reward_sent', 'wa_coupon_expiry_reminder_sent'])
        .order('created_at', { ascending: false })
        .limit(150),
    ]);
    if (Array.isArray(cRes.data)) setCoupons(cRes.data);
    if (Array.isArray(invRes.data)) setSentInvites(invRes.data);
  };

  useEffect(() => {
    void loadAll();
    return () => stopCamera();
  }, []);

  const stopCamera = () => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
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
      if (decoded?.data) { await verifyCodeLive(decoded.data); return; }
      if ('BarcodeDetector' in window) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        const res = await det.detect(bmp);
        if (res?.[0]?.rawValue) { await verifyCodeLive(res[0].rawValue); return; }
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
    const { headers, creds } = await couponAuth(apiAuth);
    const r = await fetch(COUPON_API, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'redeem', code, staff_name: staffName, staff_override: true, ...creds }),
    });
    const d = await r.json();
    if (!r.ok || !d.ok) { setMsg(`⚠️ ${d.error || 'İşlem başarısız'}`); return; }
    setMsg(`✅ ${code} kuponu kullanıldı olarak işaretlendi!`);
    setVerifiedCard((prev) => (prev?.coupon?.code === code ? { ...prev, status: 'redeemed' } : prev));
    await loadAll();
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
    const d = c.enriched || c.details || {};
    const phoneDigits = String(d.phone || '').replace(/\D/g, '');
    if (!phoneDigits) { setMsg('⚠️ Bu kayıtta telefon numarası yok, WhatsApp gönderilemedi.'); return; }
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
        if (hay.includes(q)) out.push({ r, g });
      }
    }
    return out.slice(0, 6);
  }, [guestPickQuery, reservations]);

  const handleCreateCoupon = async (e) => {
    e.preventDefault();
    setCreating(true);
    setMsg('');
    try {
      const { headers, creds } = await couponAuth(apiAuth);
      const r = await fetch(COUPON_API, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...form, ...creds }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) { setMsg(`⚠️ ${d.error || 'Kupon oluşturulamadı'}`); return; }
      setMsg(`🎁 ${d.coupon.code} oluşturuldu ve misafir kimliğiyle eşleştirildi!`);
      setShowCreate(false);
      setForm({ guestName: '', phone: '', email: '', idNumber: '', partySize: 2, didGoogleReview: true, didInstagram: false, didInstaStory: false, didTiktok: false, customGiftNote: '', validityDays: 30 });
      await loadAll();
      if (onCouponChanged) onCouponChanged();
    } finally {
      setCreating(false);
    }
  };

  const enrichedCoupons = useMemo(() => {
    return coupons.map((c) => {
      const d = c.details || {};
      const liveMatch = findMatchedGuestForRecord(d, reservations, rooms);
      const idNumber = d.id_number || liveMatch?.g?.id_number || '';
      const nationality = d.nationality || liveMatch?.g?.nationality || '';
      const birthDate = d.birth_date || liveMatch?.g?.birth_date || '';
      const phone = d.phone || liveMatch?.g?.phone || '';
      const email = d.email || liveMatch?.g?.email || '';
      const lastRoom = d.last_room_number || liveMatch?.roomNumber || '';
      const lastRoomName = liveMatch?.roomName || (lastRoom ? `Oda ${lastRoom}` : '');
      const lastResCode = d.last_reservation_code || liveMatch?.r?.reservation_code || '';
      const lastStay = d.last_stay_dates || (liveMatch?.r?.check_in ? `${liveMatch.r.check_in} → ${liveMatch.r.check_out || ''}` : '');
      const isIdentityMatched = Boolean(idNumber || liveMatch);
      const expired = d.expires_at && new Date(d.expires_at).getTime() < Date.now();
      const computedStatus = c.status === 'redeemed' ? 'redeemed' : expired ? 'expired' : 'active';
      return {
        ...c,
        kind: 'coupon',
        computedStatus,
        enriched: { ...d, idNumber, nationality, birthDate, phone, email, lastRoom, lastRoomName, lastResCode, lastStay, isIdentityMatched },
      };
    });
  }, [coupons, reservations, rooms]);

  const enrichedInvites = useMemo(() => {
    const couponPhones = new Set(enrichedCoupons.map((c) => normDigits10(c.enriched.phone)).filter(Boolean));
    return sentInvites.map((inv) => {
      const d = inv.details || {};
      const liveMatch = findMatchedGuestForRecord(d, reservations, rooms);
      const guestName = liveMatch?.g?.full_name || d.guest_name || 'Misafir';
      const phone = d.phone || liveMatch?.g?.phone || '';
      const idNumber = liveMatch?.g?.id_number || '';
      const nationality = liveMatch?.g?.nationality || '';
      const email = liveMatch?.g?.email || '';
      const lastRoom = liveMatch?.roomNumber || '';
      const lastRoomName = liveMatch?.roomName || (lastRoom ? `Oda ${lastRoom}` : '');
      const lastResCode = d.code || liveMatch?.r?.reservation_code || '';
      const lastStay = liveMatch?.r?.check_in ? `${liveMatch.r.check_in} → ${liveMatch.r.check_out || ''}` : '';
      const hasClaimed = couponPhones.has(normDigits10(phone));
      const inviteLabel =
        inv.job_name === 'wa_1h_review_sent'
          ? '⭐ 1. Saat Memnuniyet & Google Yorum Daveti'
          : inv.job_name === 'wa_checkout_reward_sent'
          ? '🎁 Çıkış +2 Saat VIP QR Hediye Daveti'
          : '⏳ 5. Gün Süre Hatırlatma';
      return {
        ...inv,
        kind: 'invite',
        computedStatus: 'invited',
        hasClaimed,
        inviteLabel,
        enriched: {
          code: lastResCode || inv.status,
          guest_name: guestName,
          phone,
          email,
          idNumber,
          nationality,
          lastRoom,
          lastRoomName,
          lastResCode,
          lastStay,
          isIdentityMatched: Boolean(liveMatch),
          reward_title: hasClaimed ? 'Misafir kuponunu oluşturdu ✓' : 'Link gönderildi — misafirin onaylaması bekleniyor',
        },
      };
    });
  }, [sentInvites, enrichedCoupons, reservations, rooms]);

  const stats = useMemo(() => {
    const active = enrichedCoupons.filter((c) => c.computedStatus === 'active').length;
    const redeemed = enrichedCoupons.filter((c) => c.computedStatus === 'redeemed').length;
    const invited = enrichedInvites.length;
    const socialCount = enrichedCoupons.filter((c) => c.enriched.did_google_review || c.enriched.did_instagram || c.enriched.did_insta_story || c.enriched.did_tiktok).length;
    const googleCount = enrichedCoupons.filter((c) => c.enriched.did_google_review).length;
    const instaCount = enrichedCoupons.filter((c) => c.enriched.did_instagram).length;
    const storyCount = enrichedCoupons.filter((c) => c.enriched.did_insta_story).length;
    const tiktokCount = enrichedCoupons.filter((c) => c.enriched.did_tiktok).length;
    return { active, redeemed, invited, socialCount, googleCount, instaCount, storyCount, tiktokCount };
  }, [enrichedCoupons, enrichedInvites]);

  const visibleList = useMemo(() => {
    let pool = [];
    if (subFilter === 'all') pool = [...enrichedCoupons, ...enrichedInvites];
    else if (subFilter === 'active') pool = enrichedCoupons.filter((c) => c.computedStatus === 'active');
    else if (subFilter === 'redeemed') pool = enrichedCoupons.filter((c) => c.computedStatus === 'redeemed');
    else if (subFilter === 'invited') pool = enrichedInvites;
    else if (subFilter === 'google') pool = enrichedCoupons.filter((c) => c.enriched.did_google_review);
    else if (subFilter === 'instagram') pool = enrichedCoupons.filter((c) => c.enriched.did_instagram);
    else if (subFilter === 'story') pool = enrichedCoupons.filter((c) => c.enriched.did_insta_story);
    else if (subFilter === 'tiktok') pool = enrichedCoupons.filter((c) => c.enriched.did_tiktok);

    const q = searchCode.trim().toLowerCase();
    if (!q) return pool;
    return pool.filter((item) => {
      const e = item.enriched || {};
      return [e.code, e.guest_name, e.phone, e.email, e.idNumber, e.lastRoomName, e.lastResCode, e.reward_title]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [subFilter, searchCode, enrichedCoupons, enrichedInvites]);

  return (
    <div className="space-y-5 text-xs">
      {/* HERO BANNER WITH LOGO & COVER ART */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0e1b38] via-[#13264d] to-[#0a1326] border border-amber-400/40 shadow-2xl">
        <img
          src="/og-preview.jpg"
          alt="Moda Suite Cover"
          className="pointer-events-none select-none absolute right-0 top-0 h-full w-1/2 object-cover opacity-20 mix-blend-lighten"
        />
        <div className="relative z-10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/og-preview.jpg"
                alt="Moda Suite Logo"
                className="w-14 h-14 rounded-2xl object-cover border-2 border-amber-400/70 shadow-lg shrink-0"
              />
              <div>
                <div className="text-[10px] uppercase tracking-widest text-amber-300 font-extrabold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" /> KADIKÖY MODA SUITE VIP MERKEZİ
                </div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-white">
                  Kuponlar, WhatsApp Ödül Davetleri &amp; Canlı QR Doğrulama
                </h2>
                <p className="text-gray-300 text-[11px] mt-0.5">
                  Oda kayıtları, kimlik bilgileri ve WhatsApp üzerinden gönderilen tüm ödül davetleri tek ekranda.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={camOpen ? stopCamera : startLiveCamera}
                className="px-3.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1.5 shadow-lg shadow-amber-500/20"
              >
                <Camera className="w-4 h-4" />
                <span>{camOpen ? 'Kamerayı Kapat' : '📷 Canlı Kamera QR Okut'}</span>
              </button>
              <label className="cursor-pointer px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold flex items-center gap-1.5">
                <QrCode className="w-4 h-4" />
                <span>{scanning ? 'Okunuyor...' : 'Fotoğraftan QR'}</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleQrPhotoScan} />
              </label>
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1.5 shadow-lg"
              >
                <PlusCircle className="w-4 h-4" />
                <span>Yeni Kupon Tanımla</span>
              </button>
            </div>
          </div>

          {/* 4 KPI CARDS */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-black/40 backdrop-blur border border-emerald-400/30 p-3.5">
              <div className="text-[10px] text-emerald-300 font-bold uppercase">Aktif VIP Kupon</div>
              <div className="text-2xl font-extrabold text-white mt-1">{stats.active}</div>
            </div>
            <div className="rounded-2xl bg-black/40 backdrop-blur border border-sky-400/30 p-3.5">
              <div className="text-[10px] text-sky-300 font-bold uppercase">WA Ödül Daveti Giden</div>
              <div className="text-2xl font-extrabold text-white mt-1">{stats.invited}</div>
            </div>
            <div className="rounded-2xl bg-black/40 backdrop-blur border border-amber-400/30 p-3.5">
              <div className="text-[10px] text-amber-300 font-bold uppercase">Kullanılan Ödül</div>
              <div className="text-2xl font-extrabold text-white mt-1">{stats.redeemed}</div>
            </div>
            <div className="rounded-2xl bg-black/40 backdrop-blur border border-pink-400/30 p-3.5">
              <div className="text-[10px] text-pink-300 font-bold uppercase">Google / Sosyal Dönüşüm</div>
              <div className="text-2xl font-extrabold text-white mt-1">{stats.socialCount}</div>
            </div>
          </div>
        </div>
      </div>

      {/* LIVE CAMERA & VERIFICATION */}
      {camOpen && (
        <div className="rounded-3xl bg-black/80 border border-amber-400/60 p-4 space-y-2 shadow-2xl">
          <div className="flex items-center justify-between text-amber-300 font-bold">
            <span>📷 QR Kodu Kameraya Tutun (Anında Veritabanından Doğrular)</span>
            <button type="button" onClick={stopCamera} className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"><X className="w-4 h-4" /></button>
          </div>
          <video ref={videoRef} className="w-full max-w-sm mx-auto rounded-2xl border border-white/20" muted playsInline />
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}

      {verifiedCard && (
        <div className={`rounded-3xl p-4 border shadow-xl ${verifiedCard.ok && verifiedCard.status === 'active' ? 'bg-emerald-950/70 border-emerald-400/70' : 'bg-rose-950/70 border-rose-400/70'} space-y-2`}>
          {verifiedCard.ok ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-extrabold text-sm text-white flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  {verifiedCard.coupon.code} • {verifiedCard.coupon.guest_name}
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] bg-white/15">
                    {verifiedCard.status === 'active' ? '✅ GERÇEK & GEÇERLİ' : verifiedCard.status === 'redeemed' ? '🎟️ DAHA ÖNCE KULLANILMIŞ' : '⌛ SÜRESİ DOLMUŞ'}
                  </span>
                </div>
                <div className="text-emerald-300 font-bold mt-1">{verifiedCard.coupon.reward_title}</div>
                {(() => { const full = coupons.find((c) => c.details?.code === verifiedCard.coupon.code)?.details || verifiedCard.coupon; return (
                <div className="text-[11px] text-gray-300 mt-0.5">Tel: {full.phone || full.phone_masked || '—'} • TC/Pas: {full.id_number || '—'} • Son Oda: {full.last_room_number || '—'}</div>); })()}
              </div>
              {verifiedCard.status === 'active' && (
                <button type="button" onClick={() => handleRedeem(verifiedCard.coupon.code)} className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-extrabold">✅ Kullanıldı İşaretle</button>
              )}
            </div>
          ) : (
            <div className="text-rose-200 font-bold">❌ SAHTE / GEÇERSİZ QR: {verifiedCard.code} — {verifiedCard.error}</div>
          )}
        </div>
      )}

      {/* CREATE COUPON FORM */}
      {showCreate && (
        <form onSubmit={handleCreateCoupon} className="rounded-3xl bg-[#0e1b38]/95 border border-emerald-400/45 p-5 space-y-3 shadow-xl">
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
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didGoogleReview} onChange={(e) => setForm({ ...form, didGoogleReview: e.target.checked })} /> ⭐ Google Yorum</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didInstagram} onChange={(e) => setForm({ ...form, didInstagram: e.target.checked })} /> 📸 Instagram Takip</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didInstaStory} onChange={(e) => setForm({ ...form, didInstaStory: e.target.checked })} /> 📲 @modasuitehotel Story</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.didTiktok} onChange={(e) => setForm({ ...form, didTiktok: e.target.checked })} /> 🎵 TikTok Takip</label>
          </div>
          <div className="flex flex-wrap gap-2">
            <input placeholder="Özel Hediye Notu (ör. Ücretsiz Geç Çıkış / Türk Kahvesi İkramı)" value={form.customGiftNote} onChange={(e) => setForm({ ...form, customGiftNote: e.target.value })} className="flex-1 min-w-[220px] rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <button type="submit" disabled={creating} className="px-4 py-2 rounded-xl bg-emerald-400 text-slate-950 font-extrabold">{creating ? 'Oluşturuluyor...' : '💾 Kuponu Oluştur'}</button>
          </div>
        </form>
      )}

      {/* FILTER BAR & SEARCH */}
      <div className="rounded-3xl bg-[#101c38]/90 border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: `Tümü (${enrichedCoupons.length + enrichedInvites.length})` },
              { id: 'active', label: `🎁 Aktif Kuponlar (${stats.active})` },
              { id: 'google', label: `⭐ Google Yorum (${stats.googleCount})` },
              { id: 'instagram', label: `📸 Instagram (${stats.instaCount})` },
              { id: 'story', label: `📲 Story (${stats.storyCount})` },
              { id: 'tiktok', label: `🎵 TikTok (${stats.tiktokCount})` },
              { id: 'invited', label: `📨 WA Davet (${stats.invited})` },
              { id: 'redeemed', label: `🎟️ Kullanılan (${stats.redeemed})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSubFilter(f.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition ${
                  subFilter === f.id ? 'bg-amber-400 text-slate-950' : 'bg-white/5 text-gray-300 hover:bg-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={loadAll} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold">🔄 Yenile</button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-2.5" />
          <input
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
            placeholder="Kupon, isim, oda ara" aria-label="Kupon kodu (MS-VIP-...), misafir adı, oda adı/no, TC/Pasaport veya telefon ara"
            className="w-full rounded-xl bg-black/45 border border-white/15 pl-10 pr-3 py-2 text-white"
          />
        </div>

        {msg && <div className="rounded-xl bg-amber-400/15 border border-amber-400/40 px-3 py-2 text-amber-200 font-bold">{msg}</div>}

        {/* CARDS GRID */}
        <div className="grid md:grid-cols-2 gap-3 max-h-[620px] overflow-y-auto pr-1">
          {visibleList.length === 0 ? (
            <div className="col-span-full text-gray-400 py-8 text-center">Bu filtrede henüz kayıt yok.</div>
          ) : visibleList.map((item) => {
            const e = item.enriched || {};
            const isInvite = item.kind === 'invite';
            return (
              <div
                key={`${item.kind}-${item.id}`}
                className={`rounded-2xl border p-4 space-y-2.5 flex flex-col justify-between transition ${
                  isInvite
                    ? 'bg-sky-950/30 border-sky-400/30'
                    : item.computedStatus === 'active'
                    ? 'bg-gradient-to-br from-[#142347] to-[#0c162d] border-amber-400/40 shadow-lg'
                    : 'bg-black/40 border-white/10 opacity-85'
                }`}
              >
                <div className="space-y-2">
                  {/* Top Row: Code + Status + Room Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-extrabold text-amber-300 bg-amber-400/10 border border-amber-400/30 px-2 py-0.5 rounded-lg">{e.code}</span>
                      {isInvite ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${item.hasClaimed ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-200'}`}>
                          {item.hasClaimed ? '✅ Kupon Oluşturdu' : '📨 WhatsApp Daveti Gönderildi'}
                        </span>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${item.computedStatus === 'active' ? 'bg-emerald-500/20 text-emerald-300' : item.computedStatus === 'redeemed' ? 'bg-sky-500/20 text-sky-300' : 'bg-rose-500/20 text-rose-300'}`}>
                          {item.computedStatus === 'active' ? '✅ Geçerli (Aktif)' : item.computedStatus === 'redeemed' ? '🎟️ Kullanıldı' : '⌛ Süresi Doldu'}
                        </span>
                      )}
                    </div>
                    {e.lastRoomName && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-white/10 border border-white/15 text-amber-200 font-bold text-[10px] flex items-center gap-1">
                        <BedDouble className="w-3 h-3" /> {e.lastRoomName}
                      </span>
                    )}
                  </div>

                  {/* Guest Name & Identity Match */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-base font-extrabold text-white">{e.guest_name}</div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${e.isIdentityMatched ? 'bg-indigo-500/25 text-indigo-200' : 'bg-amber-500/15 text-amber-300'}`}>
                      <UserCheck className="w-3 h-3" /> {e.isIdentityMatched ? 'Kimlik & Oda Eşleşti' : 'Eşleşme Bekliyor'}
                    </span>
                  </div>

                  {/* Reward or Invite Description */}
                  <div className="rounded-xl bg-black/35 border border-white/10 p-2.5 text-emerald-300 font-semibold text-[11px]">
                    {isInvite ? `${item.inviteLabel} — ${e.reward_title}` : e.reward_title}
                  </div>

                  {/* Social Badges */}
                  {!isInvite && (
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {e.google_api_verified && <span className="px-2 py-0.5 rounded bg-emerald-500/25 text-emerald-200 font-bold">✅ Google API 5★ Doğrulandı</span>}
                      {(e.ocr_verified_steps?.google || e.ocr_verified_steps?.instagram || e.ocr_verified_steps?.tiktok) && (
                        <span className="px-2 py-0.5 rounded bg-sky-500/25 text-sky-200 font-bold">🤖 Ekran Görüntüsü OCR Doğrulandı</span>
                      )}
                      {e.did_google_review && (
                        <a href="https://www.google.com/maps/place//data=!4m2!3m1!19sChIJF86CM164yhQRgbvcN5BD8tY" target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 font-semibold">
                          ⭐ Google 5 Yıldız {e.google_reviewer_name ? `(${e.google_reviewer_name})` : ''} ↗ Teyit Et
                        </a>
                      )}
                      {e.did_instagram && (
                        <a href="https://www.instagram.com/modasuitehotel/" target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded bg-pink-500/20 hover:bg-pink-500/35 text-pink-200 font-semibold">
                          📸 Instagram {e.instagram_handle || ''} ↗
                        </a>
                      )}
                      {e.did_insta_story && <span className="px-2 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-200">📲 @modasuitehotel Story</span>}
                      {e.did_tiktok && (
                        <a href="https://www.tiktok.com/@moda.suite" target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 font-semibold">
                          🎵 TikTok {e.tiktok_handle || ''} ↗
                        </a>
                      )}
                    </div>
                  )}

                  {/* Full Guest Details */}
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-gray-300 pt-1">
                    <span className="flex items-center gap-1 truncate"><Phone className="w-3 h-3 text-amber-300 shrink-0" /> {e.phone || '—'}</span>
                    <span className="flex items-center gap-1 truncate"><CreditCard className="w-3 h-3 text-amber-300 shrink-0" /> {e.idNumber || '—'}</span>
                    <span className="flex items-center gap-1 truncate"><Mail className="w-3 h-3 text-gray-400 shrink-0" /> {e.email || '—'}</span>
                    <span className="flex items-center gap-1 truncate"><Clock className="w-3 h-3 text-gray-400 shrink-0" /> {new Date(item.created_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  </div>
                  {e.lastStay && (
                    <div className="text-[10px] text-gray-400">
                      🏨 Konaklama: {e.lastStay} {e.lastResCode ? `• ${e.lastResCode}` : ''} {e.nationality ? `• ${e.nationality}` : ''}
                    </div>
                  )}
                  {item.computedStatus === 'redeemed' && (
                    <div className="rounded-lg bg-sky-500/15 border border-sky-400/35 px-2.5 py-1 text-[10px] text-sky-200 font-semibold">
                      🎟️ Kullanıldı: {e.redeemed_at ? new Date(e.redeemed_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—'} • İşleyen: {e.redeemed_by || 'Personel'}
                    </div>
                  )}
                </div>

                {/* Actions */}
                {!isInvite && (
                  <div className="pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => toggleQrImage(e.code)} className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold flex items-center gap-1">
                      <QrCode className="w-3.5 h-3.5" /> QR Göster
                    </button>
                    {item.computedStatus === 'active' && (
                      <>
                        <button type="button" onClick={() => handleSendCouponWhatsapp(item)} className="px-2.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 font-bold flex items-center gap-1">
                          <Send className="w-3.5 h-3.5" /> WA QR Gönder
                        </button>
                        <button type="button" onClick={() => handleRedeem(e.code)} className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold flex items-center gap-1 ml-auto">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Kullanıldı İşaretle
                        </button>
                      </>
                    )}
                  </div>
                )}

                {qrPreviews[e.code] && (
                  <div className="pt-2 flex items-center gap-3 border-t border-white/10">
                    <img src={qrPreviews[e.code]} alt={e.code} className="w-24 h-24 rounded-xl bg-white p-1" />
                    <div className="text-[11px] text-gray-300">
                      <div className="font-bold text-white">{e.code}</div>
                      <div>Bu QR kodu okutabilir veya &quot;WA QR Gönder&quot; ile WhatsApp&apos;tan gönderebilirsiniz.</div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function SiteAnalyticsPanel({ rooms = [] }) {
  const [events, setEvents] = useState([]);
  const [period, setPeriod] = useState('30d'); // 'today' | '7d' | '30d' | 'all'
  const [feedFilter, setFeedFilter] = useState('all'); // 'all' | 'page_view' | 'booking' | 'click'

  const loadAnalytics = async () => {
    const { data } = await supabase
      .from('automation_logs')
      .select('id,status,details,created_at')
      .eq('job_name', 'site_analytics')
      .order('created_at', { ascending: false })
      .limit(1500);
    if (Array.isArray(data)) setEvents(data);
  };

  useEffect(() => { void loadAnalytics(); }, []);

  const roomBySlug = new Map((rooms || []).map((rm) => [String(rm.slug || `oda-${rm.room_number}`).toLowerCase(), rm]));
  const roomByNum = new Map((rooms || []).map((rm) => [String(rm.room_number), rm]));
  const resolveRoomLabel = (suiteId, roomNum) => {
    const rm = (roomNum && roomByNum.get(String(roomNum))) || (suiteId && roomBySlug.get(String(suiteId).toLowerCase()));
    return rm ? `Oda ${rm.room_number} — ${rm.name}` : suiteId || 'Genel Vitrin';
  };

  const nowMs = Date.now();
  const todayStr = new Date().toLocaleDateString('sv-SE');
  const isToday = (ev) => String(ev.created_at || '').slice(0, 10) === todayStr;
  const withinDays = (ev, days) => {
    const t = new Date(ev.created_at).getTime();
    return Number.isFinite(t) && nowMs - t <= days * 86400000;
  };

  const filteredEvents = events.filter((ev) => {
    if (period === 'today') return isToday(ev);
    if (period === '7d') return withinDays(ev, 7);
    if (period === '30d') return withinDays(ev, 30);
    return true;
  });

  const countUniqueVisitors = (list) => {
    const set = new Set();
    list.forEach((e) => {
      if (e.details?.visitor_id) set.add(e.details.visitor_id);
      else if (e.details?.session_id) set.add(e.details.session_id);
      else set.add(e.id);
    });
    return set.size;
  };

  const todayAll = events.filter(isToday);
  const d7All = events.filter((e) => withinDays(e, 7));
  const d30All = events.filter((e) => withinDays(e, 30));

  const viewEvents = filteredEvents.filter((e) => e.status === 'page_view');
  const totalViews = viewEvents.length;
  const uniqueVisitors = countUniqueVisitors(filteredEvents);
  const returningCount = countUniqueVisitors(filteredEvents.filter((e) => e.details?.is_returning));
  const mobileViews = viewEvents.filter((e) => e.details?.device === 'mobile').length;
  const desktopViews = Math.max(0, totalViews - mobileViews);
  const mobilePct = totalViews > 0 ? Math.round((mobileViews / totalViews) * 100) : 0;

  const modalOpens = filteredEvents.filter((e) => e.status === 'booking_modal_open');
  const submits = filteredEvents.filter((e) => e.status === 'booking_submit').length;
  const abandoned = Math.max(0, modalOpens.length - submits);
  const interestPct = totalViews > 0 ? Math.round((modalOpens.length / totalViews) * 100) : 0;
  const completionPct = modalOpens.length > 0 ? Math.round((submits / modalOpens.length) * 100) : 0;

  const clickEvents = filteredEvents.filter((e) => e.status === 'site_click');
  const waClicks = clickEvents.filter((e) => e.details?.meta?.type === 'whatsapp').length;
  const telClicks = clickEvents.filter((e) => e.details?.meta?.type === 'phone').length;

  const suiteCounts = {};
  const suiteCovers = {};
  const dateCounts = {};
  modalOpens.forEach((e) => {
    const info = resolveSuiteInfo(e.details?.meta?.suiteId, e.details?.meta?.roomNum, rooms);
    const d = e.details?.meta?.checkInDate;
    suiteCounts[info.name] = (suiteCounts[info.name] || 0) + 1;
    suiteCovers[info.name] = info.cover;
    if (d) dateCounts[d] = (dateCounts[d] || 0) + 1;
  });
  const topSuites = Object.entries(suiteCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxSuite = Math.max(1, ...topSuites.map((x) => x[1]));
  const topDates = Object.entries(dateCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxDate = Math.max(1, ...topDates.map((x) => x[1]));

  // En çok bakılan / tıklanan aksiyonlar
  const actionCounts = {};
  filteredEvents.forEach((e) => {
    if (e.status === 'site_click') {
      const t = e.details?.meta?.type || 'button';
      const lbl = e.details?.meta?.label || t;
      const key =
        t === 'whatsapp' ? '💬 WhatsApp Butonu' :
        t === 'phone' ? '📞 Telefonla Ara' :
        t === 'arka_bahce' ? '🌿 Arka Bahçe / Menü' :
        t === 'otel_giris' ? '🛎️ Otel Misafir Portalı' :
        t === 'external' ? `🌐 Dış Link (${lbl})` :
        `🖱️ ${lbl}`;
      actionCounts[key] = (actionCounts[key] || 0) + 1;
    } else if (e.status === 'booking_modal_open') {
      actionCounts['🛏️ Rezervasyon Formu Açma'] = (actionCounts['🛏️ Rezervasyon Formu Açma'] || 0) + 1;
    } else if (e.status === 'scroll_depth') {
      const d = e.details?.meta?.depth || 50;
      actionCounts[`📜 Sayfa %${d} İnceleme`] = (actionCounts[`📜 Sayfa %${d} İnceleme`] || 0) + 1;
    } else if (e.status === 'cookie_accept_all') {
      actionCounts['🍪 Çerez Tam Onay'] = (actionCounts['🍪 Çerez Tam Onay'] || 0) + 1;
    }
  });
  const topActions = Object.entries(actionCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxAction = Math.max(1, ...topActions.map((x) => x[1]));

  // Kaynak, Şehir & OS Dağılımı
  const sourceCounts = {};
  const cityCounts = {};
  const osCounts = {};
  filteredEvents.forEach((e) => {
    if (e.status !== 'page_view' && e.status !== 'site_click' && e.status !== 'booking_modal_open') return;
    const src = e.details?.source || (e.details?.referrer && e.details.referrer !== 'direct' ? e.details.referrer : 'Direkt');
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
    if (e.details?.city || e.details?.country) {
      const cLabel = [e.details.city, e.details.country].filter(Boolean).join(', ');
      if (cLabel) cityCounts[cLabel] = (cityCounts[cLabel] || 0) + 1;
    }
    if (e.details?.os) osCounts[e.details.os] = (osCounts[e.details.os] || 0) + 1;
  });
  const topSources = Object.entries(sourceCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topCities = Object.entries(cityCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topOs = Object.entries(osCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const feedEvents = filteredEvents
    .filter((ev) => {
      if (feedFilter === 'page_view') return ev.status === 'page_view';
      if (feedFilter === 'booking') return ev.status === 'booking_modal_open' || ev.status === 'booking_submit' || ev.status === 'booking_error';
      if (feedFilter === 'click') return ev.status === 'site_click';
      return true;
    })
    .slice(0, 35);

  const topInterestSummary = topSuites[0]
    ? `${topSuites[0][0]} (${topSuites[0][1]}x)`
    : topActions[0]
    ? `${topActions[0][0]} (${topActions[0][1]}x)`
    : 'Veri toplanıyor';

  return (
    <div className="rounded-3xl bg-gradient-to-br from-[#0e1b38] via-[#102042] to-[#0a1326] border border-sky-400/35 p-5 sm:p-6 space-y-5 text-xs shadow-2xl">
      <div className="border-b border-white/10 pb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-serif text-lg sm:text-xl font-bold text-sky-300 flex items-center gap-2">
            <BarChart3 className="w-5 h-5" /> Ana Site Çerez &amp; Akıllı Ziyaretçi Analizi
          </h2>
          <p className="text-gray-300 text-[11px]">Günlük / 7 Gün / 30 Gün / Toplam sayaçlar, kaynak-şehir analizi, en çok bakılan süitler ve canlı akış.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            ['today', 'Bugün'],
            ['7d', '7 Gün'],
            ['30d', '30 Gün'],
            ['all', 'Toplam'],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPeriod(k)}
              className={`px-2.5 py-1.5 rounded-xl font-bold transition ${
                period === k ? 'bg-sky-400 text-slate-950' : 'bg-white/10 text-gray-200 hover:bg-white/20'
              }`}
            >
              {lbl}
            </button>
          ))}
          <button type="button" onClick={loadAnalytics} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold">🔄</button>
        </div>
      </div>

      {/* DÖNEM SAYAÇ ŞERİDİ (GÜNLÜK / 7 GÜN / 30 GÜN / TOPLAM) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { lbl: 'Bugün Hareket', val: todayAll.length, sub: `${todayAll.filter((e) => e.status === 'page_view').length} ziyaret • ${countUniqueVisitors(todayAll)} kişi`, cls: 'border-emerald-400/30 text-emerald-300' },
          { lbl: 'Son 7 Gün', val: d7All.length, sub: `${d7All.filter((e) => e.status === 'page_view').length} ziyaret • ${countUniqueVisitors(d7All)} kişi`, cls: 'border-sky-400/30 text-sky-300' },
          { lbl: 'Son 30 Gün', val: d30All.length, sub: `${d30All.filter((e) => e.status === 'page_view').length} ziyaret • ${countUniqueVisitors(d30All)} kişi`, cls: 'border-amber-400/30 text-amber-300' },
          { lbl: 'Toplam Kayıt', val: events.length, sub: `${events.filter((e) => e.status === 'page_view').length} ziyaret • ${countUniqueVisitors(events)} kişi`, cls: 'border-purple-400/30 text-purple-300' },
        ].map((c) => (
          <div key={c.lbl} className={`rounded-2xl bg-black/45 p-3 border ${c.cls}`}>
            <div className="text-[10px] font-bold uppercase opacity-85">{c.lbl}</div>
            <div className="text-xl font-extrabold text-white mt-0.5">{c.val}</div>
            <div className="text-[10px] text-gray-400 mt-0.5">{c.sub}</div>
          </div>
        ))}
      </div>

      {/* KPI CARDS (SEÇİLİ DÖNEM) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-black/40 p-3.5 border border-white/10">
          <div className="text-gray-400 text-[10px] font-bold uppercase">Sayfa Ziyareti / Tekil</div>
          <div className="text-2xl font-extrabold text-white mt-1">{totalViews} <span className="text-xs font-normal text-sky-300">/ {uniqueVisitors} kişi</span></div>
          <div className="text-[10px] text-gray-400">{returningCount} tekrar gelen misafir</div>
        </div>
        <div className="rounded-2xl bg-black/40 p-3.5 border border-sky-400/25">
          <div className="text-sky-300 text-[10px] font-bold uppercase">Mobil vs Masaüstü</div>
          <div className="text-2xl font-extrabold text-sky-300 mt-1">%{mobilePct} Mobil</div>
          <div className="text-[10px] text-gray-400">{mobileViews} Mobil • {desktopViews} Masaüstü</div>
        </div>
        <div className="rounded-2xl bg-black/40 p-3.5 border border-amber-400/25">
          <div className="text-amber-300 text-[10px] font-bold uppercase">Rezervasyon &amp; WhatsApp</div>
          <div className="text-2xl font-extrabold text-amber-300 mt-1">{modalOpens.length} <span className="text-xs font-normal text-gray-400">(%{interestPct})</span></div>
          <div className="text-[10px] text-emerald-300">💬 {waClicks} WhatsApp • 📞 {telClicks} Arama</div>
        </div>
        <div className="rounded-2xl bg-black/40 p-3.5 border border-rose-400/25">
          <div className="text-rose-300 text-[10px] font-bold uppercase">Terk Edilen / Tamamlanan</div>
          <div className="text-2xl font-extrabold text-rose-300 mt-1">{abandoned} <span className="text-xs font-normal text-emerald-300">/ {submits} Tamam</span></div>
          <div className="text-[10px] text-gray-400">Dönüşüm: %{completionPct}</div>
        </div>
      </div>

      <LeadSourcesCard />

      {/* TELEFON & WHATSAPP TIKLAMALARI (Google Ads dönüşümleriyle aynı tıklamalar) */}
      {(() => {
        const contact = events.filter((e) => e.status === 'site_click' && ['phone', 'whatsapp'].includes(e.details?.meta?.type));
        const cnt = (list, type) => list.filter((e) => e.details?.meta?.type === type).length;
        const periods = [
          { lbl: 'Bugün', list: contact.filter(isToday) },
          { lbl: 'Son 7 Gün', list: contact.filter((e) => withinDays(e, 7)) },
          { lbl: 'Son 30 Gün', list: contact.filter((e) => withinDays(e, 30)) },
        ];
        const inPeriod = contact.filter((e) => filteredEvents.includes(e));
        const groupBy = (fn) => Object.entries(inPeriod.reduce((m, e) => { const k = fn(e) || '—'; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6);
        const bySource = groupBy((e) => e.details?.source || 'Direkt');
        const byPage = groupBy((e) => e.details?.meta?.path || '/');
        return (
          <div className="rounded-2xl bg-black/40 p-4 border border-emerald-400/30 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="font-bold text-emerald-200">📞 Telefon &amp; 💬 WhatsApp Tıklamaları</div>
              <div className="text-[10px] text-gray-400">Sitede numaraya veya WhatsApp butonuna basan kişi sayısı (Google Ads'te "dönüşüm" olarak sayılır)</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {periods.map((p) => (
                <div key={p.lbl} className="rounded-xl bg-black/40 p-3 border border-white/10">
                  <div className="text-[10px] font-bold uppercase text-gray-400">{p.lbl}</div>
                  <div className="text-lg font-extrabold text-white mt-0.5">📞 {cnt(p.list, 'phone')} <span className="text-emerald-300">• 💬 {cnt(p.list, 'whatsapp')}</span></div>
                </div>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-3 text-[11px]">
              <div>
                <div className="text-gray-400 font-bold mb-1">Nereden geldiler? (seçili dönem)</div>
                {bySource.length === 0 ? <div className="text-gray-500">Henüz tıklama yok</div> : bySource.map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-white/5 py-0.5"><span className={/Reklam$/.test(k) ? 'text-amber-300 font-bold' : 'text-gray-200'}>{k}</span><span className="text-white font-bold">{v}</span></div>
                ))}
              </div>
              <div>
                <div className="text-gray-400 font-bold mb-1">Hangi sayfada tıkladılar?</div>
                {byPage.length === 0 ? <div className="text-gray-500">Henüz tıklama yok</div> : byPage.map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-white/5 py-0.5"><span className="text-gray-200 truncate pr-2">{k}</span><span className="text-white font-bold">{v}</span></div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* VISUAL FUNNEL & DEVICE SPLIT BARS */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2">
          <div className="flex justify-between font-bold text-sky-200">
            <span>📱 Cihaz Dağılımı</span>
            <span>%{mobilePct} Mobil / %{100 - mobilePct} Masaüstü</span>
          </div>
          <div className="h-3 w-full rounded-full bg-indigo-500/30 overflow-hidden flex">
            <div style={{ width: `${mobilePct}%` }} className="bg-sky-400 h-full transition-all" />
          </div>
        </div>
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2">
          <div className="flex justify-between font-bold text-amber-200">
            <span>🎯 Form Tamamlama Oranı</span>
            <span>%{completionPct} ({submits}/{modalOpens.length})</span>
          </div>
          <div className="h-3 w-full rounded-full bg-rose-500/30 overflow-hidden flex">
            <div style={{ width: `${completionPct}%` }} className="bg-emerald-400 h-full transition-all" />
          </div>
        </div>
      </div>

      {/* SUITE INTEREST & TOP CLICKED ACTIONS */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2.5">
          <div className="font-bold text-amber-300">🏨 En Çok İncelenen Süitler</div>
          {topSuites.length === 0 ? <div className="text-gray-400">Veri toplanıyor...</div> : topSuites.map(([k, v]) => (
            <div key={k} className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] border border-white/5 p-2">
              <img src={suiteCovers[k] || '/og-preview.jpg'} alt={k} className="w-11 h-11 rounded-lg object-cover border border-amber-400/35 shrink-0" />
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex justify-between text-[11px]"><span className="text-white font-semibold truncate pr-2">{k}</span><strong className="text-amber-300 shrink-0">{v} kez</strong></div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div style={{ width: `${Math.round((v / maxSuite) * 100)}%` }} className="h-full bg-gradient-to-r from-amber-400 to-amber-300 rounded-full" /></div>
              </div>
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2.5">
          <div className="font-bold text-sky-300">🔥 En Çok Şunlara Bakıldı / Tıklandı</div>
          {topActions.length === 0 ? <div className="text-gray-400">Veri toplanıyor...</div> : topActions.map(([k, v]) => (
            <div key={k} className="space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-white font-medium truncate pr-2">{k}</span><strong className="text-sky-300 shrink-0">{v} kez</strong></div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div style={{ width: `${Math.round((v / maxAction) * 100)}%` }} className="h-full bg-gradient-to-r from-sky-400 to-indigo-400 rounded-full" /></div>
            </div>
          ))}
        </div>
      </div>

      {/* DATES + SOURCES / CITIES / OS */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2.5">
          <div className="font-bold text-emerald-300">📅 En Çok Aranan Giriş Tarihleri</div>
          {topDates.length === 0 ? <div className="text-gray-400">Veri toplanıyor...</div> : topDates.map(([k, v]) => (
            <div key={k} className="space-y-1">
              <div className="flex justify-between text-[11px]"><span className="text-white font-medium">{k}</span><strong className="text-emerald-300">{v} arama</strong></div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div style={{ width: `${Math.round((v / maxDate) * 100)}%` }} className="h-full bg-gradient-to-r from-emerald-400 to-teal-300 rounded-full" /></div>
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-3">
          <div className="font-bold text-purple-300">🌍 Ziyaretçi Kaynağı, Şehir &amp; Sistem</div>
          <div className="flex flex-wrap gap-1.5">
            {topSources.length === 0 ? <span className="text-gray-400">Kaynak verisi bekleniyor...</span> : topSources.map(([k, v]) => (
              <span key={k} className="px-2 py-1 rounded-lg bg-purple-500/15 border border-purple-400/30 text-purple-200 text-[10px] font-bold">{k}: {v}</span>
            ))}
          </div>
          {topCities.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {topCities.map(([k, v]) => (
                <span key={k} className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-[10px] font-bold">📍 {k}: {v}</span>
              ))}
            </div>
          )}
          {topOs.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {topOs.map(([k, v]) => (
                <span key={k} className="px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-200 text-[10px] font-bold">💻 {k}: {v}</span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RECENT VISITOR TIMELINE */}
      <div className="rounded-2xl bg-black/30 p-4 border border-white/10 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-white flex items-center gap-2">
              <span>🕒 Son Ziyaretçi Hareketleri (Canlı Akış)</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px]">🔥 En Çok: {topInterestSummary}</span>
            </div>
            <div className="text-[10px] text-gray-400 mt-0.5">
              Bugün: <strong className="text-emerald-300">{todayAll.length}</strong> • 7 Gün: <strong className="text-sky-300">{d7All.length}</strong> • 30 Gün: <strong className="text-amber-300">{d30All.length}</strong> • Toplam: <strong className="text-white">{events.length}</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              ['all', `Tümü (${filteredEvents.length})`],
              ['page_view', 'Ziyaret'],
              ['booking', 'Süit / Rez'],
              ['click', 'Tıklamalar'],
            ].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFeedFilter(k)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                  feedFilter === k ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-gray-300 hover:bg-white/20'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {feedEvents.length === 0 ? (
            <div className="text-gray-400 py-3 text-center">Bu filtrede henüz hareket yok.</div>
          ) : feedEvents.map((ev) => {
            const osLabel = ev.details?.os ? ` (${ev.details.os})` : '';
            const dev = (ev.details?.device === 'mobile' ? '📱 Mobil' : '💻 Masaüstü') + osLabel;
            const cityTag = ev.details?.city ? ` • 📍 ${ev.details.city}` : ev.details?.country ? ` • 📍 ${ev.details.country}` : '';
            const srcTag = ev.details?.source && ev.details.source !== 'Direkt' ? ` • ${ev.details.source}` : '';
            const rLabel = resolveRoomLabel(ev.details?.meta?.suiteId, ev.details?.meta?.roomNum);
            const dt = ev.details?.meta?.checkInDate ? ` • Tarih: ${ev.details.meta.checkInDate}` : '';
            const actLabel =
              ev.status === 'page_view'
                ? '👁️ Site Ziyareti'
                : ev.status === 'booking_modal_open'
                ? `🛏️ Süit İlgisi (${rLabel}${dt})`
                : ev.status === 'booking_submit'
                ? `✅ Rezervasyon Gönderildi (${rLabel}${dt})`
                : ev.status === 'site_click'
                ? `🖱️ Tıklandı: ${ev.details?.meta?.label || ev.details?.meta?.type || 'Buton'}`
                : ev.status === 'scroll_depth'
                ? `📜 Sayfanın %${ev.details?.meta?.depth || 50}'sine İndi`
                : ev.status === 'cookie_accept_all'
                ? '🍪 Çerez Onayı Verildi'
                : `⚡ ${ev.status}`;
            return (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/5 px-3 py-1.5 text-[11px]">
                <span className="text-gray-200 font-medium">{actLabel}</span>
                <span className="text-gray-400 text-[10px]">{dev}{cityTag}{srcTag} • {new Date(ev.created_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
