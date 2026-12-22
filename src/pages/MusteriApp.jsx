import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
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
  Search,
  LogOut,
  Download,
  Copy,
  BedDouble,
  Utensils,
  Camera,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { trackSiteEvent } from '../utils/siteAnalytics';
import RewardGiftCardModal from '../components/RewardGiftCardModal';
import Moda3DTouristGuide from '../components/Moda3DTouristGuide';

const HOTEL_WIFI_NETWORKS = [
  { id: 'kat1', ssid: 'MODASUITKAT1', pass: 'modasuit34', zone: '1. Kat & Lobi', band: '2.4 GHz' },
  { id: 'kat1_5g', ssid: 'MODASUITKAT1 5ghz', pass: 'modasuit34', zone: '1. Kat Yüksek Hız', band: '5 GHz' },
  { id: 'kat2', ssid: 'MODASUITKAT2', pass: 'modasuit34', zone: '2. Kat Süitler', band: '2.4 / 5 GHz' },
  { id: 'bahce', ssid: 'MODA SUİT BAHÇE', pass: 'Modasuit34', zone: 'Arka Bahçe Avlu', band: 'Avlu Fiber' },
];

const ARKA_BAHCE_PHOTOS = [
  'assets/hotel/arka-bahce/arka-bahce1 (1).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (2).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (3).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (4).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (5).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (6).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (7).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (8).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (9).webp',
];

function downloadWifiMobileConfig(ssid, pass) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const uuid1 = `ms-wifi-${ssid.replace(/[^a-zA-Z0-9]/g, '')}-cfg`;
  const uuid2 = `ms-wifi-${ssid.replace(/[^a-zA-Z0-9]/g, '')}-top`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>PayloadContent</key><array><dict>
    <key>AutoJoin</key><true/>
    <key>EncryptionType</key><string>WPA</string>
    <key>HIDDEN_NETWORK</key><false/>
    <key>Password</key><string>${esc(pass)}</string>
    <key>PayloadDisplayName</key><string>${esc(ssid)}</string>
    <key>PayloadIdentifier</key><string>com.modasuitehotel.wifi.${esc(uuid1)}</string>
    <key>PayloadType</key><string>com.apple.wifi.managed</string>
    <key>PayloadUUID</key><string>${esc(uuid1)}</string>
    <key>PayloadVersion</key><integer>1</integer>
    <key>SSID_STR</key><string>${esc(ssid)}</string>
  </dict></array>
  <key>PayloadDisplayName</key><string>Moda Suite Wi-Fi (${esc(ssid)})</string>
  <key>PayloadIdentifier</key><string>com.modasuitehotel.profile.${esc(uuid2)}</string>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>${esc(uuid2)}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict></plist>`;
  const blob = new Blob([xml], { type: 'application/x-apple-aspen-config' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${ssid.replace(/\s+/g, '_')}.mobileconfig`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

const UI_I18N = {
  tr: {
    hotelLoginBtn: '🏨 Otel Girişi',
    cafeLoginBtn: '🌿 Kafe Giriş / Üye Ol',
    logoutBtn: 'Çıkış',
    tabVitrin: '🌿 Vitrin & Bahçe',
    tabKahvalti: '🍳 Kahvaltı & Etkinlik',
    tabMenu: '☕ QR Menü',
    tabOdeme: '💳 Adisyon & Ödeme',
    tabOdam: '🛏️ Odam & Wi-Fi',
    tabCheckin: '🪪 Self Check-in',
    tabGaleri: '📸 Avlu Galeri & SSS',
    tabYorum: '⭐ Yorum & Görüş',
    tabRehber: '🧭 3D Rehber',
    hotelModalHint: 'Resepsiyona bildirdiğiniz T.C. Kimlik, Ehliyet veya Pasaport numaranız kullanıcı adınız; şifreniz konakladığınız ODA NUMARASIDIR (örn. 6).',
    hotelModalBtn: 'Otel Misafiri Olarak Gir',
  },
  en: {
    hotelLoginBtn: '🏨 Guest Login',
    cafeLoginBtn: '🌿 Cafe Login',
    logoutBtn: 'Sign out',
    tabVitrin: '🌿 Courtyard',
    tabKahvalti: '🍳 Breakfast & Events',
    tabMenu: '☕ QR Menu',
    tabOdeme: '💳 Bill & Pay',
    tabOdam: '🛏️ My Room & Wi-Fi',
    tabCheckin: '🪪 Self Check-in',
    tabGaleri: '📸 Gallery & FAQ',
    tabYorum: '⭐ Review & Feedback',
    tabRehber: '🧭 3D Guide',
    hotelModalHint: 'Enter your Passport / National ID number registered at reception as username; your password is your ROOM NUMBER (e.g. 6).',
    hotelModalBtn: 'Sign In as Hotel Guest',
  },
  ru: {
    hotelLoginBtn: '🏨 Вход для гостей',
    cafeLoginBtn: '🌿 Вход в кафе',
    logoutBtn: 'Выйти',
    tabVitrin: '🌿 Дворик',
    tabKahvalti: '🍳 Завтрак и События',
    tabMenu: '☕ QR Меню',
    tabOdeme: '💳 Счёт и Оплата',
    tabOdam: '🛏️ Мой номер и Wi-Fi',
    tabCheckin: '🪪 Онлайн Check-in',
    tabGaleri: '📸 Галерея и FAQ',
    tabYorum: '⭐ Отзывы',
    tabRehber: '🧭 3D Гид',
    hotelModalHint: 'Введите номер паспорта или ID, указанный при заезде; пароль — НОМЕР ВАШЕЙ КОМНАТЫ (например, 6).',
    hotelModalBtn: 'Войти как гость отеля',
  },
};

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

