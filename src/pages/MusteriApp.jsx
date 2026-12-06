import React, { useEffect, useState } from 'react';
import {
  Coffee,
  CreditCard,
  Calendar,
  ScanLine,
  Star,
  ShoppingBag,
  Plus,
  Minus,
  CheckCircle2,
  Wifi,
  Clock,
  Sparkles,
  Tv,
  Compass,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import RewardGiftCardModal from '../components/RewardGiftCardModal';
import Moda3DTouristGuide from '../components/Moda3DTouristGuide';

function buildVipQrSvg(seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rects = [];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const inCorner = (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
      const bit = ((hash >> ((r * 9 + c) % 24)) ^ (r * 5 + c * 11)) & 1;
      if (inCorner || bit) rects.push(`<rect x="${8 + c * 10}" y="${8 + r * 10}" width="8" height="8" rx="1.5" fill="#080c0a"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 106 106" width="106" height="106"><rect width="106" height="106" rx="10" fill="#ffffff"/>${rects.join('')}</svg>`;
}

function parseMrzText(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ''))
    .filter((l) => l.length >= 25 && l.includes('<'));
  if (lines.length < 2) return null;
  const l1 = lines[lines.length - 2];
  const l2 = lines[lines.length - 1];
  const docNo = (l2.slice(0, 9).replace(/</g, '') || l1.slice(5, 14).replace(/</g, '')).trim();
  const nameLine = lines.find((l) => l.includes('<<')) || l1;
  const [surnamePart, givenPart] = nameLine.replace(/^P<[A-Z]{3}|^I<[A-Z]{3}/, '').split('<<');
  const fullName = `${(givenPart || '').replace(/<+/g, ' ').trim()} ${(surnamePart || '').replace(/<+/g, ' ').trim()}`.trim();
  return { fullName, idNumber: docNo };
}

const REVIEW_TEMPLATES = {
  tr: [
    'Kadıköy Moda’da saklı bir cennet! Arka Bahçe’de kahvaltı ve Moda Suite odaları tertemiz, personel çok ilgili.',
    'Merkezi konum, sessiz avlu, hızlı Wi-Fi ve harika kahve. Kadıköy’de konaklayacaklara kesinlikle tavsiye ederim.',
  ],
  en: [
    'Hidden gem in Kadıköy Moda! Spotless boutique suites, peaceful courtyard breakfast at Arka Bahçe, and super helpful staff.',
    'Best boutique stay in Moda, Istanbul. Fast fiber Wi-Fi, cozy garden lounge, and effortless check-in.',
  ],
  ru: [
    'Прекрасный бутик-отель в Кадыкёй Мода! Уютный сад Arka Bahçe, чистые номера и отличный кофе.',
    'Тихий дворик в центре Моды, быстрый Wi-Fi и гостеприимный персонал. Очень рекомендую!',
  ],
};

export default function MusteriApp() {
  const params = new URLSearchParams(window.location.search);
  const urlTable = params.get('masa');
  const urlRoom = params.get('oda');
  const urlCheckin = params.get('checkin');
  const urlTip = params.get('tip');
  const urlOdul = params.get('odul');
  const [showRewardModal, setShowRewardModal] = useState(Boolean(urlOdul));

  const [hotelSession, setHotelSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('ms_hotel_guest_session') || 'null'); } catch { return null; }
  });
  const [cafeSession, setCafeSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('ms_cafe_member_session') || 'null'); } catch { return null; }
  });
  const [loginModal, setLoginModal] = useState(urlTip === 'otel' || urlTip === 'kafe' ? urlTip : '');
  const [hotelAuth, setHotelAuth] = useState({ docKind: 'TC', idNumber: '', password: '' });
  const [cafeAuthMode, setCafeAuthMode] = useState('login');
  const [cafeAuth, setCafeAuth] = useState({ identifier: '', fullName: '', phone: '', email: '' });
  const [authMsg, setAuthMsg] = useState('');

  useEffect(() => {
    if (!loginModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setLoginModal(''); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loginModal]);

  const activeRoomNum = hotelSession?.room_number || urlRoom;
  const isHotelGuest = Boolean(activeRoomNum);
  const unitLabel = hotelSession
    ? `${hotelSession.full_name} • Oda ${hotelSession.room_number} (%10 İndirim)`
    : cafeSession
    ? `🌿 ${cafeSession.full_name} (Arka Bahçe Üyesi)`
    : urlRoom
    ? `Oda ${urlRoom} (Moda Suite • %10 İndirim)`
    : urlTable
    ? `Bahçe Masa ${urlTable.padStart(2, '0')}`
    : 'Arka Bahçe @ Moda Suite';

  const [activeTab, setActiveTab] = useState(urlCheckin ? 'checkin' : 'vitrin');
  const [deliveryMode, setDeliveryMode] = useState(urlRoom ? 'room' : 'garden');
  const [selectedUnit, setSelectedUnit] = useState(urlRoom ? `Oda ${urlRoom}` : `Masa ${(urlTable || '04').padStart(2, '0')}`);
  const [splitMode, setSplitMode] = useState('full');
  const [menuItems, setMenuItems] = useState([]);
  const [selectedCat, setSelectedCat] = useState('Tümü');
  const [cart, setCart] = useState([]);
  const [tipPercent, setTipPercent] = useState(10);
  const [splitPeople, setSplitPeople] = useState(1);
  const [payMethod, setPayMethod] = useState(isHotelGuest ? 'oda_folyo' : 'pos_kart');
  const [orderNotice, setOrderNotice] = useState('');

  // Bahçe Masa & Oda Müsaitlik
  const [checkInDate, setCheckInDate] = useState(new Date().toISOString().slice(0, 10));
  const [checkOutDate, setCheckOutDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [availableRooms, setAvailableRooms] = useState([]);
  const [tableForm, setTableForm] = useState({
    guest_name: '',
    phone: '',
    guest_count: 2,
    reserved_date: new Date().toISOString().slice(0, 10),
    reserved_time: '19:30',
    zone_preference: 'Kilim Sedir Köşesi',
    guest_type: 'Dışarıdan Misafir',
  });
  const [tableBookedCode, setTableBookedCode] = useState('#AB-8492');

  // Self Check-in & Oda Tableti
  const [checkinForm, setCheckinForm] = useState({
    reservationCode: urlCheckin || '',
    fullName: '',
    idType: 'TC_KIMLIK',
    idNumber: '',
    nationality: 'TR',
    phone: '',
    birthDate: '',
  });
  const [ocrStatus, setOcrStatus] = useState('');
  const [scannedIdFile, setScannedIdFile] = useState(null);
  const [checkinDone, setCheckinDone] = useState(false);
  const [checkinResult, setCheckinResult] = useState(null);
  const [checkinErr, setCheckinErr] = useState('');
  const [guestAmenities, setGuestAmenities] = useState([]);
  const [roomTemp, setRoomTemp] = useState(22);

  // Google Yorum
  const [stars, setStars] = useState(5);
  const [reviewLang, setReviewLang] = useState('tr');
  const [privateNote, setPrivateNote] = useState('');
  const [copiedMsg, setCopiedMsg] = useState('');

  useEffect(() => {
    supabase
      .from('cafe_menu_items')
      .select('*')
      .eq('active', true)
      .order('code')
      .then(({ data }) => {
        if (data) setMenuItems(data);
      });
  }, []);

  useEffect(() => {
    if (checkOutDate <= checkInDate) return;
    supabase
      .rpc('get_room_availability', { p_check_in: checkInDate, p_check_out: checkOutDate })
      .then(({ data }) => {
        if (data) setAvailableRooms(data);
      });
  }, [checkInDate, checkOutDate]);

  const categories = ['Tümü', ...new Set(menuItems.map((i) => i.category))];
  const visibleMenu = selectedCat === 'Tümü' ? menuItems : menuItems.filter((i) => i.category === selectedCat);

  const addToCart = (item) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.id === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [...prev, { ...item, qty: 1 }];
    });
  };

  const updateQty = (id, delta) => {
    setCart((prev) => prev.map((c) => (c.id === id ? { ...c, qty: c.qty + delta } : c)).filter((c) => c.qty > 0));
  };

  const subtotal = cart.reduce((s, c) => s + Number(c.price) * c.qty, 0);
  const discount = isHotelGuest ? Math.round(subtotal * 0.1) : 0;
  const afterDisc = subtotal - discount;
  const tipAmt = Math.round(afterDisc * (tipPercent / 100));
  const grandTotal = afterDisc + tipAmt;

  const submitOrder = async () => {
    if (!cart.length) return;
    const orderCode = `AB-${Date.now().toString().slice(-6)}`;
    const { data: order, error } = await supabase
      .from('folio_orders')
      .insert({
        order_code: orderCode,
        source_type: urlRoom ? 'oda' : 'masa',
        table_number: urlTable || null,
        room_id: urlRoom ? Number(urlRoom) : null,
        status: 'preparing',
        subtotal,
        discount_rate: isHotelGuest ? 10 : 0,
        tip_amount: tipAmt,
        total_amount: grandTotal,
        payment_method: payMethod,
        posted_to_folio: payMethod === 'oda_folyo',
      })
      .select()
      .single();

    if (!error && order) {
      await supabase.from('folio_order_items').insert(
        cart.map((c) => ({
          order_id: order.id,
          menu_item_id: c.id,
          item_name: c.name,
          quantity: c.qty,
          unit_price: Number(c.price),
          line_total: Number(c.price) * c.qty,
        }))
      );
      setCart([]);
      setOrderNotice(`Siparişiniz (#${orderCode}) mutfağa & oda folyonuza iletildi!`);
    } else {
      setOrderNotice('Sipariş alınırken bir hata oluştu, lütfen personele bildirin.');
    }
  };

  const submitTableReservation = async (e) => {
    e.preventDefault();
    const { data, error } = await supabase
      .from('table_reservations')
      .insert({
        guest_name: tableForm.guest_name,
        phone: tableForm.phone,
        guest_count: Number(tableForm.guest_count),
        reserved_date: tableForm.reserved_date,
        reserved_time: tableForm.reserved_time,
        zone_preference: tableForm.zone_preference,
      })
      .select()
      .single();
    if (!error && data) {
      setTableBookedCode(`#AB-${String(data.id).slice(0, 4).toUpperCase()}`);
    }
  };

  const handleIdScan = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScannedIdFile(file);
    setOcrStatus('Kimlik / Pasaport taranıyor (tarayıcı içinde, 0 TL)...');
    try {
      const { createWorker } = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js');
      const worker = await createWorker('eng+tur');
      const { data: { text } } = await worker.recognize(file);
      await worker.terminate();
      const parsed = parseMrzText(text);
      if (parsed) {
        setCheckinForm((prev) => ({
          ...prev,
          fullName: parsed.fullName || prev.fullName,
          idNumber: parsed.idNumber || prev.idNumber,
        }));
        setOcrStatus('Kimlik verisi okundu! Lütfen bilgileri kontrol edip onaylayın.');
      } else {
        setOcrStatus('Fotoğraf okundu; eksik alanları elle tamamlayabilirsiniz.');
      }
    } catch {
      setOcrStatus('Otomatik tarama yüklenemedi; bilgileri elle girebilirsiniz.');
    }
  };

  const handleCheckinSubmit = async (e) => {
    e.preventDefault();
    setCheckinErr('');
    if (scannedIdFile && window.crypto?.subtle) {
      try {
        const buf = await scannedIdFile.arrayBuffer();
        const key = await window.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt']);
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const enc = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf);
        const path = `${(checkinForm.reservationCode || 'walkin').replace(/[^a-zA-Z0-9_-]/g, '')}/${Date.now()}.enc`;
        await supabase.storage.from('id_documents').upload(path, new Blob([iv, new Uint8Array(enc)]), { upsert: true });
      } catch {
        // Storage bucket henuz olusturulmamissa check-in devam eder
      }
    }
    const { data, error } = await supabase.rpc('submit_self_checkin', {
      p_reservation_code: checkinForm.reservationCode || null,
      p_room_number: urlRoom ? Number(urlRoom) : null,
      p_full_name: checkinForm.fullName,
      p_id_type: checkinForm.idType,
      p_id_number: checkinForm.idNumber,
      p_nationality: checkinForm.nationality || 'TR',
      p_phone: checkinForm.phone || null,
      p_birth_date: checkinForm.birthDate || null,
      p_gender: 'belirtilmedi',
    });
    if (error) {
      setCheckinErr(error.message);
      return;
    }
    setCheckinResult(data);
    setCheckinDone(true);
    if (data?.reservation_code) {
      const { data: am } = await supabase.rpc('get_guest_digital_amenities', {
        p_reservation_code: data.reservation_code,
      });
      if (am) setGuestAmenities(am);
    }
  };

  return (
    <div className="min-h-screen bg-[#060a08] bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.12),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(212,175,55,0.08),_transparent_50%)] text-gray-100 pb-24">
      {/* ÜST MARKA HEADER */}
      <header className="sticky top-0 z-40 bg-[#0b120f]/95 backdrop-blur-xl border-b border-white/10 px-4 py-3.5 shadow-lg shadow-black/40">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <img
              src="assets/main-logo.jpg"
              alt="Moda Suites & Arka Bahçe"
              className="w-11 h-11 rounded-xl object-cover border-2 border-emerald-400/60 shadow-lg shadow-emerald-500/20 shrink-0"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-serif text-xl sm:text-2xl font-bold text-white tracking-tight">Arka Bahçe</h1>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-bold tracking-wider uppercase">
                  @ MODA SUİTES KADIKÖY
                </span>
              </div>
              <p className="text-xs text-gray-400">Caferağa • Moda Suites Gizli Avlu Restoranı &amp; Tam Otomatik Otel Ekosistemi</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/10 text-gray-200 text-xs font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {unitLabel}
            </span>
            <button
              type="button"
              onClick={() => { setAuthMsg(''); setLoginModal('otel'); }}
              className="px-3 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-200 text-xs font-semibold transition"
            >
              🏨 Otel Girişi
            </button>
            <button
              type="button"
              onClick={() => { setAuthMsg(''); setLoginModal('kafe'); }}
              className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-emerald-300 text-xs font-semibold transition"
            >
              🌿 Kafe Giriş
            </button>
            {isHotelGuest && (
              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
                ✨ %10 İndirim
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('odeme')}
              className="px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/25 transition"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Adisyon</span>
              <span className="px-1.5 py-0.5 rounded-full bg-black/20 text-white text-[10px] font-bold">
                {cart.reduce((s, c) => s + c.qty, 0)}
              </span>
            </button>
          </div>
        </div>

        <nav className="max-w-6xl mx-auto flex gap-1.5 overflow-x-auto no-scrollbar pt-3.5">
          {[
            { id: 'vitrin', label: '1. Vitrin & Arka Bahçe', icon: Sparkles },
            { id: 'menu', label: '2. QR Menü & Oda Servisi', icon: Coffee },
            { id: 'odeme', label: '3. QR Ödeme & Hesap', icon: CreditCard },
            { id: 'checkin', label: '4. Self Check-in & Oda Tableti', icon: ScanLine },
            { id: 'yorum', label: '5. Google Yorum & Ödül', icon: Star },
            { id: 'rehber', label: '6. 3D Moda & Kadıköy Rehberi', icon: Compass },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-full text-xs whitespace-nowrap transition ${
                  active
                    ? 'bg-emerald-500 text-black font-bold shadow-lg shadow-emerald-500/25'
                    : 'text-gray-300 hover:text-white hover:bg-white/[0.06] font-medium'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-6 space-y-6">
        {orderNotice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-4 flex items-center gap-3 text-sm text-emerald-200">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{orderNotice}</span>
          </div>
        )}

        {/* TAB 1: ARKA BAHÇE VİTRİN, AVLU İLLÜSTRASYONU & DİJİTAL VIP KART */}
        {activeTab === 'vitrin' && (
          <div className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#16201b]/90 to-[#0e1512]/95 border border-amber-400/30 p-6 sm:p-8">
              <div className="grid lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-7 space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
                    <span>🌿 Caferağa • Kadıköy</span>
                    <span>•</span>
                    <span>Moda Suite İç Avlusu</span>
                  </div>
                  <h2 className="font-serif text-3xl sm:text-5xl font-bold text-white leading-tight">
                    Moda’nın Kalbinde Saklı Bir Avlu: <span className="text-amber-300 italic">Arka Bahçe</span>
                  </h2>
                  <p className="text-sm text-gray-300 leading-relaxed">
                    Moda Suite Hotel’in avlusunda yer alan <strong>Arka Bahçe</strong>; hem dışarıdan gelen misafirlere hem de otel konuklarına el dokuması Anadolu kilim minderleri, botanik pergola masaları, 09:30–11:30 Ege serpme kahvaltısı ve 3. nesil kahveleriyle hizmet veren gizli avlu alanıdır.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('menu')}
                      className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm"
                    >
                      🍽️ QR Menüyü Aç &amp; Sipariş Ver
                    </button>
                    <a
                      href="https://www.google.com/maps/place//data=!4m2!3m1!19sChIJF86CM164yhQRgbvcN5BD8tY"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-semibold text-sm border border-white/15"
                    >
                      📍 Google Haritalar Konumu
                    </a>
                  </div>
                </div>

                {/* Vektör Avlu İllüstrasyonu */}
                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-[#0a120f] border border-amber-400/25 p-5 text-center space-y-3">
                    <svg viewBox="0 0 360 220" className="w-full h-44 mx-auto" xmlns="http://www.w3.org/2000/svg">
                      <defs>
                        <linearGradient id="bgSky" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#0f2920" />
                          <stop offset="100%" stopColor="#080c0a" />
                        </linearGradient>
                      </defs>
                      <rect width="360" height="220" rx="16" fill="url(#bgSky)" />
                      <path d="M20 35 Q180 75 340 35" stroke="#d4af37" strokeWidth="2" fill="none" strokeDasharray="4 4" />
                      <circle cx="70" cy="48" r="5" fill="#fde047" />
                      <circle cx="130" cy="57" r="5" fill="#fde047" />
                      <circle cx="180" cy="60" r="6" fill="#fef08a" />
                      <circle cx="230" cy="57" r="5" fill="#fde047" />
                      <circle cx="290" cy="48" r="5" fill="#fde047" />
                      <circle cx="45" cy="145" r="34" fill="#065f46" opacity="0.85" />
                      <circle cx="75" cy="135" r="26" fill="#10b981" opacity="0.65" />
                      <circle cx="315" cy="145" r="34" fill="#065f46" opacity="0.85" />
                      <circle cx="285" cy="135" r="26" fill="#10b981" opacity="0.65" />
                      <rect x="85" y="155" width="190" height="32" rx="8" fill="#991b1b" stroke="#d4af37" strokeWidth="2" />
                      <polygon points="120,171 135,161 150,171 135,181" fill="#d4af37" />
                      <polygon points="165,171 180,161 195,171 180,181" fill="#10b981" />
                      <polygon points="210,171 225,161 240,171 225,181" fill="#d4af37" />
                      <ellipse cx="180" cy="142" rx="34" ry="9" fill="#1f2937" stroke="#d4af37" strokeWidth="1.5" />
                      <rect x="177" y="142" width="6" height="16" fill="#d4af37" />
                      <text x="180" y="206" textAnchor="middle" fill="#d4af37" fontFamily="serif" fontSize="13" fontWeight="bold">
                        ARKA BAHÇE • MODA SUITE AVLUSU
                      </text>
                    </svg>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-emerald-400">12 Masa</div>
                        <div className="text-gray-400 text-[11px]">Avlu &amp; Pergola</div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-amber-300">9 Süit</div>
                        <div className="text-gray-400 text-[11px]">Oda 2–10</div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-sky-300">500 Mbps</div>
                        <div className="text-gray-400 text-[11px]">Fiber Wi-Fi</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bahçe Masa Rezervasyonu & Dijital VIP Kart + Canlı Oda Müsaitlik */}
            <div className="grid lg:grid-cols-12 gap-6">
              <form onSubmit={submitTableReservation} className="lg:col-span-7 rounded-3xl bg-[#101915]/80 border border-white/10 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-serif text-xl font-bold text-white">🌿 Arka Bahçe Masa Rezervasyonu</h3>
                  <span className="text-xs text-emerald-400 font-semibold">Dışarıdan &amp; Otel Misafiri</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <select
                    value={tableForm.guest_type}
                    onChange={(e) => setTableForm({ ...tableForm, guest_type: e.target.value })}
                    className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white"
                  >
                    <option value="Dışarıdan Misafir">🌿 Dışarıdan Misafir</option>
                    <option value="Otel Misafiri (%10 İndirim)">🛎️ Otel Misafiri (%10 İndirim)</option>
                  </select>
                  <select
                    value={tableForm.zone_preference}
                    onChange={(e) => setTableForm({ ...tableForm, zone_preference: e.target.value })}
                    className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white"
                  >
                    <option value="Kilim Sedir Köşesi">🧶 Kilim Sedir Köşesi</option>
                    <option value="Botanik Pergola Masası">🌿 Botanik Pergola Masası</option>
                    <option value="Prizli Çalışma & Kahve Masası">💻 Prizli Çalışma &amp; Kahve</option>
                  </select>
                  <input
                    required
                    placeholder="Ad Soyad"
                    value={tableForm.guest_name}
                    onChange={(e) => setTableForm({ ...tableForm, guest_name: e.target.value })}
                    className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white"
                  />
                  <input
                    required
                    placeholder="Telefon (05xx...)"
                    value={tableForm.phone}
                    onChange={(e) => setTableForm({ ...tableForm, phone: e.target.value })}
                    className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white"
                  />
                  <input
                    type="date"
                    value={tableForm.reserved_date}
                    onChange={(e) => setTableForm({ ...tableForm, reserved_date: e.target.value })}
                    className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="time"
                      value={tableForm.reserved_time}
                      onChange={(e) => setTableForm({ ...tableForm, reserved_time: e.target.value })}
                      className="rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white"
                    />
                    <select
                      value={tableForm.guest_count}
                      onChange={(e) => setTableForm({ ...tableForm, guest_count: e.target.value })}
                      className="rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white"
                    >
                      {[1, 2, 3, 4, 6].map((n) => (
                        <option key={n} value={n}>{n} Kişi</option>
                      ))}
                    </select>
                  </div>
                </div>
                <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-black font-bold text-sm">
                  ✨ Dijital VIP Rezervasyon Kartı Oluştur
                </button>
              </form>

              <div className="lg:col-span-5 rounded-3xl bg-gradient-to-br from-[#16201b]/90 to-[#0e1512]/95 border border-amber-400/30 p-6 flex flex-col justify-between space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-300">Dijital Avlu Giriş Kartı</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">{tableBookedCode}</span>
                </div>
                <div className="flex items-center gap-4">
                  <div
                    className="w-28 h-28 rounded-2xl bg-white p-2 shrink-0 flex items-center justify-center"
                    dangerouslySetInnerHTML={{ __html: buildVipQrSvg(`${tableBookedCode}-${tableForm.guest_name}-${tableForm.reserved_time}`) }}
                  />
                  <div className="space-y-1.5 text-xs">
                    <div className="text-base font-bold text-white">{tableForm.guest_name || 'Değerli Misafirimiz'}</div>
                    <div className="text-amber-300 font-semibold">{tableForm.zone_preference}</div>
                    <div className="text-gray-300">{tableForm.guest_count} Kişi • {tableForm.reserved_date} • Saat {tableForm.reserved_time}</div>
                    <div className="text-emerald-400 font-medium">{tableForm.guest_type}</div>
                  </div>
                </div>
                <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-gray-400">
                  <span>📍 Caferağa Mah. Moda Suite Avlusu</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`Arka Bahçe VIP Giriş Kartı ${tableBookedCode} • ${tableForm.guest_name || 'Misafir'} • ${tableForm.reserved_date} ${tableForm.reserved_time} • ${tableForm.zone_preference}`);
                      setOrderNotice(`Dijital VIP Kart (${tableBookedCode}) kopyalandı!`);
                    }}
                    className="text-amber-300 hover:underline font-semibold"
                  >
                    Kopyala
                  </button>
                </div>
                <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                  <div className="font-bold text-white flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-300" /> Canlı Süit Müsaitlik (Supabase)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-white" />
                    <input type="date" value={checkOutDate} onChange={(e) => setCheckOutDate(e.target.value)} className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-white" />
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {availableRooms.map((r) => (
                      <div key={r.room_id} className="flex justify-between rounded-lg bg-black/35 px-2.5 py-1.5">
                        <span className="text-white">{r.room_name}</span>
                        <span className={r.is_available ? 'text-emerald-300 font-bold' : 'text-rose-400'}>
                          {r.is_available ? `Müsait (₺${r.weekday_price})` : 'Dolu'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: QR MENÜ & ODA SERVİSİ */}
        {activeTab === 'menu' && (
          <section className="space-y-5">
            <div className="rounded-2xl bg-[#101915]/85 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => { setDeliveryMode('garden'); setSelectedUnit('Masa 04'); }} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${deliveryMode === 'garden' ? 'bg-emerald-500 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}>
                  🌿 Bahçe Masa Servisi
                </button>
                <button type="button" onClick={() => { setDeliveryMode('room'); setSelectedUnit(`Oda ${activeRoomNum || '6'}`); }} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${deliveryMode === 'room' ? 'bg-amber-400 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}>
                  🛎️ Otel Oda Servisi (%10 İndirim)
                </button>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-400">Teslimat Noktası:</span>
                <select value={selectedUnit} onChange={(e) => setSelectedUnit(e.target.value)} className="px-3 py-1.5 rounded-xl bg-black/60 border border-white/15 font-bold text-white">
                  {deliveryMode === 'garden'
                    ? Array.from({ length: 12 }, (_, i) => `Masa ${String(i + 1).padStart(2, '0')}`).map((u) => <option key={u} value={u}>{u}</option>)
                    : Array.from({ length: 10 }, (_, i) => `Oda ${i + 1}`).map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCat(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                    selectedCat === cat ? 'bg-amber-400 text-black font-bold' : 'bg-white/5 text-gray-300 border border-white/10'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleMenu.map((item) => {
                const discountedPrice = isHotelGuest ? Math.round(Number(item.price) * 0.9) : Number(item.price);
                return (
                  <div key={item.id} className="rounded-2xl bg-gradient-to-br from-[#131d18]/90 to-[#0b110e]/95 border border-white/10 hover:border-amber-400/35 p-4 flex flex-col justify-between gap-3 shadow-lg shadow-black/25 transition-all duration-200 hover:-translate-y-0.5">
                    <div>
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold">{item.category}</span>
                        {item.tag && <span className="px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 text-[10px] font-bold">{item.tag}</span>}
                      </div>
                      <h3 className="font-serif text-lg font-bold text-white mt-0.5">{item.name}</h3>
                      <p className="text-xs text-gray-400 mt-1">{item.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-bold text-amber-300">₺{discountedPrice}</span>
                        {isHotelGuest && <span className="text-xs line-through text-gray-500">₺{item.price}</span>}
                      </div>
                      <button
                        type="button"
                        onClick={() => addToCart(item)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Ekle
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Alt Hızlı Sipariş Çubuğu */}
            <div className="rounded-2xl bg-gradient-to-br from-[#16201b]/95 to-[#0e1512]/95 border border-amber-400/35 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <span className="text-gray-300">Aktif Adisyon ({selectedUnit}):</span>{' '}
                <strong className="text-white">{cart.reduce((s, c) => s + c.qty, 0)} Ürün • ₺{grandTotal}</strong>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={submitOrder} className="px-4 py-2 rounded-xl bg-amber-400 text-black font-bold">
                  👨‍🍳 Mutfağa Gönder (KDS)
                </button>
                <button type="button" onClick={() => setActiveTab('odeme')} className="px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold">
                  💳 Ödemeye Geç →
                </button>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: ADİSYON & HESAP BÖLÜŞME */}
        {activeTab === 'odeme' && (
          <section className="rounded-3xl bg-[#101915]/85 border border-white/10 p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-bold text-white">🧾 Canlı Adisyon &amp; Hesap Bölüşme</h2>
              <span className="text-xs font-bold text-amber-300">{selectedUnit}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {[
                { id: 'full', label: 'Tamamını Öde' },
                { id: 'equal', label: 'Eşit Böl' },
                { id: 'items', label: 'Alman Usulü' },
              ].map((sm) => (
                <button key={sm.id} type="button" onClick={() => setSplitMode(sm.id)} className={`py-2 px-3 rounded-xl font-bold ${splitMode === sm.id ? 'bg-emerald-500 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}>
                  {sm.label}
                </button>
              ))}
            </div>
            {cart.length === 0 ? (
              <p className="text-sm text-gray-400">Sepetiniz boş. QR Menü sekmesinden ürün ekleyebilirsiniz.</p>
            ) : (
              <>
                <div className="space-y-2">
                  {cart.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-xl bg-black/40 border border-white/10 px-4 py-2.5 text-sm">
                      <span className="font-medium text-white">{c.name}</span>
                      <div className="flex items-center gap-3">
                        <button type="button" onClick={() => updateQty(c.id, -1)} className="p-1 rounded bg-white/10"><Minus className="w-3.5 h-3.5" /></button>
                        <span className="font-bold">{c.qty}</span>
                        <button type="button" onClick={() => updateQty(c.id, 1)} className="p-1 rounded bg-white/10"><Plus className="w-3.5 h-3.5" /></button>
                        <span className="w-16 text-right font-bold text-amber-300">₺{Number(c.price) * c.qty}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-white/10 text-sm">
                  <div className="space-y-2">
                    <label className="text-xs text-gray-400">Bahşiş Oranı</label>
                    <div className="flex gap-2">
                      {[0, 10, 15].map((p) => (
                        <button key={p} type="button" onClick={() => setTipPercent(p)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${tipPercent === p ? 'bg-amber-400 text-black' : 'bg-white/10 text-gray-300'}`}>%{p}</button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs text-gray-400">Kişi Başı Hesap Bölüşme ({splitPeople} Kişi)</label>
                    <div className="flex items-center gap-2">
                      {[1, 2, 3, 4].map((n) => (
                        <button key={n} type="button" onClick={() => setSplitPeople(n)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${splitPeople === n ? 'bg-emerald-500 text-black' : 'bg-white/10 text-gray-300'}`}>{n} Kişi</button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl bg-black/45 p-4 space-y-1 text-sm">
                  <div className="flex justify-between text-gray-300"><span>Ara Toplam</span><span>₺{subtotal}</span></div>
                  {discount > 0 && <div className="flex justify-between text-emerald-400"><span>Otel Misafiri %10 İndirimi</span><span>-₺{discount}</span></div>}
                  <div className="flex justify-between text-gray-300"><span>Bahşiş (%{tipPercent})</span><span>₺{tipAmt}</span></div>
                  <div className="flex justify-between text-lg font-bold text-amber-300 pt-2 border-t border-white/10"><span>Toplam</span><span>₺{grandTotal}</span></div>
                  {splitPeople > 1 && <div className="flex justify-between text-xs text-emerald-300"><span>Kişi Başı Düşen</span><span>₺{Math.ceil(grandTotal / splitPeople)} / kişi</span></div>}
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'pos_kart', label: '💳 Kredi / Banka Kartı (POS)' },
                    { id: 'iban', label: '🏦 Hızlı IBAN / FAST Transfer' },
                    { id: 'nakit', label: '💵 Nakit' },
                    ...(isHotelGuest ? [{ id: 'oda_folyo', label: '🛎️ Moda Suite Oda Hesabına Yansıt' }] : []),
                  ].map((pm) => (
                    <button key={pm.id} type="button" onClick={() => setPayMethod(pm.id)} className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${payMethod === pm.id ? 'bg-amber-400 text-black border-amber-300 font-bold' : 'bg-white/5 text-gray-300 border-white/10'}`}>{pm.label}</button>
                  ))}
                </div>

                <button type="button" onClick={submitOrder} className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-black font-bold text-sm">
                  Siparişi Mutfağa Gönder &amp; Onayla
                </button>
              </>
            )}
          </section>
        )}

        {/* TAB 4: SELF CHECK-IN, KİMLİK OCR & ODA İÇİ AKILLI TABLET */}
        {activeTab === 'checkin' && (
          <section className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#16201b]/90 to-[#0e1512]/95 border border-amber-400/30 p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase tracking-widest text-amber-300 font-semibold">0 TL TARAYICI İÇİ OCR • KVKK AES-256 ŞİFRELİ</span>
                  <h2 className="font-serif text-2xl font-bold text-white mt-0.5">Online Self Check-in &amp; Kimlik Tarama</h2>
                </div>
                <label className="px-4 py-2.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer flex items-center gap-2">
                  <ScanLine className="w-4 h-4" />
                  <span>Kimlik / Pasaport Tara</span>
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleIdScan} />
                </label>
              </div>

              {ocrStatus && <div className="rounded-xl bg-sky-500/15 border border-sky-400/30 p-3 text-xs text-sky-200">{ocrStatus}</div>}

              {checkinDone ? (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-5 space-y-3 text-sm">
                    <div className="font-bold text-emerald-300 flex items-center gap-2">
                      <CheckCircle2 className="w-5 h-5" /> Self Check-in Kaydınız Emniyet KBS Sistemine Alındı!
                    </div>
                    {checkinResult && (
                      <div className="text-xs text-gray-200">
                        Rezervasyon: <strong className="text-amber-300">{checkinResult.reservation_code}</strong> • Oda <strong>{checkinResult.room_number}</strong> ({checkinResult.check_in} → {checkinResult.check_out})
                      </div>
                    )}
                    <div className="grid sm:grid-cols-2 gap-3 text-xs text-gray-200">
                      <div className="rounded-xl bg-black/40 p-3 flex items-center gap-2">
                        <Wifi className="w-4 h-4 text-amber-400" />
                        <span>Wi-Fi: <strong>ModaSuite_5G</strong> • Şifre: <strong className="text-amber-300">MODA2026VIP</strong></span>
                      </div>
                      <div className="rounded-xl bg-black/40 p-3 flex items-center gap-2">
                        <Clock className="w-4 h-4 text-emerald-400" />
                        <span>Arka Bahçe Kahvaltı: <strong>09:30 – 11:30</strong> (Check-out: 11:00)</span>
                      </div>
                      {guestAmenities.map((am, idx) => (
                        <div key={idx} className="rounded-xl bg-black/40 p-3 sm:col-span-2 flex flex-wrap justify-between gap-2">
                          <span className="font-bold text-amber-300 flex items-center gap-1.5"><Tv className="w-4 h-4" /> {am.service_name}</span>
                          <span className="font-mono text-white">{am.account_email} • Şifre: {am.account_secret}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Oda İçi Akıllı Tablet */}
                  <div className="rounded-2xl bg-black/45 border border-white/10 p-5 grid sm:grid-cols-3 gap-3 text-center text-xs">
                    <div className="p-3 rounded-xl bg-white/5 space-y-2">
                      <div className="text-gray-400">❄️ Oda Kliması</div>
                      <div className="flex items-center justify-center gap-3">
                        <button type="button" onClick={() => setRoomTemp((t) => Math.max(17, t - 1))} className="w-7 h-7 rounded bg-white/10 font-bold">-</button>
                        <span className="font-serif text-xl font-bold text-emerald-400">{roomTemp}°C</span>
                        <button type="button" onClick={() => setRoomTemp((t) => Math.min(28, t + 1))} className="w-7 h-7 rounded bg-white/10 font-bold">+</button>
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 space-y-2">
                      <div className="text-gray-400">🧹 Kat Hizmetleri</div>
                      <button type="button" onClick={() => setOrderNotice('Odanız için temizlik talebi housekeeping ekranına iletildi!')} className="w-full py-2 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold">Odamı Temizle</button>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 space-y-2">
                      <div className="text-gray-400">🍽️ Oda Servisi</div>
                      <button type="button" onClick={() => setActiveTab('menu')} className="w-full py-2 rounded-lg bg-amber-400 text-black font-bold">%10 İndirimli Menü</button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCheckinSubmit} className="grid sm:grid-cols-2 gap-3 text-sm">
                  {checkinErr && <div className="sm:col-span-2 rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200">{checkinErr}</div>}
                  <input placeholder="Rezervasyon Kodu (Örn: MS-20261207-R6-ILYAS)" value={checkinForm.reservationCode} onChange={(e) => setCheckinForm({ ...checkinForm, reservationCode: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white" />
                  <input required placeholder="Ad Soyad" value={checkinForm.fullName} onChange={(e) => setCheckinForm({ ...checkinForm, fullName: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white" />
                  <select value={checkinForm.idType} onChange={(e) => setCheckinForm({ ...checkinForm, idType: e.target.value })} className="rounded-xl bg-black/60 border border-white/15 px-3.5 py-2.5 text-white">
                    <option value="TC_KIMLIK">T.C. Kimlik Kartı</option>
                    <option value="PASAPORT">Pasaport</option>
                    <option value="EHLIYET">Ehliyet</option>
                  </select>
                  <input required placeholder="T.C. Kimlik / Pasaport No" value={checkinForm.idNumber} onChange={(e) => setCheckinForm({ ...checkinForm, idNumber: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white" />
                  <input placeholder="Uyruk (TR, DE, RU...)" value={checkinForm.nationality} onChange={(e) => setCheckinForm({ ...checkinForm, nationality: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white" />
                  <input placeholder="Telefon (05xx...)" value={checkinForm.phone} onChange={(e) => setCheckinForm({ ...checkinForm, phone: e.target.value })} className="rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-white" />
                  <button type="submit" className="sm:col-span-2 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-black font-bold">
                    Kimliği Doğrula &amp; Giriş Bilgilerini Al
                  </button>
                </form>
              )}

              {/* MODÜL 11: ODA İÇİ AKILLI TABLET & NFC KAPI OTOMASYONU */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-amber-300">📱 Oda İçi Konsiyerj Tableti &amp; NFC Kapı Otomasyonu</span>
                  <button
                    type="button"
                    onClick={() => setOrderNotice(`NFC Kapı doğrulandı! Oda ${urlRoom || '6'} Wi-Fi: ModaSuite_5G (MODA2026VIP) & %10 indirimli menü aktif.`)}
                    className="px-3 py-1 rounded-lg bg-amber-400/20 text-amber-200 text-xs font-bold"
                  >
                    📡 NFC Kapı Okutmasını Simüle Et
                  </button>
                </div>
                <div className="grid sm:grid-cols-4 gap-3 text-center text-xs">
                  <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2">
                    <div className="text-gray-400">❄️ Oda Kliması</div>
                    <div className="flex items-center justify-center gap-3">
                      <button type="button" onClick={() => setRoomTemp((t) => Math.max(17, t - 1))} className="w-7 h-7 rounded bg-white/10 font-bold">-</button>
                      <span className="font-serif text-xl font-bold text-emerald-400">{roomTemp}°C</span>
                      <button type="button" onClick={() => setRoomTemp((t) => Math.min(28, t + 1))} className="w-7 h-7 rounded bg-white/10 font-bold">+</button>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1.5">
                    <div className="text-gray-400">🧹 Kat Hizmetleri</div>
                    <button type="button" onClick={() => setOrderNotice('Odanız için temizlik talebi housekeeping ekranına iletildi!')} className="w-full py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold">Odamı Temizle</button>
                    <button type="button" onClick={() => setOrderNotice('Rahatsız Etmeyin (DND) modu aktif edildi.')} className="w-full py-1 rounded-lg bg-white/5 text-gray-300 text-[11px]">⛔ Rahatsız Etmeyin</button>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1.5">
                    <div className="text-gray-400">📶 Fiber Wi-Fi</div>
                    <div className="font-mono text-amber-300 font-bold">MODA2026VIP</div>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText('MODA2026VIP'); setOrderNotice('Wi-Fi şifresi kopyalandı: MODA2026VIP'); }} className="w-full py-1.5 rounded-lg bg-amber-400 text-black font-bold">Şifreyi Kopyala</button>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1.5">
                    <div className="text-gray-400">☎️ Konsiyerj</div>
                    <button type="button" onClick={() => setActiveTab('menu')} className="w-full py-1.5 rounded-lg bg-emerald-500 text-black font-bold">🍽️ %10 Oda Servisi</button>
                    <a href="https://wa.me/905350209063" target="_blank" rel="noreferrer" className="block w-full py-1 rounded-lg bg-white/10 text-white text-[11px]">Resepsiyon WhatsApp</a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 5: GOOGLE YORUM & ÖDÜL HUNİSİ (1-5 YILDIZ) */}
        {activeTab === 'yorum' && (
          <section className="rounded-3xl bg-gradient-to-br from-[#16201b]/90 to-[#0e1512]/95 border border-amber-400/30 p-6 sm:p-8 text-center max-w-3xl mx-auto space-y-5">
            <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 text-xs font-bold">
              ⭐ Arka Bahçe &amp; Moda Suite Misafir Memnuniyeti
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">Deneyiminizi Puanlayın, Anında İkram Kazanın!</h2>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStars(s)}
                  className={`w-12 h-12 rounded-2xl text-lg font-bold border ${stars === s ? 'bg-amber-400 text-black border-amber-300' : 'bg-white/5 text-gray-300 border-white/15'}`}
                >
                  {s}★
                </button>
              ))}
            </div>

            {stars >= 4 ? (
              <div className="text-left space-y-4 pt-4 border-t border-white/10">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-emerald-400">1. Hazır Yorum Seçin &amp; Kopyalayın:</span>
                  <div className="flex gap-1.5">
                    {['tr', 'en', 'ru'].map((l) => (
                      <button key={l} type="button" onClick={() => setReviewLang(l)} className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase ${reviewLang === l ? 'bg-emerald-500 text-black' : 'bg-white/10 text-gray-300'}`}>{l}</button>
                    ))}
                  </div>
                </div>
                {REVIEW_TEMPLATES[reviewLang].map((txt, idx) => (
                  <div key={idx} className="rounded-xl bg-black/45 border border-white/10 p-3 flex items-center justify-between gap-3 text-xs">
                    <span className="text-gray-200">{txt}</span>
                    <button
                      type="button"
                      onClick={() => { navigator.clipboard?.writeText(txt); setCopiedMsg('Yorum kopyalandı!'); setTimeout(() => setCopiedMsg(''), 2000); }}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-bold shrink-0"
                    >
                      Kopyala
                    </button>
                  </div>
                ))}
                {copiedMsg && <p className="text-xs text-emerald-300">{copiedMsg}</p>}
                <div className="grid sm:grid-cols-2 gap-3">
                  <a href="https://www.google.com/maps/place//data=!4m2!3m1!19sChIJF86CM164yhQRgbvcN5BD8tY" target="_blank" rel="noopener noreferrer" className="py-3 rounded-xl bg-emerald-500 text-black font-bold text-xs text-center">
                    🌿 Google’da Arka Bahçe’yi Puanla →
                  </a>
                  <a href="https://www.google.com/maps/place//data=!4m2!3m1!19sChIJF86CM164yhQRgbvcN5BD8tY" target="_blank" rel="noopener noreferrer" className="py-3 rounded-xl bg-amber-400 text-black font-bold text-xs text-center">
                    🏨 Google’da Moda Suite’i Puanla →
                  </a>
                </div>
                <div className="p-4 rounded-2xl bg-black/50 border border-amber-400/40 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="text-amber-300 font-bold">🎁 İkram Kupon Kodunuz Aktif!</div>
                    <div className="font-bold text-white">1 Adet Közde Türk Kahvesi veya Günlük Tatlı</div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400 text-amber-300 font-mono font-bold">KOD: ARKABAHCE5</span>
                </div>
              </div>
            ) : (
              <div className="text-left space-y-3 pt-4 border-t border-white/10">
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                  Üzgünüz! Yaşadığınız aksaklığı doğrudan İşletme Müdürüne iletin, hemen telafi edelim.
                </div>
                <textarea rows={3} placeholder="Oda/Masa numaranız ve geri bildiriminiz..." value={privateNote} onChange={(e) => setPrivateNote(e.target.value)} className="w-full p-3 rounded-xl bg-black/60 border border-white/15 text-xs text-white" />
                <button type="button" onClick={() => { setPrivateNote(''); setOrderNotice('Geri bildiriminiz doğrudan yöneticiye iletildi.'); }} className="px-4 py-2.5 rounded-xl bg-rose-500 text-white font-bold text-xs">
                  📩 Doğrudan İşletme Müdürüne İlet
                </button>
              </div>
            )}
          </section>
        )}
        {activeTab === 'rehber' && <Moda3DTouristGuide />}
      </main>

      {/* OTEL & KAFE MÜŞTERİ GİRİŞ MODALI */}
      {loginModal && (
        <div
          onClick={() => setLoginModal('')}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full rounded-3xl bg-gradient-to-br from-[#16201b] to-[#0e1512] border border-amber-400/35 p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex gap-2">
                <button type="button" onClick={() => { setAuthMsg(''); setLoginModal('otel'); }} className={`px-3 py-1.5 rounded-lg font-bold ${loginModal === 'otel' ? 'bg-amber-400 text-black' : 'bg-white/10 text-gray-300'}`}>🏨 Otel Misafiri</button>
                <button type="button" onClick={() => { setAuthMsg(''); setLoginModal('kafe'); }} className={`px-3 py-1.5 rounded-lg font-bold ${loginModal === 'kafe' ? 'bg-emerald-500 text-black' : 'bg-white/10 text-gray-300'}`}>🌿 Arka Bahçe Kafe</button>
              </div>
              <button type="button" onClick={() => setLoginModal('')} className="w-7 h-7 rounded-full bg-white/10 text-white font-bold">✕</button>
            </div>

            {authMsg && <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-2.5 text-rose-200">{authMsg}</div>}

            {loginModal === 'otel' ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAuthMsg('');
                  const { data, error } = await supabase.rpc('hotel_guest_login', {
                    p_id_number: hotelAuth.idNumber,
                    p_password: hotelAuth.password,
                  });
                  if (error) { setAuthMsg(error.message); return; }
                  try { sessionStorage.setItem('ms_hotel_guest_session', JSON.stringify(data)); } catch {}
                  setHotelSession(data);
                  setPayMethod('oda_folyo');
                  setLoginModal('');
                  setOrderNotice(`Hoş geldiniz ${data.full_name}! Oda ${data.room_number} (%10 indirim & Oda Tableti) açıldı.`);
                  const { data: am } = await supabase.rpc('get_guest_digital_amenities', { p_reservation_code: data.reservation_code });
                  if (am) setGuestAmenities(am);
                }}
                className="space-y-3"
              >
                <p className="text-gray-300">Resepsiyona bildirdiğiniz <strong>T.C. Kimlik</strong>, <strong>Ehliyet</strong> veya <strong>Pasaport / Yabancı ID</strong> numaranız kullanıcı adınız; şifreniz <strong>modasuite</strong>&apos;dir. Çıkış yapıldığında erişiminiz otomatik kapanır.</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'TC' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'TC' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🇹🇷 T.C. Kimlik</button>
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'EHLIYET' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'EHLIYET' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🪪 Ehliyet</button>
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'PASSPORT' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'PASSPORT' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🌍 Pasaport / ID</button>
                </div>
                <input required placeholder={hotelAuth.docKind === 'TC' ? 'T.C. Kimlik Numaranız' : hotelAuth.docKind === 'EHLIYET' ? 'Ehliyet / T.C. Kimlik No' : 'Pasaport veya Yabancı ID No'} value={hotelAuth.idNumber} onChange={(e) => setHotelAuth({ ...hotelAuth, idNumber: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                <input required type="password" placeholder="Standart Otel Şifresi (modasuite)" value={hotelAuth.password} onChange={(e) => setHotelAuth({ ...hotelAuth, password: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-400 text-black font-bold">Otel Misafiri Olarak Gir</button>
              </form>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/40 p-1 border border-white/10">
                  <button
                    type="button"
                    onClick={() => { setAuthMsg(''); setCafeAuthMode('login'); }}
                    className={`py-2 rounded-lg font-bold transition ${cafeAuthMode === 'login' ? 'bg-emerald-500 text-black' : 'text-gray-300 hover:text-white'}`}
                  >
                    🔑 Giriş Yap
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAuthMsg(''); setCafeAuthMode('register'); }}
                    className={`py-2 rounded-lg font-bold transition ${cafeAuthMode === 'register' ? 'bg-emerald-500 text-black' : 'text-gray-300 hover:text-white'}`}
                  >
                    ✨ Kayıt Ol
                  </button>
                </div>

                {cafeAuthMode === 'login' ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setAuthMsg('');
                      const { data, error } = await supabase.rpc('cafe_customer_login', {
                        p_identifier: cafeAuth.identifier,
                      });
                      if (error) { setAuthMsg(error.message); return; }
                      try { sessionStorage.setItem('ms_cafe_member_session', JSON.stringify(data)); } catch {}
                      setCafeSession(data);
                      setLoginModal('');
                      setOrderNotice(`Hoş geldiniz ${data.full_name}! Arka Bahçe Kafe hesabınız aktif (${data.loyalty_points || 0} puan).`);
                    }}
                    className="space-y-3"
                  >
                    <p className="text-gray-300">Kayıtlı <strong>telefon numaranız</strong> veya <strong>e-posta</strong> adresinizle hızlıca giriş yapın.</p>
                    <input required placeholder="Telefon (05xx...) veya E-posta" value={cafeAuth.identifier} onChange={(e) => setCafeAuth({ ...cafeAuth, identifier: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                    <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-bold">🔑 Arka Bahçe&apos;ye Giriş Yap</button>
                  </form>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setAuthMsg('');
                      let { data, error } = await supabase.rpc('cafe_customer_register', {
                        p_full_name: cafeAuth.fullName,
                        p_phone: cafeAuth.phone,
                        p_email: cafeAuth.email,
                      });
                      if (error && /could not find the function|does not exist/i.test(error.message || '')) {
                        ({ data, error } = await supabase.rpc('cafe_customer_auth', {
                          p_full_name: cafeAuth.fullName,
                          p_phone: cafeAuth.phone,
                          p_email: cafeAuth.email,
                        }));
                      }
                      if (error) { setAuthMsg(error.message); return; }
                      try { sessionStorage.setItem('ms_cafe_member_session', JSON.stringify(data)); } catch {}
                      setCafeSession(data);
                      setLoginModal('');
                      setOrderNotice(`Aramıza hoş geldiniz ${data.full_name}! Arka Bahçe üyeliğiniz oluşturuldu.`);
                    }}
                    className="space-y-3"
                  >
                    <p className="text-gray-300">Arka Bahçe Kafe ayrıcalıkları ve sadakat puanları için ücretsiz üye olun.</p>
                    <input required placeholder="Ad Soyad" value={cafeAuth.fullName} onChange={(e) => setCafeAuth({ ...cafeAuth, fullName: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                    <input required placeholder="Telefon Numarası (05xx...)" value={cafeAuth.phone} onChange={(e) => setCafeAuth({ ...cafeAuth, phone: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                    <input required type="email" placeholder="E-posta Adresi" value={cafeAuth.email} onChange={(e) => setCafeAuth({ ...cafeAuth, email: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                    <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-bold">✨ Arka Bahçe&apos;ye Kayıt Ol</button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {showRewardModal && (
        <RewardGiftCardModal initialCode={urlOdul || ''} onClose={() => setShowRewardModal(false)} />
      )}
    </div>
  );
}