function WifiConnectPanel({ onNotice, compact = false }) {
  const [qrMap, setQrMap] = useState({});

  useEffect(() => {
    let active = true;
    Promise.all(
      HOTEL_WIFI_NETWORKS.map(async (net) => {
        const payload = `WIFI:T:WPA;S:${net.ssid};P:${net.pass};;`;
        try {
          const url = await QRCode.toDataURL(payload, { width: 140, margin: 1, color: { dark: '#080c0a', light: '#ffffff' } });
          return [net.id, url];
        } catch {
          return [net.id, ''];
        }
      })
    ).then((entries) => {
      if (active) setQrMap(Object.fromEntries(entries));
    });
    return () => { active = false; };
  }, []);

  return (
    <div className={`grid gap-3 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
      {HOTEL_WIFI_NETWORKS.map((net) => (
        <div
          key={net.id}
          className="rounded-2xl bg-black/45 border border-sky-300/20 hover:border-sky-300/45 p-3.5 flex flex-col justify-between gap-2.5 text-xs transition"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-bold text-white flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>{net.ssid}</span>
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5">{net.zone} • {net.band}</div>
            </div>
            {qrMap[net.id] && (
              <img
                src={qrMap[net.id]}
                alt={`${net.ssid} Wi-Fi QR`}
                className="w-14 h-14 rounded-lg bg-white p-0.5 shrink-0"
              />
            )}
          </div>
          <div className="rounded-xl bg-white/[0.04] border border-white/10 px-2.5 py-1.5 flex items-center justify-between">
            <span className="text-gray-400">Şifre:</span>
            <span className="font-mono font-bold text-amber-300">{net.pass}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(net.pass);
                onNotice?.(`✅ ${net.ssid} şifresi kopyalandı: ${net.pass}`);
              }}
              className="py-1.5 px-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-bold text-[11px] flex items-center justify-center gap-1"
            >
              <Copy className="w-3 h-3" /> Şifre Kopyala
            </button>
            <button
              type="button"
              onClick={() => {
                downloadWifiMobileConfig(net.ssid, net.pass);
                onNotice?.(`🍏 ${net.ssid} Apple Wi-Fi profili indirildi — Ayarlar > Profil İndirildi'den yükleyin.`);
              }}
              className="py-1.5 px-2 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 font-bold text-[11px] flex items-center justify-center gap-1"
            >
              <Download className="w-3 h-3" /> iOS Otomatik
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function MusteriApp() {
  const params = new URLSearchParams(window.location.search);
  const urlTable = params.get('masa');
  const urlRoom = params.get('oda');
  const urlCheckin = params.get('checkin');
  const urlTip = params.get('tip');
  const urlOdul = params.get('odul');
  const [showRewardModal, setShowRewardModal] = useState(Boolean(urlOdul));
  const [uiLang, setUiLang] = useState(() => {
    try { return localStorage.getItem('ms_musteri_lang') || 'tr'; } catch { return 'tr'; }
  });
  const L = UI_I18N[uiLang] || UI_I18N.tr;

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
  const [menuQuery, setMenuQuery] = useState('');
  const [bahcePhotoIdx, setBahcePhotoIdx] = useState(0);
  const [myRoomOrders, setMyRoomOrders] = useState([]);
  const [roomRequestBusy, setRoomRequestBusy] = useState(false);
  const [cart, setCart] = useState([]);
  const [tipPercent, setTipPercent] = useState(10);
  const [splitPeople, setSplitPeople] = useState(1);
  const [payMethod, setPayMethod] = useState(isHotelGuest ? 'oda_folyo' : 'pos_kart');
  const [orderNotice, setOrderNotice] = useState('');

  // Bahçe Masa & Oda Müsaitlik
  const [checkInDate, setCheckInDate] = useState(new Date().toLocaleDateString('sv-SE'));
  const [checkOutDate, setCheckOutDate] = useState(new Date(Date.now() + 86400000).toLocaleDateString('sv-SE'));
  const [availableRooms, setAvailableRooms] = useState([]);
  const [tableForm, setTableForm] = useState({
    guest_name: '',
    phone: '',
    guest_count: 2,
    reserved_date: new Date().toLocaleDateString('sv-SE'),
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
  const [privateNote, setPrivateNote] = useState('');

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
    if (!hotelSession?.reservation_code) return;
    supabase.rpc('get_guest_digital_amenities', { p_reservation_code: hotelSession.reservation_code }).then(({ data }) => {
      if (data) setGuestAmenities(data);
    });
    if (hotelSession.room_number) {
      supabase
        .from('folio_orders')
        .select('id, order_code, total_amount, status, payment_method, created_at')
        .eq('room_id', Number(hotelSession.room_number))
        .order('created_at', { ascending: false })
        .limit(8)
        .then(({ data }) => {
          if (data) setMyRoomOrders(data);
        });
    }
  }, [hotelSession]);

  useEffect(() => {
    if (checkOutDate <= checkInDate) return;
    supabase
      .rpc('get_room_availability', { p_check_in: checkInDate, p_check_out: checkOutDate })
      .then(({ data }) => {
        if (data) setAvailableRooms(data);
      });
  }, [checkInDate, checkOutDate]);

  const categories = ['Tümü', ...new Set(menuItems.map((i) => i.category))];
  const visibleMenu = menuItems.filter((i) => {
    const catOk = selectedCat === 'Tümü' || i.category === selectedCat;
    const q = menuQuery.trim().toLowerCase();
    const qOk = !q || `${i.name || ''} ${i.description || ''} ${i.category || ''}`.toLowerCase().includes(q);
    return catOk && qOk;
  });

  const sendGuestPush = (title, body, tag = 'guest-action', targetRoles = ['patron', 'developer', 'reception'], kind = 'guest_hk', ref = '') => {
    try {
      const url = window.location.hostname.includes('vercel.app')
        ? '/api/push-notify'
        : 'https://panel.modasuitehotel.com/api/push-notify';
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ action: 'send', kind, ref, title, body, url: '/yonetim.html', tag, targetRoles }),
      }).catch(() => {});
    } catch {}
  };

  const sendRoomServiceRequest = async (statusType, noteText) => {
    if (!activeRoomNum) {
      setLoginModal('otel');
      return;
    }
    setRoomRequestBusy(true);
    try {
      const rmId = Number(activeRoomNum);
      await supabase.from('housekeeping_logs').insert({
        room_id: rmId,
        status: statusType,
        note: `Misafir Talebi (Oda ${rmId}): ${noteText}`,
        staff_name: hotelSession?.full_name || `Oda ${rmId} Misafiri`,
      });
      await supabase.from('rooms').update({ housekeeping_status: statusType }).eq('id', rmId);
      sendGuestPush(`🛎️ Oda ${rmId} Misafir Talebi`, `Oda ${rmId} • ${hotelSession?.full_name || 'Misafir'}: ${noteText}`, 'guest-hk', ['patron', 'developer', 'reception', 'housekeeping']);
      setOrderNotice(`✅ Talebiniz resepsiyon ve kat hizmetleri ekranına iletildi: "${noteText}"`);
    } catch {
      setOrderNotice(`✅ Talebiniz resepsiyona iletildi: "${noteText}"`);
    } finally {
      setRoomRequestBusy(false);
    }
  };

  const submitPrivateFeedback = async () => {
    const note = privateNote.trim();
    if (!note) return;
    try {
      await supabase.from('automation_logs').insert({
        job_name: 'guest_feedback',
        status: 'mesaj',
        details: {
          unit: selectedUnit,
          guest: hotelSession?.full_name || cafeSession?.full_name || 'Misafir',
          note,
          created_at: new Date().toISOString(),
        },
      });
      sendGuestPush(`📩 Misafir Geri Bildirimi (${selectedUnit})`, note.slice(0, 120), 'guest-feedback', ['patron', 'developer'], 'guest_feedback');
    } catch {}
    setPrivateNote('');
    setOrderNotice('📩 Geri bildiriminiz doğrudan İşletme Müdürüne iletildi. Teşekkür ederiz.');
  };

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
      const itemsSummary = cart.map((c) => `${c.qty}x ${c.name}`).join(', ');
      setCart([]);
      setOrderNotice(`Siparişiniz (#${orderCode}) mutfağa & oda folyonuza iletildi!`);
      trackSiteEvent('cafe_order', { unit: selectedUnit, total: grandTotal, orderCode, items: itemsSummary }, uiLang);
      sendGuestPush(`🍽️ Yeni Sipariş (${selectedUnit}) • ₺${grandTotal}`, `${selectedUnit} • ₺${grandTotal} • ${itemsSummary} (#${orderCode})`, 'guest-order', ['patron', 'developer', 'reception', 'kitchen'], 'guest_order');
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
      trackSiteEvent('table_reservation', { guest: tableForm.guest_name, count: tableForm.guest_count, date: tableForm.reserved_date, zone: tableForm.zone_preference }, uiLang);
      sendGuestPush(`🌿 Arka Bahçe Masa Rezervasyonu`, `${tableForm.guest_name} • ${tableForm.guest_count} kişi (${tableForm.reserved_date} ${tableForm.reserved_time})`, 'guest-table', ['patron', 'developer', 'reception'], 'table', String(data.id));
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
    <div className="relative min-h-screen bg-[#0c1427] text-stone-100 pb-24 overflow-x-hidden">
      {/* Ana Site ile Birebir Uyumlu Liquid Glass Arka Plan */}
      <div
        className="fixed inset-0 pointer-events-none z-0 bg-cover bg-center saturate-115 contrast-105"
        style={{ backgroundImage: "url('assets/69258.jpg')" }}
        aria-hidden="true"
      />
      <div className="fixed inset-0 pointer-events-none z-0 bg-gradient-to-b from-[#0b1324]/65 via-[#0e172e]/55 to-[#080e1c]/85" aria-hidden="true" />
      <div className="fixed inset-0 pointer-events-none z-0 bg-[radial-gradient(circle_at_75%_20%,rgba(16,185,129,0.16),transparent_55%),radial-gradient(circle_at_20%_80%,rgba(245,158,11,0.14),transparent_50%)]" aria-hidden="true" />

      {/* ÜST LIQUID GLASS HEADER */}
      <header className="relative sticky top-0 z-40 bg-[#0b1324]/70 backdrop-blur-2xl border-b border-amber-400/25 px-4 py-3.5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] safe-top">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <a href="/" className="shrink-0" title="Ana Sayfaya Dön">
              <div className="w-11 h-11 rounded-full p-0.5 bg-gradient-to-br from-[#fcf7eb] to-[#e2cfa1] border-2 border-amber-400/80 shadow-[0_0_24px_rgba(251,191,36,0.35)]">
                <img
                  src="assets/logo-monogram.png"
                  alt="Moda Suite & Arka Bahçe"
                  className="w-full h-full rounded-full object-contain"
                />
              </div>
            </a>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-serif text-xl sm:text-2xl font-bold text-white tracking-tight">Moda Suite &amp; Arka Bahçe</h1>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 text-[10px] font-bold tracking-wider uppercase">
                  DİJİTAL KONSİYERJ
                </span>
              </div>
              <p className="text-xs text-stone-300">Caferağa • QR Menü, Oda Servisi, Wi-Fi &amp; Hızlı Check-in</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/"
              className="px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-stone-200 text-xs font-semibold transition"
            >
              ← Ana Site
            </a>
            <div className="flex items-center rounded-full bg-white/[0.06] border border-white/10 p-0.5 text-[10px]">
              {['tr', 'en', 'ru'].map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setUiLang(code);
                    try { localStorage.setItem('ms_musteri_lang', code); } catch {}
                  }}
                  className={`px-2 py-0.5 rounded-full font-bold uppercase transition ${uiLang === code ? 'bg-amber-400 text-black' : 'text-gray-300 hover:text-white'}`}
                >
                  {code}
                </button>
              ))}
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/10 text-gray-200 text-xs font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {unitLabel}
            </span>
            {hotelSession ? (
              <button
                type="button"
                onClick={() => {
                  try { sessionStorage.removeItem('ms_hotel_guest_session'); } catch {}
                  setHotelSession(null);
                  setGuestAmenities([]);
                  setMyRoomOrders([]);
                  setPayMethod('pos_kart');
                  setOrderNotice('Otel misafir oturumundan çıkış yapıldı.');
                }}
                className="px-3 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-200 text-xs font-semibold flex items-center gap-1 transition"
              >
                <LogOut className="w-3 h-3" /> {L.logoutBtn}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { setAuthMsg(''); setLoginModal('otel'); }}
                className="px-3 py-1.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-200 text-xs font-semibold transition"
              >
                {L.hotelLoginBtn}
              </button>
            )}
            {cafeSession ? (
              <button
                type="button"
                onClick={() => {
                  try { sessionStorage.removeItem('ms_cafe_member_session'); } catch {}
                  setCafeSession(null);
                  setOrderNotice('Arka Bahçe Kafe oturumundan çıkış yapıldı.');
                }}
                className="px-3 py-1.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-xs font-semibold flex items-center gap-1 transition"
              >
                <LogOut className="w-3 h-3" /> {cafeSession.full_name?.split(' ')[0] || 'Üye'} ({cafeSession.loyalty_points || 0}p)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { setAuthMsg(''); setCafeAuthMode('login'); setLoginModal('kafe'); }}
                className="px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-emerald-300 text-xs font-semibold transition"
              >
                {L.cafeLoginBtn}
              </button>
            )}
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
            { id: 'vitrin', label: L.tabVitrin, icon: Sparkles },
            { id: 'kahvalti', label: L.tabKahvalti, icon: Utensils },
            { id: 'menu', label: L.tabMenu, icon: Coffee },
            { id: 'odeme', label: L.tabOdeme, icon: CreditCard },
            { id: 'odam', label: L.tabOdam, icon: BedDouble },
            { id: 'checkin', label: L.tabCheckin, icon: ScanLine },
            { id: 'galeri', label: L.tabGaleri, icon: Camera },
            { id: 'yorum', label: L.tabYorum, icon: Star },
            { id: 'rehber', label: L.tabRehber, icon: Compass },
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

      <main className="relative z-10 max-w-6xl mx-auto px-4 pt-5 pb-28 space-y-6">
        {/* Saat Bazlı Akıllı Dijital Konsiyerj Karşılama Şeridi */}
        {(() => {
          const hr = new Date().getHours();
          const slot = hr >= 6 && hr < 12
            ? { badge: 'Günaydın • 09:30–11:30', text: 'Arka Bahçe’de Ege Serpme Kahvaltı & taze demleme çay saati.', cta: 'Kahvaltıyı Gör →', tab: 'kahvalti' }
            : hr >= 12 && hr < 18
              ? { badge: 'Moda’da Öğleden Sonra', text: '3. nesil kahveler, tatlılar ve prizli bahçe çalışma masaları hazır.', cta: 'QR Menüyü Aç →', tab: 'menu' }
              : { badge: 'İyi Akşamlar • 7/24 Concierge', text: 'Oda servisi, gece 02:00’ye kadar Arka Bahçe ve tek tıkla resepsiyon desteği.', cta: 'Odaya Sipariş →', tab: 'menu' };
          return (
            <div className="rounded-2xl bg-gradient-to-r from-[#132143]/80 via-[#0e1935]/75 to-[#132143]/80 backdrop-blur-2xl border border-amber-300/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-[0_10px_30px_rgba(0,0,0,0.35)]">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/40 text-amber-300 font-bold">{slot.badge}</span>
                <span className="text-stone-200">{slot.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab(slot.tab)}
                className="text-xs font-bold text-amber-300 hover:text-amber-200 underline underline-offset-4 transition"
              >
                {slot.cta}
              </button>
            </div>
          );
        })()}
        {orderNotice && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-4 flex items-center gap-3 text-sm text-emerald-200">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{orderNotice}</span>
          </div>
        )}

        {/* TAB 1: ARKA BAHÇE VİTRİN, AVLU İLLÜSTRASYONU & DİJİTAL VIP KART */}
        {activeTab === 'vitrin' && (
          <div className="space-y-6">
            <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-white/[0.13] via-white/[0.06] to-[#0a1226]/80 backdrop-blur-2xl border border-amber-300/35 shadow-[0_30px_80px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] p-6 sm:p-8 space-y-7">
              <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-amber-400/15 blur-3xl" aria-hidden="true" />
              <div className="pointer-events-none absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-emerald-400/15 blur-3xl" aria-hidden="true" />

              {/* Tek Dokunuşla 3D Liquid Glass Dijital Konsiyerj Kısayolları */}
              <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="group p-3.5 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-emerald-950/40 hover:from-emerald-500/30 hover:to-emerald-900/50 border border-emerald-400/40 shadow-[0_12px_30px_rgba(0,0,0,0.3)] hover:-translate-y-0.5 text-left transition-all duration-300"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-emerald-400/20 border border-emerald-300/40 flex items-center justify-center text-emerald-200">
                      <Coffee className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/90">Aç →</span>
                  </div>
                  <div className="text-sm font-bold text-white mt-2.5">QR Menü</div>
                  <div className="text-[11px] text-stone-300 mt-0.5">Odaya / Masaya Sipariş</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('odam')}
                  className="group p-3.5 rounded-2xl bg-gradient-to-br from-amber-400/20 to-amber-950/40 hover:from-amber-400/30 hover:to-amber-900/50 border border-amber-300/40 shadow-[0_12px_30px_rgba(0,0,0,0.3)] hover:-translate-y-0.5 text-left transition-all duration-300"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-200">
                      <Wifi className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">Bağlan →</span>
                  </div>
                  <div className="text-sm font-bold text-white mt-2.5">Odam &amp; Wi-Fi</div>
                  <div className="text-[11px] text-stone-300 mt-0.5">Tek Tıkla Fiber Bağlantı</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('checkin')}
                  className="group p-3.5 rounded-2xl bg-gradient-to-br from-sky-500/20 to-sky-950/40 hover:from-sky-500/30 hover:to-sky-900/50 border border-sky-400/40 shadow-[0_12px_30px_rgba(0,0,0,0.3)] hover:-translate-y-0.5 text-left transition-all duration-300"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-sky-400/20 border border-sky-300/40 flex items-center justify-center text-sky-200">
                      <ScanLine className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300/90">Başlat →</span>
                  </div>
                  <div className="text-sm font-bold text-white mt-2.5">Self Check-in</div>
                  <div className="text-[11px] text-stone-300 mt-0.5">Hızlı Kimlik &amp; Giriş</div>
                </button>
                <a
                  href="https://wa.me/905350209063?text=Merhaba%20Moda%20Suit%20Resepsiyon%2C%20destek%20rica%20ediyorum."
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group p-3.5 rounded-2xl bg-gradient-to-br from-white/[0.12] to-slate-900/50 hover:from-white/[0.2] hover:to-slate-800/60 border border-white/25 shadow-[0_12px_30px_rgba(0,0,0,0.3)] hover:-translate-y-0.5 text-left transition-all duration-300 block"
                >
                  <div className="flex items-center justify-between">
                    <span className="w-8 h-8 rounded-xl bg-white/15 border border-white/30 flex items-center justify-center text-amber-200">
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-200/90">7/24 →</span>
                  </div>
                  <div className="text-sm font-bold text-white mt-2.5">7/24 Concierge</div>
                  <div className="text-[11px] text-stone-300 mt-0.5">Taksi &amp; WhatsApp Destek</div>
                </a>
              </div>
              {/* Misafir & Sadakat Üyeliği Hızlı Giriş Şeridi */}
              {!hotelSession && !cafeSession && (
                <div className="relative z-10 rounded-2xl bg-[#0a1328]/75 border border-white/12 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-stone-200">
                    <strong className="text-amber-300">Otel &amp; Kafe Üye Girişi:</strong>{' '}
                    Otel konuklarına <span className="text-emerald-300 font-semibold">%10 indirim &amp; oda folyosu</span>, kafe üyelerine sadakat puanı.
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => { setAuthMsg(''); setLoginModal('otel'); }}
                      className="px-3 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 font-bold transition"
                    >
                      🏨 Otel Misafiri Girişi
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAuthMsg(''); setCafeAuthMode('login'); setLoginModal('kafe'); }}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold transition"
                    >
                      🔑 Kafe Giriş
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAuthMsg(''); setCafeAuthMode('register'); setLoginModal('kafe'); }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold transition"
                    >
                      ✨ Ücretsiz Üye Ol
                    </button>
                  </div>
                </div>
              )}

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

                {/* Gerçek Arka Bahçe Fotoğraf Galerisi */}
                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-[#0a1329]/80 backdrop-blur-xl border border-amber-400/30 p-4 text-center space-y-3 shadow-[0_18px_45px_rgba(0,0,0,0.45)]">
                    <div className="relative h-52 rounded-xl overflow-hidden border border-white/10">
                      <img
                        src={ARKA_BAHCE_PHOTOS[bahcePhotoIdx]}
                        alt={`Arka Bahçe Moda Suite Avlusu ${bahcePhotoIdx + 1}`}
                        className="w-full h-full object-cover transition-all duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/65 text-[11px] text-emerald-300 font-semibold border border-emerald-400/30">
                        🌿 Avlu {bahcePhotoIdx + 1} / {ARKA_BAHCE_PHOTOS.length}
                      </div>
                      <div className="absolute top-2.5 right-2.5 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setBahcePhotoIdx((p) => (p - 1 + ARKA_BAHCE_PHOTOS.length) % ARKA_BAHCE_PHOTOS.length)}
                          className="w-7 h-7 rounded-full bg-black/65 hover:bg-emerald-500 hover:text-black text-white flex items-center justify-center border border-white/15"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setBahcePhotoIdx((p) => (p + 1) % ARKA_BAHCE_PHOTOS.length)}
                          className="w-7 h-7 rounded-full bg-black/65 hover:bg-emerald-500 hover:text-black text-white flex items-center justify-center border border-white/15"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs">
                        <span className="font-serif font-bold text-amber-300">ARKA BAHÇE • MODA AVLUSU</span>
                        <button type="button" onClick={() => setActiveTab('galeri')} className="text-[11px] text-white/90 underline">Tüm Galeri →</button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-emerald-400">12 Masa</div>
                        <div className="text-gray-400 text-[11px]">08:30 – 23:30</div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-amber-300">9 Süit</div>
                        <div className="text-gray-400 text-[11px]">Otel %10 İndirim</div>
                      </div>
                      <div className="p-2 rounded-xl bg-white/5">
                        <div className="font-bold text-sky-300">4 Ağ Wi-Fi</div>
                        <div className="text-gray-400 text-[11px]">500 Mbps Fiber</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              {/* Avlu Oturma Bölgeleri */}
              <div className="grid sm:grid-cols-3 gap-3 mt-6 pt-6 border-t border-white/10 text-xs">
                <div className="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-1">
                  <div className="font-bold text-amber-300">🧶 Kilim Sedir Köşesi</div>
                  <p className="text-gray-400">El dokuması Anadolu minderleri ve sıcak ışıklar altında samimi akşam sohbetleri.</p>
                </div>
                <div className="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-1">
                  <div className="font-bold text-emerald-300">🌿 Botanik Pergola Masaları</div>
                  <p className="text-gray-400">09:30–11:30 Ege serpme kahvaltısı ve yeşillikler içinde öğle/akşam lezzetleri.</p>
                </div>
                <div className="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-1">
                  <div className="font-bold text-sky-300">💻 Prizli Çalışma &amp; Kahve</div>
                  <p className="text-gray-400">Her masada priz, yüksek hızlı <code className="text-sky-200">MODA SUİT BAHÇE</code> Wi-Fi ve 3. nesil kahveler.</p>
                </div>
              </div>

              {/* 3D Süit Vitrini & VIP Direkt İletişim Şeridi */}
              <div className="relative z-10 pt-5 border-t border-amber-400/20 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300">Öne Çıkan Süitler &amp; Keşif</span>
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white">Moda Suite 3D Koleksiyonu</h3>
                  </div>
                  <a
                    href="/"
                    className="px-4 py-2 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-black font-bold text-xs shadow-lg shadow-amber-500/25 transition"
                  >
                    Tüm Odaları İncele &amp; Rezervasyon →
                  </a>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <a
                    href="/odalar/oda-10/"
                    className="group relative h-48 rounded-2xl overflow-hidden border border-amber-300/35 shadow-[0_18px_40px_rgba(0,0,0,0.45)] hover:-translate-y-1 transition-all duration-300 block"
                  >
                    <img src="assets/hotel/10-numara/jakuzi-banyo.jpg" alt="Oda 10 Jakuzili Luxury Süit" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060b17]/95 via-[#060b17]/25 to-transparent p-4 flex flex-col justify-end">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Oda 10 • VIP Luxury</span>
                      <div className="font-serif text-lg font-bold text-white">Özel Jakuzili &amp; Teraslı Süit</div>
                    </div>
                  </a>
                  <a
                    href="/odalar/oda-2/"
                    className="group relative h-48 rounded-2xl overflow-hidden border border-emerald-300/35 shadow-[0_18px_40px_rgba(0,0,0,0.45)] hover:-translate-y-1 transition-all duration-300 block"
                  >
                    <img src="assets/hotel/2-numara/genel-bakis.jpg" alt="Oda 2 Türk Hamamlı Bahçe Süit" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060b17]/95 via-[#060b17]/25 to-transparent p-4 flex flex-col justify-end">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Oda 2 • Özel Hamam</span>
                      <div className="font-serif text-lg font-bold text-white">Türk Hamamlı Bahçe Süit</div>
                    </div>
                  </a>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rehber')}
                    className="group relative h-48 rounded-2xl overflow-hidden border border-sky-300/35 shadow-[0_18px_40px_rgba(0,0,0,0.45)] hover:-translate-y-1 transition-all duration-300 text-left"
                  >
                    <img src="assets/hotel/10-numara/teras.jpg" alt="Kadıköy Moda 3D Keşif Rehberi" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060b17]/95 via-[#060b17]/30 to-transparent p-4 flex flex-col justify-end">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300">İnteraktif 3D Harita</span>
                      <div className="font-serif text-lg font-bold text-white">Kadıköy &amp; Moda 3D Rehber →</div>
                    </div>
                  </button>
                </div>

                <div className="rounded-2xl bg-black/40 border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-stone-300">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span><strong className="text-amber-300">Resepsiyon:</strong> +90 507 241 98 50</span>
                    <span><strong className="text-emerald-300">WhatsApp 7/24:</strong> +90 535 020 90 63</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <a href="https://instagram.com/modasuitehotel" target="_blank" rel="noopener noreferrer" className="text-amber-200 hover:text-amber-100 font-semibold">Instagram: @modasuitehotel</a>
                    <span className="text-white/25">•</span>
                    <a href="https://tiktok.com/@moda.suite" target="_blank" rel="noopener noreferrer" className="text-stone-200 hover:text-white font-semibold">TikTok: @moda.suite</a>
                  </div>
                </div>
              </div>
            </div>

            {/* Bahçe Masa Rezervasyonu & Dijital VIP Kart + Canlı Oda Müsaitlik */}
            <div className="grid lg:grid-cols-12 gap-6">
              <form onSubmit={submitTableReservation} className="lg:col-span-7 rounded-3xl bg-[#0f1a36]/75 backdrop-blur-2xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.4)] p-6 space-y-4">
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

              <div className="lg:col-span-5 rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-amber-400/35 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-6 flex flex-col justify-between space-y-4">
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
                      <div key={r.room_id} className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5 gap-2">
                        <span className="text-white truncate">{r.room_name}</span>
                        {r.is_available ? (
                          <a
                            href={`https://wa.me/905350209063?text=${encodeURIComponent(`Merhaba Moda Suite, ${checkInDate} - ${checkOutDate} tarihleri için ${r.room_name} (₺${r.weekday_price}) rezervasyonu hakkında bilgi almak istiyorum.`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-300 hover:text-emerald-200 font-bold shrink-0 underline underline-offset-2"
                          >
                            Müsait (₺{r.weekday_price}) →
                          </a>
                        ) : (
                          <span className="text-rose-400 shrink-0">Dolu</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: KAHVALTI & ETKİNLİKLER (YENİ) */}
        {activeTab === 'kahvalti' && (
          <section className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-emerald-400/30 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-6 sm:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase tracking-widest text-emerald-300 font-bold">HER GÜN 09:30 – 11:30 • EGE &amp; İSTANBUL SOFRASI</span>
                  <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white mt-1">🍳 Arka Bahçe Serpme Kahvaltı &amp; Avlu Buluşmaları</h2>
                </div>
                <button type="button" onClick={() => setActiveTab('vitrin')} className="px-4 py-2 rounded-xl bg-emerald-500 text-black font-bold text-xs">
                  🌿 Masa Ayırt →
                </button>
              </div>
              <div className="grid md:grid-cols-3 gap-4 text-xs">
                <div className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-2">
                  <div className="text-sm font-bold text-amber-300">🧀 Ege Serpme Kahvaltı</div>
                  <p className="text-gray-300 leading-relaxed">Ezine &amp; tulum peynirleri, Gemlik zeytinleri, ev yapımı reçeller, sıcak menemen/omlet seçenekleri, pişi, taze simit ve sınırsız demleme Karadeniz çayı.</p>
                  <div className="text-emerald-300 font-semibold">Otel misafirlerine %10 indirimli</div>
                </div>
                <div className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-2">
                  <div className="text-sm font-bold text-emerald-300">☕ 3. Nesil Kahve &amp; Çalışma</div>
                  <p className="text-gray-300 leading-relaxed">08:30 – 23:30 arası V60, Cortado, Flat White, Cold Brew ve ev yapımı günlük tatlılar. Her masada priz ve <code className="text-sky-300">MODA SUİT BAHÇE</code> fiber internet.</p>
                  <div className="text-sky-300 font-semibold">Laptop &amp; uzaktan çalışma dostu</div>
                </div>
                <div className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-2">
                  <div className="text-sm font-bold text-rose-300">✨ Özel Gün &amp; Grup Masaları</div>
                  <p className="text-gray-300 leading-relaxed">Doğum günü, ekip kahvaltısı veya akşamüstü Moda buluşmaları için 6–14 kişilik pergola masası ve özel ikram menüsü hazırlanır.</p>
                  <a href="https://wa.me/905350209063?text=Merhaba%2C%20Arka%20Bah%C3%A7e%27de%20grup%20%2F%20%C3%B6zel%20g%C3%BCn%20masas%C4%B1%20ayırtmak%20istiyorum." target="_blank" rel="noreferrer" className="inline-block text-amber-300 underline font-semibold">WhatsApp ile Grup Planla →</a>
                </div>
              </div>

              {/* Kahvaltı İçeriği & Günlük Avlu Programı */}
              <div className="grid lg:grid-cols-12 gap-4 pt-3 border-t border-white/10 text-xs">
                <div className="lg:col-span-7 rounded-2xl bg-black/40 border border-amber-300/25 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="font-serif text-lg font-bold text-amber-300">Serpme Kahvaltı Sofrasında Neler Var?</div>
                    <button type="button" onClick={() => setActiveTab('menu')} className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold">
                      QR Menü’ye Geç →
                    </button>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5 text-stone-200">
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <strong className="text-white block mb-1">Peynir &amp; Zeytin Seçkisi</strong>
                      Ezine beyaz peynir, eski kaşar, örgü peyniri, Gemlik siyah &amp; kırma yeşil zeytin, tereyağı &amp; süzme bal.
                    </div>
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <strong className="text-white block mb-1">Sıcaklar &amp; Fırın</strong>
                      Sıcak menemen veya sahanda yumurta, çıtır pişi, taze Kadıköy simidi, domates-salatalık söğüş ve sınırsız çay.
                    </div>
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <strong className="text-white block mb-1">Ev Yapımı Reçel &amp; Soslar</strong>
                      Çilek &amp; vişne reçeli, acuka, tahin-pekmez ve baharatlı zeytinyağı.
                    </div>
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <strong className="text-white block mb-1">Odaya Kahvaltı Servisi</strong>
                      Dilerseniz otel odanıza özel tepsiyle servis; giriş yapan misafirlere tüm menüde <strong>%10 indirim</strong>.
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-black/40 border border-emerald-400/25 p-5 space-y-3">
                  <div className="font-serif text-lg font-bold text-emerald-300">Günlük Avlu &amp; Oda Akışı</div>
                  <div className="space-y-2">
                    {[
                      ['08:30 – 09:30', 'Sabah kahvesi, taze kruvasan & sessiz bahçe çalışma saati'],
                      ['09:30 – 11:30', 'Ege Serpme Kahvaltı & sınırsız demleme çay servisi'],
                      ['12:00 – 18:00', '3. nesil kahveler, tost & tatlılar, fiber çalışma masaları'],
                      ['18:00 – 02:00', 'Akşam avlu keyfi ve otel odalarına 7/24 oda servisi'],
                    ].map(([hrs, desc]) => (
                      <div key={hrs} className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                        <span className="text-amber-300 font-bold shrink-0">{hrs}</span>
                        <span className="text-stone-300">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: QR MENÜ & ODA SERVİSİ */}
        {activeTab === 'menu' && (
          <section className="space-y-5">
            <div className="rounded-2xl bg-[#0f1a36]/80 backdrop-blur-2xl border border-white/15 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => { setDeliveryMode('garden'); setSelectedUnit('Masa 04'); }} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${deliveryMode === 'garden' ? 'bg-emerald-500 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}>
                  🌿 Bahçe Masa Servisi
                </button>
                <button type="button" onClick={() => { setDeliveryMode('room'); setSelectedUnit(`Oda ${activeRoomNum || '6'}`); }} className={`px-3.5 py-2 rounded-xl text-xs font-bold ${deliveryMode === 'room' ? 'bg-amber-400 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}>
                  🛎️ Otel Oda Servisi (%10 İndirim)
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={menuQuery}
                    onChange={(e) => setMenuQuery(e.target.value)}
                    placeholder="Menüde ara (kahve, tost...)"
                    className="pl-8 pr-3 py-1.5 rounded-xl bg-black/60 border border-white/15 text-white placeholder:text-gray-500"
                  />
                </div>
                <span className="text-gray-400">Teslimat:</span>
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
            <div className="rounded-2xl bg-gradient-to-br from-[#132042]/90 to-[#0a1226]/95 backdrop-blur-2xl border border-amber-400/35 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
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
          <section className="rounded-3xl bg-[#0f1a36]/80 backdrop-blur-2xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-5 sm:p-7 space-y-5">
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

        {/* TAB 5: OTEL MİSAFİRİ MERKEZİ — ODAM, 4 AĞLI FİBER WI-FI & KONSİYERJ */}
        {activeTab === 'odam' && (
          <section className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-sky-300/30 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase tracking-widest text-sky-300 font-bold">MODA SUİT OTEL SAKİNLERİ &amp; ARKA BAHÇE FİBER AĞLARI</span>
                  <h2 className="font-serif text-2xl font-bold text-white mt-0.5">🏨 Odam, Fiber Wi-Fi &amp; Konsiyerj Merkezi</h2>
                </div>
                {!hotelSession && (
                  <button
                    type="button"
                    onClick={() => { setAuthMsg(''); setLoginModal('otel'); }}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs"
                  >
                    🔑 T.C. Kimlik / Pasaport ile Giriş Yap
                  </button>
                )}
              </div>

              {hotelSession ? (
                <div className="grid sm:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-2xl bg-black/45 border border-amber-400/30 p-3.5">
                    <div className="text-gray-400">Aktif Süit</div>
                    <div className="text-lg font-bold text-amber-300">Oda {hotelSession.room_number}</div>
                    <div className="text-gray-300 truncate">{hotelSession.room_name}</div>
                  </div>
                  <div className="rounded-2xl bg-black/45 border border-white/10 p-3.5">
                    <div className="text-gray-400">Misafir</div>
                    <div className="font-bold text-white truncate">{hotelSession.full_name}</div>
                    <div className="text-emerald-300">Rezervasyon: {hotelSession.reservation_code}</div>
                  </div>
                  <div className="rounded-2xl bg-black/45 border border-white/10 p-3.5">
                    <div className="text-gray-400">Konaklama Tarihleri</div>
                    <div className="font-bold text-white">{hotelSession.check_in} → {hotelSession.check_out}</div>
                    <div className="text-gray-400">Standart Check-out: 11:00</div>
                  </div>
                  <div className="rounded-2xl bg-black/45 border border-emerald-400/30 p-3.5">
                    <div className="text-gray-400">Otel Ayrıcalığı</div>
                    <div className="font-bold text-emerald-300">%10 Arka Bahçe İndirimi</div>
                    <div className="text-gray-300">Oda hesabına yansıtma aktif</div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-4 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
                  <span>Odanıza özel dijital TV hesapları, canlı oda folyosu ve kat hizmetleri talepleri için resepsiyona kayıtlı <strong>T.C. Kimlik / Pasaport</strong> numaranızla giriş yapın.</span>
                  <button type="button" onClick={() => setLoginModal('otel')} className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-black font-bold shrink-0">Giriş Yap →</button>
                </div>
              )}

              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300">📶 Tek Tık / QR Fiber Wi-Fi Bağlantısı (Katınıza En Yakın Ağı Seçin)</div>
                <WifiConnectPanel onNotice={setOrderNotice} />
              </div>

              {hotelSession && (
                <div className="grid lg:grid-cols-2 gap-4 pt-2 border-t border-white/10 text-xs">
                  <div className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-2.5">
                    <div className="font-bold text-amber-300">🧹 Canlı Kat Hizmetleri &amp; Resepsiyon Talebi</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button disabled={roomRequestBusy} type="button" onClick={() => sendRoomServiceRequest('dirty', 'Oda Temizliği İstendi')} className="py-2 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 font-bold">🧹 Odamı Temizle</button>
                      <button disabled={roomRequestBusy} type="button" onClick={() => sendRoomServiceRequest('inspecting', 'Ekstra Havlu & Buklet Seti')} className="py-2 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/35 text-sky-200 font-bold">🛁 Ekstra Havlu</button>
                      <button disabled={roomRequestBusy} type="button" onClick={() => sendRoomServiceRequest('inspecting', 'Rahatsız Etmeyin (DND)')} className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-gray-200 font-semibold">⛔ Rahatsız Etmeyin</button>
                      <button disabled={roomRequestBusy} type="button" onClick={() => sendRoomServiceRequest('inspecting', 'Geç Çıkış (Late Check-out) Talebi')} className="py-2 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/35 text-amber-200 font-bold">⏰ Geç Çıkış İste</button>
                    </div>
                  </div>
                  <div className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-2">
                    <div className="font-bold text-emerald-300">🧾 Oda Siparişleriniz &amp; Dijital Hesaplar</div>
                    {guestAmenities.length > 0 && guestAmenities.map((am, idx) => (
                      <div key={idx} className="rounded-xl bg-white/5 px-3 py-2 flex flex-wrap justify-between gap-2">
                        <span className="font-bold text-amber-300 flex items-center gap-1"><Tv className="w-3.5 h-3.5" /> {am.service_name}</span>
                        <span className="font-mono text-white">{am.account_email} • {am.account_secret}</span>
                      </div>
                    ))}
                    {myRoomOrders.length === 0 ? (
                      <p className="text-gray-400">Henüz oda servisi siparişiniz yok. QR Menüden %10 indirimli sipariş verebilirsiniz.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-32 overflow-y-auto">
                        {myRoomOrders.map((o) => (
                          <div key={o.id} className="flex justify-between rounded-lg bg-white/5 px-2.5 py-1.5">
                            <span className="text-white font-semibold">#{o.order_code} • ₺{o.total_amount}</span>
                            <span className="text-emerald-300 capitalize">{o.status || 'alindi'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 6: SELF CHECK-IN, KİMLİK OCR & ODA İÇİ AKILLI TABLET */}
        {activeTab === 'checkin' && (
          <section className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-amber-400/30 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-5 sm:p-7 space-y-5">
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
                        <Wifi className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Wi-Fi: <strong>MODASUITKAT1 / KAT2</strong> • Şifre: <strong className="text-amber-300">modasuit34</strong></span>
                      </div>
                      <div className="rounded-xl bg-black/40 p-3 flex items-center gap-2">
                        <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Arka Bahçe Kahvaltı: <strong>09:30 – 11:30</strong> (Check-out: 11:00)</span>
                      </div>
                      <div className="sm:col-span-2">
                        <WifiConnectPanel onNotice={setOrderNotice} compact />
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
                    onClick={() => setOrderNotice(`NFC Kapı doğrulandı! Oda ${activeRoomNum || '6'} Wi-Fi: MODASUITKAT1 / KAT2 (modasuit34) & %10 indirimli menü aktif.`)}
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
                    <button type="button" onClick={() => sendRoomServiceRequest('dirty', 'Oda Temizliği İstendi')} className="w-full py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-bold">Odamı Temizle</button>
                    <button type="button" onClick={() => sendRoomServiceRequest('inspecting', 'Rahatsız Etmeyin (DND)')} className="w-full py-1 rounded-lg bg-white/5 text-gray-300 text-[11px]">⛔ Rahatsız Etmeyin</button>
                  </div>
                  <div className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-1.5">
                    <div className="text-gray-400">📶 Fiber Wi-Fi</div>
                    <div className="font-mono text-amber-300 font-bold">modasuit34</div>
                    <button type="button" onClick={() => setActiveTab('odam')} className="w-full py-1.5 rounded-lg bg-amber-400 text-black font-bold">4 Ağ &amp; QR Aç</button>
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

        {/* TAB 7: AVLU GALERİ & SIK SORULAN SORULAR (YENİ) */}
        {activeTab === 'galeri' && (
          <section className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-emerald-400/30 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-5 sm:p-7 space-y-5">
              <div>
                <span className="text-[11px] uppercase tracking-widest text-emerald-300 font-bold">CAFERAĞA • RIZA PAŞA SOKAK NO:33</span>
                <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white mt-0.5">📸 Arka Bahçe Avlu Galerisi &amp; Bilgiler</h2>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {ARKA_BAHCE_PHOTOS.map((src, i) => (
                  <div key={src} className="group relative h-40 sm:h-48 rounded-2xl overflow-hidden border border-white/10">
                    <img src={src} alt={`Arka Bahçe Avlu ${i + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition duration-500" loading="lazy" />
                  </div>
                ))}
              </div>

              {/* Otel Süitleri & Teras Fotoğraf Seçkisi */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">ODA 2 – ODA 10 • SÜİT GALERİSİ</span>
                    <h3 className="font-serif text-xl font-bold text-white">Moda Suite Odalar, Jakuzi &amp; Çatı Terası</h3>
                  </div>
                  <a href="/" className="text-xs font-bold text-amber-300 hover:text-amber-200 underline underline-offset-4">
                    Tüm Odalar &amp; Fiyatlar →
                  </a>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    ['assets/hotel/10-numara/jakuzi-banyo.jpg', 'Oda 10 • Özel Jakuzi'],
                    ['assets/hotel/10-numara/teras.jpg', 'Oda 10 • Deniz Manzaralı Teras'],
                    ['assets/hotel/2-numara/genel-bakis.jpg', 'Oda 2 • Türk Hamamlı Süit'],
                    ['assets/hotel/4-numara/oda.jpg', 'Oda 4 • Sokak Manzaralı'],
                    ['assets/hotel/5-numara/yatak-odasi.avif', 'Oda 5 • Deluxe Süit'],
                    ['assets/hotel/6-numara/oturma-odasi.avif', 'Oda 6 • Aile & Oturma Süiti'],
                  ].map(([src, label]) => (
                    <div key={src} className="group relative h-40 sm:h-48 rounded-2xl overflow-hidden border border-amber-300/25">
                      <img src={src} alt={label} className="w-full h-full object-cover group-hover:scale-105 transition duration-500" loading="lazy" />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent p-2.5">
                        <span className="text-[11px] font-bold text-amber-200">{label}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 pt-4 border-t border-white/10 text-xs">
                {[
                  ['⏰ Giriş – Çıkış & Kahvaltı Saatleri', 'Otel girişi 12:00, çıkış 11:00’dir (müsaitliğe göre geç çıkış planlanır). Arka Bahçe 08:30–23:30 açık; Ege Serpme Kahvaltı 09:30–11:30 servis edilir.'],
                  ['📶 500 Mbps Fiber Wi-Fi & Çalışma', 'Avlu için MODA SUİT BAHÇE (Şifre: Modasuit34), odalar için kat ağları (modasuit34) aktiftir. Odam & Wi-Fi sekmesinden tek tıkla bağlanabilirsiniz.'],
                  ['🐾 Evcil Hayvan & %10 Otel İndirimi', 'Arka Bahçe avlusu evcil hayvan dostudur. Otel misafirlerimize tüm kafe-restoran ve oda servisi harcamalarında %10 indirim uygulanır.'],
                  ['🚗 Ulaşım & Bitişik Otopark', 'Kadıköy Rıhtım Vapur, Metro ve Tramvaya 5–6 dk yürüme mesafesindedir; binamızın hemen bitişiğinde ücretli otopark bulunur.'],
                  ['🛁 Özel Jakuzi & Türk Hamamı', 'Oda 10’da özel jakuzi ve deniz manzaralı çatı terası, Oda 2’de ise odaya özel mermer Türk hamamı ve bahçe oturma alanı yer alır.'],
                  ['🧾 Ödeme, IBAN & Kurumsal Fatura', 'Nakit, Kredi Kartı (POS), şirket IBAN (Gulex Turizm) ve oda folyosuna yansıtma geçerlidir; kurumsal e-Arşiv/e-Fatura kesilir.'],
                  ['🪪 Self Check-in & 7/24 Resepsiyon', 'Self Check-in sekmesinden kimliğinizi önceden iletip beklemeden odaya geçebilir, 7/24 +90 507 241 98 50 veya WhatsApp’tan destek alabilirsiniz.'],
                  ['🧳 Bagaj Emanet & Erken Varış', 'Oda saatinizden önce geldiyseniz valizlerinizi resepsiyona bırakıp Arka Bahçe’de kahve eşliğinde dinlenebilirsiniz.'],
                ].map(([q, a]) => (
                  <div key={q} className="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-1">
                    <div className="font-bold text-amber-300 flex items-center gap-1.5"><HelpCircle className="w-3.5 h-3.5 shrink-0" /> {q}</div>
                    <p className="text-gray-300 leading-relaxed">{a}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 8: GOOGLE YORUM & GÖRÜŞ (puana göre yönlendirme yok) */}
        {activeTab === 'yorum' && (
          <section className="rounded-3xl bg-gradient-to-br from-[#132042]/85 to-[#0a1226]/90 backdrop-blur-2xl border border-amber-400/30 shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-6 sm:p-8 text-center max-w-3xl mx-auto space-y-5">
            <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/30 text-xs font-bold">
              ⭐ Arka Bahçe &amp; Moda Suite Misafir Memnuniyeti
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-white">Deneyiminizi Bizimle Paylaşın</h2>
            {/* Google kuralı: herkes aynı şekilde yoruma davet edilir (puana göre yönlendirme yok), hazır metin ve yorum karşılığı ikram yok. */}
            <div className="grid sm:grid-cols-2 gap-4 text-left pt-4 border-t border-white/10">
              <div className="rounded-2xl bg-black/40 border border-amber-400/35 p-4 space-y-3">
                <div className="text-amber-300 font-bold text-sm">⭐ Google’da Yorum Yazın</div>
                <p className="text-xs text-gray-300 leading-relaxed">
                  Konaklamanızı veya Arka Bahçe deneyiminizi kendi cümlelerinizle Google’da paylaşmanız, Moda’yı ziyaret edecek diğer misafirlere çok yardımcı olur.
                </p>
                <a href="https://g.page/r/CYG73DeQQ_LWEBM/review" target="_blank" rel="noopener noreferrer" className="block py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs text-center">
                  Google’da Yorum Yaz →
                </a>
              </div>
              <div className="rounded-2xl bg-black/40 border border-white/15 p-4 space-y-3">
                <div className="text-white font-bold text-sm">📩 İşletme Müdürüne Yazın</div>
                <p className="text-xs text-gray-300 leading-relaxed">
                  Bir eksik, öneri veya teşekkür mü var? Doğrudan bize iletin, hemen ilgilenelim.
                </p>
                <textarea rows={3} placeholder="Oda/Masa numaranız ve mesajınız..." value={privateNote} onChange={(e) => setPrivateNote(e.target.value)} className="w-full p-3 rounded-xl bg-black/60 border border-white/15 text-xs text-white" />
                <button type="button" onClick={submitPrivateFeedback} className="w-full px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs">
                  Gönder
                </button>
              </div>
            </div>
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
            className="max-w-md w-full rounded-3xl bg-gradient-to-br from-[#132042] to-[#0a1226] backdrop-blur-2xl border border-amber-400/35 p-6 space-y-4 text-xs shadow-[0_28px_70px_rgba(0,0,0,0.7)]"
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
                  setActiveTab('odam');
                  setOrderNotice(`Hoş geldiniz ${data.full_name}! Oda ${data.room_number} (%10 indirim & Odam Merkezi) açıldı.`);
                  const { data: am } = await supabase.rpc('get_guest_digital_amenities', { p_reservation_code: data.reservation_code });
                  if (am) setGuestAmenities(am);
                }}
                className="space-y-3"
              >
                <p className="text-gray-300">{L.hotelModalHint}</p>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'TC' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'TC' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🇹🇷 T.C. Kimlik</button>
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'EHLIYET' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'EHLIYET' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🪪 Ehliyet</button>
                  <button type="button" onClick={() => setHotelAuth({ ...hotelAuth, docKind: 'PASSPORT' })} className={`py-2 rounded-lg font-bold border ${hotelAuth.docKind === 'PASSPORT' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-black/40 border-white/10 text-gray-400'}`}>🌍 Pasaport / ID</button>
                </div>
                <input required placeholder={hotelAuth.docKind === 'TC' ? 'T.C. Kimlik Numaranız' : hotelAuth.docKind === 'EHLIYET' ? 'Ehliyet / T.C. Kimlik No' : 'Pasaport veya Yabancı ID No'} value={hotelAuth.idNumber} onChange={(e) => setHotelAuth({ ...hotelAuth, idNumber: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                <input required type="password" inputMode="numeric" placeholder="Oda Numaranız / Room No (örn. 6)" value={hotelAuth.password} onChange={(e) => setHotelAuth({ ...hotelAuth, password: e.target.value })} className="w-full rounded-xl bg-black/50 border border-white/15 px-3 py-2.5 text-white" />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-400 text-black font-bold">{L.hotelModalBtn}</button>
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

      {/* Alt Yüzen Liquid Glass Hızlı Konsiyerj Dock'u */}
      <div className="fixed bottom-3 inset-x-0 z-40 px-3 pointer-events-none safe-bottom">
        <div className="max-w-lg mx-auto pointer-events-auto rounded-full bg-[#0a1224]/85 backdrop-blur-2xl border border-amber-300/35 shadow-[0_18px_45px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.2)] px-2 py-1.5 grid grid-cols-4 gap-1 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('menu')}
            className={`py-2 rounded-full flex items-center justify-center gap-1.5 transition ${activeTab === 'menu' ? 'bg-emerald-500 text-black' : 'text-stone-200 hover:bg-white/10'}`}
          >
            <Coffee className="w-3.5 h-3.5" /> Menü
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('odam')}
            className={`py-2 rounded-full flex items-center justify-center gap-1.5 transition ${activeTab === 'odam' ? 'bg-amber-400 text-black' : 'text-stone-200 hover:bg-white/10'}`}
          >
            <Wifi className="w-3.5 h-3.5" /> Wi-Fi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('odeme')}
            className={`py-2 rounded-full flex items-center justify-center gap-1.5 transition ${activeTab === 'odeme' ? 'bg-emerald-500 text-black' : 'text-stone-200 hover:bg-white/10'}`}
          >
            <ShoppingBag className="w-3.5 h-3.5" /> ({cart.reduce((s, c) => s + c.qty, 0)})
          </button>
          <a
            href="https://wa.me/905350209063?text=Merhaba%20Moda%20Suit%20Concierge%2C%20destek%20rica%20ediyorum."
            target="_blank"
            rel="noopener noreferrer"
            className="py-2 rounded-full bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 flex items-center justify-center gap-1 transition"
          >
            <Sparkles className="w-3.5 h-3.5" /> Destek
          </a>
        </div>
      </div>
    </div>
  );
}
