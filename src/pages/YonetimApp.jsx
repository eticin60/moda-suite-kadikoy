import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BedDouble,
  Users,
  Utensils,
  Sparkles,
  Wallet,
  Upload,
  Download,
  LogOut,
  Lock,
  CheckCircle2,
  Plus,
  RefreshCw,
  FileSpreadsheet,
  Calendar,
  Share2,
  Camera,
  QrCode,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { scanIdDocument, scanIdDocuments, parseGuestImages } from '../lib/idScanner';
import { downloadCsv, printHtmlReport } from '../lib/exportUtils';
import { buildWelcomeUpsellMessage, buildMorningBreakfastMessage, buildEveningGardenMessage, detectGuestLanguage, buildZReportData, renderZReportJpeg, Z_REPORT_WHATSAPP_NUMBER } from '../lib/automationUtils';
import { CouponsPanel, SiteAnalyticsPanel } from '../components/CouponsAndAnalyticsPanel';
import { getKbsCountryCode } from '../lib/kbsCountryMap';
import * as XLSX from 'xlsx';

function parseWhatsAppQuickNote(text, rooms) {
  const roomMatch = text.match(/(?:oda\s*#?|room\s*)(\d{1,2})/i) || text.match(/\b([2-9]|10)\s*(?:nolu|numara|numaralı)/i);
  const roomNum = roomMatch ? roomMatch[1] : '6';
  const room = rooms.find((r) => String(r.room_number) === String(roomNum)) || rooms[0];
  const priceMatch = text.match(/(\d{1,3}(?:[.,]\d{3})+|\d{3,6})\s*(?:tl|₺|try|eur|€)?/i);
  const amount = priceMatch ? Number(priceMatch[1].replace(/[.,]/g, '')) : Number(room?.weekday_price || 4000);
  const guestsMatch = text.match(/(\d+)\s*(?:kişi|kisi|yetişkin)/i);
  const guests = guestsMatch ? Number(guestsMatch[1]) : 2;
  const nightsMatch = text.match(/(\d+)\s*gece/i);
  const nights = nightsMatch ? Number(nightsMatch[1]) : 1;
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  const checkIn = isoMatch ? isoMatch[1] : new Date().toISOString().slice(0, 10);
  const outDt = new Date(`${checkIn}T12:00:00`);
  outDt.setDate(outDt.getDate() + nights);
  const checkOut = outDt.toISOString().slice(0, 10);
  const low = text.toLowerCase();
  const channel = low.includes('airbnb') ? 'airbnb' : low.includes('expedia') ? 'expedia' : low.includes('booking') ? 'booking' : 'whatsapp';
  const collector = low.includes('iban') ? 'hotel_iban' : low.includes('kart') || low.includes('pos') ? 'hotel_pos' : low.includes('nakit') ? 'hotel_cash' : 'unpaid';
  const name = text.replace(/(\+?\d[\d\s\-]{8,14}\d)/g, '').replace(/\d+\s*(gece|kişi|kisi|tl|₺|oda)/gi, '').trim().split(/\s+/).slice(0, 3).join(' ') || 'WhatsApp Misafiri';
  return { roomId: room?.id, roomNum, name, checkIn, checkOut, guests, amount, channel, collector };
}

function buildQrSvgMarkup(seed) {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rects = [];
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      const inCorner = (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
      const bit = ((hash >> ((r * 11 + c) % 24)) ^ (r * 7 + c * 13)) & 1;
      if (inCorner || bit) rects.push(`<rect x="${12 + c * 10}" y="${12 + r * 10}" width="8" height="8" rx="1.5" fill="#101c36"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 134 134" width="134" height="134"><rect width="134" height="134" rx="12" fill="#ffffff"/>${rects.join('')}</svg>`;
}

const IBAN_ACCOUNTS = [
  {
    key: 'gulex',
    collector: 'hotel_iban_gulex',
    ledgerLabel: 'IBAN (Gulex Şirket)',
    shortLabel: '🏢 Şirket IBAN',
    title: 'Gulex Turizm Otelcilik Limited Şirketi',
    iban: 'TR74 0001 5001 5800 7334 9651 74',
  },
  {
    key: 'nurcan',
    collector: 'hotel_iban_nurcan',
    ledgerLabel: 'IBAN (Nurcan)',
    shortLabel: '👤 Şahıs IBAN',
    title: 'Nurcan Fırıldak Çağlayan',
    iban: 'TR32 0001 0023 5492 5031 7650 01',
  },
];

const collectorToLedgerMethod = (collector) => {
  if (collector === 'hotel_pos') return 'POS';
  if (collector === 'hotel_iban_gulex') return 'IBAN (Gulex Şirket)';
  if (collector === 'hotel_iban_nurcan') return 'IBAN (Nurcan)';
  if (collector === 'hotel_iban') return 'Havale/IBAN';
  if (collector === 'airbnb_payout') return 'Airbnb';
  if (collector === 'expedia_payout') return 'Expedia';
  return 'Nakit';
};

export default function YonetimApp() {
  const portalParam = new URLSearchParams(window.location.search).get('portal');
  const expectedStaffRole =
    portalParam === 'resepsiyon' ? 'reception' : portalParam === 'mutfak' ? 'kitchen' : portalParam === 'hizmetli' ? 'housekeeping' : portalParam === 'teknik' ? 'technical' : null;

  const [session, setSession] = useState(null);
  const [staffSession, setStaffSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('ms_staff_session') || 'null'); } catch { return null; }
  });
  const [staffPin, setStaffPin] = useState(() => {
    try { return sessionStorage.getItem('ms_staff_pin') || ''; } catch { return ''; }
  });
  const staffPinRef = useRef(staffPin);
  const [ganttFullscreen, setGanttFullscreen] = useState(false);
  const ganttScrollRef = useRef(null);
  const hkChecklistRef = useRef(null);
  const [liveClock, setLiveClock] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setLiveClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const [installPrompt, setInstallPrompt] = useState(null);
  useEffect(() => {
    const handler = (e) => { e.preventDefault(); setInstallPrompt(e); };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);
  useEffect(() => {
    const onEsc = (e) => {
      if (e.key !== 'Escape') return;
      if (zoomedIdPhoto) { setZoomedIdPhoto(null); return; }
      if (confirmAction) { setConfirmAction(null); return; }
      if (selectedPortfolioGuest) { setSelectedPortfolioGuest(null); return; }
      if (selectedRoomModal) { setSelectedRoomModal(null); setFocusedResId(null); return; }
      if (activeKpiModal) { setActiveKpiModal(null); return; }
      if (showNewBookingForm) { setShowNewBookingForm(false); return; }
      if (showRemainingModal) { setShowRemainingModal(false); return; }
      if (ganttFullscreen) { setGanttFullscreen(false); return; }
      if (chatOpen) { setChatOpen(false); }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  });
  const [staffLoginForm, setStaffLoginForm] = useState({ code: '', pin: '' });
  const [authEmail, setAuthEmail] = useState('admin@modasuitehotel.com');
  const [authPass, setAuthPass] = useState('');
  const [authError, setAuthError] = useState('');
  const [zReportPreview, setZReportPreview] = useState(null);
  const [pmsSearch, setPmsSearch] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceFilter, setInvoiceFilter] = useState('all');

  const [roleView, setRoleView] = useState(() => {
    if (expectedStaffRole) return expectedStaffRole;
    try {
      const s = JSON.parse(sessionStorage.getItem('ms_staff_session') || 'null');
      if (s?.role) return s.role;
    } catch {}
    return 'patron';
  });
  const effectiveRole = expectedStaffRole || (staffSession?.role ? staffSession.role : (session ? roleView : 'reception'));
  const isPatron = !expectedStaffRole && (effectiveRole === 'patron' || effectiveRole === 'developer');
  const [mobileGanttDay, setMobileGanttDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [activeTab, setActiveTab] = useState(
    expectedStaffRole === 'kitchen' ? 'kds' : expectedStaffRole === 'housekeeping' ? 'hk' : 'pms'
  );
  const [staffList, setStaffList] = useState([]);
  const [staffLogs, setStaffLogs] = useState([]);
  const [tableResLogs, setTableResLogs] = useState([]);
  const [staffLogFilterCode, setStaffLogFilterCode] = useState('all');
  const [staffLogFilterType, setStaffLogFilterType] = useState('all');
  const [staffLogSearch, setStaffLogSearch] = useState('');
  const [newStaff, setNewStaff] = useState({ staff_code: '', full_name: '', role: 'reception', pin_code: '' });
  const [rooms, setRooms] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [historyReservations, setHistoryReservations] = useState([]);
  const [ackNewResIds, setAckNewResIds] = useState(() => {
    try {
      const raw = localStorage.getItem('modasuite_ack_new_res_v1');
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const [showAckedNewRes, setShowAckedNewRes] = useState(false);
  const [roomCovers, setRoomCovers] = useState(() => {
    try {
      const raw = localStorage.getItem('modasuite_room_covers_v1');
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  });
  const [roomDrafts, setRoomDrafts] = useState({});
  const [selectedRoomIdsForBulk, setSelectedRoomIdsForBulk] = useState([]);
  const [bulkPriceMode, setBulkPriceMode] = useState('percent');
  const [bulkPriceVal, setBulkPriceVal] = useState('10');
  const [bulkPriceTarget, setBulkPriceTarget] = useState('both');
  const [roomMgmtBusy, setRoomMgmtBusy] = useState(false);
  const [kasaRoomFilter, setKasaRoomFilter] = useState('all'); // 'all' | 'short' | 'long' | 'unpaid' | 'walkin'
  const [kasaRoomPeriod, setKasaRoomPeriod] = useState('today'); // 'today' | 'month' | 'all'
  const [kasaReportPeriod, setKasaReportPeriod] = useState('month'); // 'today' | '7d' | '30d' | 'month' | 'all'
  const [quickRoomPay, setQuickRoomPay] = useState({ room_id: 2, type: 'Depozito / Peşinat', collector: 'hotel_cash', currency: 'TRY', amount: '', guest_note: '' });
  const [roomExtraQuick, setRoomExtraQuick] = useState({ item: '', amount: '', paidNow: false });
  const [stayExtDraft, setStayExtDraft] = useState(null); // { resId, mode: 'hours'|'nights', addVal, newCheckOut, newTime, amount, paidNow, collector }
  const [manualDaysVal, setManualDaysVal] = useState('4');
  const [offlineCacheMeta, setOfflineCacheMeta] = useState({ active: false, at: '', reason: '' });
  const pinFailRef = useRef({ count: 0, lockUntil: 0 });
  const [wifiDevices, setWifiDevices] = useState(() => {
    try { return JSON.parse(localStorage.getItem('modasuite_wifi_devices_v1') || '[]'); } catch { return []; }
  });
  const [wifiRawPaste, setWifiRawPaste] = useState('');
  const [wifiManual, setWifiManual] = useState({ name: '', model: '', guest_room: '', ip: '', mac: '' });
  const [wifiCreds, setWifiCreds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('modasuite_wifi_creds_v1') || '{"ssid":"ModaSuite_Guest","pass":"ModaSuite2026"}'); } catch { return { ssid: 'ModaSuite_Guest', pass: 'ModaSuite2026' }; }
  });
  const [histSearch, setHistSearch] = useState('');
  const [histPeriod, setHistPeriod] = useState('all');
  const [histPage, setHistPage] = useState(1);
  const [histRoom, setHistRoom] = useState('all');
  const [histChannel, setHistChannel] = useState('all');
  const [histExpandedId, setHistExpandedId] = useState(null);
  const [selectedPortfolioGuest, setSelectedPortfolioGuest] = useState(null);
  const [kbsDateMode, setKbsDateMode] = useState('today');
  const [kbsCustomDate, setKbsCustomDate] = useState(new Date().toISOString().slice(0, 10));
  const [guests, setGuests] = useState([]);
  const [orders, setOrders] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [statusMsg, setStatusMsg] = useState('');

  const [newRes, setNewRes] = useState({
    room_id: 6,
    check_in: new Date().toISOString().slice(0, 10),
    check_out: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    channel: 'direct',
    guest_name: '',
    phone: '',
    guest_count: 2,
    adults: 2,
    children: 0,
    infants: 0,
    male_count: 1,
    female_count: 1,
    other_guests: '',
    guest_paid_total: 4000,
    currency: 'TRY',
    platform_commission: 0,
    paid_amount: 0,
    payment_date: new Date().toISOString().slice(0, 10),
    payment_collector: 'hotel_cash',
    initial_status: 'confirmed',
    notes: '',
  });
  const [moveGuestIds, setMoveGuestIds] = useState([]);
  const [newResGuests, setNewResGuests] = useState([
    { first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', nationality: 'TÜRKİYE', birth_date: '', phone: '', gender: 'belirtilmedi', id_document_path: '' },
  ]);
  const readIdImageAsDataUrl = (file, onDone) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 640;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        onDone(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };
  const [selectedRoomModal, setSelectedRoomModal] = useState(null);
  const [extraGuest, setExtraGuest] = useState({ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', vehicle_plate: '', gender: 'kadin', age: '', birth_date: '', nationality: 'TÜRKİYE', phone: '', id_document_path: '' });
  const [scanProgress, setScanProgress] = useState('');
  const [zoomedIdPhoto, setZoomedIdPhoto] = useState(null);
  const [moveTargetRoom, setMoveTargetRoom] = useState(7);
  const [fxRates, setFxRates] = useState(() => {
    try {
      const saved = localStorage.getItem('ms_fx_rates');
      return saved ? JSON.parse(saved) : { EUR: 38.5, USD: 35.5 };
    } catch { return { EUR: 38.5, USD: 35.5 }; }
  });
  const [fxMeta, setFxMeta] = useState('');
  const fetchLiveFxRates = async (silent = true) => {
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/USD');
      const d = await r.json();
      if (d?.rates?.TRY && d?.rates?.EUR) {
        const usdTry = Number(d.rates.TRY.toFixed(2));
        const eurTry = Number((d.rates.TRY / d.rates.EUR).toFixed(2));
        const next = { EUR: eurTry, USD: usdTry };
        setFxRates(next);
        localStorage.setItem('ms_fx_rates', JSON.stringify(next));
        setFxMeta(`Canlı: 1€=${eurTry}₺ • 1$=${usdTry}₺`);
        if (!silent) setStatusMsg(`Canlı kurlar güncellendi: 1 € = ₺${eurTry} • 1 $ = ₺${usdTry}`);
        return;
      }
    } catch {}
    try {
      const r2 = await fetch('https://api.frankfurter.app/latest?from=EUR&to=TRY,USD');
      const d2 = await r2.json();
      if (d2?.rates?.TRY && d2?.rates?.USD) {
        const eurTry = Number(d2.rates.TRY.toFixed(2));
        const usdTry = Number((d2.rates.TRY / d2.rates.USD).toFixed(2));
        const next = { EUR: eurTry, USD: usdTry };
        setFxRates(next);
        localStorage.setItem('ms_fx_rates', JSON.stringify(next));
        setFxMeta(`Canlı: 1€=${eurTry}₺ • 1$=${usdTry}₺`);
        if (!silent) setStatusMsg(`Canlı kurlar güncellendi: 1 € = ₺${eurTry} • 1 $ = ₺${usdTry}`);
      }
    } catch {}
  };
  useEffect(() => { fetchLiveFxRates(true); }, []);
  const [ledgerForm, setLedgerForm] = useState({
    entry_type: 'gelir',
    currency: 'TRY',
    category: 'konaklama',
    payment_method: 'Nakit',
    amount: '',
    description: '',
    entry_date: new Date().toISOString().slice(0, 10),
  });
  const [roomPayForm, setRoomPayForm] = useState({ amount: '', currency: 'TRY', method: 'Nakit', category: 'konaklama', note: '' });
  const [roomExtraForm, setRoomExtraForm] = useState({ amount: '', label: '' });
  const [roomPriceEdit, setRoomPriceEdit] = useState({ open: false, total: '', currency: 'TRY', notes: '' });
  const [roomNoteEdit, setRoomNoteEdit] = useState({ resId: null, open: false, text: '' });
  const toggleNoteTag = (curText, tagText, matchRx) => {
    const base = String(curText || '').trim();
    const rx = matchRx || new RegExp(tagText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    if (rx.test(base)) {
      return base
        .replace(rx, '')
        .replace(/\s*[•|]+\s*(?=[•|]|$)/g, '')
        .replace(/^\s*[•|]+\s*|\s*[•|]+\s*$/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    return base ? `${tagText} • ${base}` : tagText;
  };
  const [editingGuestId, setEditingGuestId] = useState(null);
  const [editGuestDraft, setEditGuestDraft] = useState({ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', nationality: 'TÜRKİYE', vehicle_plate: '', phone: '', gender: 'kadin', age: '' });
  const [activeCoupons, setActiveCoupons] = useState([]);
  const loadActiveCoupons = async () => {
    const { data } = await supabase
      .from('automation_logs')
      .select('id,status,details,created_at')
      .eq('job_name', 'guest_coupon')
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(200);
    if (Array.isArray(data)) {
      setActiveCoupons(data.filter((c) => !c.details?.expires_at || new Date(c.details.expires_at).getTime() >= Date.now()));
    }
  };
  useEffect(() => { void loadActiveCoupons(); }, []);
  const findMatchingCoupons = ({ fullName = '', phone = '', idNumber = '', email = '' }) => {
    const tel10 = String(phone || '').replace(/\D/g, '').slice(-10);
    const doc = String(idNumber || '').trim().toUpperCase();
    const em = String(email || '').trim().toLowerCase();
    const nm = String(fullName || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!tel10 && !doc && !em && !nm) return [];
    return activeCoupons.filter((c) => {
      const d = c.details || {};
      if (doc && String(d.id_number || '').trim().toUpperCase() === doc) return true;
      if (tel10.length >= 10 && String(d.phone || '').replace(/\D/g, '').slice(-10) === tel10) return true;
      if (em && String(d.email || '').trim().toLowerCase() === em) return true;
      if (nm.length >= 3 && String(d.guest_name || '').trim().toLowerCase().replace(/\s+/g, ' ') === nm) return true;
      return false;
    });
  };
  const redeemCouponInline = async (code) => {
    try {
      const r = await fetch('https://moda-suite-kadikoy.vercel.app/api/coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'redeem', code, staff_override: true, staff_name: staffSession?.full_name || session?.user?.email || 'Personel' }),
      });
      const d = await r.json();
      if (r.ok && d.ok) {
        pushLiveNotification('🎟️ Kupon Kullanıldı', `${code} başarıyla kullanıldı olarak işaretlendi.`, 'info');
        await loadActiveCoupons();
      }
    } catch {}
  };
  const [activeKpiModal, setActiveKpiModal] = useState(null);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerDatePreset, setLedgerDatePreset] = useState('all');
  const [ledgerStartDate, setLedgerStartDate] = useState('');
  const [ledgerEndDate, setLedgerEndDate] = useState('');
  const [ledgerCurrencyFilter, setLedgerCurrencyFilter] = useState('all');
  const [monthlyPayFilter, setMonthlyPayFilter] = useState('all');
  const [monthlyChannelFilter, setMonthlyChannelFilter] = useState('all');
  const [monthlySearch, setMonthlySearch] = useState('');
  const [remainingSearch, setRemainingSearch] = useState('');
  const [remainingCategory, setRemainingCategory] = useState('due_now');
  const [kbsSearch, setKbsSearch] = useState('');
  const [kbsStatusFilter, setKbsStatusFilter] = useState('all');
  const [kbsRoomFilter, setKbsRoomFilter] = useState('all');
  const [editingLedgerId, setEditingLedgerId] = useState(null);
  const [editLedgerDraft, setEditLedgerDraft] = useState({ entry_date: '', category: 'konaklama', method: 'Nakit', currency: 'TRY', amount: '', description: '' });
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatUnread, setChatUnread] = useState(0);
  const [chatMode, setChatMode] = useState('department');
  const [chatTargetDept, setChatTargetDept] = useState('all');
  const [chatTargetStaff, setChatTargetStaff] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [notifPerm, setNotifPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'default'));
  const [showNotifCenter, setShowNotifCenter] = useState(false);
  const [notifTab, setNotifTab] = useState('bookings');
  const [notifWindow, setNotifWindow] = useState('24h');
  const [liveEventFeed, setLiveEventFeed] = useState([]);

  const urlBase64ToUint8Array = (base64String) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  };

  const subscribeBgWebPush = async (role = 'patron') => {
    try {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
      if (Notification.permission !== 'granted') return;
      const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY || 'BCvvdcplMA3UFfZqV9NyQ0w5ow5R_mYkSzjJlhvoQuOF6h8vqxJkDdnE3HusZT4i2ha19FzncQWx4NrwweEhjVM';
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey),
        });
      }
      await fetch('https://moda-suite-kadikoy.vercel.app/api/push-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'subscribe', role, subscription: sub.toJSON() }),
      }).catch(() => {});
    } catch {}
  };

  const sendBgWebPush = (title, body, tag = 'modasuite', targetRoles = ['patron', 'developer']) => {
    try {
      fetch('https://moda-suite-kadikoy.vercel.app/api/push-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ action: 'send', title, body, url: '/yonetim.html', tag, targetRoles }),
      }).catch(() => {});
    } catch {}
  };

  const sendPhonePush = async (title, body, targetRoles = ['patron', 'developer']) => {
    await pushLiveNotification(title, body, 'alert');
    sendBgWebPush(title, body, `phone-${Date.now()}`, targetRoles);
  };

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').then(() => {
        if ((session || staffSession || expectedStaffRole) && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          void subscribeBgWebPush(effectiveRole);
        }
      }).catch(() => {});
    }
  }, [isPatron, effectiveRole, session, staffSession]);

  const pushLiveNotification = async (title, body, tone = 'info') => {
    const evt = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title, body, tone, at: new Date().toISOString() };
    setLiveEventFeed((prev) => [evt, ...prev].slice(0, 50));
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(tone === 'alert' ? 784 : 880, ctx.currentTime);
      osc.frequency.setValueAtTime(tone === 'alert' ? 1046 : 1174, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    } catch {}
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
        if (reg && reg.showNotification) {
          await reg.showNotification(title, { body, icon: '/app-icon-192.png', badge: '/badge-96.png', tag: `ms-${Date.now()}` });
          return;
        }
      } catch {}
      try {
        new Notification(title, { body, icon: '/app-icon-192.png' });
      } catch {}
    }
  };

  const requestPhoneNotifPermission = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const p = await Notification.requestPermission();
      setNotifPerm(p);
      if (p === 'granted') {
        await subscribeBgWebPush(effectiveRole);
        await pushLiveNotification('🔔 Moda Suite Bildirimleri Aktif!', 'Sayfa kapalı olsa bile departmanınıza ait yeni rezervasyon, giriş, çıkış ve temizlik bildirimleri telefonunuza gelecek.', 'info');
      }
    } catch {}
  };
  const lastChatMsgIdRef = useRef(null);
  const [lastCollectedUndo, setLastCollectedUndo] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [focusedResId, setFocusedResId] = useState(null);
  const roomModalBodyRef = useRef(null);
  const isFetchingRef = useRef(false);
  const pendingReloadRef = useRef(false);
  const [ganttSpan, setGanttSpan] = useState(7);
  const [ganttMode, setGanttMode] = useState('span');
  const [ganttMonthStr, setGanttMonthStr] = useState(new Date().toISOString().slice(0, 7));
  const [portfolioQuery, setPortfolioQuery] = useState('');
  const [ganttOffset, setGanttOffset] = useState(0);
  const [menuItems, setMenuItems] = useState([]);
  const [newMenuItem, setNewMenuItem] = useState({ category: 'Oda Servisi', name: '', description: '', price: '', tag: 'Özel' });
  const [hkLogs, setHkLogs] = useState([]);
  const [qcForm, setQcForm] = useState({ room_id: 1, linen: true, bathroom: true, minibar: true, electronics: true, note: '' });
  const [hkLang, setHkLang] = useState(() => {
    try { return localStorage.getItem('ms_hk_lang') || 'tr'; } catch { return 'tr'; }
  });
  const [dispatchForm, setDispatchForm] = useState({ room_id: 1, items: [], note: '', markDirty: false });
  const [liveHkAlert, setLiveHkAlert] = useState(null);
  const hkLogsInitRef = useRef(false);
  const lastAlertedHkLogIdRef = useRef(null);

  const triggerHkAlert = (row, roomsPool = []) => {
    if (!row || !row.id) return;
    if (lastAlertedHkLogIdRef.current === row.id) return;
    lastAlertedHkLogIdRef.current = row.id;
    const isEnNow = (localStorage.getItem('ms_hk_lang') || 'tr') === 'en';
    const rmObj = (roomsPool || []).find((x) => Number(x.id) === Number(row.room_id));
    const rmNo = rmObj?.room_number || row.room_id;
    const msgTxt = row.note || row.notes || (isEnNow ? 'New Room Request' : 'Yeni Oda İsteği');
    const title = row.status === 'inspecting'
      ? (isEnNow ? `🛎️ Room ${rmNo} Request!` : `🛎️ Oda ${rmNo} İstek / Görev!`)
      : (isEnNow ? `🧹 Room ${rmNo} Urgent Cleaning!` : `🧹 Oda ${rmNo} Temizlik!`);
    setStatusMsg(`${title} ${msgTxt}`);
    setLiveHkAlert({
      id: row.id,
      room_id: row.room_id,
      room_number: rmNo,
      room_name: rmObj?.name || '',
      status: row.status,
      note: msgTxt,
      staff_name: row.staff_name || '',
      created_at: row.created_at || new Date().toISOString(),
    });
    try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate([220, 100, 220]); } catch {}
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1046, ctx.currentTime);
      osc.frequency.setValueAtTime(1318, ctx.currentTime + 0.12);
      osc.frequency.setValueAtTime(1568, ctx.currentTime + 0.24);
      gain.gain.setValueAtTime(0.16, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {}
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      void sendPhonePush(title, msgTxt);
    }
  };

  const isShortStayRes = (r) => {
    if (!r) return false;
    if (r.check_in && r.check_out && r.check_in === r.check_out) return true;
    const txt = `${r.notes || ''} ${r.raw_excel_text || ''}`.toLowerCase();
    if (/kısa|saatlik|günlük|day\s*use|\b\d{1,2}[:.]\d{2}\s*[-–→]\s*\d{1,2}[:.]\d{2}\b|\b\d{1,2}[:.]00\s*giriş.*\d{1,2}[:.]00\s*çıkış/i.test(txt)) return true;
    const inT = String(r.check_in_time || '12:00');
    const outT = String(r.check_out_time || '11:00');
    if (outT && outT !== '11:00' && Number(r.nights || 1) <= 1) {
      const [ih, im] = inT.split(':').map(Number);
      const [oh, om] = outT.split(':').map(Number);
      if (Number.isFinite(ih) && Number.isFinite(oh)) {
        const inMin = ih * 60 + (im || 0);
        let outMin = oh * 60 + (om || 0);
        if (outMin <= inMin) outMin += 24 * 60;
        const diffHrs = (outMin - inMin) / 60;
        if (diffHrs > 0 && diffHrs <= 14) return true;
      }
    }
    return false;
  };

  const currencySymbol = (c) => (c === 'EUR' ? '€' : c === 'USD' ? '$' : '₺');
  const fmtDateTR = (iso) => {
    if (!iso || typeof iso !== 'string') return '—';
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
  };
  const fmtShortDateTR = (iso) => {
    if (!iso || typeof iso !== 'string') return '—';
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}.${m[2]}` : iso;
  };
  const parseLedgerCurrency = (l) => {
    if (l?.currency === 'EUR' || l?.currency === 'USD' || l?.currency === 'TRY') return l.currency;
    const txt = `${l?.payment_method || ''} ${l?.description || ''}`.toUpperCase();
    if (txt.includes('[EUR]') || txt.includes('EUR') || txt.includes('€')) return 'EUR';
    if (txt.includes('[USD]') || txt.includes('USD') || txt.includes('$')) return 'USD';
    return 'TRY';
  };
  const [resFilterStatus, setResFilterStatus] = useState('current_upcoming');
  const [resFilterRoom, setResFilterRoom] = useState('all');
  const [resFilterChannel, setResFilterChannel] = useState('all');
  const getDateConflict = (roomId, checkIn, checkOut, excludeResId = null) => {
    if (!roomId || !checkIn || !checkOut) return null;
    if (checkOut < checkIn) return { reason: 'Çıkış tarihi giriş tarihinden önce olamaz.' };
    const hit = reservations.find(
      (r) =>
        r.id !== excludeResId &&
        r.room_id === Number(roomId) &&
        r.status !== 'cancelled' &&
        r.status !== 'checked_out' &&
        ((r.check_in === checkIn && r.check_out === checkIn) ||
          (checkIn === checkOut && r.check_in <= checkIn && r.check_out > checkIn) ||
          (r.check_in < checkOut && r.check_out > checkIn))
    );
    if (!hit) return null;
    const gName = hit.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || hit.raw_excel_text || hit.notes || hit.reservation_code;
    const gCnt = hit.guest_count || hit.reservation_guests?.length || 1;
    const inT = hit.check_in_time || '13:00';
    const outT = hit.check_out_time || '11:00';
    const rmNo = hit.rooms?.room_number || hit.room_id;
    return {
      hit,
      reason: `${hit.status === 'blocked' ? 'SATIŞA KAPALI (BLOKAJ)' : 'DOLU / REZERVE'} — Oda ${rmNo}: ${gName} (${gCnt} kişi) | 📥 Giriş: ${hit.check_in} ${inT} → 📤 Çıkış: ${hit.check_out} ${outT} • ${getChannelLabel(hit.channel)} [${hit.reservation_code}]`,
    };
  };

  const getFreeRoomsForRange = (checkIn, checkOut, excludeResId = null) =>
    rooms.filter((rm) => !getDateConflict(rm.id, checkIn, checkOut, excludeResId));

  const moveReservationSafely = (resObj, targetRoom, partnerRes = null) => {
    if (!resObj?.id || !targetRoom?.id) return;
    const targetConflict = getDateConflict(targetRoom.id, resObj.check_in, resObj.check_out, resObj.id);
    if (targetConflict) {
      setStatusMsg(`⚠️ Taşıma engellendi — Hedef Oda ${targetRoom.room_number} bu tarihlerde dolu: ${targetConflict.reason}`);
      return;
    }
    const gNames = resObj.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || resObj.reservation_code;
    const needCap = resObj.guest_count || resObj.reservation_guests?.length || 1;
    const targetCap = targetRoom.capacity || 2;
    const capWarn = targetCap < needCap ? `⚠️ DİKKAT: Misafir ${needCap} kişi, hedef Oda ${targetRoom.room_number} kapasitesi ${targetCap} kişilik!` : `✓ Kapasite uygun (${needCap} kişi / ${targetCap} kişilik oda).`;
    const oldRmNo = resObj.rooms?.room_number || resObj.room_id;
    setConfirmAction({
      title: `🔀 Oda Taşıma Onayı (Oda ${oldRmNo} → Oda ${targetRoom.room_number})`,
      message: `${gNames} (${getChannelLabel(resObj.channel)} • ${resObj.check_in} → ${resObj.check_out}) kaydını Oda ${targetRoom.room_number}'a taşımak istiyor musunuz?`,
      details: `Hedef Oda: ${targetRoom.name || `Oda ${targetRoom.room_number}`} (₺${getNightlyPriceForDate(targetRoom, resObj.check_in).toLocaleString('tr-TR')}/gece)\n${capWarn}${partnerRes ? `\nKarşılaştırma: Diğer kayıt mevcut odasında kalır.` : ''}${resObj.status === 'checked_in' ? `\nNot: Misafir girişli olduğu için eski Oda ${oldRmNo}'nun temizlik durumunu kontrol etmeyi unutmayın.` : ''}`,
      confirmLabel: `🔀 Evet, Oda ${targetRoom.room_number}'a Taşı`,
      tone: targetCap < needCap ? 'rose' : 'amber',
      onConfirm: async () => {
        const cleanNotes = (resObj.notes || '').replace(/\s*\([^)]*çakış[^)]*\)/gi, '').trim();
        const pRes = await portalExec('update_res_details', {
          reservation_id: resObj.id,
          room_id: targetRoom.id,
          notes: cleanNotes || null,
        });
        if (pRes) {
          if (pRes.error) { setStatusMsg(`Oda taşıma hatası: ${pRes.error.message}`); return; }
        } else {
          const { error } = await supabase.from('reservations').update({ room_id: targetRoom.id, notes: cleanNotes || null }).eq('id', resObj.id);
          if (error) { setStatusMsg(`Oda taşıma hatası: ${error.message}`); return; }
        }
        await recordStaffAction('ODA_DEGISTIR', resObj.reservation_code, `${gNames}: Oda ${oldRmNo} → Oda ${targetRoom.room_number}`);
        setStatusMsg(`✅ ${gNames} (${resObj.reservation_code}) → Oda ${targetRoom.room_number}'a taşındı! Tüm takvim ve hesaplar güncellendi.`);
        await loadAll();
      },
    });
  };

  const renderConflictResolverBox = (conflict, checkIn, checkOut, onPickNewRoom) => {
    if (!conflict) return null;
    const altForNew = getFreeRoomsForRange(checkIn, checkOut);
    const hitRes = conflict.hit;
    const altForHit = hitRes ? getFreeRoomsForRange(hitRes.check_in, hitRes.check_out, hitRes.id).filter((rm) => rm.id !== hitRes.room_id) : [];
    const hitName = hitRes?.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || hitRes?.reservation_code || 'Mevcut Kayıt';
    return (
      <div className="rounded-2xl bg-rose-950/60 border border-rose-400/55 p-3 space-y-2.5 text-xs">
        <div className="text-rose-200 font-bold flex items-start gap-2">
          <span className="shrink-0">⚠️</span>
          <span>{conflict.reason}</span>
        </div>
        {altForNew.length > 0 && (
          <div className="space-y-1">
            <div className="text-[11px] text-emerald-300 font-bold">💡 Çözüm 1 — Yeni Kaydı Bu Tarihlerde Boş Olan Odaya Al:</div>
            <div className="flex flex-wrap gap-1.5">
              {altForNew.map((rm) => (
                <button
                  key={`alt-new-${rm.id}`}
                  type="button"
                  onClick={() => onPickNewRoom(rm)}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/45 text-emerald-200 font-bold text-[11px]"
                >
                  🔀 Oda {rm.room_number} ({rm.capacity}k • ₺{calcRoomStayPrice(rm.id, checkIn, checkOut).toLocaleString('tr-TR')})
                </button>
              ))}
            </div>
          </div>
        )}
        {hitRes && altForHit.length > 0 && (
          <div className="space-y-1 pt-1 border-t border-white/10">
            <div className="text-[11px] text-amber-300 font-bold">📦 Çözüm 2 — Çakışan Kaydı ({hitName}) Başka Odaya Taşı:</div>
            <div className="flex flex-wrap gap-1.5">
              {altForHit.slice(0, 5).map((rm) => (
                <button
                  key={`alt-hit-${rm.id}`}
                  type="button"
                  onClick={() => moveReservationSafely(hitRes, rm)}
                  className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/45 text-amber-200 font-bold text-[11px]"
                >
                  📦 {hitName.split(' ')[0]} → Oda {rm.room_number}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const [waRaw, setWaRaw] = useState('');
  const [waPreview, setWaPreview] = useState(null);
  const [waOffer, setWaOffer] = useState({ phone: '', roomNum: '6', checkIn: new Date().toISOString().slice(0, 10), price: '4000', lang: 'tr', code: '' });
  const [socialPost, setSocialPost] = useState({ platform: 'instagram', title: '', caption_tr: '', hashtags: '#Kadıköy #Moda #ModaSuite #ArkaBahçeModa' });
  const [socialQueue, setSocialQueue] = useState([]);
  const [icalFeeds, setIcalFeeds] = useState([]);
  const [autoLogs, setAutoLogs] = useState([]);
  const [digitalAccounts, setDigitalAccounts] = useState([]);
  const [newAcc, setNewAcc] = useState({ service_name: 'Xiaomi Mi Stick', account_email: '', account_secret: '', share_with_checked_in: false, notes: '' });
  const [newFeed, setNewFeed] = useState({ room_id: 6, channel: 'airbnb', feed_url: '' });
  const [csvPreview, setCsvPreview] = useState([]);
  const [reviewInput, setReviewInput] = useState('');
  const [reviewReply, setReviewReply] = useState('');
  const [cameras, setCameras] = useState([]);
  const [camNonce, setCamNonce] = useState(0);
  const [camBridgeBase, setCamBridgeBase] = useState(() => localStorage.getItem('ms_cam_bridge') || 'https://cam.modasuitehotel.com');
  const [camAccessKey, setCamAccessKey] = useState('');
  useEffect(() => {
    if (!isPatron) return;
    const headers = { 'Content-Type': 'application/json' };
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
    fetch('https://moda-suite-kadikoy.vercel.app/api/cam-token', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        staffCode: staffSession?.staff_code || '',
        staffPin: staffPinRef.current || sessionStorage.getItem('ms_staff_pin') || '',
      }),
    })
      .then((r) => r.json())
      .then((d) => { if (d?.ok && d?.key) setCamAccessKey(d.key); })
      .catch(() => {});
  }, [isPatron, session, staffSession]);
  const [qrType, setQrType] = useState('table');
  const [qrUnit, setQrUnit] = useState('04');
  const [filterYear, setFilterYear] = useState(2026);
  const [filterMonth, setFilterMonth] = useState(12);
  const [viewScope, setViewScope] = useState('from_dec1');
  const [roomFilter, setRoomFilter] = useState('all');
  const [showNewBookingForm, setShowNewBookingForm] = useState(false);
  const [showModaAi, setShowModaAi] = useState(false);
  const [modaAiText, setModaAiText] = useState('');
  const [modaAiLoading, setModaAiLoading] = useState(false);
  const [modaAiPreview, setModaAiPreview] = useState(null);
  const [modaAiError, setModaAiError] = useState('');
  const [modaAiExecBusy, setModaAiExecBusy] = useState(false);
  const [showRemainingModal, setShowRemainingModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (expectedStaffRole || sessionStorage.getItem('ms_staff_session')) {
        setSession(null);
        return;
      }
      setSession(data.session);
      if (data.session) setRoleView('patron');
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_ev, s) => {
      if (expectedStaffRole || sessionStorage.getItem('ms_staff_session')) {
        setSession(null);
        return;
      }
      setSession(s);
      if (s) setRoleView('patron');
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (isPatron) return;
    const roleTabs = {
      reception: ['rezervasyon', 'pms', 'kbs', 'history'],
      kitchen: ['kds'],
      housekeeping: ['hk'],
      technical: ['rezervasyon', 'pms', 'kbs', 'history', 'kds', 'hk', 'cameras'],
    };
    const allowed = roleTabs[effectiveRole] || ['pms'];
    if (!allowed.includes(activeTab)) {
      setActiveTab(allowed[0]);
    }
    if (activeKpiModal === 'daily' || activeKpiModal === 'monthly') {
      setActiveKpiModal(null);
    }
  }, [isPatron, effectiveRole, activeTab, activeKpiModal]);

  const loadAll = async () => {
    if (isFetchingRef.current) {
      pendingReloadRef.current = true;
      return;
    }
    isFetchingRef.current = true;
    try {
    const monthStr = `${filterYear}-${String(filterMonth).padStart(2, '0')}`;
    const monthStart = `${monthStr}-01`;
    const nextM = filterMonth === 12 ? `${filterYear + 1}-01-01` : `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}-01`;

    const resQuery =
      viewScope === 'from_dec1'
        ? supabase.from('reservations').select('*, rooms(room_number, name), reservation_guests(*)').or('check_in.gte.2026-12-01,check_out.gte.2026-12-01,status.eq.checked_in').order('check_in', { ascending: true }).limit(500)
        : supabase.from('reservations').select('*, rooms(room_number, name), reservation_guests(*)').or(`and(check_out.gte.${monthStart},check_in.lt.${nextM}),status.eq.checked_in`).order('check_in', { ascending: true }).limit(400);

    const ledgerQuery =
      viewScope === 'from_dec1'
        ? supabase.from('finance_ledger').select('*').gte('entry_date', '2026-12-01').order('entry_date', { ascending: false }).limit(120)
        : supabase.from('finance_ledger').select('*').order('entry_date', { ascending: false }).limit(80);

    const ordersQuery =
      viewScope === 'from_dec1'
        ? supabase.from('folio_orders').select('*, folio_order_items(*)').gte('created_at', '2026-12-01T00:00:00Z').order('created_at', { ascending: false }).limit(60)
        : supabase.from('folio_orders').select('*, folio_order_items(*)').order('created_at', { ascending: false }).limit(40);

    const hasSession = Boolean(session);
    const activePin = staffPinRef.current || staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ms_staff_pin') || '' : '');
    const normalizeResBalances = (list) => (list || []).map((r) => {
      const tot = Number(r.guest_paid_total || 0);
      const paid = Number(r.paid_amount || 0);
      const ext = Number(r.folio_extras_total || 0) + Number(r.late_checkout_fee || 0);
      const isForeign = r.currency === 'EUR' || r.currency === 'USD';
      return { ...r, remaining_balance: isForeign ? Math.max(0, tot - paid) : Math.max(0, (tot + ext) - paid) };
    });
    const processHkLogs = (logsList, roomsList) => {
      if (!Array.isArray(logsList)) return;
      setHkLogs(logsList);
      const newest = logsList[0];
      if (!hkLogsInitRef.current) {
        hkLogsInitRef.current = true;
        if (newest?.id) lastAlertedHkLogIdRef.current = newest.id;
      } else if (newest && newest.id !== lastAlertedHkLogIdRef.current && (newest.status === 'inspecting' || newest.status === 'dirty')) {
        triggerHkAlert(newest, roomsList);
      }
    };
    const sortRoomsList = (list) => [...(list || [])].sort((a, b) => Number(a.room_number || a.id) - Number(b.room_number || b.id));

    if (!hasSession && staffSession && activePin) {
      // Personel portallarında gereksiz 16 RLS sorgusu yerine tek seferde hafif RPC çağrısı + Bildirim Merkezi senkronu
      const notifsUrl = window.location.hostname.includes('vercel.app')
        ? '/api/push-notify'
        : 'https://moda-suite-kadikoy.vercel.app/api/push-notify';
      const [portalRes, dirRes, camRes, invRes, notifRes] = await Promise.all([
        supabase.rpc('portal_get_workspace_data', {
          p_staff_code: staffSession.staff_code,
          p_pin_code: activePin,
        }),
        supabase.rpc('list_staff_directory', {
          p_staff_code: staffSession.staff_code,
          p_pin_code: activePin,
        }),
        supabase.from('cameras').select('*').eq('active', true).order('channel_num'),
        supabase.from('cafe_inventory').select('*').order('name'),
        fetch(notifsUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'portal_notifs', staff_code: staffSession.staff_code, pin_code: activePin }),
        }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (notifRes?.ok) {
        if (Array.isArray(notifRes.staffLogs)) setStaffLogs(notifRes.staffLogs);
        if (Array.isArray(notifRes.autoLogs)) setAutoLogs(notifRes.autoLogs);
        if (Array.isArray(notifRes.tableResLogs)) setTableResLogs(notifRes.tableResLogs);
      }
      if (camRes?.data?.length) setCameras(camRes.data);
      if (invRes?.data?.length) setInventory(invRes.data);
      if (dirRes?.data) setStaffList(dirRes.data);
      if (portalRes.error) {
        try {
          const cached = JSON.parse(localStorage.getItem('modasuite_pms_offline_cache_v1') || 'null');
          if (cached?.rooms?.length) {
            setRooms(sortRoomsList(cached.rooms));
            if (Array.isArray(cached.reservations)) setReservations(normalizeResBalances(cached.reservations));
            if (Array.isArray(cached.historyReservations)) setHistoryReservations(normalizeResBalances(cached.historyReservations));
            if (Array.isArray(cached.guests)) setGuests(cached.guests);
            if (Array.isArray(cached.ledger)) setLedger(cached.ledger);
            setOfflineCacheMeta({ active: true, at: cached.savedAt || '', reason: portalRes.error.message });
          }
        } catch {}
        setStatusMsg(`⚠️ Sunucu yoğun/kesinti (${portalRes.error.message}) — Çevrimdışı yedek önbellekten görüntülüyor.`);
      } else if (portalRes.data?.ok) {
        const portalData = portalRes.data;
        const nextRooms = Array.isArray(portalData.rooms) && portalData.rooms.length > 0 ? sortRoomsList(portalData.rooms) : rooms;
        if (Array.isArray(portalData.rooms) && portalData.rooms.length > 0) setRooms(nextRooms);
        let nextResList = reservations;
        let nextHistList = historyReservations;
        if (Array.isArray(portalData.reservations)) {
          const normPortalRes = normalizeResBalances(portalData.reservations);
          nextResList = viewScope === 'from_dec1'
            ? normPortalRes.filter((x) => x.check_in >= '2026-12-01')
            : normPortalRes.filter((x) => x.check_out >= monthStart && x.check_in < nextM);
          nextHistList = normPortalRes.filter((x) => x.status !== 'blocked');
          setReservations(nextResList);
          setHistoryReservations(nextHistList);
        }
        if (Array.isArray(portalData.guests)) setGuests(portalData.guests);
        const resolvedOrders = Array.isArray(portalData.orders) && portalData.orders.length > 0
          ? portalData.orders
          : (Array.isArray(notifRes?.orders) ? notifRes.orders : []);
        setOrders(resolvedOrders);
        const resolvedLedger = Array.isArray(portalData.ledger) && portalData.ledger.length > 0
          ? portalData.ledger
          : (Array.isArray(notifRes?.ledger) ? notifRes.ledger : []);
        setLedger(resolvedLedger);
        if (Array.isArray(portalData.hk_logs)) processHkLogs(portalData.hk_logs, nextRooms);
        if (Array.isArray(portalData.menu_items)) setMenuItems(portalData.menu_items);
        setOfflineCacheMeta({ active: false, at: new Date().toISOString(), reason: '' });
        try {
          localStorage.setItem('modasuite_pms_offline_cache_v1', JSON.stringify({
            rooms: nextRooms,
            reservations: nextResList.slice(0, 250),
            historyReservations: nextHistList.slice(0, 250),
            guests: (portalData.guests || []).slice(0, 300),
            ledger: resolvedLedger.slice(0, 200),
            savedAt: new Date().toISOString(),
          }));
        } catch {}
      }
      return;
    }

    const [r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12, r13, r14, r15, r16, r17] = await Promise.all([
      supabase.from('rooms').select('*').order('id'),
      resQuery,
      supabase.from('reservation_guests').select('*, reservations(reservation_code, status, check_in, check_out, room_id, rooms(room_number))').order('created_at', { ascending: false }).limit(500),
      ordersQuery,
      supabase.from('cafe_inventory').select('*').order('name'),
      ledgerQuery,
      supabase.from('social_posts_queue').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('cameras').select('*').eq('active', true).order('channel_num'),
      supabase.from('ical_feeds').select('*, rooms(room_number, name)').order('room_id'),
      supabase.from('automation_logs').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('hotel_digital_accounts').select('*').order('service_name'),
      supabase.from('staff_members').select('*').order('staff_code'),
      supabase.from('staff_action_logs').select('*').order('created_at', { ascending: false }).limit(60),
      supabase.from('cafe_menu_items').select('*').order('category'),
      supabase.from('housekeeping_logs').select('*').order('created_at', { ascending: false }).limit(25),
      supabase.from('reservations').select('*, rooms(room_number, name), reservation_guests(*)').neq('status', 'blocked').order('check_in', { ascending: false }).limit(600),
      supabase.from('table_reservations').select('*').order('created_at', { ascending: false }).limit(25),
    ]);
    if (r1.error || r2.error) {
      try {
        const cached = JSON.parse(localStorage.getItem('modasuite_pms_offline_cache_v1') || 'null');
        if (cached?.rooms?.length) {
          setRooms(sortRoomsList(cached.rooms));
          if (Array.isArray(cached.reservations)) setReservations(normalizeResBalances(cached.reservations));
          if (Array.isArray(cached.historyReservations)) setHistoryReservations(normalizeResBalances(cached.historyReservations));
          if (Array.isArray(cached.guests)) setGuests(cached.guests);
          if (Array.isArray(cached.ledger)) setLedger(cached.ledger);
          setOfflineCacheMeta({ active: true, at: cached.savedAt || '', reason: (r1.error || r2.error)?.message || 'Bağlantı hatası' });
        }
      } catch {}
    } else {
      setOfflineCacheMeta({ active: false, at: new Date().toISOString(), reason: '' });
      try {
        localStorage.setItem('modasuite_pms_offline_cache_v1', JSON.stringify({
          rooms: sortRoomsList(r1.data || []),
          reservations: normalizeResBalances(r2.data || []).slice(0, 250),
          historyReservations: normalizeResBalances(r16?.data || []).slice(0, 250),
          guests: (r3.data || []).slice(0, 300),
          ledger: (r6.data || []).slice(0, 120),
          savedAt: new Date().toISOString(),
        }));
      } catch {}
    }
    if (r1.data) setRooms(sortRoomsList(r1.data));
    if (r2.data) setReservations(normalizeResBalances(r2.data));
    if (r3.data) setGuests(r3.data);
    if (r4.data) setOrders(r4.data);
    if (r6.data) setLedger(r6.data);
    if (r14?.data) setMenuItems(r14.data);
    if (r15?.data) processHkLogs(r15.data, r1?.data?.length ? r1.data : rooms);
    if (r16?.data) setHistoryReservations(normalizeResBalances(r16.data));
    if (r5.data) setInventory(r5.data);
    if (r7.data) setSocialQueue(r7.data);
    if (r8.data) setCameras(r8.data);
    if (r9.data) {
      setIcalFeeds(r9.data);
      const activeFeeds = r9.data.filter((f) => f.active);
      const latestSyncMs = activeFeeds.reduce((mx, f) => Math.max(mx, f.last_synced_at ? new Date(f.last_synced_at).getTime() : 0), 0);
      const nowMs = Date.now();
      if (activeFeeds.length > 0 && nowMs - latestSyncMs > 15 * 60 * 1000 && nowMs - (window.__msLastOtaSync || 0) > 10 * 60 * 1000) {
        window.__msLastOtaSync = nowMs;
        const syncEndpoint = window.location.hostname.includes('vercel.app')
          ? '/api/cron/sync-ota?manual=1'
          : 'https://moda-suite-kadikoy.vercel.app/api/cron/sync-ota?manual=1';
        fetch(syncEndpoint, { method: 'POST' })
          .then((res) => res.json())
          .then((d) => {
            if (d?.ok && Number(d.syncedCount || 0) > 0) loadAll();
          })
          .catch(() => {});
      }
    }
    if (r10.data) setAutoLogs(r10.data);
    if (r11?.data) setDigitalAccounts(r11.data);
    if (r12?.data && r12.data.length > 0) setStaffList(r12.data);
    if (r13?.data) setStaffLogs(r13.data);
    if (r17?.data) setTableResLogs(r17.data);
    } finally {
      isFetchingRef.current = false;
      if (pendingReloadRef.current) {
        pendingReloadRef.current = false;
        loadAll();
      }
    }
  };

  useEffect(() => {
    if (!session && !staffSession) return undefined;
    loadAll();
    let rtTimer = null;
    let lastResumeSyncAt = Date.now();
    const scheduleLoadAll = () => {
      if (rtTimer) clearTimeout(rtTimer);
      rtTimer = setTimeout(() => {
        rtTimer = null;
        lastResumeSyncAt = Date.now();
        loadAll();
      }, 700);
    };
    const channel = supabase
      .channel('pms-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, (payload) => {
        if (payload?.new?.id) {
          setRooms((prev) => prev.map((rm) => (Number(rm.id) === Number(payload.new.id) ? { ...rm, ...payload.new } : rm)));
        }
        const nextSt = payload?.new?.housekeeping_status;
        const prevSt = payload?.old?.housekeeping_status;
        const rmNo = payload?.new?.room_number || payload?.new?.id;
        if (nextSt && nextSt !== prevSt && rmNo) {
          const isEnNow = (localStorage.getItem('ms_hk_lang') || 'tr') === 'en';
          const title = nextSt === 'dirty'
            ? (isEnNow ? `🧹 Room ${rmNo} Needs Cleaning!` : `🧹 Oda ${rmNo} Temizlik Bekliyor!`)
            : nextSt === 'inspecting'
            ? (isEnNow ? `🛎️ Room ${rmNo} New Request!` : `🛎️ Oda ${rmNo} Yeni İstek / Görev!`)
            : nextSt === 'clean'
            ? (isEnNow ? `✅ Room ${rmNo} is Clean & Ready!` : `✅ Oda ${rmNo} Temiz & Hazır!`)
            : (isEnNow ? `🔧 Room ${rmNo} Maintenance` : `🔧 Oda ${rmNo} Bakıma Alındı`);
          setStatusMsg(title);
          const roleNow = staffSession?.role || 'patron';
          const canSeeHk = roleNow === 'patron' || roleNow === 'developer' || roleNow === 'reception' || roleNow === 'housekeeping' || Boolean(session);
          if (canSeeHk) {
            pushLiveNotification(
              title,
              isEnNow ? 'Moda Suites Live Housekeeping Alert' : 'Moda Suites Canlı Temizlik Bildirimi',
              nextSt === 'dirty' || nextSt === 'inspecting' ? 'alert' : 'info'
            );
          }
        }
        scheduleLoadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, (payload) => {
        const ev = payload?.eventType;
        const nRow = payload?.new;
        const oRow = payload?.old;
        if (ev === 'UPDATE' && nRow?.id) {
          setReservations((prev) => prev.map((r) => (r.id === nRow.id ? { ...r, ...nRow } : r)));
        } else if (ev === 'DELETE' && oRow?.id) {
          setReservations((prev) => prev.filter((r) => r.id !== oRow.id));
        }
        if (nRow && nRow.status !== 'blocked') {
          const rmObj = rooms.find((x) => Number(x.id) === Number(nRow.room_id));
          const rmNo = rmObj?.room_number || nRow.room_id || '?';
          if (ev === 'INSERT') {
            const msg = `Oda ${rmNo} • ${nRow.check_in} → ${nRow.check_out} (${nRow.channel || 'direct'})`;
            setStatusMsg(`🆕 Yeni Rezervasyon Alındı: ${msg}`);
            pushLiveNotification(`🆕 Yeni Rezervasyon! (Oda ${rmNo})`, msg, 'info');
          } else if (ev === 'UPDATE' && nRow.status && nRow.status !== oRow?.status) {
            if (nRow.status === 'checked_in') {
              pushLiveNotification(`🏨 Oda ${rmNo} Giriş Yapıldı`, `${nRow.reservation_code || ''} misafiri odaya giriş yaptı.`, 'info');
            } else if (nRow.status === 'checked_out') {
              pushLiveNotification(`🚪 Oda ${rmNo} Çıkış Yapıldı`, `${nRow.reservation_code || ''} çıkış yaptı (Temizliğe alındı).`, 'alert');
            } else if (nRow.status === 'cancelled') {
              pushLiveNotification(`❌ Oda ${rmNo} İptal Edildi`, `${nRow.reservation_code || ''} rezervasyonu iptal edildi.`, 'alert');
            } else if (nRow.status === 'no_show') {
              pushLiveNotification(`👻 Oda ${rmNo} Askıya Alındı`, `${nRow.reservation_code || ''} gelmedi / askıya alındı.`, 'alert');
            }
          }
        }
        scheduleLoadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservation_guests' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'finance_ledger' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'folio_orders' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'housekeeping_logs' }, (payload) => {
        const row = payload?.new;
        if (row && (row.status === 'inspecting' || row.status === 'dirty')) {
          triggerHkAlert(row, rooms);
        }
        scheduleLoadAll();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'staff_action_logs' }, (payload) => {
        const lg = payload?.new;
        if (!lg) return;
        const act = String(lg.action_type || 'İŞLEM');
        const title = `${act}${lg.target_ref ? ` • ${lg.target_ref}` : ''}`;
        const body = `${lg.details || ''} (${lg.staff_name || lg.staff_code || 'Personel'})`.trim();
        setStaffLogs((prev) => (prev.some((x) => x.id === lg.id) ? prev : [lg, ...prev].slice(0, 60)));
        const roleNow = staffSession?.role || 'patron';
        const isMgr = roleNow === 'patron' || roleNow === 'developer' || Boolean(session);
        const allowRole =
          isMgr ||
          (roleNow === 'housekeeping' && /HOUSEKEEPING|ODA_BOSA_AL|ODA_MUSAIT|DURUM/i.test(act)) ||
          (roleNow === 'kitchen' && /MUTFAK|KDS|SIPARIS/i.test(act)) ||
          (roleNow === 'reception' && /REZERVASYON|HOUSEKEEPING|ODA_|TAHSILAT|ASKIYA/i.test(act));
        if (allowRole) {
          pushLiveNotification(`⚡ ${title}`, body, /IPTAL|ASKIYA|dirty/i.test(act + body) ? 'alert' : 'info');
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'folio_orders' }, (payload) => {
        const ord = payload?.new;
        if (ord) {
          const roleNow = staffSession?.role || 'patron';
          if (roleNow === 'patron' || roleNow === 'kitchen' || Boolean(session)) {
            pushLiveNotification(`🍽️ Yeni Sipariş (Oda ${ord.room_id || '?'})`, `Tutar: ₺${Number(ord.total_amount || 0).toLocaleString('tr-TR')}`, 'info');
          }
        }
        scheduleLoadAll();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'staff_messages' }, () => fetchChatMessages(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'folio_order_items' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cafe_menu_items' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cafe_inventory' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ical_feeds' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'digital_accounts' }, () => scheduleLoadAll())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'automation_logs' }, (payload) => {
        const row = payload?.new;
        if (!row) return;
        setAutoLogs((prev) => (prev.some((x) => x.id === row.id) ? prev : [row, ...prev].slice(0, 80)));
        if (row.job_name === 'site_analytics' && /booking_submit|table_reservation|self_checkin|cafe_order/i.test(row.status || '')) {
          pushLiveNotification(`🌐 Web Sitesi Hareketi: ${row.status}`, JSON.stringify(row.details?.meta || {}).slice(0, 120), 'info');
        } else if (row.job_name === 'guest_feedback') {
          pushLiveNotification(`⭐ Misafir Geri Bildirimi (${row.status || ''})`, row.details?.note || '', 'alert');
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'table_reservations' }, (payload) => {
        const tb = payload?.new;
        if (tb) {
          setTableResLogs((prev) => [tb, ...prev].slice(0, 25));
          pushLiveNotification(`🌿 Arka Bahçe Masa Rezervasyonu`, `${tb.guest_name || 'Misafir'} (${tb.guest_count || 2} kişi • ${tb.reserved_date} ${tb.reserved_time})`, 'info');
        }
      })
      .subscribe();
    fetchChatMessages(false);
    const chatPoll = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchChatMessages(true);
    }, 30000);
    const slowSync = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      lastResumeSyncAt = Date.now();
      loadAll();
    }, 300000);
    const onResumeSync = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (Date.now() - lastResumeSyncAt < 15000) return;
      lastResumeSyncAt = Date.now();
      scheduleLoadAll();
      fetchChatMessages(true);
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onResumeSync);
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onResumeSync);
      window.addEventListener('online', onResumeSync);
    }
    return () => {
      if (rtTimer) clearTimeout(rtTimer);
      clearInterval(chatPoll);
      clearInterval(slowSync);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onResumeSync);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onResumeSync);
        window.removeEventListener('online', onResumeSync);
      }
      supabase.removeChannel(channel);
    };
  }, [session, staffSession, filterYear, filterMonth, viewScope]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (confirmAction) { setConfirmAction(null); return; }
      if (zoomedIdPhoto) { setZoomedIdPhoto(null); return; }
      if (editingGuestId) { setEditingGuestId(null); return; }
      if (showNewBookingForm) { setShowNewBookingForm(false); return; }
      if (selectedRoomModal) { setSelectedRoomModal(null); return; }
      if (activeKpiModal) { setActiveKpiModal(null); return; }
      if (showRemainingModal) { setShowRemainingModal(false); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmAction, zoomedIdPhoto, editingGuestId, showNewBookingForm, selectedRoomModal, activeKpiModal, showRemainingModal]);

  const getDeviceAuditInfo = async () => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isPhone = /iPhone|Android.*Mobile/i.test(ua);
    const isTablet = /iPad|Android(?!.*Mobile)/i.test(ua);
    const os = /iPhone|iPad/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : 'Diğer';
    const browser = /Edg/i.test(ua) ? 'Edge' : /Chrome/i.test(ua) ? 'Chrome' : /Safari/i.test(ua) ? 'Safari' : /Firefox/i.test(ua) ? 'Firefox' : 'Tarayıcı';
    const devLabel = `${isPhone ? '📱 Telefon' : isTablet ? '📲 Tablet' : '💻 Bilgisayar'} (${os} / ${browser})`;
    let netInfo = '';
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 1800);
      const r = await fetch('https://ipapi.co/json/', { signal: ctrl.signal });
      clearTimeout(tid);
      if (r.ok) {
        const j = await r.json();
        if (j?.ip) netInfo = ` • IP: ${j.ip}${j.city ? ` • 📍 ${j.city}, ${j.country_code || ''}` : ''}`;
      }
    } catch {}
    return `${devLabel}${netInfo}`;
  };

  const ACTION_PUSH_TITLES = {
    REZERVASYON_OLUSTUR: '🆕 Yeni Rezervasyon',
    REZERVASYON_DURUM: '🏨 Giriş / Çıkış / Durum',
    REZERVASYON_UZAT: '⏱️ Konaklama Uzatma',
    REZERVASYON_DUZELT: '✏️ Rezervasyon Güncellendi',
    ODA_DEGISTIR: '🔀 Oda Taşıma',
    ODA_TOPLU_TASI: '🔀 Toplu Oda Taşıma',
    KISI_ODA_TASI: '🔀 Kişi Oda Taşıma',
    ODA_BIRLESTIR: '🔗 Oda Birleştirme',
    ODA_BOSA_AL: '🟢 Oda Boşa Alındı',
    ODA_MUSAIT: '🟢 Oda Müsait Yapıldı',
    ASKIYA_AL: '👻 No-Show / Askıya Alındı',
    TAHSILAT: '💳 Tahsilat Alındı',
    ODA_TAHSILAT: '💳 Oda Tahsilatı',
    EKSTRA_TAHSILAT: '💳 Ekstra Tahsilat',
    ODA_EKSTRA: '➕ Oda Ekstrası',
    HOUSEKEEPING: '🧹 Temizlik / Oda Durumu',
    MUTFAK_KDS: '🍽️ Mutfak / Oda Servisi',
    BLOKAJ_KAPAT: '🔒 Oda Blokajı',
    BLOKAJ_KALDIR: '🔓 Blokaj Kaldırıldı',
  };

  const recordStaffAction = async (actionType, targetRef, details) => {
    const actorName = staffSession?.full_name || session?.user?.email || 'Yönetici';
    const actorCode = staffSession?.staff_code || 'ADMIN';
    const actorRole = effectiveRole || staffSession?.role || 'patron';
    const nowIso = new Date().toISOString();
    const niceTitle = ACTION_PUSH_TITLES[actionType] || `⚡ ${actionType}`;
    const fullTitle = `${niceTitle}${targetRef ? ` • ${targetRef}` : ''}`;
    const fullBody = `${details || ''} (${actorName})`.trim();
    setLiveEventFeed((prev) => [
      { id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, title: fullTitle, body: fullBody, tone: /IPTAL|ASKIYA|dirty/i.test(actionType + fullBody) ? 'alert' : 'info', at: nowIso },
      ...prev,
    ].slice(0, 50));
    setStaffLogs((prev) => [
      { id: `loc-${Date.now()}`, staff_code: actorCode, staff_name: actorName, action_type: actionType, target_ref: targetRef || null, details: details || null, created_at: nowIso },
      ...prev,
    ].slice(0, 60));
    sendBgWebPush(fullTitle, fullBody, `action-${String(actionType).toLowerCase()}`, ['patron', 'developer']);
    await supabase.rpc('log_staff_action', {
      p_staff_id: staffSession?.id || null,
      p_staff_code: actorCode,
      p_staff_name: actorName,
      p_staff_role: actorRole,
      p_action_type: actionType,
      p_target_ref: targetRef || null,
      p_details: details || null,
    });
  };

  const translateAuthError = (msg) => {
    const low = String(msg || '').toLowerCase();
    if (low.includes('invalid login credentials')) return 'Hatalı e-posta adresi veya şifre.';
    if (low.includes('email not confirmed')) return 'E-posta adresi henüz doğrulanmamış.';
    if (low.includes('too many requests')) return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.';
    if (low.includes('failed to fetch') || low.includes('network')) return 'Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin.';
    return msg || 'Giriş yapılamadı. Bilgilerinizi kontrol edin.';
  };

  const fetchChatMessages = async (allowNotify = false) => {
    try {
      let rows = [];
      if (session) {
        const { data, error } = await supabase.from('staff_messages').select('*').order('created_at', { ascending: false }).limit(80);
        if (error) return;
        rows = data || [];
      } else {
        const activePin = staffPinRef.current || staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ms_staff_pin') || '' : '');
        if (!staffSession || !activePin) return;
        const { data, error } = await supabase.rpc('list_staff_messages', {
          p_staff_code: staffSession.staff_code,
          p_pin_code: activePin,
        });
        if (error) return;
        rows = data || [];
      }
      const ordered = [...rows].reverse();
      const newest = ordered[ordered.length - 1];
      const myCode = (staffSession?.staff_code || 'ADMIN').toUpperCase();
      const myRole = staffSession?.role || roleView || 'patron';
      if (allowNotify && newest && lastChatMsgIdRef.current && newest.id !== lastChatMsgIdRef.current) {
        const fromMe = String(newest.sender_code || '').toUpperCase() === myCode;
        const isForMe =
          (newest.target_type === 'department' && (newest.target_dept === 'all' || newest.target_dept === myRole)) ||
          (newest.target_type === 'direct' && String(newest.target_staff_code || '').toUpperCase() === myCode);
        if (!fromMe && isForMe) {
          setChatUnread((u) => u + 1);
          try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.16);
          } catch {}
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            void sendPhonePush(`💬 ${newest.sender_name} (${newest.sender_code})`, newest.message);
          }
        }
      }
      if (newest) lastChatMsgIdRef.current = newest.id;
      setChatMessages(ordered);
    } catch {}
  };

  const sendChatMessage = async (e) => {
    e.preventDefault();
    const txt = chatInput.trim();
    if (!txt) return;
    setChatError('');
    if (chatMode === 'direct' && !chatTargetStaff) {
      setChatError('Lütfen mesaj göndereceğiniz Personel ID seçin.');
      return;
    }
    const activePin = staffPinRef.current || staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ms_staff_pin') || '' : '');
    if (session) {
      const { error } = await supabase.from('staff_messages').insert({
        sender_code: 'ADMIN',
        sender_name: session.user.email || 'Yönetici',
        sender_role: roleView || 'patron',
        target_type: chatMode,
        target_dept: chatMode === 'department' ? chatTargetDept : null,
        target_staff_code: chatMode === 'direct' ? chatTargetStaff : null,
        message: txt,
      });
      if (error) { setChatError(error.message); return; }
    } else if (staffSession && activePin) {
      const { data, error } = await supabase.rpc('send_staff_message', {
        p_staff_code: staffSession.staff_code,
        p_pin_code: activePin,
        p_target_type: chatMode,
        p_target_dept: chatMode === 'department' ? chatTargetDept : null,
        p_target_staff_code: chatMode === 'direct' ? chatTargetStaff : null,
        p_message: txt,
      });
      if (error || data?.ok === false) { setChatError(error?.message || data?.error || 'Gönderilemedi'); return; }
    }
    setChatInput('');
    await fetchChatMessages(false);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    const { data, error } = await supabase.auth.signInWithPassword({ email: authEmail, password: authPass });
    if (error) { setAuthError(translateAuthError(error.message)); return; }
    if (data?.user) {
      staffPinRef.current = '';
      try {
        sessionStorage.removeItem('ms_staff_pin');
        sessionStorage.removeItem('ms_staff_session');
      } catch {}
      setStaffSession(null);
      setStaffPin('');
      setRoleView('patron');
      supabase.rpc('log_staff_action', {
        p_staff_id: null,
        p_staff_code: 'ADMIN',
        p_staff_name: data.user.email || 'Yönetici',
        p_staff_role: 'patron',
        p_action_type: 'PERSONEL_GIRIS',
        p_target_ref: 'YÖNETİM PANELİ',
        p_details: `E-posta ile giriş (${new Date().toLocaleString('tr-TR')})`,
      }).catch(() => {});
    }
  };

  const handleCreateReservation = async (e) => {
    e.preventDefault();
    setStatusMsg('');
    const total = Number(newRes.guest_paid_total || 0);
    const comm = Number(newRes.platform_commission || 0);
    const paid = Number(newRes.paid_amount || 0);
    const totalPeople = Math.max(1, Number(newRes.adults || 0) + Number(newRes.children || 0) + Number(newRes.infants || 0) || Number(newRes.guest_count || 1));
    const groupMeta = `${newRes.adults || 1} Yetişkin, ${newRes.children || 0} Çocuk, ${newRes.infants || 0} Bebek • ${newRes.male_count || 0} Erkek / ${newRes.female_count || 0} Kadın`;
    const fullNotes = [newRes.notes, groupMeta, newRes.other_guests ? `Diğer Kişiler: ${newRes.other_guests}` : ''].filter(Boolean).join(' | ');
    const targetRoomId = Number(newRes.room_id || rooms[0]?.id || 1);
    const ciDate = newRes.check_in || todayStr;
    const coDate = newRes.check_out && newRes.check_out > ciDate ? newRes.check_out : toLocalDateStr(new Date(new Date(`${ciDate}T12:00:00`).getTime() + 86400000));
    const code = `MS-${ciDate.replace(/-/g, '')}-R${targetRoomId}-${Math.floor(100 + Math.random() * 899)}`;
    const structuredGuests = newResGuests.filter((g) => (g.first_name || g.last_name || '').trim());
    const guestRowsPayload = structuredGuests.length > 0
      ? structuredGuests.map((g, idx) => ({
          is_primary_guest: idx === 0,
          first_name: g.first_name.trim() || newRes.guest_name.split(' ')[0] || 'Misafir',
          last_name: g.last_name.trim() || null,
          full_name: `${g.first_name} ${g.last_name}`.trim(),
          id_type: g.id_type || 'TC_KIMLIK',
          id_number: g.id_number?.trim() || null,
          nationality: g.nationality?.trim().toUpperCase() || 'TÜRKİYE',
          birth_date: g.birth_date || null,
          phone: g.phone?.trim() || newRes.phone || null,
          gender: g.gender || 'belirtilmedi',
          id_document_path: g.id_document_path || null,
        }))
      : (newRes.guest_name ? [
          {
            is_primary_guest: true,
            first_name: newRes.guest_name.split(' ')[0],
            last_name: newRes.guest_name.split(' ').slice(1).join(' ') || null,
            full_name: newRes.guest_name,
            phone: newRes.phone || null,
          },
          ...String(newRes.other_guests || '')
            .split(',')
            .map((n) => n.trim())
            .filter(Boolean)
            .map((fullName) => ({
              is_primary_guest: false,
              first_name: fullName.split(' ')[0],
              last_name: fullName.split(' ').slice(1).join(' ') || null,
              full_name: fullName,
            })),
        ] : []);

    const mBase = collectorToLedgerMethod(newRes.payment_collector);
    const pRes = await portalExec('create_reservation', {
      reservation_code: code,
      room_id: targetRoomId,
      check_in: ciDate,
      check_out: coDate,
      channel: newRes.channel || 'direct',
      guest_count: totalPeople,
      guest_paid_total: total,
      currency: newRes.currency || 'TRY',
      platform_commission: comm,
      paid_amount: paid,
      payment_collector: newRes.payment_collector || 'hotel_cash',
      payment_method: `${mBase} [${newRes.currency || 'TRY'}]`,
      payment_date: newRes.payment_date || todayStr,
      payment_breakdown: {
        adults: Number(newRes.adults || 1),
        children: Number(newRes.children || 0),
        infants: Number(newRes.infants || 0),
        male: Number(newRes.male_count || 0),
        female: Number(newRes.female_count || 0),
        payment_date: paid > 0 ? (newRes.payment_date || todayStr) : null,
      },
      status: newRes.initial_status || 'confirmed',
      notes: fullNotes,
      guests: guestRowsPayload,
    });

    if (pRes) {
      if (pRes.error) {
        setStatusMsg(`Rezervasyon kaydedilemedi: ${pRes.error.message}`);
        return;
      }
      setStatusMsg(`Rezervasyon kaydedildi: ${pRes.data?.reservation_code || code}`);
      setShowNewBookingForm(false);
      setNewResGuests([{ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', nationality: 'TÜRKİYE', birth_date: '', phone: '', gender: 'belirtilmedi', id_document_path: '' }]);
      loadAll();
      return;
    }

    const { data, error } = await supabase
      .from('reservations')
      .insert({
        reservation_code: code,
        room_id: targetRoomId,
        check_in: ciDate,
        check_out: coDate,
        channel: newRes.channel || 'direct',
        guest_count: totalPeople,
        guest_paid_total: total,
        currency: newRes.currency || 'TRY',
        platform_commission: comm,
        net_payout_to_hotel: Math.max(0, total - comm),
        paid_amount: paid,
        payment_status: paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
        payment_collector: newRes.payment_collector || 'hotel_cash',
        payment_breakdown: {
          adults: Number(newRes.adults || 1),
          children: Number(newRes.children || 0),
          infants: Number(newRes.infants || 0),
          male: Number(newRes.male_count || 0),
          female: Number(newRes.female_count || 0),
          payment_date: paid > 0 ? (newRes.payment_date || todayStr) : null,
        },
        status: newRes.initial_status || 'confirmed',
        notes: fullNotes,
      })
      .select()
      .single();

    if (error) {
      setStatusMsg(`Rezervasyon kaydedilemedi: ${error.message}`);
      return;
    }
    if (data && guestRowsPayload.length > 0) {
      await supabase.from('reservation_guests').insert(
        guestRowsPayload.map((g) => ({ ...g, reservation_id: data.id }))
      );
    }
    if (data && paid > 0) {
      await supabase.from('finance_ledger').insert({
        entry_date: newRes.payment_date || new Date().toISOString().slice(0, 10),
        entry_type: 'gelir',
        category: 'konaklama',
        payment_method: `${mBase} [${newRes.currency || 'TRY'}]`,
        amount: paid,
        description: `Oda ${newRes.room_id} Rezervasyon Peşinatı (${code})`,
      });
    }
    setStatusMsg(`Rezervasyon kaydedildi: ${code}`);
    setShowNewBookingForm(false);
    setNewResGuests([{ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', nationality: 'TÜRKİYE', birth_date: '', phone: '', gender: 'belirtilmedi', id_document_path: '' }]);
    await recordStaffAction('REZERVASYON_OLUSTUR', code, `Oda ${newRes.room_id} • ${newRes.guest_name}`);
    loadAll();
  };

  const portalExec = async (action, payload) => {
    const activePin = staffPinRef.current || staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ms_staff_pin') || '' : '');
    if (session || !staffSession || !activePin) return null;
    const { data, error } = await supabase.rpc('portal_perform_action', {
      p_staff_code: staffSession.staff_code,
      p_pin_code: activePin,
      p_action: action,
      p_payload: payload,
    });
    if (error) return { error };
    if (data && data.ok === false) return { error: { message: data.error || 'Yetkisiz işlem' } };
    const pTitleMap = {
      add_extra: '➕ Odaya Ekstra Eklendi',
      update_res_details: '✏️ Rezervasyon / Oda Güncellendi',
      res_status: '🏨 Giriş / Çıkış / Durum',
      collect_payment: '💳 Tahsilat Alındı',
      ledger_add: '📒 Kasa Hareketi',
      hk_status: '🧹 Oda Temizlik Durumu',
      order_status: '🍽️ Mutfak / Sipariş',
    };
    const actor = staffSession?.full_name || staffSession?.staff_code || 'Personel';
    const pTitle = pTitleMap[action] || `⚡ ${action}`;
    const pBody = [payload?.label, payload?.description, payload?.status, payload?.room_id ? `Oda ${payload.room_id}` : '', payload?.amount ? `₺${payload.amount}` : '', `(${actor})`].filter(Boolean).join(' • ');
    sendBgWebPush(pTitle, pBody || `${action} (${actor})`, `portal-${action}`, ['patron', 'developer']);
    return { data };
  };

  const updateHkStatus = async (roomId, status, noteText = '') => {
    const rmObj = rooms.find((x) => Number(x.id) === Number(roomId));
    const rmNo = rmObj?.room_number || roomId;
    const prevHk = rmObj?.housekeeping_status;
    setRooms((prev) => prev.map((rm) => (Number(rm.id) === Number(roomId) ? { ...rm, housekeeping_status: status } : rm)));
    setStatusMsg(`Oda ${rmNo} durumu güncellendi: ${status === 'clean' ? 'Temiz & Hazır ✓' : status === 'dirty' ? 'Temizlik Bekliyor' : status === 'inspecting' ? '🛎️ Oda İsteği Gönderildi' : '🔧 Bakımda'}`);
    sendBgWebPush(
      `🧹 Oda ${rmNo} Temizlik`,
      `Durum: ${status === 'clean' ? 'Temiz & Hazır ✓' : status === 'dirty' ? 'Temizlik Bekliyor' : status}`,
      `hk-${roomId}`,
      status === 'clean' ? ['patron', 'developer', 'reception'] : ['patron', 'developer', 'reception', 'housekeeping']
    );
    const pRes = await portalExec('hk_status', { room_id: Number(roomId), status, note: noteText || undefined });
    if (pRes) {
      if (pRes.error) {
        if (prevHk) setRooms((prev) => prev.map((rm) => (Number(rm.id) === Number(roomId) ? { ...rm, housekeeping_status: prevHk } : rm)));
        setStatusMsg(`Temizlik güncelleme hatası: ${pRes.error.message}`);
        return;
      }
    } else {
      const { error } = await supabase.from('rooms').update({ housekeeping_status: status, updated_at: new Date().toISOString(), last_cleaned_at: status === 'clean' ? new Date().toISOString() : undefined }).eq('id', Number(roomId));
      if (error) {
        if (prevHk) setRooms((prev) => prev.map((rm) => (Number(rm.id) === Number(roomId) ? { ...rm, housekeeping_status: prevHk } : rm)));
        setStatusMsg(`Temizlik güncelleme hatası: ${error.message}`);
        return;
      }
      await supabase.from('housekeeping_logs').insert({
        room_id: Number(roomId),
        status,
        staff_name: staffSession?.full_name || session?.user?.email || 'Temizlik Ekibi',
        note: noteText || null,
      });
      await recordStaffAction('HOUSEKEEPING', `Oda ${rmNo}`, `Durum: ${status}${noteText ? ` • ${noteText}` : ''}`);
    }
    void loadAll();
  };

  // Temizlik ekibi odayı temizleyip 'Temiz' işaretlemeyi unutursa 90 dk sonra nazik bildirim hatırlatıcısı (09:00 - 20:00)
  useEffect(() => {
    if (!rooms || rooms.length === 0) return;
    const checkDirtyReminders = () => {
      const now = new Date();
      const hr = now.getHours();
      if (hr < 9 || hr >= 20) return;
      const nowMs = now.getTime();
      rooms.forEach((rm) => {
        // rooms.updated_at DB'de güncellenmiyor (hep oda oluşturma tarihi) → "7000 dk" gibi yanlış süreler çıkıyordu.
        // Kirli başlangıcı: bu cihazın odayı ilk kirli gördüğü an (en geç), son temizlik ve son güncelleme ile birlikte en yenisi.
        const seenKey = `ms_hk_dirty_seen_${rm.id}`;
        if (rm.housekeeping_status !== 'dirty') {
          try { localStorage.removeItem(seenKey); } catch {}
          return;
        }
        let firstSeen = 0;
        try { firstSeen = Number(localStorage.getItem(seenKey) || 0); } catch {}
        if (!firstSeen) {
          firstSeen = nowMs;
          try { localStorage.setItem(seenKey, String(nowMs)); } catch {}
        }
        const refTs = Math.max(
          firstSeen,
          new Date(rm.updated_at || 0).getTime() || 0,
          new Date(rm.last_cleaned_at || 0).getTime() || 0,
        );
        if (!refTs || nowMs - refTs < 90 * 60000) return;
        const lsKey = `ms_hk_rem_${rm.id}`;
        let lastSent = 0;
        try { lastSent = Number(localStorage.getItem(lsKey) || 0); } catch {}
        if (nowMs - lastSent < 120 * 60000) return;
        try { localStorage.setItem(lsKey, String(nowMs)); } catch {}
        const mins = Math.round((nowMs - refTs) / 60000);
        sendBgWebPush(
          `🧹 Hatırlatma: Oda ${rm.room_number} Temiz İşaretlendi mi?`,
          `Oda ${rm.room_number} yaklaşık ${mins} dk'dır "Temizlik Bekliyor" görünüyor. Temizlediyseniz panelden "Temiz ✓" butonuna basmayı unutmayın.`,
          `hk-rem-${rm.id}`,
          ['housekeeping', 'reception']
        );
      });
    };
    const t = setInterval(checkDirtyReminders, 15 * 60000);
    const t0 = setTimeout(checkDirtyReminders, 12000);
    return () => { clearInterval(t); clearTimeout(t0); };
  }, [rooms]);

  const advanceOrder = async (orderId, nextStatus) => {
    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)));
    sendBgWebPush(`🍽️ Mutfak / Oda Servisi`, `Sipariş #${String(orderId).slice(0, 6)} → ${nextStatus}`, `ord-${orderId}`, ['patron', 'developer', 'reception', 'kitchen']);
    const pRes = await portalExec('order_status', { order_id: orderId, status: nextStatus });
    if (pRes) {
      if (pRes.error) { setStatusMsg(`Sipariş güncelleme hatası: ${pRes.error.message}`); void loadAll(); return; }
    } else {
      const { error } = await supabase.from('folio_orders').update({ status: nextStatus }).eq('id', orderId);
      if (error) { setStatusMsg(`Sipariş güncelleme hatası: ${error.message}`); void loadAll(); return; }
      await recordStaffAction('MUTFAK_KDS', orderId, `Sipariş: ${nextStatus}`);
    }
    void loadAll();
  };

  const updateReservationStatus = async (resRow, nextStatus, forceUnpaidCheckout = false, markClean = false) => {
    const nowLocal = new Date();
    const todayLocal = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
    const roomNum = resRow.rooms?.room_number || resRow.room_id;

    // Giriş esnasında oda temizlik/bakım uyarısı
    const targetRm = rooms.find((x) => x.id === resRow.room_id);
    if (nextStatus === 'checked_in' && !forceUnpaidCheckout && targetRm && targetRm.housekeeping_status !== 'clean') {
      setConfirmAction({
        title: `🧹 Temizlik Uyarısı — Oda ${roomNum}`,
        message: `Oda ${roomNum} şu an "${targetRm.housekeeping_status === 'dirty' ? 'TEMİZLİK BEKLİYOR (KİRLİ)' : 'BAKIMDA'}" görünüyor!`,
        details: `Temizlik henüz tamamlanmadı. Yine de misafiri odaya almak istiyor musunuz?`,
        confirmLabel: '🧹 Yine de Giriş Ver',
        tone: 'amber',
        onConfirm: () => updateReservationStatus(resRow, 'checked_in', true),
      });
      return;
    }

    // Çıkış esnasında ödenmemiş bakiye kontrolü
    if (nextStatus === 'checked_out' && !forceUnpaidCheckout && Number(resRow.remaining_balance || 0) > 0) {
      const sym = currencySymbol(resRow.currency);
      setConfirmAction({
        title: `💳 Kalan Bakiye Uyarısı (Oda ${roomNum})`,
        message: `Oda ${roomNum} çıkış yapıyor ancak ${sym}${Number(resRow.remaining_balance).toLocaleString('tr-TR')} bakiye henüz tahsil edilmedi!`,
        details: `Tahsil edip kasaya işleyerek güvenli çıkış vermek ister misiniz?`,
        confirmLabel: `💳 ${sym}${resRow.remaining_balance} Tahsil Et & Çıkış Ver`,
        tone: 'amber',
        onConfirm: async () => {
          await collectReservationBalance(resRow);
          await updateReservationStatus({ ...resRow, remaining_balance: 0 }, 'checked_out', true);
        },
      });
      return;
    }

    const patch = { status: nextStatus };
    // A1: Erken çıkışta kalan gelecek günleri takvimde boşa düşür ve gerçek çıkış saatini kaydet
    if (nextStatus === 'checked_out') {
      patch.check_out_time = `${String(nowLocal.getHours()).padStart(2, '0')}:${String(nowLocal.getMinutes()).padStart(2, '0')}`;
      if (resRow.check_out > todayLocal) {
        patch.payment_breakdown = {
          ...(resRow.payment_breakdown || {}),
          early_checkout: true,
          original_check_out: resRow.payment_breakdown?.original_check_out || resRow.check_out,
          actual_check_out_date: todayLocal,
        };
        // Aynı gün giriş-çıkışta (saatlik/kısa konaklama) check_out = check_in olur ve DB'nin
        // chk_valid_dates kuralı (check_out > check_in) reddeder. O durumda tarih korunur; çıkmış kayıt
        // zaten çakışma kuralına takılmadığı için oda yine satılabilir.
        if (todayLocal > resRow.check_in) {
          patch.check_out = todayLocal;
        }
      }
    }
    // Anlık iyimser güncelleme (tık tık gecikmesiz)
    setReservations((prev) => prev.map((row) => (row.id === resRow.id ? { ...row, ...patch } : row)));
    if (nextStatus === 'checked_out' && resRow.room_id) {
      setRooms((prev) => prev.map((rm) => (Number(rm.id) === Number(resRow.room_id) ? { ...rm, housekeeping_status: markClean ? 'clean' : 'dirty' } : rm)));
    }
    setStatusMsg(`Oda ${roomNum} (${resRow.reservation_code}) durumu: ${nextStatus}`);
    if (nextStatus === 'checked_in' || nextStatus === 'checked_out') {
      const gLabel = (resRow.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(', ') || resRow.reservation_code;
      sendBgWebPush(
        nextStatus === 'checked_in' ? `🛎️ Oda ${roomNum} Giriş (Check-in)` : `🚪 Oda ${roomNum} Çıkış (Check-out)`,
        `${gLabel} • ${resRow.reservation_code}`,
        `res-${resRow.id}`,
        nextStatus === 'checked_out' ? ['patron', 'developer', 'reception', 'housekeeping'] : ['patron', 'developer', 'reception']
      );
    }
    const pRes = await portalExec('res_status', {
      reservation_id: resRow.id,
      status: nextStatus,
      check_out: patch.check_out || null,
      check_out_time: patch.check_out_time || null,
      mark_clean: markClean,
    });
    if (pRes && patch.payment_breakdown) {
      await portalExec('update_res_details', { reservation_id: resRow.id, payment_breakdown: patch.payment_breakdown });
    }
    if (pRes) {
      if (pRes.error) { setStatusMsg(`Durum güncelleme hatası: ${pRes.error.message}`); void loadAll(); return; }
    } else {
      const { error } = await supabase.from('reservations').update(patch).eq('id', resRow.id);
      if (error) { setStatusMsg(`Durum güncelleme hatası: ${error.message}`); void loadAll(); return; }
      if (nextStatus === 'checked_out' && resRow.room_id) {
        await supabase.from('rooms').update({
          housekeeping_status: markClean ? 'clean' : 'dirty',
          updated_at: nowLocal.toISOString(),
          ...(markClean ? { last_cleaned_at: nowLocal.toISOString() } : {}),
        }).eq('id', resRow.room_id);
      }
      // Çıkış sonrası tüm misafir verileri, portreler ve kimlik kayıtları otel portföyü için eksiksiz korunur.
      await recordStaffAction('REZERVASYON_DURUM', resRow.reservation_code, `Yeni durum: ${nextStatus}${patch.check_out ? ` (Erken çıkış: ${patch.check_out})` : ''}`);
    }
    void loadAll();

    const resGuests = resRow.reservation_guests || guests.filter((g) => g.reservation_id === resRow.id);
    if (nextStatus === 'checked_in') {
      const missingCount = resGuests.filter((g) => !g.id_number).length;
      const remBal = Number(resRow.remaining_balance || 0);
      const sym = currencySymbol(resRow.currency);
      setConfirmAction({
        title: `🪪 Adım Adım Giriş Kontrolü — KBS & Ödeme (Oda ${roomNum})`,
        message: `Oda ${roomNum} girişi kaydedildi. Lütfen aşağıdaki 2 adımı kontrol edin (acilse "Vazgeç / Kapat" ile şimdilik atlayabilirsiniz; üstteki Akıllı Hatırlatıcı size tekrar hatırlatacaktır):`,
        details: `${missingCount > 0 ? `1) ⚠️ ${missingCount} misafirin kimlik numarası eksik — Oda Detayı'ndan kamera ile tarayın.` : `1) ✅ ${resGuests.length} misafirin kimlik verisi hazır (KBS bildirimi bekliyor).`}${remBal > 0 ? `\n2) 💰 Ödeme Uyarısı: ${sym}${remBal.toLocaleString('tr-TR')} henüz tahsil edilmedi.` : '\n2) ✅ Ödeme durumu tamam.'}`,
        confirmLabel: '📥 KBS Bildirimi İçin Excel İndir',
        tone: 'amber',
        onConfirm: () => exportKbsCsv(resGuests.map((g) => ({ ...g, reservations: resRow })), `oda-${roomNum}`),
      });
    } else if (nextStatus === 'checked_out') {
      setConfirmAction({
        title: `🚪 Çıkış Yapıldı — KBS Çıkış Hatırlatması (Oda ${roomNum})`,
        message: `Oda ${roomNum} çıkış (Check-out) yapıldı ve oda temizliğe alındı. Emniyet KBS sisteminden de çıkış bildirimini yapmayı unutmayın!`,
        details: `${resGuests.map((g) => g.full_name).join(', ') || resRow.reservation_code}`,
        confirmLabel: 'KBS Çıkışı Tamam / Sekmeye Git',
        tone: 'rose',
        onConfirm: () => setActiveTab('kbs'),
      });
    }
  };

  const [histFixRoomMap, setHistFixRoomMap] = useState({});

  const parseSmartCommandLocally = (rawText, baseToday) => {
    const txt = String(rawText || '').trim();
    const low = txt.toLowerCase();
    const nextDayStr = (dStr, days = 1) => toLocalDateStr(new Date(new Date(`${dStr}T12:00:00`).getTime() + days * 86400000));

    // Oda numarası yakala
    const roomMatches = [...txt.matchAll(/(?:oda\s*(\d{1,2})|(\d{1,2})\s*(?:numara(?:ya|da|dan)?|nolu|no\b))/gi)]
      .map((m) => Number(m[1] || m[2]))
      .filter((n) => n >= 1 && n <= 10);
    const roomNum = roomMatches[0] || null;
    const targetRoomNum = roomMatches[1] || null;

    // Kimlik bloklarını ayır (1. ve 2. kimlik destekli)
    const idBlocks = txt.split(/(?=(?:\d+\.\s*Kimlik|Belge\s*Türü\s*:|T\.?C\.?\s*Kimlik\s*No\s*:))/i).filter((b) => /(?:Kimlik\s*No|Adı\s*:|Soyadı\s*:)/i.test(b));
    const mergedBlocks = [];
    for (const b of idBlocks) {
      if (mergedBlocks.length && !/Adı\s*:/i.test(b) && !/Kimlik\s*No/i.test(mergedBlocks[mergedBlocks.length - 1])) {
        mergedBlocks[mergedBlocks.length - 1] += ' ' + b;
      } else if (mergedBlocks.length && /T\.?C\.?\s*Kimlik\s*No/i.test(b) && !/T\.?C\.?\s*Kimlik\s*No/i.test(mergedBlocks[mergedBlocks.length - 1])) {
        mergedBlocks[mergedBlocks.length - 1] += ' ' + b;
      } else {
        mergedBlocks.push(b);
      }
    }

    const parsedGuests = mergedBlocks.map((blk) => {
      const tc = blk.match(/Kimlik\s*No\s*[:\s]*(\d{11})/i)?.[1] || blk.match(/\b([1-9]\d{10})\b/)?.[1] || null;
      const first = blk.match(/Adı\s*[:\s]*([A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)(?=(?:Soyadı|Uyruk|Doğum|Cinsiyet|Son\s*Geçerlilik|$))/i)?.[1]?.trim() || '';
      const last = blk.match(/Soyadı\s*[:\s]*([A-ZÇĞİÖŞÜa-zçğıöşü\s]+?)(?=(?:Uyruk|Doğum|Cinsiyet|Son\s*Geçerlilik|$))/i)?.[1]?.trim() || '';
      const dobRaw = blk.match(/Doğum\s*Tarihi\s*[:\s]*(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1] || '';
      const birthDate = dobRaw.includes('.') ? dobRaw.split('.').reverse().join('-') : (dobRaw || null);
      const gender = /Kadın|K\s*\/\s*F/i.test(blk) ? 'kadin' : /Erkek|E\s*\/\s*M/i.test(blk) ? 'erkek' : 'belirtilmedi';
      const nat = /Türkiye|T\.C\.|TUR/i.test(blk) ? 'TR' : (blk.match(/Uyruk\s*[:\s]*([A-Za-zÇĞİÖŞÜçğıöşü\s]+?)(?=(?:Doğum|Cinsiyet|$))/i)?.[1]?.trim() || 'TR');
      const phone = blk.match(/(?:Tel(?:efon)?\s*[:\s]*|\b)(0?5\d{9})\b/i)?.[1] || null;
      return {
        full_name: `${first} ${last}`.trim() || 'Misafir',
        id_type: 'TC_KIMLIK',
        id_number: tc,
        birth_date: birthDate,
        nationality: nat,
        gender,
        phone,
      };
    }).filter((g) => g.id_number || g.full_name !== 'Misafir');

    // Tutar, gün & ödeme
    const daysMatch = txt.match(/(\d+)\s*(?:gün|gece)/i);
    const extend_days = daysMatch ? Math.max(1, Math.min(60, Number(daysMatch[1]))) : 1;
    const amtMatch = txt.match(/(\d[\d.,]*)\s*(?:tl|₺|eur|€|usd|\$)/i);
    const rawAmt = amtMatch ? Number(amtMatch[1].replace(/[.,]/g, '')) : 0;
    const isPerNight = /günlük|gecelik|gecesi|günü/i.test(low);
    const isExtendIntent = /uzat|daha\s*kalacak|kalmaya\s*devam/i.test(low);
    const amount = rawAmt > 0 ? (isPerNight || isExtendIntent && isPerNight ? rawAmt * extend_days : rawAmt) : 0;
    const currency = /eur|€/i.test(amtMatch?.[0] || '') ? 'EUR' : /usd|\$/i.test(amtMatch?.[0] || '') ? 'USD' : 'TRY';
    const payment_method = /iban|havale/i.test(low)
      ? (/nurcan|şahıs|sahis/i.test(low) ? 'IBAN (Nurcan)' : /gulex|şirket|sirket/i.test(low) ? 'IBAN (Gulex Şirket)' : 'IBAN (Gulex Şirket)')
      : /kart|pos/i.test(low)
      ? 'POS'
      : /nakit/i.test(low)
      ? 'Nakit'
      : 'Ödenmedi';
    // Ödeme SADECE açıkça tahsilat ifadesi geçerse alınmış sayılır (aksi halde sadece borç/toplam olarak işlenir)
    const paid = amount > 0 && /ödendi|alındı|peşin|ödedi|çekildi|tahsil\s*edildi/i.test(low);
    const is_short_stay = /kısa|saatlik/i.test(low);
    let times = [...txt.matchAll(/(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?=[^\d]|$)/g)].map((m) => `${m[1].padStart(2, '0')}:${m[2]}`);
    if (times.length === 0) {
      const natTimes = [...low.matchAll(/(sabah|öğlen|oglen|akşam|aksam|gece|saat)\s*(\d{1,2})(?!\d|[:.])/g)];
      times = natTimes
        .map((m) => {
          const per = m[1];
          let hr = Number(m[2]);
          if (hr > 23) return null;
          if ((per === 'akşam' || per === 'aksam' || per === 'gece') && hr >= 1 && hr <= 11) hr += 12;
          else if (per === 'saat' && hr >= 1 && hr <= 7) hr += 12;
          return `${String(hr).padStart(2, '0')}:00`;
        })
        .filter(Boolean);
    }
    if (parsedGuests.length === 0) {
      const nameAdina = txt.match(/([A-ZÇĞİÖŞÜa-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜa-zçğıöşü]+)?)\s+(?:bey|hanım|hanim|adına|adina)/i)?.[1]?.trim();
      if (nameAdina && !/oda|numara|gün|gece|saat|nakit|kart|iban/i.test(nameAdina)) {
        parsedGuests.push({
          full_name: nameAdina.toLocaleUpperCase('tr-TR'),
          id_type: 'TC_KIMLIK',
          id_number: null,
          birth_date: null,
          nationality: 'TR',
          gender: 'belirtilmedi',
          phone: null,
        });
      }
    }

    let action = 'new_booking';
    if (/taşı/i.test(low) && roomNum && targetRoomNum) action = 'move_room';
    else if (isExtendIntent) action = 'extend_stay';
    else if (/satışa\s*kapat|bloke\s*et/i.test(low)) action = 'block_room';
    else if (/havlu|yastık|çarşaf|temizlik|sabun|buklet/i.test(low) && !/çıktı|çıkış/i.test(low)) action = 'hk_request';
    else if (/çıktı|çıkış\s*yap|çıkış\s*ver/i.test(low)) action = 'checkout';
    else if (parsedGuests.length === 0 && amount === 0 && /geldi|giriş/i.test(low)) action = 'checkin';

    const summaryMap = {
      extend_stay: `Oda ${roomNum || '?'} +${extend_days} gün uzatma${amount > 0 ? ` (+₺${amount.toLocaleString('tr-TR')}${paid ? ' Ödendi' : ' Borç'})` : ''}`,
      checkout: `Oda ${roomNum || '?'} çıkış işlemi`,
      checkin: `Oda ${roomNum || '?'} giriş işlemi`,
      hk_request: `Oda ${roomNum || '?'} temizlik / oda isteği`,
      block_room: `Oda ${roomNum || '?'} satışa kapatma`,
      move_room: `Oda ${roomNum || '?'} → Oda ${targetRoomNum || '?'} taşıma`,
      new_booking: `Oda ${roomNum || '?'} için ${parsedGuests.length ? `${parsedGuests.map((g) => g.full_name).join(' & ')}` : 'yeni kayıt'}`,
    };

    return {
      action,
      summary_tr: summaryMap[action],
      room_number: roomNum,
      target_room_number: targetRoomNum,
      extend_days,
      check_in: baseToday,
      check_out: is_short_stay ? baseToday : nextDayStr(baseToday, isExtendIntent ? extend_days : 1),
      check_in_time: times[0] || null,
      check_out_time: times[1] || null,
      is_short_stay,
      status: /rezerve|rezervasyon|gelecek|girecek|yarın|alınacak/i.test(low) && !/geldi|girdi|giriş\s*yaptı|odada/i.test(low) ? 'confirmed' : 'checked_in',
      amount,
      currency,
      paid,
      payment_method,
      channel: /airbnb/i.test(low) ? 'airbnb' : /expedia/i.test(low) ? 'expedia' : /whatsapp/i.test(low) ? 'whatsapp' : 'direct',
      note: txt.slice(0, 140),
      block_days: 1,
      guests: parsedGuests,
    };
  };

  const analyzeWithModaAi = async () => {
    const raw = modaAiText.trim();
    if (!raw) return;
    setModaAiLoading(true);
    setModaAiError('');
    setModaAiPreview(null);
    try {
      const resp = await fetch('https://moda-suite-kadikoy.vercel.app/api/ai-parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: raw, mode: 'smart_checkin', today: todayStr }),
      });
      const json = await resp.json().catch(() => null);
      if (resp.ok && json?.parsed && json.parsed.action) {
        setModaAiPreview(json.parsed);
        return;
      }
      // 0 sermaye / ücretsiz yerel akıllı ayrıştırıcı (AI Gateway kredi kartı doğrulaması yoksa devreye girer)
      setModaAiPreview(parseSmartCommandLocally(raw, todayStr));
    } catch {
      setModaAiPreview(parseSmartCommandLocally(raw, todayStr));
    } finally {
      setModaAiLoading(false);
    }
  };

  const upsertGuestsForRes = async (resObj, gList) => {
    const curGuests = resObj.reservation_guests?.length ? resObj.reservation_guests : guests.filter((g) => g.reservation_id === resObj.id);
    for (let idx = 0; idx < gList.length; idx++) {
      const g = gList[idx];
      const prev = curGuests[idx];
      const gPayload = {
        first_name: (g.full_name || prev?.full_name || 'Misafir').split(' ')[0],
        last_name: (g.full_name || prev?.full_name || '').split(' ').slice(1).join(' ') || null,
        full_name: g.full_name || prev?.full_name || 'Misafir',
        id_type: g.id_type || prev?.id_type || 'TC_KIMLIK',
        id_number: g.id_number || prev?.id_number || null,
        birth_date: g.birth_date || prev?.birth_date || null,
        nationality: g.nationality || prev?.nationality || 'TR',
        gender: (g.gender && g.gender !== 'belirtilmedi') ? g.gender : (prev?.gender || 'belirtilmedi'),
        phone: g.phone || prev?.phone || null,
      };
      if (prev) {
        const uG = await portalExec('update_guest', { guest_id: prev.id, ...gPayload });
        if (!uG) await supabase.from('reservation_guests').update(gPayload).eq('id', prev.id);
      } else {
        const aG = await portalExec('add_guest', { reservation_id: resObj.id, is_primary_guest: idx === 0, ...gPayload });
        if (!aG) await supabase.from('reservation_guests').insert({ reservation_id: resObj.id, is_primary_guest: idx === 0, ...gPayload });
      }
    }
  };

  const executeModaAiAction = async () => {
    if (!modaAiPreview) return;
    setModaAiExecBusy(true);
    setModaAiError('');
    try {
      const p = modaAiPreview;
      const rmObj = rooms.find((r) => Number(r.room_number) === Number(p.room_number)) || rooms.find((r) => Number(r.id) === Number(p.room_number));
      if (!rmObj && p.action !== 'new_booking') throw new Error(`Oda ${p.room_number || '?'} bulunamadı.`);

      if (p.action === 'checkout') {
        const activeR = reservations.find((r) => Number(r.room_id) === Number(rmObj.id) && r.status === 'checked_in');
        if (!activeR) throw new Error(`Oda ${rmObj.room_number}'da aktif (checked_in) müşteri bulunamadı.`);
        if (p.paid && Number(p.amount) > 0) {
          const cur = p.currency || activeR.currency || 'TRY';
          const pMethod = `${p.payment_method || 'Nakit'} [${cur}]`;
          const desc = `Oda ${rmObj.room_number} Konaklama Tahsilat (${activeR.reservation_code}) - ModaAI`;
          const lRes = await portalExec('ledger_add', { entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: Number(p.amount), description: desc });
          if (!lRes) await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: Number(p.amount), description: desc });
          const newPaid = Number(activeR.paid_amount || 0) + Number(p.amount);
          await quickFixReservation(activeR, { status: 'checked_out' }, `ModaAI: Oda ${rmObj.room_number} çıkış + ${currencySymbol(cur)}${p.amount} tahsilat`);
          const uRes = await portalExec('update_res_details', { reservation_id: activeR.id, paid_amount: newPaid });
          if (!uRes) await supabase.from('reservations').update({ paid_amount: newPaid, payment_status: 'paid' }).eq('id', activeR.id);
        } else {
          await quickFixReservation(activeR, { status: 'checked_out' }, `ModaAI: Oda ${rmObj.room_number} çıkış yapıldı`);
        }
        await updateHkStatus(rmObj.id, 'dirty', 'ModaAI Çıkış — Temizlik Bekliyor');
      } else if (p.action === 'checkin') {
        const targetR = reservations.find((r) => Number(r.room_id) === Number(rmObj.id) && (r.status === 'confirmed' || r.status === 'no_show') && r.check_in <= todayStr && r.check_out >= todayStr);
        if (!targetR) throw new Error(`Oda ${rmObj.room_number} için bekleyen rezervasyon bulunamadı.`);
        await quickFixReservation(targetR, { status: 'checked_in' }, `ModaAI: Oda ${rmObj.room_number} giriş yapıldı`);
        if (Array.isArray(p.guests) && p.guests.length > 0) {
          await upsertGuestsForRes(targetR, p.guests);
        }
      } else if (p.action === 'hk_request') {
        await updateHkStatus(rmObj.id, 'inspecting', `🤖 ModaAI İstek: ${p.note || modaAiText.trim()}`);
      } else if (p.action === 'block_room') {
        const ci = p.check_in || todayStr;
        const co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + Math.max(1, Number(p.block_days || 1)) * 86400000));
        const blkCode = `BLK-${ci.replace(/-/g, '')}-R${rmObj.room_number}-${Math.floor(100 + Math.random() * 899)}`;
        const pRes = await portalExec('create_reservation', { reservation_code: blkCode, room_id: rmObj.id, check_in: ci, check_out: co, channel: 'walk_in', status: 'blocked', guest_count: 1, guest_paid_total: 0, paid_amount: 0, payment_collector: 'unpaid', currency: 'TRY', notes: p.note || 'ModaAI Blokaj' });
        if (pRes?.error) throw new Error(pRes.error.message);
        if (!pRes) {
          const { error } = await supabase.from('reservations').insert({ reservation_code: blkCode, room_id: rmObj.id, check_in: ci, check_out: co, channel: 'walk_in', status: 'blocked', notes: p.note || 'ModaAI Blokaj' });
          if (error) throw new Error(error.message);
        }
        setStatusMsg(`🔒 ModaAI: Oda ${rmObj.room_number} satışa kapatıldı.`);
      } else if (p.action === 'move_room') {
        const activeR = reservations.find((r) => Number(r.room_id) === Number(rmObj.id) && (r.status === 'checked_in' || r.status === 'confirmed'));
        const dstRm = rooms.find((r) => Number(r.room_number) === Number(p.target_room_number));
        if (!activeR || !dstRm) throw new Error('Taşınacak kayıt veya hedef oda bulunamadı.');
        await quickFixReservation(activeR, { room_id: dstRm.id }, `ModaAI: Oda ${rmObj.room_number} → Oda ${dstRm.room_number} taşındı`);
      } else if (p.action === 'extend_stay') {
        const targetR =
          reservations.find((r) => Number(r.room_id) === Number(rmObj.id) && r.status === 'checked_in') ||
          reservations.find((r) => Number(r.room_id) === Number(rmObj.id) && r.status === 'confirmed' && r.check_in <= todayStr && r.check_out >= todayStr);
        if (!targetR) throw new Error(`Oda ${rmObj.room_number}'da uzatılacak aktif konaklama bulunamadı.`);
        const extDays = Math.max(1, Number(p.extend_days || 1));
        const oldCo = targetR.check_out || todayStr;
        const nextCo = toLocalDateStr(new Date(new Date(`${oldCo}T12:00:00`).getTime() + extDays * 86400000));
        const conflict = getDateConflict(rmObj.id, oldCo, nextCo, targetR.id);
        if (conflict) {
          throw new Error(`Oda ${rmObj.room_number} için ${fmtDateTR(oldCo)}–${fmtDateTR(nextCo)} aralığında çakışan kayıt var (${conflict.reservation_code}).`);
        }
        const addAmt = Number(p.amount) > 0 ? Number(p.amount) : calcRoomStayPrice(rmObj.id, oldCo, nextCo);
        const cur = p.currency || targetR.currency || 'TRY';
        const prevTotal = Number(targetR.guest_paid_total || 0);
        const prevPaid = Number(targetR.paid_amount || 0);
        const newTotal = prevTotal + addAmt;
        const newPaid = p.paid && addAmt > 0 ? prevPaid + addAmt : prevPaid;
        const updPayload = {
          check_out: nextCo,
          guest_paid_total: newTotal,
          paid_amount: newPaid,
          payment_status: newPaid >= newTotal && newTotal > 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid',
        };
        const uRes = await portalExec('update_res_details', { reservation_id: targetR.id, ...updPayload });
        if (!uRes) {
          const { error: uErr } = await supabase.from('reservations').update(updPayload).eq('id', targetR.id);
          if (uErr) throw new Error(uErr.message);
        }
        if (p.paid && addAmt > 0) {
          const pMethod = `${p.payment_method || 'Nakit'} [${cur}]`;
          const desc = `Oda ${rmObj.room_number} Süre Uzatma Tahsilat (+${extDays} Gün • ${targetR.reservation_code}) - ModaAI`;
          const lRes = await portalExec('ledger_add', { entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: addAmt, description: desc });
          if (!lRes) await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: addAmt, description: desc });
        }
        await recordStaffAction('REZERVASYON_UZAT', targetR.reservation_code, `ModaAI: Oda ${rmObj.room_number} (+${extDays} gün → ${nextCo}, +${currencySymbol(cur)}${addAmt.toLocaleString('tr-TR')}${p.paid ? ' Ödendi' : ' Borç Eklendi'})`);
        await loadAll();
        setStatusMsg(`✨ ModaAI: Oda ${rmObj.room_number} ${extDays} gün uzatıldı (${fmtDateTR(nextCo)}). +${currencySymbol(cur)}${addAmt.toLocaleString('tr-TR')} ${p.paid ? 'tahsil edildi' : 'borç olarak eklendi'}.`);
        setShowModaAi(false);
        setModaAiText('');
        setModaAiPreview(null);
        setModaAiExecBusy(false);
        return;
      } else {
        const targetRm = rmObj || rooms[0];
        const ci = p.check_in || todayStr;
        let co = p.check_out || toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + 86400000));
        if (co <= ci) co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + 86400000));
        const code = `MS-${ci.replace(/-/g, '')}-R${targetRm.room_number}-${Math.floor(100 + Math.random() * 899)}`;
        const amt = Number(p.amount || 0);
        const cur = p.currency || 'TRY';
        const isPaid = Boolean(p.paid && amt > 0);
        const collector = !isPaid ? 'unpaid' : /iban/i.test(p.payment_method || '') ? 'hotel_iban' : /pos|kart/i.test(p.payment_method || '') ? 'hotel_pos' : 'hotel_cash';
        const gList = Array.isArray(p.guests) && p.guests.length > 0 ? p.guests : [{ full_name: 'Misafir', id_type: 'TC_KIMLIK', nationality: 'TR', gender: 'belirtilmedi' }];
        const noteFull = `${p.is_short_stay ? '⏱️ Kısa / Saatlik • ' : ''}${p.note || p.summary_tr || 'ModaAI Kaydı'}`;

        // Eğer o odada bugün için zaten 'confirmed', 'no_show' veya 'checked_in' aktif kayıt varsa
        // mevcut fiyat/kanal/ödeme/tarih bilgilerini HİÇ BOZMADAN sadece istenen giriş & kimlik (ve varsa yeni ödeme) eklenir!
        const existingActive = reservations.find(
          (r) => Number(r.room_id) === Number(targetRm.id) && (r.status === 'confirmed' || r.status === 'no_show' || r.status === 'checked_in') && r.check_in <= ci && r.check_out >= ci
        );
        if (existingActive && (p.status || 'checked_in') === 'checked_in') {
          const patchOpts = {};
          if (existingActive.status !== 'checked_in') patchOpts.status = 'checked_in';
          if (p.check_out_time) patchOpts.check_out_time = p.check_out_time;
          if (Object.keys(patchOpts).length > 0) {
            await quickFixReservation(existingActive, patchOpts, `ModaAI: ${existingActive.reservation_code} girişe alındı`);
          }
          if (amt > 0 && p.paid) {
            const payCur = p.currency || existingActive.currency || 'TRY';
            const pMethod = `${p.payment_method || 'Nakit'} [${payCur}]`;
            const desc = `Oda ${targetRm.room_number} Konaklama Tahsilat (${existingActive.reservation_code}) - ModaAI`;
            const lRes = await portalExec('ledger_add', { entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: amt, description: desc });
            if (!lRes) await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: pMethod, amount: amt, description: desc });
            const newPaid = Number(existingActive.paid_amount || 0) + amt;
            const updPaid = { paid_amount: newPaid };
            if (Number(existingActive.guest_paid_total || 0) <= 0) updPaid.guest_paid_total = amt;
            const uRes = await portalExec('update_res_details', { reservation_id: existingActive.id, ...updPaid });
            if (!uRes) await supabase.from('reservations').update(updPaid).eq('id', existingActive.id);
          }
          if (Array.isArray(p.guests) && p.guests.length > 0) {
            await upsertGuestsForRes(existingActive, gList);
          }
          setStatusMsg(`✨ ModaAI: Oda ${targetRm.room_number} mevcut kaydı (${existingActive.reservation_code}) bozulmadan giriş & kimlikler işlendi!`);
          setShowModaAi(false);
          setModaAiText('');
          setModaAiPreview(null);
          await loadAll();
          return;
        }

        let createdId = null;
        const pRes = await portalExec('create_reservation', {
          reservation_code: code,
          room_id: targetRm.id,
          check_in: ci,
          check_out: co,
          check_in_time: p.check_in_time || '12:00',
          check_out_time: p.check_out_time || '11:00',
          channel: p.channel || 'direct',
          status: p.status || 'checked_in',
          guest_count: gList.length,
          guest_paid_total: amt,
          paid_amount: isPaid ? amt : 0,
          payment_collector: collector,
          currency: cur,
          notes: noteFull,
          guests: gList.map((g, idx) => ({
            is_primary_guest: idx === 0,
            first_name: (g.full_name || 'Misafir').split(' ')[0],
            last_name: (g.full_name || '').split(' ').slice(1).join(' ') || null,
            full_name: g.full_name || 'Misafir',
            id_type: g.id_type || 'TC_KIMLIK',
            id_number: g.id_number || null,
            birth_date: g.birth_date || null,
            nationality: g.nationality || 'TR',
            gender: g.gender || 'belirtilmedi',
            phone: g.phone || null,
          })),
        });
        if (pRes?.error) throw new Error(pRes.error.message);
        if (!pRes) {
          const { data: cr, error } = await supabase.from('reservations').insert({
            reservation_code: code, room_id: targetRm.id, check_in: ci, check_out: co,
            check_in_time: p.check_in_time || '12:00', check_out_time: p.check_out_time || '11:00',
            channel: p.channel || 'direct', status: p.status || 'checked_in', guest_count: gList.length,
            guest_paid_total: amt, paid_amount: isPaid ? amt : 0, payment_status: isPaid ? 'paid' : 'unpaid',
            payment_collector: collector, currency: cur, notes: noteFull,
          }).select().single();
          if (error) throw new Error(error.message);
          createdId = cr.id;
          await supabase.from('reservation_guests').insert(gList.map((g, idx) => ({
            reservation_id: createdId, is_primary_guest: idx === 0,
            first_name: (g.full_name || 'Misafir').split(' ')[0],
            last_name: (g.full_name || '').split(' ').slice(1).join(' ') || null,
            full_name: g.full_name || 'Misafir', id_type: g.id_type || 'TC_KIMLIK',
            id_number: g.id_number || null, birth_date: g.birth_date || null,
            nationality: g.nationality || 'TR', gender: g.gender || 'belirtilmedi', phone: g.phone || null,
          })));
        }
        if (isPaid && amt > 0) {
          const ledPayload = { entry_date: todayStr, entry_type: 'gelir', category: 'konaklama', payment_method: `${p.payment_method || 'Nakit'} [${cur}]`, amount: amt, description: `Oda ${targetRm.room_number} Tahsilat (${code}) - ${gList.map((x) => x.full_name).join(', ')}` };
          const pLed = await portalExec('ledger_add', ledPayload);
          if (!pLed) await supabase.from('finance_ledger').insert(ledPayload);
        }
        setStatusMsg(`✨ ModaAI: Oda ${targetRm.room_number} (${gList.map((x) => x.full_name).join(', ')}) sisteme işlendi!`);
        sendBgWebPush(`🆕 Yeni Rezervasyon — Oda ${targetRm.room_number}`, `${gList.map((x) => x.full_name).join(', ')} (${ci} → ${co})`, `new-${code}`, ['patron', 'developer', 'reception']);
      }
      setShowModaAi(false);
      setModaAiText('');
      setModaAiPreview(null);
      await loadAll();
    } catch (err) {
      setModaAiError(String(err.message || err));
    } finally {
      setModaAiExecBusy(false);
    }
  };

  const quickFixReservation = async (resObj, { room_id, status, check_out_time }, label) => {
    try {
      if (room_id !== undefined || check_out_time !== undefined) {
        const detailPatch = {};
        if (room_id !== undefined) detailPatch.room_id = Number(room_id);
        if (check_out_time !== undefined) detailPatch.check_out_time = check_out_time;
        const pRes = await portalExec('update_res_details', { reservation_id: resObj.id, ...detailPatch });
        if (pRes?.error) {
          const msg = String(pRes.error.message || '');
          setStatusMsg(msg.includes('reservations_no_overlap')
            ? '⚠️ Çakışma: Hedef odada bu tarihlerde aktif başka bir kayıt var.'
            : `Güncelleme hatası: ${msg}`);
          return;
        }
        if (!pRes) {
          const { error } = await supabase.from('reservations').update(detailPatch).eq('id', resObj.id);
          if (error) {
            setStatusMsg(error.message.includes('reservations_no_overlap')
              ? '⚠️ Çakışma: Hedef odada bu tarihlerde aktif başka bir kayıt var.'
              : `Güncelleme hatası: ${error.message}`);
            return;
          }
          await recordStaffAction('REZERVASYON_DUZELT', resObj.reservation_code, label);
        }
      }
      if (status !== undefined) {
        const sRes = await portalExec('res_status', { reservation_id: resObj.id, status });
        if (sRes?.error) {
          const msg = String(sRes.error.message || '');
          setStatusMsg(msg.includes('reservations_no_overlap')
            ? '⚠️ Çakışma: Bu odada aynı tarihlerde aktif başka bir kayıt var.'
            : `Durum hatası: ${msg}`);
          return;
        }
        if (!sRes) {
          const { error } = await supabase.from('reservations').update({ status }).eq('id', resObj.id);
          if (error) {
            setStatusMsg(error.message.includes('reservations_no_overlap')
              ? '⚠️ Çakışma: Bu odada aynı tarihlerde aktif başka bir kayıt var.'
              : `Durum hatası: ${error.message}`);
            return;
          }
          await recordStaffAction('REZERVASYON_DURUM', resObj.reservation_code, label);
        }
        if ((status === 'checked_in' || status === 'confirmed') && resObj.payment_breakdown?.early_checkout) {
          const cleanPb = { ...(resObj.payment_breakdown || {}) };
          delete cleanPb.early_checkout;
          delete cleanPb.actual_check_out_date;
          delete cleanPb.original_check_out;
          const pbRes = await portalExec('update_res_details', { reservation_id: resObj.id, payment_breakdown: cleanPb });
          if (!pbRes) await supabase.from('reservations').update({ payment_breakdown: cleanPb }).eq('id', resObj.id);
        }
      }
      setStatusMsg(`✅ ${label} (${resObj.reservation_code})`);
      await loadAll();
    } catch (err) {
      setStatusMsg(`Hata: ${err.message}`);
    }
  };

  // Odayı doğrudan Müsait / Boş duruma çek (aktif/takılı konaklamayı kapatır ve odayı Temiz/Müsait yapar)
  const vacateRoomToAvailable = async (rmObj, activeRes) => {
    if (!rmObj?.id) return;
    const nowLocal = new Date();
    const todayLocal = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
    const outTimeStr = `${String(nowLocal.getHours()).padStart(2, '0')}:${String(nowLocal.getMinutes()).padStart(2, '0')}`;

    const stuckActive = reservations.filter(
      (r) => r.room_id === rmObj.id && r.status === 'checked_in'
    );
    const toClose = activeRes && activeRes.status !== 'checked_out' && activeRes.status !== 'cancelled'
      ? [activeRes, ...stuckActive.filter((x) => x.id !== activeRes.id)]
      : stuckActive;

    for (const r of toClose) {
      const patch = {
        status: 'checked_out',
        check_out_time: outTimeStr,
        ...(r.check_out > todayLocal && todayLocal > r.check_in ? { check_out: todayLocal } : {}), // aynı gün çıkışta tarih korunur (chk_valid_dates)
      };
      const pRes = await portalExec('res_status', {
        reservation_id: r.id,
        status: 'checked_out',
        check_out: patch.check_out || null,
        check_out_time: outTimeStr,
        mark_clean: true,
      });
      if (pRes) {
        if (pRes.error) {
          setStatusMsg(`Oda boşa çekme hatası: ${pRes.error.message}`);
          return;
        }
      } else {
        const { error } = await supabase.from('reservations').update(patch).eq('id', r.id);
        if (error) {
          setStatusMsg(`Oda boşa çekme hatası: ${error.message}`);
          return;
        }
        await recordStaffAction('ODA_BOSA_AL', r.reservation_code, `Oda ${rmObj.room_number} direkt müsaite çekildi`);
      }
    }

    // Oda temizlik durumunu her koşulda 'clean' (Müsait) yap
    const hkRes = await portalExec('hk_status', { room_id: rmObj.id, status: 'clean' });
    if (hkRes) {
      if (hkRes.error) {
        setStatusMsg(`Oda temizlik hatası: ${hkRes.error.message}`);
        return;
      }
    } else {
      const { error } = await supabase
        .from('rooms')
        .update({ housekeeping_status: 'clean', last_cleaned_at: nowLocal.toISOString() })
        .eq('id', rmObj.id);
      if (error) {
        setStatusMsg(`Oda temizlik hatası: ${error.message}`);
        return;
      }
      await recordStaffAction('ODA_MUSAIT', `Oda ${rmObj.room_number}`, 'Oda direkt Müsait / Boş duruma çekildi');
    }

    setStatusMsg(`🟢 Oda ${rmObj.room_number} (${rmObj.name || ''}) doğrudan Müsait / Boş duruma alındı!`);
    await loadAll();
  };

  const collectReservationBalance = async (resRow) => {
    const due = Number(resRow.remaining_balance || 0);
    if (due <= 0) return;
    const cur = resRow.currency || 'TRY';
    const sym = currencySymbol(cur);
    const methodBase = collectorToLedgerMethod(resRow.payment_collector);
    const newPaid = Number(resRow.paid_amount || 0) + due;
    const gNameForDesc = (resRow.reservation_guests?.length ? resRow.reservation_guests : guests.filter((g) => g.reservation_id === resRow.id)).map((g) => g.full_name).filter(Boolean).join(' & ') || resRow.raw_excel_text || '';
    // Anlık iyimser güncelleme: buton tıklandığı anda bakiye 0 ve paid güncellenir
    setReservations((prev) => prev.map((row) => (row.id === resRow.id ? { ...row, paid_amount: newPaid, remaining_balance: 0, payment_status: 'paid' } : row)));
    setLastCollectedUndo({
      resId: resRow.id,
      prevPaid: Number(resRow.paid_amount || 0),
      addedAmt: due,
      code: resRow.reservation_code,
      cur,
      roomNum: resRow.rooms?.room_number || resRow.room_id,
    });
    setStatusMsg(`${sym}${due} tahsil edildi ve Kasa Defteri'ne (${cur}) işlendi.`);
    const pRes = await portalExec('collect_balance', {
      reservation_id: resRow.id,
      amount: due,
      payment_method: `${methodBase} [${cur}]`,
      description: `Oda ${resRow.rooms?.room_number || resRow.room_id}${gNameForDesc ? ` • ${gNameForDesc}` : ''} Kalan Tahsilat (${resRow.reservation_code})`,
    });
    if (pRes) {
      if (pRes.error) { setStatusMsg(`Tahsilat hatası: ${pRes.error.message}`); void loadAll(); return; }
    } else {
      const { error } = await supabase.from('reservations').update({ paid_amount: newPaid, payment_status: 'paid' }).eq('id', resRow.id);
      if (error) { setStatusMsg(`Tahsilat hatası: ${error.message}`); void loadAll(); return; }
      await supabase.from('finance_ledger').insert({
        entry_date: new Date().toISOString().slice(0, 10),
        entry_type: 'gelir',
        category: 'konaklama',
        payment_method: `${methodBase} [${cur}]`,
        amount: due,
        description: `Oda ${resRow.rooms?.room_number || resRow.room_id} Kalan Tahsilat (${resRow.reservation_code})`,
      });
      await recordStaffAction('TAHSILAT', resRow.reservation_code, `${sym}${due} tahsil edildi`);
    }
    void loadAll();
  };

  const openSmartClearDebtModal = (r) => {
    const rmNo = r.rooms?.room_number || r.room_id;
    const sym = currencySymbol(r.currency);
    const remAmt = Number(r.remaining_balance || 0);
    const gFull = (r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id)).map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.reservation_code;
    setConfirmAction({
      title: `Borç İşlemi Seçin — Oda ${rmNo}`,
      message: `${gFull} (${r.reservation_code}) için kalan ${sym}${remAmt.toLocaleString('tr-TR')} borç nasıl kapatılsın?`,
      details: 'Lütfen doğru finansal işlemi seçin: Kasaya nakit/kart girdiyse "Ödeme Alındı", ikram/indirim/hatalı bakiye ise "Almadan Sıfırla", konaklama hiç olmadıysa "Tamamen İptal Et" seçin.',
      tone: 'amber',
      choices: [
        ...(remAmt > 0
          ? [{
              label: `💵 Ödeme Alındı → Kasaya İşle & Sıfırla (+${sym}${remAmt.toLocaleString('tr-TR')})`,
              cls: 'bg-emerald-500 hover:bg-emerald-400 text-black',
              onSelect: () => collectReservationBalance(r),
            }]
          : []),
        {
          label: '🧾 Borç Almadan Sıfırla (İndirim / İkram • Kasaya Yazılmaz)',
          cls: 'bg-amber-400 hover:bg-amber-300 text-black',
          onSelect: async () => {
            const isOtaCh = !isHotelCollectedChannel(r.channel);
            const nextTotal = isOtaCh ? Number(r.guest_paid_total || 0) : Number(r.paid_amount || 0);
            const nextPaid = Number(r.paid_amount || 0);
            setReservations((prev) => prev.map((row) => (row.id === r.id ? { ...row, guest_paid_total: nextTotal, folio_extras_total: 0, late_checkout_fee: 0, remaining_balance: 0, payment_status: isOtaCh ? 'ota_collected' : 'paid' } : row)));
            setStatusMsg(`Oda ${rmNo} kalan borcu kasaya eklenmeden sıfırlandı.`);
            const pRes = await portalExec('update_res_details', {
              reservation_id: r.id,
              guest_paid_total: nextTotal,
              paid_amount: nextPaid,
              folio_extras_total: 0,
              late_checkout_fee: 0,
            });
            if (!pRes) {
              await supabase.from('reservations').update({
                guest_paid_total: nextTotal,
                folio_extras_total: 0,
                late_checkout_fee: 0,
                payment_status: isOtaCh ? 'ota_collected' : 'paid',
              }).eq('id', r.id);
              await recordStaffAction('BORC_SIFIRLA', r.reservation_code, `Almadan sıfırlandı: Kalan ${sym}${remAmt} + ₺${r.folio_extras_total || 0} ekstra`);
            }
            void loadAll();
          },
        },
        ...(isPatron
          ? [{
              label: '🗑️ İlgili Kaydı / Borcu Tamamen İptal Et (Takvimden Kaldır)',
              cls: 'bg-rose-500/85 hover:bg-rose-500 text-white',
              onSelect: () => updateReservationStatus(r, 'cancelled'),
            }]
          : []),
      ],
    });
  };

  const undoLastCollection = async () => {
    if (!lastCollectedUndo) return;
    const u = lastCollectedUndo;
    const pRes = await portalExec('update_res_details', {
      reservation_id: u.resId,
      paid_amount: u.prevPaid,
    });
    if (!pRes) {
      await supabase.from('reservations').update({
        paid_amount: u.prevPaid,
        payment_status: u.prevPaid > 0 ? 'partial' : 'unpaid',
      }).eq('id', u.resId);
    }
    const matchingLedger = ledger.find(
      (l) => l.entry_type === 'gelir' && Number(l.amount) === Number(u.addedAmt) && String(l.description || '').includes(u.code)
    );
    if (matchingLedger) {
      const lRes = await portalExec('ledger_delete', { id: matchingLedger.id });
      if (!lRes) {
        await supabase.from('finance_ledger').delete().eq('id', matchingLedger.id);
      }
    }
    setLastCollectedUndo(null);
    setStatusMsg(`↩️ Oda ${u.roomNum} (${currencySymbol(u.cur)}${u.addedAmt}) tahsilatı geri alındı — günlük ciro ve kalan bakiye eski hâline döndü.`);
    await loadAll();
  };

  const exportKbsCsv = (modeOrGuests = false, customLabel = '') => {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const list = Array.isArray(modeOrGuests)
      ? modeOrGuests
      : modeOrGuests === true
      ? guests.filter((g) => g.reservations?.check_in === todayIso || String(g.arrival_at || '').slice(0, 10) === todayIso)
      : guests;
    const header = ['TC KimlikNo', 'GecerliBelge', 'Adi', 'Soyadi', 'Dogum Tarihi', 'Cinsiyet', 'Cep Telefonu', 'Arac Plaka', 'VerilenOda', 'Uyruğu'];
    const cleanAlphaSpace = (s) => String(s || '').replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanAlphaNum = (s) => String(s || '').replace(/[^a-zA-ZçğıöşüÇĞİÖŞÜ0-9]/g, '').trim();
    const rows = list.map((g) => {
      const natUpper = String(g.nationality || '').toUpperCase();
      const isTc = g.id_type === 'TC_KIMLIK' || natUpper.includes('TÜRK') || natUpper === 'TR' || natUpper === 'TC' || natUpper === 'TUR';
      const rawDoc = cleanAlphaNum(g.id_number || '');
      const tc = isTc ? rawDoc.replace(/\D/g, '') : '';
      const belge = isTc ? '0' : rawDoc;
      const ad = cleanAlphaSpace(g.first_name || (g.full_name || '').split(' ')[0] || '');
      const soyad = cleanAlphaSpace(g.last_name || (g.full_name || '').split(' ').slice(1).join(' ') || '');
      let dob = '';
      if (g.birth_date && /^\d{4}-\d{2}-\d{2}/.test(g.birth_date)) {
        const [y, m, d] = g.birth_date.slice(0, 10).split('-');
        dob = `${d}.${m}.${y}`;
      } else if (g.birth_date) {
        dob = String(g.birth_date).replace(/[^\d.]/g, '');
      }
      const cinsiyet = g.gender === 'erkek' ? 'Erkek' : g.gender === 'kadin' ? 'Kadın' : '';
      let telDigits = String(g.phone || '').replace(/\D/g, '').replace(/^00/, '');
      if (telDigits.startsWith('90') && telDigits.length === 12) telDigits = telDigits.slice(2);
      else if (telDigits.startsWith('0') && telDigits.length === 11) telDigits = telDigits.slice(1);
      const tel = telDigits.length === 10 ? `${telDigits.slice(0, 3)} ${telDigits.slice(3, 6)} ${telDigits.slice(6, 8)} ${telDigits.slice(8, 10)}` : telDigits;
      const uyrukKod = isTc ? 1 : getKbsCountryCode(g.nationality);
      const plaka = cleanAlphaNum(g.vehicle_plate || '');
      const oda = cleanAlphaNum(g.reservations?.rooms?.room_number || g.reservations?.room_id || '');
      return [tc, belge, ad, soyad, dob, cinsiyet, tel, plaka, oda, uyrukKod];
    });
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sayfa1');
    const suffix = customLabel ? `${customLabel}-` : modeOrGuests === true ? 'bugun-giris-' : '';
    XLSX.writeFile(wb, `modasuite-emniyet-kbs-${suffix}${todayIso}.xlsx`);
    setStatusMsg(`${list.length} misafir resmi Emniyet KBS Excel (.xlsx) olarak indirildi.`);
  };

  const exportKbsXml = () => {
    const esc = (v) => String(v ?? '').replace(/[<>&'"]/g, '');
    const items = guests.map((g) => `  <Misafir>\n    <RezervasyonKodu>${esc(g.reservations?.reservation_code)}</RezervasyonKodu>\n    <AdSoyad>${esc(g.full_name)}</AdSoyad>\n    <Uyruk>${esc(g.nationality)}</Uyruk>\n    <BelgeTipi>${esc(g.id_type)}</BelgeTipi>\n    <BelgeNo>${esc(g.id_number)}</BelgeNo>\n    <Giris>${esc(g.reservations?.check_in)}</Giris>\n    <Cikis>${esc(g.reservations?.check_out)}</Cikis>\n  </Misafir>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<KBSBildirim>\n${items}\n</KBSBildirim>`;
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `modasuite-emniyet-kbs-${new Date().toISOString().slice(0, 10)}.xml`;
    a.click();
  };

  const markKbsReported = async (guestId, nextVal) => {
    const pRes = await portalExec('kbs_reported', { guest_id: guestId, kbs_reported: nextVal });
    if (pRes?.error) { setStatusMsg(`KBS güncelleme hatası: ${pRes.error.message}`); return; }
    if (!pRes) await supabase.from('reservation_guests').update({ kbs_reported: nextVal }).eq('id', guestId);
    loadAll();
  };

  const handleAddIcalFeed = async (e) => {
    e.preventDefault();
    if (!newFeed.feed_url.trim()) return;
    const { error } = await supabase.from('ical_feeds').insert({ room_id: Number(newFeed.room_id), channel: newFeed.channel, feed_url: newFeed.feed_url.trim(), active: true });
    if (error) {
      setStatusMsg(`iCal ekleme hatası: ${error.message}`);
      return;
    }
    setNewFeed({ ...newFeed, feed_url: '' });
    setStatusMsg('Airbnb / Expedia iCal bağlantısı kaydedildi.');
    loadAll();
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const sep = lines[0].includes(';') ? ';' : ',';
    const headers = lines[0].split(sep).map((h) => h.trim().toLowerCase());
    const parsed = lines.slice(1, 51).map((line, idx) => {
      const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const row = Object.fromEntries(headers.map((h, i) => [h, cols[i] || '']));
      const roomNum = Number(String(row.oda || row.room || row.room_number || '6').replace(/\D/g, '')) || 6;
      const room = rooms.find((r) => r.room_number === roomNum) || rooms[0];
      const checkIn = (row.giris || row.check_in || row.checkin || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const checkOut = (row.cikis || row.check_out || row.checkout || checkIn).slice(0, 10);
      const amount = Number(String(row.tutar || row.fiyat || row.total || row.amount || '4000').replace(/[^\d.]/g, '')) || 4000;
      const channel = (row.kanal || row.channel || 'excel_import').toLowerCase();
      return {
        room_id: room?.id || 6,
        roomNum,
        check_in: checkIn,
        check_out: checkOut > checkIn ? checkOut : new Date(new Date(checkIn).getTime() + 86400000).toISOString().slice(0, 10),
        guest_name: row.misafir || row.ad || row.guest || row.name || `İçe Aktarılan #${idx + 1}`,
        guest_paid_total: amount,
        channel: ['direct', 'airbnb', 'expedia', 'booking', 'whatsapp'].includes(channel) ? channel : 'excel_import',
        external_uid: `import-${file.name}-${roomNum}-${checkIn}-${idx}`,
      };
    });
    setCsvPreview(parsed);
    setStatusMsg(`${parsed.length} satır önizlemeye alındı.`);
  };

  const commitCsvImport = async () => {
    if (!csvPreview.length) return;
    let okCount = 0;
    for (const item of csvPreview) {
      const { error } = await supabase.from('reservations').upsert(
        {
          reservation_code: `IMP-${item.check_in.replace(/-/g, '')}-R${item.roomNum}-${Math.floor(100 + Math.random() * 899)}`,
          room_id: item.room_id,
          check_in: item.check_in,
          check_out: item.check_out,
          channel: item.channel,
          guest_paid_total: item.guest_paid_total,
          net_payout_to_hotel: item.guest_paid_total,
          notes: `CSV Aktarım: ${item.guest_name}`,
          external_uid: item.external_uid,
        },
        { onConflict: 'external_uid', ignoreDuplicates: true }
      );
      if (!error) okCount++;
    }
    setCsvPreview([]);
    setStatusMsg(`${okCount} rezervasyon mükerrer korumalı olarak Supabase'e işlendi.`);
    loadAll();
  };

  if (!session && !staffSession) {
    if (expectedStaffRole) {
      return (
        <div className="min-h-screen pms-shell flex items-center justify-center p-4 relative overflow-hidden">
          <img src="assets/69258.jpg" alt="" aria-hidden="true" className="fixed inset-0 w-full h-full object-cover opacity-20 pointer-events-none" />
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError('');
              const nowMs = Date.now();
              if (pinFailRef.current.lockUntil > nowMs) {
                const remS = Math.ceil((pinFailRef.current.lockUntil - nowMs) / 1000);
                setAuthError(`Çok fazla hatalı PIN denemesi. Güvenlik için ${remS} sn bekleyin.`);
                return;
              }
              const { data, error } = await supabase.rpc('staff_pin_login', {
                p_staff_code: staffLoginForm.code,
                p_pin_code: staffLoginForm.pin,
                p_expected_role: expectedStaffRole,
              });
              if (error) {
                pinFailRef.current.count += 1;
                if (pinFailRef.current.count >= 5) {
                  pinFailRef.current.lockUntil = Date.now() + 30000;
                  pinFailRef.current.count = 0;
                  setAuthError('5 hatalı PIN denemesi — güvenlik nedeniyle 30 saniye kilitlendi.');
                } else {
                  setAuthError(translateAuthError(error.message));
                }
                return;
              }
              pinFailRef.current = { count: 0, lockUntil: 0 };
              if (session) {
                await supabase.auth.signOut().catch(() => {});
                setSession(null);
              }
              staffPinRef.current = staffLoginForm.pin;
              try {
                sessionStorage.setItem('ms_staff_pin', staffLoginForm.pin);
                sessionStorage.setItem('ms_staff_session', JSON.stringify(data));
              } catch {}
              setStaffPin(staffLoginForm.pin);
              setStaffSession(data);
              if (data?.role) setRoleView(data.role);
              getDeviceAuditInfo().then((dev) => {
                supabase.rpc('log_staff_action', {
                  p_staff_id: data?.id || null,
                  p_staff_code: data?.staff_code || staffLoginForm.code,
                  p_staff_name: data?.full_name || staffLoginForm.code,
                  p_staff_role: data?.role || expectedStaffRole || 'reception',
                  p_action_type: 'PERSONEL_GIRIS',
                  p_target_ref: `PORTAL:${expectedStaffRole}`,
                  p_details: `PIN ile portal girişi (${new Date().toLocaleString('tr-TR')}) • ${dev}`,
                }).catch(() => {});
              });
            }}
            className="relative z-10 max-w-md w-full rounded-3xl pms-modal border-emerald-400/35 p-7 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-amber-200 bg-white/[0.06] border border-white/10 rounded-xl px-3 py-1.5">
              <span>📅 {liveClock.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</span>
              <span className="text-emerald-300 font-bold">🕒 {liveClock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            </div>
            <div className="flex items-center gap-3">
              <img src="assets/main-logo.jpg" alt="Kadıköy Moda Suite" className="w-12 h-12 rounded-full border-2 border-emerald-400/70 object-cover" />
              <div>
                <span className="text-[10px] uppercase tracking-widest text-emerald-300 font-bold">KADIKÖY MODA SUİTE • DEPARTMAN PORTALI</span>
                <h1 className="font-serif text-xl font-bold text-white">
                  {expectedStaffRole === 'reception' ? '🏨 Kadıköy Moda Suite Resepsiyon' : expectedStaffRole === 'kitchen' ? '👨‍🍳 Kadıköy Moda Suite Mutfak KDS' : expectedStaffRole === 'technical' ? '🛠️ Kadıköy Moda Suite Teknik Servis' : '🧹 Kadıköy Moda Suite Kat Hizmetleri'}
                </h1>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-amber-200 bg-white/[0.06] border border-white/10 rounded-xl px-3 py-1.5">
            <span>📅 {liveClock.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</span>
            <span className="text-emerald-300 font-bold">🕒 {liveClock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
          {authError && <p className="text-xs text-rose-300 bg-rose-500/15 p-2.5 rounded-xl">{authError}</p>}
            <input required placeholder="Personel ID" value={staffLoginForm.code} onChange={(e) => setStaffLoginForm({ ...staffLoginForm, code: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white uppercase" />
            <input type="password" required placeholder="4 Haneli Personel PIN" value={staffLoginForm.pin} onChange={(e) => setStaffLoginForm({ ...staffLoginForm, pin: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
            <button type="submit" className="w-full py-3 rounded-xl bg-emerald-500 text-black font-bold text-sm flex items-center justify-center gap-2">
              <Lock className="w-4 h-4" /> Personel Girişi Yap
            </button>
          </form>
        </div>
      );
    }
    return (
      <div className="min-h-screen pms-shell flex items-center justify-center p-4 relative overflow-hidden">
        <img src="assets/69258.jpg" alt="" aria-hidden="true" className="fixed inset-0 w-full h-full object-cover opacity-20 pointer-events-none" />
        <div className="relative z-10 max-w-md w-full rounded-3xl pms-modal border-amber-400/35 p-7 space-y-5">
          <div className="flex items-center gap-3">
            <img src="assets/main-logo.jpg" alt="Kadıköy Moda Suite" className="w-12 h-12 rounded-full border-2 border-amber-400/70 object-cover" />
            <div>
              <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">KADIKÖY MODA SUİTE • YÖNETİM &amp; PMS PORTALI</span>
              <h1 className="font-serif text-xl font-bold text-white">Kadıköy Moda Suite Yetkili Girişi</h1>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-amber-200 bg-white/[0.06] border border-white/10 rounded-xl px-3 py-1.5">
            <span>📅 {liveClock.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</span>
            <span className="text-emerald-300 font-bold">🕒 {liveClock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
          {authError && <p className="text-xs text-rose-300 bg-rose-500/15 p-2.5 rounded-xl">{authError}</p>}
          <form onSubmit={handleLogin} className="space-y-3">
            <input type="email" required placeholder="Yetkili E-posta" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
            <input type="password" required placeholder="Şifre" value={authPass} onChange={(e) => setAuthPass(e.target.value)} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
            <button type="submit" className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-bold text-sm flex items-center justify-center gap-2">
              <Lock className="w-4 h-4" /> Yönetim Paneline Gir
            </button>
          </form>
          <div className="border-t border-white/10 pt-5 space-y-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">🔑 Personel ID &amp; 4 Haneli PIN ile Giriş</div>
              <p className="text-[11px] text-gray-400 mt-0.5">Girdiğiniz ID'ye göre otomatik olarak kendi departman ekranınıza yönlendirilirsiniz.</p>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAuthError('');
                const { data, error } = await supabase.rpc('staff_pin_login', {
                  p_staff_code: staffLoginForm.code,
                  p_pin_code: staffLoginForm.pin,
                  p_expected_role: null,
                });
                if (error) { setAuthError(translateAuthError(error.message)); return; }
                if (session) {
                  await supabase.auth.signOut().catch(() => {});
                  setSession(null);
                }
                staffPinRef.current = staffLoginForm.pin;
                try {
                  sessionStorage.setItem('ms_staff_pin', staffLoginForm.pin);
                  sessionStorage.setItem('ms_staff_session', JSON.stringify(data));
                } catch {}
                setStaffPin(staffLoginForm.pin);
                setStaffSession(data);
                if (data?.role) {
                  setRoleView(data.role);
                  setActiveTab(data.role === 'kitchen' ? 'kds' : data.role === 'housekeeping' ? 'hk' : 'pms');
                }
                getDeviceAuditInfo().then((dev) => {
                  supabase.rpc('log_staff_action', {
                    p_staff_id: data?.id || null,
                    p_staff_code: data?.staff_code || staffLoginForm.code,
                    p_staff_name: data?.full_name || staffLoginForm.code,
                    p_staff_role: data?.role || 'reception',
                    p_action_type: 'PERSONEL_GIRIS',
                    p_target_ref: 'YÖNETİM PANELİ',
                    p_details: `PIN ile giriş (${data?.role || 'personel'} • ${new Date().toLocaleString('tr-TR')}) • ${dev}`,
                  }).catch(() => {});
                });
              }}
              className="space-y-3"
            >
              <input
                required
                placeholder="Personel ID"
                value={staffLoginForm.code}
                onChange={(e) => setStaffLoginForm({ ...staffLoginForm, code: e.target.value })}
                className="w-full rounded-xl bg-white/[0.07] border border-emerald-400/25 px-3.5 py-2.5 text-sm text-white uppercase"
              />
              <input
                type="password"
                required
                maxLength={4}
                placeholder="4 Haneli Personel PIN"
                value={staffLoginForm.pin}
                onChange={(e) => setStaffLoginForm({ ...staffLoginForm, pin: e.target.value })}
                className="w-full rounded-xl bg-white/[0.07] border border-emerald-400/25 px-3.5 py-2.5 text-sm text-white"
              />
              <button type="submit" className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition">
                <Lock className="w-4 h-4" /> Personel Girişi Yap &amp; Yönlendir
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const toLocalDateStr = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const calcRoomStayPrice = (roomId, checkInStr, checkOutStr) => {
    const selRoom = rooms.find((x) => x.id === Number(roomId));
    if (!selRoom) return 0;
    const wkday = Number(selRoom.weekday_price || 0);
    const wkend = Number(selRoom.weekend_price || wkday);
    if (!checkInStr || !checkOutStr || checkOutStr <= checkInStr) return wkday;
    let total = 0;
    const cur = new Date(`${checkInStr}T12:00:00`);
    const end = new Date(`${checkOutStr}T12:00:00`);
    let guard = 0;
    while (cur < end && guard < 120) {
      const dow = cur.getDay();
      const baseNight = (dow === 5 || dow === 6 || dow === 0) ? wkend : wkday;
      const isNye = cur.getMonth() === 11 && cur.getDate() === 31;
      total += isNye ? Math.round(baseNight * 1.2) : baseNight;
      cur.setDate(cur.getDate() + 1);
      guard += 1;
    }
    return total || wkday;
  };
  const nowObj = new Date();
  const todayStr = toLocalDateStr(nowObj);
  const getNightlyPriceForDate = (rm, dateStr = todayStr) => {
    if (!rm) return 0;
    const d = dateStr ? new Date(`${dateStr}T12:00:00`) : nowObj;
    const dow = d.getDay();
    const wkday = Number(rm.weekday_price || 0);
    const wkend = Number(rm.weekend_price || wkday);
    const base = (dow === 5 || dow === 6 || dow === 0) ? wkend : wkday;
    return (d.getMonth() === 11 && d.getDate() === 31) ? Math.round(base * 1.2) : base;
  };
  const nowHHMM = `${String(nowObj.getHours()).padStart(2, '0')}:${String(nowObj.getMinutes()).padStart(2, '0')}`;
  const isCheckoutPastCutoff = nowObj.getHours() >= 11;
  const isResActiveNow = (r) => {
    if (!r || r.status === 'cancelled' || r.status === 'no_show' || r.status === 'checked_out') return false;
    // Oda yalnızca misafir gerçekten giriş yaptıysa (checked_in) doludur — saat 11:00 geçse bile personel çıkış verene kadar boşa düşmez!
    if (r.status === 'checked_in') return true;
    // Blokajlı odalar tarih aralığı boyunca kapalıdır
    if (r.status === 'blocked' && r.check_in <= todayStr && r.check_out > todayStr) return true;
    return false;
  };
  const isResOccupyingDate = (r, d) => {
    if (!r || r.status === 'cancelled' || r.status === 'no_show') return false;
    if (r.status === 'checked_out' && d >= todayStr) return false;
    if (r.check_in === d && r.check_out === d) return true;
    if (r.check_in <= d && r.check_out > d) return true;
    // Bugün: Misafir hala checked_in ise (çıkış günü bugün/geçmiş olsa bile çıkış verilmediyse) oda DOLU görünmeli
    if (d === todayStr && r.status === 'checked_in' && r.check_out <= todayStr) return true;
    return false;
  };
  const getDayOccupancyForRoom = (roomId, d) => {
    const rawHits = reservations.filter((r) => r.room_id === roomId && isResOccupyingDate(r, d));
    const outgoingStillIn = rawHits.find((r) => r.status === 'checked_in' && r.check_out <= d);
    const incomingToday = rawHits.find((r) => r.status !== 'checked_in' && r.check_in === d);
    if (rawHits.length === 2 && outgoingStillIn && incomingToday) {
      return { stayHits: [outgoingStillIn], stayHit: outgoingStillIn, incomingToday };
    }
    return { stayHits: rawHits, stayHit: rawHits[0] || null, incomingToday: null };
  };
  const ganttDays = (() => {
    if (ganttMode === 'month' && /^\d{4}-\d{2}$/.test(ganttMonthStr)) {
      const [yy, mm] = ganttMonthStr.split('-').map(Number);
      const lastDay = new Date(yy, mm, 0).getDate();
      return Array.from({ length: lastDay }, (_, i) => `${ganttMonthStr}-${String(i + 1).padStart(2, '0')}`);
    }
    return Array.from({ length: ganttSpan }, (_, i) => toLocalDateStr(new Date(nowObj.getTime() + (ganttOffset + i) * 86400000)));
  })();
  const activeMonthPrefix = `${filterYear}-${String(filterMonth).padStart(2, '0')}`;
  // 1 Aralık 2026 devir tarihi: booking_date (Airbnb/Expedia/Booking/Otel) 2026-12-01 dahil ve sonrası ciroya girer
  const normalizeBookingDateIso = (val) => {
    const s = String(val || '').trim();
    if (!s) return '';
    const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const dmy = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    // Türkçe & İngilizce ay isimleri (örn: "2 Aralık 2026 Çarşamba", "24 Kasım 2026", "2 Dec 2026")
    const months = {
      ocak: '01', jan: '01', january: '01',
      'şubat': '02', subat: '02', feb: '02', february: '02',
      mart: '03', mar: '03', march: '03',
      nisan: '04', apr: '04', april: '04',
      'mayıs': '05', mayis: '05', may: '05',
      haziran: '06', jun: '06', june: '06',
      temmuz: '07', jul: '07', july: '07',
      'ağustos': '08', agustos: '08', aug: '08', august: '08',
      'eylül': '09', eylul: '09', sep: '09', sept: '09', september: '09',
      ekim: '10', oct: '10', october: '10',
      'kasım': '11', kasim: '11', nov: '11', november: '11',
      'aralık': '12', aralik: '12', dec: '12', december: '12',
    };
    const low = s.toLocaleLowerCase('tr-TR');
    const trMatch = low.match(/(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})/i);
    if (trMatch && months[trMatch[2]]) {
      return `${trMatch[3]}-${months[trMatch[2]]}-${trMatch[1].padStart(2, '0')}`;
    }
    const enMatch = low.match(/([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i);
    if (enMatch && months[enMatch[1]]) {
      return `${enMatch[3]}-${months[enMatch[1]]}-${enMatch[2].padStart(2, '0')}`;
    }
    return '';
  };
  const isRevenueSinceTakeover = (r) => {
    const ci = String(r?.check_in || '').slice(0, 10);
    return ci >= '2026-12-01';
  };
  // Expedia Collect (+38 gün vade): Check-in + 38 gün sonraki aya ciro olarak yansır; Hotel Collect (Otelde Tahsil) giriş ayında sayılır
  const isExpediaDeferred = (r) => {
    const ch = String(r?.channel || '').toLowerCase();
    if (!['expedia', 'hotels_com'].includes(ch)) return false;
    const txt = `${r?.raw_excel_text || ''} ${r?.notes || ''}`;
    if (/hotel collect|otelde tahsil/i.test(txt)) return false;
    if (['hotel_cash', 'hotel_pos', 'hotel_iban', 'hotel_iban_gulex', 'hotel_iban_nurcan'].includes(r?.payment_collector)) return false;
    return true;
  };
  const getExpediaPayoutDate = (r) => {
    const ci = String(r?.check_in || '').slice(0, 10);
    if (!ci) return '';
    const dt = new Date(`${ci}T12:00:00`);
    dt.setDate(dt.getDate() + 38);
    return toLocalDateStr(dt);
  };
  const getRevenueMonthPrefix = (r) => {
    if (isExpediaDeferred(r)) return getExpediaPayoutDate(r).slice(0, 7);
    return String(r?.check_in || '').slice(0, 7);
  };
  const monthResCodes = new Set(
    reservations
      .filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && getRevenueMonthPrefix(r) === activeMonthPrefix && isRevenueSinceTakeover(r))
      .map((r) => r.reservation_code)
      .filter(Boolean)
  );
  const standaloneMonthLedgerIn = ledger.filter((l) => {
    if (l.entry_type !== 'gelir') return false;
    const dt = String(l.entry_date || '');
    if (!dt.startsWith(activeMonthPrefix) || dt < '2026-12-01') return false;
    const codeMatch = String(l.description || '').match(/\b((?:MS|AIRBNB|EXP|BLK)-[A-Z0-9-]+)\b/i);
    if (codeMatch && monthResCodes.has(codeMatch[1].toUpperCase())) return false;
    return true;
  });
  const monthlyRevenue =
    reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.currency !== 'EUR' && r.currency !== 'USD' && getRevenueMonthPrefix(r) === activeMonthPrefix && isRevenueSinceTakeover(r)).reduce((s, r) => s + Number(r.guest_paid_total || 0), 0)
    + standaloneMonthLedgerIn.filter((l) => parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
  const monthlyRevenueEur =
    reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.currency === 'EUR' && getRevenueMonthPrefix(r) === activeMonthPrefix && isRevenueSinceTakeover(r)).reduce((s, r) => s + Number(r.guest_paid_total || 0), 0)
    + standaloneMonthLedgerIn.filter((l) => parseLedgerCurrency(l) === 'EUR').reduce((s, l) => s + Number(l.amount || 0), 0);
  const monthlyRevenueUsd =
    reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.currency === 'USD' && getRevenueMonthPrefix(r) === activeMonthPrefix && isRevenueSinceTakeover(r)).reduce((s, r) => s + Number(r.guest_paid_total || 0), 0)
    + standaloneMonthLedgerIn.filter((l) => parseLedgerCurrency(l) === 'USD').reduce((s, l) => s + Number(l.amount || 0), 0);
  const isHotelCollectedChannel = (ch) => !['airbnb', 'expedia', 'booking'].includes((ch || '').toLowerCase());
  const getChannelLabel = (ch) => ({
    direct: 'Otel Müşterisi',
    walk_in: 'Otel Müşterisi',
    web: '🌐 İnternet Sitesi',
    website: '🌐 İnternet Sitesi',
    phone: 'Tel / Arama',
    whatsapp: 'WhatsApp',
    airbnb: 'Airbnb',
    expedia: 'Expedia',
    booking: 'Booking',
  }[(ch || 'direct').toLowerCase()] || ch || 'Otel Müşterisi');

  const printGuestInvoiceFolio = (resObj, roomObj) => {
    if (!resObj) return;
    const rmNo = roomObj?.room_number || resObj.rooms?.room_number || resObj.room_id;
    const rSym = currencySymbol(resObj.currency);
    const rGuests = resObj.reservation_guests?.length ? resObj.reservation_guests : guests.filter((g) => g.reservation_id === resObj.id);

    // Aynı misafirin oda değişikliği / uzatma zincirindeki tüm bağlantılı kayıtlarını birleştir
    const primaryIds = new Set(rGuests.map((g) => String(g.id_number || '').trim().toUpperCase()).filter(Boolean));
    const primaryNames = new Set(rGuests.map((g) => String(g.full_name || '').trim().toUpperCase()).filter((n) => n.length >= 4));
    const poolMap = new Map();
    [...(historyReservations || []), ...(reservations || [])].forEach((x) => {
      if (x?.id && x.status !== 'cancelled' && x.status !== 'blocked') poolMap.set(x.id, x);
    });
    const baseCiMs = new Date(`${resObj.check_in}T12:00:00`).getTime();
    const chainList = Array.from(poolMap.values())
      .filter((x) => {
        if (x.id === resObj.id) return true;
        if (Math.abs(new Date(`${x.check_in}T12:00:00`).getTime() - baseCiMs) > 20 * 86400000) return false;
        const xG = x.reservation_guests?.length ? x.reservation_guests : guests.filter((g) => g.reservation_id === x.id);
        return xG.some((g) => (g.id_number && primaryIds.has(String(g.id_number).trim().toUpperCase())) || (g.full_name && primaryNames.has(String(g.full_name).trim().toUpperCase())));
      })
      .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)));

    const chainIds = new Set(chainList.map((x) => x.id));
    const chainCodes = chainList.map((x) => x.reservation_code).filter(Boolean);
    const totalStay = chainList.reduce((s, x) => s + Number(x.guest_paid_total || 0), 0);
    const totalExtras = chainList.reduce((s, x) => s + Number(x.folio_extras_total || 0), 0);
    const totalPaid = chainList.reduce((s, x) => s + Number(x.paid_amount || 0), 0);
    const totalRemaining = chainList.reduce((s, x) => s + Number(x.remaining_balance || 0), 0);

    const pb = resObj.payment_breakdown || {};
    const depText = pb.deposit_amount ? `${rSym}${pb.deposit_amount} (${pb.deposit_status === 'returned' ? 'İade Edildi' : 'Tutuluyor'})` : 'Yok';
    const resOrdRows = orders.filter((o) => o.status !== 'cancelled' && chainIds.has(o.reservation_id));
    const resLedRows = ledger.filter((l) => chainCodes.some((c) => String(l.description || '').includes(c)));
    const bahceTotal = resOrdRows.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const guestRowsHtml = rGuests.length
      ? rGuests.map((g) => `<tr><td><strong>${g.full_name || '—'}</strong></td><td>${g.id_type || 'TC_KIMLIK'}: ${g.id_number || '—'}</td><td>${g.nationality || 'TR'}</td><td>${g.birth_date || '—'}</td><td>${g.phone || '—'}</td></tr>`).join('')
      : `<tr><td colspan="5">${resObj.raw_excel_text || 'Misafir detayı girilmedi'}</td></tr>`;
    const expenseRowsHtml = [
      ...chainList.map((ch) => {
        const chRm = ch.rooms?.room_number || ch.room_id;
        const chNights = Math.max(1, Math.round((new Date(`${ch.check_out}T12:00:00`) - new Date(`${ch.check_in}T12:00:00`)) / 86400000));
        const chSym = currencySymbol(ch.currency);
        return `<tr><td>${fmtDateTR(ch.check_in)} → ${fmtDateTR(ch.check_out)}</td><td>🏨 Oda ${chRm} (${ch.status === 'checked_out' ? 'Çıktı' : ch.status === 'checked_in' ? 'İçeride' : 'Planlı'})</td><td>${chNights} Gece • ${ch.reservation_code}${ch.notes ? ` • ${ch.notes}` : ''}</td><td><strong>${chSym}${Number(ch.guest_paid_total || 0).toLocaleString('tr-TR')}</strong></td></tr>`;
      }),
      ...resOrdRows.map((o) => {
        const itemsTxt = (o.folio_order_items || []).map((it) => `${it.quantity}× ${it.item_name || 'Ürün'} (₺${Number(it.unit_price || 0).toLocaleString('tr-TR')})`).join(', ') || o.source_unit || 'Sipariş';
        return `<tr><td>${fmtDateTR(String(o.created_at || '').slice(0, 10))}</td><td>🌿 Arka Bahçe / Oda Servisi</td><td>${itemsTxt}</td><td><strong>+₺${Number(o.total_amount || 0).toLocaleString('tr-TR')}</strong></td></tr>`;
      }),
      ...(totalExtras > bahceTotal
        ? [`<tr><td>${fmtDateTR(resObj.check_in)}</td><td>➕ Diğer Oda Ekstrası</td><td>Odaya işlenen ekstra / geç çıkış / minibar kalemleri</td><td><strong>+₺${(totalExtras - bahceTotal).toLocaleString('tr-TR')}</strong></td></tr>`]
        : []),
    ].join('');
    const paymentRowsHtml = resLedRows.length
      ? resLedRows.map((l) => {
          const lCur = parseLedgerCurrency(l);
          const lSym = currencySymbol(lCur);
          return `<tr><td>${fmtDateTR(l.entry_date)}</td><td>${l.payment_method || '—'}</td><td>${l.description || ''}</td><td style="color:${l.entry_type === 'gelir' ? '#065f46' : '#dc2626'}"><strong>${l.entry_type === 'gelir' ? '+' : '-'}${lSym}${Number(l.amount || 0).toLocaleString('tr-TR')}</strong></td></tr>`;
        }).join('')
      : `<tr><td colspan="4">${totalPaid > 0 ? `Toplam Ödenen: ${rSym}${totalPaid.toLocaleString('tr-TR')} (${getChannelLabel(resObj.channel)})` : 'Henüz tahsilat kaydı yok'}</td></tr>`;

    const chainStart = chainList[0]?.check_in || resObj.check_in;
    const chainEnd = chainList[chainList.length - 1]?.check_out || resObj.check_out;
    printHtmlReport(
      `Resmî Konaklama & Harcama Folyosu — Oda ${rmNo}${chainList.length > 1 ? ` (${chainList.length} Odalı Zincir)` : ''}`,
      `${chainCodes.join(' + ')} • ${fmtDateTR(chainStart)} → ${fmtDateTR(chainEnd)}`,
      `<div class="grid">
        <div class="stat"><span>Toplam Konaklama</span><strong>${rSym}${totalStay.toLocaleString('tr-TR')}</strong></div>
        <div class="stat"><span>Oda Ekstra &amp; Bahçe</span><strong>₺${totalExtras.toLocaleString('tr-TR')}</strong></div>
        <div class="stat"><span>Toplam Tahsil Edilen</span><strong style="color:#059669">${rSym}${totalPaid.toLocaleString('tr-TR')}</strong></div>
        <div class="stat"><span>Toplam Kalan Bakiye</span><strong style="color:${totalRemaining > 0 ? '#dc2626' : '#059669'}">${rSym}${totalRemaining.toLocaleString('tr-TR')}</strong></div>
      </div>
      <div class="box"><strong>İşletme:</strong> Gulex Turizm Otelcilik Ltd. Şti. (Moda Suites Kadıköy &amp; Arka Bahçe)<br/><strong>Kanal:</strong> ${getChannelLabel(resObj.channel)} • <strong>Depozito:</strong> ${depText}${chainList.length > 1 ? `<br/><strong>🔗 Birleşik Konaklama Zinciri:</strong> ${chainList.map((c) => `Oda ${c.rooms?.room_number || c.room_id} (${fmtDateTR(c.check_in)}–${fmtDateTR(c.check_out)})`).join(' → ')}` : ''}</div>
      <h3>Konaklayan Misafir Bilgileri</h3>
      <table><thead><tr><th>Ad Soyad</th><th>Kimlik / Pasaport</th><th>Uyruk</th><th>Doğum</th><th>Telefon</th></tr></thead><tbody>${guestRowsHtml}</tbody></table>
      <h3>Kalem Kalem Konaklama, Oda Değişimleri &amp; Bahçe Harcamaları</h3>
      <table><thead><tr><th>Tarih</th><th>Oda / Birim</th><th>Açıklama / Kalemler</th><th>Tutar</th></tr></thead><tbody>${expenseRowsHtml}</tbody></table>
      <h3>Tahsilat &amp; Ödeme Dökümü</h3>
      <table><thead><tr><th>Tarih</th><th>Ödeme Yöntemi</th><th>Açıklama</th><th>Tutar</th></tr></thead><tbody>${paymentRowsHtml}</tbody></table>`
    );
  };
  const getRoomLogo = (num) => {
    const base = {
      1: { icon: '🔑', tag: '01', cover: '' },
      2: { icon: '🛁', tag: '02', cover: '/assets/hotel/2-numara/yatak-odasi.avif' },
      3: { icon: '🚋', tag: '03', cover: '/assets/hotel/3-numara/oda1.avif' },
      4: { icon: '🌅', tag: '04', cover: '/assets/hotel/4-numara/oda.jpg' },
      5: { icon: '🌊', tag: '05', cover: '/assets/hotel/5-numara/yatak-odasi.avif' },
      6: { icon: '🏡', tag: '06', cover: '/assets/hotel/6-numara/yatak-odasi1.avif' },
      7: { icon: '🍳', tag: '07', cover: '/assets/hotel/7-numara/yatak-odasi1.avif' },
      8: { icon: '🏛️', tag: '08', cover: '/assets/hotel/8-numara/yatak-odasi1.avif' },
      9: { icon: '🏙️', tag: '09', cover: '/assets/hotel/9-numara/yatak-odasi.avif' },
      10: { icon: '🫧', tag: '10', cover: '/assets/hotel/10-numara/1.yatak-odasi.jpg' },
    }[Number(num)] || { icon: '🛏️', tag: String(num || '—').padStart(2, '0'), cover: '' };
    const custom = roomCovers?.[Number(num)];
    return custom ? { ...base, cover: custom } : base;
  };

  const renderRoomThumb = (num, sizeClass = 'w-11 h-11') => {
    const rLogo = getRoomLogo(num);
    if (rLogo.cover) {
      return (
        <div className={`${sizeClass} rounded-xl overflow-hidden border border-amber-400/40 relative shrink-0 shadow-md bg-white/[0.07]`} title={`Oda ${num}`}>
          <img src={rLogo.cover} alt="" className="w-full h-full object-cover" loading="lazy" />
          <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-[#0b1326]/70 text-[9px] font-mono font-bold text-amber-300 leading-tight">{rLogo.tag}</span>
        </div>
      );
    }
    return (
      <div className={`${sizeClass} rounded-xl bg-white/[0.07] border border-amber-400/35 flex flex-col items-center justify-center shrink-0 shadow-inner`} title={`Oda ${num}`}>
        <span className="text-sm leading-none">{rLogo.icon}</span>
        <span className="text-[9px] font-mono font-bold text-amber-300 mt-0.5">{rLogo.tag}</span>
      </div>
    );
  };
  const getUnpaidExtraTry = (r) => {
    const tot = Number(r.guest_paid_total || 0);
    const paid = Number(r.paid_amount || 0);
    const ext = Number(r.folio_extras_total || 0) + Number(r.late_checkout_fee || 0);
    if (ext <= 0) return 0;
    if (r.currency === 'EUR' || r.currency === 'USD') {
      // Yabancı dövizli odalarda konaklama sonrası TL ekstra ödendiyse paid > tot ise düş
      return Math.max(0, ext - Math.max(0, paid - tot));
    }
    return Number(r.remaining_balance || 0) > 0 ? Math.min(ext, Number(r.remaining_balance || 0)) : 0;
  };
  const remainingRows = reservations
    .filter((r) => {
      if (r.status === 'cancelled' || r.status === 'blocked') return false;
      if (isHotelCollectedChannel(r.channel)) {
        return Number(r.remaining_balance || 0) > 0 || getUnpaidExtraTry(r) > 0;
      }
      return getUnpaidExtraTry(r) > 0;
    })
    .sort((a, b) => {
      const aDueNow = a.check_in <= todayStr ? 0 : 1;
      const bDueNow = b.check_in <= todayStr ? 0 : 1;
      if (aDueNow !== bDueNow) return aDueNow - bDueNow;
      const dateCmp = String(a.check_in || '').localeCompare(String(b.check_in || ''));
      if (dateCmp !== 0) return dateCmp;
      return Number(b.remaining_balance || getUnpaidExtraTry(b) || 0) - Number(a.remaining_balance || getUnpaidExtraTry(a) || 0);
    });
  const totalRevenue = reservations.reduce((s, r) => s + Number(r.guest_paid_total || 0), 0);
  const totalRemaining =
    remainingRows
      .filter((r) => isHotelCollectedChannel(r.channel) && r.currency !== 'EUR' && r.currency !== 'USD')
      .reduce((s, r) => s + Number(r.remaining_balance || 0), 0)
    + remainingRows
      .filter((r) => !isHotelCollectedChannel(r.channel) || r.currency === 'EUR' || r.currency === 'USD')
      .reduce((s, r) => s + getUnpaidExtraTry(r), 0);
  const totalRemainingEur = remainingRows.filter((r) => isHotelCollectedChannel(r.channel) && r.currency === 'EUR').reduce((s, r) => s + Number(r.remaining_balance || 0), 0);
  const totalRemainingUsd = remainingRows.filter((r) => isHotelCollectedChannel(r.channel) && r.currency === 'USD').reduce((s, r) => s + Number(r.remaining_balance || 0), 0);
  // A4: Gerçek müşteri doluluğu blokajlı odaları hariç tutar
  const occupiedToday = rooms.filter((rm) => reservations.some((r) => r.room_id === rm.id && isResActiveNow(r) && r.status !== 'blocked')).length;
  const occupiedGuestsCount = reservations
    .filter((r) => isResActiveNow(r) && r.status !== 'blocked')
    .reduce((s, r) => s + Math.max(Number(r.guest_count || 0), r.reservation_guests?.length || 0, 1), 0);
  const blockedToday = rooms.filter((rm) => reservations.some((r) => r.room_id === rm.id && isResActiveNow(r) && r.status === 'blocked')).length;
  const sellableRoomCount = Math.max(1, (rooms.length || 10) - blockedToday);
  const occupancyPct = Math.round((occupiedToday / sellableRoomCount) * 100);
  const vacantCleanCount = rooms.filter((rm) => rm.housekeeping_status === 'clean' && !reservations.some((r) => r.room_id === rm.id && isResActiveNow(r))).length;
  const dirtyCount = rooms.filter((rm) => rm.housekeeping_status && rm.housekeeping_status !== 'clean').length;
  const todayInCount = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.check_in === todayStr).length;
  const todayOutCount = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && (r.check_out === todayStr || r.payment_breakdown?.actual_check_out_date === todayStr)).length;
  // A7: Kasa defterindeki gerçek bugünkü TL gelirleri; Arka Bahçe tahsilatları Otel Gelirinden ayrı tutulur
  const isBahceLedgerRow = (l) => l?.category === 'bahce' || /arka bahçe|bahçe|bahce|kafe|masa/i.test(l?.description || '');
  const ledgerTodayHotelTry = ledger.filter((l) => l.entry_date === todayStr && l.entry_type === 'gelir' && !isBahceLedgerRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
  const ledgerTodayGardenTry = ledger.filter((l) => l.entry_date === todayStr && l.entry_type === 'gelir' && isBahceLedgerRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
  const todayResPaidTry = reservations.filter((r) => r.status !== 'cancelled' && r.currency !== 'EUR' && r.currency !== 'USD' && r.payment_breakdown?.payment_date === todayStr).reduce((s, r) => s + Number(r.paid_amount || 0), 0);
  const dailyHotelIncome = ledgerTodayHotelTry > 0 ? ledgerTodayHotelTry : todayResPaidTry;
  const dailyGardenIncome = ledgerTodayGardenTry + orders.filter((o) => o.status !== 'cancelled' && String(o.created_at || '').slice(0, 10) === todayStr).reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const dailyIncome = dailyHotelIncome + dailyGardenIncome;

  const qrTargetUrl =
    qrType === 'table'
      ? `https://www.modasuitehotel.com/musteri.html?masa=${qrUnit}`
      : qrType === 'room'
      ? `https://www.modasuitehotel.com/musteri.html?oda=${qrUnit}`
      : qrType === 'wifi'
      ? 'WIFI:T:WPA;S:ModaSuite_5G;P:MODA2026VIP;;'
      : 'https://www.google.com/maps/place//data=!4m2!3m1!19sChIJF86CM164yhQRgbvcN5BD8tY';
  const qrSvg = buildQrSvgMarkup(qrTargetUrl);

  return (
    <div className="min-h-screen pms-shell text-stone-100 pb-16 relative overflow-x-hidden">
      {/* modasuitehotel.com ile uyumlu hafif Boğaz/Moda atmosferik arka planı */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <img src="assets/69258.jpg" alt="" aria-hidden="true" className="w-full h-full object-cover object-center opacity-[0.16] saturate-110" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#132242]/75 via-[#101c36]/75 to-[#0c1427]/85" />
      </div>
      {/* ÜST ROL & OTOMASYON ÇUBUĞU */}
      <div className="relative z-40 pms-topbar px-3 sm:px-6 py-2">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono border border-emerald-500/30">
              {session ? session.user.email : `${staffSession?.full_name} (${staffSession?.staff_code})`}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 font-semibold border border-amber-400/30">
              {effectiveRole === 'developer' ? '💻 Yazılımcı (Tam Yetki)' : effectiveRole === 'patron' ? '👑 Patron Modu' : effectiveRole === 'technical' ? '🔧 Teknik Ekip' : effectiveRole === 'reception' ? '🏨 Resepsiyon' : effectiveRole === 'kitchen' ? '👨‍🍳 Mutfak KDS' : '🧹 Temizlikçi'}
            </span>
          </div>
          {!expectedStaffRole && (session || staffSession?.role === 'patron' || staffSession?.role === 'developer') && (
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'patron', label: '👑 Patron', tab: 'pms' },
                { id: 'reception', label: '🏨 Resepsiyon', tab: 'pms' },
                { id: 'kitchen', label: '👨‍🍳 Mutfak & Menü', tab: 'kds' },
                { id: 'housekeeping', label: '🧹 Temizlikçi', tab: 'hk' },
              ].map((rv) => (
                <button
                  key={rv.id}
                  type="button"
                  onClick={() => { setRoleView(rv.id); setActiveTab(rv.tab); }}
                  className={`px-2.5 py-1 rounded-lg font-semibold ${roleView === rv.id ? 'bg-amber-400 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}
                >
                  {rv.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* HEADER & SEKMELER */}
      <header className="sticky top-0 z-40 pms-header px-2.5 sm:px-6 py-2 sm:py-3">
        <div className="w-full flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <img
              src="assets/main-logo.jpg"
              alt="Kadıköy Moda Suite & Arka Bahçe"
              className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl object-cover border-2 border-amber-400/60 shadow-lg shadow-amber-500/15 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h1 className="font-serif text-base sm:text-2xl font-bold text-white tracking-tight truncate">Kadıköy Moda Suite</h1>
                <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-bold tracking-wider uppercase">
                  Arka Bahçe • Caferağa
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-gray-400">Butik Otel Yönetim Paneli (PMS), Emniyet KBS, Mutfak &amp; Operasyon Merkezi</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.04] border border-white/10 text-[11px] sm:text-xs font-mono text-amber-200 flex items-center gap-1.5 sm:gap-2 shadow-inner">
              <span className="hidden sm:inline">📅 {liveClock.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</span>
              <span className="hidden sm:inline text-white/25">|</span>
              <span className="text-emerald-300 font-bold">🕒 {liveClock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}<span className="hidden sm:inline">:{liveClock.toLocaleTimeString('tr-TR', { second: '2-digit' })}</span></span>
            </div>
            {(() => {
              const src = historyReservations.length ? historyReservations : reservations;
              const nowMs = Date.now();
              const ackSet = new Set(ackNewResIds || []);
              const unreadCnt = src.filter((r) => {
                if (!r || r.status === 'cancelled' || r.status === 'checked_out' || r.status === 'blocked') return false;
                if (ackSet.has(r.id)) return false;
                const cMs = r.created_at ? new Date(r.created_at).getTime() : 0;
                return (cMs > 0 && (nowMs - cMs) <= 72 * 3600 * 1000) || r.status === 'pending';
              }).length;
              return (
                <button
                  type="button"
                  onClick={() => setShowNotifCenter((v) => !v)}
                  title="Yeni Gelen Rezervasyonlar & Canlı Bildirimler"
                  className={`relative min-h-[36px] px-3 py-1.5 rounded-full border text-xs font-bold flex items-center gap-1.5 transition active:scale-95 shadow-md cursor-pointer ${
                    unreadCnt > 0
                      ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/[0.06] hover:bg-white/10 border-white/15 text-gray-200'
                  }`}
                >
                  <span className={unreadCnt > 0 ? 'animate-bounce' : ''}>🔔</span>
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold leading-none ${
                    unreadCnt > 0 ? 'bg-emerald-400 text-slate-950' : 'bg-white/15 text-gray-300'
                  }`}>
                    {unreadCnt}
                  </span>
                </button>
              );
            })()}
            {notifPerm !== 'granted' && typeof Notification !== 'undefined' && (
              <button
                type="button"
                onClick={requestPhoneNotifPermission}
                className="min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-full bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/45 text-indigo-200 text-[11px] sm:text-xs font-bold flex items-center gap-1 transition active:scale-95"
              >
                📲 <span className="hidden sm:inline">Bildirimleri</span> Aç
              </button>
            )}
            {installPrompt && (
              <button
                type="button"
                onClick={async () => {
                  installPrompt.prompt();
                  await installPrompt.userChoice.catch(() => {});
                  setInstallPrompt(null);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold flex items-center gap-1 shadow-lg transition active:scale-95"
              >
                📲 <span className="hidden sm:inline">Uygulama</span> Yükle
              </button>
            )}
            <button
              type="button"
              onClick={loadAll}
              className="min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-medium flex items-center gap-1.5 transition active:scale-95"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <RefreshCw className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Yenile</span>
            </button>
            <button
              type="button"
              onClick={() => {
                recordStaffAction('PERSONEL_CIKIS', 'OTURUM', `Çıkış yapıldı (${new Date().toLocaleString('tr-TR')})`);
                if (session) supabase.auth.signOut();
                staffPinRef.current = '';
                try {
                  sessionStorage.removeItem('ms_staff_pin');
                  sessionStorage.removeItem('ms_staff_session');
                } catch {}
                setStaffSession(null);
                setStaffPin('');
              }}
              className="px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Çıkış
            </button>
          </div>
        </div>

        <nav className="w-full flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-3">
          {[
            { id: 'rezervasyon', label: '📅 Çizelge', roles: ['patron', 'reception', 'technical'] },
            { id: 'pms', label: '🏨 Otel Yönetimi (PMS)', roles: ['patron', 'reception', 'technical'] },
            { id: 'kbs', label: '👮‍♂️ Emniyet KBS', roles: ['patron', 'reception', 'technical'] },
            { id: 'history', label: '🗂️ Misafir Geçmişi', roles: ['patron', 'reception', 'technical'] },
            { id: 'kds', label: '👨‍🍳 Mutfak & Menü', roles: ['patron', 'kitchen', 'technical'] },
            { id: 'hk', label: '🧹 Temizlik', roles: ['patron', 'housekeeping', 'technical'] },
            { id: 'import', label: '📥 Aktarım & WA', roles: ['patron'] },
            { id: 'marketing', label: '📱 QR & Sosyal', roles: ['patron'] },
            { id: 'coupons', label: '🎁 Kuponlar & Analitik', roles: ['patron', 'developer', 'reception', 'kitchen'] },
            { id: 'coworking', label: '💼 Coworking', roles: ['patron'] },
            { id: 'cameras', label: '📹 Kameralar', roles: ['patron', 'technical'] },
            { id: 'wifi', label: '📶 Wi-Fi & Cihazlar', roles: ['patron', 'technical'] },
            { id: 'staff', label: '👥 Personel & Log', roles: ['patron'] },
            { id: 'rooms_mgmt', label: '🛏️ Odalar & Fiyatlar', roles: ['patron'] },
            { id: 'kasa', label: '💰 Kasa & Ciro', roles: ['patron'] },
          ]
            .filter((t) => isPatron || t.roles.includes(effectiveRole))
            .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`pms-nav-pill px-3 py-1.5 rounded-xl text-[11px] whitespace-nowrap shrink-0 ${
                activeTab === t.id
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-400 text-stone-950 font-bold shadow-md shadow-amber-500/25'
                  : 'bg-white/[0.07] border border-white/15 text-stone-200 hover:text-white hover:bg-white/[0.14] hover:border-amber-400/40 font-medium'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="relative z-10 w-full max-w-full px-2.5 sm:px-6 pt-4 sm:pt-6 space-y-5 overflow-x-hidden">
        {offlineCacheMeta.active && (
          <div className="rounded-2xl bg-amber-500/20 border border-amber-400/50 p-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2 shadow-lg">
            <span>
              📡 <strong>Çevrimdışı / Yedek Önbellek Modu:</strong> Veritabanı yoğun veya yanıt vermiyor ({offlineCacheMeta.reason}). Son yedekten görüntülüyorsunuz ({offlineCacheMeta.at ? new Date(offlineCacheMeta.at).toLocaleTimeString('tr-TR') : '—'}).
            </span>
            <button type="button" onClick={loadAll} className="px-3 py-1 rounded-xl bg-amber-400 text-slate-950 font-bold text-[11px]">
              🔄 Tekrar Dene
            </button>
          </div>
        )}
        {notifPerm === 'default' && typeof Notification !== 'undefined' && (
          <div className="rounded-2xl bg-gradient-to-r from-indigo-600/30 via-purple-600/25 to-emerald-600/25 border border-indigo-400/45 p-3 sm:p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-lg">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-indigo-500/30 border border-indigo-400/50 flex items-center justify-center text-base shrink-0 animate-pulse">🔔</span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-white">Anlık Telefon &amp; Departman Bildirimlerini Açın</div>
                <div className="text-[11px] text-gray-300">Yeni rezervasyon, oda giriş/çıkış, temizlik ve mutfak hareketleri anında telefonunuza gelsin.</div>
              </div>
            </div>
            <button
              type="button"
              onClick={requestPhoneNotifPermission}
              className="min-h-[36px] px-4 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs shadow active:scale-95 shrink-0"
            >
              📲 Şimdi Bildirimleri Aç
            </button>
          </div>
        )}
        {liveHkAlert && (
          <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[94vw] max-w-lg rounded-3xl bg-[#101c36]/95 backdrop-blur-xl border-2 border-amber-400 shadow-2xl shadow-amber-500/25 p-4 space-y-3 animate-bounce-once">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center text-xl shrink-0 shadow">
                  {liveHkAlert.status === 'inspecting' ? '🛎️' : '🧹'}
                </span>
                <div className="min-w-0">
                  <div className="font-extrabold text-amber-300 text-sm leading-tight">
                    {hkLang === 'en'
                      ? `Room ${liveHkAlert.room_number} • ${liveHkAlert.status === 'inspecting' ? 'New Room Request!' : 'Cleaning Needed!'}`
                      : `Oda ${liveHkAlert.room_number} • ${liveHkAlert.status === 'inspecting' ? 'Yeni Oda İsteği!' : 'Temizlik İstendi!'}`}
                  </div>
                  {liveHkAlert.room_name && (
                    <div className="text-[11px] text-white/80 truncate">{liveHkAlert.room_name}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLiveHkAlert(null)}
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 text-xs font-bold"
              >
                ✕
              </button>
            </div>
            <div className="rounded-2xl bg-amber-400/15 border border-amber-400/35 p-3 text-xs sm:text-sm text-white font-semibold">
              {liveHkAlert.note}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-gray-400">
                {liveHkAlert.staff_name ? `👤 ${liveHkAlert.staff_name}` : ''}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('hk');
                    setQcForm((prev) => ({ ...prev, room_id: liveHkAlert.room_id }));
                    setLiveHkAlert(null);
                    setTimeout(() => hkChecklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
                  }}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs"
                >
                  {hkLang === 'en' ? '👁️ Open Room' : '👁️ Odaya Git'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await updateHkStatus(liveHkAlert.room_id, 'clean', hkLang === 'en' ? 'Request Completed / Delivered ✓' : 'İstek Teslim Edildi / Tamamlandı ✓');
                    setLiveHkAlert(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow"
                >
                  {hkLang === 'en' ? '✅ Done' : '✅ Teslim Edildi'}
                </button>
              </div>
            </div>
          </div>
        )}
        {statusMsg && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}</div>
            {lastCollectedUndo && (
              <button
                type="button"
                onClick={undoLastCollection}
                className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[11px] shadow"
              >
                ↩️ Son Tahsilatı Geri Al ({currencySymbol(lastCollectedUndo.cur)}{lastCollectedUndo.addedAmt})
              </button>
            )}
          </div>
        )}

        {/* TAB 0 & 1: REZERVASYON ÇİZELGESİ & PMS DOLULUK */}
        {(activeTab === 'pms' || activeTab === 'rezervasyon') && (
          <div className="space-y-6">
            {activeTab === 'rezervasyon' && (
              <div className="rounded-3xl bg-[#182a50]/85 border border-emerald-400/30 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                    <span>📅 Canlı Rezervasyon &amp; Doluluk Çizelgesi</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">● Anlık Senkronize</span>
                  </h2>
                  <p className="text-xs text-gray-400">Dolu/Rezerve hücreye tıklayarak müşteri detayını açın; Boş hücreye tıklayarak o tarih için hızlı rezervasyon oluşturun.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setModaAiError(''); setShowModaAi(true); }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-extrabold text-xs shadow-lg shadow-purple-500/25 flex items-center gap-1.5"
                  >
                    <span>✨</span> ModaAI Akıllı İşlem
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ci = newRes.check_in || todayStr;
                      const co = newRes.check_out && newRes.check_out > ci ? newRes.check_out : toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + 86400000));
                      const rid = Number(newRes.room_id || rooms[0]?.id || 2);
                      setNewRes({ ...newRes, room_id: rid, check_in: ci, check_out: co, guest_paid_total: calcRoomStayPrice(rid, ci, co) });
                      setShowNewBookingForm(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-xs"
                  >
                    + Yeni Otel Rezervasyonu
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'pms' && (
              <>
            {/* ✨ ModaAI Hızlı Çubuğu + 🔔 Akıllı Hatırlatma & Eksik Kimlik Panosu (PMS) */}
            {(() => {
              const byRoomAsc = (a, b) => Number(a.rooms?.room_number || a.room_id) - Number(b.rooms?.room_number || b.room_id);
              const activeCheckIns = reservations.filter((r) => r.status === 'checked_in' && r.status !== 'blocked').sort(byRoomAsc);
              const suspendedToday = reservations.filter((r) => r.status === 'no_show' && r.check_out >= todayStr).sort(byRoomAsc);

              const alertByRoom = new Map();
              activeCheckIns.forEach((r) => {
                const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                const exp = Math.max(Number(r.guest_count || 0), rG.length || 0, 1);
                const missingId = rG.length < exp || rG.some((g) => !g.id_number);
                const missingKbs = rG.length === 0 || rG.some((g) => !g.kbs_reported);
                const kbsDone = !missingId && !missingKbs;
                const isShort = isShortStayRes(r);
                if (!missingId && !missingKbs && !isShort) return;
                const rmNo = Number(r.rooms?.room_number || r.room_id);
                const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code;
                alertByRoom.set(rmNo, {
                  room_id: r.room_id,
                  rmNo,
                  gName,
                  missingId,
                  missingKbs,
                  kbsDone,
                  idProgress: `${rG.filter((g) => g.id_number).length}/${exp}`,
                  isShort,
                  timeSpan: `${r.check_in_time || '12:00'} → ${r.check_out_time || '11:00'}`,
                  hasSuspended: false,
                });
              });
              const pendingCheckouts1030 = activeCheckIns.filter((r) => r.check_out <= todayStr);
              const isZReportTime = nowObj.getHours() === 23 && nowObj.getMinutes() >= 55;
              suspendedToday.forEach((r) => {
                const rmNo = Number(r.rooms?.room_number || r.room_id);
                const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code;
                const existing = alertByRoom.get(rmNo);
                if (existing) {
                  existing.hasSuspended = true;
                } else {
                  alertByRoom.set(rmNo, {
                    room_id: r.room_id,
                    rmNo,
                    gName,
                    missingId: false,
                    missingKbs: false,
                    isShort: false,
                    hasSuspended: true,
                  });
                }
              });
              const alertCards = Array.from(alertByRoom.values()).sort((a, b) => a.rmNo - b.rmNo);

              return (
                <div className="rounded-3xl bg-gradient-to-br from-[#182a50]/95 to-[#101c36]/95 border border-indigo-400/30 p-4 sm:p-5 space-y-3 text-xs shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="w-7 h-7 rounded-xl bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-sm">🔔</span>
                      <div>
                        <div className="font-serif text-sm sm:text-base font-bold text-white">Akıllı Operasyon &amp; Kimlik / Kısa Konaklama Hatırlatıcı</div>
                        <div className="text-[11px] text-gray-400">
                          {alertCards.length > 0 ? `${alertCards.length} odada kontrol veya hatırlatma var — açmak için karta tıklayın` : 'Tüm aktif odalar güncel'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setModaAiError(''); setShowModaAi(true); }}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 text-white font-extrabold text-[11px] shadow-lg shadow-purple-500/20"
                    >
                      ✨ ModaAI ile Yaz / İşle
                    </button>
                  </div>

                  {alertCards.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
                      {alertCards.map((c) => (
                        <button
                          key={`smart-al-${c.rmNo}`}
                          type="button"
                          onClick={() => setSelectedRoomModal(c.room_id)}
                          className={`text-left rounded-2xl p-3 border transition hover:scale-[1.01] space-y-2 ${
                            c.missingId
                              ? 'bg-rose-500/10 hover:bg-rose-500/15 border-rose-400/40'
                              : c.isShort
                              ? 'bg-purple-500/10 hover:bg-purple-500/15 border-purple-400/40'
                              : 'bg-amber-400/10 hover:bg-amber-400/15 border-amber-400/35'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {renderRoomThumb(c.rmNo, 'w-8 h-8')}
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-amber-300 text-xs leading-tight">Oda {c.rmNo}</div>
                              <div className="text-[11px] text-white/90 font-medium truncate">{c.gName}</div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {c.missingId && (
                              <span className="px-2 py-0.5 rounded-lg bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[10px] font-bold">
                                🪪 Kimlik Eksik ({c.idProgress})
                              </span>
                            )}
                            {c.missingKbs && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                                🚨 KBS Yapılmadı
                              </span>
                            )}
                            {c.isShort && c.kbsDone && (
                              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-bold">
                                ✅ KBS Yapıldı
                              </span>
                            )}
                            {c.isShort && (
                              <span className="px-2 py-0.5 rounded-lg bg-purple-500/25 border border-purple-400/40 text-purple-200 text-[10px] font-bold">
                                ⏱️ {c.timeSpan}
                              </span>
                            )}
                            {c.hasSuspended && (
                              <span className="px-2 py-0.5 rounded-lg bg-sky-500/25 border border-sky-400/40 text-sky-200 text-[10px] font-bold">
                                👻 Askıda Kayıt
                              </span>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-3.5 py-2.5 text-[11px] text-emerald-300 font-semibold">
                      ✅ Tüm aktif odaların kimlik/KBS kayıtları tamam ve bekleyen kısa çıkış uyarısı yok.
                    </div>
                  )}

                  {/* Madde 3: Sabah 10:30 Çıkış Bekleyen Odalar (Güvenli Mod — Check-out atılmadan temizliğe düşmez) */}
                  {pendingCheckouts1030.length > 0 && (
                    <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-amber-200 text-[11px]">
                          ⏰ Çıkış Bekleyen Odalar ({pendingCheckouts1030.length}) — Güvenli Mod (Check-out onaylanmadan temizlik ekibi odaya girmez)
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {pendingCheckouts1030.map((r) => {
                          const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                          const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code;
                          const rmNo = r.rooms?.room_number || r.room_id;
                          return (
                            <div key={`co1030-${r.id}`} className="flex items-center gap-2 rounded-xl bg-black/35 border border-amber-400/30 px-2.5 py-1.5">
                              <span className="font-bold text-amber-300">Oda {rmNo}</span>
                              <span className="text-white/90 truncate max-w-[140px]">{gName}</span>
                              <span className="text-[10px] text-gray-400">({r.check_out_time || '11:00'})</span>
                              <button
                                type="button"
                                onClick={() => updateReservationStatus(r, 'checked_out')}
                                className="px-2 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[10px]"
                              >
                                🚪 Çıkış → Temizliğe At
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Madde 2: 23:55 Z-Raporu Hatırlatıcısı */}
                  {isPatron && isZReportTime && (
                    <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/45 p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-emerald-200 font-bold text-xs">
                        🌙 Saat 23:55+ — Gün Sonu Z-Raporu (Oda Servisi + Arka Bahçe + Kasa) JPEG olarak +90 544 715 82 00 numarasına gönderime hazır!
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const rep = buildZReportData({ dateStr: todayStr, rooms, reservations, guests, ledger, orders });
                          const jpg = await renderZReportJpeg(rep);
                          setZReportPreview({ ...jpg, report: rep });
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-[11px]"
                      >
                        📸 Z-Raporu JPEG Oluştur &amp; Gönder
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 🛎️ Oda İstek & Hizmetli / Ekip Görev Gönderme Paneli (Resepsiyon • Mutfak • Patron) */}
            {(() => {
              const quickItems = [
                { id: 'Yastık / Battaniye', label: '🛏️ Yastık / Battaniye', en: 'Extra Pillow / Blanket' },
                { id: 'Havlu / Bornoz', label: '🛁 Havlu / Bornoz', en: 'Towel / Bathrobe Set' },
                { id: 'Şampuan / Sabun / Buklet', label: '🧼 Şampuan / Sabun', en: 'Shampoo / Soap / Amenities' },
                { id: 'Tuvalet Kağıdı / Peçete', label: '🧻 Tuvalet Kağıdı', en: 'Toilet Paper / Tissues' },
                { id: 'Bebek Yatağı / Beşik', label: '🍼 Bebek Yatağı', en: 'Baby Crib' },
                { id: 'Ütü & Masası', label: '👔 Ütü & Masası', en: 'Iron & Board' },
                { id: 'Saç Kurutma / Terlik', label: '💇 Fön / Terlik', en: 'Hairdryer / Slippers' },
                { id: 'Priz / Adaptör', label: '🔌 Uzatma / Adaptör', en: 'Power Strip / Adapter' },
                { id: 'Su / Çay / Kahve İkram', label: '☕ Su / Çay / Kahve', en: 'Water / Tea / Coffee' },
                { id: 'Acil Oda Temizliği / Çöp', label: '🧹 Acil Temizlik', en: 'Urgent Clean / Trash', dirty: true },
                { id: 'Klima / TV / Teknik Arıza', label: '🔧 Teknik / Klima', en: 'AC / TV / Tech Issue' },
              ];
              const toggleItem = (id) => {
                setDispatchForm((prev) => ({
                  ...prev,
                  items: prev.items.includes(id) ? prev.items.filter((x) => x !== id) : [...prev.items, id],
                }));
              };
              const sendDispatch = async (e) => {
                e.preventDefault();
                const picked = dispatchForm.items;
                const custom = dispatchForm.note.trim();
                if (picked.length === 0 && !custom) return;
                const rmObj = rooms.find((x) => Number(x.id) === Number(dispatchForm.room_id));
                const enList = picked.map((p) => quickItems.find((q) => q.id === p)?.en || p);
                const noteBody = `🛎️ İSTEK (${staffSession?.full_name || 'Resepsiyon'}): ${picked.join(', ')}${custom ? ` • ${custom}` : ''} | [${enList.join(', ')}]`;
                const nextSt = dispatchForm.markDirty || picked.includes('Acil Oda Temizliği / Çöp') ? 'dirty' : 'inspecting';
                await updateHkStatus(dispatchForm.room_id, nextSt, noteBody);
                setDispatchForm((prev) => ({ ...prev, items: [], note: '', markDirty: false }));
                setStatusMsg(`Oda ${rmObj?.room_number || dispatchForm.room_id} için hizmetliye sesli bildirim gönderildi!`);
              };
              return (
                <details className="rounded-3xl bg-[#182a50]/90 border border-amber-400/30 p-3.5 sm:p-4 text-xs shadow-lg">
                  <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 font-bold text-amber-300">
                    <span className="flex items-center gap-2 text-sm">
                      <span>🛎️</span> Oda İstek &amp; Hizmetli Çağrı Merkezi (Battaniye, Havlu, Buklet, İkram, Teknik) ▾
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 text-[10px]">
                      Sesli + Anlık Bildirim
                    </span>
                  </summary>
                  <form onSubmit={sendDispatch} className="mt-3 pt-3 border-t border-white/10 space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {quickItems.map((it) => {
                        const active = dispatchForm.items.includes(it.id);
                        return (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => toggleItem(it.id)}
                            className={`px-2.5 py-1.5 rounded-xl font-bold border transition text-[11px] ${
                              active
                                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                                : 'bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-gray-200'
                            }`}
                          >
                            {it.label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <select
                        value={dispatchForm.room_id}
                        onChange={(e) => {
                          const nextId = Number(e.target.value);
                          setDispatchForm((prev) => ({ ...prev, room_id: nextId }));
                        }}
                        className="sm:col-span-3 rounded-xl bg-[#101c36] border border-amber-400/35 px-3 py-2 text-white font-bold"
                      >
                        {rooms.map((rm) => (
                          <option key={`dp-rm-${rm.id}`} value={rm.id}>
                            Oda {rm.room_number} — {rm.name || 'Suit'}
                          </option>
                        ))}
                      </select>
                      <input
                        value={dispatchForm.note}
                        onChange={(e) => setDispatchForm((prev) => ({ ...prev, note: e.target.value }))}
                        placeholder="Ek detay / adet / not yazın (ör. 2 ekstra yastık + sıcak su)..."
                        className="sm:col-span-6 rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white"
                      />
                      <button
                        type="submit"
                        className="sm:col-span-3 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold shadow"
                      >
                        🚀 Hizmetliye Gönder
                      </button>
                    </div>
                  </form>
                </details>
              );
            })()}

            {/* 🔔 Canlı Çıkış Saati & "Müşteri Çıktı mı?" Hatırlatma Merkezi */}
            {(() => {
              const dueCheckouts = reservations.filter(
                (r) => r.status !== 'cancelled' && r.status !== 'checked_out' && r.status !== 'blocked' && (r.check_out === todayStr || (r.check_out < todayStr && r.status === 'checked_in'))
              );
              if (dueCheckouts.length === 0) return null;
              return (
                <div className="rounded-2xl bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-rose-500/15 border border-amber-400/40 p-3.5 space-y-2 text-xs max-w-full overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-amber-300 flex items-center gap-1.5 min-w-0">
                      🔔 Çıkış Saati (11:00) &amp; Müşteri Kontrol Hatırlatması ({dueCheckouts.length} Oda)
                    </span>
                    <span className="text-[11px] text-gray-300 min-w-0">
                      {isCheckoutPastCutoff ? '⏰ Saat 11:00 geçti — çıkış yapmayanları uzatın veya Check-out verin' : '⏳ Çıkış saati 11:00 — çıkışa kadar oda dolu görünür'}
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {dueCheckouts.map((r) => {
                      const gName = r.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                      const isOverdue = r.check_out < todayStr || isCheckoutPastCutoff;
                      return (
                        <div key={r.id} className={`rounded-xl bg-white/[0.07] border p-2.5 flex flex-col justify-between gap-2 min-w-0 overflow-hidden ${isOverdue ? 'border-rose-400/45' : 'border-amber-400/30'}`}>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-bold text-white shrink-0">Oda {r.rooms?.room_number || r.room_id}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold max-w-full truncate ${isOverdue ? 'bg-rose-500/25 text-rose-200' : 'bg-amber-400/20 text-amber-200'}`}>
                                {r.check_out < todayStr ? '🚨 Süre Doldu' : isCheckoutPastCutoff ? '⏰ 11:00 Geçti — Çıktı mı?' : '🚪 Bugün 11:00 Çıkış'}
                              </span>
                            </div>
                            <div className="text-gray-200 truncate mt-0.5">{gName}</div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateReservationStatus(r, 'checked_out')}
                              className="flex-1 py-1 px-2 rounded-lg bg-orange-400 hover:bg-orange-300 text-black font-bold text-[11px]"
                            >
                              🚪 Çıktı (Check-out)
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const nextCo = toLocalDateStr(new Date(new Date(`${r.check_out}T12:00:00`).getTime() + 86400000));
                                const { error } = await supabase.from('reservations').update({ check_out: nextCo }).eq('id', r.id);
                                if (error) { setStatusMsg(`Uzatma hatası (ertesi gün dolu olabilir): ${error.message}`); return; }
                                await recordStaffAction('REZERVASYON_UZAT', r.reservation_code, `Yeni çıkış: ${nextCo}`);
                                setStatusMsg(`Oda ${r.rooms?.room_number || r.room_id} 1 gece uzatıldı (${nextCo}).`);
                                await loadAll();
                              }}
                              className="py-1 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 font-bold text-[11px]"
                            >
                              +1 Gece Uzat
                            </button>
                            <button
                              type="button"
                              onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }}
                              className="py-1 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px]"
                            >
                              Detay
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* 10 Kartlı KPI Barı (2 x 5 Düzenli Kart Yerleşimi — Tıklanabilir Detaylı Cam Efekt) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
              <button
                type="button"
                onClick={() => setActiveKpiModal('rooms')}
                className="rounded-2xl pms-kpi border border-white/10 hover:border-amber-400/45 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Toplam Oda</span><span className="text-[10px] text-amber-300/80">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-white mt-1 whitespace-nowrap">{rooms.length || 10} Suit</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('occupied')}
                className="rounded-2xl pms-kpi border border-emerald-400/30 hover:border-emerald-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Doluluk</span><span className="text-[10px] text-emerald-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-emerald-400 mt-1 whitespace-nowrap">%{occupancyPct} ({occupiedToday}/{rooms.length || 10})</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('vacant')}
                className="rounded-2xl pms-kpi border border-white/10 hover:border-emerald-400/45 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Boş &amp; Temiz</span><span className="text-[10px] text-emerald-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-emerald-300 mt-1 whitespace-nowrap">{vacantCleanCount} Oda</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('cleaning')}
                className="rounded-2xl pms-kpi border border-purple-400/25 hover:border-purple-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Temizlik</span><span className="text-[10px] text-purple-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-purple-300 mt-1 whitespace-nowrap">{dirtyCount} Oda</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('checkin')}
                className="rounded-2xl pms-kpi border border-amber-400/30 hover:border-amber-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Bugün Giriş</span><span className="text-[10px] text-amber-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-amber-300 mt-1 whitespace-nowrap">{todayInCount} Giriş</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('checkout')}
                className="rounded-2xl pms-kpi border border-sky-400/30 hover:border-sky-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Bugün Çıkış</span><span className="text-[10px] text-sky-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-sky-300 mt-1 whitespace-nowrap">{todayOutCount} Çıkış</div>
              </button>
              <button
                type="button"
                onClick={() => setActiveKpiModal('movement')}
                className="rounded-2xl pms-kpi border border-white/10 hover:border-amber-400/45 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Toplam Hareket</span><span className="text-[10px] text-gray-300">Detay →</span></div>
                <div className="font-serif text-base font-bold text-white mt-1 whitespace-nowrap">{todayInCount} Giriş / {todayOutCount} Çıkış</div>
              </button>
              {isPatron && (
              <button
                type="button"
                onClick={() => setActiveKpiModal('daily')}
                className="rounded-2xl pms-kpi border border-emerald-400/30 hover:border-emerald-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Günlük Otel + Arka Bahçe</span><span className="text-[10px] text-emerald-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-emerald-300 mt-1 whitespace-nowrap">₺{dailyIncome.toLocaleString('tr-TR')}</div>
                <div className="text-[10px] text-gray-300 mt-0.5 whitespace-nowrap">Otel: ₺{dailyHotelIncome.toLocaleString('tr-TR')} • Bahçe: ₺{dailyGardenIncome.toLocaleString('tr-TR')}</div>
              </button>
              )}
              {isPatron && (
              <button
                type="button"
                onClick={() => setActiveKpiModal('monthly')}
                className="rounded-2xl pms-kpi border border-amber-400/30 hover:border-amber-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Aylık Ciro</span><span className="text-[10px] text-amber-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-amber-300 mt-1 whitespace-nowrap">₺{Math.round(monthlyRevenue).toLocaleString('tr-TR')}</div>
                {(monthlyRevenueEur > 0 || monthlyRevenueUsd > 0) && (
                  <div className="text-[10px] text-amber-200 mt-0.5">
                    {monthlyRevenueEur > 0 ? `+ €${monthlyRevenueEur.toFixed(2)} ` : ''}
                    {monthlyRevenueUsd > 0 ? `+ $${monthlyRevenueUsd.toFixed(2)}` : ''}
                  </div>
                )}
              </button>
              )}
              <button
                type="button"
                onClick={() => setActiveKpiModal('remaining')}
                className="rounded-2xl pms-kpi border border-rose-400/30 hover:border-rose-300 p-3.5 text-left "
              >
                <div className="text-gray-400 flex justify-between items-center"><span>Kalan Tahsilat</span><span className="text-[10px] underline text-rose-300">Detay →</span></div>
                <div className="font-serif text-xl font-bold text-rose-300 mt-1 whitespace-nowrap">₺{totalRemaining.toLocaleString('tr-TR')}</div>
                <div className="text-[10px] text-gray-400 mt-0.5">
                  {remainingRows.length} Rezervasyon
                  {totalRemainingEur > 0 ? ` • €${totalRemainingEur.toFixed(0)}` : ''}
                  {totalRemainingUsd > 0 ? ` • $${totalRemainingUsd.toFixed(0)}` : ''}
                </div>
              </button>
            </div>

            {/* Canlı Giriş / Çıkış Saat Hatırlatmaları (Saat 11:00 & 12:00/13:00 Kurallı) */}
            {(() => {
              const dueCheckouts = reservations.filter((r) => r.status === 'checked_in' && r.check_out <= todayStr);
              const todayCheckins = reservations.filter((r) => r.status === 'confirmed' && r.check_in === todayStr);
              if (dueCheckouts.length === 0 && todayCheckins.length === 0) return null;
              const fmtG = (r) => r.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.reservation_code;
              return (
                <div className="grid md:grid-cols-2 gap-3.5 text-xs">
                  {/* SOL: BUGÜN ÇIKACAKLAR */}
                  <div className="rounded-3xl bg-[#281e33]/90 border border-rose-400/35 p-3.5 sm:p-4 space-y-2.5 min-w-0 overflow-hidden">
                    <div className="font-bold text-rose-300 text-sm flex flex-wrap items-center justify-between gap-1.5">
                      <span>🚪 Bugün Çıkacaklar ({dueCheckouts.length})</span>
                      <span className="text-[11px] font-normal text-gray-400">Saat: {nowHHMM} • Çıkış: 11:00</span>
                    </div>
                    {dueCheckouts.length === 0 ? (
                      <div className="text-gray-400 py-2">Bugün çıkış bekleyen içeride misafir yok.</div>
                    ) : (
                      <div className="space-y-2">
                        {dueCheckouts.map((r) => {
                          const outT = r.check_out_time || '11:00';
                          const isOverdue = r.check_out < todayStr || nowHHMM >= outT;
                          return (
                            <div key={`co-${r.id}`} className={`rounded-2xl p-3 border flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0 ${isOverdue ? 'bg-rose-950/45 border-rose-400/50' : 'bg-white/[0.06] border-amber-400/25'}`}>
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className={`font-bold break-words ${isOverdue ? 'text-rose-300' : 'text-amber-200'}`}>
                                  {isOverdue ? '🚨 Çıkış Saati Geldi/Geçti!' : `🚪 ${outT} Çıkış`} — Oda {r.rooms?.room_number || r.room_id}
                                </div>
                                <div className="text-white truncate">{fmtG(r)} • 👥 {Math.max(Number(r.guest_count || 0), (r.reservation_guests?.length || guests.filter((g) => g.reservation_id === r.id).length || 0), 1)} kişi • {getChannelLabel(r.channel)}</div>
                              </div>
                              <button type="button" onClick={() => updateReservationStatus(r, 'checked_out')} className="px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold shrink-0 w-full sm:w-auto text-center">
                                🚪 Çıkış Ver
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* SAĞ: BUGÜN GİRİŞ YAPACAKLAR */}
                  <div className="rounded-3xl bg-[#162d4f]/90 border border-sky-400/35 p-3.5 sm:p-4 space-y-2.5 min-w-0 overflow-hidden">
                    <div className="font-bold text-sky-300 text-sm flex flex-wrap items-center justify-between gap-1.5">
                      <span>🛎️ Bugün Giriş Yapacaklar ({todayCheckins.length})</span>
                      <span className="text-[11px] font-normal text-gray-400">Onaylayana kadar oda boş görünür</span>
                    </div>
                    {todayCheckins.length === 0 ? (
                      <div className="text-gray-400 py-2">Bugün için bekleyen yeni giriş yok.</div>
                    ) : (
                      <div className="space-y-2">
                        {todayCheckins.map((r) => {
                          const inT = r.check_in_time || '13:00';
                          const isArrivingNow = nowHHMM >= inT;
                          const rmHk = rooms.find((x) => x.id === r.room_id)?.housekeeping_status;
                          return (
                            <div key={`ci-${r.id}`} className={`rounded-2xl p-3 border flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 min-w-0 ${rmHk && rmHk !== 'clean' ? 'bg-purple-950/40 border-purple-400/50' : isArrivingNow ? 'bg-emerald-950/40 border-emerald-400/45' : 'bg-white/[0.06] border-sky-400/25'}`}>
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className={`font-bold flex flex-wrap items-center gap-1.5 ${isArrivingNow ? 'text-emerald-300' : 'text-sky-200'}`}>
                                  <span>{isArrivingNow ? `🔔 Giriş Saati Geldi (${inT})!` : `⏳ ${inT} Giriş Bekliyor`} — Oda {r.rooms?.room_number || r.room_id}</span>
                                  {rmHk && rmHk !== 'clean' && (
                                    <span className="px-1.5 py-0.5 rounded bg-purple-500/30 border border-purple-400/50 text-purple-200 text-[10px] animate-pulse">
                                      {rmHk === 'dirty' ? '🧹 Temizlik Bitmedi!' : '🔧 Bakımda!'}
                                    </span>
                                  )}
                                </div>
                                <div className="text-white truncate">{fmtG(r)} • 👥 {Math.max(Number(r.guest_count || 0), (r.reservation_guests?.length || guests.filter((g) => g.reservation_id === r.id).length || 0), 1)} kişi • {getChannelLabel(r.channel)}</div>
                              </div>
                              <button type="button" onClick={() => updateReservationStatus(r, 'checked_in')} className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold shrink-0 w-full sm:w-auto text-center">
                                ✅ Giriş Ver
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Çakışma & Oda Değişimi Uyarı Merkezi */}
            {(() => {
              const activePool = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'checked_out');
              const liveOverlaps = [];
              for (let i = 0; i < activePool.length; i += 1) {
                for (let j = i + 1; j < activePool.length; j += 1) {
                  const a = activePool[i];
                  const b = activePool[j];
                  if (a.room_id === b.room_id && a.check_in < b.check_out && a.check_out > b.check_in) {
                    liveOverlaps.push({ a, b });
                  }
                }
              }
              const flaggedNotes = activePool.filter((r) => /çakış|yerleştirildi|oda değiş/i.test(r.notes || ''));
              if (liveOverlaps.length === 0 && flaggedNotes.length === 0) return null;
              const fmtGuest = (r) => r.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.reservation_code;
              const fmtChannel = (ch) => (ch === 'airbnb' ? 'Airbnb' : ch === 'expedia' ? 'Expedia' : ch === 'booking' ? 'Booking' : ch === 'whatsapp' ? 'WhatsApp' : ch === 'phone' ? 'Tel/Rez' : 'Otel Müşterisi');
              const dateFreeRoomsFor = (r) =>
                rooms.filter((rm) => rm.id !== r.room_id && !activePool.some((other) => other.id !== r.id && other.room_id === rm.id && other.check_in < r.check_out && other.check_out > r.check_in));
              const suggestRoomsFor = (r) => {
                const needCap = r.guest_count || r.reservation_guests?.length || 1;
                return dateFreeRoomsFor(r).filter((rm) => (rm.capacity || 2) >= needCap);
              };
              const moveResToRoom = (r, targetRoom, partnerRes = null) => {
                const needCap = r.guest_count || r.reservation_guests?.length || 1;
                const targetCap = targetRoom.capacity || 2;
                const capWarn = targetCap < needCap ? `⚠️ DİKKAT: Misafir ${needCap} kişi, hedef Oda ${targetRoom.room_number || targetRoom.id} kapasitesi ${targetCap} kişilik!` : `✓ Kapasite uygun (${needCap} kişi / ${targetCap} kişilik oda).`;
                setConfirmAction({
                  title: `🔀 Oda Değişimi & Kıyas Onayı (Oda ${r.rooms?.room_number || r.room_id} → Oda ${targetRoom.room_number || targetRoom.id})`,
                  message: `Taşınacak Misafir: ${fmtGuest(r)} (${fmtChannel(r.channel)} • ${needCap} kişi • ${r.check_in} → ${r.check_out})`,
                  details: `Hedef Oda: ${targetRoom.name || `Oda ${targetRoom.room_number}`} (₺${Number(targetRoom.weekday_price || 0).toLocaleString('tr-TR')}/gece)\n${capWarn}${partnerRes ? `\nKarşılaştırma: ${fmtGuest(partnerRes)} (${partnerRes.check_in} → ${partnerRes.check_out}) mevcut odasında kalacak.` : ''}`,
                  confirmLabel: `✅ Evet, ${fmtGuest(r).split(' ')[0]} → Oda ${targetRoom.room_number || targetRoom.id} Taşı`,
                  tone: targetCap < needCap ? 'rose' : 'amber',
                  onConfirm: async () => {
                    const cleanNotes = (r.notes || '').replace(/\s*\([^)]*çakış[^)]*\)/gi, '').trim();
                    const { error } = await supabase.from('reservations').update({ room_id: targetRoom.id, notes: cleanNotes || null }).eq('id', r.id);
                    if (error) { setStatusMsg(`Oda taşıma hatası: ${error.message}`); return; }
                    await recordStaffAction('ODA_DEGISTIR', r.reservation_code, `Oda ${r.room_id} → Oda ${targetRoom.room_number || targetRoom.id}`);
                    setStatusMsg(`✅ ${fmtGuest(r)} → Oda ${targetRoom.room_number || targetRoom.id} taşındı.`);
                    await loadAll();
                  },
                });
              };
              const dismissConflictNote = async (r) => {
                const cleanNotes = (r.notes || '').replace(/\s*\([^)]*çakış[^)]*\)/gi, '').replace(/çakışma uyarısı[:\s]*/gi, '').trim();
                await supabase.from('reservations').update({ notes: cleanNotes || null }).eq('id', r.id);
                setStatusMsg(`✅ ${r.reservation_code} çakışma uyarısı onaylanıp kapatıldı.`);
                await loadAll();
              };
              return (
                <div className="rounded-3xl bg-rose-950/35 border border-rose-400/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-rose-200 text-sm flex items-center gap-2">
                      ⚠️ Çakışma &amp; Oda Değişimi Uyarıları ({liveOverlaps.length} aktif çakışma, {flaggedNotes.length} kaynak uyarısı) — Düzeltilene kadar ekranda kalır
                    </div>
                  </div>
                  {liveOverlaps.map(({ a, b }, idx) => {
                    const altA = suggestRoomsFor(a);
                    const altB = suggestRoomsFor(b);
                    return (
                      <div key={`ov-${idx}`} className="rounded-2xl bg-white/[0.07] border border-rose-400/30 p-3 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-rose-300">🔴 ODA {a.rooms?.room_number || a.room_id} ÇAKIŞMASI</div>
                          <button type="button" onClick={() => { setFocusedResId(a.id); setSelectedRoomModal(a.room_id); }} className="px-3 py-1 rounded-xl bg-rose-500 text-white font-bold">
                            Odayı İncele
                          </button>
                        </div>
                        <div className="text-white">
                          1) <strong>{fmtGuest(a)}</strong> • <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 font-semibold">{fmtChannel(a.channel)}</span> • 👥 {a.guest_count || a.reservation_guests?.length || 1} Kişi • 📥 {a.check_in} {a.check_in_time || '13:00'} → 📤 {a.check_out} {a.check_out_time || '11:00'}
                        </div>
                        <div className="text-amber-200">
                          2) <strong>{fmtGuest(b)}</strong> • <span className="px-1.5 py-0.5 rounded bg-sky-400/20 text-sky-200 font-semibold">{fmtChannel(b.channel)}</span> • 👥 {b.guest_count || b.reservation_guests?.length || 1} Kişi • 📥 {b.check_in} {b.check_in_time || '13:00'} → 📤 {b.check_out} {b.check_out_time || '11:00'}
                        </div>
                        {(altA.length > 0 || altB.length > 0) && (
                          <div className="pt-1.5 border-t border-white/10 flex flex-wrap items-center gap-1.5">
                            <span className="text-emerald-300 font-semibold">💡 Önerilen Uygun Odalar (Kapasite + Tarih Müsait):</span>
                            {altB.slice(0, 4).map((rm) => (
                              <button key={`mb-${rm.id}`} type="button" onClick={() => moveResToRoom(b, rm)} className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-semibold">
                                🔀 {fmtGuest(b).split(' ')[0]} → Oda {rm.room_number} ({rm.capacity} Kişi)
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {flaggedNotes.map((r) => {
                    const alts = suggestRoomsFor(r);
                    const dateFree = alts.length === 0 ? dateFreeRoomsFor(r) : [];
                    const targetRoomNum = (r.notes || '').match(/Oda\s*(\d+)/i)?.[1];
                    const partner = activePool.find((o) =>
                      o.id !== r.id &&
                      ((targetRoomNum && String(o.rooms?.room_number || o.room_id) === String(targetRoomNum) && o.check_in <= r.check_out && o.check_out >= r.check_in) ||
                       (o.room_id === r.room_id && (r.notes || '').toLowerCase().includes((fmtGuest(o).split(' ')[0] || '___').toLowerCase())))
                    );
                    const overlapStart = partner ? (r.check_in > partner.check_in ? r.check_in : partner.check_in) : r.check_in;
                    const overlapEnd = partner ? (r.check_out < partner.check_out ? r.check_out : partner.check_out) : r.check_out;
                    const shownOverlap = overlapStart < overlapEnd ? `${overlapStart} → ${overlapEnd}` : `${r.check_in} → ${r.check_out}`;
                    return (
                      <div key={`fn-${r.id}`} className="rounded-2xl bg-white/[0.07] border border-amber-400/40 p-3.5 text-xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-rose-300 flex flex-wrap items-center gap-2">
                            <span>⚠️ Çakışan Tarih: <span className="text-white underline">{shownOverlap}</span></span>
                            <span className="text-[11px] font-normal text-amber-200">(İlgili Oda: Oda {targetRoomNum || r.rooms?.room_number || r.room_id})</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }} className="px-2.5 py-1 rounded-xl bg-amber-400 text-black font-bold">
                              Odayı İncele
                            </button>
                            <button type="button" onClick={() => dismissConflictNote(r)} className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-emerald-500/25 text-emerald-200 font-semibold">
                              ✅ Onayla
                            </button>
                          </div>
                        </div>

                        <div className="grid md:grid-cols-2 gap-2">
                          {partner && (
                            <div className="rounded-xl bg-rose-950/35 border border-rose-400/30 p-2.5 space-y-0.5">
                              <div className="text-[10px] uppercase tracking-wider text-rose-300 font-bold">1. Mevcut Odadaki Misafir (Oda {partner.rooms?.room_number || partner.room_id})</div>
                              <div className="font-bold text-white">{fmtGuest(partner)} • <span className="text-amber-300">{fmtChannel(partner.channel)}</span></div>
                              <div className="text-gray-300">👥 {partner.guest_count || partner.reservation_guests?.length || 1} Kişi • 📥 {partner.check_in} {partner.check_in_time || '13:00'} → 📤 {partner.check_out} {partner.check_out_time || '11:00'}</div>
                            </div>
                          )}
                          <div className="rounded-xl bg-amber-950/30 border border-amber-400/35 p-2.5 space-y-0.5">
                            <div className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">{partner ? '2. Çakışan / Taşınabilir Misafir' : 'Uyarı Kaydı'} (Şu an: Oda {r.rooms?.room_number || r.room_id})</div>
                            <div className="font-bold text-white">{fmtGuest(r)} • <span className="text-sky-300">{fmtChannel(r.channel)}</span></div>
                            <div className="text-gray-300">👥 {r.guest_count || r.reservation_guests?.length || 1} Kişi • 📥 {r.check_in} {r.check_in_time || '13:00'} → 📤 {r.check_out} {r.check_out_time || '11:00'}</div>
                          </div>
                        </div>

                        <div className="text-[11px] text-gray-300 bg-white/[0.03] rounded-lg px-2.5 py-1.5">📝 {r.notes}</div>

                        <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-emerald-300 font-semibold">💡 {r.check_in} → {r.check_out} İçin {fmtGuest(r).split(' ')[0]} Taşıma Alternatifleri:</span>
                            {alts.length === 0 ? (
                              <>
                                <span className="text-amber-300">Kapasitesi tam uyan yok — Aynı tarihlerde boş diğer odalar:</span>
                                {dateFree.length === 0 ? (
                                  <span className="text-rose-300">Bu tarihlerde tüm odalar dolu.</span>
                                ) : (
                                  dateFree.map((rm) => (
                                    <button key={`df-${r.id}-${rm.id}`} type="button" onClick={() => moveResToRoom(r, rm, partner)} className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 font-semibold">
                                      🔍 Oda {rm.room_number} ({rm.capacity} Kişi • ₺{Number(rm.weekday_price).toLocaleString('tr-TR')})
                                    </button>
                                  ))
                                )}
                              </>
                            ) : (
                              alts.slice(0, 5).map((rm) => (
                                <button key={`alt-${r.id}-${rm.id}`} type="button" onClick={() => moveResToRoom(r, rm, partner)} className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-semibold">
                                  🔍 Oda {rm.room_number} ({rm.capacity} Kişi • ₺{Number(rm.weekday_price).toLocaleString('tr-TR')})
                                </button>
                              ))
                            )}
                          </div>
                          {partner && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sky-300 font-semibold">💡 Alternatif (1. Misafir {fmtGuest(partner).split(' ')[0]} Taşınırsa — {partner.check_in} → {partner.check_out}):</span>
                              {suggestRoomsFor(partner).slice(0, 4).map((rm) => (
                                <button key={`pt-${partner.id}-${rm.id}`} type="button" onClick={() => moveResToRoom(partner, rm, r)} className="px-2 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-400/40 text-indigo-200 font-semibold">
                                  🔍 {fmtGuest(partner).split(' ')[0]} → Oda {rm.room_number} ({rm.capacity} Kişi)
                                </button>
                              ))}
                              {suggestRoomsFor(partner).length === 0 && (
                                <span className="text-gray-400">1. misafirin tüm tarihleri için kapasitesi uygun başka boş oda yok.</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* 10 Oda Matrisi */}
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-lg font-bold text-white">Moda Suite 10 Oda Detaylı Matrisi (Bugün: {todayStr})</h2>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {[
                    { id: 'all', label: `Tümü (${rooms.length})` },
                    { id: 'occupied', label: `🟢 Dolu (${occupiedToday} Oda • ${occupiedGuestsCount} Kişi)` },
                    { id: 'vacant', label: `⚪ Boş & Temiz (${vacantCleanCount})` },
                    { id: 'today_in', label: `🛎️ Bugün Girecekler (${todayInCount})` },
                    { id: 'today_out', label: `🚪 Bugün Çıkacaklar (${todayOutCount})` },
                    { id: 'today', label: '🔔 Giriş/Çıkış' },
                    { id: 'cleaning', label: `🧹 Temizlikte (${dirtyCount})` },
                    { id: 'unpaid', label: '💳 Kalan Ödemeli' },
                    { id: 'kbs_missing', label: '🚨 KBS / Kimlik Eksik' },
                    { id: 'short_stay', label: '⏱️ Kısa Konaklama' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRoomFilter(f.id)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold transition ${roomFilter === f.id ? 'bg-emerald-500 text-black font-bold shadow' : 'bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10'}`}
                    >
                      {f.label}
                    </button>
                  ))}
                  <input
                    type="search"
                    value={pmsSearch}
                    onChange={(e) => setPmsSearch(e.target.value)}
                    placeholder="🔍 Oda, misafir, tel, kod ara..."
                    className="px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white placeholder-gray-400 text-xs w-full sm:w-56"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewBookingForm((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 text-black font-bold"
                  >
                    {showNewBookingForm ? '✕ Formu Gizle' : '+ Yeni Otel Rezervasyonu'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-xs">
                {rooms
                  .filter((rm) => {
                    const activeRes = reservations.find((r) => r.room_id === rm.id && isResActiveNow(r));
                  const todayIncoming = !activeRes
                    ? reservations.find((r) => r.room_id === rm.id && r.status === 'confirmed' && r.check_in === todayStr)
                    : null;
                    if (roomFilter === 'occupied') return Boolean(activeRes);
                    if (roomFilter === 'vacant') return !activeRes && rm.housekeeping_status === 'clean';
                    if (roomFilter === 'today_in') return reservations.some((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.check_in === todayStr);
                    if (roomFilter === 'today_out') return reservations.some((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.check_out === todayStr);
                    if (roomFilter === 'today') return reservations.some((r) => r.room_id === rm.id && r.status !== 'cancelled' && (r.check_in === todayStr || r.check_out === todayStr));
                    if (roomFilter === 'cleaning') return Boolean(rm.housekeeping_status && rm.housekeeping_status !== 'clean');
                    if (roomFilter === 'unpaid') return Boolean(activeRes && isHotelCollectedChannel(activeRes.channel) && Number(activeRes.remaining_balance || 0) > 0);
                    if (roomFilter === 'kbs_missing') {
                      if (!activeRes) return false;
                      const rG = activeRes.reservation_guests || [];
                      return rG.length === 0 || rG.some((g) => !g.id_number || !g.kbs_reported);
                    }
                    if (roomFilter === 'short_stay') return Boolean(activeRes && isShortStayRes(activeRes));
                    const q = pmsSearch.trim().toLowerCase();
                    if (q) {
                      const rList = [activeRes, todayIncoming].filter(Boolean);
                      const hay = [
                        `oda ${rm.room_number}`,
                        rm.name || '',
                        ...rList.flatMap((r) => [
                          r.reservation_code || '',
                          r.notes || '',
                          ...(r.reservation_guests || []).flatMap((g) => [g.full_name || '', g.phone || '', g.id_number || '']),
                        ]),
                      ].join(' ').toLowerCase();
                      if (!hay.includes(q)) return false;
                    }
                    return true;
                  })
                  .map((rm) => {
                  const activeRes = reservations.find((r) => r.room_id === rm.id && isResActiveNow(r));
                  const todayIncoming = !activeRes
                    ? reservations.find((r) => r.room_id === rm.id && r.status === 'confirmed' && r.check_in === todayStr)
                    : null;
                  const resGuests = activeRes?.reservation_guests || [];
                  const primaryGuest = resGuests.find((g) => g.is_primary_guest) || resGuests[0];
                  const guestNames = resGuests.map((g) => g.full_name).filter(Boolean).join(' & ');
                  const nat = (primaryGuest?.nationality || 'TR').toUpperCase();
                  const flag = nat.includes('TR') || nat.includes('TÜRK') ? '🇹🇷' : nat.includes('RU') ? '🇷🇺' : nat.includes('DE') || nat.includes('ALM') ? '🇩🇪' : nat.includes('US') || nat.includes('ABD') ? '🇺🇸' : nat.includes('GB') || nat.includes('İNG') ? '🇬🇧' : nat.includes('FR') ? '🇫🇷' : nat.includes('SA') ? '🇸🇦' : '🌍';
                  const maleCnt = resGuests.filter((g) => g.gender === 'erkek').length;
                  const femaleCnt = resGuests.filter((g) => g.gender === 'kadin').length;
                  const hkSt = rm.housekeeping_status || 'clean';
                  const isHkPending = hkSt !== 'clean';
                  const hkShortLabel = hkSt === 'dirty' ? '🧹 Temizlik' : hkSt === 'maintenance' ? '🔧 Bakım' : hkSt === 'inspecting' ? '🔔 İstek' : '';
                  const statusBadge = !activeRes
                    ? hkSt === 'dirty'
                      ? (todayIncoming ? `🧹 Temizlikte (${todayIncoming.check_in_time || '13:00'} Giriş!)` : '🧹 Temizlik Bekliyor')
                      : hkSt === 'maintenance'
                      ? (todayIncoming ? `🔧 Bakımda (${todayIncoming.check_in_time || '13:00'} Giriş!)` : '🔧 Bakımda')
                      : hkSt === 'inspecting'
                      ? (todayIncoming ? `🔔 İstek / Kontrol (${todayIncoming.check_in_time || '13:00'} Giriş!)` : '🔔 İstek / Kontrol')
                      : todayIncoming
                      ? `🛎️ Giriş Bekliyor (${todayIncoming.check_in_time || '13:00'})`
                      : '🟢 Müsait'
                    : activeRes.status === 'blocked'
                    ? '🔒 Satışa Kapalı'
                    : activeRes.check_out === todayStr
                    ? '🚪 Bugün 11:00 Çıkış'
                    : activeRes.status === 'checked_in'
                    ? '🔴 İçeride'
                    : '🔔 Giriş Bekliyor';
                  const channelLabel = getChannelLabel(activeRes?.channel);
                  const rawTxt = (activeRes?.raw_excel_text || activeRes?.notes || '').trim();
                  const timeMatch = rawTxt.match(/(?:saat\s*)?\b([01]?\d|2[0-3]):([0-5]\d)\b|\bsaat\s*\b([01]?\d|2[0-3])\.([0-5]\d)\b/i);
                  const inTime = activeRes?.check_in_time || (timeMatch ? `${(timeMatch[1] || timeMatch[3]).padStart(2, '0')}:${timeMatch[2] || timeMatch[4]}` : '13:00');
                  const outTime = activeRes?.check_out_time || '11:00';
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      onClick={() => {
                        setFocusedResId(null);
                        const tomorrowStr = toLocalDateStr(new Date(nowObj.getTime() + 86400000));
                        setNewRes({
                          ...newRes,
                          room_id: rm.id,
                          check_in: todayStr,
                          check_out: tomorrowStr,
                          guest_name: '',
                          phone: '',
                          other_guests: '',
                          paid_amount: 0,
                          notes: '',
                          guest_paid_total: getNightlyPriceForDate(rm, todayStr),
                        });
                        setSelectedRoomModal(rm.id);
                      }}
                      className={`rounded-3xl overflow-hidden p-5 text-left border shadow-xl shadow-black/35 transition-all duration-200 hover:-translate-y-0.5 flex flex-col justify-between min-h-[255px] relative ${
                        activeRes
                          ? 'bg-gradient-to-br from-rose-600/25 via-[#2a1525]/95 to-[#1f1224]/95 border-rose-400/70 hover:border-rose-300'
                          : hkSt === 'dirty'
                          ? 'bg-gradient-to-br from-fuchsia-500/30 via-purple-600/25 to-violet-900/45 border-fuchsia-300/80 hover:border-fuchsia-200'
                          : hkSt === 'maintenance' || hkSt === 'inspecting'
                          ? 'bg-gradient-to-br from-amber-500/25 via-orange-600/20 to-[#241a10]/95 border-amber-400/75 hover:border-amber-300'
                          : todayIncoming
                          ? 'bg-gradient-to-br from-sky-500/30 via-blue-600/22 to-indigo-800/40 border-sky-300/80 hover:border-sky-200'
                          : 'bg-gradient-to-br from-emerald-500/22 via-teal-600/18 to-[#132a47]/95 border-emerald-400/65 hover:border-emerald-300'
                      }`}
                    >
                      <div className={`absolute top-0 left-0 right-0 h-1.5 ${activeRes ? 'bg-gradient-to-r from-rose-400 to-red-500' : hkSt === 'dirty' ? 'bg-gradient-to-r from-fuchsia-400 via-purple-300 to-pink-400' : isHkPending ? 'bg-gradient-to-r from-amber-400 to-orange-400' : todayIncoming ? 'bg-gradient-to-r from-sky-300 via-cyan-300 to-blue-400' : 'bg-gradient-to-r from-emerald-400 to-teal-400'}`} />
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {renderRoomThumb(rm.room_number || rm.id, 'w-12 h-12')}
                            <div className="min-w-0">
                              <div className="font-serif font-bold text-white text-base sm:text-lg leading-snug">{rm.name || `Oda ${rm.room_number}`}</div>
                              <div className="text-[11px] text-gray-200">Kapasite: {rm.capacity} Kişi • <strong className="text-amber-300">₺{getNightlyPriceForDate(rm, todayStr).toLocaleString('tr-TR')}/gece</strong></div>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold whitespace-nowrap shadow-sm ${activeRes ? 'bg-rose-500 text-white' : hkSt === 'dirty' ? 'bg-fuchsia-400 text-slate-950' : isHkPending ? 'bg-amber-400 text-slate-950' : todayIncoming ? 'bg-sky-400 text-slate-950' : 'bg-emerald-400 text-slate-950'}`}>
                              {statusBadge}
                            </span>
                            {activeRes && isHkPending && (
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold whitespace-nowrap ${hkSt === 'dirty' ? 'bg-fuchsia-400/90 text-slate-950' : 'bg-amber-400/90 text-slate-950'}`}>
                                {hkShortLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {activeRes ? (
                        <div className="space-y-2.5 pt-2.5 border-t border-white/10">
                          {/* Mini Müşteri Yüz Portreleri + İsimler + Kimlik/Uyruk/Doğum/Cinsiyet */}
                          <div className="flex items-start gap-2.5">
                            <div className="flex -space-x-2 shrink-0">
                              {(resGuests.length > 0 ? resGuests.slice(0, 3) : [{ id: 'g0', full_name: guestNames || 'M' }]).map((g, gi) => {
                                const gImgs = parseGuestImages(g.id_document_path);
                                return gImgs.face ? (
                                  <img key={g.id || gi} src={gImgs.face} alt={g.full_name} className="w-11 h-12 rounded-xl object-cover border-2 border-emerald-400/70 shadow-md" />
                                ) : (
                                  <div key={g.id || gi} className="w-11 h-12 rounded-xl bg-gradient-to-br from-amber-500/30 to-emerald-600/30 border border-amber-400/40 flex items-center justify-center text-[11px] font-bold text-white">
                                    {(g.full_name || 'M').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                                  </div>
                                );
                              })}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="font-bold text-white text-sm truncate">{guestNames || rawTxt || activeRes.reservation_code} {flag}</div>
                              <div className="text-[11px] text-emerald-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>👥 {Math.max(Number(activeRes.guest_count || 0), resGuests.length || 0, 1)} Kişi</span>
                                {(maleCnt > 0 || femaleCnt > 0) && <span>(👨 {maleCnt}E • 👩 {femaleCnt}K)</span>}
                                {activeRes.status !== 'blocked' && (resGuests.length === 0 || resGuests.some((g) => !g.id_number)) && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[9px] font-bold">
                                    🪪 Kimlik Eksik
                                  </span>
                                )}
                              </div>
                              {resGuests.length > 0 && (
                                <div className="space-y-0.5 pt-0.5">
                                  {resGuests.slice(0, 3).map((g, gi) => (
                                    <div key={g.id || gi} className="text-[10px] text-gray-300 truncate bg-white/[0.03] rounded px-1.5 py-0.5">
                                      <strong className="text-amber-200">{(g.full_name || '').split(' ')[0]}</strong>
                                      {' • '}
                                      <span>{g.nationality || 'TR'}</span>
                                      {g.id_number ? ` • ${g.id_type === 'PASAPORT' ? 'Pas:' : 'TC:'} ${g.id_number}` : ''}
                                      {g.birth_date ? ` • 🎂 ${g.birth_date}` : ''}
                                      {g.gender && g.gender !== 'belirtilmedi' ? ` • ${g.gender === 'kadin' ? '♀K' : '♂E'}` : ''}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Giriş / Çıkış & Kanal */}
                          <div className="rounded-xl bg-white/[0.06] border border-white/5 px-2.5 py-2 space-y-1 text-[11px]">
                            <div className="flex justify-between items-center text-amber-200 font-semibold">
                              <span>📥 Giriş: {activeRes.check_in} ({inTime})</span>
                              <span>📤 Çıkış: {activeRes.check_out} ({outTime})</span>
                            </div>
                            <div className="flex justify-between items-center text-gray-300 gap-1 flex-wrap">
                              <span className="px-2 py-0.5 rounded bg-white/10 text-amber-200 font-semibold">{channelLabel}</span>
                              <span className="px-1.5 py-0.5 rounded bg-white/5 text-sky-200 text-[10px]">
                                {activeRes.payment_collector === 'hotel_pos' ? '💳 POS' : activeRes.payment_collector === 'hotel_iban_gulex' ? '🏢 Gulex IBAN' : activeRes.payment_collector === 'hotel_iban_nurcan' ? '👤 Nurcan IBAN' : activeRes.payment_collector === 'hotel_iban' ? '🏦 IBAN' : activeRes.payment_collector === 'airbnb_payout' || activeRes.payment_collector === 'expedia_payout' || !isHotelCollectedChannel(activeRes.channel) ? '🌐 Platform' : '💵 Nakit'}
                              </span>
                              <span className="text-emerald-300">
                                Bahçe: ₺{Number(activeRes.folio_extras_total || 0).toLocaleString('tr-TR')}
                                {(() => {
                                  const paidExt = ledger
                                    .filter((l) => l.entry_type === 'gelir' && String(l.description || '').includes(activeRes.reservation_code) && (l.category === 'bahce' || l.category === 'oda_ekstra' || /bahçe|bahce|ekstra/i.test(l.description || '')))
                                    .reduce((s, l) => s + Number(l.amount || 0), 0);
                                  return paidExt > 0 ? ` (Ödenen: ₺${paidExt.toLocaleString('tr-TR')})` : '';
                                })()}
                              </span>
                            </div>
                            {(() => {
                              const rLedCnt = ledger.filter((l) => l.entry_type === 'gelir' && String(l.description || '').includes(activeRes.reservation_code)).length;
                              if (rLedCnt === 0) return null;
                              return (
                                <div className="text-[10px] text-sky-200/90 pt-0.5">
                                  🧾 Kasa / Bahçe Hareketi: <strong>{rLedCnt} işlem</strong> (detay için tıklayın)
                                </div>
                              );
                            })()}
                            <div className="flex justify-between items-center text-[10px] pt-1 border-t border-white/5 text-gray-300 gap-1 flex-wrap">
                              <span>Tutar: <strong className="text-white">{currencySymbol(activeRes.currency)}{Number(activeRes.guest_paid_total || 0).toLocaleString('tr-TR')}</strong></span>
                              <span>Ödenen: <strong className="text-emerald-300">{currencySymbol(activeRes.currency)}{Number(activeRes.paid_amount || 0).toLocaleString('tr-TR')}</strong></span>
                              <span>
                                {!isHotelCollectedChannel(activeRes.channel) ? (
                                  <strong className="text-emerald-300">✓ Platform Ödemeli</strong>
                                ) : (
                                  <>Kalan: <strong className={Number(activeRes.remaining_balance || 0) > 0 ? 'text-rose-300' : 'text-emerald-300'}>{currencySymbol(activeRes.currency)}{Number(activeRes.remaining_balance || 0).toLocaleString('tr-TR')}</strong></>
                                )}
                              </span>
                            </div>
                          </div>

                          {rawTxt && rawTxt !== guestNames && (
                            <div className="text-[10px] text-gray-300 truncate bg-white/[0.03] rounded-lg px-2 py-1" title={rawTxt}>📝 {rawTxt}</div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 pt-3 border-t border-white/10">
                          <div className={`rounded-xl p-3 flex items-center justify-between gap-2 ${hkSt === 'dirty' ? 'bg-purple-500/15 border border-purple-400/35' : isHkPending ? 'bg-amber-500/15 border border-amber-400/35' : todayIncoming ? 'bg-sky-500/10 border border-sky-400/30' : 'bg-emerald-500/10 border border-emerald-400/20'}`}>
                            <div className="min-w-0">
                              <div className={`font-bold text-sm ${hkSt === 'dirty' ? 'text-purple-200' : isHkPending ? 'text-amber-200' : todayIncoming ? 'text-sky-200' : 'text-emerald-300'}`}>
                                {hkSt === 'dirty'
                                  ? (todayIncoming ? `🧹 KİRLİ ODA • Bugün ${todayIncoming.check_in_time || '13:00'} Giriş!` : '🧹 KİRLİ ODA • Temizlik Bekliyor')
                                  : hkSt === 'maintenance'
                                  ? (todayIncoming ? `🔧 BAKIMDA • Bugün ${todayIncoming.check_in_time || '13:00'} Giriş!` : '🔧 Oda Bakımda')
                                  : hkSt === 'inspecting'
                                  ? (todayIncoming ? `🔔 İSTEK / KONTROL • Bugün ${todayIncoming.check_in_time || '13:00'} Giriş!` : '🔔 Oda İstek / Kontrol Bekliyor')
                                  : todayIncoming
                                  ? `Şu An Boş • 🛎️ Bugün ${todayIncoming.check_in_time || '13:00'} Giriş`
                                  : 'Müsait Suit • Hemen Girişe Hazır'}
                              </div>
                              <div className="text-[11px] text-gray-300 mt-0.5 truncate">
                                {todayIncoming
                                  ? `${todayIncoming.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || todayIncoming.reservation_code} (${todayIncoming.guest_count || 1} kişi • ${getChannelLabel(todayIncoming.channel)})`
                                  : isHkPending
                                  ? 'Temizlik / kontrol tamamlanmadan girişe verilmemeli'
                                  : 'Walk-in / WhatsApp / OTA için anında açılabilir'}
                              </div>
                              {!todayIncoming && (() => {
                                const nextUp = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.status !== 'checked_out' && r.status !== 'blocked' && r.check_in > todayStr);
                                if (!nextUp) return null;
                                const upGuest = nextUp.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || nextUp.raw_excel_text || nextUp.reservation_code;
                                return (
                                  <div className="mt-1.5 px-2 py-1 rounded-lg bg-amber-400/15 border border-amber-400/35 text-[10px] text-amber-200 font-semibold truncate">
                                    📅 Yaklaşan: {fmtDateTR(nextUp.check_in)} → {fmtDateTR(nextUp.check_out)} • {upGuest}
                                  </div>
                                );
                              })()}
                              {todayIncoming && (
                                <div className="text-[10px] text-sky-200/90 mt-1 flex flex-wrap gap-x-2">
                                  <span>Tutar: <strong className="text-white">{currencySymbol(todayIncoming.currency)}{Number(todayIncoming.guest_paid_total || 0).toLocaleString('tr-TR')}</strong></span>
                                  <span>Ödenen: <strong className="text-emerald-300">{currencySymbol(todayIncoming.currency)}{Number(todayIncoming.paid_amount || 0).toLocaleString('tr-TR')}</strong></span>
                                  <span>{!isHotelCollectedChannel(todayIncoming.channel) ? '✓ Platform Ödemeli' : `Kalan: ${currencySymbol(todayIncoming.currency)}${Number(todayIncoming.remaining_balance || 0).toLocaleString('tr-TR')}`}</span>
                                </div>
                              )}
                            </div>
                            <span className={`font-bold text-xs shrink-0 ${todayIncoming ? 'text-sky-300' : 'text-emerald-300'}`}>Bahçe: ₺0</span>
                          </div>
                        </div>
                      )}

                      <div className="text-[11px] text-amber-300 pt-2.5 border-t border-white/10 flex justify-between items-center">
                        <span>
                          {activeRes
                            ? activeRes.status === 'blocked'
                              ? '🔒 Satışa Kapalı (Blokaj)'
                              : '🛏️ Konaklamada (Dolu)'
                            : rm.housekeeping_status === 'clean'
                            ? '✨ Temiz & Hazır'
                            : rm.housekeeping_status === 'dirty'
                            ? '🧹 Temizlik Bekliyor'
                            : '🔧 Bakımda'}
                        </span>
                        <span className="underline font-semibold">Detay &amp; Kimlik Box →</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
              </>
            )}

            {/* 7 Günlük Moda Suites Doluluk & Blokaj Çizelgesi */}
            {(() => {
              const ganttNode = (
            <div className={ganttFullscreen ? 'fixed inset-0 z-40 w-screen h-screen bg-gradient-to-br from-[#16274a] via-[#182a50] to-[#142344] p-3 sm:p-6 overflow-auto space-y-4' : 'rounded-3xl bg-[#182a50]/90 border border-white/10 p-4 sm:p-6 space-y-4 shadow-2xl'}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                    <span>📅</span> {ganttMode === 'month' ? `${ganttMonthStr} Tam Ay (${ganttDays.length} Gün)` : `${ganttSpan} Günlük`} Moda Suites Doluluk &amp; Blokaj Çizelgesi
                  </h2>
                  <button
                    type="button"
                    onClick={() => setGanttFullscreen((f) => !f)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition ${ganttFullscreen ? 'bg-rose-500 text-white border-rose-400' : 'bg-white/10 hover:bg-white/15 border-white/15 text-amber-200'}`}
                  >
                    {ganttFullscreen ? '✕ Küçült' : '⛶ Tam Ekran'}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => ganttScrollRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
                      title="Sola Kaydır"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      onClick={() => ganttScrollRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
                      title="Sağa Kaydır"
                    >
                      ▶
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        if (ganttMode === 'month') {
                          const [y, m] = ganttMonthStr.split('-').map(Number);
                          const prev = new Date(y, m - 2, 1);
                          setGanttMonthStr(`${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`);
                        } else {
                          setGanttOffset((v) => v - ganttSpan);
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold"
                    >
                      ◀
                    </button>
                    <button
                      type="button"
                      onClick={() => { setGanttMode('span'); setGanttOffset(0); setGanttMonthStr(todayStr.slice(0, 7)); }}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-emerald-500 hover:text-black text-emerald-300 font-bold"
                    >
                      Bugün
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (ganttMode === 'month') {
                          const [y, m] = ganttMonthStr.split('-').map(Number);
                          const nxt = new Date(y, m, 1);
                          setGanttMonthStr(`${nxt.getFullYear()}-${String(nxt.getMonth() + 1).padStart(2, '0')}`);
                        } else {
                          setGanttOffset((v) => v + ganttSpan);
                        }
                      }}
                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold"
                    >
                      ▶
                    </button>
                    <input
                      type="date"
                      title="Nokta Atışı Tarihe Git"
                      value={ganttDays[0] || todayStr}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const diff = Math.round((new Date(`${e.target.value}T12:00:00`) - new Date(`${todayStr}T12:00:00`)) / 86400000);
                        setGanttMode('span');
                        setGanttOffset(diff);
                      }}
                      className="rounded-lg bg-black/60 border border-emerald-400/40 px-2 py-0.5 text-emerald-200 font-semibold"
                    />
                    {[1, 7, 14, 30].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => { setGanttMode('span'); setGanttSpan(sp); }}
                        className={`px-2 py-1 rounded-lg font-bold ${ganttMode === 'span' && ganttSpan === sp ? 'bg-emerald-500 text-black' : 'bg-white/5 text-gray-300 border border-white/10'}`}
                      >
                        {sp}G
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setGanttMode('month')}
                      className={`px-2.5 py-1 rounded-lg font-bold ${ganttMode === 'month' ? 'bg-amber-400 text-black' : 'bg-white/5 text-amber-200 border border-amber-400/25'}`}
                    >
                      📅 Ay Tam (1–31)
                    </button>
                    {ganttMode === 'month' && (
                      <input
                        type="month"
                        value={ganttMonthStr}
                        onChange={(e) => e.target.value && setGanttMonthStr(e.target.value)}
                        className="rounded-lg bg-black/60 border border-amber-400/35 px-2 py-0.5 text-amber-200 font-semibold"
                      />
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-gray-400 hidden xl:inline">Hücreye tıklayarak o tarih için hızlı rezervasyon veya oda detayı açabilirsiniz</span>
                  <button
                    type="button"
                    onClick={() => {
                      const headers = ['Oda Adı', 'Bugünkü Misafir', ...ganttDays];
                      const rows = rooms.map((rm) => {
                        const todayRes = reservations.find((r) => r.room_id === rm.id && isResActiveNow(r));
                        const whoToday = todayRes ? (guests.filter((g) => g.reservation_id === todayRes.id).map((g) => g.full_name).join(' & ') || todayRes.raw_excel_text || todayRes.notes || todayRes.reservation_code) : 'Müsait';
                        const cells = ganttDays.map((d) => {
                          const stay = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && !(r.status === 'checked_out' && d >= todayStr) && r.check_in <= d && r.check_out > d);
                          const out = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.check_out === d);
                          const outName = out ? (guests.filter((g) => g.reservation_id === out.id).map((g) => g.full_name).join(' & ') || out.raw_excel_text || out.reservation_code) : '';
                          if (stay) {
                            const gN = guests.filter((g) => g.reservation_id === stay.id).map((g) => g.full_name).join(' & ') || stay.raw_excel_text || getChannelLabel(stay.channel);
                            const lbl = stay.status === 'blocked' ? 'Blokaj' : stay.status === 'checked_in' ? 'Dolu' : 'Rezerve';
                            return out ? `Çıkış (${outName} ${out.check_out_time || '11:00'}) → ${lbl} (${gN} ${stay.check_in_time || '13:00'})` : `${lbl} (${gN})`;
                          }
                          if (out) return `Çıkış: ${outName} (${d === todayStr && rm.housekeeping_status !== 'clean' ? (rm.housekeeping_status === 'dirty' ? 'Temizlik Bekliyor' : 'Bakımda') : `${out.check_out_time || '11:00'} Sonrası BOŞ`})`;
                          return d === todayStr && rm.housekeeping_status && rm.housekeeping_status !== 'clean'
                            ? (rm.housekeeping_status === 'dirty' ? 'Temizlik' : rm.housekeeping_status === 'maintenance' ? 'Bakım' : 'Kontrol')
                            : 'Boş';
                        });
                        return [rm.name || `Oda ${rm.room_number}`, whoToday, ...cells];
                      });
                      const tag = ganttMode === 'month' ? ganttMonthStr : `${ganttSpan}gunluk`;
                      downloadCsv(`modasuite-${tag}-doluluk-${ganttDays[0]}.csv`, headers, rows);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 font-bold"
                  >
                    📊 Excel (CSV)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const ths = ganttDays.map((d) => `<th>${fmtShortDateTR(d)}</th>`).join('');
                      const trs = rooms.map((rm) => {
                        const tds = ganttDays.map((d) => {
                          const stay = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && !(r.status === 'checked_out' && d >= todayStr) && r.check_in <= d && r.check_out > d);
                          const out = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.check_out === d);
                          const outName = out ? (guests.filter((g) => g.reservation_id === out.id).map((g) => g.full_name).join(' & ') || out.raw_excel_text || out.reservation_code) : '';
                          if (stay) {
                            const gN = guests.filter((g) => g.reservation_id === stay.id).map((g) => g.full_name).join(' & ') || stay.raw_excel_text || getChannelLabel(stay.channel);
                            const lbl = stay.status === 'blocked' ? 'Blokaj' : stay.status === 'checked_in' ? 'Dolu' : 'Rezerve';
                            if (out) {
                              return `<td><div style="color:#b45309;font-size:10px;"><strong>Çıkış (${out.check_out_time || '11:00'}):</strong> ${outName}</div><div style="margin-top:2px;"><strong>${lbl} (${stay.check_in_time || '13:00'}):</strong> ${gN}</div></td>`;
                            }
                            return `<td><strong>${lbl}</strong><br/><small>${gN}</small></td>`;
                          }
                          if (out) return `<td><strong>Çıkış (${out.check_out_time || '11:00'})</strong><br/><small>${outName}</small><br/>${d === todayStr && rm.housekeeping_status === 'dirty' ? '<small style="color:#7e22ce;font-weight:700;">🧹 Temizlik Bekliyor</small>' : '<small style="color:#059669;font-weight:700;">11:00 Sonrası BOŞ</small>'}</td>`;
                          return `<td style="color:#888">${d === todayStr && rm.housekeeping_status && rm.housekeeping_status !== 'clean' ? (rm.housekeeping_status === 'dirty' ? 'Temizlik' : rm.housekeeping_status === 'maintenance' ? 'Bakım' : 'Kontrol') : 'Boş'}</td>`;
                        }).join('');
                        return `<tr><td><strong>${rm.name || `Oda ${rm.room_number}`}</strong></td>${tds}</tr>`;
                      }).join('');
                      const spanTitle = ganttMode === 'month' ? `${ganttMonthStr} Tam Ay (${ganttDays.length} Günlük)` : `${ganttSpan} Günlük`;
                      const rangeSub = ganttDays.length === 1 ? `${fmtDateTR(ganttDays[0])} Tarihli Günlük Çizelge` : `${fmtDateTR(ganttDays[0])} → ${fmtDateTR(ganttDays[ganttDays.length - 1])}`;
                      printHtmlReport(`${spanTitle} Moda Suites Doluluk & Blokaj Çizelgesi`, rangeSub, `<table><thead><tr><th>Oda</th>${ths}</tr></thead><tbody>${trs}</tbody></table>`);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-bold"
                  >
                    🖨️ Yazdır / PDF
                  </button>
                </div>
              </div>
              {/* MOBİL GÜNLÜK ODA KARTLARI (md:hidden) */}
              <div className="md:hidden space-y-3">
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {ganttDays.map((d) => {
                    const activeD = ganttDays.includes(mobileGanttDay) ? mobileGanttDay : ganttDays[0];
                    const isSel = d === activeD;
                    return (
                      <button
                        key={`m-${d}`}
                        type="button"
                        onClick={() => setMobileGanttDay(d)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition ${
                          isSel
                            ? 'bg-emerald-500 text-black border-emerald-400 shadow'
                            : 'bg-white/[0.04] border-white/10 text-gray-300'
                        }`}
                      >
                        {d === todayStr ? `Bugün (${fmtShortDateTR(d)})` : fmtShortDateTR(d)}
                      </button>
                    );
                  })}
                </div>
                <div className="space-y-2">
                  {(() => {
                    const d = ganttDays.includes(mobileGanttDay) ? mobileGanttDay : ganttDays[0];
                    return rooms.map((rm) => {
                      const { stayHits, stayHit } = getDayOccupancyForRoom(rm.id, d);
                      const checkoutHit = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.status !== 'no_show' && r.check_out === d && r.check_in !== r.check_out);
                      const fmtWho = (r) => {
                        const gArr = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                        return gArr.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                      };
                      let badgeText = '🟢 Boş';
                      let badgeCls = 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300';
                      let detailLine = `Müsait • ₺${getNightlyPriceForDate(rm, d).toLocaleString('tr-TR')}/gece`;
                      if (stayHits.length > 1) {
                        badgeText = `⚠️ ÇAKIŞMA (${stayHits.length})`;
                        badgeCls = 'bg-rose-600/35 border-rose-400 text-rose-100';
                        detailLine = stayHits.map((s) => `${fmtWho(s)} (${getChannelLabel(s.channel)})`).join(' ⚡ ');
                      } else if (stayHit) {
                        const isOtaSync = String(stayHit.reservation_code || '').startsWith('OTA-') || /not available|unavailable on expedia|takvim blokaj/i.test(stayHit.notes || '');
                        const isAirbnbSync = /airbnb/i.test(stayHit.notes || '') || stayHit.channel === 'airbnb';
                        const isExpediaSync = /expedia/i.test(stayHit.notes || '') || stayHit.channel === 'expedia';
                        const isBlk = stayHit.status === 'blocked' || (isOtaSync && /not available|unavailable/i.test(stayHit.notes || ''));
                        const isIn = stayHit.status === 'checked_in';
                        const isHkToday = d === todayStr && !isBlk && !isIn && rm.housekeeping_status && rm.housekeeping_status !== 'clean';
                        badgeText = isBlk
                          ? (isAirbnbSync ? '🔒 Airbnb Kapalı' : isExpediaSync ? '🔒 Expedia Kapalı' : '🔒 Satışa Kapalı')
                          : isIn ? '🔴 Dolu' : isHkToday ? (rm.housekeeping_status === 'dirty' ? '🧹 Temizlik • Rezerve' : '🔧 Bakım • Rezerve') : '🟡 Rezerve';
                        badgeCls = isBlk ? 'bg-stone-800 border-rose-500/40 text-rose-300' : isIn ? 'bg-rose-500/20 border-rose-400/40 text-rose-200' : isHkToday ? 'bg-purple-500/25 border-purple-400/50 text-purple-200' : 'bg-amber-500/20 border-amber-400/40 text-amber-200';
                        detailLine = isBlk
                          ? (isAirbnbSync ? "Airbnb'de Satışa Kapalı (Elden Satılabilir)" : isExpediaSync ? "Expedia'da Satışa Kapalı (Elden Satılabilir)" : 'Satışa Kapalı (Blokaj)')
                          : `${fmtWho(stayHit)} • ${getChannelLabel(stayHit.channel)} (${fmtShortDateTR(stayHit.check_in)} → ${fmtShortDateTR(stayHit.check_out)})`;
                      } else if (checkoutHit) {
                        const isDirty = d === todayStr && rm.housekeeping_status !== 'clean';
                        const alreadyOut = checkoutHit.status === 'checked_out';
                        const outT = checkoutHit.check_out_time || '11:00';
                        badgeText = isDirty ? (rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : rm.housekeeping_status === 'maintenance' ? '🔧 Bakım' : '🔔 Kontrol') : alreadyOut ? '🟢 Boş' : `🟢 ${outT} Sonrası Boş`;
                        badgeCls = isDirty
                          ? 'bg-purple-500/25 border-purple-400/45 text-purple-200'
                          : alreadyOut
                          ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                          : 'bg-emerald-500/15 border-amber-400/40 text-emerald-200';
                        detailLine = isDirty
                          ? `Çıkan: ${fmtWho(checkoutHit)} • ${rm.housekeeping_status === 'dirty' ? 'Temizlik bekliyor' : rm.housekeeping_status === 'maintenance' ? 'Bakımda' : 'Kontrol bekliyor'}`
                          : alreadyOut
                          ? `Çıkan: ${fmtWho(checkoutHit)} • Oda müsait`
                          : `Çıkacak: ${fmtWho(checkoutHit)} (${outT})`;
                      } else if (d === todayStr && rm.housekeeping_status && rm.housekeeping_status !== 'clean') {
                        badgeText = rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : rm.housekeeping_status === 'maintenance' ? '🔧 Bakım' : '🔔 İstek/Kontrol';
                        badgeCls = rm.housekeeping_status === 'dirty' ? 'bg-purple-500/25 border-purple-400/45 text-purple-200' : 'bg-amber-500/25 border-amber-400/45 text-amber-200';
                        detailLine = rm.housekeeping_status === 'dirty' ? 'Temizlik bekliyor' : rm.housekeeping_status === 'maintenance' ? 'Oda bakımda' : 'İstek / kontrol bekliyor';
                      }
                      return (
                        <div
                          key={`mob-${rm.id}`}
                          onClick={() => {
                            const clickedRes = stayHit || checkoutHit;
                            if (clickedRes) {
                              setFocusedResId(clickedRes.id);
                              setSelectedRoomModal(rm.id);
                            } else {
                              const nextDay = toLocalDateStr(new Date(new Date(`${d}T12:00:00`).getTime() + 86400000));
                              setNewRes((prev) => ({ ...prev, room_id: rm.id, check_in: d, check_out: nextDay, guest_paid_total: getNightlyPriceForDate(rm, d) }));
                              setShowNewBookingForm(true);
                            }
                          }}
                          className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-center justify-between gap-2.5 active:scale-[0.99] transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {renderRoomThumb(rm.room_number || rm.id, 'w-10 h-10')}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{rm.name || `Oda ${rm.room_number}`}</div>
                              <div className="text-[11px] text-gray-300 truncate">{detailLine}</div>
                            </div>
                          </div>
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border shrink-0 ${badgeCls}`}>
                            {badgeText}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              <div ref={ganttScrollRef} className={`hidden md:block overflow-x-auto pb-2 ${ganttFullscreen ? 'max-h-[86vh] overflow-y-auto' : ''}`}>
              <table className={`w-full text-left text-xs border-collapse ${ganttDays.length > 1 ? 'table-fixed' : ''}`}>
                <thead className="sticky top-0 z-30 bg-[#16274a] shadow-md">
                  <tr className="border-b border-white/15">
                    <th className="py-3 pr-4 w-[185px] text-gray-300 font-semibold sticky top-0 left-0 z-40 bg-[#16274a] shadow-[4px_0_12px_rgba(0,0,0,0.45)]">Oda</th>
                    {ganttDays.map((d) => {
                      const dt = new Date(`${d}T12:00:00`);
                      const mon = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'][dt.getMonth()];
                      const wk = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'][dt.getDay()];
                      const dayNum = String(dt.getDate()).padStart(2, '0');
                      const isToday = d === todayStr;
                      return (
                        <th key={d} className={`py-3 px-1.5 text-center whitespace-nowrap ${ganttDays.length === 1 ? 'w-full' : ganttDays.length <= 7 ? 'w-[140px]' : 'w-[132px]'} ${isToday ? 'text-emerald-400 font-bold' : 'text-gray-300 font-semibold'}`}>
                          {isToday ? `Bugün (${dayNum} ${mon})` : `${dayNum} ${mon} ${wk}`}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {rooms.map((rm) => {
                    const getResMini = (res) => {
                      if (!res) return null;
                      const gArr = res.reservation_guests?.length ? res.reservation_guests : guests.filter((g) => g.reservation_id === res.id);
                      const validNames = gArr.map((g) => g.full_name).filter(Boolean);
                      const gNames = validNames.join(' & ');
                      const raw = (res.raw_excel_text || res.notes || '').trim();
                      const who = gNames || raw.split(/\s+/).slice(0, 2).join(' ') || res.reservation_code;
                      const compactWho = validNames.length > 1 ? `${validNames[0]} (+${validNames.length - 1})` : who;
                      const timeMatch = raw.match(/(?:saat\s*)?\b([01]?\d|2[0-3]):([0-5]\d)\b|\bsaat\s*\b([01]?\d|2[0-3])\.([0-5]\d)\b/i);
                      const timeStr = res.check_in_time || (timeMatch ? `${(timeMatch[1] || timeMatch[3]).padStart(2, '0')}:${timeMatch[2] || timeMatch[4]}` : '12:00');
                      const ch = getChannelLabel(res.channel);
                      return { who, compactWho, raw, timeStr, ch };
                    };
                    const todayRes = reservations.find((r) => r.room_id === rm.id && isResActiveNow(r));
                    const todayMini = getResMini(todayRes);
                    return (
                      <tr
                        key={rm.id}
                        onClick={() => {
                          setFocusedResId(null);
                          setNewRes((prev) => ({ ...prev, room_id: rm.id, guest_paid_total: getNightlyPriceForDate(rm, todayStr) }));
                          setSelectedRoomModal(rm.id);
                        }}
                        className="hover:bg-white/[0.03] cursor-pointer transition"
                      >
                        <td className="py-2.5 pr-3 min-w-[170px] max-w-[195px] sticky left-0 z-10 bg-[#182a50] shadow-[4px_0_12px_rgba(0,0,0,0.45)]">
                          <div className="flex items-center gap-2">
                            {renderRoomThumb(rm.room_number || rm.id, 'w-8 h-8')}
                            <div className="font-bold text-white text-sm truncate" title={rm.name}>{rm.name || `Oda ${rm.room_number}`}</div>
                          </div>
                          {todayRes && todayMini ? (
                            <div className="space-y-0.5 mt-0.5">
                              <div className="text-[11px] font-semibold text-emerald-300 truncate">{todayMini.who}</div>
                              <div className="text-[10px] text-gray-300 truncate">
                                Giriş: {fmtShortDateTR(todayRes.check_in)} ({todayMini.timeStr}) → Çıkış: {fmtShortDateTR(todayRes.check_out)} • {todayRes.guest_count || 1} Kişi • {todayMini.ch}
                              </div>
                              {todayMini.raw && todayMini.raw !== todayMini.who && (
                                <div className="text-[10px] text-amber-200/80 truncate" title={todayMini.raw}>📝 {todayMini.raw}</div>
                              )}
                            </div>
                          ) : (
                            <div className={`text-[11px] mt-0.5 ${rm.housekeeping_status === 'dirty' ? 'text-purple-300' : rm.housekeeping_status && rm.housekeeping_status !== 'clean' ? 'text-amber-300' : 'text-gray-400'}`}>
                              {rm.housekeeping_status === 'dirty'
                                ? '🧹 Temizlik Bekliyor'
                                : rm.housekeeping_status === 'maintenance'
                                ? '🔧 Bakımda'
                                : rm.housekeeping_status === 'inspecting'
                                ? '🔔 İstek / Kontrol'
                                : `🟢 Müsait Oda • ₺${getNightlyPriceForDate(rm, todayStr).toLocaleString('tr-TR')}/gece`}
                            </div>
                          )}
                        </td>
                        {ganttDays.map((d) => {
                          const isSingleDay = ganttDays.length === 1;
                          const { stayHits, stayHit, incomingToday } = getDayOccupancyForRoom(rm.id, d);
                          const checkoutHit = reservations.find((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.status !== 'no_show' && r.check_out === d && r.check_in !== r.check_out);
                          const nextUpcoming = isSingleDay
                            ? reservations
                                .filter((r) => r.room_id === rm.id && r.status !== 'cancelled' && r.check_in >= (stayHit ? stayHit.check_out : d) && r.id !== stayHit?.id)
                                .sort((a, b) => a.check_in.localeCompare(b.check_in))[0]
                            : null;
                          let label = '🟢 Boş';
                          let subLine = isSingleDay
                            ? `Müsait • ₺${getNightlyPriceForDate(rm, d).toLocaleString('tr-TR')}/gece${nextUpcoming ? ` • ⏭️ ${nextUpcoming.check_in}'e kadar boş (${getResMini(nextUpcoming).who.split(' ')[0]})` : ' • Önü Açık'}`
                            : '';
                          let tooltip = `${rm.name || `Oda ${rm.room_number}`} — ${d} Müsait (Tıkla & Rezerve Et)`;
                          let pillClass = 'bg-emerald-500/12 border border-emerald-400/30 text-emerald-300 font-semibold';
                          if (stayHits.length > 1) {
                            const names = stayHits.map((s) => `${getResMini(s).who} (${getResMini(s).ch})`).join(' ⚡ ');
                            label = `⚠️ ÇAKIŞMA (${stayHits.length})`;
                            subLine = isSingleDay ? names : names.slice(0, 26);
                            tooltip = `ODA ${rm.room_number} ÇAKIŞMASI: ${names}`;
                            pillClass = 'bg-rose-600/35 border border-rose-400 text-rose-100 font-bold animate-pulse';
                          } else if (stayHit) {
                            const m = getResMini(stayHit);
                            const shortWho = m.compactWho || m.who;
                            const hasFlag = /çakış|yerleştirildi|oda değiş/i.test(stayHit.notes || '');
                            const inT = stayHit.check_in_time || m.timeStr || '13:00';
                            const outT = stayHit.check_out_time || '11:00';
                            const totalN = Math.max(1, Math.round((new Date(`${stayHit.check_out}T12:00:00`) - new Date(`${stayHit.check_in}T12:00:00`)) / 86400000));
                            const remN = Math.max(1, Math.round((new Date(`${stayHit.check_out}T12:00:00`) - new Date(`${d}T12:00:00`)) / 86400000));
                            const nextInfo = nextUpcoming ? ` | ⏭️ Sonraki: ${getResMini(nextUpcoming).who.split(' ')[0]} (${nextUpcoming.check_in})` : '';
                            const outInfo = checkoutHit ? ` (← ${getResMini(checkoutHit).who.split(' ')[0]} ${checkoutHit.check_out_time || '11:00'} Çıkış)` : '';
                            tooltip = `${m.who} (${stayHit.guest_count || 1} kişi) | 📥 ${stayHit.check_in} ${inT} → 📤 ${stayHit.check_out} ${outT} | ${m.ch}${outInfo}${m.raw ? ` | ${m.raw}` : ''}`;
                            const isOtaClosed = stayHit.status === 'blocked' || (String(stayHit.reservation_code || '').startsWith('OTA-') && /not available|unavailable/i.test(stayHit.notes || ''));
                            const isAirbnbClosed = /airbnb/i.test(stayHit.notes || '') || stayHit.channel === 'airbnb';
                            const isExpediaClosed = /expedia/i.test(stayHit.notes || '') || stayHit.channel === 'expedia';
                            if (isOtaClosed) {
                              label = isAirbnbClosed ? '🔒 Airbnb Kapalı' : isExpediaClosed ? '🔒 Expedia Kapalı' : '🔒 Blokaj';
                              subLine = isAirbnbClosed ? "Airbnb'de Kapalı (Elden Satılabilir)" : isExpediaClosed ? "Expedia'da Kapalı (Elden Satılabilir)" : 'Satışa Kapalı';
                              pillClass = 'bg-stone-800/80 border border-rose-500/50 text-rose-300 font-bold';
                            } else if (stayHit.check_in === stayHit.check_out) {
                              label = `⏱️ ${inT}–${outT} (${stayHit.status === 'checked_in' ? 'Odada' : 'Aynı Gün'})`;
                              subLine = `${shortWho} • ${m.ch}`;
                              tooltip = `AYNI GÜN GİRİŞ-ÇIKIŞ: ${m.who} (${inT} → ${outT}) • ${m.ch}`;
                              pillClass = 'bg-cyan-500/25 border border-cyan-400/50 text-cyan-100 font-bold';
                            } else if (stayHit.status === 'checked_in') {
                              const isOutTodayOrPast = stayHit.check_out <= d;
                              label = incomingToday ? '🔄 Dolu • Çıkış/Giriş' : isOutTodayOrPast ? `🔴 Dolu (${outT} Çıkış)` : checkoutHit ? '🔄 Dolu' : hasFlag ? '⚠️ Dolu' : '🔴 Dolu';
                              subLine = isSingleDay
                                ? `${m.who} • ${totalN}g (Kalan ${remN}g) • 📥 ${stayHit.check_in} (${inT}) → 📤 ${stayHit.check_out} (${outT}) • ${m.ch}${incomingToday ? ` | ⏭️ Giriş: ${getResMini(incomingToday).who}` : nextInfo}`
                                : incomingToday
                                ? `${shortWho} → ${getResMini(incomingToday).compactWho}`
                                : `${shortWho} • ${m.ch}`;
                              pillClass = hasFlag
                                ? 'bg-rose-600/30 border border-amber-400 text-rose-100 font-bold'
                                : 'bg-rose-500/25 border border-rose-400/45 text-rose-200 font-bold';
                            } else {
                              const isHkToday = d === todayStr && rm.housekeeping_status && rm.housekeeping_status !== 'clean';
                              const hkTag = rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : rm.housekeeping_status === 'maintenance' ? '🔧 Bakım' : '🔔 Kontrol';
                              label = checkoutHit ? `🚪 ${getResMini(checkoutHit).who.split(' ')[0]} Çıkış (${checkoutHit.check_out_time || '11:00'})` : isHkToday ? `${hkTag} • Rezerve` : hasFlag ? '⚠️ Rezerve' : '🟡 Rezerve';
                              subLine = isSingleDay
                                ? `${m.who} • ${totalN}g (Kalan ${remN}g) • 📥 ${stayHit.check_in} (${inT}) → 📤 ${stayHit.check_out} (${outT}) • ${m.ch}${nextInfo}`
                                : checkoutHit
                                ? `🛎️ ${shortWho} Giriş (${inT})`
                                : d === todayStr
                                ? `${shortWho} • ${inT} • ${m.ch}`
                                : `${shortWho} • ${m.ch}`;
                              pillClass = isHkToday
                                ? 'bg-purple-500/25 border border-purple-400/55 text-purple-200 font-bold'
                                : hasFlag
                                ? 'bg-rose-500/25 border border-amber-400 text-amber-200 font-bold'
                                : 'bg-amber-500/20 border border-amber-400/35 text-amber-300 font-bold';
                            }
                          } else if (checkoutHit) {
                            const m = getResMini(checkoutHit);
                            const outT = checkoutHit.check_out_time || '11:00';
                            const alreadyOut = checkoutHit.status === 'checked_out';
                            const isDirtyToday = d === todayStr && rm.housekeeping_status !== 'clean';
                            label = isDirtyToday
                              ? (rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : rm.housekeeping_status === 'maintenance' ? '🔧 Bakım' : '🔔 Kontrol')
                              : alreadyOut
                              ? '🟢 Boş'
                              : `🟢 ${outT} Sonrası Boş`;
                            subLine = isDirtyToday
                              ? `Çıkan: ${m.compactWho}`
                              : alreadyOut
                              ? `Çıkan: ${m.compactWho}`
                              : `Çıkacak: ${m.compactWho}`;
                            tooltip = isDirtyToday
                              ? `Çıkış: ${m.who} (${fmtDateTR(checkoutHit.check_out)} ${outT}) — Oda şu an ${rm.housekeeping_status === 'dirty' ? 'TEMİZLİKTE' : rm.housekeeping_status === 'maintenance' ? 'BAKIMDA' : 'KONTROLDE'}`
                              : alreadyOut
                              ? `Çıkış yapıldı: ${m.who} — Oda şu an BOŞ & TEMİZ`
                              : `Bugün çıkacak: ${m.who} (${outT}) — ${outT} sonrası oda BOŞ & MÜSAİT`;
                            pillClass = isDirtyToday
                              ? 'bg-purple-500/25 border border-purple-400/45 text-purple-200 font-bold'
                              : alreadyOut
                              ? 'bg-emerald-500/12 border border-emerald-400/35 text-emerald-300 font-bold'
                              : 'bg-gradient-to-r from-emerald-500/20 to-amber-500/15 border border-emerald-400/45 text-emerald-200 font-bold';
                          } else if (d === todayStr && rm.housekeeping_status && rm.housekeeping_status !== 'clean') {
                            label = rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : rm.housekeeping_status === 'maintenance' ? '🔧 Bakım' : '🔔 Kontrol';
                            subLine = isSingleDay ? 'Temizlik / kontrol tamamlanınca yeşile döner' : '';
                            tooltip = label;
                            pillClass = rm.housekeeping_status === 'dirty' ? 'bg-purple-500/25 border border-purple-400/45 text-purple-200 font-bold' : 'bg-amber-500/25 border border-amber-400/45 text-amber-200 font-bold';
                          }
                          return (
                            <td
                              key={d}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                const nextDay = toLocalDateStr(new Date(new Date(`${d}T12:00:00`).getTime() + 86400000));
                                const clickedRes = stayHit || checkoutHit;
                                if (clickedRes) {
                                  setFocusedResId(clickedRes.id);
                                  setSelectedRoomModal(rm.id);
                                } else {
                                  setNewRes((prev) => ({ ...prev, room_id: rm.id, check_in: d, check_out: nextDay, guest_paid_total: getNightlyPriceForDate(rm, d) }));
                                  setShowNewBookingForm(true);
                                }
                              }}
                              className="p-1 align-middle"
                            >
                              <div title={tooltip} className={`rounded-xl px-2 text-center transition hover:brightness-125 ${isSingleDay ? 'py-2' : 'h-[50px] flex flex-col items-center justify-center overflow-hidden'} ${pillClass}`}>
                                <div className="text-[11px] leading-tight font-bold truncate w-full">{label}</div>
                                {subLine && <div className="text-[9px] font-normal opacity-85 truncate w-full mt-0.5">{subLine}</div>}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-emerald-400/25 bg-white/[0.06] text-[10px]">
                  <tr>
                    <td className="py-2.5 pr-4 font-bold text-amber-300 sticky left-0 z-10 bg-[#182a50]">📊 Günlük Doluluk % &amp; Gelir</td>
                    {ganttDays.map((d) => {
                      const dayStays = reservations.filter((r) => isResOccupyingDate(r, d));
                      const occCnt = new Set(dayStays.filter((r) => r.status !== 'blocked').map((r) => r.room_id)).size;
                      const blkCnt = new Set(dayStays.filter((r) => r.status === 'blocked').map((r) => r.room_id)).size;
                      const sellable = Math.max(1, (rooms.length || 10) - blkCnt);
                      const pct = Math.round((occCnt / sellable) * 100);
                      const expTry = dayStays
                        .filter((r) => r.status !== 'blocked' && r.currency !== 'EUR' && r.currency !== 'USD')
                        .reduce((s, r) => {
                          const n = Math.max(1, Math.round((new Date(r.check_out) - new Date(r.check_in)) / 86400000));
                          return s + Number(r.guest_paid_total || 0) / n;
                        }, 0);
                      return (
                        <td key={`ft-${d}`} className="py-2 px-1.5 text-center">
                          <div className="font-bold text-emerald-300">%{pct} ({occCnt}/{sellable})</div>
                          <div className="text-amber-200/90 font-mono">₺{Math.round(expTry).toLocaleString('tr-TR')}</div>
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              </table>
              </div>
            </div>
              );
              return ganttFullscreen && typeof document !== 'undefined' ? createPortal(ganttNode, document.body) : ganttNode;
            })()}

            {/* Rezervasyon Listesi (Hem 1. Rezervasyon Çizelgesi hem 2. PMS & Doluluk sekmesinde görünür) */}
            {(activeTab === 'pms' || activeTab === 'rezervasyon') && (
            <div className="grid lg:grid-cols-12 gap-6">

              {(() => {
                const isPastRes = (r) => r.status === 'checked_out' || (r.status !== 'checked_in' && r.status !== 'cancelled' && r.check_out <= todayStr);
                const isUnpaidRes = (r) => r.status !== 'cancelled' && r.status !== 'blocked' && isHotelCollectedChannel(r.channel) && (Number(r.remaining_balance || 0) > 0 || ((r.currency === 'EUR' || r.currency === 'USD') && Number(r.folio_extras_total || 0) > 0));
                const filteredReservations = reservations.filter((r) => {
                  if (resFilterRoom !== 'all' && String(r.room_id) !== resFilterRoom) return false;
                  if (resFilterChannel !== 'all' && (r.channel || '').toLowerCase() !== resFilterChannel) return false;
                  if (resFilterStatus === 'current_upcoming' && (r.status === 'cancelled' || isPastRes(r))) return false;
                  if (resFilterStatus === 'active' && !(isResActiveNow(r) && r.status !== 'blocked')) return false;
                  if (resFilterStatus === 'upcoming' && !(r.status !== 'cancelled' && r.status !== 'checked_in' && r.check_in > todayStr)) return false;
                  if (resFilterStatus === 'unpaid' && !isUnpaidRes(r)) return false;
                  if (resFilterStatus === 'checked_in' && r.status !== 'checked_in') return false;
                  if (resFilterStatus === 'past' && !isPastRes(r)) return false;
                  if (resFilterStatus === 'cancelled' && r.status !== 'cancelled') return false;
                  if (searchQuery.trim()) {
                    const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                    const gNames = rGuests.map((g) => g.full_name).join(' ');
                    if (![String(r.rooms?.room_number), r.rooms?.name, gNames, r.raw_excel_text, r.notes, r.channel, r.reservation_code].join(' ').toLowerCase().includes(searchQuery.toLowerCase())) return false;
                  }
                  return true;
                }).sort((a, b) => {
                  const rank = (x) => (x.status === 'checked_in' ? 0 : x.status === 'confirmed' && x.check_in === todayStr ? 1 : !isPastRes(x) && x.status !== 'cancelled' ? 2 : 3);
                  const ra = rank(a);
                  const rb = rank(b);
                  if (ra !== rb) return ra - rb;
                  if (ra === 0) return Number(a.rooms?.room_number || a.room_id || 0) - Number(b.rooms?.room_number || b.room_id || 0);
                  return String(a.check_in || '').localeCompare(String(b.check_in || ''));
                });
                const currentUpcomingCount = reservations.filter((r) => r.status !== 'cancelled' && !isPastRes(r)).length;
                const activeNowCount = reservations.filter((r) => isResActiveNow(r) && r.status !== 'blocked').length;
                const upcomingCount = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'checked_in' && r.check_in > todayStr).length;
                const unpaidCount = reservations.filter((r) => isUnpaidRes(r)).length;
                const checkedInCount = reservations.filter((r) => r.status === 'checked_in').length;
                const pastResCount = reservations.filter((r) => isPastRes(r)).length;
                const cancelledCount = reservations.filter((r) => r.status === 'cancelled').length;
                return (
              <div className={`${showNewBookingForm ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-3xl bg-[#182a50]/85 border border-white/10 p-4 sm:p-5 space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-serif text-lg font-bold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" />
                    <span>Rezervasyonlar</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-mono">
                      Gösterilen: {filteredReservations.length} / Toplam: {reservations.length}
                    </span>
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => downloadCsv(`modasuite-rezervasyonlar-${todayStr}.csv`, ['Oda', 'Kod', 'Giriş', 'Çıkış', 'Kanal', 'Durum', 'Toplam', 'Alınan', 'Kalan', 'Misafir / Not'], filteredReservations.map((r) => [r.rooms?.name || `Oda ${r.rooms?.room_number}`, r.reservation_code, r.check_in, r.check_out, r.channel, r.status, `${currencySymbol(r.currency)}${r.guest_paid_total}`, `${currencySymbol(r.currency)}${r.paid_amount}`, `${currencySymbol(r.currency)}${r.remaining_balance}`, r.raw_excel_text || r.notes || '']))}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold"
                    >
                      📊 Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const trs = filteredReservations.map((r) => `<tr><td>${r.rooms?.name || `Oda ${r.rooms?.room_number}`}</td><td>${r.check_in} → ${r.check_out}</td><td>${(r.channel || '').toUpperCase()}</td><td>${currencySymbol(r.currency)}${r.guest_paid_total}</td><td>${currencySymbol(r.currency)}${r.remaining_balance}</td><td>${r.raw_excel_text || r.notes || r.reservation_code}</td></tr>`).join('');
                        printHtmlReport('Moda Suites Rezervasyon Listesi', `${filteredReservations.length} Kayıt`, `<table><thead><tr><th>Oda</th><th>Tarih</th><th>Kanal</th><th>Toplam</th><th>Kalan</th><th>Misafir / Not</th></tr></thead><tbody>${trs}</tbody></table>`);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-400/20 border border-amber-400/35 text-amber-200 font-bold"
                    >
                      🖨️ PDF / JPG
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewScope(viewScope === 'from_dec1' ? 'month' : 'from_dec1')}
                      className={`px-2.5 py-1.5 rounded-lg font-bold ${viewScope === 'from_dec1' ? 'bg-emerald-500 text-black' : 'bg-white/10 text-gray-200'}`}
                    >
                      {viewScope === 'from_dec1' ? '✓ Aralık+ Tümü' : 'Aylık Görünüm'}
                    </button>
                    {viewScope === 'month' && (
                      <>
                        <select value={filterYear} onChange={(e) => setFilterYear(Number(e.target.value))} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                          {[2024, 2025, 2026, 2027].map((y) => <option key={y} value={y}>{y}</option>)}
                        </select>
                        <select value={filterMonth} onChange={(e) => setFilterMonth(Number(e.target.value))} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{m}. Ay</option>)}
                        </select>
                      </>
                    )}
                    <select value={resFilterRoom} onChange={(e) => setResFilterRoom(e.target.value)} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                      <option value="all">Tüm Odalar</option>
                      {rooms.map((rm) => <option key={rm.id} value={String(rm.id)}>Oda {rm.room_number}</option>)}
                    </select>
                    <select value={resFilterChannel} onChange={(e) => setResFilterChannel(e.target.value)} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                      <option value="all">Tüm Kanallar</option>
                      <option value="airbnb">Airbnb</option>
                      <option value="expedia">Expedia</option>
                      <option value="booking">Booking</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="phone">Tel/Rez</option>
                      <option value="direct">Otel Müşterisi (Direkt)</option>
                    </select>
                    <input placeholder="İsim / Oda / Not ara..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white w-40" />
                  </div>
                </div>

                {/* Hızlı Durum Filtreleri */}

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { id: 'current_upcoming', label: `✨ Aktif & Gelecek (${currentUpcomingCount})` },
                    { id: 'active', label: `🟢 Bugün Odada (${activeNowCount} Oda • ${occupiedGuestsCount} Kişi)` },
                    { id: 'upcoming', label: `📅 Yaklaşan (${upcomingCount})` },
                    { id: 'unpaid', label: `💳 Kalan Ödemeli (${unpaidCount})` },
                    { id: 'checked_in', label: `✅ Giriş Yapılan (${checkedInCount})` },
                    { id: 'past', label: `🗂️ Geçmiş / Çıkış (${pastResCount})` },
                    { id: 'cancelled', label: `❌ İptaller (${cancelledCount})` },
                    { id: 'all', label: `Tümü (${reservations.length})` },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setResFilterStatus(st.id)}
                      className={`px-3 py-1 rounded-full font-semibold transition ${
                        resFilterStatus === st.id
                          ? 'bg-emerald-500 text-black font-bold'
                          : 'bg-white/[0.05] text-gray-300 border border-white/10 hover:bg-white/10'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                {/* Kaydırılabilir Kompakt Liste (Sayfayı Uzatmaz) */}
                <div className="max-h-[680px] overflow-y-auto pr-1 space-y-2">
                  {/* Mobil Kart Görünümü */}
                  <div className="md:hidden space-y-2 text-xs">
                    {filteredReservations.map((r) => {
                      const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                      const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                      const gCnt = Math.max(Number(r.guest_count || 0), rGuests.length || 0, 1);
                      const isPast = isPastRes(r);
                      const isCancelled = r.status === 'cancelled';
                      const isBlocked = r.status === 'blocked';
                      const isFuture = !isPast && !isCancelled && !isBlocked && r.check_in > todayStr;
                      return (
                      <div key={r.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-1.5">
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-bold text-amber-300 text-sm">Oda {r.rooms?.room_number} • <span className="uppercase text-emerald-300">{getChannelLabel(r.channel)}</span></span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isCancelled ? 'bg-gray-500/20 text-gray-300' :
                            isBlocked ? 'bg-slate-600/30 text-slate-300' :
                            isPast ? 'bg-emerald-500/15 text-emerald-300' :
                            r.status === 'checked_in' ? 'bg-rose-500/25 text-rose-200' :
                            'bg-amber-400/15 text-amber-200'
                          }`}>
                            {isCancelled ? 'İptal' : isBlocked ? 'Blokaj' : isPast ? 'Çıkış Yaptı' : r.status === 'checked_in' ? '🔴 Odada' : isFuture ? 'Gelecek' : 'Giriş Bekliyor'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-gray-300">
                          <span>📅 {fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)}</span>
                          <span>👥 {gCnt} Kişi</span>
                        </div>
                        <div className="text-white font-semibold">{gFull}</div>
                        <div className="flex justify-between items-center pt-1 border-t border-white/10">
                          <span>Toplam: <strong>{currencySymbol(r.currency)}{r.guest_paid_total}</strong> • Kalan: <strong className={Number(r.remaining_balance || 0) > 0 ? 'text-rose-300' : 'text-emerald-300'}>{currencySymbol(r.currency)}{r.remaining_balance}</strong></span>
                          <div className="flex gap-1">
                            {Number(r.remaining_balance || 0) > 0 && !isCancelled && !isBlocked && <button type="button" onClick={() => collectReservationBalance(r)} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 font-bold">Tahsil</button>}
                            {!isPast && !isCancelled && !isBlocked && (
                              <button type="button" onClick={() => updateReservationStatus(r, r.status === 'checked_in' ? 'checked_out' : 'checked_in')} className="px-2 py-1 rounded bg-amber-400/20 text-amber-200 font-bold">{r.status === 'checked_in' ? 'Çıkış' : 'Giriş'}</button>
                            )}
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                  {/* Masaüstü Tablo Görünümü */}
                  <table className="hidden md:table w-full text-left text-xs">
                    <thead className="text-gray-400 border-b border-white/10 sticky top-0 bg-[#182a50] z-10">
                      <tr><th className="py-2 pr-2">Oda</th><th className="py-2 pr-2">Misafir / Kod</th><th className="py-2 pr-2">Tarih</th><th className="py-2 pr-2">Kanal</th><th className="py-2 pr-2">Ödeme / Kalan</th><th className="py-2">İşlem</th></tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredReservations.map((r) => {
                        const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                        const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                        const isPast = isPastRes(r);
                        const isCancelled = r.status === 'cancelled';
                        const isBlocked = r.status === 'blocked';
                        const isFuture = !isPast && !isCancelled && !isBlocked && r.check_in > todayStr;
                        return (
                        <tr key={r.id} className="hover:bg-white/[0.03] transition">
                          <td className="py-2 pr-2 font-semibold text-amber-300 whitespace-nowrap cursor-pointer" onClick={() => setSelectedRoomModal(r.room_id)}>
                            <div className="flex items-center gap-2">
                              {renderRoomThumb(r.rooms?.room_number || r.room_id, 'w-7 h-7')}
                              <span>Oda {r.rooms?.room_number}</span>
                            </div>
                          </td>
                          <td className="py-2 pr-2 text-white font-semibold min-w-[170px]">
                            <div>{gFull}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                isCancelled ? 'bg-gray-500/20 text-gray-300' :
                                isBlocked ? 'bg-slate-600/30 text-slate-300' :
                                isPast ? 'bg-emerald-500/15 text-emerald-300' :
                                r.status === 'checked_in' ? 'bg-rose-500/20 text-rose-200' :
                                'bg-amber-400/15 text-amber-200'
                              }`}>
                                {isCancelled ? 'İptal' : isBlocked ? 'Blokaj' : isPast ? 'Çıkış Yaptı' : r.status === 'checked_in' ? 'Odada' : isFuture ? 'Gelecek' : 'Giriş Bekliyor'}
                              </span>
                              <span className="text-[10px] text-emerald-300 font-semibold">
                                👥 {Math.max(Number(r.guest_count || 0), rGuests.length || 0, 1)} Kişi
                              </span>
                            </div>
                          </td>
                          <td className="py-2 pr-2 whitespace-nowrap text-gray-200">{fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)}</td>
                          <td className="py-2 pr-2 uppercase">{getChannelLabel(r.channel)}</td>
                          <td className="py-2 pr-2 whitespace-nowrap">
                            {currencySymbol(r.currency)}{r.guest_paid_total}
                            {Number(r.folio_extras_total || 0) > 0 && (
                              <span className="ml-1 text-[10px] text-amber-300 font-semibold">+ ₺{r.folio_extras_total} Ekstra</span>
                            )}{' '}
                            <span className={Number(r.remaining_balance || 0) > 0 ? 'text-rose-300 font-semibold' : 'text-emerald-400'}>(Kalan: {currencySymbol(r.currency)}{r.remaining_balance})</span>
                          </td>
                          <td className="py-2 whitespace-nowrap">
                            <div className="flex items-center gap-1">
                              {Number(r.remaining_balance || 0) > 0 && !isCancelled && !isBlocked && (
                                <button type="button" onClick={() => collectReservationBalance(r)} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 font-semibold">Tahsil Et</button>
                              )}
                              {!isPast && !isCancelled && !isBlocked && (
                                r.status === 'checked_in' ? (
                                  <button type="button" onClick={() => updateReservationStatus(r, 'checked_out')} className="px-2 py-1 rounded bg-rose-500/20 text-rose-200 font-semibold">Çıkış Ver</button>
                                ) : !isFuture ? (
                                  <button type="button" onClick={() => updateReservationStatus(r, 'checked_in')} className="px-2 py-1 rounded bg-emerald-500/25 text-emerald-200 font-semibold">Giriş Ver</button>
                                ) : (
                                  <button type="button" onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }} className="px-2 py-1 rounded bg-white/10 text-gray-200">Detay</button>
                                )
                              )}
                              {isPast && (
                                <button type="button" onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }} className="px-2 py-1 rounded bg-white/5 text-gray-300">Geçmiş Detay</button>
                              )}
                              {isPatron && !isPast && !isCancelled && !isBlocked && (
                                <button type="button" onClick={() => updateReservationStatus(r, 'cancelled')} className="px-2 py-1 rounded bg-rose-500/20 text-rose-200">İptal</button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {filteredReservations.length === 0 && (
                    <div className="rounded-xl bg-white/[0.05] p-6 text-center text-gray-400">Seçili filtrelere uygun rezervasyon bulunamadı.</div>
                  )}
                </div>
              </div>
                );
              })()}
            </div>
            )}
          </div>
        )}

        {/* TAB 2: MİSAFİRLER & KBS */}
        {activeTab === 'kbs' && (() => {
          const yDt = new Date(`${todayStr}T12:00:00`);
          yDt.setDate(yDt.getDate() - 1);
          const yesterdayStr = yDt.toISOString().slice(0, 10);
          const kbsTargetDate = kbsDateMode === 'today' ? todayStr : kbsDateMode === 'yesterday' ? yesterdayStr : kbsCustomDate;
          const matchesKbsDate = (g) => {
            const ci = g.reservations?.check_in || '';
            const co = g.reservations?.check_out || '';
            if (kbsDateMode === 'all') return true;
            if (kbsDateMode === 'from_dec1') return co >= '2026-12-01' || ci >= '2026-12-01';
            return ci === kbsTargetDate || (ci <= kbsTargetDate && co > kbsTargetDate);
          };
          const allResPool = historyReservations.length > 0 ? historyReservations : reservations;
          const findResForGuest = (g) => reservations.find((r) => r.id === g.reservation_id) || allResPool.find((r) => r.id === g.reservation_id);
          const matchesKbsSearchAndFilter = (g) => {
            const pRes = findResForGuest(g);
            const st = pRes?.status;
            if (st === 'cancelled' || st === 'blocked') return false;
            const gRoomId = String(pRes?.room_id || g.reservations?.room_id || '');
            if (kbsRoomFilter !== 'all' && gRoomId !== String(kbsRoomFilter)) return false;
            if (kbsStatusFilter === 'pending_kbs' && g.kbs_reported) return false;
            if (kbsStatusFilter === 'reported_kbs' && !g.kbs_reported) return false;
            if (kbsStatusFilter === 'missing_id' && g.id_number) return false;
            if (kbsStatusFilter === 'foreign' && ['TR', 'TÜRKİYE', 'TURKIYE', 'TURKEY', ''].includes(String(g.nationality || '').toUpperCase().trim())) return false;
            if (kbsStatusFilter === 'vip' && !pRes?.payment_breakdown?.guest_flags?.[g.id]?.vip) return false;
            if (kbsSearch.trim()) {
              const q = kbsSearch.toLowerCase();
              const rNum = rooms.find((rm) => rm.id === (pRes?.room_id || g.reservations?.room_id))?.room_number || g.reservations?.rooms?.room_number || '';
              const hay = [g.full_name, g.id_number, g.nationality, g.phone, g.vehicle_plate, `oda ${rNum}`, pRes?.reservation_code].filter(Boolean).join(' ').toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          };
          const sortByRoomNo = (list) => [...list].sort((a, b) => {
            const ra = Number(rooms.find((rm) => rm.id === (findResForGuest(a)?.room_id || a.reservations?.room_id))?.room_number || a.reservations?.room_id || 99);
            const rb = Number(rooms.find((rm) => rm.id === (findResForGuest(b)?.room_id || b.reservations?.room_id))?.room_number || b.reservations?.room_id || 99);
            return ra - rb;
          });
          const kbsFilteredGuests = sortByRoomNo(guests.filter((g) => matchesKbsSearchAndFilter(g) && matchesKbsDate(g)));
          const inHouseKbsGuests = sortByRoomNo(guests.filter((g) => findResForGuest(g)?.status === 'checked_in' && matchesKbsSearchAndFilter(g)));
          const inHouseIdSet = new Set(inHouseKbsGuests.map((g) => g.id));
          const dateOnlyKbsGuests = kbsFilteredGuests.filter((g) => !inHouseIdSet.has(g.id));

          const renderKbsTable = (rows, emptyMsg) => (
            rows.length === 0 ? (
              <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-5 text-center text-xs text-gray-400">{emptyMsg}</div>
            ) : (
            <>
            {/* MOBİL ŞIK & KOLAY KBS KART GÖRÜNÜMÜ */}
            <div className="md:hidden space-y-3">
              {rows.map((g) => {
                const parentRes = findResForGuest(g);
                const pb = parentRes?.payment_breakdown || {};
                const gFlags = pb.guest_flags?.[g.id] || {};
                const toggleFlag = async (flagKey) => {
                  if (!parentRes) return;
                  const nextPb = { ...pb, guest_flags: { ...(pb.guest_flags || {}), [g.id]: { ...gFlags, [flagKey]: !gFlags[flagKey] } } };
                  await supabase.from('reservations').update({ payment_breakdown: nextPb }).eq('id', parentRes.id);
                  await loadAll();
                };
                const fullRoomObj = rooms.find((rm) => rm.id === (parentRes?.room_id || g.reservations?.room_id));
                const rNum = fullRoomObj?.room_number || g.reservations?.rooms?.room_number || g.reservations?.room_id;
                const rName = fullRoomObj?.name || `Oda ${rNum || '—'}`;
                const { face } = parseGuestImages(g.id_document_path);
                const resStatus = parentRes?.status;
                const copyVal = (label, val) => {
                  if (!val) return;
                  navigator.clipboard?.writeText(String(val)).catch(() => {});
                  setStatusMsg(`📋 ${label} kopyalandı: ${val}`);
                };
                return (
                  <div key={g.id} className="rounded-2xl bg-white/[0.07] border border-white/15 p-3.5 space-y-2.5 shadow-lg">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {face ? (
                          <button type="button" onClick={() => setZoomedIdPhoto(face)} className="shrink-0">
                            <img src={face} alt={g.full_name} className="w-11 h-11 rounded-xl object-cover border-2 border-amber-400/50" />
                          </button>
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-sm font-bold text-amber-200 shrink-0">{(g.full_name || '?')[0]}</div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-white text-sm truncate">{g.full_name}</div>
                          <div className="text-[11px] text-amber-300 font-semibold truncate">{rName} • {fmtDateTR(g.reservations?.check_in || parentRes?.check_in)} → {fmtDateTR(g.reservations?.check_out || parentRes?.check_out || '')}</div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {resStatus === 'checked_in' && <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[10px] font-extrabold">Odada</span>}
                        {resStatus === 'checked_out' && <span className="px-2 py-0.5 rounded-full bg-white/15 text-gray-200 text-[10px] font-bold">Çıkış Yaptı</span>}
                        {resStatus === 'confirmed' && <span className="px-2 py-0.5 rounded-full bg-sky-400 text-slate-950 text-[10px] font-extrabold">Bekliyor</span>}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => copyVal('Kimlik No', g.id_number)}
                        className={`rounded-xl px-2.5 py-2 text-left border flex items-center justify-between gap-1 ${g.id_number ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200' : 'bg-rose-500/15 border-rose-400/35 text-rose-200'}`}
                      >
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase opacity-75">{g.id_type || 'Kimlik'} ({g.nationality})</div>
                          <div className="font-mono font-bold truncate">{g.id_number || '⚠️ Eksik'}</div>
                        </div>
                        {g.id_number && <span className="text-[10px] shrink-0">📋</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyVal('Doğum Tarihi', g.birth_date)}
                        className="rounded-xl px-2.5 py-2 text-left bg-white/[0.06] border border-white/10 text-gray-200 flex items-center justify-between gap-1"
                      >
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase opacity-75">Doğum / Cinsiyet</div>
                          <div className="font-semibold truncate">{g.birth_date || (g.age ? `${g.age} yaş` : '—')} • {g.gender || '—'}</div>
                        </div>
                        {g.birth_date && <span className="text-[10px] shrink-0">📋</span>}
                      </button>
                    </div>

                    {(g.phone || g.vehicle_plate) && (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {g.phone && (
                          <button type="button" onClick={() => copyVal('Telefon', g.phone)} className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/10 text-gray-200">
                            📞 {g.phone} 📋
                          </button>
                        )}
                        {g.vehicle_plate && (
                          <button type="button" onClick={() => copyVal('Plaka', g.vehicle_plate)} className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold">
                            🚗 {g.vehicle_plate} 📋
                          </button>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-4 gap-1.5 pt-1 border-t border-white/10 text-[11px]">
                      <button type="button" onClick={() => markKbsReported(g.id, !g.kbs_reported)} className={`col-span-2 py-2 rounded-xl font-bold text-center ${g.kbs_reported ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 text-slate-950'}`}>
                        {g.kbs_reported ? '📥 Giriş Bildirildi ✓' : '📥 KBS Giriş Bildir'}
                      </button>
                      <button type="button" onClick={() => toggleFlag('kbs_out')} className={`py-2 rounded-xl font-bold text-center ${gFlags.kbs_out ? 'bg-sky-400 text-slate-950' : 'bg-white/10 text-gray-200'}`}>
                        {gFlags.kbs_out ? '📤 Çıkış ✓' : '📤 Çıkış'}
                      </button>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => toggleFlag('vip')} className={`flex-1 py-2 rounded-xl font-bold ${gFlags.vip ? 'bg-amber-400 text-black' : 'bg-white/10 text-gray-300'}`} title="VIP">⭐</button>
                        <button type="button" onClick={() => toggleFlag('blacklist')} className={`flex-1 py-2 rounded-xl font-bold ${gFlags.blacklist ? 'bg-rose-500 text-white' : 'bg-white/10 text-gray-300'}`} title="Kara Liste">⛔</button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* MASAÜSTÜ TABLO GÖRÜNÜMÜ */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-gray-400 border-b border-white/10">
                  <tr><th className="py-2 pr-2">Ad Soyad</th><th className="py-2 pr-2">Uyruk / Kimlik</th><th className="py-2 pr-2">Doğum / Cinsiyet</th><th className="py-2 pr-2">Telefon / Plaka</th><th className="py-2 pr-2">Oda / Tarih</th><th className="py-2">KBS (Giriş / Çıkış) &amp; VIP</th></tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {rows.map((g) => {
                    const parentRes = findResForGuest(g);
                    const pb = parentRes?.payment_breakdown || {};
                    const gFlags = pb.guest_flags?.[g.id] || {};
                    const toggleFlag = async (flagKey) => {
                      if (!parentRes) return;
                      const nextPb = { ...pb, guest_flags: { ...(pb.guest_flags || {}), [g.id]: { ...gFlags, [flagKey]: !gFlags[flagKey] } } };
                      const pRes = await portalExec('update_res_details', { reservation_id: parentRes.id, payment_breakdown: nextPb });
                      if (!pRes) await supabase.from('reservations').update({ payment_breakdown: nextPb }).eq('id', parentRes.id);
                      await loadAll();
                    };
                    const fullRoomObj = rooms.find((rm) => rm.id === (parentRes?.room_id || g.reservations?.room_id));
                    const rNum = fullRoomObj?.room_number || g.reservations?.rooms?.room_number || g.reservations?.room_id;
                    const rName = fullRoomObj?.name || `Oda ${rNum || '—'}`;
                    const { face } = parseGuestImages(g.id_document_path);
                    const resStatus = parentRes?.status;
                    return (
                    <tr key={g.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-2 font-semibold text-white">
                        <div className="flex items-center gap-2">
                          {face ? (
                            <img src={face} alt={g.full_name} className="w-7 h-7 rounded-lg object-cover border border-amber-400/35 shrink-0" />
                          ) : (
                            <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center text-[10px] font-bold text-gray-300 shrink-0">{(g.full_name || '?')[0]}</div>
                          )}
                          <div>
                            <span>{g.full_name}</span>
                            {resStatus === 'checked_in' && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">Odada</span>}
                            {resStatus === 'checked_out' && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-white/10 text-gray-300 text-[10px]">Çıkış Yaptı</span>}
                            {resStatus === 'confirmed' && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-200 text-[10px]">Bekliyor</span>}
                            {gFlags.vip && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[10px]">⭐ VIP</span>}
                            {gFlags.blacklist && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-200 text-[10px]">⛔ Kara Liste</span>}
                          </div>
                        </div>
                      </td>
                      <td className="py-2 pr-2">
                        <span className="text-gray-300">{g.nationality}</span> •{' '}
                        <span className={g.id_number ? 'text-emerald-300 font-mono' : 'text-rose-300 font-bold'}>
                          {g.id_type} {g.id_number || '⚠️ Eksik'}
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-gray-300">{g.birth_date || (g.age ? `${g.age} yaş` : '—')} • {g.gender}</td>
                      <td className="py-2 pr-2 text-gray-300">{g.phone || '—'} {g.vehicle_plate ? `• 🚗 ${g.vehicle_plate}` : ''}</td>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          {renderRoomThumb(rNum, 'w-7 h-7')}
                          <div className="min-w-0">
                            <div className="text-amber-300 font-semibold truncate max-w-[180px]" title={rName}>{rName}</div>
                            <div className="text-[10px] text-gray-400">{fmtDateTR(g.reservations?.check_in || parentRes?.check_in)} → {fmtDateTR(g.reservations?.check_out || parentRes?.check_out || '')}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 flex flex-wrap items-center gap-1">
                        <button type="button" onClick={() => markKbsReported(g.id, !g.kbs_reported)} className={`px-2 py-1 rounded-lg font-semibold ${g.kbs_reported ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-400/20 text-amber-200'}`}>
                          {g.kbs_reported ? '📥 Giriş ✓' : '📥 Giriş'}
                        </button>
                        <button type="button" onClick={() => toggleFlag('kbs_out')} className={`px-2 py-1 rounded-lg font-semibold ${gFlags.kbs_out ? 'bg-sky-500/25 text-sky-200' : 'bg-white/10 text-gray-300'}`}>
                          {gFlags.kbs_out ? '📤 Çıkış ✓' : '📤 Çıkış'}
                        </button>
                        <button type="button" onClick={() => toggleFlag('vip')} className={`px-1.5 py-1 rounded-lg ${gFlags.vip ? 'bg-amber-400 text-black font-bold' : 'bg-white/5 text-gray-400'}`} title="VIP İşaretle">⭐</button>
                        <button type="button" onClick={() => toggleFlag('blacklist')} className={`px-1.5 py-1 rounded-lg ${gFlags.blacklist ? 'bg-rose-500 text-white font-bold' : 'bg-white/5 text-gray-400'}`} title="Kara Liste">⛔</button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
            )
          );

          return (
          <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-xl shrink-0">👮‍♂️</span>
                <div>
                  <h2 className="font-serif text-xl font-bold text-white">Misafir Kimlik &amp; Emniyet KBS Kayıtları</h2>
                  <p className="text-xs text-gray-400">
                    Emniyet KBS Excel (8 sütun) toplu yükleme formatıyla birebir uyumlu çıktı alın
                    {kbsDateMode === 'today'
                      ? ` · Bugün (${fmtDateTR(todayStr)}) konaklayan & giriş yapan ${kbsFilteredGuests.length} kişi`
                      : kbsDateMode === 'yesterday'
                      ? ` · Dün (${fmtDateTR(yesterdayStr)}) konaklayan & giriş yapan ${kbsFilteredGuests.length} kişi`
                      : kbsDateMode === 'custom'
                      ? ` · ${fmtDateTR(kbsCustomDate)} tarihli ${kbsFilteredGuests.length} kişi`
                      : kbsDateMode === 'from_dec1'
                      ? ` · 01.12.2026 ve sonrası (${kbsFilteredGuests.length} kişi)`
                      : ` · Tüm geçmiş (${kbsFilteredGuests.length} kişi)`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => exportKbsCsv(true)} className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs flex items-center gap-1.5 shadow"><Download className="w-4 h-4" /> Bugünün Girişleri KBS Excel</button>
                <button
                  type="button"
                  onClick={() => {
                    const activeRoomGuests = reservations
                      .filter((r) => r.status === 'checked_in')
                      .flatMap((r) => (r.reservation_guests || []).map((g) => ({ ...g, reservations: r })));
                    exportKbsCsv(activeRoomGuests, 'aktif-odalar');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs flex items-center gap-1.5 shadow"
                >
                  <Download className="w-4 h-4" /> Aktif Odalar Toplu KBS Excel
                </button>
                <button type="button" onClick={() => exportKbsCsv(kbsFilteredGuests, 'ekrandaki-liste')} className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-emerald-200 font-bold text-xs flex items-center gap-1.5"><Download className="w-4 h-4" /> Ekrandaki Liste KBS Excel</button>
                <button type="button" onClick={exportKbsXml} className="px-3.5 py-2 rounded-xl bg-amber-400 text-black font-bold text-xs flex items-center gap-1.5"><Download className="w-4 h-4" /> KBS XML</button>
                <button
                  type="button"
                  onClick={async () => {
                    const unrep = kbsFilteredGuests
                      .filter((g) => !g.kbs_reported)
                      .map((g) => g.id);
                    if (unrep.length === 0) return;
                    await supabase.from('reservation_guests').update({ kbs_reported: true, kbs_reported_at: new Date().toISOString() }).in('id', unrep);
                    setStatusMsg(`${unrep.length} misafir KBS'ye bildirildi olarak işaretlendi.`);
                    await loadAll();
                  }}
                  className="px-3.5 py-2 rounded-xl bg-sky-500/20 border border-sky-400/35 text-sky-200 font-bold text-xs"
                >
                  ✅ Tümünü Bildirildi İşaretle
                </button>
              </div>
            </div>

            {/* Arama & KBS Durum Filtre Barı */}
            <div className="flex flex-wrap items-center gap-2 bg-white/[0.05] border border-white/10 rounded-2xl p-2.5 text-xs">
              <input
                value={kbsSearch}
                onChange={(e) => setKbsSearch(e.target.value)}
                placeholder="🔍 Ad Soyad, TC/Pasaport, Uyruk, Oda, Telefon veya Plaka ara..."
                className="flex-1 min-w-[200px] rounded-xl bg-white/[0.07] border border-white/15 px-3 py-1.5 text-white"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: '📊 Tümü' },
                  { id: 'pending_kbs', label: '⏳ KBS Bekleyen' },
                  { id: 'reported_kbs', label: '✅ Bildirildi' },
                  { id: 'missing_id', label: '⚠️ Kimlik Eksik' },
                  { id: 'foreign', label: '🌍 Yabancı' },
                  { id: 'vip', label: '⭐ VIP' },
                ].map((kf) => (
                  <button
                    key={kf.id}
                    type="button"
                    onClick={() => setKbsStatusFilter(kf.id)}
                    className={`px-2.5 py-1.5 rounded-xl font-bold border transition ${
                      kbsStatusFilter === kf.id
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                        : 'bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/10'
                    }`}
                  >
                    {kf.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Günlük / Tarih Filtre Barı */}
            <div className="flex flex-wrap items-center gap-2 bg-white/[0.05] border border-white/10 rounded-2xl p-2.5 text-xs">
              <span className="text-gray-400 font-semibold px-1">📅 Tarih:</span>
              {[
                { id: 'today', label: `Bugün (${fmtShortDateTR(todayStr)})` },
                { id: 'yesterday', label: `Dün (${fmtShortDateTR(yesterdayStr)})` },
                { id: 'from_dec1', label: '01.12.2026+' },
                { id: 'all', label: 'Tüm Geçmiş' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKbsDateMode(opt.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold border transition ${
                    kbsDateMode === opt.id
                      ? 'bg-emerald-500 text-black border-emerald-400 shadow'
                      : 'bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/10'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <label className="flex items-center gap-1.5 ml-auto bg-white/[0.04] border border-white/10 rounded-xl px-2.5 py-1 text-gray-300">
                <span>Tarih Seç:</span>
                <input
                  type="date"
                  value={kbsCustomDate}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setKbsCustomDate(e.target.value);
                    setKbsDateMode('custom');
                  }}
                  className={`bg-transparent text-xs font-bold focus:outline-none ${kbsDateMode === 'custom' ? 'text-amber-300' : 'text-white'}`}
                />
              </label>
            </div>

            {/* ODA BAZLI HIZLI KBS SEKMELERİ (Oda 1 - Oda 10) */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-[#182a50]/90 border border-white/10 p-2.5 text-xs">
              <button
                type="button"
                onClick={() => setKbsRoomFilter('all')}
                className={`px-3 py-1.5 rounded-xl font-bold transition ${kbsRoomFilter === 'all' ? 'bg-amber-400 text-slate-950 shadow' : 'bg-white/[0.06] hover:bg-white/10 text-gray-200'}`}
              >
                🏨 Tümü
              </button>
              {rooms.map((rm) => {
                const rmActiveG = guests.filter((g) => {
                  const pr = findResForGuest(g);
                  return pr?.status === 'checked_in' && Number(pr?.room_id) === Number(rm.id);
                });
                const hasPending = rmActiveG.some((g) => !g.kbs_reported || !g.id_number);
                const isSel = String(kbsRoomFilter) === String(rm.id);
                return (
                  <button
                    key={`kbs-tab-${rm.id}`}
                    type="button"
                    onClick={() => setKbsRoomFilter(String(rm.id))}
                    className={`px-2.5 py-1.5 rounded-xl font-bold border transition flex items-center gap-1.5 ${
                      isSel
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow'
                        : rmActiveG.length > 0
                        ? 'bg-white/[0.07] hover:bg-white/15 border-emerald-400/30 text-white'
                        : 'bg-white/[0.03] hover:bg-white/10 border-white/10 text-gray-400'
                    }`}
                  >
                    <span>Oda {rm.room_number}</span>
                    {rmActiveG.length > 0 && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${isSel ? 'bg-slate-950/20 text-slate-950' : 'bg-emerald-500/25 text-emerald-200'}`}>
                        {rmActiveG.length}
                      </span>
                    )}
                    {hasPending && <span className="text-[10px]" title="KBS veya Kimlik No eksik">⚠️</span>}
                  </button>
                );
              })}
            </div>

            {/* 1. BÖLÜM: ŞU AN ODADA OLANLAR (HER ZAMAN ÜSTTE AYRI) */}
            <div className="rounded-2xl bg-emerald-950/25 border border-emerald-400/35 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <h3 className="font-serif text-base font-bold text-emerald-200">
                    Şu An Odada Olanlar (Aktif Konaklayanlar)
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-bold">
                    {occupiedToday} Oda • {inHouseKbsGuests.length} Kimlik / {occupiedGuestsCount} Toplam Kişi
                  </span>
                  {occupiedGuestsCount > inHouseKbsGuests.length && (() => {
                    const missingIdRooms = reservations
                      .filter((r) => isResActiveNow(r) && r.status !== 'blocked')
                      .map((r) => {
                        const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                        const exp = Math.max(Number(r.guest_count || 0), rG.length || 0, 1);
                        if (rG.length >= exp) return null;
                        return `Oda ${r.rooms?.room_number || r.room_id} (${rG.length}/${exp})`;
                      })
                      .filter(Boolean);
                    if (!missingIdRooms.length) return null;
                    return (
                      <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/35 text-amber-200 text-[11px] font-bold">
                        ⚠️ Kimlik Kutusu Eksik: {missingIdRooms.join(', ')}
                      </span>
                    );
                  })()}
                </div>
                {inHouseKbsGuests.some((g) => !g.kbs_reported) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ids = inHouseKbsGuests.filter((g) => !g.kbs_reported).map((g) => g.id);
                      if (ids.length === 0) return;
                      await supabase.from('reservation_guests').update({ kbs_reported: true, kbs_reported_at: new Date().toISOString() }).in('id', ids);
                      setStatusMsg(`Odadaki ${ids.length} misafir KBS'ye bildirildi olarak işaretlendi.`);
                      await loadAll();
                    }}
                    className="px-3 py-1 rounded-xl bg-emerald-500 text-black font-bold text-xs"
                  >
                    ✅ Odadakilerin Tümünü Bildir ({inHouseKbsGuests.filter((g) => !g.kbs_reported).length})
                  </button>
                )}
              </div>
              {renderKbsTable(inHouseKbsGuests, 'Şu an odada aktif konaklayan misafir kaydı yok.')}
            </div>

            {/* 2. BÖLÜM: SEÇİLİ TARİH / DÖNEM KAYITLARI (DÜN / BUGÜN / ÖZEL TARİH) */}
            <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-base font-bold text-amber-200">
                  {kbsDateMode === 'today'
                    ? `📅 Bugün (${fmtDateTR(todayStr)}) Giriş Bekleyen / Çıkış Yapanlar`
                    : kbsDateMode === 'yesterday'
                    ? `📅 Dün (${fmtDateTR(yesterdayStr)}) Konaklayan & Çıkış Yapanlar`
                    : kbsDateMode === 'custom'
                    ? `📅 ${fmtDateTR(kbsCustomDate)} Tarihli Kayıtlar`
                    : kbsDateMode === 'from_dec1'
                    ? '📅 01.12.2026 ve Sonrası Diğer Kayıtlar'
                    : '🗂️ Tüm Geçmiş Diğer Kayıtlar'}
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-gray-200 text-xs font-bold">
                  {dateOnlyKbsGuests.length} Kişi
                </span>
              </div>
              {renderKbsTable(dateOnlyKbsGuests, 'Seçili tarihte odadakiler dışında başka misafir kaydı bulunmuyor.')}
            </div>

            {/* MÜŞTERİ PORTFÖYÜ & KONAKLAMA GEÇMİŞİ (Silinmeyen Portreler + Tek Tek Konaklama Tarihleri + Tıklanabilir Detay) */}
            {(() => {
              const allRes = (historyReservations.length > 0 ? historyReservations : reservations).filter((r) => r.status !== 'blocked');
              const resById = Object.fromEntries(allRes.map((r) => [r.id, r]));
              const guestsByRes = {};
              guests.forEach((g) => {
                if (!g.reservation_id) return;
                if (!guestsByRes[g.reservation_id]) guestsByRes[g.reservation_id] = [];
                guestsByRes[g.reservation_id].push(g);
              });

              const portfolioMap = {};
              guests.forEach((g) => {
                const key = (g.id_number && g.id_number.trim()) || (g.full_name || '').trim().toLowerCase();
                if (!key) return;
                const res = resById[g.reservation_id];
                const roomNum = res?.rooms?.room_number || res?.room_id;
                const roomName = res?.rooms?.name || (roomNum ? `Oda ${roomNum}` : '—');
                const { face, doc } = parseGuestImages(g.id_document_path);
                const coList = (guestsByRes[g.reservation_id] || [])
                  .filter((other) => other.id !== g.id)
                  .map((other) => other.full_name)
                  .filter(Boolean);

                if (!portfolioMap[key]) {
                  portfolioMap[key] = {
                    key,
                    full_name: g.full_name,
                    nationality: g.nationality || 'TÜRKİYE',
                    gender: g.gender || 'belirtilmedi',
                    birth_date: g.birth_date || '',
                    age: g.age || null,
                    phone: g.phone || '',
                    id_type: g.id_type || 'KİMLİK',
                    id_number: g.id_number || '',
                    vehicle_plate: g.vehicle_plate || '',
                    face: face || '',
                    doc: doc || '',
                    stays: 0,
                    totalNights: 0,
                    rooms: new Set(),
                    coGuests: new Set(),
                    stayList: [],
                    lastCheckIn: '',
                  };
                }
                const entry = portfolioMap[key];
                entry.stays += 1;
                if (!entry.face && face) entry.face = face;
                if (!entry.doc && doc) entry.doc = doc;
                if (!entry.phone && g.phone) entry.phone = g.phone;
                if (!entry.birth_date && g.birth_date) entry.birth_date = g.birth_date;
                if (!entry.age && g.age) entry.age = g.age;
                if (!entry.vehicle_plate && g.vehicle_plate) entry.vehicle_plate = g.vehicle_plate;
                if (roomNum) entry.rooms.add(`Oda ${roomNum}`);
                coList.forEach((cn) => entry.coGuests.add(cn));
                if (res?.check_in && res.check_in > entry.lastCheckIn) entry.lastCheckIn = res.check_in;
                if (res) {
                  const nights = Math.max(1, Math.round((new Date(`${res.check_out}T12:00:00`) - new Date(`${res.check_in}T12:00:00`)) / 86400000));
                  entry.totalNights += nights;
                  const pb = res.payment_breakdown || {};
                  entry.stayList.push({
                    id: res.id,
                    roomNum,
                    roomName,
                    check_in: res.check_in,
                    check_out: res.check_out,
                    check_in_time: res.check_in_time || '13:00',
                    check_out_time: res.check_out_time || '11:00',
                    nights,
                    channel: res.channel,
                    status: res.status,
                    confirmation_code: pb.confirmation_code || res.reservation_code,
                    door_code: pb.door_code || '',
                    payment_date: pb.payment_date || '',
                    guest_paid_total: res.guest_paid_total,
                    paid_amount: res.paid_amount,
                    currency: res.currency || 'TRY',
                    notes: res.notes || '',
                    coGuests: coList,
                    kbs_reported: g.kbs_reported,
                  });
                }
              });

              const portfolio = Object.values(portfolioMap)
                .map((p) => ({
                  ...p,
                  stayList: [...p.stayList].sort((a, b) => (b.check_in || '').localeCompare(a.check_in || '')),
                }))
                .filter((p) => {
                  if (!portfolioQuery.trim()) return true;
                  const q = portfolioQuery.toLowerCase();
                  return [
                    p.full_name,
                    p.phone,
                    p.id_number,
                    p.nationality,
                    p.vehicle_plate,
                    ...Array.from(p.rooms),
                    ...Array.from(p.coGuests),
                    ...p.stayList.flatMap((s) => [s.check_in, s.check_out, s.confirmation_code, s.notes]),
                  ].join(' ').toLowerCase().includes(q);
                })
                .sort((a, b) => b.stays - a.stays || (b.lastCheckIn || '').localeCompare(a.lastCheckIn || ''));
              const repeatCount = portfolio.filter((p) => p.stays > 1).length;
              const natCounts = {};
              portfolio.forEach((p) => { natCounts[p.nationality] = (natCounts[p.nationality] || 0) + 1; });
              const topNats = Object.entries(natCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);

              return (
                <div className="pt-4 border-t border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-lg font-bold text-amber-300">👥 Müşteri Portföyü &amp; Konaklama Geçmişi</h3>
                      <p className="text-[11px] text-gray-400">Çıkış sonrası hiçbir müşteri verisi silinmez; otel portföyünde tüm konaklama tarihleri, odalar, kimlikler ve eşlik eden kişiler kalıcı olarak saklanır. Detay için müşteriye tıklayın.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <input
                        placeholder="🔍 Portföyde ara (ad, tel, tarih, uyruk, oda)..."
                        value={portfolioQuery}
                        onChange={(e) => setPortfolioQuery(e.target.value)}
                        className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1 text-white w-64"
                      />
                      <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-gray-200">Toplam Kişi: <strong className="text-white">{portfolio.length}</strong></span>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">Tekrar Gelen: <strong>{repeatCount}</strong></span>
                      {topNats.map(([nat, cnt]) => (
                        <span key={nat} className="px-2 py-1 rounded-lg bg-amber-400/10 border border-amber-400/20 text-amber-200">{nat}: <strong>{cnt}</strong></span>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.05]">
                    <table className="w-full text-left text-xs">
                      <thead className="text-gray-400 border-b border-white/10 bg-black/60 sticky top-0 z-10">
                        <tr>
                          <th className="py-2.5 px-3">Portre &amp; Misafir</th>
                          <th className="py-2.5 px-2">Uyruk / Yaş / Cinsiyet</th>
                          <th className="py-2.5 px-2">Konaklama</th>
                          <th className="py-2.5 px-2">Kaldığı Odalar</th>
                          <th className="py-2.5 px-2">Kaldığı Tarihler</th>
                          <th className="py-2.5 px-2">Birlikte Konakladığı</th>
                          <th className="py-2.5 px-3 text-right">Detay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {portfolio.slice(0, 120).map((p) => (
                          <tr
                            key={p.key}
                            onClick={() => setSelectedPortfolioGuest(p)}
                            className="hover:bg-emerald-500/[0.07] cursor-pointer transition"
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2.5">
                                {p.face ? (
                                  <img src={p.face} alt={p.full_name} className="w-9 h-9 rounded-xl object-cover border border-amber-400/40 shrink-0" />
                                ) : (
                                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500/25 to-amber-500/20 border border-white/15 flex items-center justify-center text-xs font-bold text-amber-200 shrink-0">
                                    {(p.full_name || '?')[0]}
                                  </div>
                                )}
                                <div>
                                  <div className="font-semibold text-white">{p.full_name}</div>
                                  <div className="text-[10px] text-gray-400">{[p.phone, p.id_number].filter(Boolean).join(' • ') || '—'}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-gray-300">
                              <div>{p.nationality}</div>
                              <div className="text-[10px] text-gray-400">{p.birth_date || (p.age ? `${p.age} yaş` : '—')} • {p.gender}</div>
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${p.stays > 1 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'bg-white/10 text-gray-300'}`}>
                                {p.stays}x • {p.totalNights} gece
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-amber-200 font-medium">{Array.from(p.rooms).join(', ') || '—'}</td>
                            <td className="py-2.5 px-2">
                              <div className="flex flex-wrap gap-1 max-w-[220px]">
                                {p.stayList.slice(0, 3).map((st, si) => (
                                  <span key={si} className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/10 text-[10px] text-gray-200 whitespace-nowrap">
                                    {fmtDateTR(st.check_in)} → {fmtShortDateTR(st.check_out)}
                                  </span>
                                ))}
                                {p.stayList.length > 3 && (
                                  <span className="text-[10px] text-amber-300">+{p.stayList.length - 3}</span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-gray-300 max-w-[180px] truncate">{Array.from(p.coGuests).join(', ') || 'Tek'}</td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <span className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 text-[11px] font-bold">
                                Profil →
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* MÜŞTERİ DETAY MODALI */}
                  {selectedPortfolioGuest && (
                    <div
                      className="fixed inset-0 z-50 bg-[#0b1326]/70 backdrop-blur-sm flex items-center justify-center p-4"
                      onClick={() => setSelectedPortfolioGuest(null)}
                    >
                      <div
                        className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-3xl bg-[#16274a] border border-amber-400/40 p-5 space-y-4 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                          <div className="flex items-center gap-3">
                            {selectedPortfolioGuest.face ? (
                              <img src={selectedPortfolioGuest.face} alt={selectedPortfolioGuest.full_name} className="w-16 h-16 rounded-2xl object-cover border border-amber-400/50 shrink-0" />
                            ) : (
                              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-xl font-bold text-emerald-200 shrink-0">
                                {(selectedPortfolioGuest.full_name || '?')[0]}
                              </div>
                            )}
                            <div>
                              <div className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">OTEL MÜŞTERİ PORTFÖY KARTI</div>
                              <h4 className="font-serif text-xl font-bold text-white">{selectedPortfolioGuest.full_name}</h4>
                              <div className="text-xs text-gray-300 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                                <span>🌍 {selectedPortfolioGuest.nationality}</span>
                                <span>🪪 {selectedPortfolioGuest.id_type}: {selectedPortfolioGuest.id_number || '—'}</span>
                                {selectedPortfolioGuest.phone && <span>📞 {selectedPortfolioGuest.phone}</span>}
                                {selectedPortfolioGuest.vehicle_plate && <span>🚗 {selectedPortfolioGuest.vehicle_plate}</span>}
                              </div>
                              <div className="text-[11px] text-gray-400 mt-0.5">
                                Doğum: {selectedPortfolioGuest.birth_date || '—'} • Yaş: {selectedPortfolioGuest.age || '—'} • Cinsiyet: {selectedPortfolioGuest.gender}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedPortfolioGuest(null)}
                            className="w-8 h-8 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0"
                          >
                            ✕
                          </button>
                        </div>

                        {/* Özet Kutular */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                            <div className="text-gray-400 text-[10px]">Toplam Konaklama</div>
                            <div className="text-lg font-bold text-emerald-300">{selectedPortfolioGuest.stays} Kez</div>
                          </div>
                          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                            <div className="text-gray-400 text-[10px]">Toplam Gece</div>
                            <div className="text-lg font-bold text-amber-300">{selectedPortfolioGuest.totalNights} Gece</div>
                          </div>
                          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                            <div className="text-gray-400 text-[10px]">Kaldığı Odalar</div>
                            <div className="text-sm font-bold text-white truncate">{Array.from(selectedPortfolioGuest.rooms).join(', ') || '—'}</div>
                          </div>
                          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                            <div className="text-gray-400 text-[10px]">Son Giriş</div>
                            <div className="text-sm font-bold text-sky-300">{selectedPortfolioGuest.lastCheckIn || '—'}</div>
                          </div>
                        </div>

                        {/* Birlikte Konakladığı Kişiler */}
                        <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 space-y-1.5">
                          <div className="text-xs font-bold text-amber-200">👥 Birlikte Konakladığı Kişiler</div>
                          {selectedPortfolioGuest.coGuests.size > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {Array.from(selectedPortfolioGuest.coGuests).map((cn) => (
                                <span key={cn} className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-xs text-emerald-200 font-medium">
                                  {cn}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="text-xs text-gray-400">Tek konaklama kaydı.</div>
                          )}
                        </div>

                        {/* Kimlik Belgesi Görseli (Varsa) */}
                        {selectedPortfolioGuest.doc && (
                          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-3 space-y-2">
                            <div className="text-xs font-bold text-sky-200">🪪 Kayıtlı Kimlik / Pasaport Görseli</div>
                            <img src={selectedPortfolioGuest.doc} alt="Kimlik Belgesi" className="max-h-56 rounded-xl border border-white/15 object-contain" />
                          </div>
                        )}

                        {/* Tek Tek Konaklama Tarihleri */}
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-white">📅 Tek Tek Konaklama Tarihleri &amp; Oda Geçmişi ({selectedPortfolioGuest.stayList.length})</div>
                          <div className="space-y-2">
                            {selectedPortfolioGuest.stayList.map((st, idx) => (
                              <div key={`${st.id}-${idx}`} className="rounded-2xl bg-black/45 border border-white/10 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {renderRoomThumb(st.roomNum, 'w-10 h-10')}
                                  <div className="min-w-0">
                                    <div className="font-bold text-amber-200">{st.roomName} • {st.nights} Gece</div>
                                    <div className="text-white font-medium">
                                      📥 {fmtDateTR(st.check_in)} ({st.check_in_time}) → 📤 {fmtDateTR(st.check_out)} ({st.check_out_time})
                                    </div>
                                    <div className="text-[11px] text-gray-400">
                                      {getChannelLabel(st.channel)} • Kod: <span className="font-mono text-gray-200">{st.confirmation_code}</span>
                                      {st.door_code ? ` • 🔑 ${st.door_code}` : ''}
                                      {st.payment_date ? ` • 💳 Ödeme: ${fmtDateTR(st.payment_date)}` : ''}
                                    </div>
                                    {st.coGuests.length > 0 && (
                                      <div className="text-[11px] text-emerald-300 mt-0.5">👥 Kiminle: {st.coGuests.join(', ')}</div>
                                    )}
                                    {st.notes && (
                                      <div className="text-[11px] text-gray-400 mt-0.5">📝 {st.notes}</div>
                                    )}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 space-y-1">
                                  <div className="font-bold text-emerald-300">
                                    {currencySymbol(st.currency)}{Number(st.guest_paid_total || 0).toLocaleString('tr-TR')}
                                  </div>
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${st.kbs_reported ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-200'}`}>
                                    {st.kbs_reported ? 'KBS ✓' : 'KBS ⏳'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          );
        })()}

        {/* TAB 3B: MİSAFİR GEÇMİŞİ & KONAKLAMA KARTLIĞI */}
        {activeTab === 'history' && (() => {
          const sourceList = (historyReservations.length > 0 ? historyReservations : reservations).filter((r) => r.status !== 'blocked');
          const classifyPeriod = (r) => {
            if (r.status === 'cancelled') return 'cancelled';
            if (r.status === 'checked_in') return 'active';
            if (r.status === 'checked_out' || r.check_out <= todayStr) return 'past';
            return 'upcoming';
          };
          const q = histSearch.trim().toLowerCase();
          const filteredHistory = sourceList.filter((r) => {
            if (histPeriod !== 'all' && classifyPeriod(r) !== histPeriod) return false;
            const rNum = String(r.rooms?.room_number || r.room_id || '');
            if (histRoom !== 'all' && rNum !== String(histRoom)) return false;
            if (histChannel !== 'all' && (r.channel || 'direct').toLowerCase() !== histChannel) return false;
            if (!q) return true;
            const pb = r.payment_breakdown || {};
            const gList = r.reservation_guests || [];
            const hay = [
              r.reservation_code,
              pb.confirmation_code,
              pb.door_code,
              pb.other_guests,
              pb.booking_date,
              r.notes,
              r.raw_excel_text,
              r.channel,
              rNum,
              r.rooms?.name,
              r.check_in,
              r.check_out,
              ...gList.flatMap((g) => [g.full_name, g.id_number, g.phone, g.nationality]),
            ].filter(Boolean).join(' ').toLowerCase();
            return hay.includes(q);
          });

          const totalCount = sourceList.length;
          const pastCount = sourceList.filter((r) => classifyPeriod(r) === 'past').length;
          const activeRows = sourceList.filter((r) => classifyPeriod(r) === 'active');
          const activeCount = activeRows.length;
          const activePeopleCount = activeRows.reduce((s, r) => s + Math.max(Number(r.guest_count || 0), r.reservation_guests?.length || 0, 1), 0);
          const upcomingCount = sourceList.filter((r) => classifyPeriod(r) === 'upcoming').length;
          const HIST_PAGE_SIZE = 9;
          const totalHistPages = Math.max(1, Math.ceil(filteredHistory.length / HIST_PAGE_SIZE));
          const safeHistPage = Math.min(histPage, totalHistPages);
          const pagedHistory = filteredHistory.slice((safeHistPage - 1) * HIST_PAGE_SIZE, safeHistPage * HIST_PAGE_SIZE);

          return (
            <div className="space-y-5">
              {/* Üst Özet & Başlık */}
              <div className="rounded-3xl bg-gradient-to-br from-[#182a50]/95 via-[#182a50]/90 to-[#1a2e57]/95 border border-emerald-400/25 p-5 space-y-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                      <span>🗂️</span> Misafir Geçmişi &amp; Konaklama Kartlığı
                    </h2>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Kaldığı oda, eşlik eden kişiler, giriş-çıkış tarihleri, kapı &amp; onay kodları ve kimlik detayları tek kartta
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="px-3 py-1.5 rounded-xl bg-white/[0.05] border border-white/10 text-gray-200 font-semibold">
                      Toplam: <strong className="text-white">{totalCount}</strong>
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-rose-200 font-semibold">
                      Odada: <strong>{activeCount} Oda • {activePeopleCount} Kişi</strong>
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200 font-semibold">
                      Gelecek: <strong>{upcomingCount}</strong>
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 font-semibold">
                      Geçmiş: <strong>{pastCount}</strong>
                    </span>
                  </div>
                </div>

                {/* Filtre Barı */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <div className="md:col-span-5">
                    <input
                      type="text"
                      value={histSearch}
                      onChange={(e) => { setHistSearch(e.target.value); setHistPage(1); }}
                      placeholder="İsim, eşlik eden kişi, oda no, onay/kapı kodu, pasaport, telefon ara..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-emerald-400/60"
                    />
                  </div>
                  <div className="md:col-span-4 flex flex-wrap gap-1.5 items-center">
                    {[
                      { id: 'all', label: 'Tümü' },
                      { id: 'past', label: 'Geçmiş' },
                      { id: 'active', label: 'Odada' },
                      { id: 'upcoming', label: 'Gelecek' },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setHistPeriod(p.id); setHistPage(1); }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border transition ${
                          histPeriod === p.id
                            ? 'bg-emerald-500 text-black border-emerald-400 shadow'
                            : 'bg-white/[0.04] border-white/10 text-gray-300 hover:bg-white/10'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="md:col-span-3 flex gap-2">
                    <select
                      value={histRoom}
                      onChange={(e) => { setHistRoom(e.target.value); setHistPage(1); }}
                      className="w-1/2 px-2.5 py-2 rounded-xl bg-[#101c36] border border-white/15 text-xs text-white"
                    >
                      <option value="all">Tüm Odalar</option>
                      {rooms.map((rm) => (
                        <option key={rm.id} value={rm.room_number}>
                          Oda {rm.room_number}
                        </option>
                      ))}
                    </select>
                    <select
                      value={histChannel}
                      onChange={(e) => { setHistChannel(e.target.value); setHistPage(1); }}
                      className="w-1/2 px-2.5 py-2 rounded-xl bg-[#101c36] border border-white/15 text-xs text-white"
                    >
                      <option value="all">Tüm Kanallar</option>
                      <option value="airbnb">Airbnb</option>
                      <option value="expedia">Expedia</option>
                      <option value="booking">Booking</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="direct">Otel Müşterisi</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Mini Müşteri Kartlığı Grid */}
              {filteredHistory.length === 0 ? (
                <div className="rounded-3xl bg-[#182a50]/80 border border-white/10 p-10 text-center text-sm text-gray-400">
                  Seçili filtrelere uygun misafir konaklama kaydı bulunamadı.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {pagedHistory.map((r) => {
                    const rGuests = r.reservation_guests || [];
                    const primary = rGuests[0] || null;
                    const pb = r.payment_breakdown || {};
                    const fullRoomObj = rooms.find((rm) => rm.id === r.room_id);
                    const rNum = fullRoomObj?.room_number || r.rooms?.room_number || r.room_id;
                    const rName = fullRoomObj?.name || r.rooms?.name || `Oda ${rNum}`;
                    const period = classifyPeriod(r);
                    const nights = Math.max(1, Math.round((new Date(`${r.check_out}T12:00:00`) - new Date(`${r.check_in}T12:00:00`)) / 86400000));
                    const { face } = parseGuestImages(primary?.id_document_path);
                    const displayTitle =
                      rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') ||
                      r.raw_excel_text ||
                      (r.notes ? r.notes.split('—')[0].slice(0, 48) : '') ||
                      r.reservation_code;
                    const initials = String(displayTitle || 'MS')
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase() || '')
                      .join('') || 'MS';
                    const isExpanded = histExpandedId === r.id;
                    const confCode = pb.confirmation_code || r.reservation_code;
                    const doorCode = pb.door_code;
                    const curSym = currencySymbol(r.currency);

                    const statusBadge =
                      r.status === 'no_show'
                        ? { text: '👻 Askıda (Gelmedi)', cls: 'bg-purple-500/20 border-purple-400/40 text-purple-200' }
                        : period === 'active'
                        ? { text: 'Odada', cls: 'bg-rose-500/20 border-rose-400/40 text-rose-200' }
                        : period === 'upcoming'
                        ? { text: 'Gelecek', cls: 'bg-amber-500/20 border-amber-400/40 text-amber-200' }
                        : period === 'cancelled'
                        ? { text: 'İptal', cls: 'bg-gray-500/20 border-gray-400/30 text-gray-300' }
                        : { text: 'Çıkış Yaptı', cls: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200' };
                    const isShort = isShortStayRes(r);

                    return (
                      <div
                        key={r.id}
                        className="group rounded-3xl bg-gradient-to-b from-[#1a2e57]/95 to-[#152547]/95 border border-white/10 hover:border-amber-400/40 p-4 flex flex-col justify-between gap-3.5 shadow-lg transition"
                      >
                        {/* Kart Üst Şerit: Oda & Durum */}
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderRoomThumb(rNum, 'w-10 h-10')}
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-amber-200 truncate">{String(rName).startsWith('Oda ') ? rName : `Oda ${rNum} • ${rName}`}</div>
                                <div className="text-[11px] text-gray-400 flex items-center gap-1.5">
                                  <span>{getChannelLabel(r.channel)}</span>
                                  <span>•</span>
                                  <span className="font-mono text-gray-300">{confCode}</span>
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${statusBadge.cls}`}>
                                {statusBadge.text}
                              </span>
                              {isShort && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-400/20 border border-amber-400/40 text-amber-200">
                                  ⏱️ Kısa / Saatlik ({r.check_in_time || '12:00'}→{r.check_out_time || '11:00'})
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Misafir Profil Başlığı */}
                          <div className="flex items-center gap-3 bg-white/[0.03] border border-white/10 rounded-2xl p-2.5">
                            {face ? (
                              <img
                                src={face}
                                alt={displayTitle}
                                className="w-11 h-11 rounded-xl object-cover border border-amber-400/40 shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500/30 to-amber-500/20 border border-emerald-400/30 flex items-center justify-center text-sm font-bold text-emerald-100 shrink-0">
                                {initials}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-bold text-white truncate">{displayTitle}</div>
                              <div className="text-[11px] text-gray-300 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                <span>👥 {r.guest_count || rGuests.length || 1} kişi</span>
                                {primary?.nationality && <span>🌍 {primary.nationality}</span>}
                                {primary?.phone && <span>📞 {primary.phone}</span>}
                              </div>
                            </div>
                          </div>

                          {/* Tarih & Gece Şeridi */}
                          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-white/[0.05] border border-white/10 p-2.5 text-center">
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-gray-400">Giriş</div>
                              <div className="text-xs font-bold text-emerald-300">{fmtDateTR(r.check_in)}</div>
                              <div className="text-[10px] text-gray-400">{r.check_in_time || '13:00'}</div>
                            </div>
                            <div className="flex flex-col items-center justify-center border-x border-white/10">
                              <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-bold text-amber-200">
                                {nights} Gece
                              </span>
                              {doorCode && (
                                <span className="text-[10px] font-mono text-sky-300 mt-1">🔑 {doorCode}</span>
                              )}
                            </div>
                            <div>
                              <div className="text-[10px] uppercase tracking-wider text-gray-400">Çıkış</div>
                              <div className="text-xs font-bold text-rose-300">{fmtDateTR(r.check_out)}</div>
                              <div className="text-[10px] text-gray-400">{r.check_out_time || '11:00'}</div>
                            </div>
                          </div>

                          {/* Kiminle Kaldı / Misafir Grubu */}
                          <div className="space-y-1.5">
                            <div className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold flex items-center justify-between">
                              <span>Kiminle Kaldı &amp; Kimlik Kayıtları</span>
                              <span className="text-gray-500">{rGuests.length} kayıt</span>
                            </div>
                            {rGuests.length > 0 ? (
                              <div className="space-y-1.5">
                                {rGuests.map((g, idx) => (
                                  <div
                                    key={g.id || idx}
                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/[0.03] border border-white/10 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-semibold text-white">{g.full_name}</span>
                                      <span className="text-gray-400 ml-1.5">
                                        {[g.nationality, g.id_number].filter(Boolean).join(' • ')}
                                      </span>
                                    </div>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                        g.kbs_reported
                                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                          : 'bg-amber-500/15 text-amber-200 border border-amber-400/25'
                                      }`}
                                    >
                                      {g.kbs_reported ? 'KBS ✓' : 'KBS ⏳'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="px-2.5 py-1.5 rounded-xl bg-white/[0.02] border border-white/5 text-[11px] text-gray-400">
                                {pb.other_guests || r.raw_excel_text || 'Kimlik kaydı henüz eklenmemiş'}
                              </div>
                            )}
                            {pb.other_guests && rGuests.length > 0 && (
                              <div className="text-[11px] text-amber-200/80 px-1">
                                👥 Eşlik notu: {pb.other_guests}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Kart Alt Bilgi: Tutar & Detay Açma */}
                        <div className="pt-2.5 border-t border-white/10 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white">
                                {curSym}{Number(r.guest_paid_total || 0).toLocaleString('tr-TR')}
                              </span>
                              {Number(r.remaining_balance || 0) > 0 && (
                                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                                  Kalan: {curSym}{Number(r.remaining_balance).toLocaleString('tr-TR')}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const txt = `${displayTitle} | Oda ${rNum} (${r.check_in} → ${r.check_out}, ${nights} gece) | Kod: ${confCode}${doorCode ? ` | Kapı: ${doorCode}` : ''} | Misafirler: ${rGuests.map((g) => g.full_name).join(', ') || '—'}`;
                                  navigator.clipboard?.writeText(txt);
                                  setStatusMsg(`Kart özeti kopyalandı: ${displayTitle}`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/10 text-[11px] text-gray-200 font-medium"
                              >
                                📋 Kopyala
                              </button>
                              <button
                                type="button"
                                onClick={() => printGuestInvoiceFolio(r, r.rooms || rooms.find((x) => Number(x.id) === Number(r.room_id)))}
                                className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-[11px] text-amber-200 font-bold"
                                title="Bu misafirin konaklama, bahçe ve ödeme faturasını/dökümünü yazdır"
                              >
                                🧾 Fatura
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistExpandedId(isExpanded ? null : r.id)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[11px] text-emerald-200 font-bold"
                              >
                                {isExpanded ? 'Gizle ▲' : 'Detay ▼'}
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 text-[11px] text-gray-300 space-y-1.5">
                              <div><strong>Rezervasyon Kodu:</strong> <span className="font-mono text-white">{r.reservation_code}</span> {pb.confirmation_code && pb.confirmation_code !== r.reservation_code ? `• Onay: ${pb.confirmation_code}` : ''}</div>
                              {pb.booking_date && <div><strong>Booking Tarihi:</strong> {pb.booking_date}</div>}
                              {pb.cancellation_policy && <div><strong>İptal Politikası:</strong> {pb.cancellation_policy}</div>}
                              <div><strong>Tahsilat:</strong> {r.payment_collector || '—'} • Ödenen: {curSym}{Number(r.paid_amount || 0).toLocaleString('tr-TR')}</div>
                              {r.notes && <div><strong>Notlar:</strong> {r.notes}</div>}
                              {rGuests.length > 0 && (
                                <div className="pt-1 border-t border-white/10 space-y-1">
                                  <div className="font-semibold text-amber-200">Tüm Misafir Kimlik Detayı:</div>
                                  {rGuests.map((g, i) => (
                                    <div key={g.id || i} className="text-gray-300">
                                      • {g.full_name} ({g.gender || '—'}, Doğum: {g.birth_date || '—'}, {g.id_type || 'KİMLİK'}: {g.id_number || '—'})
                                    </div>
                                  ))}
                                </div>
                              )}
                              {/* ⚡ Hızlı Oda Taşı & Yanlış Çıkış / Durum Geri Alma */}
                              <div className="pt-2 mt-2 border-t border-white/10 space-y-2">
                                <div className="font-bold text-amber-300">⚡ Hızlı Oda Taşı &amp; Durum Düzelt (Yanlış Çıkış / Askıdan Al)</div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <select
                                    value={histFixRoomMap[r.id] ?? r.room_id}
                                    onChange={(e) => setHistFixRoomMap((prev) => ({ ...prev, [r.id]: Number(e.target.value) }))}
                                    className="rounded-lg bg-[#101c36] border border-amber-400/35 px-2 py-1 text-white font-bold"
                                  >
                                    {rooms.map((rmOpt) => (
                                      <option key={`hf-${r.id}-${rmOpt.id}`} value={rmOpt.id}>
                                        Oda {rmOpt.room_number}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const targetId = Number(histFixRoomMap[r.id] ?? r.room_id);
                                      const targetNo = rooms.find((x) => Number(x.id) === targetId)?.room_number || targetId;
                                      quickFixReservation(r, { room_id: targetId }, `Oda ${rNum} → Oda ${targetNo} taşındı`);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold"
                                  >
                                    🔀 Odaya Taşı
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => quickFixReservation(r, { status: 'checked_in' }, 'Girişe geri alındı (Odada)')}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-bold"
                                  >
                                    🏨 Odada (Geri Al)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => quickFixReservation(r, { status: 'confirmed' }, 'Rezerve durumuna alındı')}
                                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-sky-200 font-bold"
                                  >
                                    📅 Rezerve (Gelmedi)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => quickFixReservation(r, { status: 'no_show' }, 'Misafir gelmedi / Askıya alındı')}
                                    className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/40 text-purple-200 font-bold"
                                  >
                                    👻 Askıya Al
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => quickFixReservation(r, { status: 'checked_out' }, 'Çıkış yapıldı')}
                                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-gray-200 font-bold"
                                  >
                                    ✅ Çıkış Yapıldı
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmAction({
                                      title: `❌ Rezervasyonu İptal Et (${r.reservation_code})`,
                                      message: `Oda ${rNum} — ${displayTitle} kaydını kalıcı olarak İPTAL etmek istiyor musunuz?`,
                                      confirmLabel: 'Evet, İptal Et',
                                      tone: 'rose',
                                      onConfirm: () => quickFixReservation(r, { status: 'cancelled' }, 'Rezervasyon iptal edildi'),
                                    })}
                                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 font-bold"
                                  >
                                    ❌ İptal Et
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {filteredHistory.length > HIST_PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#182a50]/90 border border-white/10 px-4 py-3 text-xs">
                  <span className="text-gray-300">
                    Sayfa <strong className="text-white">{safeHistPage}</strong> / {totalHistPages} • Gösterilen:{' '}
                    <strong className="text-emerald-300">{pagedHistory.length}</strong> / {filteredHistory.length} kart
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeHistPage <= 1}
                      onClick={() => setHistPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white font-bold"
                    >
                      ◀ Önceki
                    </button>
                    {Array.from({ length: totalHistPages }, (_, idx) => idx + 1)
                      .filter((p) => p === 1 || p === totalHistPages || Math.abs(p - safeHistPage) <= 2)
                      .map((p, i, arr) => (
                        <React.Fragment key={`hp-${p}`}>
                          {i > 0 && arr[i - 1] !== p - 1 && <span className="text-gray-500 px-1">…</span>}
                          <button
                            type="button"
                            onClick={() => setHistPage(p)}
                            className={`px-2.5 py-1.5 rounded-lg font-bold ${safeHistPage === p ? 'bg-emerald-500 text-black' : 'bg-white/10 hover:bg-white/20 text-gray-200'}`}
                          >
                            {p}
                          </button>
                        </React.Fragment>
                      ))}
                    <button
                      type="button"
                      disabled={safeHistPage >= totalHistPages}
                      onClick={() => setHistPage((p) => Math.min(totalHistPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white font-bold"
                    >
                      Sonraki ▶
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 3: MUTFAK KDS & QR MENÜ ÜRÜN YÖNETİMİ */}
        {activeTab === 'kds' && (
          <div className="space-y-6">
            {/* Mutfaktan Hizmetliye / Odaya Hızlı İstek Gönderimi */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const custom = dispatchForm.note.trim();
                const picked = dispatchForm.items;
                if (picked.length === 0 && !custom) return;
                const noteBody = `👨‍🍳 MUTFAK/SERVİS İSTEK: ${[...picked, custom].filter(Boolean).join(' • ')}`;
                await updateHkStatus(dispatchForm.room_id, 'inspecting', noteBody);
                setDispatchForm((prev) => ({ ...prev, items: [], note: '', markDirty: false }));
              }}
              className="rounded-3xl bg-[#182a50]/90 border border-amber-400/30 p-4 flex flex-wrap items-center gap-2 text-xs"
            >
              <span className="font-bold text-amber-300 mr-1">🛎️ Hizmetliye / Odaya İstek:</span>
              <select
                value={dispatchForm.room_id}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  setDispatchForm((prev) => ({ ...prev, room_id: nextId }));
                }}
                className="rounded-xl bg-[#101c36] border border-white/15 px-2.5 py-2 text-white font-bold"
              >
                {rooms.map((rm) => <option key={`kds-dp-${rm.id}`} value={rm.id}>Oda {rm.room_number}</option>)}
              </select>
              {['Su / Çay / Kahve İkram', 'Tabak / Çatal / Bardak Alımı', 'Oda Temizlik / Çöp'].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setDispatchForm((p) => ({ ...p, items: p.items.includes(q) ? p.items.filter((x) => x !== q) : [...p.items, q] }))}
                  className={`px-2.5 py-1.5 rounded-xl font-bold border ${dispatchForm.items.includes(q) ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-white/[0.06] border-white/15 text-gray-200'}`}
                >
                  {q}
                </button>
              ))}
              <input
                value={dispatchForm.note}
                onChange={(e) => setDispatchForm((prev) => ({ ...prev, note: e.target.value }))}
                placeholder="Not (ör. Oda 4 tepsi toplama)..."
                className="flex-1 min-w-[160px] rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white"
              />
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold">
                🚀 Gönder
              </button>
            </form>
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3">
                <h2 className="font-serif text-lg font-bold text-white">👨‍🍳 Canlı Mutfak &amp; Oda Servisi Siparişleri</h2>
                {orders.length === 0 ? <div className="text-xs text-gray-400">Aktif sipariş yok.</div> : orders.map((o) => (
                  <div key={o.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold text-white">{o.order_code} • {o.source_type === 'oda' ? `Oda ${o.room_id}` : `Masa ${o.table_number || '01'}`}</div>
                      <div className="text-amber-300">₺{o.total_amount} ({o.payment_method}) • <span className="uppercase text-gray-300">{o.status}</span></div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isPatron && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextAmtStr = window.prompt(`${o.order_code} yeni sipariş tutarı (₺):`, String(o.total_amount || 0));
                              if (nextAmtStr === null) return;
                              const nextAmt = Number(nextAmtStr);
                              if (Number.isNaN(nextAmt) || nextAmt < 0) return;
                              await supabase.from('folio_orders').update({ total_amount: nextAmt }).eq('id', o.id);
                              await recordStaffAction('SIPARIS_DUZENLE', o.order_code, `Yeni tutar: ₺${nextAmt}`);
                              setStatusMsg(`${o.order_code} tutarı ₺${nextAmt} olarak güncellendi.`);
                              loadAll();
                            }}
                            className="px-2 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 font-bold"
                            title="Sipariş tutarını düzenle"
                          >
                            ✏️
                          </button>
                          <button
                            type="button"
                            onClick={() => advanceOrder(o.id, 'cancelled')}
                            className="px-2 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold"
                            title="Siparişi iptal et"
                          >
                            ❌
                          </button>
                        </>
                      )}
                      <button type="button" onClick={() => advanceOrder(o.id, o.status === 'preparing' ? 'ready' : 'delivered')} className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold">
                        {o.status === 'preparing' ? 'Hazır İşaretle' : o.status === 'ready' ? 'Teslim Edildi' : 'Tamamlandı'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3">
                <h2 className="font-serif text-lg font-bold text-white">📦 Arka Bahçe Kafe Stokları</h2>
                <div className="space-y-2 max-h-[260px] overflow-y-auto">
                  {inventory.map((inv) => (
                    <div key={inv.id} className="rounded-xl bg-white/[0.06] border border-white/10 p-2.5 flex items-center justify-between text-xs">
                      <span>{inv.name}</span>
                      <span className="font-bold text-amber-300">{inv.quantity} {inv.unit}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* QR Menü, Oda Servisi & Arka Bahçe Ürün Yönetimi */}
            <div className="rounded-3xl bg-[#182a50]/85 border border-amber-400/25 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-bold text-white">🍽️ QR Menü, Oda Servisi &amp; Arka Bahçe Ürün Yönetimi ({menuItems.length} Ürün)</h2>
                <span className="text-xs text-emerald-300">Eklenen ürünler müşteri QR menüsünde anında görünür</span>
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newMenuItem.name.trim() || !newMenuItem.price) return;
                  const code = `m-${Date.now().toString().slice(-6)}`;
                  const { error } = await supabase.from('cafe_menu_items').insert({
                    code,
                    category: newMenuItem.category,
                    name: newMenuItem.name.trim(),
                    description: newMenuItem.description.trim() || null,
                    price: Number(newMenuItem.price),
                    tag: newMenuItem.tag.trim() || null,
                    active: true,
                  });
                  if (error) { setStatusMsg(`Menü ürün ekleme hatası: ${error.message}`); return; }
                  await recordStaffAction('MENU_URUN_EKLE', code, `${newMenuItem.name} (₺${newMenuItem.price})`);
                  setNewMenuItem({ category: 'Oda Servisi', name: '', description: '', price: '', tag: 'Özel' });
                  setStatusMsg('Yeni QR Menü / Oda Servisi ürünü eklendi!');
                  await loadAll();
                }}
                className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs bg-white/[0.06] border border-white/10 rounded-2xl p-3"
              >
                <select value={newMenuItem.category} onChange={(e) => setNewMenuItem({ ...newMenuItem, category: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-white">
                  <option value="Oda Servisi">Oda Servisi</option>
                  <option value="Serpme & Kahvaltı">Serpme &amp; Kahvaltı</option>
                  <option value="Ana Yemek & Taş Fırın">Ana Yemek &amp; Taş Fırın</option>
                  <option value="3. Nesil Kahve & İçecek">3. Nesil Kahve &amp; İçecek</option>
                  <option value="Tatlı & Lounge">Tatlı &amp; Lounge</option>
                </select>
                <input required placeholder="Ürün Adı" value={newMenuItem.name} onChange={(e) => setNewMenuItem({ ...newMenuItem, name: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <input required type="number" step="0.01" placeholder="Fiyat (₺)" value={newMenuItem.price} onChange={(e) => setNewMenuItem({ ...newMenuItem, price: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <input placeholder="Etiket (Örn: İmza, Sıcak)" value={newMenuItem.tag} onChange={(e) => setNewMenuItem({ ...newMenuItem, tag: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <input placeholder="Açıklama" value={newMenuItem.description} onChange={(e) => setNewMenuItem({ ...newMenuItem, description: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <button type="submit" className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-2">+ Ürün Ekle</button>
              </form>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {menuItems.map((mi) => (
                  <div key={mi.id} className={`rounded-2xl border p-3 space-y-1.5 ${mi.active ? 'bg-black/45 border-white/10' : 'bg-white/[0.05] border-rose-500/25 opacity-60'}`}>
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-[10px] px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 font-semibold">{mi.category}</span>
                      <span className="font-bold text-emerald-300">₺{mi.price}</span>
                    </div>
                    <div className="font-bold text-white">{mi.name}</div>
                    {mi.description && <div className="text-[11px] text-gray-400 line-clamp-2">{mi.description}</div>}
                    <div className="flex justify-between items-center pt-1 border-t border-white/10">
                      <button
                        type="button"
                        onClick={async () => {
                          await supabase.from('cafe_menu_items').update({ active: !mi.active }).eq('id', mi.id);
                          await loadAll();
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${mi.active ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'}`}
                      >
                        {mi.active ? 'Menüde Aktif ✓' : 'Pasif'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await supabase.from('cafe_menu_items').delete().eq('id', mi.id);
                          await loadAll();
                        }}
                        className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px]"
                      >
                        Sil
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: HOUSEKEEPİNG & KASA */}
        {activeTab === 'hk' && (() => {
          const isEn = hkLang === 'en';
          const selRoom = rooms.find((r) => Number(r.id) === Number(qcForm.room_id)) || rooms[0];
          const selActiveRes = selRoom ? reservations.find((r) => r.room_id === selRoom.id && isResActiveNow(r)) : null;
          const selTodayIn = selRoom && !selActiveRes ? reservations.find((r) => r.room_id === selRoom.id && r.status === 'confirmed' && r.check_in === todayStr) : null;
          const selUpcomingList = selRoom
            ? reservations
                .filter((r) => r.room_id === selRoom.id && r.status !== 'cancelled' && r.status !== 'blocked' && r.id !== selActiveRes?.id && r.id !== selTodayIn?.id && r.check_in >= (selActiveRes?.check_out || todayStr))
                .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)))
            : [];
          const selUpcoming = selUpcomingList[0] || null;
          const selSameDayTurnover = Boolean(selActiveRes && selUpcoming && selUpcoming.check_in === selActiveRes.check_out);
          const selGuestsCnt = selActiveRes ? Math.max(Number(selActiveRes.guest_count || 0), selActiveRes.reservation_guests?.length || 0, 1) : 0;
          const qcItems = isEn
            ? [
                { key: 'linen', label: '1. Bed Linen, Pillows & Towels Replaced' },
                { key: 'bathroom', label: '2. Bathroom Disinfection & Amenities Refilled' },
                { key: 'electronics', label: '3. AC, Smart TV & Fiber Wi-Fi Tested' },
                { key: 'minibar', label: '4. Garden QR Stand & Complimentary Delight Placed' },
              ]
            : [
                { key: 'linen', label: '1. Nevresim, Yastık & Havlu Takımı Yenilendi' },
                { key: 'bathroom', label: '2. Banyo Dezenfeksiyonu & Buklet Malzemeleri Tamam' },
                { key: 'electronics', label: '3. Klima, Smart TV & Fiber Wi-Fi Test Edildi' },
                { key: 'minibar', label: '4. Arka Bahçe Oda QR Standı & İkram Lokumu Yerleştirildi' },
              ];
          return (
          <div className="space-y-5">
            {/* Üst Başlık & Canlı Özet Barı + TR/EN Dil Seçimi */}
            <div className="rounded-3xl bg-[#182a50]/90 border border-white/10 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xl">
              <div>
                <h2 className="font-serif text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                  <span>🧹</span> {isEn ? 'Moda Suites Housekeeping & Room Control' : 'Moda Suites Temizlik & Oda Kontrol Paneli'}
                </h2>
                <p className="text-xs text-gray-300 mt-0.5">
                  {isEn
                    ? 'Track occupied, check-out, arrival & dirty rooms in real time; approving a room updates Reception PMS immediately.'
                    : 'Dolu, çıkış yapacak, giriş bekleyen ve temizlikteki odaları seçip kontrol maddelerini onaylayın; PMS ekranında oda anında güncellenir.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                {notifPerm !== 'granted' && typeof Notification !== 'undefined' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const p = await Notification.requestPermission();
                      setNotifPerm(p);
                    }}
                    className="px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold animate-pulse shadow"
                  >
                    🔔 {isEn ? 'Enable Alerts' : 'Bildirim İzni Aç'}
                  </button>
                )}
                <div className="flex items-center rounded-full bg-black/40 border border-white/15 p-0.5 mr-1">
                  {[
                    { id: 'tr', label: '🇹🇷 TR' },
                    { id: 'en', label: '🇬🇧 EN' },
                  ].map((lg) => (
                    <button
                      key={lg.id}
                      type="button"
                      onClick={() => {
                        setHkLang(lg.id);
                        try { localStorage.setItem('ms_hk_lang', lg.id); } catch {}
                      }}
                      className={`px-2.5 py-1 rounded-full transition ${hkLang === lg.id ? 'bg-amber-400 text-slate-950' : 'text-gray-300 hover:text-white'}`}
                    >
                      {lg.label}
                    </button>
                  ))}
                </div>
                <span className="px-3 py-1.5 rounded-full bg-purple-500/20 border border-purple-400/40 text-purple-200">
                  🧹 {isEn ? `Pending: ${dirtyCount}` : `Temizlik Bekleyen: ${dirtyCount} Oda`}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/35 text-rose-200">
                  🔴 {isEn ? `Occupied: ${occupiedToday}` : `Dolu: ${occupiedToday} Oda`}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-amber-400/20 border border-amber-400/35 text-amber-200">
                  🚪 {isEn ? `Check-out: ${todayOutCount}` : `Bugün Çıkış: ${todayOutCount}`}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200">
                  🛎️ {isEn ? `Arrival: ${todayInCount}` : `Bugün Giriş: ${todayInCount}`}
                </span>
                <span className="px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200">
                  ✅ {isEn ? `Clean: ${vacantCleanCount}` : `Boş & Temiz: ${vacantCleanCount} Oda`}
                </span>
              </div>
            </div>

            {/* Mobil Hızlı Geçiş Çubuğu */}
            <div className="lg:hidden sticky top-2 z-20 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#0b1326]/95 backdrop-blur-md border border-white/15 p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => document.getElementById('hk-rooms-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-[40px] rounded-xl bg-white/[0.07] active:bg-amber-400 active:text-slate-950 text-white font-bold text-[11px] px-2 transition"
              >
                🛏️ {isEn ? 'Rooms' : 'Odalar'}
              </button>
              <button
                type="button"
                onClick={() => hkChecklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-[40px] rounded-xl bg-emerald-500/20 border border-emerald-400/35 active:bg-emerald-500 active:text-slate-950 text-emerald-200 font-bold text-[11px] px-2 transition"
              >
                ✅ {isEn ? 'Checklist' : 'Kontrol'}
              </button>
              <button
                type="button"
                onClick={() => document.getElementById('hk-logs-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-[40px] rounded-xl bg-purple-500/20 border border-purple-400/35 active:bg-purple-500 active:text-white text-purple-200 font-bold text-[11px] px-2 transition"
              >
                📋 {isEn ? 'Logs' : 'Geçmiş'}
              </button>
            </div>

            {/* Güvenli Mod: Check-out Bekleyen Dolu Odalar (Müşteri çıkmadan temizlik ekibi GİRMEZ) */}
            {(() => {
              const awaitingCheckout = reservations.filter((r) => r.status === 'checked_in' && r.status !== 'blocked' && r.check_out <= todayStr);
              if (awaitingCheckout.length === 0) return null;
              return (
                <div className="rounded-3xl bg-rose-500/15 border border-rose-400/45 p-4 space-y-2">
                  <div className="font-serif text-sm font-extrabold text-rose-200 flex items-center gap-2">
                    <span>🛑</span>
                    {isEn
                      ? `Occupied — Awaiting Check-out (${awaitingCheckout.length}) — DO NOT ENTER YET`
                      : `Misafir Odada — Check-out Bekleniyor (${awaitingCheckout.length}) — TEMİZLİĞE GİRMEYİN`}
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {awaitingCheckout.map((r) => {
                      const rmNo = r.rooms?.room_number || r.room_id;
                      return (
                        <span key={`hk-wait-${r.id}`} className="px-3 py-1.5 rounded-xl bg-black/40 border border-rose-400/35 text-rose-100 font-bold">
                          ⏳ {isEn ? `Room ${rmNo}` : `Oda ${rmNo}`} ({r.check_out_time || '11:00'})
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Açık Oda İstekleri & Acil Görevler (Her Zaman En Üstte Görünür) */}
            {(() => {
              const urgentRooms = rooms
                .filter((r) => r.housekeeping_status === 'inspecting' || r.housekeeping_status === 'dirty')
                .sort((a, b) => Number(a.room_number || a.id) - Number(b.room_number || b.id));
              if (urgentRooms.length === 0) return null;
              return (
                <div className="rounded-3xl bg-amber-500/15 border-2 border-amber-400/60 p-4 space-y-2.5 shadow-xl shadow-amber-500/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-serif text-sm sm:text-base font-extrabold text-amber-300 flex items-center gap-2">
                      <span>🔔</span>
                      {isEn
                        ? `Active Room Requests & Pending Tasks (${urgentRooms.length})`
                        : `Açık Oda İstekleri & Bekleyen Görevler (${urgentRooms.length})`}
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {urgentRooms.map((ur) => {
                      const urLog = hkLogs.find((l) => Number(l.room_id) === Number(ur.id) && (l.status === ur.housekeeping_status || l.status === 'inspecting' || l.status === 'dirty')) || hkLogs.find((l) => Number(l.room_id) === Number(ur.id));
                      const urNum = ur.room_number || ur.id;
                      const isReq = ur.housekeeping_status === 'inspecting';
                      return (
                        <div key={`urg-${ur.id}`} className="rounded-2xl bg-[#0b1326]/85 border border-amber-400/40 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {renderRoomThumb(urNum, 'w-9 h-9')}
                              <div className="min-w-0">
                                <div className="font-bold text-amber-300 text-xs truncate">
                                  {isEn ? `Room ${urNum}` : `Oda ${urNum}`}
                                </div>
                                <div className="text-[10px] font-bold text-white">
                                  {isReq
                                    ? (isEn ? '🛎️ Room Request' : '🛎️ Oda İsteği')
                                    : (isEn ? '🧹 Needs Cleaning' : '🧹 Temizlik Bekliyor')}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => updateHkStatus(ur.id, 'clean', isEn ? 'Request Completed / Cleaned ✓' : 'İstek Teslim Edildi / Temizlendi ✓')}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px] shrink-0"
                            >
                              {isEn ? '✅ Done' : '✅ Tamamlandı'}
                            </button>
                          </div>
                          {(urLog?.note || urLog?.notes) && (
                            <div className="rounded-xl bg-white/[0.06] px-2.5 py-2 text-xs text-white font-medium">
                              {urLog.note || urLog.notes}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Sol: 10 Oda Grid | Sağ: Seçili Oda Kalite Kontrol & PMS Durumu */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* SOL KOLON: ODA MATRİSİ */}
              <div id="hk-rooms-grid" className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2.5 scroll-mt-16">
                {rooms.map((r) => {
                  const isSel = selRoom && Number(r.id) === Number(selRoom.id);
                  const rActive = reservations.find((res) => res.room_id === r.id && isResActiveNow(res));
                  const rInToday = !rActive ? reservations.find((res) => res.room_id === r.id && res.status === 'confirmed' && res.check_in === todayStr) : null;
                  const rNext = reservations
                    .filter((res) => res.room_id === r.id && res.status !== 'cancelled' && res.status !== 'blocked' && res.id !== rActive?.id && res.id !== rInToday?.id && res.check_in >= (rActive?.check_out || todayStr))
                    .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)))[0] || null;
                  const isDirty = r.housekeeping_status === 'dirty';
                  const isMaint = r.housekeeping_status === 'maintenance';
                  const isOutToday = rActive && rActive.check_out === todayStr;
                  const isSameDayTurn = Boolean(rActive && rNext && rNext.check_in === rActive.check_out);
                  const gCnt = rActive ? Math.max(Number(rActive.guest_count || 0), rActive.reservation_guests?.length || 0, 1) : 0;
                  const inCnt = rInToday ? Math.max(Number(rInToday.guest_count || 0), rInToday.reservation_guests?.length || 0, 1) : 0;
                  return (
                    <button
                      key={`hk-rm-${r.id}`}
                      type="button"
                      onClick={() => {
                        setQcForm((prev) => ({ ...prev, room_id: r.id }));
                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                          setTimeout(() => hkChecklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                        }
                      }}
                      className={`text-left rounded-2xl p-3 border transition-all space-y-1.5 ${
                        isSel
                          ? 'bg-amber-500/15 border-amber-400 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/50'
                          : isDirty
                          ? 'bg-purple-500/10 hover:bg-purple-500/15 border-purple-400/35'
                          : rActive
                          ? 'bg-rose-500/10 hover:bg-rose-500/15 border-rose-400/30'
                          : rInToday
                          ? 'bg-sky-500/10 hover:bg-sky-500/15 border-sky-400/35'
                          : 'bg-[#182a50]/85 hover:bg-white/[0.08] border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          {renderRoomThumb(r.room_number || r.id, 'w-8 h-8')}
                          <div className="min-w-0">
                            <div className="font-serif font-bold text-white text-sm leading-tight truncate">{isEn ? `Room ${r.room_number}` : `Oda ${r.room_number}`}</div>
                            <div className="text-[10px] text-gray-300 truncate">{r.name || 'Suit'}</div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-0.5 shrink-0">
                          {isDirty && <span className="px-1.5 py-0.5 rounded bg-purple-500/30 text-purple-200 text-[9px] font-bold">🧹 {isEn ? 'Dirty' : 'Kirli'}</span>}
                          {isOutToday && <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-200 text-[9px] font-bold">🚪 {isEn ? 'Out' : 'Çıkış'}</span>}
                          {!isOutToday && rInToday && <span className="px-1.5 py-0.5 rounded bg-sky-400/25 text-sky-200 text-[9px] font-bold">🛎️ {isEn ? 'In' : 'Giriş'}</span>}
                        </div>
                      </div>
                      <div className={`text-[11px] font-bold ${
                        rActive ? 'text-rose-300' : isDirty ? 'text-purple-300' : isMaint ? 'text-amber-300' : rInToday ? 'text-sky-300' : 'text-emerald-300'
                      }`}>
                        {rActive
                          ? (rActive.status === 'blocked'
                              ? (isEn ? '🔒 Blocked' : '🔒 Satışa Kapalı')
                              : (isEn ? `🔴 Occupied (${gCnt})` : `🔴 Dolu (${gCnt} Kişi)`))
                          : isDirty
                          ? (isEn ? '🧹 Pending Cleaning' : '🧹 Temizlik Bekliyor')
                          : isMaint
                          ? (isEn ? '🔧 Maintenance' : '🔧 Bakımda')
                          : rInToday
                          ? (isEn ? `🛎️ Arrival (${rInToday.check_in_time || '13:00'})` : `🛎️ Giriş (${rInToday.check_in_time || '13:00'})`)
                          : (isEn ? '✅ Clean & Ready' : '✅ Temiz & Hazır')}
                      </div>
                      <div className="text-[10px] text-gray-400 truncate">
                        {rActive
                          ? (isSameDayTurn
                              ? `🔄 ${fmtShortDateTR(rActive.check_out)} ${isEn ? 'Out + In' : 'Çıkış + Giriş'}`
                              : `${isEn ? 'Out' : 'Çıkış'}: ${fmtShortDateTR(rActive.check_out)} (${rActive.check_out_time || '11:00'})`)
                          : rInToday
                          ? (isEn ? `${inCnt} guest(s) arriving today` : `Bugün ${inCnt} kişi gelecek`)
                          : rNext
                          ? `${isEn ? 'Reserved' : 'Rezerve'}: ${fmtShortDateTR(rNext.check_in)}`
                          : (isEn ? 'Available' : 'Müsait')}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* SAĞ KOLON: SEÇİLİ ODA KALİTE KONTROL LİSTESİ & PMS DURUMU */}
              {selRoom && (
                <div ref={hkChecklistRef} className="lg:col-span-7 rounded-3xl bg-[#182a50]/90 border border-white/15 p-4 sm:p-6 space-y-4 shadow-xl scroll-mt-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {renderRoomThumb(selRoom.room_number || selRoom.id, 'w-11 h-11')}
                      <div className="min-w-0">
                        <h3 className="font-serif text-xl font-bold text-white truncate">
                          {isEn ? `Room ${selRoom.room_number} — Quality Checklist` : `Oda ${selRoom.room_number} — Kalite Kontrol Listesi`}
                        </h3>
                      <div className="text-xs text-gray-300 mt-0.5">
                        {selRoom.name || 'Suit'} • {isEn ? 'Cleaning Status:' : 'Temizlik Durumu:'}{' '}
                        <strong className={selRoom.housekeeping_status === 'clean' ? 'text-emerald-300' : selRoom.housekeeping_status === 'dirty' ? 'text-purple-300' : 'text-amber-300'}>
                          {selRoom.housekeeping_status === 'clean'
                            ? (isEn ? 'Clean & Ready' : 'Temiz & Hazır')
                            : selRoom.housekeeping_status === 'dirty'
                            ? (isEn ? 'Pending Cleaning' : 'Temizlik Bekliyor')
                            : (isEn ? 'Maintenance' : 'Bakımda')}
                        </strong>
                        {selRoom.last_cleaned_at ? ` • ${isEn ? 'Last Cleaned:' : 'Son Temizlik:'} ${new Date(selRoom.last_cleaned_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}
                      </div>
                    </div>
                    </div>
                  </div>

                  {/* Canlı PMS Oda Durumu (Hizmetli Farkındalığı — Fiyat İçermez) */}
                  <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                    <div className={`rounded-2xl p-3 border ${selActiveRes ? 'bg-rose-500/10 border-rose-400/30' : 'bg-emerald-500/10 border-emerald-400/30'}`}>
                      <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">{isEn ? 'Live Room Status (PMS)' : 'Anlık Oda Durumu (PMS)'}</div>
                      {selActiveRes ? (
                        <div className="mt-1 space-y-0.5">
                          <div className="font-bold text-rose-200">
                            {selActiveRes.status === 'blocked'
                              ? (isEn ? '🔒 Blocked' : '🔒 Satışa Kapalı (Blokaj)')
                              : (isEn ? `🔴 Occupied • ${selGuestsCnt} Guest(s) Inside` : `🔴 Oda Dolu • ${selGuestsCnt} Kişi İçeride`)}
                          </div>
                          <div className="text-gray-300">
                            {isEn ? 'In:' : 'Giriş:'} {fmtDateTR(selActiveRes.check_in)} → {isEn ? 'Out:' : 'Çıkış:'} <strong>{fmtDateTR(selActiveRes.check_out)} ({selActiveRes.check_out_time || '11:00'})</strong>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-1 font-bold text-emerald-300">{isEn ? '🟢 Room Currently Vacant' : '🟢 Oda Şu An Boş'}</div>
                      )}
                    </div>
                    <div className={`rounded-2xl p-3 border ${selTodayIn || selSameDayTurnover ? 'bg-sky-500/15 border-sky-400/40' : 'bg-white/[0.04] border-white/10'}`}>
                      <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">{isEn ? 'Next Reservation' : 'Sıradaki Rezervasyon'}</div>
                      {selTodayIn ? (
                        <div className="mt-1 space-y-0.5">
                          <div className="font-bold text-sky-200">
                            {isEn ? `🚨 Arrival Today at ${selTodayIn.check_in_time || '13:00'}!` : `🚨 Bugün ${selTodayIn.check_in_time || '13:00'} Giriş Bekliyor!`}
                          </div>
                          <div className="text-gray-300">
                            {Math.max(Number(selTodayIn.guest_count || 0), selTodayIn.reservation_guests?.length || 0, 1)} {isEn ? 'Guest(s)' : 'Kişi'} • {isEn ? 'Out:' : 'Çıkış:'} {fmtDateTR(selTodayIn.check_out)}
                          </div>
                        </div>
                      ) : selUpcoming ? (
                        <div className="mt-1 space-y-0.5">
                          <div className={`font-bold ${selSameDayTurnover ? 'text-sky-200' : 'text-amber-200'}`}>
                            {selSameDayTurnover ? (isEn ? '🔄 Same-Day Turnover!' : '🔄 Aynı Gün Devir!') : (isEn ? '🟡 Reserved:' : '🟡 Rezerve:')} {fmtDateTR(selUpcoming.check_in)} ({selUpcoming.check_in_time || '13:00'})
                          </div>
                          <div className="text-gray-300">
                            {Math.max(Number(selUpcoming.guest_count || 0), selUpcoming.reservation_guests?.length || 0, 1)} {isEn ? 'Guest(s)' : 'Kişi'} • {isEn ? 'Out:' : 'Çıkış:'} {fmtDateTR(selUpcoming.check_out)}
                          </div>
                        </div>
                      ) : selActiveRes ? (
                        <div className="mt-1 text-gray-300">{isEn ? `No booking after check-out (${fmtDateTR(selActiveRes.check_out)})` : `Çıkış (${fmtDateTR(selActiveRes.check_out)}) sonrası rezervasyon yok`}</div>
                      ) : (
                        <div className="mt-1 text-emerald-300 font-semibold">{isEn ? 'No upcoming reservation (Available)' : 'Yaklaşan rezervasyon yok (Müsait)'}</div>
                      )}
                    </div>
                  </div>

                  {/* 4 Maddelik Kalite Kontrol Kutucukları */}
                  <div className="space-y-2">
                    {qcItems.map((item) => (
                      <label
                        key={item.key}
                        className={`flex items-center gap-3 rounded-2xl p-3 border cursor-pointer transition ${
                          qcForm[item.key]
                            ? 'bg-emerald-500/10 border-emerald-400/35 text-white'
                            : 'bg-black/25 border-white/10 text-gray-300 hover:bg-white/[0.05]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(qcForm[item.key])}
                          onChange={(e) => setQcForm({ ...qcForm, [item.key]: e.target.checked })}
                          className="w-4 h-4 accent-emerald-500 rounded shrink-0"
                        />
                        <span className="text-xs sm:text-sm font-medium">{item.label}</span>
                      </label>
                    ))}
                  </div>

                  <input
                    placeholder={isEn ? 'Add missing item, maintenance or cleaning note (optional)...' : 'Eksik, arıza veya temizlik notu ekle (opsiyonel)...'}
                    value={qcForm.note}
                    onChange={(e) => setQcForm({ ...qcForm, note: e.target.value })}
                    className="w-full rounded-2xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-xs text-white"
                  />

                  <button
                    type="button"
                    onClick={async () => {
                      setQcForm((prev) => ({ ...prev, linen: true, bathroom: true, minibar: true, electronics: true, note: '' }));
                      await updateHkStatus(selRoom.id, 'clean', qcForm.note.trim() || '4/4 Kalite Kontrol Tam Onay ✓');
                    }}
                    className="w-full py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition"
                  >
                    {isEn ? '✅ Approve 100% & Mark Clean/Ready in PMS' : "✅ Odayı %100 Onayla & Resepsiyon PMS'de Boş/Temiz Yap"}
                  </button>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => updateHkStatus(selRoom.id, 'dirty', qcForm.note.trim() || 'Temizlik bekliyor olarak işaretlendi')}
                      className="py-2.5 px-3 rounded-xl bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/35 text-purple-200 font-bold"
                    >
                      {isEn ? '🧹 Mark Pending Cleaning' : '🧹 Temizlik Bekliyor Yap'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const missing = [
                          !qcForm.linen && (isEn ? 'Linen/Towels' : 'Çarşaf/Havlu'),
                          !qcForm.bathroom && (isEn ? 'Bathroom' : 'Banyo'),
                          !qcForm.electronics && (isEn ? 'AC/TV/Wi-Fi' : 'Klima/TV/Wi-Fi'),
                          !qcForm.minibar && (isEn ? 'QR/Amenity' : 'QR/İkram'),
                        ].filter(Boolean);
                        const detail = [missing.length ? `${isEn ? 'Missing' : 'Eksik'}: ${missing.join(', ')}` : '', qcForm.note.trim()].filter(Boolean).join(' • ') || (isEn ? 'Issue Reported' : 'Eksik / Arıza Bildirimi');
                        setQcForm((prev) => ({ ...prev, note: '' }));
                        await updateHkStatus(selRoom.id, 'dirty', detail);
                      }}
                      className="py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-rose-200 font-bold"
                    >
                      {isEn ? '🚨 Report Missing / Issue' : '🚨 Eksik / Sorun Bildir'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateHkStatus(selRoom.id, 'maintenance', qcForm.note.trim() || 'Bakıma alındı')}
                      className="py-2.5 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-bold"
                    >
                      {isEn ? '🔧 Set Maintenance' : '🔧 Bakıma Al'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Alt: Tüm Odalar (1–10) Canlı Temizlik, Doluluk & Son İşlem Özeti */}
            <div id="hk-logs-section" className="rounded-3xl bg-[#182a50]/85 border border-purple-400/25 p-4 sm:p-5 space-y-3 scroll-mt-16">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-base sm:text-lg font-bold text-white">
                  {isEn ? `📋 Live Room Status & Cleaning Summary (${rooms.length} Rooms)` : `📋 Canlı Oda Durumu & Temizlik Özeti (${rooms.length} Oda)`}
                </h2>
                <span className="text-[11px] text-gray-300">
                  {isEn ? 'Tap any room to open checklist' : 'Oda kontrolünü açmak için karta dokunun'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5 text-xs">
                {[...rooms]
                  .sort((a, b) => Number(a.room_number || a.id) - Number(b.room_number || b.id))
                  .map((hlRoom) => {
                  const roomNum = hlRoom.room_number || hlRoom.id;
                  const rawName = String(hlRoom.name || '').trim();
                  const cleanSub = rawName.replace(new RegExp(`^(Oda|Room)\\s*${roomNum}\\s*[—–\\-•:]?\\s*`, 'i'), '').trim();
                  const latestLog = hkLogs.find((l) => Number(l.room_id) === Number(hlRoom.id)) || null;
                  const hlActive = reservations.find((r) => Number(r.room_id) === Number(hlRoom.id) && isResActiveNow(r));
                  const hlInToday = !hlActive ? reservations.find((r) => Number(r.room_id) === Number(hlRoom.id) && r.status === 'confirmed' && r.check_in === todayStr) : null;
                  const hlGuestCnt = hlActive ? Math.max(Number(hlActive.guest_count || 0), hlActive.reservation_guests?.length || 0, 1) : 0;
                  const curHk = hlRoom.housekeeping_status || 'clean';
                  const curHkLabel = curHk === 'dirty'
                    ? (isEn ? '🧹 Needs Cleaning' : '🧹 Temizlik Bekliyor')
                    : curHk === 'maintenance'
                    ? (isEn ? '🔧 Maintenance' : '🔧 Bakımda')
                    : curHk === 'inspecting'
                    ? (isEn ? '🛎️ Room Request' : '🛎️ Oda İsteği')
                    : (isEn ? '✅ Clean & Ready' : '✅ Temiz & Hazır');
                  const lastTime = latestLog?.created_at || hlRoom.last_cleaned_at;
                  return (
                  <div
                    key={`hk-live-${hlRoom.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setQcForm((prev) => ({ ...prev, room_id: hlRoom.id }));
                      setTimeout(() => hkChecklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setQcForm((prev) => ({ ...prev, room_id: hlRoom.id }));
                        setTimeout(() => hkChecklistRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
                      }
                    }}
                    className={`rounded-xl border p-3 space-y-2 cursor-pointer transition hover:border-amber-400/50 active:scale-[0.99] ${
                      curHk === 'inspecting'
                        ? 'bg-amber-400/10 border-amber-400/45'
                        : curHk === 'dirty'
                        ? 'bg-purple-500/10 border-purple-400/40'
                        : 'bg-white/[0.06] border-white/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {renderRoomThumb(roomNum, 'w-10 h-10')}
                        <div className="min-w-0">
                          <div className="font-bold text-amber-300 text-xs leading-tight truncate">
                            {isEn ? `Room ${roomNum}` : `Oda ${roomNum}`}
                          </div>
                          {cleanSub && (
                            <div className="text-[11px] text-white/90 font-medium truncate">{cleanSub}</div>
                          )}
                        </div>
                      </div>
                      {lastTime && (
                        <span className="text-[10px] text-gray-400 shrink-0">
                          {new Date(lastTime).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        hlActive?.status === 'blocked'
                          ? 'bg-slate-500/30 text-slate-200'
                          : hlActive
                          ? 'bg-rose-500/25 text-rose-200'
                          : hlInToday
                          ? 'bg-sky-500/25 text-sky-200'
                          : 'bg-emerald-500/20 text-emerald-200'
                      }`}>
                        {hlActive?.status === 'blocked'
                          ? (isEn ? '🔒 Blocked' : '🔒 Kapalı')
                          : hlActive
                          ? (isEn ? `🔴 Occupied (${hlGuestCnt})` : `🔴 Dolu (${hlGuestCnt} Kişi)`)
                          : hlInToday
                          ? (isEn ? '🛎️ Arrival Today' : '🛎️ Bugün Giriş')
                          : (isEn ? '🟢 Vacant' : '🟢 Boş')}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        curHk === 'dirty'
                          ? 'bg-purple-500/30 text-purple-200'
                          : curHk === 'maintenance'
                          ? 'bg-amber-500/25 text-amber-200'
                          : curHk === 'inspecting'
                          ? 'bg-amber-400/30 text-amber-100'
                          : 'bg-emerald-500/25 text-emerald-200'
                      }`}>
                        {curHkLabel}
                      </span>
                    </div>
                    {(latestLog?.note || latestLog?.notes) && (
                      <div className="text-[11px] text-gray-200 line-clamp-2">{latestLog.note || latestLog.notes}</div>
                    )}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="text-[10px] text-gray-400 truncate">
                        {latestLog?.staff_name ? `👤 ${latestLog.staff_name}` : (isEn ? 'No active request' : 'Aktif talep yok')}
                      </div>
                      {curHk === 'inspecting' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateHkStatus(hlRoom.id, 'clean', isEn ? 'Request Completed / Delivered ✓' : 'İstek Teslim Edildi / Tamamlandı ✓');
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[10px] shrink-0"
                        >
                          {isEn ? '✅ Done' : '✅ Teslim Edildi'}
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          </div>
          );
        })()}

        {/* TAB 4B: KASA GELİR / GİDER / KÂR DEFTERİ (PATRON) */}
        {activeTab === 'kasa' && isPatron && (
          <div className="space-y-6">
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2"><Wallet className="w-5 h-5 text-amber-400" /> Kasa Gelir / Gider / Kâr Defteri (₺ TL • € EUR • $ USD)</h2>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => downloadCsv(`modasuite-kasa-${todayStr}.csv`, ['Tarih', 'Tip', 'Para Birimi', 'Yöntem', 'Tutar', 'Açıklama'], ledger.map((l) => [l.entry_date, l.entry_type, parseLedgerCurrency(l), l.payment_method, l.amount, l.description]))}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold"
                  >
                    📊 Kasa Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const sumByCur = (cur, type) => ledger.filter((l) => parseLedgerCurrency(l) === cur && (type ? l.entry_type === type : l.entry_type !== 'gelir')).reduce((s, l) => s + Number(l.amount || 0), 0);
                      const tryIn = sumByCur('TRY', 'gelir');
                      const tryOut = sumByCur('TRY', null);
                      const tryNet = tryIn - tryOut;
                      const eurIn = sumByCur('EUR', 'gelir');
                      const eurOut = sumByCur('EUR', null);
                      const usdIn = sumByCur('USD', 'gelir');
                      const usdOut = sumByCur('USD', null);
                      const extraFx = [
                        (eurIn || eurOut) ? `EUR Net: €${Math.round(eurIn - eurOut).toLocaleString('tr-TR')}` : '',
                        (usdIn || usdOut) ? `USD Net: $${Math.round(usdIn - usdOut).toLocaleString('tr-TR')}` : '',
                      ].filter(Boolean).join(' • ');
                      const trs = ledger.map((l) => `<tr><td>${l.entry_date}</td><td>${l.entry_type.toUpperCase()}</td><td>${l.payment_method}</td><td>${l.description || ''}</td><td><strong>${l.entry_type === 'gelir' ? '+' : '-'}${currencySymbol(parseLedgerCurrency(l))}${Number(l.amount || 0).toLocaleString('tr-TR')}</strong></td></tr>`).join('');
                      printHtmlReport(
                        'Kasa Gelir / Gider / Kâr Raporu',
                        `${ledger.length} Hareket • Net TL: ₺${Math.round(tryNet).toLocaleString('tr-TR')}${extraFx ? ` • ${extraFx}` : ''}`,
                        `<div class="grid">
                          <div class="stat"><span>💰 Toplam Gelir (TL)</span><strong>+₺${Math.round(tryIn).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>➖ Toplam Gider (TL)</span><strong>-₺${Math.round(tryOut).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>🏦 Net Kasa Kârı (TL)</span><strong>₺${Math.round(tryNet).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>📋 Toplam Kayıt</span><strong>${ledger.length} Hareket</strong></div>
                        </div>
                        <table><thead><tr><th>Tarih</th><th>Tip</th><th>Yöntem</th><th>Açıklama</th><th>Tutar</th></tr></thead><tbody>${trs}</tbody></table>`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/35 text-amber-200 font-bold"
                  >
                    🖨️ Kasa PDF
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const rep = buildZReportData({ dateStr: todayStr, rooms, reservations, guests, ledger, orders });
                      const jpg = await renderZReportJpeg(rep);
                      setZReportPreview({ ...jpg, report: rep });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/45 text-emerald-100 font-bold"
                  >
                    📸 Z-Raporu JPEG → WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const todayLed = ledger.filter((l) => l.entry_date === todayStr);
                      const sumMethod = (rx) => todayLed.filter((l) => l.entry_type === 'gelir' && parseLedgerCurrency(l) === 'TRY' && rx.test(l.payment_method || '')).reduce((s, l) => s + Number(l.amount || 0), 0);
                      const cashIn = sumMethod(/nakit/i);
                      const posIn = sumMethod(/pos|kart/i);
                      const ibanIn = sumMethod(/iban|havale/i);
                      const otherIn = todayLed.filter((l) => l.entry_type === 'gelir' && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0) - cashIn - posIn - ibanIn;
                      const expOut = todayLed.filter((l) => l.entry_type !== 'gelir' && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                      const netToday = cashIn + posIn + ibanIn + otherIn - expOut;
                      const occCnt = rooms.filter((rm) => reservations.some((r) => r.room_id === rm.id && r.status === 'checked_in')).length;
                      const occPct = rooms.length ? Math.round((occCnt / rooms.length) * 100) : 0;
                      const todayTrs = todayLed.map((l) => `<tr><td>${l.entry_type.toUpperCase()}</td><td>${l.payment_method}</td><td>${l.description || ''}</td><td><strong>${l.entry_type === 'gelir' ? '+' : '-'}${currencySymbol(parseLedgerCurrency(l))}${Number(l.amount || 0).toLocaleString('tr-TR')}</strong></td></tr>`).join('') || '<tr><td colspan="4">Bugün kasa hareketi yok</td></tr>';
                      const openList = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && Number(r.remaining_balance || 0) > 0 && String(r.check_in || '') <= todayStr);
                      const openTotalTry = openList.filter((r) => (r.currency || 'TRY') === 'TRY').reduce((s, r) => s + Number(r.remaining_balance || 0), 0);
                      const openBals = openList.map((r) => `<tr><td>Oda ${r.rooms?.room_number || r.room_id}</td><td>${r.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code}</td><td>${r.check_in} → ${r.check_out}</td><td><strong>${currencySymbol(r.currency)}${Number(r.remaining_balance).toLocaleString('tr-TR')}</strong></td></tr>`).join('') || '<tr><td colspan="4">Bugün ve öncesine ait açık bakiye yok</td></tr>';
                      printHtmlReport(
                        `Günlük Z-Raporu (${todayStr})`,
                        `Doluluk: ${occCnt}/${rooms.length} Oda (%${occPct}) • Net Gün Sonu TL: ₺${netToday.toLocaleString('tr-TR')}`,
                        `<div class="grid">
                          <div class="stat"><span>💵 Nakit Giriş</span><strong>₺${cashIn.toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>💳 POS / Kart</span><strong>₺${posIn.toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>🏦 IBAN / Havale</span><strong>₺${ibanIn.toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>➖ Bugünkü Gider</span><strong>-₺${expOut.toLocaleString('tr-TR')}</strong></div>
                        </div>
                        <h3>Bugünkü Kasa Hareketleri (${todayLed.length})</h3>
                        <table><thead><tr><th>Tip</th><th>Yöntem</th><th>Açıklama</th><th>Tutar</th></tr></thead><tbody>${todayTrs}</tbody></table>
                        <h3>Tahsil Edilecek Açık Bakiyeler — Bugün &amp; Geçmiş (${openList.length} Kayıt • Toplam: ₺${Math.round(openTotalTry).toLocaleString('tr-TR')})</h3>
                        <table><thead><tr><th>Oda</th><th>Misafir</th><th>Tarih</th><th>Kalan</th></tr></thead><tbody>${openBals}</tbody></table>`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/45 text-indigo-100 font-bold"
                  >
                    🧾 Günlük Z-Raporu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d7 = toLocalDateStr(new Date(nowObj.getTime() - 7 * 86400000));
                      const d30 = toLocalDateStr(new Date(nowObj.getTime() - 30 * 86400000));
                      const calcSpan = (fromStr) => {
                        const rows = ledger.filter((l) => l.entry_date >= fromStr && parseLedgerCurrency(l) === 'TRY');
                        const inc = rows.filter((l) => l.entry_type === 'gelir').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const exp = rows.filter((l) => l.entry_type !== 'gelir').reduce((s, l) => s + Number(l.amount || 0), 0);
                        return { inc, exp, net: inc - exp, cnt: rows.length };
                      };
                      const s7 = calcSpan(d7);
                      const s30 = calcSpan(d30);
                      const chTotals = ['direct', 'airbnb', 'expedia', 'booking', 'whatsapp'].map((ch) => {
                        const cRows = (historyReservations.length ? historyReservations : reservations).filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.check_in >= d30 && String(r.channel || '').toLowerCase().includes(ch));
                        const sum = cRows.reduce((s, r) => s + Number(r.guest_paid_total || 0), 0);
                        return `<tr><td>${getChannelLabel(ch)}</td><td>${cRows.length} Kayıt</td><td><strong>₺${Math.round(sum).toLocaleString('tr-TR')}</strong></td></tr>`;
                      }).join('');
                      printHtmlReport(
                        '7 Günlük & 30 Günlük Finansal Performans Raporu',
                        `Rapor Tarihi: ${todayStr}`,
                        `<div class="grid">
                          <div class="stat"><span>Son 7 Gün Gelir</span><strong>+₺${Math.round(s7.inc).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>Son 7 Gün Net Kâr</span><strong>₺${Math.round(s7.net).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>Son 30 Gün Gelir</span><strong>+₺${Math.round(s30.inc).toLocaleString('tr-TR')}</strong></div>
                          <div class="stat"><span>Son 30 Gün Net Kâr</span><strong>₺${Math.round(s30.net).toLocaleString('tr-TR')}</strong></div>
                        </div>
                        <h3>Son 30 Gün Kanal Bazlı Konaklama Cirosu</h3>
                        <table><thead><tr><th>Kanal</th><th>Kayıt Adedi</th><th>Toplam Tutar</th></tr></thead><tbody>${chTotals}</tbody></table>`
                      );
                    }}
                    className="px-2.5 py-1 rounded-lg bg-purple-500/25 hover:bg-purple-500/40 border border-purple-400/45 text-purple-100 font-bold"
                  >
                    📈 7g / 30g Rapor
                  </button>
                  <span className="text-gray-400">Kurlar:</span>
                  <label className="flex items-center gap-1 bg-white/[0.06] border border-white/10 rounded-lg px-2 py-1">
                    <span className="text-amber-300 font-bold">1 € =</span>
                    <input
                      type="number"
                      step="0.1"
                      value={fxRates.EUR}
                      onChange={(e) => {
                        const next = { ...fxRates, EUR: Number(e.target.value) || 38.5 };
                        setFxRates(next);
                        localStorage.setItem('ms_fx_rates', JSON.stringify(next));
                      }}
                      className="w-14 bg-transparent text-white font-mono focus:outline-none"
                    />
                    <span className="text-gray-400">₺</span>
                  </label>
                  <label className="flex items-center gap-1 bg-white/[0.06] border border-white/10 rounded-lg px-2 py-1">
                    <span className="text-emerald-300 font-bold">1 $ =</span>
                    <input
                      type="number"
                      step="0.1"
                      value={fxRates.USD}
                      onChange={(e) => {
                        const next = { ...fxRates, USD: Number(e.target.value) || 35.5 };
                        setFxRates(next);
                        localStorage.setItem('ms_fx_rates', JSON.stringify(next));
                      }}
                      className="w-14 bg-transparent text-white font-mono focus:outline-none"
                    />
                    <span className="text-gray-400">₺</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => fetchLiveFxRates(false)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 font-bold"
                    title="Güncel gerçek piyasa döviz kurunu çek"
                  >
                    🔄 Canlı Kur{fxMeta ? ' ✓' : ''}
                  </button>
                </div>
              </div>

              {(() => {
                const sums = { TRY: { in: 0, out: 0 }, EUR: { in: 0, out: 0 }, USD: { in: 0, out: 0 } };
                ledger.forEach((l) => {
                  const cur = parseLedgerCurrency(l);
                  const amt = Number(l.amount || 0);
                  if (l.entry_type === 'gelir') sums[cur].in += amt;
                  else sums[cur].out += amt;
                });
                const netTryTotal =
                  (sums.TRY.in - sums.TRY.out) +
                  (sums.EUR.in - sums.EUR.out) * fxRates.EUR +
                  (sums.USD.in - sums.USD.out) * fxRates.USD;
                return (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {[
                      { code: 'TRY', sym: '₺', title: 'TL Kasa (₺)', border: 'border-emerald-400/30', accent: 'text-emerald-300' },
                      { code: 'EUR', sym: '€', title: 'Euro Kasa (€)', border: 'border-amber-400/30', accent: 'text-amber-300' },
                      { code: 'USD', sym: '$', title: 'Dolar Kasa ($)', border: 'border-sky-400/30', accent: 'text-sky-300' },
                    ].map((c) => {
                      const net = sums[c.code].in - sums[c.code].out;
                      return (
                        <div key={c.code} className={`rounded-2xl bg-black/45 border ${c.border} p-3.5 space-y-1`}>
                          <div className="text-gray-400 font-semibold">{c.title}</div>
                          <div className={`font-serif text-lg font-bold ${net >= 0 ? c.accent : 'text-rose-300'}`}>
                            Net Kâr: {c.sym}{net.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                          </div>
                          <div className="text-[11px] text-gray-300 flex justify-between">
                            <span className="text-emerald-300">Gelir: +{c.sym}{sums[c.code].in.toLocaleString('tr-TR')}</span>
                            <span className="text-rose-300">Gider: -{c.sym}{sums[c.code].out.toLocaleString('tr-TR')}</span>
                          </div>
                        </div>
                      );
                    })}
                    <div className="rounded-2xl bg-gradient-to-br from-emerald-950/60 to-black/60 border border-emerald-400/40 p-3.5 space-y-1">
                      <div className="text-gray-300 font-semibold">Toplam Net Kâr (TL Bazlı)</div>
                      <div className={`font-serif text-xl font-bold ${netTryTotal >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                        ₺{Math.round(netTryTotal).toLocaleString('tr-TR')}
                      </div>
                      {(() => {
                        const isB = (l) => l.category === 'bahce' || /arka bahçe|bahçe|bahce|kafe|masa/i.test(l.description || '');
                        const isE = (l) => l.category === 'oda_ekstra' || /ekstra|minibar|kahvaltı|geç çıkış|coworking/i.test(l.description || '');
                        const otelNetTry = ledger.filter((l) => l.entry_type === 'gelir' && !isB(l) && !isE(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const bahceNetTry = ledger.filter((l) => l.entry_type === 'gelir' && isB(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const extraNetTry = ledger.filter((l) => l.entry_type === 'gelir' && isE(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const eurNetTry = Math.round((sums.EUR.in - sums.EUR.out) * fxRates.EUR);
                        const usdNetTry = Math.round((sums.USD.in - sums.USD.out) * fxRates.USD);
                        return (
                          <div className="text-[10px] text-gray-300 space-y-0.5 pt-1 border-t border-white/10">
                            {otelNetTry > 0 && <div className="flex justify-between"><span>🏨 Otel TL:</span><span className="text-white font-semibold">+₺{Math.round(otelNetTry).toLocaleString('tr-TR')}</span></div>}
                            {bahceNetTry > 0 && <div className="flex justify-between"><span>🌿 Bahçe TL:</span><span className="text-emerald-300 font-semibold">+₺{Math.round(bahceNetTry).toLocaleString('tr-TR')}</span></div>}
                            {extraNetTry > 0 && <div className="flex justify-between"><span>➕ Ekstra TL:</span><span className="text-amber-300 font-semibold">+₺{Math.round(extraNetTry).toLocaleString('tr-TR')}</span></div>}
                            {(sums.EUR.in - sums.EUR.out) !== 0 && <div className="flex justify-between"><span>🇪🇺 Euro (€{sums.EUR.in - sums.EUR.out}×{fxRates.EUR}):</span><span className="text-amber-200 font-semibold">+₺{eurNetTry.toLocaleString('tr-TR')}</span></div>}
                            {(sums.USD.in - sums.USD.out) !== 0 && <div className="flex justify-between"><span>🇺🇸 Dolar (${sums.USD.in - sums.USD.out}×{fxRates.USD}):</span><span className="text-sky-200 font-semibold">+₺{usdNetTry.toLocaleString('tr-TR')}</span></div>}
                            {sums.TRY.out > 0 && <div className="flex justify-between"><span>➖ Gider TL:</span><span className="text-rose-300 font-semibold">-₺{Math.round(sums.TRY.out).toLocaleString('tr-TR')}</span></div>}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                );
              })()}

              {/* 📊 PROFESYONEL KASA RAPORLAMA: ÖDEME YÖNTEMİ (NAKİT/KART/IBAN/OTA) & KATEGORİ BAZLI DETAY */}
              {(() => {
                const d7 = toLocalDateStr(new Date(nowObj.getTime() - 7 * 86400000));
                const d30 = toLocalDateStr(new Date(nowObj.getTime() - 30 * 86400000));
                const monthPrefix = todayStr.slice(0, 7);
                const repRows = ledger.filter((l) => {
                  const dt = String(l.entry_date || '');
                  if (kasaReportPeriod === 'today') return dt === todayStr;
                  if (kasaReportPeriod === '7d') return dt >= d7;
                  if (kasaReportPeriod === '30d') return dt >= d30;
                  if (kasaReportPeriod === 'month') return dt.startsWith(monthPrefix);
                  return true;
                });
                const toTry = (l) => {
                  const cur = parseLedgerCurrency(l);
                  const amt = Number(l.amount || 0);
                  return cur === 'EUR' ? amt * fxRates.EUR : cur === 'USD' ? amt * fxRates.USD : amt;
                };
                const classifyMethod = (m) => {
                  const s = String(m || '').toLowerCase();
                  if (/pos|kart|kredi/.test(s)) return 'pos';
                  if (/nurcan/.test(s)) return 'iban_nurcan';
                  if (/gulex|şirket|sirket/.test(s)) return 'iban_gulex';
                  if (/iban|havale|eft|banka/.test(s)) return 'iban_other';
                  if (/airbnb/.test(s)) return 'airbnb';
                  if (/expedia|hotels\.com/.test(s)) return 'expedia';
                  if (/booking|ota|platform/.test(s)) return 'airbnb';
                  if (/nakit|cash/.test(s)) return 'nakit';
                  return 'diger';
                };
                const methodDefs = [
                  { key: 'nakit', label: '💵 Gerçek Nakit', accent: 'text-emerald-300', bar: 'bg-emerald-400' },
                  { key: 'pos', label: '💳 POS / Kart', accent: 'text-sky-300', bar: 'bg-sky-400' },
                  { key: 'iban_gulex', label: '🏢 Şirket IBAN', accent: 'text-indigo-300', bar: 'bg-indigo-400' },
                  { key: 'iban_nurcan', label: '👤 Şahıs IBAN', accent: 'text-purple-300', bar: 'bg-purple-400' },
                  { key: 'iban_other', label: '🏦 Diğer IBAN', accent: 'text-blue-200', bar: 'bg-blue-400' },
                  { key: 'airbnb', label: '🏠 Airbnb', accent: 'text-rose-300', bar: 'bg-rose-400' },
                  { key: 'expedia', label: '✈️ Expedia', accent: 'text-amber-300', bar: 'bg-amber-400' },
                ];
                const methodStats = methodDefs.map((md) => {
                  const rows = repRows.filter((l) => classifyMethod(l.payment_method) === md.key);
                  const inc = rows.filter((l) => l.entry_type === 'gelir').reduce((s, l) => s + toTry(l), 0);
                  const exp = rows.filter((l) => l.entry_type !== 'gelir').reduce((s, l) => s + toTry(l), 0);
                  return { ...md, count: rows.length, inc, exp, net: inc - exp };
                });
                const totalRepInc = repRows.filter((l) => l.entry_type === 'gelir').reduce((s, l) => s + toTry(l), 0);
                const totalRepExp = repRows.filter((l) => l.entry_type !== 'gelir').reduce((s, l) => s + toTry(l), 0);
                const totalRepNet = totalRepInc - totalRepExp;

                const catLabelMap = {
                  konaklama: '🏨 Konaklama Geliri',
                  bahce: '🌿 Arka Bahçe / Kafe',
                  oda_ekstra: '➕ Oda Ekstra / Minibar',
                  personel: '👥 Personel / Maaş',
                  maas: '👥 Personel / Maaş',
                  tedarik: '🛒 Tedarik / Mutfak',
                  mutfak: '🛒 Tedarik / Mutfak',
                  fatura: '⚡ Fatura & Aidat',
                  bakim: '🔧 Bakım & Onarım',
                  temizlik: '🧹 Temizlik & Sarf',
                  genel: '🧾 Genel / Diğer',
                };
                const resolveCat = (l) => {
                  const c = String(l.category || '').toLowerCase();
                  if (catLabelMap[c]) return catLabelMap[c];
                  const d = String(l.description || '').toLowerCase();
                  if (/arka bahçe|bahçe|bahce|kafe|masa/.test(d)) return '🌿 Arka Bahçe / Kafe';
                  if (/ekstra|minibar|kahvaltı|geç çıkış|coworking/.test(d)) return '➕ Oda Ekstra / Minibar';
                  if (/maaş|maas|personel|avans/.test(d)) return '👥 Personel / Maaş';
                  if (/fatura|elektrik|su|doğalgaz|internet|aidat/.test(d)) return '⚡ Fatura & Aidat';
                  if (/tamir|bakım|onarım/.test(d)) return '🔧 Bakım & Onarım';
                  return l.entry_type === 'gelir' ? '🏨 Konaklama Geliri' : '🧾 Genel / Diğer';
                };
                const catMap = {};
                repRows.forEach((l) => {
                  const lbl = resolveCat(l);
                  if (!catMap[lbl]) catMap[lbl] = { label: lbl, inc: 0, exp: 0, count: 0 };
                  catMap[lbl].count += 1;
                  if (l.entry_type === 'gelir') catMap[lbl].inc += toTry(l);
                  else catMap[lbl].exp += toTry(l);
                });
                const catList = Object.values(catMap).sort((a, b) => (b.inc + b.exp) - (a.inc + a.exp));
                const periodTitleMap = { today: `Bugün (${todayStr})`, '7d': 'Son 7 Gün', '30d': 'Son 30 Gün', month: `Bu Ay (${monthPrefix})`, all: 'Tüm Zamanlar' };

                return (
                  <div className="rounded-3xl bg-[#101c35]/95 border border-emerald-400/30 p-4 sm:p-5 space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      <div>
                        <h3 className="font-serif text-base sm:text-lg font-bold text-white">📊 Ödeme Yöntemi &amp; Kategori Bazlı Finansal Rapor</h3>
                        <p className="text-[11px] text-gray-300">
                          Seçili Dönem: <strong className="text-amber-300">{periodTitleMap[kasaReportPeriod]}</strong> • {repRows.length} İşlem •{' '}
                          Gelir: <strong className="text-emerald-300">+₺{Math.round(totalRepInc).toLocaleString('tr-TR')}</strong> •{' '}
                          Gider: <strong className="text-rose-300">-₺{Math.round(totalRepExp).toLocaleString('tr-TR')}</strong> •{' '}
                          Net: <strong className={totalRepNet >= 0 ? 'text-emerald-300' : 'text-rose-300'}>₺{Math.round(totalRepNet).toLocaleString('tr-TR')}</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { id: 'today', label: 'Bugün' },
                          { id: '7d', label: '7 Gün' },
                          { id: '30d', label: '30 Gün' },
                          { id: 'month', label: 'Bu Ay' },
                          { id: 'all', label: 'Tümü' },
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setKasaReportPeriod(p.id)}
                            className={`px-2.5 py-1 rounded-lg font-bold border transition ${kasaReportPeriod === p.id ? 'bg-emerald-500 text-slate-950 border-emerald-400' : 'bg-white/5 text-gray-300 border-white/10 hover:bg-white/10'}`}
                          >
                            {p.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const mRowsHtml = methodStats
                              .filter((m) => m.count > 0)
                              .map((m) => `<tr><td>${m.label}</td><td>${m.count}</td><td style="color:#059669">+₺${Math.round(m.inc).toLocaleString('tr-TR')}</td><td style="color:#dc2626">-₺${Math.round(m.exp).toLocaleString('tr-TR')}</td><td><strong>₺${Math.round(m.net).toLocaleString('tr-TR')}</strong></td></tr>`)
                              .join('');
                            const cRowsHtml = catList
                              .map((c) => `<tr><td>${c.label}</td><td>${c.count}</td><td style="color:#059669">+₺${Math.round(c.inc).toLocaleString('tr-TR')}</td><td style="color:#dc2626">-₺${Math.round(c.exp).toLocaleString('tr-TR')}</td><td><strong>₺${Math.round(c.inc - c.exp).toLocaleString('tr-TR')}</strong></td></tr>`)
                              .join('');
                            const detHtml = repRows
                              .map((l) => `<tr><td>${l.entry_date}</td><td>${l.entry_type.toUpperCase()}</td><td>${resolveCat(l)}</td><td>${l.payment_method || ''}</td><td>${l.description || ''}</td><td><strong>${l.entry_type === 'gelir' ? '+' : '-'}${currencySymbol(parseLedgerCurrency(l))}${Number(l.amount || 0).toLocaleString('tr-TR')}</strong></td></tr>`)
                              .join('');
                            printHtmlReport(
                              `Detaylı Kasa Raporu — ${periodTitleMap[kasaReportPeriod]}`,
                              `${repRows.length} Hareket • Net: ₺${Math.round(totalRepNet).toLocaleString('tr-TR')}`,
                              `<div class="grid">
                                <div class="stat"><span>Toplam Gelir (TL Eşdeğeri)</span><strong style="color:#059669">+₺${Math.round(totalRepInc).toLocaleString('tr-TR')}</strong></div>
                                <div class="stat"><span>Toplam Gider (TL Eşdeğeri)</span><strong style="color:#dc2626">-₺${Math.round(totalRepExp).toLocaleString('tr-TR')}</strong></div>
                                <div class="stat"><span>Net Kasa Kârı</span><strong>₺${Math.round(totalRepNet).toLocaleString('tr-TR')}</strong></div>
                              </div>
                              <h3>Ödeme Yöntemine Göre Dağılım</h3>
                              <table><thead><tr><th>Yöntem</th><th>Adet</th><th>Gelir</th><th>Gider</th><th>Net</th></tr></thead><tbody>${mRowsHtml || '<tr><td colspan="5">Kayıt yok</td></tr>'}</tbody></table>
                              <h3>Kategori Bazlı Dağılım</h3>
                              <table><thead><tr><th>Kategori</th><th>Adet</th><th>Gelir</th><th>Gider</th><th>Net</th></tr></thead><tbody>${cRowsHtml || '<tr><td colspan="5">Kayıt yok</td></tr>'}</tbody></table>
                              <h3>Hareket Dökümü</h3>
                              <table><thead><tr><th>Tarih</th><th>Tip</th><th>Kategori</th><th>Yöntem</th><th>Açıklama</th><th>Tutar</th></tr></thead><tbody>${detHtml || '<tr><td colspan="6">Kayıt yok</td></tr>'}</tbody></table>`
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 text-amber-200 font-bold"
                        >
                          🖨️ Detaylı Rapor Yazdır
                        </button>
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5">
                      {methodStats.map((m) => {
                        const share = totalRepInc > 0 ? Math.min(100, Math.round((m.inc / totalRepInc) * 100)) : 0;
                        return (
                          <div key={m.key} className="rounded-2xl bg-black/40 border border-white/10 p-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-1">
                              <span className={`font-bold ${m.accent}`}>{m.label}</span>
                              <span className="text-[10px] text-gray-400">{m.count} işlem</span>
                            </div>
                            <div className="text-base font-serif font-bold text-white">₺{Math.round(m.net).toLocaleString('tr-TR')}</div>
                            <div className="flex justify-between text-[10px] text-gray-300">
                              <span className="text-emerald-300">+₺{Math.round(m.inc).toLocaleString('tr-TR')}</span>
                              <span className="text-rose-300">-₺{Math.round(m.exp).toLocaleString('tr-TR')}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                              <div className={`h-full ${m.bar}`} style={{ width: `${share}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {IBAN_ACCOUNTS.map((acc) => (
                        <div key={acc.key} className="rounded-2xl bg-indigo-950/35 border border-indigo-400/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-indigo-200">{acc.shortLabel}</div>
                            <div className="text-[11px] text-gray-300 truncate">{acc.title}</div>
                            <div className="text-[11px] font-mono text-white select-all truncate">{acc.iban}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(`${acc.title}\n${acc.iban}`);
                              setStatusMsg(`📋 ${acc.title} IBAN kopyalandı!`);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/45 border border-indigo-400/40 text-indigo-100 font-bold text-[11px] shrink-0"
                          >
                            📋 Kopyala
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {catList.length === 0 ? (
                        <div className="text-gray-400 col-span-full py-2">Seçili dönemde kategori hareketi bulunmuyor.</div>
                      ) : (
                        catList.map((c) => {
                          const netC = c.inc - c.exp;
                          return (
                            <div key={c.label} className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-white truncate">{c.label}</div>
                                <div className="text-[10px] text-gray-400">{c.count} işlem • Gelir: +₺{Math.round(c.inc).toLocaleString('tr-TR')} • Gider: -₺{Math.round(c.exp).toLocaleString('tr-TR')}</div>
                              </div>
                              <div className={`font-bold whitespace-nowrap ${netC >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                                {netC >= 0 ? '+' : ''}₺{Math.round(netC).toLocaleString('tr-TR')}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* 🏨 ODA BAZLI PARASAL HESAP, DEPOZİTO, KISA/UZUN & REZERVASYONSUZ (WALK-IN) TAKİBİ */}
              {(() => {
                const srcRes = (historyReservations.length ? historyReservations : reservations).filter(
                  (r) => r && r.status !== 'cancelled' && r.status !== 'blocked'
                );
                const monthPrefix = todayStr.slice(0, 7);
                const periodFiltered = srcRes.filter((r) => {
                  if (kasaRoomPeriod === 'today') return r.check_in <= todayStr && r.check_out >= todayStr;
                  if (kasaRoomPeriod === 'month') return String(r.check_in || '').startsWith(monthPrefix) || String(r.check_out || '').startsWith(monthPrefix);
                  return true;
                });
                const finalRows = periodFiltered.filter((r) => {
                  const isShort = isShortStayRes(r);
                  if (kasaRoomFilter === 'short') return isShort;
                  if (kasaRoomFilter === 'long') return !isShort;
                  if (kasaRoomFilter === 'unpaid') return Number(r.remaining_balance || 0) > 0;
                  if (kasaRoomFilter === 'walkin') return ['walk_in', 'direct', 'phone', 'whatsapp'].includes(String(r.channel || '').toLowerCase());
                  return true;
                }).sort((a, b) => Number(a.rooms?.room_number || a.room_id) - Number(b.rooms?.room_number || b.room_id));

                const roomSummaries = rooms.map((rm) => {
                  const rmRows = periodFiltered.filter((r) => Number(r.room_id) === Number(rm.id));
                  const tot = rmRows.reduce((s, r) => s + Number(r.guest_paid_total || 0) + Number(r.folio_extras_total || 0), 0);
                  const paid = rmRows.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
                  const rem = rmRows.reduce((s, r) => s + Number(r.remaining_balance || 0), 0);
                  return { rm, count: rmRows.length, tot, paid, rem };
                });

                const submitQuickRoomPay = async (e) => {
                  e.preventDefault();
                  const amt = Number(quickRoomPay.amount || 0);
                  if (amt <= 0) return;
                  const rmObj = rooms.find((x) => Number(x.id) === Number(quickRoomPay.room_id));
                  const rmNo = rmObj?.room_number || quickRoomPay.room_id;
                  const mLabel = collectorToLedgerMethod(quickRoomPay.collector);
                  const desc = `Oda ${rmNo} • ${quickRoomPay.type}${quickRoomPay.guest_note ? ` (${quickRoomPay.guest_note})` : ''}`;
                  const ledPayload = {
                    entry_date: todayStr,
                    entry_type: 'gelir',
                    category: 'konaklama',
                    payment_method: `${mLabel} [${quickRoomPay.currency}]`,
                    amount: amt,
                    description: desc,
                  };
                  const lRes = await portalExec('ledger_add', ledPayload);
                  if (!lRes) await supabase.from('finance_ledger').insert(ledPayload);

                  const activeOnRoom = reservations.find(
                    (r) => Number(r.room_id) === Number(quickRoomPay.room_id) && r.status !== 'cancelled' && r.status !== 'blocked' && r.check_in <= todayStr && r.check_out >= todayStr
                  );
                  if (activeOnRoom && quickRoomPay.type !== 'Rezervasyonsuz (Walk-in)') {
                    const nextPaid = Number(activeOnRoom.paid_amount || 0) + amt;
                    const uRes = await portalExec('update_res_details', { reservation_id: activeOnRoom.id, paid_amount: nextPaid });
                    if (!uRes) await supabase.from('reservations').update({ paid_amount: nextPaid }).eq('id', activeOnRoom.id);
                  }
                  await recordStaffAction('TAHSILAT', `Oda ${rmNo}`, `${currencySymbol(quickRoomPay.currency)}${amt} • ${desc}`);
                  setQuickRoomPay((prev) => ({ ...prev, amount: '', guest_note: '' }));
                  setStatusMsg(`✅ Oda ${rmNo} için ${currencySymbol(quickRoomPay.currency)}${amt.toLocaleString('tr-TR')} kasaya ve oda hesabına işlendi!`);
                  loadAll();
                };

                return (
                  <div className="rounded-3xl bg-[#111e38]/95 border border-amber-400/30 p-3.5 sm:p-5 space-y-4 text-xs max-w-full overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                      <div className="min-w-0">
                        <h3 className="font-serif text-base sm:text-lg font-bold text-white">🏨 Oda Bazlı Parasal Hesap &amp; Kısa / Uzun Takip</h3>
                        <p className="text-[11px] text-gray-300">Kısa/saatlik, uzun konaklama, depozito, kalan bakiye ve rezervasyonsuz (walk-in) tüm oda tahsilatları.</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { id: 'today', label: 'Bugün' },
                          { id: 'month', label: 'Bu Ay' },
                          { id: 'all', label: 'Tümü' },
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setKasaRoomPeriod(p.id)}
                            className={`px-2.5 py-1 rounded-lg font-bold border ${kasaRoomPeriod === p.id ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-white/5 text-gray-300 border-white/10'}`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <form onSubmit={submitQuickRoomPay} className="rounded-2xl bg-black/35 border border-emerald-400/30 p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end">
                      <div className="min-w-0">
                        <label className="block text-[10px] text-gray-400 mb-0.5">Oda</label>
                        <select value={quickRoomPay.room_id} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, room_id: Number(e.target.value) })} className="w-full min-w-0 rounded-xl bg-[#0e1933] border border-white/15 px-2.5 py-1.5 text-white">
                          {rooms.map((rm) => <option key={rm.id} value={rm.id}>Oda {rm.room_number}</option>)}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[10px] text-gray-400 mb-0.5">İşlem Türü</label>
                        <select value={quickRoomPay.type} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, type: e.target.value })} className="w-full min-w-0 rounded-xl bg-[#0e1933] border border-white/15 px-2.5 py-1.5 text-white">
                          <option value="Depozito / Peşinat">Depozito / Peşinat</option>
                          <option value="Konaklama Tahsilatı">Konaklama Tahsilatı</option>
                          <option value="Rezervasyonsuz (Walk-in)">Rezervasyonsuz (Walk-in)</option>
                          <option value="Ekstra / Minibar">Ekstra / Minibar</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[10px] text-gray-400 mb-0.5">Ödeme Yöntemi</label>
                        <select value={quickRoomPay.collector} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, collector: e.target.value })} className="w-full min-w-0 rounded-xl bg-[#0e1933] border border-white/15 px-2.5 py-1.5 text-white">
                          <option value="hotel_cash">Nakit</option>
                          <option value="hotel_pos">Kredi Kartı / POS</option>
                          <option value="hotel_iban_gulex">🏢 Şirket IBAN</option><option value="hotel_iban_nurcan">👤 Şahıs IBAN</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[10px] text-gray-400 mb-0.5">Tutar ({quickRoomPay.currency})</label>
                        <div className="flex gap-1">
                          <input type="number" required min="1" placeholder="2000" value={quickRoomPay.amount} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, amount: e.target.value })} className="w-full min-w-0 rounded-xl bg-[#0e1933] border border-emerald-400/40 px-2.5 py-1.5 text-white font-bold" />
                          <select value={quickRoomPay.currency} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, currency: e.target.value })} className="rounded-xl bg-[#0e1933] border border-white/15 px-1.5 py-1.5 text-amber-300 font-bold shrink-0">
                            <option value="TRY">₺</option><option value="EUR">€</option><option value="USD">$</option>
                          </select>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[10px] text-gray-400 mb-0.5">Misafir / Açıklama</label>
                        <input placeholder="Ad Soyad / Not" value={quickRoomPay.guest_note} onChange={(e) => setQuickRoomPay({ ...quickRoomPay, guest_note: e.target.value })} className="w-full min-w-0 rounded-xl bg-[#0e1933] border border-white/15 px-2.5 py-1.5 text-white" />
                      </div>
                      <button type="submit" className="min-h-[36px] py-1.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold shadow">
                        💰 Kasaya &amp; Odaya İşle
                      </button>
                    </form>

                    <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
                      {roomSummaries.map(({ rm, count, tot, paid, rem }) => (
                        <button
                          key={`ks-rm-${rm.id}`}
                          type="button"
                          onClick={() => setSelectedRoomModal(rm.id)}
                          className={`rounded-2xl p-2.5 border text-left transition hover:scale-[1.02] space-y-1 min-w-0 ${
                            rem > 0 ? 'bg-rose-500/10 border-rose-400/40' : paid > 0 ? 'bg-emerald-500/10 border-emerald-400/35' : 'bg-white/[0.03] border-white/10'
                          }`}
                        >
                          <div className="font-bold text-amber-300 flex justify-between">
                            <span>Oda {rm.room_number}</span>
                            <span className="text-[10px] text-gray-400">{count}k</span>
                          </div>
                          <div className="text-[10px] text-emerald-300 font-bold truncate">Alınan: ₺{Math.round(paid).toLocaleString('tr-TR')}</div>
                          <div className={`text-[10px] font-bold truncate ${rem > 0 ? 'text-rose-300' : 'text-gray-400'}`}>
                            {rem > 0 ? `Kalan: ₺${Math.round(rem).toLocaleString('tr-TR')}` : `Top: ₺${Math.round(tot).toLocaleString('tr-TR')}`}
                          </div>
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'all', label: `Tümü (${periodFiltered.length})` },
                        { id: 'short', label: '⏱️ Kısa / Saatlik' },
                        { id: 'long', label: '📅 Uzun / Günlük' },
                        { id: 'unpaid', label: '💳 Kalan Borçlu' },
                        { id: 'walkin', label: '🚶 Direkt / Walk-in' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setKasaRoomFilter(f.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${kasaRoomFilter === f.id ? 'bg-indigo-500/35 border-indigo-400 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                      {finalRows.length === 0 ? (
                        <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-5 text-center text-gray-400">
                          Bu filtrede kayıt bulunamadı.
                        </div>
                      ) : (
                        finalRows.map((r) => {
                          const rmNo = r.rooms?.room_number || r.room_id;
                          const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                          const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code;
                          const isShort = isShortStayRes(r);
                          const sym = currencySymbol(r.currency);
                          const tot = Number(r.guest_paid_total || 0) + Number(r.folio_extras_total || 0);
                          const paid = Number(r.paid_amount || 0);
                          const rem = Number(r.remaining_balance || 0);
                          return (
                            <div key={`ks-row-${r.id}`} className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-amber-300">Oda {rmNo}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isShort ? 'bg-purple-500/25 text-purple-200' : 'bg-sky-500/20 text-sky-200'}`}>
                                    {isShort ? '⏱️ Kısa / Saatlik' : '📅 Günlük / Uzun'}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-white/10 text-gray-200 text-[10px] uppercase">{getChannelLabel(r.channel)}</span>
                                  <span className="font-bold text-white truncate max-w-full">{gName}</span>
                                </div>
                                <div className="text-[11px] text-gray-300 flex flex-wrap gap-x-2 gap-y-0.5">
                                  <span className="font-mono">{r.check_in} → {r.check_out}</span>
                                  <span>• Toplam: <strong className="text-white">{sym}{tot.toLocaleString('tr-TR')}</strong></span>
                                  <span>• Alınan: <strong className="text-emerald-300">{sym}{paid.toLocaleString('tr-TR')}</strong></span>
                                  {rem > 0 && <span>• Kalan: <strong className="text-rose-300">{sym}{rem.toLocaleString('tr-TR')}</strong></span>}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {rem > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => collectReservationBalance(r)}
                                    className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px]"
                                  >
                                    💰 {sym}{rem.toLocaleString('tr-TR')} Tahsil Et
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setSelectedRoomModal(r.room_id)}
                                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-[11px]"
                                >
                                  🔍 Oda
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Kanal & Tahsilat Kaynağı Bakiyesi Ayrımı (Otel Kasası • Airbnb • Expedia / Booking) */}
              {(() => {
                const chBuckets = {
                  hotel: { paid: 0, rem: 0, count: 0 },
                  airbnb: { paid: 0, rem: 0, count: 0 },
                  expedia: { paid: 0, rem: 0, count: 0 },
                };
                reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked').forEach((r) => {
                  const key = r.channel === 'airbnb' || r.payment_collector === 'airbnb_payout'
                    ? 'airbnb'
                    : r.channel === 'expedia' || r.channel === 'booking' || r.payment_collector === 'expedia_payout'
                    ? 'expedia'
                    : 'hotel';
                  const mult = r.currency === 'EUR' ? fxRates.EUR : r.currency === 'USD' ? fxRates.USD : 1;
                  if (key === 'airbnb') {
                    const tot = Number(r.guest_paid_total || 0) * mult;
                    if (r.status === 'checked_in' || r.status === 'checked_out') {
                      chBuckets.airbnb.paid += tot;
                    } else {
                      chBuckets.airbnb.rem += tot;
                    }
                  } else {
                    chBuckets[key].paid += Number(r.paid_amount || 0) * mult;
                    chBuckets[key].rem += Number(r.remaining_balance || 0) * mult;
                  }
                  chBuckets[key].count += 1;
                });
                return (
                  <div className="grid sm:grid-cols-3 gap-3 text-xs">
                    {[
                      { id: 'hotel', title: '🏨 Otel Kasası (Nakit / POS / IBAN)', border: 'border-emerald-400/25', accent: 'text-emerald-300' },
                      { id: 'airbnb', title: '🏠 Airbnb Bakiyesi', border: 'border-rose-400/25', accent: 'text-rose-300' },
                      { id: 'expedia', title: '✈️ Expedia / Booking Bakiyesi', border: 'border-amber-400/25', accent: 'text-amber-300' },
                    ].map((b) => (
                      <div key={b.id} className={`rounded-2xl bg-white/[0.06] border ${b.border} p-3 flex items-center justify-between gap-2`}>
                        <div>
                          <div className="text-gray-400 font-semibold">{b.title} ({chBuckets[b.id].count})</div>
                          <div className={`font-bold text-sm mt-0.5 ${b.accent}`}>Tahsil: ₺{Math.round(chBuckets[b.id].paid).toLocaleString('tr-TR')}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-gray-400">Bekleyen</div>
                          <div className="font-bold text-rose-300">₺{Math.round(chBuckets[b.id].rem).toLocaleString('tr-TR')}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const amt = Number(ledgerForm.amount);
                  if (!amt || amt <= 0) return;
                  const payload = {
                    entry_date: ledgerForm.entry_date || todayStr,
                    entry_type: ledgerForm.entry_type,
                    category: ledgerForm.category || 'genel',
                    payment_method: `${ledgerForm.payment_method} [${ledgerForm.currency}]`,
                    amount: amt,
                    description: ledgerForm.description.trim() || `${ledgerForm.category} (${ledgerForm.currency})`,
                  };
                  const pRes = await portalExec('ledger_add', payload);
                  if (pRes) {
                    if (pRes.error) { setStatusMsg(`Kasa kayıt hatası: ${pRes.error.message}`); return; }
                  } else {
                    const { error } = await supabase.from('finance_ledger').insert(payload);
                    if (error) { setStatusMsg(`Kasa kayıt hatası: ${error.message}`); return; }
                    await recordStaffAction('KASA_HAREKET', ledgerForm.entry_type.toUpperCase(), `${currencySymbol(ledgerForm.currency)}${amt} - ${ledgerForm.description}`);
                  }
                  setLedgerForm({ ...ledgerForm, amount: '', description: '' });
                  setStatusMsg('Kasa hareketi kaydedildi.');
                  loadAll();
                }}
                className="grid grid-cols-2 sm:grid-cols-8 gap-2 rounded-2xl bg-white/[0.06] border border-white/10 p-3 text-xs"
              >
                <input type="date" value={ledgerForm.entry_date || todayStr} onChange={(e) => setLedgerForm({ ...ledgerForm, entry_date: e.target.value })} className="rounded-lg bg-black/60 border border-sky-400/35 px-2.5 py-2 text-sky-200 font-semibold" title="İşlem / Ödeme Tarihi" />
                <select value={ledgerForm.entry_type} onChange={(e) => setLedgerForm({ ...ledgerForm, entry_type: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-white">
                  <option value="gelir">Gelir (+)</option>
                  <option value="gider">Gider (-)</option>
                  <option value="avans_maas">Avans / Maaş (-)</option>
                </select>
                <select value={ledgerForm.category} onChange={(e) => setLedgerForm({ ...ledgerForm, category: e.target.value })} className="rounded-lg bg-black/60 border border-emerald-400/35 px-2.5 py-2 text-emerald-200 font-semibold" title="Gelir / Gider Birimi">
                  <option value="konaklama">🏨 Otel Tahsilat</option>
                  <option value="bahce">🌿 Arka Bahçe</option>
                  <option value="oda_ekstra">➕ Odaya Ekstra</option>
                  <option value="genel">📌 Genel</option>
                </select>
                <select value={ledgerForm.currency} onChange={(e) => setLedgerForm({ ...ledgerForm, currency: e.target.value })} className="rounded-lg bg-black/60 border border-amber-400/35 px-2.5 py-2 text-amber-300 font-bold">
                  <option value="TRY">₺ TRY (TL)</option>
                  <option value="EUR">€ EUR (Euro)</option>
                  <option value="USD">$ USD (Dolar)</option>
                </select>
                <select value={ledgerForm.payment_method} onChange={(e) => setLedgerForm({ ...ledgerForm, payment_method: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-2 text-white">
                  <option value="Nakit">Nakit</option>
                  <option value="POS">POS / Kart</option>
                  <option value="IBAN (Gulex Şirket)">🏢 Şirket IBAN</option><option value="IBAN (Nurcan)">👤 Şahıs IBAN</option>
                  <option value="Airbnb">Airbnb</option>
                  <option value="Expedia">Expedia</option>
                </select>
                <input required type="number" step="0.01" placeholder="Tutar" value={ledgerForm.amount} onChange={(e) => setLedgerForm({ ...ledgerForm, amount: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <input required placeholder="Açıklama (ör. Oda 4 / Bahçe)" value={ledgerForm.description} onChange={(e) => setLedgerForm({ ...ledgerForm, description: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-2 text-white" />
                <button type="submit" className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-2">+ Kasa Kaydı Ekle</button>
              </form>

              {(() => {
                const isBahceRow = (l) => l.category === 'bahce' || /bahçe|bahce|kafe|masa/i.test(l.description || '');
                const isExtraRow = (l) => l.category === 'oda_ekstra' || /ekstra|minibar|kahvaltı|geç çıkış|coworking/i.test(l.description || '');
                const otelTry = ledger.filter((l) => l.entry_type === 'gelir' && !isBahceRow(l) && !isExtraRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                const bahceTry = ledger.filter((l) => l.entry_type === 'gelir' && isBahceRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0)
                  + orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total_amount || 0), 0);
                const extraTry = ledger.filter((l) => l.entry_type === 'gelir' && isExtraRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0)
                  + reservations.filter((r) => r.status !== 'cancelled').reduce((s, r) => s + Number(r.folio_extras_total || 0), 0);
                const cashRows = ledger.filter((l) => l.entry_type === 'gelir' && String(l.payment_method || '').toLowerCase().includes('nakit'));
                const posRows = ledger.filter((l) => l.entry_type === 'gelir' && /(pos|kart)/i.test(l.payment_method || ''));
                const ibanRows = ledger.filter((l) => l.entry_type === 'gelir' && /(iban|havale)/i.test(l.payment_method || ''));
                const expRows = ledger.filter((l) => l.entry_type !== 'gelir');
                const sumCur = (rows) => {
                  const t = rows.filter((l) => parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                  const e = rows.filter((l) => parseLedgerCurrency(l) === 'EUR').reduce((s, l) => s + Number(l.amount || 0), 0);
                  const u = rows.filter((l) => parseLedgerCurrency(l) === 'USD').reduce((s, l) => s + Number(l.amount || 0), 0);
                  const parts = [];
                  if (t > 0 || (e === 0 && u === 0)) parts.push(`₺${Math.round(t).toLocaleString('tr-TR')}`);
                  if (e > 0) parts.push(`€${e.toLocaleString('tr-TR')}`);
                  if (u > 0) parts.push(`$${u.toLocaleString('tr-TR')}`);
                  return parts.join(' + ');
                };
                return (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="rounded-2xl bg-sky-500/10 border border-sky-400/30 p-3">
                        <div className="text-[11px] text-sky-200 font-semibold">🏨 Otel Konaklama Tahsilatı (TL)</div>
                        <div className="font-serif text-lg font-bold text-white mt-0.5">₺{Math.round(otelTry).toLocaleString('tr-TR')}</div>
                      </div>
                      <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3">
                        <div className="text-[11px] text-emerald-200 font-semibold">🌿 Arka Bahçe Tahsilat &amp; Sipariş</div>
                        <div className="font-serif text-lg font-bold text-emerald-300 mt-0.5">₺{Math.round(bahceTry).toLocaleString('tr-TR')}</div>
                      </div>
                      <div className="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-3">
                        <div className="text-[11px] text-amber-200 font-semibold">➕ Odaya Eklenen Ekstra (Toplam)</div>
                        <div className="font-serif text-lg font-bold text-amber-300 mt-0.5">₺{Math.round(extraTry).toLocaleString('tr-TR')}</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {[
                        { id: 'cash', label: '💵 Nakit Kasa', val: sumCur(cashRows), cnt: cashRows.length, cls: 'border-emerald-400/25 text-emerald-200' },
                        { id: 'pos', label: '💳 POS / Kart', val: sumCur(posRows), cnt: posRows.length, cls: 'border-sky-400/25 text-sky-200' },
                        { id: 'iban', label: '🏦 Havale / IBAN', val: sumCur(ibanRows), cnt: ibanRows.length, cls: 'border-amber-400/25 text-amber-200' },
                        { id: 'expense', label: '➖ Gider & Avans', val: sumCur(expRows), cnt: expRows.length, cls: 'border-rose-400/25 text-rose-200' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setLedgerTypeFilter(m.id)}
                          className={`text-left rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border ${m.cls} p-2.5 transition`}
                        >
                          <div className="text-[11px] text-gray-300 flex justify-between">
                            <span>{m.label}</span>
                            <span className="text-[10px] text-gray-400">{m.cnt} işlem</span>
                          </div>
                          <div className="font-bold text-sm mt-0.5">{m.val}</div>
                        </button>
                      ))}
                    </div>
                    {(() => {
                      const allResPool = historyReservations.length > 0 ? historyReservations : reservations;
                      const roomStats = rooms.map((rm) => {
                        const rLedger = ledger.filter((l) => {
                          if (l.entry_type !== 'gelir') return false;
                          const desc = String(l.description || '');
                          const codeM = desc.match(/\b(MS-[A-Z0-9-]+)\b/i) || desc.match(/\(([A-Z0-9-]+)\)/);
                          const mRes = codeM ? (reservations.find((r) => r.reservation_code === codeM[1]) || allResPool.find((r) => r.reservation_code === codeM[1])) : null;
                          if (mRes) return mRes.room_id === rm.id;
                          const rmM = desc.match(/Oda\s+(\d+)/i);
                          return rmM && String(rmM[1]) === String(rm.room_number);
                        });
                        const rOrds = orders.filter((o) => o.status !== 'cancelled' && o.room_id === rm.id);
                        const accTry = rLedger.filter((l) => !isBahceRow(l) && !isExtraRow(l) && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const accEur = rLedger.filter((l) => !isBahceRow(l) && !isExtraRow(l) && parseLedgerCurrency(l) === 'EUR').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const accUsd = rLedger.filter((l) => !isBahceRow(l) && !isExtraRow(l) && parseLedgerCurrency(l) === 'USD').reduce((s, l) => s + Number(l.amount || 0), 0);
                        const bahceAmt = rLedger.filter((l) => isBahceRow(l)).reduce((s, l) => s + Number(l.amount || 0), 0) + rOrds.reduce((s, o) => s + Number(o.total_amount || 0), 0);
                        const extraAmt = rLedger.filter((l) => isExtraRow(l)).reduce((s, l) => s + Number(l.amount || 0), 0);
                        const cnt = rLedger.length + rOrds.length;
                        return { rm, accTry, accEur, accUsd, bahceAmt, extraAmt, cnt };
                      }).filter((x) => x.cnt > 0);
                      if (roomStats.length === 0) return null;
                      return (
                        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-amber-200">🏨 Oda Bazlı Tahsilat &amp; Harcama Dökümü (Tıklayarak Filtrele)</span>
                            <span className="text-[10px] text-gray-400">{roomStats.length} Odada Hareket</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                            {roomStats.map(({ rm, accTry, accEur, accUsd, bahceAmt, extraAmt, cnt }) => (
                              <button
                                key={`rs-${rm.id}`}
                                type="button"
                                onClick={() => { setLedgerTypeFilter('all'); setLedgerSearch(`Oda ${rm.room_number}`); }}
                                className="text-left rounded-xl bg-black/35 hover:bg-white/[0.08] border border-white/10 p-2.5 space-y-1 transition"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-white">Oda {rm.room_number}</span>
                                  <span className="text-[10px] text-gray-400">{cnt} işlem</span>
                                </div>
                                {(accTry > 0 || accEur > 0 || accUsd > 0) && (
                                  <div className="text-[11px] text-sky-200">
                                    🏨 Konaklama:{' '}
                                    <strong className="text-white">
                                      {[accTry > 0 ? `₺${Math.round(accTry).toLocaleString('tr-TR')}` : '', accEur > 0 ? `€${accEur}` : '', accUsd > 0 ? `$${accUsd}` : ''].filter(Boolean).join(' + ')}
                                    </strong>
                                  </div>
                                )}
                                {bahceAmt > 0 && (
                                  <div className="text-[11px] text-emerald-300">🌿 Arka Bahçe: <strong>₺{Math.round(bahceAmt).toLocaleString('tr-TR')}</strong></div>
                                )}
                                {extraAmt > 0 && (
                                  <div className="text-[11px] text-amber-300">➕ Oda Ekstra: <strong>₺{Math.round(extraAmt).toLocaleString('tr-TR')}</strong></div>
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}

              {(() => {
                const activeResPool = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked');
                const airbnbKasaRes = activeResPool.filter((r) => r.channel === 'airbnb' || r.payment_collector === 'airbnb_payout');
                const expediaKasaRes = activeResPool.filter((r) => r.channel === 'expedia' || r.channel === 'booking' || r.payment_collector === 'expedia_payout');
                const extraKasaRes = activeResPool.filter((r) => Number(r.folio_extras_total || 0) > 0);
                const qLed = ledgerSearch.trim().toLowerCase();
                const matchesQ = (...parts) => !qLed || parts.filter(Boolean).join(' ').toLowerCase().includes(qLed);
                const weekStartStr = toLocalDateStr(new Date(nowObj.getTime() - 6 * 86400000));
                const matchesDate = (dtStr) => {
                  const d = String(dtStr || '').slice(0, 10);
                  if (!d) return ledgerDatePreset === 'all';
                  if (ledgerDatePreset === 'today') return d === todayStr;
                  if (ledgerDatePreset === 'yesterday') return d === yesterdayStr;
                  if (ledgerDatePreset === 'week') return d >= weekStartStr && d <= todayStr;
                  if (ledgerDatePreset === 'month') return d.startsWith(activeMonthPrefix);
                  if (ledgerDatePreset === 'custom') {
                    if (ledgerStartDate && d < ledgerStartDate) return false;
                    if (ledgerEndDate && d > ledgerEndDate) return false;
                  }
                  return true;
                };
                const filteredLedgerRows = ledger.filter((l) => {
                  const isBahce = l.category === 'bahce' || /arka bahçe|bahçe|bahce|kafe|masa/i.test(l.description || '');
                  const isExtra = l.category === 'oda_ekstra' || /ekstra|minibar|kahvaltı|geç çıkış|coworking/i.test(l.description || '');
                  const pm = String(l.payment_method || '').toLowerCase();
                  const curL = parseLedgerCurrency(l);
                  if (ledgerTypeFilter === 'airbnb' || ledgerTypeFilter === 'expedia') return false;
                  if (ledgerTypeFilter === 'room' && !(l.entry_type === 'gelir' && !isBahce && !isExtra)) return false;
                  if (ledgerTypeFilter === 'cash' && !(l.entry_type === 'gelir' && pm.includes('nakit'))) return false;
                  if (ledgerTypeFilter === 'pos' && !(l.entry_type === 'gelir' && (pm.includes('pos') || pm.includes('kart')))) return false;
                  if (ledgerTypeFilter === 'iban' && !(l.entry_type === 'gelir' && (pm.includes('iban') || pm.includes('havale')))) return false;
                  if (ledgerTypeFilter === 'bahce' && !(l.entry_type === 'gelir' && isBahce)) return false;
                  if (ledgerTypeFilter === 'extra' && !(l.entry_type === 'gelir' && isExtra)) return false;
                  if (ledgerTypeFilter === 'expense' && !(l.entry_type !== 'gelir')) return false;
                  if (ledgerCurrencyFilter !== 'all' && curL !== ledgerCurrencyFilter) return false;
                  if (!matchesDate(l.entry_date)) return false;
                  if (!matchesQ(l.description, l.payment_method, l.entry_date, l.category, isBahce ? 'arka bahçe' : isExtra ? 'oda ekstra' : 'konaklama')) return false;
                  return true;
                });
                const filtInTry = filteredLedgerRows.filter((l) => l.entry_type === 'gelir' && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                const filtOutTry = filteredLedgerRows.filter((l) => l.entry_type !== 'gelir' && parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                const filtInEur = filteredLedgerRows.filter((l) => l.entry_type === 'gelir' && parseLedgerCurrency(l) === 'EUR').reduce((s, l) => s + Number(l.amount || 0), 0);
                return (
                  <>
              <div className="space-y-2.5 rounded-2xl bg-white/[0.04] border border-white/10 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="🔍 Oda no, misafir adı, rezervasyon kodu, kahve/bahçe, yöntem veya açıklama ara..."
                    className="flex-1 min-w-[220px] rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-xs text-white"
                  />
                  {ledgerSearch && (
                    <button type="button" onClick={() => setLedgerSearch('')} className="px-3 py-2 rounded-xl bg-white/10 text-gray-200 text-xs font-bold">
                      Temizle ✕
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-gray-400 font-semibold mr-1">📅 Tarih:</span>
                  {[
                    { id: 'all', label: 'Tümü' },
                    { id: 'today', label: `Bugün (${fmtShortDateTR(todayStr)})` },
                    { id: 'yesterday', label: 'Dün' },
                    { id: 'week', label: 'Son 7 Gün' },
                    { id: 'month', label: `Bu Ay (${activeMonthPrefix})` },
                    { id: 'custom', label: 'Tarih Aralığı' },
                  ].map((dp) => (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => setLedgerDatePreset(dp.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold transition ${ledgerDatePreset === dp.id ? 'bg-sky-400 text-slate-950' : 'bg-white/[0.06] text-gray-300 hover:bg-white/15'}`}
                    >
                      {dp.label}
                    </button>
                  ))}
                  {ledgerDatePreset === 'custom' && (
                    <div className="flex flex-wrap items-center gap-1.5 ml-1">
                      <input type="date" value={ledgerStartDate} onChange={(e) => setLedgerStartDate(e.target.value)} className="rounded-lg bg-[#101c36] border border-white/15 px-2 py-1 text-white" />
                      <span className="text-gray-400">→</span>
                      <input type="date" value={ledgerEndDate} onChange={(e) => setLedgerEndDate(e.target.value)} className="rounded-lg bg-[#101c36] border border-white/15 px-2 py-1 text-white" />
                    </div>
                  )}
                  <span className="text-gray-400 font-semibold ml-auto mr-1">💱 Döviz:</span>
                  {['all', 'TRY', 'EUR', 'USD'].map((curOpt) => (
                    <button
                      key={curOpt}
                      type="button"
                      onClick={() => setLedgerCurrencyFilter(curOpt)}
                      className={`px-2 py-1 rounded-lg font-bold transition ${ledgerCurrencyFilter === curOpt ? 'bg-emerald-400 text-slate-950' : 'bg-white/[0.06] text-gray-300 hover:bg-white/15'}`}
                    >
                      {curOpt === 'all' ? 'Tümü' : curOpt}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { id: 'all', label: `📊 Tümü (${ledger.length + orders.filter((o) => o.status !== 'cancelled').length + airbnbKasaRes.length + expediaKasaRes.length})` },
                    { id: 'room', label: '🏨 Otel Tahsilat' },
                    { id: 'cash', label: '💵 Nakit' },
                    { id: 'pos', label: '💳 POS / Kart' },
                    { id: 'iban', label: '🏦 Havale / IBAN' },
                    { id: 'airbnb', label: `🏠 Airbnb (${airbnbKasaRes.length})` },
                    { id: 'expedia', label: `✈️ Expedia / Booking (${expediaKasaRes.length})` },
                    { id: 'bahce', label: '🌿 Bahçe Tahsilat & Sipariş' },
                    { id: 'extra', label: `➕ Odaya Ekstra (${extraKasaRes.length})` },
                    { id: 'expense', label: `➖ Gider & Avans (${ledger.filter((l) => l.entry_type !== 'gelir').length})` },
                  ].map((lf) => (
                    <button
                      key={lf.id}
                      type="button"
                      onClick={() => setLedgerTypeFilter(lf.id)}
                      className={`px-3 py-1.5 rounded-full font-bold transition ${
                        ledgerTypeFilter === lf.id
                          ? 'bg-amber-400 text-slate-950 shadow'
                          : 'bg-white/[0.06] border border-white/15 text-gray-300 hover:bg-white/[0.12]'
                      }`}
                    >
                      {lf.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10 text-[11px]">
                  <span className="text-gray-300">
                    Kasa Hareketi: <strong className="text-white">{filteredLedgerRows.length}</strong> kayıt
                  </span>
                  <div className="flex flex-wrap gap-3 font-bold">
                    <span className="text-emerald-300">Gelir: +₺{Math.round(filtInTry).toLocaleString('tr-TR')}{filtInEur > 0 ? ` + €${filtInEur.toFixed(2)}` : ''}</span>
                    <span className="text-rose-300">Gider: -₺{Math.round(filtOutTry).toLocaleString('tr-TR')}</span>
                    <span className="text-amber-300">Net: ₺{Math.round(filtInTry - filtOutTry).toLocaleString('tr-TR')}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
                {(ledgerTypeFilter === 'all' || ledgerTypeFilter === 'bahce') && orders.filter((o) => o.status !== 'cancelled').filter((o) => {
                  if (ledgerCurrencyFilter !== 'all' && ledgerCurrencyFilter !== 'TRY') return false;
                  if (!matchesDate(o.created_at)) return false;
                  const oRoom = rooms.find((rm) => rm.id === o.room_id);
                  const oRes = o.reservation_id ? reservations.find((r) => r.id === o.reservation_id) : null;
                  const oGuest = o.guest_name || oRes?.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || '';
                  const itemsTxt = (o.folio_order_items || []).map((it) => `${it.quantity}× ${it.item_name || 'Ürün'}`).join(', ');
                  return matchesQ(oRoom?.name, `oda ${oRoom?.room_number}`, oGuest, itemsTxt, o.source_unit);
                }).map((o) => {
                  const oDate = String(o.created_at || '').slice(0, 10);
                  const oTime = o.created_at ? new Date(o.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
                  const oRoom = rooms.find((rm) => rm.id === o.room_id);
                  const oRes = o.reservation_id ? reservations.find((r) => r.id === o.reservation_id) : null;
                  const oGuest = o.guest_name || oRes?.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || '';
                  const itemsTxt = (o.folio_order_items || []).map((it) => `${it.quantity}× ${it.item_name || 'Ürün'}`).join(', ');
                  return (
                    <div key={`ord-${o.id}`} className="rounded-xl bg-emerald-500/[0.07] border border-emerald-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-bold text-[10px]">🌿 ARKA BAHÇE / SİPARİŞ</span>
                          <span className="text-amber-200 font-mono font-bold">{fmtDateTR(oDate)} {oTime ? `🕒 ${oTime}` : ''}</span>
                          <span className="text-gray-300">• {o.source_unit || 'Oda/Bahçe'} ({o.status})</span>
                        </div>
                        {itemsTxt && <div className="text-gray-200 font-medium">{itemsTxt}</div>}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {oRoom && <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold">🏨 {oRoom.name || `Oda ${oRoom.room_number}`}</span>}
                          {oGuest && <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 font-bold">👤 {oGuest}</span>}
                        </div>
                      </div>
                      <span className="font-bold text-sm text-emerald-300">+₺{Number(o.total_amount || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</span>
                    </div>
                  );
                })}
                {filteredLedgerRows.map((l) => {
                  const cur = parseLedgerCurrency(l);
                  const sym = currencySymbol(cur);
                  const isBahceBadge = l.category === 'bahce' || /arka bahçe|bahçe|bahce|kafe|masa/i.test(l.description || '');
                  const isExtraBadge = l.category === 'oda_ekstra' || /ekstra|minibar|kahvaltı|geç çıkış|coworking/i.test(l.description || '');
                  const descStr = String(l.description || '');
                  const codeMatch = descStr.match(/\b(MS-[A-Z0-9-]+)\b/i) || descStr.match(/\(([A-Z0-9-]+)\)/);
                  const allResPool = historyReservations.length > 0 ? historyReservations : reservations;
                  const matchedRes = codeMatch
                    ? (reservations.find((r) => r.reservation_code === codeMatch[1]) || allResPool.find((r) => r.reservation_code === codeMatch[1]))
                    : null;
                  const roomNumMatch = descStr.match(/Oda\s+(\d+)/i);
                  const matchedRoom = rooms.find((rm) => rm.id === matchedRes?.room_id || String(rm.room_number) === roomNumMatch?.[1]);
                  const matchedGuests = matchedRes
                    ? ((matchedRes.reservation_guests?.length ? matchedRes.reservation_guests : guests.filter((g) => g.reservation_id === matchedRes.id))
                        .map((g) => g.full_name)
                        .filter(Boolean)
                        .join(' & ') || matchedRes.raw_excel_text || matchedRes.notes || '')
                    : '';
                  return (
                    <div key={l.id} className="rounded-xl bg-white/[0.06] border border-white/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="date"
                            value={l.entry_date || ''}
                            onChange={async (e) => {
                              const newDt = e.target.value;
                              if (!newDt) return;
                              const pRes = await portalExec('ledger_update', { id: l.id, entry_date: newDt });
                              if (pRes) {
                                if (pRes.error) { setStatusMsg(`Tarih güncelleme hatası: ${pRes.error.message}`); return; }
                              } else {
                                const { error } = await supabase.from('finance_ledger').update({ entry_date: newDt }).eq('id', l.id);
                                if (error) { setStatusMsg(`Tarih güncelleme hatası: ${error.message}`); return; }
                                await recordStaffAction('KASA_TARIH_GUNCELLE', l.id, `Yeni tarih: ${newDt}`);
                              }
                              setStatusMsg(`Kasa kaydı tarihi ${fmtDateTR(newDt)} olarak güncellendi.`);
                              loadAll();
                            }}
                            className="rounded bg-black/60 border border-white/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-200"
                            title="Ödeme / Kasa Tarihini Düzenle"
                          />
                          <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                            l.entry_type !== 'gelir'
                              ? 'bg-rose-500/20 text-rose-200'
                              : isBahceBadge
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : isExtraBadge
                              ? 'bg-amber-400/20 text-amber-200'
                              : 'bg-sky-500/20 text-sky-200'
                          }`}>
                            {l.entry_type !== 'gelir' ? '➖ GİDER / AVANS' : isBahceBadge ? '🌿 ARKA BAHÇE' : isExtraBadge ? '➕ ODA EKSTRA' : '🏨 OTEL KONAKLAMA'}
                          </span>
                          <span>• {l.entry_type.toUpperCase()} ({l.payment_method})</span>
                          {l.created_at && (
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] font-mono text-sky-200">
                              🕒 {new Date(l.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-amber-300">{cur}</span>
                        </div>
                        <div className="text-gray-300">{l.description}</div>
                        {(matchedRoom || matchedGuests || matchedRes) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                            {matchedRoom && (
                              <span className="px-2 py-0.5 rounded-md bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold">
                                🏨 {matchedRoom.name || `Oda ${matchedRoom.room_number}`}
                              </span>
                            )}
                            {matchedGuests && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 font-bold">
                                👤 {matchedGuests}
                              </span>
                            )}
                            {matchedRes && (
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.07] border border-white/15 text-sky-200">
                                📅 {fmtDateTR(matchedRes.check_in)} → {fmtDateTR(matchedRes.check_out)} • {getChannelLabel(matchedRes.channel)}
                              </span>
                            )}
                            {matchedRes?.reservation_guests?.[0]?.phone && (
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.07] border border-white/15 text-gray-200">
                                📞 {matchedRes.reservation_guests[0].phone}
                              </span>
                            )}
                            {matchedRes && (
                              <span className="px-2 py-0.5 rounded-md bg-white/[0.07] border border-white/15 text-gray-300">
                                Toplam: {currencySymbol(matchedRes.currency)}{Number(matchedRes.guest_paid_total || 0).toLocaleString('tr-TR')} • Kalan: {currencySymbol(matchedRes.currency)}{Number(matchedRes.remaining_balance || 0).toLocaleString('tr-TR')}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-bold text-sm ${l.entry_type === 'gelir' ? 'text-emerald-300' : 'text-rose-300'}`}>
                          {l.entry_type === 'gelir' ? '+' : '-'}{sym}{Number(l.amount).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                        </span>
                          {isPatron && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editingLedgerId === l.id) { setEditingLedgerId(null); return; }
                                const baseM = String(l.payment_method || 'Nakit').replace(/\s*\[[A-Z]{3}\]/g, '').trim() || 'Nakit';
                                setEditingLedgerId(l.id);
                                setEditLedgerDraft({
                                  entry_date: l.entry_date || todayStr,
                                  method: baseM,
                                  currency: cur,
                                  amount: String(l.amount || 0),
                                  description: l.description || '',
                                });
                              }}
                              className="px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 text-[11px] font-bold"
                              title="Tarih, Ödeme Yöntemi, Tutar veya Açıklama Düzenle"
                            >
                              ✏️
                            </button>
                          )}
                          {isPatron && (
                          <button
                            type="button"
                            onClick={() => setConfirmAction({
                              title: 'Kasa Kaydı Silme Onayı',
                              message: `${fmtDateTR(l.entry_date)} tarihli ${sym}${l.amount} (${l.description}) kasa kaydını silmek istediğinize emin misiniz?`,
                              details: matchedRes ? `Bağlı rezervasyondan (${matchedRes.reservation_code}) ${sym}${l.amount} tahsilat da otomatik düşülür ve Kalan Tahsilat güncellenir.` : undefined,
                              confirmLabel: 'Evet, Kaydı Sil',
                              tone: 'rose',
                              onConfirm: async () => {
                                const pRes = await portalExec('ledger_delete', { id: l.id });
                                if (pRes) {
                                  if (pRes.error) { setStatusMsg(`Kasa silme hatası: ${pRes.error.message}`); return; }
                                } else {
                                  const { error } = await supabase.from('finance_ledger').delete().eq('id', l.id);
                                  if (error) { setStatusMsg(`Kasa silme hatası: ${error.message}`); return; }
                                  await recordStaffAction('KASA_SIL', l.entry_date, `${sym}${l.amount} - ${l.description}`);
                                }
                                if (matchedRes) {
                                  const nextPaid = Math.max(0, Number(matchedRes.paid_amount || 0) - Number(l.amount || 0));
                                  const nextTotal = Number(matchedRes.guest_paid_total || 0);
                                  const rRes = await portalExec('update_res_details', { reservation_id: matchedRes.id, paid_amount: nextPaid });
                                  if (!rRes) {
                                    await supabase.from('reservations').update({
                                      paid_amount: nextPaid,
                                      payment_status: nextPaid >= nextTotal && nextTotal > 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid',
                                    }).eq('id', matchedRes.id);
                                  }
                                }
                                setStatusMsg('Kasa kaydı silindi ve ilgili oda bakiyesi senkronize edildi.');
                                loadAll();
                              },
                            })}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 text-[11px] font-bold"
                            title="Kasa Kaydını Sil"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                      {editingLedgerId === l.id && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const newAmt = Number(editLedgerDraft.amount || 0);
                            const newMethodFull = `${editLedgerDraft.method} [${editLedgerDraft.currency}]`;
                            const updPayload = {
                              id: l.id,
                              entry_date: editLedgerDraft.entry_date || l.entry_date,
                              payment_method: newMethodFull,
                              amount: newAmt,
                              description: editLedgerDraft.description.trim() || l.description,
                            };
                            const pRes = await portalExec('ledger_update', updPayload);
                            if (pRes) {
                              if (pRes.error) { setStatusMsg(`Kasa güncelleme hatası: ${pRes.error.message}`); return; }
                            } else {
                              const { error } = await supabase.from('finance_ledger').update({
                                entry_date: updPayload.entry_date,
                                payment_method: updPayload.payment_method,
                                amount: updPayload.amount,
                                description: updPayload.description,
                              }).eq('id', l.id);
                              if (error) { setStatusMsg(`Kasa güncelleme hatası: ${error.message}`); return; }
                              await recordStaffAction('KASA_DUZENLE', l.id, `${newMethodFull} ${newAmt} • ${updPayload.description}`);
                            }
                            if (matchedRes) {
                              const delta = newAmt - Number(l.amount || 0);
                              const nextPaid = Math.max(0, Number(matchedRes.paid_amount || 0) + delta);
                              const nextTotal = Number(matchedRes.guest_paid_total || 0);
                              const collectorMap = { Nakit: 'hotel_cash', POS: 'hotel_pos', 'IBAN (Gulex Şirket)': 'hotel_iban_gulex', 'IBAN (Nurcan)': 'hotel_iban_nurcan', 'Havale/IBAN': 'hotel_iban', Airbnb: 'airbnb_payout', Expedia: 'expedia_payout' };
                              const nextCollector = collectorMap[editLedgerDraft.method] || matchedRes.payment_collector;
                              const rRes = await portalExec('update_res_details', {
                                reservation_id: matchedRes.id,
                                paid_amount: nextPaid,
                                currency: editLedgerDraft.currency,
                              });
                              if (!rRes) {
                                await supabase.from('reservations').update({
                                  paid_amount: nextPaid,
                                  currency: editLedgerDraft.currency,
                                  payment_collector: nextCollector,
                                  payment_status: nextPaid >= nextTotal && nextTotal > 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid',
                                }).eq('id', matchedRes.id);
                              }
                            }
                            setEditingLedgerId(null);
                            setStatusMsg('Kasa kaydı ve bağlı oda bilgileri güncellendi.');
                            loadAll();
                          }}
                          className="w-full mt-2 pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-6 gap-1.5 text-xs"
                        >
                          <input type="date" value={editLedgerDraft.entry_date} onChange={(e) => setEditLedgerDraft({ ...editLedgerDraft, entry_date: e.target.value })} className="rounded-lg bg-[#101c36] border border-white/15 px-2 py-1.5 text-amber-200" />
                          <select value={editLedgerDraft.method} onChange={(e) => setEditLedgerDraft({ ...editLedgerDraft, method: e.target.value })} className="rounded-lg bg-[#101c36] border border-white/15 px-2 py-1.5 text-white">
                            <option value="Nakit">Nakit</option>
                            <option value="POS">POS / Kart</option>
                            <option value="IBAN (Gulex Şirket)">🏢 Şirket IBAN</option><option value="IBAN (Nurcan)">👤 Şahıs IBAN</option>
                            <option value="Airbnb">Airbnb</option>
                            <option value="Expedia">Expedia</option>
                          </select>
                          <select value={editLedgerDraft.currency} onChange={(e) => setEditLedgerDraft({ ...editLedgerDraft, currency: e.target.value })} className="rounded-lg bg-[#101c36] border border-amber-400/35 px-2 py-1.5 text-amber-300 font-bold">
                            <option value="TRY">₺ TRY</option>
                            <option value="EUR">€ EUR</option>
                            <option value="USD">$ USD</option>
                          </select>
                          <input type="number" step="0.01" value={editLedgerDraft.amount} onChange={(e) => setEditLedgerDraft({ ...editLedgerDraft, amount: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" placeholder="Tutar" />
                          <input value={editLedgerDraft.description} onChange={(e) => setEditLedgerDraft({ ...editLedgerDraft, description: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" placeholder="Açıklama / Detay" />
                          <button type="submit" className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-1.5">Kaydet ✓</button>
                        </form>
                      )}
                    </div>
                  );
                })}

                {(ledgerTypeFilter === 'all' || ledgerTypeFilter === 'airbnb') && airbnbKasaRes.filter((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  return matchesQ(`oda ${r.rooms?.room_number || r.room_id}`, r.rooms?.name, gFull, r.reservation_code, 'airbnb');
                }).map((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  const gCnt = Math.max(Number(r.guest_count || 0), rGuests.length || 0, 1);
                  const isCollected = r.status === 'checked_in' || r.status === 'checked_out';
                  const symR = currencySymbol(r.currency);
                  return (
                    <div
                      key={`kasa-abnb-${r.id}`}
                      onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }}
                      className="cursor-pointer rounded-xl bg-rose-500/[0.06] hover:bg-rose-500/[0.11] border border-rose-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs transition"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 font-bold text-[10px]">🏠 AIRBNB</span>
                          <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold text-[10px]">🏨 Oda {r.rooms?.room_number || r.room_id}</span>
                          <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${isCollected ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-400/20 text-amber-200'}`}>
                            {isCollected ? '✅ Check-in Yapıldı (Ödeme Alındı)' : '⏳ Check-in Sonrası Alınacak'}
                          </span>
                        </div>
                        <div className="text-white font-semibold truncate">👤 {gFull} • 👥 {gCnt} Kişi</div>
                        <div className="text-[11px] text-gray-300">📅 {fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)} • Kod: {r.reservation_code}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`font-bold text-sm ${isCollected ? 'text-emerald-300' : 'text-amber-300'}`}>{symR}{Number(r.guest_paid_total || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</div>
                        {Number(r.folio_extras_total || 0) > 0 && <div className="text-[10px] text-amber-200">+ ₺{r.folio_extras_total} Ekstra</div>}
                      </div>
                    </div>
                  );
                })}

                {(ledgerTypeFilter === 'all' || ledgerTypeFilter === 'expedia') && expediaKasaRes.filter((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  return matchesQ(`oda ${r.rooms?.room_number || r.room_id}`, r.rooms?.name, gFull, r.reservation_code, r.channel);
                }).map((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  const gCnt = Math.max(Number(r.guest_count || 0), rGuests.length || 0, 1);
                  const pDt = getExpediaPayoutDate(r);
                  const isCollected = Number(r.remaining_balance || 0) <= 0;
                  const symR = currencySymbol(r.currency);
                  return (
                    <div
                      key={`kasa-exp-${r.id}`}
                      onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }}
                      className="cursor-pointer rounded-xl bg-amber-500/[0.06] hover:bg-amber-500/[0.11] border border-amber-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs transition"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-bold text-[10px]">✈️ {getChannelLabel(r.channel).toUpperCase()}</span>
                          <span className="px-2 py-0.5 rounded bg-white/10 text-amber-200 font-bold text-[10px]">🏨 Oda {r.rooms?.room_number || r.room_id}</span>
                          <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${isCollected ? 'bg-emerald-500/20 text-emerald-200' : 'bg-sky-500/20 text-sky-200'}`}>
                            {isCollected ? '✅ Ödeme Alındı' : `⏳ Vade (+38g): ${fmtDateTR(pDt)}`}
                          </span>
                        </div>
                        <div className="text-white font-semibold truncate">👤 {gFull} • 👥 {gCnt} Kişi</div>
                        <div className="text-[11px] text-gray-300">📅 {fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)} • Kod: {r.reservation_code}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`font-bold text-sm ${isCollected ? 'text-emerald-300' : 'text-sky-300'}`}>{symR}{Number(r.guest_paid_total || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</div>
                      </div>
                    </div>
                  );
                })}

                {ledgerTypeFilter === 'extra' && extraKasaRes.filter((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  return matchesQ(`oda ${r.rooms?.room_number || r.room_id}`, gFull, r.notes, r.reservation_code);
                }).map((r) => {
                  const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                  const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                  return (
                    <div
                      key={`kasa-ext-${r.id}`}
                      onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }}
                      className="cursor-pointer rounded-xl bg-amber-400/[0.08] hover:bg-amber-400/[0.14] border border-amber-400/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs transition"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-200 font-bold text-[10px]">➕ ODAYA EKLENEN EKSTRA</span>
                          <span className="px-2 py-0.5 rounded bg-white/10 text-amber-200 font-bold text-[10px]">🏨 Oda {r.rooms?.room_number || r.room_id}</span>
                        </div>
                        <div className="text-white font-semibold truncate">👤 {gFull}</div>
                        <div className="text-[11px] text-gray-300 truncate">📅 {fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)} • {r.notes || r.reservation_code}</div>
                      </div>
                      <div className="font-bold text-sm text-amber-300 shrink-0">+₺{Number(r.folio_extras_total || 0).toLocaleString('tr-TR')}</div>
                    </div>
                  );
                })}
              </div>
                  </>
                );
              })()}
            </div>

            {/* 🧾 FATURA KESİM & DÖKÜM LİSTESİ (1 ARALIK+ TARİH & ODA SIRALI TÜM DETAYLAR) */}
            {(() => {
              const mergedMap = new Map();
              [...(historyReservations || []), ...(reservations || [])].forEach((r) => {
                if (!r || !r.id) return;
                if (!mergedMap.has(r.id)) mergedMap.set(r.id, r);
              });
              const decList = Array.from(mergedMap.values())
                .filter((r) => r.check_in >= '2026-12-01' && r.status !== 'cancelled' && r.status !== 'blocked')
                .sort((a, b) => String(a.check_in).localeCompare(String(b.check_in)) || Number(a.rooms?.room_number || a.room_id) - Number(b.rooms?.room_number || b.room_id));

              const filteredDec = decList.filter((r) => {
                if (invoiceFilter === 'checked_out' && r.status !== 'checked_out') return false;
                if (invoiceFilter === 'in_house' && r.status !== 'checked_in') return false;
                if (invoiceFilter === 'pos_iban' && !['hotel_pos', 'hotel_iban', 'hotel_iban_gulex', 'hotel_iban_nurcan'].includes(r.payment_collector)) return false;
                if (invoiceFilter === 'unpaid' && Number(r.remaining_balance || 0) <= 0) return false;
                const q = invoiceSearch.trim().toLowerCase();
                if (!q) return true;
                const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                const hay = [
                  `oda ${r.rooms?.room_number || r.room_id}`,
                  r.reservation_code || '',
                  r.check_in || '',
                  r.check_out || '',
                  r.channel || '',
                  r.payment_collector || '',
                  r.notes || '',
                  ...rG.flatMap((g) => [g.full_name || '', g.id_number || '', g.phone || '', g.nationality || '', g.vehicle_plate || '']),
                ].join(' ').toLowerCase();
                return hay.includes(q);
              });

              return (
                <div className="rounded-3xl bg-[#182a50]/90 border border-amber-400/35 p-5 space-y-4 shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div>
                      <h2 className="font-serif text-lg sm:text-xl font-bold text-amber-300 flex items-center gap-2">
                        <span>🧾</span> Fatura Kesim &amp; Tam Döküm Listesi (1 Aralık 2026+)
                      </h2>
                      <p className="text-xs text-gray-300 mt-0.5">
                        Tarih tarih, oda oda sıralı; konaklayıp çıkmış, içerideki ve gelecek tüm misafirlerin kimlik, ücret, ekstra, kasa ve ödeme kanalı detayları.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          const headers = ['Giriş', 'Çıkış', 'Oda', 'Kod', 'Durum', 'Kanal', 'Misafirler & Kimlik', 'Konaklama', 'Ekstra', 'Ödenen', 'Kalan', 'Ödeme Yöntemi', 'Notlar'];
                          const rows = filteredDec.map((r) => {
                            const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                            const gTxt = rG.map((g) => `${g.full_name} (${g.id_type || 'TC'}: ${g.id_number || '-'}, ${g.nationality || 'TR'}, Tel: ${g.phone || '-'})`).join(' | ');
                            const sym = currencySymbol(r.currency);
                            return [r.check_in, r.check_out, `Oda ${r.rooms?.room_number || r.room_id}`, r.reservation_code, r.status, r.channel, gTxt, `${sym}${r.guest_paid_total}`, `₺${r.folio_extras_total || 0}`, `${sym}${r.paid_amount}`, `${sym}${r.remaining_balance}`, r.payment_collector, r.notes || ''];
                          });
                          downloadCsv(`modasuite-fatura-dokum-1-aralik-${todayStr}.csv`, headers, rows);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-bold"
                      >
                        📊 Fatura Excel (.CSV)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const trs = filteredDec.map((r) => {
                            const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                            const gTxt = rG.map((g) => `${g.full_name} (${g.id_number || 'Kimlik Yok'})`).join('<br/>');
                            const sym = currencySymbol(r.currency);
                            return `<tr><td>${r.check_in} → ${r.check_out}</td><td>Oda ${r.rooms?.room_number || r.room_id}<br/><small>${r.reservation_code}</small></td><td>${gTxt}</td><td>${sym}${r.guest_paid_total} + ₺${r.folio_extras_total || 0}</td><td><strong>${sym}${r.paid_amount}</strong><br/><small>${r.payment_collector}</small></td></tr>`;
                          }).join('');
                          printHtmlReport('Fatura Kesim & Tam Döküm (1 Aralık 2026+)', `${filteredDec.length} Kayıt`, `<table><thead><tr><th>Tarih</th><th>Oda / Kod</th><th>Misafir & Kimlik</th><th>Tutar + Ekstra</th><th>Ödenen / Kanal</th></tr></thead><tbody>${trs}</tbody></table>`);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 text-amber-200 font-bold"
                      >
                        🖨️ Fatura Dökümü PDF
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="search"
                      value={invoiceSearch}
                      onChange={(e) => setInvoiceSearch(e.target.value)}
                      placeholder="🔍 İsim, TC/Pasaport, Oda, Kod veya Ödeme ara..."
                      className="flex-1 min-w-[220px] rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-white placeholder-gray-400"
                    />
                    {[
                      { id: 'all', label: `Tümü (${decList.length})` },
                      { id: 'checked_out', label: '🚪 Çıkış Yapanlar' },
                      { id: 'in_house', label: '🔴 İçeridekiler' },
                      { id: 'pos_iban', label: '💳 POS & IBAN (Faturalık)' },
                      { id: 'unpaid', label: '⏳ Kalan Bakiyeli' },
                    ].map((f) => (
                      <button
                        key={`inv-f-${f.id}`}
                        type="button"
                        onClick={() => setInvoiceFilter(f.id)}
                        className={`px-3 py-2 rounded-xl font-bold transition ${invoiceFilter === f.id ? 'bg-amber-400 text-slate-950' : 'bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10'}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
                    {filteredDec.map((r) => {
                      const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                      const rmNo = r.rooms?.room_number || r.room_id;
                      const sym = currencySymbol(r.currency);
                      const rLed = ledger.filter((l) => String(l.description || '').includes(r.reservation_code));
                      const copyTxt = [
                        `Oda ${rmNo} | ${r.reservation_code} | ${r.check_in} → ${r.check_out} (${r.nights || 1} gece)`,
                        ...rG.map((g) => `Misafir: ${g.full_name} | ${g.id_type || 'TC'}: ${g.id_number || 'Yok'} | Uyruk: ${g.nationality || 'TR'} | Tel: ${g.phone || '-'}`),
                        `Konaklama: ${sym}${r.guest_paid_total} | Ekstra: ₺${r.folio_extras_total || 0} | Ödenen: ${sym}${r.paid_amount} | Kalan: ${sym}${r.remaining_balance} | Yöntem: ${r.payment_collector}`,
                      ].join('\n');
                      return (
                        <div key={`inv-row-${r.id}`} className="rounded-2xl bg-black/30 border border-white/10 p-3.5 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-300 font-extrabold">
                                📅 {fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)} ({r.nights || 1} gece)
                              </span>
                              <span className="px-2.5 py-1 rounded-lg bg-white/10 text-white font-bold">
                                🏨 Oda {rmNo}
                              </span>
                              <span className="text-gray-400 font-mono">{r.reservation_code}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.status === 'checked_out' ? 'bg-slate-500/30 text-slate-200' : r.status === 'checked_in' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-300'}`}>
                                {r.status === 'checked_out' ? '🚪 Konakladı & Çıktı' : r.status === 'checked_in' ? '🔴 İçeride' : '⏳ Gelecek'}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-white/5 text-sky-200 text-[10px] font-semibold">
                                {getChannelLabel(r.channel)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  try { await navigator.clipboard.writeText(copyTxt); } catch {}
                                  setStatusMsg(`Oda ${rmNo} (${r.reservation_code}) fatura bilgileri panoya kopyalandı!`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[11px]"
                              >
                                📋 Fatura Bilgisi Kopyala
                              </button>
                              <button
                                type="button"
                                onClick={() => { setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }}
                                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold text-[11px]"
                              >
                                Detay
                              </button>
                            </div>
                          </div>

                          <div className="grid sm:grid-cols-2 gap-2 pt-1">
                            <div className="rounded-xl bg-white/[0.04] p-2.5 space-y-1">
                              <div className="text-[10px] font-bold text-gray-400 uppercase">👤 Misafir &amp; Kimlik Bilgileri ({rG.length})</div>
                              {rG.length === 0 ? (
                                <div className="text-gray-400 italic">Misafir kaydı yok — Not: {r.raw_excel_text || r.notes || '—'}</div>
                              ) : rG.map((g, gi) => (
                                <div key={`inv-g-${g.id || gi}`} className="text-white/95">
                                  <strong>{g.full_name}</strong> • {g.id_type || 'TC'}: <span className="text-amber-200 font-mono">{g.id_number || 'Eksik'}</span> • {g.nationality || 'TR'}
                                  {g.birth_date ? ` • 🎂 ${g.birth_date}` : ''}
                                  {g.phone ? ` • 📞 ${g.phone}` : ''}
                                  {g.vehicle_plate ? ` • 🚗 ${g.vehicle_plate}` : ''}
                                  <span className={`ml-1.5 text-[10px] font-bold ${g.kbs_reported ? 'text-emerald-300' : 'text-rose-300'}`}>
                                    {g.kbs_reported ? '✅ KBS' : '🚨 KBS Yok'}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="rounded-xl bg-white/[0.04] p-2.5 space-y-1">
                              <div className="text-[10px] font-bold text-gray-400 uppercase">💰 Ücret, Ekstra &amp; Kasa Dökümü</div>
                              <div className="flex flex-wrap gap-x-3 gap-y-1">
                                <span>Konaklama: <strong className="text-white">{sym}{Number(r.guest_paid_total || 0).toLocaleString('tr-TR')}</strong></span>
                                <span>Ekstra/Bahçe: <strong className="text-amber-300">₺{Number(r.folio_extras_total || 0).toLocaleString('tr-TR')}</strong></span>
                                <span>Ödenen: <strong className="text-emerald-300">{sym}{Number(r.paid_amount || 0).toLocaleString('tr-TR')}</strong></span>
                                <span>Kalan: <strong className={Number(r.remaining_balance || 0) > 0 ? 'text-rose-300' : 'text-emerald-300'}>{sym}{Number(r.remaining_balance || 0).toLocaleString('tr-TR')}</strong></span>
                              </div>
                              <div className="text-[11px] text-sky-200">
                                Ödeme Kanalı: <strong>{r.payment_collector || '—'}</strong>
                                {rLed.length > 0 && ` • Kasa Kaydı: ${rLed.map((l) => `${l.entry_date} ₺${l.amount} (${l.payment_method})`).join(' | ')}`}
                              </div>
                              {r.notes && <div className="text-[10px] text-gray-400 truncate" title={r.notes}>📝 {r.notes}</div>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* TAB 5: AKILLI VERİ AKTARIM & 0 TL WHATSAPP BUSİNESS */}
        {activeTab === 'import' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-4">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-amber-400" /> WhatsApp Notu Ayrıştırıcı &amp; 0 TL Gönderici</h2>
              <textarea rows={3} placeholder="Örnek: Oda 6 İlyas Bey 4 kişi 2026-12-07 1 gece 3500 TL nakit" value={waRaw} onChange={(e) => setWaRaw(e.target.value)} className="w-full rounded-2xl bg-white/[0.07] border border-white/15 p-3 text-sm text-white" />
              <button type="button" onClick={() => setWaPreview(parseWhatsAppQuickNote(waRaw, rooms))} className="px-4 py-2 rounded-xl bg-amber-400 text-black font-bold text-xs">Önizleme Oluştur</button>
              {waPreview && (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3 text-xs space-y-2">
                  <div>Oda #{waPreview.roomNum} • {waPreview.name} • {waPreview.checkIn} → {waPreview.checkOut} • ₺{waPreview.amount}</div>
                  <button type="button" onClick={() => { setNewRes({ ...newRes, room_id: waPreview.roomId, check_in: waPreview.checkIn, check_out: waPreview.checkOut, guest_name: waPreview.name, guest_count: waPreview.guests, guest_paid_total: waPreview.amount, channel: waPreview.channel, payment_collector: waPreview.collector }); setActiveTab('pms'); }} className="px-4 py-2 rounded-lg bg-emerald-500 text-black font-bold">PMS Formuna Aktar</button>
                </div>
              )}
              <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                <div className="font-bold text-white">0 TL WhatsApp Business Hızlı Yanıt &amp; Self Check-in</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input placeholder="Tel (90535...)" value={waOffer.phone} onChange={(e) => setWaOffer({ ...waOffer, phone: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <input placeholder="Oda No" value={waOffer.roomNum} onChange={(e) => setWaOffer({ ...waOffer, roomNum: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <input placeholder="Fiyat" value={waOffer.price} onChange={(e) => setWaOffer({ ...waOffer, price: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <select value={waOffer.lang} onChange={(e) => setWaOffer({ ...waOffer, lang: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white">
                    <option value="tr">TR</option><option value="en">EN</option><option value="ru">RU</option><option value="ar">AR</option>
                  </select>
                </div>
                {(() => {
                  const link = waOffer.code ? `https://www.modasuitehotel.com/musteri.html?checkin=${encodeURIComponent(waOffer.code)}` : `https://www.modasuitehotel.com/musteri.html?oda=${waOffer.roomNum}`;
                  const msg = `Moda Suite Hotel (Kadıköy Moda) — Oda ${waOffer.roomNum} (${waOffer.checkIn}) gecelik ₺${waOffer.price}. Check-in: 12:00 / Check-out: 11:00. Online check-in & menü: ${link}`;
                  return <a href={`https://wa.me/${waOffer.phone.replace(/\D/g, '') || '905350209063'}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer" className="inline-block px-4 py-2 rounded-lg bg-emerald-500 text-black font-bold">WhatsApp Business ile Gönder</a>;
                })()}
              </div>
            </div>

            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-4 text-xs">
              <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2"><Upload className="w-5 h-5 text-emerald-400" /> Airbnb / Expedia / Excel CSV Yükleyici</h2>
              <label className="block rounded-2xl border-2 border-dashed border-amber-400/40 bg-white/[0.06] p-6 text-center cursor-pointer">
                <span className="font-bold text-amber-300">CSV Dosyası Seç / Sürükle-Bırak</span>
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleImportFile} />
              </label>
              {csvPreview.length > 0 && (
                <div className="space-y-2">
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {csvPreview.map((r, i) => <div key={i} className="rounded-lg bg-white/[0.06] p-2 flex justify-between"><span>Oda {r.roomNum} • {r.guest_name}</span><span className="text-emerald-300">{r.check_in} → {r.check_out}</span></div>)}
                  </div>
                  <button type="button" onClick={commitCsvImport} className="w-full py-2.5 rounded-xl bg-emerald-500 text-black font-bold">{csvPreview.length} Kaydı Supabase'e Aktar</button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'coupons' && (
          <div className="space-y-6">
            <CouponsPanel
              staffName={staffSession?.full_name || session?.user?.email || 'Personel'}
              reservations={reservations}
              rooms={rooms}
              onCouponChanged={loadActiveCoupons}
            />
            {isPatron && <SiteAnalyticsPanel rooms={rooms} />}
          </div>
        )}

        {/* TAB 6: QR STÜDYO (.SVG), iCAL KANAL YÖNETİCİSİ, PAZARLAMA & TV KASASI */}
        {activeTab === 'marketing' && (
          <div className="grid lg:grid-cols-2 gap-6 text-xs">
            <div className="space-y-6">
              {/* QR Stüdyo */}
              <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3">
                <h2 className="font-serif text-xl font-bold text-white flex items-center gap-2"><QrCode className="w-5 h-5 text-amber-300" /> Baskıya Hazır .SVG QR Stüdyo</h2>
                <div className="grid grid-cols-2 gap-2">
                  <select value={qrType} onChange={(e) => setQrType(e.target.value)} className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                    <option value="table">🌿 Bahçe Masası QR</option><option value="room">🛎️ Moda Suite Oda QR</option><option value="wifi">📶 Fiber Wi-Fi QR</option><option value="review">⭐ Google Yorum QR</option>
                  </select>
                  <input placeholder="No (04 veya 6)" value={qrUnit} onChange={(e) => setQrUnit(e.target.value)} className="rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                </div>
                <div className="flex items-center gap-4 bg-white/[0.06] p-3 rounded-2xl">
                  <div className="w-24 h-24 rounded-xl bg-white p-1.5 shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg }} />
                  <div className="space-y-2 min-w-0">
                    <div className="text-emerald-300 font-mono truncate">{qrTargetUrl}</div>
                    <button
                      type="button"
                      onClick={() => {
                        const a = document.createElement('a');
                        a.href = URL.createObjectURL(new Blob([qrSvg], { type: 'image/svg+xml' }));
                        a.download = `modasuite-qr-${qrType}-${qrUnit}.svg`;
                        a.click();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold"
                    >
                      ⬇️ .SVG İndir
                    </button>
                  </div>
                </div>
              </div>

              {/* Sosyal & Google Yorum AI */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await supabase.from('social_posts_queue').insert({ platform: socialPost.platform, title: socialPost.title, caption_tr: socialPost.caption_tr, hashtags: socialPost.hashtags, status: 'scheduled' });
                  setSocialPost({ platform: 'instagram', title: '', caption_tr: '', hashtags: '#Kadıköy #ModaSuite #ArkaBahçeModa' });
                  setStatusMsg('Paylaşım kuyruğuna eklendi.');
                  loadAll();
                }}
                className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3"
              >
                <h2 className="font-serif text-xl font-bold text-white">Instagram (@moda.suit34) &amp; Google Yorum AI</h2>
                <input required placeholder="Başlık (Örn: Oda 10 Jakuzili Teras)" value={socialPost.title} onChange={(e) => setSocialPost({ ...socialPost, title: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                <textarea required rows={2} placeholder="Açıklama..." value={socialPost.caption_tr} onChange={(e) => setSocialPost({ ...socialPost, caption_tr: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setSocialPost({ ...socialPost, caption_tr: `✨ ${socialPost.title || 'Moda Suite & Arka Bahçe'}\nKadıköy Moda'nın kalbinde avlu huzuru ve butik süit konforu. modasuitehotel.com` })} className="py-2 rounded-xl bg-white/10 text-amber-200 font-bold">✨ Açıklama Üret</button>
                  <button type="submit" className="py-2 rounded-xl bg-amber-400 text-black font-bold">Kuyruğa Ekle</button>
                </div>
                <input placeholder="Google yorumunu yapıştırın..." value={reviewInput} onChange={(e) => setReviewInput(e.target.value)} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                <button type="button" onClick={() => setReviewReply(`Değerli Misafirimiz, nazik değerlendirmeniz için Moda Suite Hotel & Arka Bahçe ailesi olarak teşekkür ederiz. Kadıköy Moda'daki evinizde yeniden görüşmek dileğiyle.`)} className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 font-semibold">Yorum Yanıt Taslağı Üret</button>
                {reviewReply && <div className="rounded-xl bg-white/[0.06] p-2.5 text-gray-200">{reviewReply}</div>}
                <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => { navigator.clipboard?.writeText('🌿 Arka Bahçe | Moda’nın Gizli Avlusu\n🏨 @moda.suit34 Kadıköy İç Avlusu\n🍳 Ege Serpme Kahvaltı • 3. Nesil Kahve\n📍 Caferağa Mah. Moda / Kadıköy'); setStatusMsg('Instagram Biyografisi kopyalandı.'); }}
                    className="px-3 py-1 rounded bg-white/10 text-amber-300"
                  >
                    📸 Hazır Insta Bio Kopyala
                  </button>
                  <button
                    type="button"
                    onClick={() => { navigator.clipboard?.writeText('"Moda’nın en kalabalık sokağından 10 adım içeride böyle saklı bir avlu ve butik süitler olduğunu biliyor muydun?"'); setStatusMsg('Viral Reels kancası kopyalandı.'); }}
                    className="px-3 py-1 rounded bg-white/10 text-emerald-300"
                  >
                    🎬 Viral Reels Kancası Kopyala
                  </button>
                </div>
              </form>
            </div>

            {/* Sağ: iCal + TV/Mi Stick Kasası + Otomasyon Logları */}
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-serif text-xl font-bold text-white">Airbnb / Expedia Çift Yönlü iCal Kanal Yöneticisi</h2>
                <button
                  type="button"
                  onClick={async () => {
                    setStatusMsg('🔄 Airbnb & Expedia takvimleri taranıyor...');
                    try {
                      const syncEndpoint = window.location.hostname.includes('vercel.app')
                        ? '/api/cron/sync-ota?manual=1'
                        : 'https://moda-suite-kadikoy.vercel.app/api/cron/sync-ota?manual=1';
                      const r = await fetch(syncEndpoint, { method: 'POST' });
                      const d = await r.json();
                      if (!r.ok || !d?.ok) throw new Error(d?.error || 'Senkronizasyon hatası');
                      setStatusMsg(`✅ iCal tarandı (${d.feeds || 0} feed, +${d.syncedCount || 0} yeni kayıt takvime eklendi).`);
                      void loadAll();
                    } catch (err) {
                      setStatusMsg(`⚠️ iCal senkron hatası: ${err.message}`);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs shadow"
                >
                  🔄 Şimdi Senkronize Et
                </button>
              </div>
              <form onSubmit={handleAddIcalFeed} className="grid grid-cols-2 gap-2">
                <select value={newFeed.room_id} onChange={(e) => setNewFeed({ ...newFeed, room_id: e.target.value })} className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                  {rooms.map((r) => <option key={r.id} value={r.id}>Oda {r.room_number}</option>)}
                </select>
                <select value={newFeed.channel} onChange={(e) => setNewFeed({ ...newFeed, channel: e.target.value })} className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                  <option value="airbnb">Airbnb</option><option value="expedia">Expedia</option><option value="booking">Booking.com</option>
                </select>
                <input required type="url" placeholder="Airbnb/Expedia .ics içe aktarma linki..." value={newFeed.feed_url} onChange={(e) => setNewFeed({ ...newFeed, feed_url: e.target.value })} className="col-span-2 rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                <button type="submit" className="col-span-2 py-2 rounded-xl bg-emerald-500 text-black font-bold">+ Dış Kanal Takvimini Bağla</button>
              </form>
              {icalFeeds.map((f) => (
                <div key={f.id} className="rounded-xl bg-white/[0.06] p-2 flex items-center justify-between gap-2">
                  <span className="truncate">Oda {f.rooms?.room_number || f.room_id} • {f.channel.toUpperCase()}</span>
                  <button type="button" onClick={async () => { await supabase.from('ical_feeds').delete().eq('id', f.id); loadAll(); }} className="px-2 py-1 rounded bg-rose-500/20 text-rose-200">Sil</button>
                </div>
              ))}
              <div className="pt-2 border-t border-white/10 space-y-1 max-h-40 overflow-y-auto">
                {rooms.map((r) => {
                  const exportPath = `https://moda-suite-kadikoy.vercel.app/api/ical/${r.room_number}.ics`;
                  return (
                    <div key={r.id} className="rounded-lg bg-white/[0.06] p-1.5 flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">Oda {r.room_number}</span>
                      <code className="text-[10px] text-emerald-300 truncate">{exportPath}</code>
                      <button type="button" onClick={() => { navigator.clipboard?.writeText(exportPath); setStatusMsg(`Oda ${r.room_number} iCal linki kopyalandı.`); }} className="px-2 py-0.5 rounded bg-white/10 text-white">Kopyala</button>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-2xl bg-black/40 border border-sky-400/30 p-3 space-y-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-sky-300">📧 Gmail Airbnb / Expedia Otomatik İsim &amp; Fiyat Aktarımı</span>
                  <button
                    type="button"
                    onClick={() => {
                      const gasCode = `function syncModaSuiteOtaEmails() {
  const threads = GmailApp.search('is:unread (from:airbnb OR from:expedia OR from:hotels.com OR from:booking.com)');
  threads.slice(0, 15).forEach(function(t) {
    const msg = t.getMessages().pop();
    if (!msg) return;
    UrlFetchApp.fetch('https://moda-suite-kadikoy.vercel.app/api/gmail-import', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ subject: msg.getSubject(), body: msg.getPlainBody(), messageId: msg.getId() }),
      muteHttpExceptions: true
    });
    msg.markRead();
  });
}`;
                      navigator.clipboard?.writeText(gasCode);
                      setStatusMsg('📋 Gmail Apps Script kopyalandı! script.google.com adresine yapıştırıp 5 dk tetikleyici ekleyin.');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 font-bold"
                  >
                    📋 Gmail Scripti Kopyala
                  </button>
                </div>
                <p className="text-gray-300 leading-relaxed">
                  Airbnb / Expedia onay e-postalarından misafir adı ve tutarın otomatik dolması için: <strong>script.google.com</strong> → Yeni Proje → Kopyaladığınız kodu yapıştırın → <em>Tetikleyiciler (5 dakikada bir)</em> ekleyin.
                </p>
              </div>

              <div className="pt-3 border-t border-white/10 space-y-2">
                <div className="font-bold text-white">TV / Mi Stick &amp; Dijital Hesap Kasası (Netflix, Prime)</div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await supabase.from('hotel_digital_accounts').insert(newAcc);
                    setNewAcc({ service_name: 'Netflix', account_email: '', account_secret: '', share_with_checked_in: true, notes: '' });
                    setStatusMsg('Dijital hesap kasaya eklendi.');
                    loadAll();
                  }}
                  className="grid grid-cols-2 gap-1.5"
                >
                  <input required placeholder="Platform (Mi Stick / Netflix)" value={newAcc.service_name} onChange={(e) => setNewAcc({ ...newAcc, service_name: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <input required placeholder="E-posta / Kullanıcı" value={newAcc.account_email} onChange={(e) => setNewAcc({ ...newAcc, account_email: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <input required placeholder="Şifre / PIN" value={newAcc.account_secret} onChange={(e) => setNewAcc({ ...newAcc, account_secret: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                  <label className="flex items-center gap-1.5 text-gray-300 px-2"><input type="checkbox" checked={newAcc.share_with_checked_in} onChange={(e) => setNewAcc({ ...newAcc, share_with_checked_in: e.target.checked })} /> Misafire göster</label>
                  <button type="submit" className="col-span-2 py-1.5 rounded-lg bg-amber-400 text-black font-bold">Kasaya Kaydet</button>
                </form>
                {digitalAccounts.map((acc) => (
                  <div key={acc.id} className="rounded-lg bg-white/[0.06] p-2 flex items-center justify-between gap-2">
                    <span className="truncate"><strong className="text-amber-300">{acc.service_name}</strong> • {acc.account_email} / <span className="font-mono">{acc.account_secret}</span></span>
                    <button type="button" onClick={async () => { await supabase.from('hotel_digital_accounts').update({ share_with_checked_in: !acc.share_with_checked_in }).eq('id', acc.id); loadAll(); }} className={`px-2 py-0.5 rounded text-[10px] font-bold ${acc.share_with_checked_in ? 'bg-emerald-500/20 text-emerald-200' : 'bg-stone-500/20 text-gray-300'}`}>{acc.share_with_checked_in ? 'Misafire Açık' : 'Gizli'}</button>
                  </div>
                ))}
              </div>
              {autoLogs.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-1 max-h-28 overflow-y-auto">
                  {autoLogs.map((al) => <div key={al.id} className="rounded bg-white/[0.06] p-1.5 flex justify-between"><span className="truncate">{al.source}: {al.message}</span><span className={al.status === 'error' ? 'text-rose-300' : 'text-emerald-300'}>{al.status}</span></div>)}
                </div>
              )}

                <div className="pt-3 border-t border-white/10 space-y-2">
                  <div className="font-bold text-white">📱 11. Oda Tableti &amp; NFC Akıllı Oda Linkleri + Sosyal Durum</div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
                    {rooms.map((r) => {
                      const nfcUrl = `https://www.modasuitehotel.com/musteri.html?oda=${r.room_number}&tab=checkin`;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => { navigator.clipboard?.writeText(nfcUrl); setStatusMsg(`Oda ${r.room_number} NFC/Tablet linki kopyalandı.`); }}
                          className="p-2 rounded-lg bg-black/45 border border-white/10 hover:border-emerald-400/40 text-left"
                        >
                          <div className="font-bold text-emerald-300">Oda {r.room_number} NFC</div>
                          <div className="text-gray-400 truncate">Kopyala →</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {socialQueue.length > 0 && (
                  <div className="pt-3 border-t border-white/10 space-y-1.5">
                    <div className="font-bold text-white">📸 Instagram &amp; TikTok Son Durumlar ({socialQueue.length})</div>
                    <div className="space-y-1 max-h-36 overflow-y-auto">
                      {socialQueue.map((sp) => (
                        <div key={sp.id} className="rounded-lg bg-white/[0.06] p-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate"><strong className="text-amber-300 uppercase">{sp.platform}</strong> • {sp.title || sp.caption_tr}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextSt = sp.status === 'draft' ? 'scheduled' : sp.status === 'scheduled' ? 'published' : 'draft';
                              await supabase.from('social_posts_queue').update({ status: nextSt }).eq('id', sp.id);
                              await loadAll();
                            }}
                            className={`px-2 py-0.5 rounded font-bold shrink-0 ${sp.status === 'published' ? 'bg-emerald-500/20 text-emerald-300' : sp.status === 'scheduled' ? 'bg-amber-400/20 text-amber-300' : 'bg-white/10 text-gray-300'}`}
                          >
                            {sp.status}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-white/10 space-y-3">
                  <div className="font-bold text-white">💻 Coworking &amp; Otel VIP Upsell + Hızlı Linkler</div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', payment_method: 'POS', amount: 350, description: 'Günlük Avlu Coworking Pass' });
                      setStatusMsg('₺350 Coworking Pass kasa defterine işlendi.');
                      loadAll();
                    }}
                    className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-left hover:bg-emerald-500/25"
                  >
                    <div className="font-bold text-emerald-300">+ Coworking Pass (₺350)</div>
                    <div className="text-[10px] text-gray-300">Prizli pergola + 500 Mbps + Kahve</div>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', payment_method: 'Nakit', amount: 950, description: 'Otel Misafiri VIP Upsell (Late Check-out + Kahvaltı)' });
                      setStatusMsg('₺950 VIP Upsell kasa defterine işlendi.');
                      loadAll();
                    }}
                    className="p-2.5 rounded-xl bg-amber-400/15 border border-amber-400/30 text-left hover:bg-amber-400/25"
                  >
                    <div className="font-bold text-amber-300">+ Otel VIP Upsell (₺950)</div>
                    <div className="text-[10px] text-gray-300">14:00 Geç Çıkış + Serpme Kahvaltı</div>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <a href="/musteri.html?masa=04" target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded bg-white/10 text-emerald-300">🌿 Masa 04 QR</a>
                  <a href="/musteri.html?oda=6" target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded bg-white/10 text-amber-300">🛎️ Oda 6 QR</a>
                  <a href="/musteri.html?checkin=MS-20261207-R6-ILYAS" target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded bg-white/10 text-sky-300">🪪 Self Check-in</a>
                  <a href="/" target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded bg-white/10 text-white">🌐 Ana Vitrin</a>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 7: COWORKING, OTEL UPSELL & YÖNETİCİ ÖZETİ (MODÜL 9) */}
        {activeTab === 'coworking' && (
          <div className="grid md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-3xl bg-gradient-to-br from-[#1d3361] to-[#16274a] border border-amber-400/35 p-6 space-y-2">
              <div className="text-gray-400">1 Aralık+ Toplam Ciro (Otel + Kasa)</div>
              <div className="font-serif text-3xl font-bold text-white">₺{totalRevenue.toLocaleString('tr-TR')}</div>
              <div className="text-emerald-400">Kasa Hareketi: {ledger.length} kayıt • Kalan: ₺{totalRemaining.toLocaleString('tr-TR')}</div>
            </div>
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-6 space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-bold text-emerald-400">💻 Günlük Avlu Coworking Pass</span>
                <span className="font-bold text-white text-sm">₺350 / Gün</span>
              </div>
              <p className="text-gray-300">09:00–17:30 arası prizli pergola masa, 500 Mbps fiber Wi-Fi ve sınırsız 3. nesil filtre kahve.</p>
              <button
                type="button"
                onClick={async () => {
                  await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', payment_method: 'POS', amount: 350, description: 'Günlük Avlu Coworking Pass' });
                  await recordStaffAction('COWORKING_PASS', 'KASA', '₺350 Coworking Pass');
                  setStatusMsg('₺350 Coworking Pass kasa defterine işlendi.');
                  loadAll();
                }}
                className="w-full py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-400/30 font-bold"
              >
                + Adisyona / Kasaya Coworking Pass Ekle
              </button>
            </div>
            <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-6 space-y-3">
              <div className="flex justify-between items-center">
                <span className="font-bold text-amber-300">🥂 Otel Misafiri VIP Upsell</span>
                <span className="font-bold text-white text-sm">₺950</span>
              </div>
              <p className="text-gray-300">Late Check-out (14:00) + İki Kişilik Arka Bahçe Ege Serpme Kahvaltı paketi.</p>
              <button
                type="button"
                onClick={async () => {
                  await supabase.from('finance_ledger').insert({ entry_date: todayStr, entry_type: 'gelir', payment_method: 'Nakit', amount: 950, description: 'Otel Misafiri VIP Upsell (Late Check-out + Kahvaltı)' });
                  await recordStaffAction('VIP_UPSELL', 'KASA', '₺950 VIP Upsell');
                  setStatusMsg('₺950 VIP Upsell kasa defterine işlendi.');
                  loadAll();
                }}
                className="w-full py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/30 font-bold"
              >
                + Oda / Kasa Hesabına Upsell Ekle
              </button>
            </div>
          </div>
        )}

        {/* TAB 8: PATRON KOMUTA MERKEZİ & CANLI IP KAMERALAR (MODÜL 10) */}
        {activeTab === 'cameras' && (
          <div className="space-y-6">
            <div className="rounded-3xl bg-gradient-to-br from-[#1d3361] to-[#16274a] border border-amber-400/35 p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
                  <h2 className="font-serif text-xl font-bold text-white">👑 Patron Komuta Merkezi &amp; Canlı IP Kameralar (192.168.1.31)</h2>
                </div>
                <p className="text-gray-300 mt-1">Tüm kameralar, izole departman bağlantıları ve canlı sistem &amp; otomasyon günlüğü tek ekranda.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input placeholder="Dış Ağ / Mobil Tünel URL" value={camBridgeBase} onChange={(e) => { setCamBridgeBase(e.target.value); localStorage.setItem('ms_cam_bridge', e.target.value); }} className="rounded-full bg-white/[0.07] border border-white/15 px-3 py-1.5 text-white w-56" />
                <button type="button" onClick={() => setCamNonce((n) => n + 1)} className="px-3 py-1.5 rounded-full bg-amber-400 text-black font-bold flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> Yeniden Bağlan</button>
                <a href="./kameralar.html" target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-full bg-sky-500 text-black font-bold">📹 Ayrı Kamera Uygulaması ↗</a>
                <button type="button" onClick={loadAll} className="px-3 py-1.5 rounded-full bg-emerald-500 text-black font-bold">⚡ Canlı Sistemi Test Et</button>
              </div>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              {cameras.map((cam) => {
                const base = camBridgeBase.trim().replace(/\/$/, '');
                const srcUrl = base ? `${base}/stream.html?src=cam${cam.channel_num}${camAccessKey ? `&k=${encodeURIComponent(camAccessKey)}` : ''}` : cam.stream_url;
                return (
                  <div key={cam.id} className="rounded-3xl overflow-hidden bg-[#182a50]/85 border border-white/10">
                    <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between text-xs">
                      <span className="font-bold text-white">{cam.name}</span>
                      <span className="text-amber-300 font-mono">{cam.ip_address} • CH {cam.channel_num}</span>
                    </div>
                    <div className="aspect-video bg-black/70 flex items-center justify-center">
                      {srcUrl ? <iframe key={`${cam.id}-${camNonce}-${base}`} title={cam.name} src={srcUrl} className="w-full h-full border-0" allow="autoplay; fullscreen" /> : <span className="text-xs text-gray-400">{cam.rtsp_url}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="grid lg:grid-cols-2 gap-6 text-xs">
              <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-2.5">
                <h3 className="font-serif text-lg font-bold text-white">🔗 Departmanlara Özel İzole Bağlantılar</h3>
                {[
                  { label: '🏨 Resepsiyon Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=resepsiyon' },
                  { label: '👨‍🍳 Mutfak KDS Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=mutfak' },
                  { label: '🧹 Hizmetli Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=hizmetli' },
                  { label: '🌿 Müşteri Portalı', url: 'https://www.modasuitehotel.com/musteri.html' },
                ].map((dl) => (
                  <div key={dl.url} className="rounded-xl bg-white/[0.06] border border-white/10 p-2.5 flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-300">{dl.label}</span>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(dl.url); setStatusMsg(`${dl.label} kopyalandı.`); }} className="px-2.5 py-1 rounded bg-white/10 text-white">Kopyala</button>
                  </div>
                ))}
              </div>
              <div className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-2.5">
                <h3 className="font-serif text-lg font-bold text-white">📡 Canlı Sistem &amp; Otomasyon Günlüğü</h3>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {staffLogs.slice(0, 8).map((lg) => (
                    <div key={lg.id} className="rounded-lg bg-white/[0.06] p-2 flex justify-between gap-2">
                      <span className="truncate"><strong className="text-amber-300">{lg.staff_code}</strong> • {lg.action_type}: {lg.details}</span>
                      <span className="text-gray-400 shrink-0">{new Date(lg.created_at).toLocaleTimeString('tr-TR')}</span>
                    </div>
                  ))}
                  {autoLogs.slice(0, 5).map((al) => (
                    <div key={al.id} className="rounded-lg bg-white/[0.06] p-2 flex justify-between gap-2">
                      <span className="truncate text-emerald-300">{al.source}: {al.message}</span>
                      <span className="text-gray-400">{al.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 8: ÇALIŞANLAR, İZOLE DEPARTMAN LİNKLERİ & İŞLEM LOGLARI (YALNIZCA ADMİN) */}
        {activeTab === 'staff' && isPatron && !expectedStaffRole && (
          <div className="grid lg:grid-cols-12 gap-6 text-xs">
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-3xl bg-[#182a50]/85 border border-amber-400/30 p-5 space-y-3">
                <h2 className="font-serif text-lg font-bold text-white">🔗 İzole Departman Giriş Linkleri (Sitede Görünmez)</h2>
                <p className="text-gray-400">Bu linkleri yalnızca ilgili çalışanlarınıza verin; admin paneline erişemezler:</p>
                {[
                  { label: '🏨 Resepsiyon Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=resepsiyon' },
                  { label: '👨‍🍳 Mutfak KDS Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=mutfak' },
                  { label: '🧹 Hizmetli / Temizlik Linki', url: 'https://www.modasuitehotel.com/yonetim.html?portal=hizmetli' },
                ].map((dl) => (
                  <div key={dl.url} className="rounded-xl bg-white/[0.06] border border-white/10 p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-amber-300">{dl.label}</div>
                      <div className="text-[10px] text-emerald-300 truncate">{dl.url}</div>
                    </div>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(dl.url); setStatusMsg(`${dl.label} kopyalandı.`); }} className="px-2.5 py-1 rounded bg-white/10 text-white shrink-0">Kopyala</button>
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const { error } = await supabase.from('staff_members').insert({
                    staff_code: newStaff.staff_code.toUpperCase().trim(),
                    full_name: newStaff.full_name.trim(),
                    role: newStaff.role,
                    pin_code: newStaff.pin_code.trim(),
                    active: true,
                  });
                  if (error) { setStatusMsg(`Çalışan ekleme hatası: ${error.message}`); return; }
                  setNewStaff({ staff_code: '', full_name: '', role: 'reception', pin_code: '' });
                  setStatusMsg('Yeni çalışan ve ID/PIN tanımlandı.');
                  loadAll();
                }}
                className="rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3"
              >
                <h2 className="font-serif text-lg font-bold text-white">👥 Çalışan Ekle (ID + İsim + PIN)</h2>
                <div className="grid grid-cols-2 gap-2">
                  <input required placeholder="Çalışan ID (Örn: RS-01)" value={newStaff.staff_code} onChange={(e) => setNewStaff({ ...newStaff, staff_code: e.target.value })} className="rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                  <input required placeholder="Ad Soyad" value={newStaff.full_name} onChange={(e) => setNewStaff({ ...newStaff, full_name: e.target.value })} className="rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                  <select value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })} className="rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                    <option value="reception">Resepsiyonist</option><option value="kitchen">Mutfak Çalışanı</option><option value="housekeeping">Hizmetli / Kat Görevlisi</option><option value="technical">Teknik Ekip</option><option value="developer">Yazılımcı (Tam Yetki)</option><option value="patron">Yönetici</option>
                  </select>
                  <input required placeholder="4 Haneli PIN" value={newStaff.pin_code} onChange={(e) => setNewStaff({ ...newStaff, pin_code: e.target.value })} className="rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
                </div>
                <button type="submit" className="w-full py-2 rounded-xl bg-emerald-500 text-black font-bold">+ Çalışanı Kaydet</button>
                <div className="space-y-1.5 pt-2">
                  {staffList.map((st) => (
                    <div key={st.id} className="rounded-lg bg-white/[0.06] border border-white/5 p-2 flex flex-wrap justify-between items-center gap-2">
                      <span><strong className="text-amber-300">{st.staff_code}</strong> • {st.full_name} <span className="text-gray-400">({st.role})</span></span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-emerald-300">PIN: {st.pin_code}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(`${st.full_name} | ID: ${st.staff_code} | PIN: ${st.pin_code}`);
                            setStatusMsg(`${st.full_name} giriş bilgileri kopyalandı.`);
                          }}
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] text-white"
                        >
                          📋 Kopyala
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </form>
            </div>

            <div className="lg:col-span-7 rounded-3xl bg-[#182a50]/85 border border-white/10 p-5 space-y-3">
              {(() => {
                const q = staffLogSearch.trim().toLowerCase();
                const filteredLogs = staffLogs.filter((lg) => {
                  if (staffLogFilterCode !== 'all' && lg.staff_code !== staffLogFilterCode) return false;
                  if (staffLogFilterType !== 'all') {
                    const t = (lg.action_type || '').toUpperCase();
                    if (staffLogFilterType === 'res' && !t.includes('REZERVASYON') && !t.includes('ODA')) return false;
                    if (staffLogFilterType === 'finance' && !t.includes('TAHSILAT') && !t.includes('KASA')) return false;
                    if (staffLogFilterType === 'hk' && !t.includes('HOUSEKEEPING') && !t.includes('KALITE')) return false;
                    if (staffLogFilterType === 'kitchen' && !t.includes('MUTFAK') && !t.includes('MENU')) return false;
                  }
                  if (q) {
                    const hay = [lg.staff_code, lg.staff_name, lg.action_type, lg.target_ref, lg.details].filter(Boolean).join(' ').toLowerCase();
                    if (!hay.includes(q)) return false;
                  }
                  return true;
                });
                const todayLogCount = staffLogs.filter((lg) => String(lg.created_at || '').slice(0, 10) === todayStr).length;
                const actionTone = (type) => {
                  const t = (type || '').toUpperCase();
                  if (t.includes('TAHSILAT') || t.includes('KASA')) return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35';
                  if (t.includes('HOUSEKEEPING') || t.includes('KALITE')) return 'bg-purple-500/20 text-purple-200 border-purple-400/35';
                  if (t.includes('MUTFAK') || t.includes('MENU')) return 'bg-amber-500/20 text-amber-200 border-amber-400/35';
                  if (t.includes('IPTAL') || t.includes('SORUN')) return 'bg-rose-500/20 text-rose-200 border-rose-400/35';
                  return 'bg-sky-500/20 text-sky-200 border-sky-400/35';
                };
                return (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="font-serif text-lg font-bold text-white">📋 Hangi Çalışan Ne Yaptı? (Canlı İşlem Denetimi)</h2>
                        <p className="text-[11px] text-gray-400">Tüm giriş-çıkış, tahsilat, kasa, temizlik ve mutfak işlemleri kişi ID ve adıyla anlık kayıt altındadır.</p>
                      </div>
                      <div className="flex gap-1.5 text-[11px]">
                        <span className="px-2.5 py-1 rounded-xl bg-white/[0.05] border border-white/10 text-gray-200">Toplam: <strong className="text-white">{staffLogs.length}</strong></span>
                        <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">Bugün: <strong>{todayLogCount}</strong></span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={staffLogFilterCode}
                        onChange={(e) => setStaffLogFilterCode(e.target.value)}
                        className="rounded-xl bg-white/[0.07] border border-white/15 px-2.5 py-2 text-xs text-white"
                      >
                        <option value="all">Tüm Çalışanlar</option>
                        {staffList.map((st) => (
                          <option key={st.id} value={st.staff_code}>{st.full_name} ({st.staff_code})</option>
                        ))}
                      </select>
                      <select
                        value={staffLogFilterType}
                        onChange={(e) => setStaffLogFilterType(e.target.value)}
                        className="rounded-xl bg-white/[0.07] border border-white/15 px-2.5 py-2 text-xs text-white"
                      >
                        <option value="all">Tüm İşlem Türleri</option>
                        <option value="res">Rezervasyon &amp; Oda</option>
                        <option value="finance">Tahsilat &amp; Kasa</option>
                        <option value="hk">Temizlik &amp; Kalite</option>
                        <option value="kitchen">Mutfak &amp; Menü</option>
                      </select>
                      <input
                        placeholder="İşlem, oda veya kişi ara..."
                        value={staffLogSearch}
                        onChange={(e) => setStaffLogSearch(e.target.value)}
                        className="rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-xs text-white"
                      />
                    </div>

                    <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                      {filteredLogs.length === 0 ? (
                        <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-6 text-center text-gray-400">
                          Seçili filtrelere uygun personel işlem kaydı bulunamadı.
                        </div>
                      ) : filteredLogs.map((lg) => (
                        <div key={lg.id} className="rounded-2xl bg-white/[0.06] border border-white/10 hover:border-amber-400/30 p-3 flex flex-wrap items-center justify-between gap-2 transition">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold text-[11px]">
                                {lg.staff_name || lg.staff_code} <span className="font-mono text-amber-300/80">({lg.staff_code})</span>
                              </span>
                              <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${actionTone(lg.action_type)}`}>
                                {lg.action_type}
                              </span>
                              {lg.target_ref && (
                                <span className="px-2 py-0.5 rounded-lg bg-white/[0.06] text-gray-200 font-mono text-[10px]">
                                  {lg.target_ref}
                                </span>
                              )}
                            </div>
                            {lg.details && <div className="text-gray-300 text-xs">{lg.details}</div>}
                          </div>
                          <span className="text-[10px] text-gray-400 whitespace-nowrap font-mono">
                            {new Date(lg.created_at).toLocaleString('tr-TR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>

            
          </div>
        )}
        {/* TAB: ODALAR, FİYATLAR & KAPAK FOTOĞRAFLARI YÖNETİMİ */}
        {activeTab === 'rooms_mgmt' && isPatron && (() => {
          const getDraft = (rm) => roomDrafts[rm.id] || {
            room_number: rm.room_number || '',
            name: rm.name || '',
            capacity: Number(rm.capacity || 2),
            area_m2: Number(rm.area_m2 || 25),
            weekday_price: Number(rm.weekday_price || 0),
            weekend_price: Number(rm.weekend_price || 0),
            is_public: rm.is_public !== false,
            active: rm.active !== false,
          };
          const setDraftField = (rm, field, val) => {
            const cur = getDraft(rm);
            setRoomDrafts((prev) => ({ ...prev, [rm.id]: { ...cur, [field]: val } }));
          };
          const saveSingleRoom = async (rm) => {
            const d = getDraft(rm);
            setRoomMgmtBusy(true);
            try {
              const { error } = await supabase.from('rooms').update({
                room_number: String(d.room_number).trim(),
                name: String(d.name).trim(),
                capacity: Number(d.capacity || 2),
                area_m2: Number(d.area_m2 || 25),
                weekday_price: Number(d.weekday_price || 0),
                weekend_price: Number(d.weekend_price || 0),
                is_public: Boolean(d.is_public),
                active: Boolean(d.active),
              }).eq('id', rm.id);
              if (error) throw error;
              await recordStaffAction('ODA_GUNCELLE', `Oda ${d.room_number}`, `${d.name} • H.İçi ₺${d.weekday_price} / H.Sonu ₺${d.weekend_price}`);
              setStatusMsg(`✅ Oda ${d.room_number} bilgileri ve fiyatları kaydedildi.`);
              await loadAll();
            } catch (err) {
              setStatusMsg(`❌ Oda güncellenemedi: ${err.message}`);
            } finally {
              setRoomMgmtBusy(false);
            }
          };
          const applyBulkPrices = async () => {
            const targets = selectedRoomIdsForBulk.length ? rooms.filter((r) => selectedRoomIdsForBulk.includes(r.id)) : [];
            if (!targets.length) {
              setStatusMsg('⚠️ Önce toplu güncelleme yapılacak odaları seçin (veya "Tümünü Seç" butonuna basın).');
              return;
            }
            const val = Number(bulkPriceVal || 0);
            if (Number.isNaN(val)) return;
            setRoomMgmtBusy(true);
            try {
              for (const rm of targets) {
                const d = getDraft(rm);
                const calcNew = (oldP) => {
                  const base = Number(oldP || 0);
                  if (bulkPriceMode === 'percent') return Math.max(0, Math.round(base * (1 + val / 100)));
                  if (bulkPriceMode === 'fixed_delta') return Math.max(0, Math.round(base + val));
                  return Math.max(0, Math.round(val));
                };
                const nextWkday = (bulkPriceTarget === 'both' || bulkPriceTarget === 'weekday') ? calcNew(d.weekday_price) : Number(d.weekday_price || 0);
                const nextWkend = (bulkPriceTarget === 'both' || bulkPriceTarget === 'weekend') ? calcNew(d.weekend_price) : Number(d.weekend_price || 0);
                const { error } = await supabase.from('rooms').update({ weekday_price: nextWkday, weekend_price: nextWkend }).eq('id', rm.id);
                if (error) throw error;
                setRoomDrafts((prev) => ({ ...prev, [rm.id]: { ...d, weekday_price: nextWkday, weekend_price: nextWkend } }));
              }
              await recordStaffAction('TOPLU_FIYAT_GUNCELLE', `${targets.length} ODA`, `Mod: ${bulkPriceMode} (${val}) • Hedef: ${bulkPriceTarget}`);
              setStatusMsg(`⚡ ${targets.length} odanın fiyatları toplu olarak güncellendi!`);
              await loadAll();
            } catch (err) {
              setStatusMsg(`❌ Toplu fiyat hatası: ${err.message}`);
            } finally {
              setRoomMgmtBusy(false);
            }
          };
          const handleCoverUpload = (rmNo, file) => {
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              const img = new Image();
              img.onload = () => {
                const maxW = 720;
                const scale = img.width > maxW ? maxW / img.width : 1;
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * scale);
                c.height = Math.round(img.height * scale);
                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                const dataUrl = c.toDataURL('image/jpeg', 0.82);
                const next = { ...roomCovers, [Number(rmNo)]: dataUrl };
                setRoomCovers(next);
                try { localStorage.setItem('modasuite_room_covers_v1', JSON.stringify(next)); } catch {}
                setStatusMsg(`📷 Oda ${rmNo} kapak fotoğrafı güncellendi.`);
              };
              img.src = reader.result;
            };
            reader.readAsDataURL(file);
          };
          const resetCover = (rmNo) => {
            const next = { ...roomCovers };
            delete next[Number(rmNo)];
            setRoomCovers(next);
            try { localStorage.setItem('modasuite_room_covers_v1', JSON.stringify(next)); } catch {}
            setStatusMsg(`🖼️ Oda ${rmNo} varsayılan kapak fotoğrafına döndürüldü.`);
          };

          return (
            <div className="space-y-5">
              {/* Üst Başlık & Toplu Fiyat Güncelleme Barı */}
              <div className="rounded-3xl bg-gradient-to-br from-[#182a50]/95 to-[#101c36]/95 border border-amber-400/35 p-4 sm:p-5 space-y-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-lg sm:text-xl font-bold text-white flex items-center gap-2">
                      <span>🛏️ Odalar, Fiyatlar &amp; Kapak Fotoğrafları</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-bold">
                        {rooms.length} Oda
                      </span>
                    </h2>
                    <p className="text-xs text-gray-300">
                      Odaları seçip toplu fiyat artışı/indirimi yapın veya her odanın adını, numarasını, kapasitesini, fiyatını ve kapak fotoğrafını tek ekrandan yönetin.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRoomIdsForBulk(rooms.map((r) => r.id))}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
                    >
                      ☑ Tümünü Seç ({rooms.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRoomIdsForBulk([])}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-semibold"
                    >
                      ☐ Seçimi Temizle
                    </button>
                  </div>
                </div>

                {/* Toplu / Seçili Fiyat Güncelleme Kontrolleri */}
                <div className="rounded-2xl bg-black/30 border border-white/10 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end text-xs">
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">İşlem Türü</label>
                    <select
                      value={bulkPriceMode}
                      onChange={(e) => setBulkPriceMode(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl bg-[#0e1933] border border-white/15 px-3 py-2 text-white"
                    >
                      <option value="percent">% Yüzde Artır / Azalt</option>
                      <option value="fixed_delta">₺ Tutar Ekle / Çıkar</option>
                      <option value="exact">₺ Sabit Fiyat Belirle</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">
                      {bulkPriceMode === 'percent' ? 'Oran (örn. 20 veya -10)' : 'Tutar (₺)'}
                    </label>
                    <input
                      type="number"
                      value={bulkPriceVal}
                      onChange={(e) => setBulkPriceVal(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl bg-[#0e1933] border border-white/15 px-3 py-2 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Hangi Fiyat?</label>
                    <select
                      value={bulkPriceTarget}
                      onChange={(e) => setBulkPriceTarget(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl bg-[#0e1933] border border-white/15 px-3 py-2 text-white"
                    >
                      <option value="both">Hafta İçi + Hafta Sonu</option>
                      <option value="weekday">Sadece Hafta İçi</option>
                      <option value="weekend">Sadece Hafta Sonu</option>
                    </select>
                  </div>
                  <div className="lg:col-span-2">
                    <button
                      type="button"
                      disabled={roomMgmtBusy}
                      onClick={applyBulkPrices}
                      className="w-full min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:brightness-110 text-slate-950 font-extrabold text-xs shadow-lg disabled:opacity-50 active:scale-98"
                    >
                      {roomMgmtBusy ? '⏳ Güncelleniyor...' : `⚡ Seçili ${selectedRoomIdsForBulk.length} Odaya Uygula & Kaydet`}
                    </button>
                  </div>
                </div>
              </div>

              {/* Oda Kartları Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {rooms.map((rm) => {
                  const d = getDraft(rm);
                  const isSel = selectedRoomIdsForBulk.includes(rm.id);
                  const logo = getRoomLogo(rm.room_number);
                  const nyePreview = Math.round(Number(d.weekday_price || 0) * 1.2);
                  return (
                    <div
                      key={`rm-mgmt-${rm.id}`}
                      className={`rounded-3xl border p-4 space-y-3 text-xs transition shadow-lg ${
                        isSel
                          ? 'bg-[#1a2f5c]/95 border-amber-400/70 ring-1 ring-amber-400/40'
                          : 'bg-[#142344]/90 border-white/10'
                      }`}
                    >
                      {/* Kart Üstü: Seçim + Kapak Fotoğrafı */}
                      <div className="flex items-start gap-3">
                        <label className="flex items-center gap-2 cursor-pointer pt-1 shrink-0">
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={(e) => {
                              setSelectedRoomIdsForBulk((prev) =>
                                e.target.checked ? [...prev, rm.id] : prev.filter((id) => id !== rm.id)
                              );
                            }}
                            className="w-4 h-4 accent-amber-400 rounded"
                          />
                        </label>
                        <div className="w-20 h-20 rounded-2xl overflow-hidden border border-amber-400/40 bg-black/30 shrink-0 relative flex items-center justify-center">
                          {logo.cover ? (
                            <img src={logo.cover} alt={d.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-2xl">{logo.icon}</span>
                          )}
                          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono font-bold text-amber-300">
                            #{d.room_number}
                          </span>
                        </div>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="font-bold text-white text-sm truncate">{d.name || `Oda ${d.room_number}`}</div>
                          <div className="flex flex-wrap gap-1.5">
                            <label className="px-2.5 py-1 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/40 border border-indigo-400/40 text-indigo-200 font-bold text-[10px] cursor-pointer">
                              📷 Fotoğraf Seç
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => handleCoverUpload(rm.room_number, e.target.files?.[0])}
                              />
                            </label>
                            {roomCovers?.[Number(rm.room_number)] && (
                              <button
                                type="button"
                                onClick={() => resetCover(rm.room_number)}
                                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-gray-300 text-[10px]"
                              >
                                ↺ Varsayılan
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Düzenlenebilir Alanlar */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-gray-400 mb-0.5">Oda No</label>
                          <input
                            type="text"
                            value={d.room_number}
                            onChange={(e) => setDraftField(rm, 'room_number', e.target.value)}
                            className="w-full rounded-xl bg-black/30 border border-white/15 px-2.5 py-1.5 text-white font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-400 mb-0.5">Kapasite (Kişi) / m²</label>
                          <div className="flex gap-1.5">
                            <input
                              type="number"
                              value={d.capacity}
                              onChange={(e) => setDraftField(rm, 'capacity', e.target.value)}
                              className="w-1/2 rounded-xl bg-black/30 border border-white/15 px-2 py-1.5 text-white"
                              title="Kapasite"
                            />
                            <input
                              type="number"
                              value={d.area_m2}
                              onChange={(e) => setDraftField(rm, 'area_m2', e.target.value)}
                              className="w-1/2 rounded-xl bg-black/30 border border-white/15 px-2 py-1.5 text-white"
                              title="Alan m²"
                            />
                          </div>
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[10px] text-gray-400 mb-0.5">Oda Adı</label>
                          <input
                            type="text"
                            value={d.name}
                            onChange={(e) => setDraftField(rm, 'name', e.target.value)}
                            className="w-full rounded-xl bg-black/30 border border-white/15 px-2.5 py-1.5 text-white font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-400 mb-0.5">Hafta İçi (₺)</label>
                          <input
                            type="number"
                            value={d.weekday_price}
                            onChange={(e) => setDraftField(rm, 'weekday_price', e.target.value)}
                            className="w-full rounded-xl bg-black/30 border border-emerald-400/35 px-2.5 py-1.5 text-emerald-300 font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-400 mb-0.5">Hafta Sonu (₺)</label>
                          <input
                            type="number"
                            value={d.weekend_price}
                            onChange={(e) => setDraftField(rm, 'weekend_price', e.target.value)}
                            className="w-full rounded-xl bg-black/30 border border-amber-400/35 px-2.5 py-1.5 text-amber-300 font-bold"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px]">
                        <span className="text-rose-200 font-semibold">🎄 Yılbaşı (31 Ara): ₺{nyePreview.toLocaleString('tr-TR')}</span>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1 text-gray-300 cursor-pointer">
                            <input type="checkbox" checked={d.is_public} onChange={(e) => setDraftField(rm, 'is_public', e.target.checked)} className="accent-emerald-400" />
                            <span>Sitede Göster</span>
                          </label>
                          <label className="flex items-center gap-1 text-gray-300 cursor-pointer">
                            <input type="checkbox" checked={d.active} onChange={(e) => setDraftField(rm, 'active', e.target.checked)} className="accent-amber-400" />
                            <span>Aktif</span>
                          </label>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={roomMgmtBusy}
                        onClick={() => saveSingleRoom(rm)}
                        className="w-full min-h-[38px] py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow active:scale-98 disabled:opacity-50"
                      >
                        💾 Oda {d.room_number} Değişikliklerini Kaydet
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
        {/* TAB: OTEL Wİ-Fİ & BAĞLI CİHAZLAR */}
        {activeTab === 'wifi' && (isPatron || effectiveRole === 'technical') && (() => {
          const saveWifiList = (next) => {
            setWifiDevices(next);
            try { localStorage.setItem('modasuite_wifi_devices_v1', JSON.stringify(next.slice(0, 200))); } catch {}
          };
          const parseRouterDump = () => {
            const lines = wifiRawPaste.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (!lines.length) return;
            const parsed = lines.map((line, i) => {
              const ip = line.match(/\b((?:192\.168|10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}|\d{1,3}(?:\.\d{1,3}){3})\b/)?.[1] || '—';
              const mac = line.match(/\b([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/)?.[0]?.toUpperCase() || '—';
              const cleaned = line.replace(ip, '').replace(mac, '').replace(/[\t,;]+/g, ' ').trim();
              const model = /iphone/i.test(cleaned) ? 'Apple iPhone' : /samsung|galaxy/i.test(cleaned) ? 'Samsung' : /xiaomi|redmi|poco/i.test(cleaned) ? 'Xiaomi' : /macbook|mac/i.test(cleaned) ? 'Apple Mac' : /windows|desktop|laptop/i.test(cleaned) ? 'Windows PC' : 'Wi-Fi Cihazı';
              return {
                id: `wf-${Date.now()}-${i}`,
                name: cleaned || `Cihaz-${i + 1}`,
                model,
                guest_room: '—',
                ip,
                mac,
                source: 'Modem / DHCP Aktarımı',
                at: new Date().toISOString(),
              };
            });
            saveWifiList([...parsed, ...wifiDevices]);
            setWifiRawPaste('');
            setStatusMsg(`📶 ${parsed.length} Wi-Fi cihazı modem listesinden aktarıldı.`);
          };
          const loginDevices = (staffLogs || []).filter((l) => /GIRIS/i.test(l.action_type || '')).slice(0, 25);

          return (
            <div className="space-y-5 text-xs">
              <div className="rounded-3xl bg-[#182a50]/90 border border-sky-400/35 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif text-lg sm:text-xl font-bold text-white">📶 Otel Wi-Fi Ağı &amp; Bağlı Cihaz Takibi</h2>
                    <p className="text-[11px] text-gray-300">
                      Tarayıcı güvenlik kuralları gereği web sitesi yerel modemi doğrudan tarayamaz; bu ekranda <strong>Modem/Router DHCP listesini yapıştırarak</strong> cihazları oda/misafir ile eşleştirebilir ve <strong>panele giriş yapan tüm cihazların</strong> IP/model kayıtlarını görebilirsiniz.
                    </p>
                  </div>
                </div>

                {/* Otel Wi-Fi Bilgileri (Misafirle Paylaşım) */}
                <div className="rounded-2xl bg-black/35 border border-white/10 p-3 flex flex-wrap items-end gap-2">
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-0.5">Wi-Fi Adı (SSID)</label>
                    <input
                      value={wifiCreds.ssid}
                      onChange={(e) => {
                        const next = { ...wifiCreds, ssid: e.target.value };
                        setWifiCreds(next);
                        try { localStorage.setItem('modasuite_wifi_creds_v1', JSON.stringify(next)); } catch {}
                      }}
                      className="rounded-xl bg-[#0e1933] border border-white/15 px-3 py-1.5 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-gray-400 mb-0.5">Wi-Fi Şifresi</label>
                    <input
                      value={wifiCreds.pass}
                      onChange={(e) => {
                        const next = { ...wifiCreds, pass: e.target.value };
                        setWifiCreds(next);
                        try { localStorage.setItem('modasuite_wifi_creds_v1', JSON.stringify(next)); } catch {}
                      }}
                      className="rounded-xl bg-[#0e1933] border border-amber-400/35 px-3 py-1.5 text-amber-300 font-bold"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`Kadıköy Moda Suite Wi-Fi\nAğ Adı: ${wifiCreds.ssid}\nŞifre: ${wifiCreds.pass}`);
                      setStatusMsg('📶 Wi-Fi adı ve şifresi panoya kopyalandı!');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold"
                  >
                    📋 Wi-Fi Bilgisini Kopyala
                  </button>
                </div>
              </div>

              {/* Modem / DHCP Listesi İçe Aktar & Manuel Cihaz Ekle */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-3xl bg-[#142344]/90 border border-white/10 p-4 space-y-2.5">
                  <div className="font-bold text-amber-300 text-sm">📡 Modem / Router Bağlı Cihaz Listesini Yapıştır</div>
                  <textarea
                    rows={4}
                    value={wifiRawPaste}
                    onChange={(e) => setWifiRawPaste(e.target.value)}
                    placeholder="Modem arayüzündeki DHCP/Bağlı Cihazlar tablosunu kopyalayıp buraya yapıştırın (ör: iPhone-Ahmet 192.168.1.45 A4:83:E7:12:34:56)..."
                    className="w-full rounded-2xl bg-black/40 border border-white/15 p-3 text-white placeholder:text-gray-500"
                  />
                  <button type="button" onClick={parseRouterDump} className="w-full py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold">
                    ⚡ Listeyi Otomatik Ayrıştır &amp; Ekle
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!wifiManual.name.trim()) return;
                    saveWifiList([{ id: `wf-${Date.now()}`, ...wifiManual, source: 'Manuel Kayıt', at: new Date().toISOString() }, ...wifiDevices]);
                    setWifiManual({ name: '', model: '', guest_room: '', ip: '', mac: '' });
                    setStatusMsg('✅ Cihaz Wi-Fi listesine eklendi.');
                  }}
                  className="rounded-3xl bg-[#142344]/90 border border-white/10 p-4 space-y-2.5"
                >
                  <div className="font-bold text-emerald-300 text-sm">➕ Tek Cihaz / Misafir Eşleştir</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Cihaz / Sahibi (ör. Ahmet iPhone)" value={wifiManual.name} onChange={(e) => setWifiManual({ ...wifiManual, name: e.target.value })} className="rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-white" />
                    <input placeholder="Model (ör. iPhone 15 Pro)" value={wifiManual.model} onChange={(e) => setWifiManual({ ...wifiManual, model: e.target.value })} className="rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-white" />
                    <input placeholder="Oda / Misafir (ör. Oda 4)" value={wifiManual.guest_room} onChange={(e) => setWifiManual({ ...wifiManual, guest_room: e.target.value })} className="rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-white" />
                    <input placeholder="IP Adresi (192.168.1.x)" value={wifiManual.ip} onChange={(e) => setWifiManual({ ...wifiManual, ip: e.target.value })} className="rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-white font-mono" />
                    <input placeholder="MAC (AA:BB:CC:DD:EE:FF)" value={wifiManual.mac} onChange={(e) => setWifiManual({ ...wifiManual, mac: e.target.value })} className="col-span-2 rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-white font-mono" />
                  </div>
                  <button type="submit" className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold">
                    ➕ Cihazı Kaydet
                  </button>
                </form>
              </div>

              {/* Kayıtlı Wi-Fi Cihazları Listesi */}
              <div className="rounded-3xl bg-[#142344]/90 border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-white text-sm">📱 Ağdaki Cihazlar ({wifiDevices.length})</div>
                  {wifiDevices.length > 0 && (
                    <button type="button" onClick={() => saveWifiList([])} className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[11px] font-bold">
                      Listeyi Temizle
                    </button>
                  )}
                </div>
                {wifiDevices.length === 0 ? (
                  <div className="rounded-2xl bg-black/25 border border-white/10 p-4 text-center text-gray-400">
                    Henüz Wi-Fi cihazı eklenmemiş. Yukarıdan modem listenizi yapıştırabilir veya manuel ekleyebilirsiniz.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {wifiDevices.map((d) => (
                      <div key={d.id} className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-white">{d.name} <span className="text-amber-300 font-normal">({d.model})</span></div>
                          <div className="text-[11px] text-gray-300 font-mono">
                            Oda/Kişi: <strong className="text-emerald-300">{d.guest_room || '—'}</strong> • IP: {d.ip} • MAC: {d.mac}
                          </div>
                        </div>
                        <button type="button" onClick={() => saveWifiList(wifiDevices.filter((x) => x.id !== d.id))} className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                          Sil
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sisteme Giriş Yapan Personel / Yönetici Cihazları (Canlı IP & Model) */}
              <div className="rounded-3xl bg-[#142344]/90 border border-white/10 p-4 space-y-2.5">
                <div className="font-bold text-sky-300 text-sm">🔐 Panele Giriş Yapan Cihazlar (Canlı IP, Konum &amp; Model)</div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {loginDevices.map((lg) => (
                    <div key={`lgn-${lg.id}`} className="rounded-xl bg-white/[0.04] border border-white/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-white">{lg.staff_name || lg.staff_code} <span className="text-sky-300 text-[10px]">({lg.target_ref || lg.action_type})</span></div>
                        <div className="text-[11px] text-gray-300 break-all">{lg.details}</div>
                      </div>
                      <span className="text-[10px] text-gray-400 font-mono shrink-0">{new Date(lg.created_at).toLocaleString('tr-TR')}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </main>

      {/* DETAYLI ODA İÇERİK MODALI */}
      {selectedRoomModal && (() => {
        const rm = rooms.find((x) => x.id === selectedRoomModal);
        const todayActiveRes = reservations.find((r) => r.room_id === selectedRoomModal && isResActiveNow(r));
        const todayIncomingRes = reservations.find((r) => r.room_id === selectedRoomModal && r.status === 'confirmed' && r.check_in === todayStr);
        const focusedRes = focusedResId ? reservations.find((r) => r.id === focusedResId && r.status !== 'cancelled') : null;
        const activeRes = focusedRes || todayActiveRes || todayIncomingRes;
        const upcomingRes = reservations.filter((r) => r.room_id === selectedRoomModal && r.status !== 'cancelled' && r.check_in > todayStr && r.id !== focusedRes?.id).slice(0, 8);
        const sym = activeRes ? currencySymbol(activeRes.currency) : '₺';
        const nights = activeRes ? Math.max(1, Math.round((new Date(activeRes.check_out) - new Date(activeRes.check_in)) / 86400000)) : 1;
        return (
          <div
            onClick={(e) => { if (e.target === e.currentTarget) { setSelectedRoomModal(null); setFocusedResId(null); } }}
            className="fixed inset-0 z-50 bg-[#0b1326]/75 backdrop-blur-md flex items-end sm:items-center justify-center p-1.5 sm:p-4"
          >
            <div ref={roomModalBodyRef} className="max-w-4xl w-full rounded-3xl bg-gradient-to-br from-[#1b305c] to-[#142344] border border-amber-400/35 p-3.5 sm:p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto overflow-x-hidden break-words shadow-2xl">
              {/* Üst Başlık & Temizlik / Operasyon */}
              <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">DETAYLI ODA İÇERİK KUTUSU</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${rm?.housekeeping_status === 'clean' ? 'bg-emerald-500/20 text-emerald-300' : rm?.housekeeping_status === 'dirty' ? 'bg-purple-500/20 text-purple-300' : 'bg-amber-500/20 text-amber-300'}`}>
                      {rm?.housekeeping_status === 'clean' ? '✨ Temiz' : rm?.housekeeping_status === 'dirty' ? '🧹 Temizlik Bekliyor' : '🔧 Bakımda'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    {renderRoomThumb(rm?.room_number || selectedRoomModal, 'w-12 h-12')}
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white">
                      {rm?.name || `Oda ${selectedRoomModal}`} <span className="text-sm font-sans font-normal text-gray-400">• {rm?.capacity || 2} Kişilik • ₺{getNightlyPriceForDate(rm, todayStr).toLocaleString('tr-TR')}/gece</span>
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <button type="button" onClick={() => updateHkStatus(rm.id, 'clean')} className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold">✨ Temiz</button>
                    <button type="button" onClick={() => updateHkStatus(rm.id, 'dirty')} className="px-2.5 py-1 rounded-lg bg-fuchsia-500/20 hover:bg-fuchsia-500/30 text-fuchsia-200 font-semibold">🧹 Kirli</button>
                    <button type="button" onClick={() => updateHkStatus(rm.id, 'maintenance')} className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold">🔧 Bakım</button>
                    {(activeRes || rm?.housekeeping_status !== 'clean') && (
                      <button
                        type="button"
                        onClick={() => vacateRoomToAvailable(rm, activeRes)}
                        className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold shadow-md shadow-emerald-500/20"
                      >
                        🟢 Odayı Müsaite Al (Boş)
                      </button>
                    )}
                  </div>
                </div>
                <button type="button" onClick={() => { setEditingGuestId(null); setFocusedResId(null); setRoomPriceEdit({ open: false, total: '', currency: 'TRY', notes: '' }); setSelectedRoomModal(null); }} className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0 transition" aria-label="Kapat">✕</button>
              </div>

              {focusedRes && (
                <div className="rounded-2xl bg-amber-400/15 border border-amber-400/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-amber-200">📅 Seçili Yaklaşan Rezervasyon Detayı: {focusedRes.reservation_code} ({focusedRes.check_in} → {focusedRes.check_out})</span>
                  <button type="button" onClick={() => setFocusedResId(null)} className="px-3 py-1 rounded-lg bg-amber-400 text-black font-bold">
                    ← Bugüne / Oda Özeti'ne Dön
                  </button>
                </div>
              )}

              {activeRes ? (
                <div className="space-y-4">
                  {/* Rezervasyon Özeti & Hızlı Check-in / Check-out */}
                  <div className="rounded-2xl bg-black/45 border border-white/10 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-emerald-300 font-mono">{activeRes.reservation_code}</span>
                        <span className="px-2 py-0.5 rounded bg-white/10 text-amber-200 font-semibold uppercase">{activeRes.channel === 'phone' ? 'Rezervasyon Hattı' : activeRes.channel}</span>
                        <span className={`px-2 py-0.5 rounded font-semibold ${activeRes.status === 'blocked' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                          {activeRes.status === 'blocked' ? '🔒 Satışa Kapalı (Blokaj)' : activeRes.status === 'checked_in' ? 'Giriş Yapıldı' : activeRes.status === 'checked_out' ? 'Çıkış Yapıldı' : 'Onaylı'}
                        </span>
                      </div>
                      <span className="text-amber-300 font-bold">{activeRes.check_in} → {activeRes.check_out} ({nights} Gece • {activeRes.guest_count} Kişi)</span>
                    </div>
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-gray-200 text-xs min-w-0 flex-1">
                          <span className="text-amber-300 font-semibold mr-1.5">📝 Oda Notu:</span>
                          {activeRes.notes || activeRes.raw_excel_text ? (
                            <span>{activeRes.notes || activeRes.raw_excel_text}</span>
                          ) : (
                            <span className="text-gray-400 italic">Henüz not eklenmedi</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const isOpenForThis = roomNoteEdit.open && roomNoteEdit.resId === activeRes.id;
                            setRoomNoteEdit(
                              isOpenForThis
                                ? { resId: null, open: false, text: '' }
                                : { resId: activeRes.id, open: true, text: activeRes.notes || activeRes.raw_excel_text || '' }
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/35 text-amber-200 font-bold text-[11px] shrink-0"
                        >
                          {roomNoteEdit.open && roomNoteEdit.resId === activeRes.id ? '✕ Kapat' : '✏️ Notu Düzenle / Ekle'}
                        </button>
                      </div>
                      {roomNoteEdit.open && roomNoteEdit.resId === activeRes.id && (
                        <div className="space-y-2 pt-2 border-t border-white/10">
                          <textarea
                            rows={2}
                            value={roomNoteEdit.text}
                            onChange={(e) => setRoomNoteEdit((prev) => ({ ...prev, text: e.target.value }))}
                            placeholder="Oda notu, özel istek, geç çıkış / erken giriş saati vb. yazın..."
                            className="w-full rounded-xl bg-black/45 border border-amber-400/35 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                          />
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="text-gray-400">Hızlı Etiket (tıkla ekle/kaldır):</span>
                            {[
                              { tag: '⏱️ Kısa / Saatlik Konaklama', label: '⏱️ Kısa / Saatlik', rx: /⏱️?\s*Kısa\s*\/?\s*Saatlik(?:\s*Konaklama)?/gi },
                              { tag: '🌙 Geç Çıkış', label: '🌙 Geç Çıkış', rx: /🌙?\s*Geç\s*Çıkış/gi },
                              { tag: '🌅 Erken Giriş', label: '🌅 Erken Giriş', rx: /🌅?\s*Erken\s*Giriş/gi },
                              { tag: '⭐ VIP Misafir', label: '⭐ VIP', rx: /⭐?\s*VIP(?:\s*Misafir)?/gi },
                              { tag: '🔇 Sessiz Oda', label: '🔇 Sessiz Oda', rx: /🔇?\s*Sessiz\s*Oda/gi },
                              { tag: '🛏️ Ekstra Yastık', label: '🛏️ Ekstra Yastık', rx: /🛏️?\s*Ekstra\s*Yastık/gi },
                            ].map((chip) => {
                              const isActive = chip.rx.test(roomNoteEdit.text || '');
                              return (
                                <button
                                  key={chip.label}
                                  type="button"
                                  onClick={() => setRoomNoteEdit((prev) => ({ ...prev, text: toggleNoteTag(prev.text, chip.tag, chip.rx) }))}
                                  className={`px-2 py-0.5 rounded-full border font-semibold transition ${isActive ? 'bg-purple-500/35 border-purple-400 text-purple-100' : 'bg-white/5 border-white/15 text-gray-300 hover:bg-white/10'}`}
                                >
                                  {isActive ? `✓ ${chip.label}` : chip.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setRoomNoteEdit({ resId: null, open: false, text: '' })}
                              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 font-semibold text-[11px]"
                            >
                              Vazgeç
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const nextNotes = String(roomNoteEdit.text || '').trim();
                                setReservations((prev) => prev.map((row) => (row.id === activeRes.id ? { ...row, notes: nextNotes } : row)));
                                setRoomNoteEdit({ resId: null, open: false, text: '' });
                                setStatusMsg(`Oda ${rm?.room_number} notu güncellendi.`);
                                const pRes = await portalExec('update_res_details', { reservation_id: activeRes.id, notes: nextNotes });
                                if (!pRes) {
                                  await supabase.from('reservations').update({ notes: nextNotes }).eq('id', activeRes.id);
                                  await recordStaffAction('NOT_GUNCELLE', activeRes.reservation_code, nextNotes || '(Not temizlendi)');
                                }
                                void loadAll();
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-[11px]"
                            >
                              💾 Notu Kaydet
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {activeRes.status === 'blocked' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await supabase.from('reservations').update({ status: 'cancelled' }).eq('id', activeRes.id);
                            await recordStaffAction('BLOKAJ_KALDIR', activeRes.reservation_code, `Oda ${rm?.room_number} satışa açıldı`);
                            setStatusMsg(`Oda ${rm?.room_number} blokajı kaldırıldı ve tekrar satışa açıldı!`);
                            loadAll();
                          }}
                          className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold shadow"
                        >
                          🔓 Blokajı Kaldır &amp; Satışa Aç
                        </button>
                      ) : (
                        <>
                          {activeRes.status !== 'checked_in' ? (
                            <button type="button" onClick={() => updateReservationStatus(activeRes, 'checked_in')} className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold">🏨 Odaya Giriş Ver</button>
                          ) : (
                            <button type="button" onClick={() => updateReservationStatus(activeRes, 'confirmed')} className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-bold">↩️ Girişi Geri Al (Rezerve)</button>
                          )}
                          {activeRes.status !== 'checked_out' && (
                            <>
                              <button type="button" onClick={() => updateReservationStatus(activeRes, 'checked_out')} className="px-3 py-1.5 rounded-lg bg-orange-400 text-black font-bold">🚪 Çıkış Yap (Temizliğe Al)</button>
                              <button type="button" onClick={() => vacateRoomToAvailable(rm, activeRes)} className="px-3 py-1.5 rounded-lg bg-emerald-400 text-slate-950 font-extrabold">🟢 Odayı Müsaite Al (Boş)</button>
                              <button
                                type="button"
                                onClick={() => quickFixReservation(activeRes, { status: 'no_show' }, `Oda ${rm?.room_number} askıya alındı (Gelmedi)`)}
                                className="px-3 py-1.5 rounded-lg bg-purple-500/25 hover:bg-purple-500/40 border border-purple-400/40 text-purple-200 font-bold"
                              >
                                👻 Askıya Al
                              </button>
                            </>
                          )}
                          {activeRes.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={() => setConfirmAction({
                                title: `❌ Rezervasyonu İptal Et (${activeRes.reservation_code})`,
                                message: `Oda ${rm?.room_number} (${activeRes.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(', ') || activeRes.reservation_code}) kaydını kalıcı olarak İPTAL etmek istiyor musunuz?`,
                                confirmLabel: 'Evet, Rezervasyonu İptal Et',
                                tone: 'rose',
                                onConfirm: async () => {
                                  await quickFixReservation(activeRes, { status: 'cancelled' }, `Oda ${rm?.room_number} rezervasyonu iptal edildi`);
                                  setSelectedRoomModal(null);
                                },
                              })}
                              className="px-3 py-1.5 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-rose-200 font-extrabold"
                            >
                              ❌ Rezervasyon İptal
                            </button>
                          )}
                          {activeRes.status !== 'cancelled' && activeRes.status !== 'checked_out' && (() => {
                            const freeMoveTargets = getFreeRoomsForRange(activeRes.check_in, activeRes.check_out, activeRes.id).filter((x) => Number(x.id) !== Number(activeRes.room_id));
                            return (
                              <select
                                value=""
                                onChange={(e) => {
                                  const tRm = rooms.find((x) => Number(x.id) === Number(e.target.value));
                                  if (tRm) moveReservationSafely(activeRes, tRm);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-indigo-500/25 hover:bg-indigo-500/35 border border-indigo-400/45 text-indigo-100 font-bold text-xs cursor-pointer"
                                title="Bu kaydı tarihlerinde boş olan başka bir odaya taşı"
                              >
                                <option value="" className="bg-[#0e1933]">🔀 Odayı Taşı ({freeMoveTargets.length} boş)</option>
                                {freeMoveTargets.map((tRm) => (
                                  <option key={`mv-${tRm.id}`} value={tRm.id} className="bg-[#0e1933]">
                                    → Oda {tRm.room_number} ({tRm.capacity} Kişi • {tRm.housekeeping_status === 'clean' ? 'Temiz' : 'Temizlikte'})
                                  </option>
                                ))}
                              </select>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => setRoomPriceEdit({
                              open: !roomPriceEdit.open,
                              total: String(activeRes.guest_paid_total || 0),
                              extras: String(activeRes.folio_extras_total || 0),
                              paid: String(activeRes.paid_amount || 0),
                              currency: activeRes.currency || 'TRY',
                              channel: activeRes.channel || 'direct',
                              payment_collector: activeRes.payment_collector || 'hotel_cash',
                              check_in: activeRes.check_in || todayStr,
                              check_out: activeRes.check_out || todayStr,
                              check_in_time: activeRes.check_in_time || '13:00',
                              check_out_time: activeRes.check_out_time || '11:00',
                              notes: activeRes.notes || '',
                              booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '',
                            })}
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold"
                          >
                            ✏️ Fiyat / Kanal / Ödeme / Tarih Düzenle
                          </button>
                          {(() => {
                            const rGuests = activeRes.reservation_guests || [];
                            const guestsWithPhone = rGuests.filter((g) => (g.phone || '').replace(/\D/g, '').length >= 10);
                            const targets = guestsWithPhone.length > 0 ? guestsWithPhone : [rGuests[0] || {}];
                            return (
                              <>
                                {targets.map((tg, idx) => {
                                  const gPhone = (tg.phone || '').replace(/\D/g, '');
                                  const gName = tg.full_name || '';
                                  const gNat = tg.nationality || '';
                                  const autoLang = detectGuestLanguage({ phone: gPhone, nationality: gNat });
                                  const msgAuto = buildWelcomeUpsellMessage({ guestName: gName, roomNumber: rm?.room_number, lang: autoLang });
                                  const msgBreakfast = buildMorningBreakfastMessage({ guestName: gName, roomNumber: rm?.room_number, lang: autoLang });
                                  const msgEvening = buildEveningGardenMessage({ guestName: gName, roomNumber: rm?.room_number, lang: autoLang });
                                  const waTarget = gPhone || '905350209063';
                                  const shortName = targets.length > 1 ? ` (${(gName || '').split(' ')[0]})` : '';
                                  return (
                                    <React.Fragment key={`wa-up-${tg.id || idx}`}>
                                      <a
                                        href={`https://wa.me/${waTarget}?text=${encodeURIComponent(msgAuto)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-200 font-semibold"
                                      >
                                        ✨ Hoş Geldin{shortName} ({autoLang.toUpperCase()})
                                      </a>
                                      <a
                                        href={`https://wa.me/${waTarget}?text=${encodeURIComponent(msgBreakfast)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-2.5 py-1.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/35 text-amber-200 font-semibold"
                                        title="09:30 Kahvaltı Hatırlatma (Kişi başı ₺400)"
                                      >
                                        🥐 Kahvaltı{shortName}
                                      </a>
                                      <a
                                        href={`https://wa.me/${waTarget}?text=${encodeURIComponent(msgEvening)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-2.5 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/30 border border-teal-400/35 text-teal-200 font-semibold"
                                        title="18:00 Arka Bahçe Çay/Kahve & Akşam Yemeği Daveti"
                                      >
                                        🌿 Akşam Bahçe{shortName}
                                      </a>
                                    </React.Fragment>
                                  );
                                })}
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const tg = targets[0] || {};
                                    const gPhone = (tg.phone || '').replace(/\D/g, '');
                                    const autoLang = detectGuestLanguage({ phone: gPhone, nationality: tg.nationality || '' });
                                    const msgAuto = buildWelcomeUpsellMessage({ guestName: tg.full_name || '', roomNumber: rm?.room_number, lang: autoLang });
                                    try { await navigator.clipboard.writeText(msgAuto); } catch {}
                                    setStatusMsg(`Hoş Geldin & Ek Satış (${autoLang.toUpperCase()}) mesajı panoya kopyalandı!`);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold"
                                >
                                  📋 Mesajı Kopyala
                                </button>
                              </>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => exportKbsCsv((activeRes.reservation_guests || []).map((g) => ({ ...g, reservations: { ...activeRes, rooms: rm } })), `oda-${rm?.room_number}`)}
                            className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 font-semibold"
                          >
                            📥 Oda KBS Excel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const rGuests = activeRes.reservation_guests || [];
                              const headers = ['Oda', 'Rezervasyon Kodu', 'Giriş', 'Çıkış', 'Kanal', 'Toplam', 'Alınan', 'Kalan', 'Ad Soyad', 'Belge Tipi', 'TC/Pasaport No', 'Uyruk', 'Doğum Tarihi', 'Telefon', 'Plaka'];
                              const rows = (rGuests.length > 0 ? rGuests : [{}]).map((g) => [
                                rm?.name || `Oda ${rm?.room_number}`,
                                activeRes.reservation_code,
                                activeRes.check_in,
                                activeRes.check_out,
                                activeRes.channel,
                                `${sym}${activeRes.guest_paid_total}`,
                                `${sym}${activeRes.paid_amount}`,
                                `${sym}${activeRes.remaining_balance}`,
                                g.full_name || activeRes.raw_excel_text || '—',
                                g.id_type || '—',
                                g.id_number || '—',
                                g.nationality || '—',
                                g.birth_date || '—',
                                g.phone || '—',
                                g.vehicle_plate || '—',
                              ]);
                              downloadCsv(`oda-${rm?.room_number}-detay-${activeRes.check_in}.csv`, headers, rows);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/35 text-emerald-200 font-semibold"
                          >
                            📊 Oda Excel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const rGuests = activeRes.reservation_guests || [];
                              const guestRowsHtml = rGuests.map((g) => `<tr><td>${g.full_name}</td><td>${g.id_type || ''} ${g.id_number || '—'}</td><td>${g.nationality || ''}</td><td>${g.birth_date || '—'}</td><td>${g.gender || ''}</td><td>${g.phone || '—'}</td><td>${g.vehicle_plate || '—'}</td></tr>`).join('');
                              printHtmlReport(
                                `${rm?.name || `Oda ${rm?.room_number}`} Konaklama & Müşteri Fişi`,
                                `${activeRes.reservation_code} • ${activeRes.check_in} → ${activeRes.check_out}`,
                                `<div class="grid">
                                  <div class="stat"><span>Kanal</span><strong>${(activeRes.channel || '').toUpperCase()}</strong></div>
                                  <div class="stat"><span>Toplam Tutar</span><strong>${sym}${activeRes.guest_paid_total}</strong></div>
                                  <div class="stat"><span>Alınan</span><strong>${sym}${activeRes.paid_amount}</strong></div>
                                  <div class="stat"><span>Kalan Bakiye</span><strong>${sym}${activeRes.remaining_balance}</strong></div>
                                </div>
                                ${activeRes.notes ? `<div class="box"><strong>Notlar:</strong> ${activeRes.raw_excel_text || activeRes.notes}</div>` : ''}
                                <table><thead><tr><th>Ad Soyad</th><th>TC / Pasaport No</th><th>Uyruk</th><th>Doğum</th><th>Cinsiyet</th><th>Telefon</th><th>Plaka</th></tr></thead><tbody>${guestRowsHtml || '<tr><td colspan="7">Kayıtlı misafir detayı yok</td></tr>'}</tbody></table>`
                              );
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-semibold"
                          >
                            🖨️ Oda Fişi / PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({
                              title: `👻 Gelmedi / Askıya Al — Oda ${rm?.room_number}`,
                              message: `${activeRes.reservation_code} rezervasyonunu "Misafir Gelmedi (Askıya Al)" olarak işaretlemek istiyor musunuz?`,
                              details: `${activeRes.check_in} → ${activeRes.check_out} • Oda takvimde boşa düşer, ancak misafir sonradan gelirse "Askıdan Geri Al" ile tek tıkla tekrar odaya alabilirsiniz.`,
                              confirmLabel: '👻 Evet, Gelmedi / Askıya Al',
                              tone: 'amber',
                              onConfirm: async () => {
                                const pb = { ...(activeRes.payment_breakdown || {}), is_no_show: true, cancel_reason: 'Misafir Gelmedi (Askıya Alındı)' };
                                await supabase.from('reservations').update({ status: 'no_show', payment_breakdown: pb, notes: `${activeRes.notes || ''} | [ASKIYA ALINDI - GELMEDİ]`.trim() }).eq('id', activeRes.id);
                                await recordStaffAction('ASKIYA_AL', activeRes.reservation_code, 'Misafir gelmedi (Askıya alındı)');
                                setStatusMsg(`${activeRes.reservation_code} "Gelmedi / Askıya Alındı" olarak işaretlendi.`);
                                await loadAll();
                              },
                            })}
                            className="px-3 py-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/35 text-purple-200 font-semibold"
                          >
                            👻 Gelmedi / Askıya Al
                          </button>
                          {isPatron && (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = window.prompt('İptal sebebi (isteğe bağlı):', activeRes.payment_breakdown?.cancel_reason || 'Misafir talebi') || 'Belirtilmedi';
                              setConfirmAction({
                                title: `Rezervasyon İptal Onayı (Oda ${rm?.room_number})`,
                                message: `${activeRes.reservation_code} kodlu rezervasyonu iptal etmek istediğinize emin misiniz?`,
                                details: `Sebep: ${reason} • ${fmtDateTR(activeRes.check_in)} → ${fmtDateTR(activeRes.check_out)}`,
                                confirmLabel: 'Evet, Rezervasyonu İptal Et',
                                tone: 'rose',
                                onConfirm: async () => {
                                  const pb = { ...(activeRes.payment_breakdown || {}), cancel_reason: reason };
                                  await supabase.from('reservations').update({ payment_breakdown: pb }).eq('id', activeRes.id);
                                  await updateReservationStatus(activeRes, 'cancelled');
                                },
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-rose-200 font-semibold"
                          >
                            ❌ İptal Et
                          </button>
                          )}
                        </>
                      )}
                    </div>

                    {roomPriceEdit.open && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const nextTotal = Number(roomPriceEdit.total) || 0;
                          const nextExtras = roomPriceEdit.extras !== undefined && roomPriceEdit.extras !== '' ? (Number(roomPriceEdit.extras) || 0) : Number(activeRes.folio_extras_total || 0);
                          const nextPaid = roomPriceEdit.paid !== undefined && roomPriceEdit.paid !== '' ? (Number(roomPriceEdit.paid) || 0) : Number(activeRes.paid_amount || 0);
                          const nextPb = { ...(activeRes.payment_breakdown || {}), booking_date: roomPriceEdit.booking_date || null };
                          const nextChannel = roomPriceEdit.channel || activeRes.channel || 'direct';
                          const nextCollector = roomPriceEdit.payment_collector || activeRes.payment_collector || 'hotel_cash';
                          const nextCi = roomPriceEdit.check_in || activeRes.check_in;
                          const nextCo = roomPriceEdit.check_out || activeRes.check_out;
                          const nextCiT = roomPriceEdit.check_in_time || activeRes.check_in_time || '13:00';
                          const nextCoT = roomPriceEdit.check_out_time || activeRes.check_out_time || '11:00';
                          const pRes = await portalExec('update_res_details', {
                            reservation_id: activeRes.id,
                            guest_paid_total: nextTotal,
                            folio_extras_total: nextExtras,
                            paid_amount: nextPaid,
                            currency: roomPriceEdit.currency,
                            channel: nextChannel,
                            payment_collector: nextCollector,
                            check_in: nextCi,
                            check_out: nextCo,
                            check_in_time: nextCiT,
                            check_out_time: nextCoT,
                            notes: roomPriceEdit.notes,
                            payment_breakdown: nextPb,
                          });
                          if (pRes) {
                            if (pRes.error) { setStatusMsg(`Güncelleme hatası: ${pRes.error.message}`); return; }
                          } else {
                            const { error } = await supabase.from('reservations').update({
                              guest_paid_total: nextTotal,
                              folio_extras_total: nextExtras,
                              paid_amount: nextPaid,
                              payment_status: nextPaid >= (nextTotal + nextExtras) && (nextTotal + nextExtras) > 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid',
                              currency: roomPriceEdit.currency,
                              channel: nextChannel,
                              payment_collector: nextCollector,
                              check_in: nextCi,
                              check_out: nextCo,
                              check_in_time: nextCiT,
                              check_out_time: nextCoT,
                              notes: roomPriceEdit.notes,
                              payment_breakdown: nextPb,
                            }).eq('id', activeRes.id);
                            if (error) { setStatusMsg(`Güncelleme hatası: ${error.message}`); return; }
                            await recordStaffAction('REZERVASYON_DUZENLE', activeRes.reservation_code, `${nextChannel} • ${nextCollector} • ${roomPriceEdit.currency} ${nextTotal}`);
                          }
                          const prevPaid = Number(activeRes.paid_amount || 0);
                          const deltaPaid = nextPaid - prevPaid;
                          if (deltaPaid > 0 && ['hotel_cash', 'hotel_pos', 'hotel_iban', 'hotel_iban_gulex', 'hotel_iban_nurcan'].includes(nextCollector)) {
                            const mLabel = collectorToLedgerMethod(nextCollector);
                            const curCode = roomPriceEdit.currency || activeRes.currency || 'TRY';
                            const ledPayload = {
                              entry_date: roomPriceEdit.booking_date || todayStr,
                              entry_type: 'gelir',
                              category: 'konaklama',
                              payment_method: `${mLabel} [${curCode}]`,
                              amount: deltaPaid,
                              description: `Oda ${rm?.room_number || activeRes.room_id} Konaklama Tahsilatı (${activeRes.reservation_code})`,
                            };
                            const lRes = await portalExec('ledger_add', ledPayload);
                            if (!lRes) await supabase.from('finance_ledger').insert(ledPayload);
                          }
                          setRoomPriceEdit({ open: false, total: '', extras: '', paid: '', currency: 'TRY', notes: '', booking_date: '' });
                          setStatusMsg(deltaPaid > 0 ? `Rezervasyon güncellendi ve ${currencySymbol(roomPriceEdit.currency)}${deltaPaid.toLocaleString('tr-TR')} kasaya işlendi.` : 'Rezervasyon kanal, ödeme yöntemi, tarih, tutar ve not bilgileri güncellendi.');
                          loadAll();
                        }}
                        className="space-y-2 pt-2 border-t border-white/10"
                      >
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                          <label className="space-y-0.5"><span className="text-[10px] text-amber-300">Kanal / Kaynak</span>
                            <select value={roomPriceEdit.channel || activeRes.channel || 'direct'} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, channel: e.target.value })} className="w-full rounded-lg bg-[#101c36] border border-amber-400/35 px-2 py-1.5 text-white font-semibold">
                              <option value="direct">Otel Müşterisi</option>
                              <option value="phone">Tel / Arama</option>
                              <option value="whatsapp">WhatsApp</option>
                              <option value="walk_in">Elden / Walk-in</option>
                              <option value="airbnb">Airbnb</option>
                              <option value="expedia">Expedia</option>
                              <option value="booking">Booking.com</option>
                              <option value="corporate">Kurumsal / VIP</option>
                            </select>
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-emerald-300">Ödeme Yöntemi</span>
                            <select value={roomPriceEdit.payment_collector || activeRes.payment_collector || 'hotel_cash'} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, payment_collector: e.target.value })} className="w-full rounded-lg bg-[#101c36] border border-emerald-400/35 px-2 py-1.5 text-white font-semibold">
                              <option value="hotel_cash">Nakit</option>
                              <option value="hotel_pos">POS / Kart</option>
                              <option value="hotel_iban_gulex">🏢 Şirket IBAN</option><option value="hotel_iban_nurcan">👤 Şahıs IBAN</option>
                              <option value="airbnb_payout">Airbnb</option>
                              <option value="expedia_payout">Expedia</option>
                              <option value="booking_payout">Booking</option>
                            </select>
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Giriş Tarihi</span>
                            <input type="date" value={roomPriceEdit.check_in ?? activeRes.check_in ?? ''} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, check_in: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Çıkış Tarihi</span>
                            <input type="date" value={roomPriceEdit.check_out ?? activeRes.check_out ?? ''} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, check_out: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Giriş Saati</span>
                            <input value={roomPriceEdit.check_in_time ?? activeRes.check_in_time ?? '13:00'} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, check_in_time: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" placeholder="13:00" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Çıkış Saati</span>
                            <input value={roomPriceEdit.check_out_time ?? activeRes.check_out_time ?? '11:00'} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, check_out_time: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" placeholder="11:00" />
                          </label>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Döviz</span>
                            <select value={roomPriceEdit.currency} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, currency: e.target.value })} className="w-full rounded-lg bg-[#101c36] border border-white/15 px-2 py-1.5 text-amber-300 font-bold">
                              <option value="TRY">₺ TRY</option><option value="EUR">€ EUR</option><option value="USD">$ USD</option>
                            </select>
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-gray-400">Konaklama</span>
                            <input type="number" step="0.01" placeholder="Konaklama" value={roomPriceEdit.total} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, total: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-amber-300">Ekstra / Bahçe</span>
                            <input type="number" step="0.01" placeholder="Ekstra" value={roomPriceEdit.extras ?? ''} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, extras: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-amber-400/35 px-2 py-1.5 text-amber-200 font-bold" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-emerald-300">Alınan (Ödenen)</span>
                            <input type="number" step="0.01" placeholder="Alınan" value={roomPriceEdit.paid ?? ''} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, paid: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-emerald-400/30 px-2 py-1.5 text-emerald-200 font-bold" />
                          </label>
                          <label className="space-y-0.5"><span className="text-[10px] text-sky-300">Booking Tarihi</span>
                            <input type="date" value={roomPriceEdit.booking_date ?? ''} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, booking_date: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-sky-400/35 px-2 py-1.5 text-sky-200 font-semibold" />
                          </label>
                          <label className="space-y-0.5 col-span-2 sm:col-span-1"><span className="text-[10px] text-gray-400">Oda Notu</span>
                            <input placeholder="Oda Notu" value={roomPriceEdit.notes} onChange={(e) => setRoomPriceEdit({ ...roomPriceEdit, notes: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" />
                          </label>
                          <div className="flex items-end col-span-2 sm:col-span-1">
                            <button type="submit" className="w-full rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-bold py-1.5">Kaydet ✓</button>
                          </div>
                        </div>
                      </form>
                    )}

                    {/* 4'lü Finansal Kart (Tıklanabilir Hızlı Düzenleme) */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => setRoomPriceEdit({ open: true, total: String(activeRes.guest_paid_total || 0), extras: String(activeRes.folio_extras_total || 0), paid: String(activeRes.paid_amount || 0), currency: activeRes.currency || 'TRY', notes: activeRes.notes || '', booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '' })}
                        className="rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 p-2.5 text-left transition"
                        title="Konaklama tutarını hızlı düzenle"
                      >
                        <div className="text-[10px] text-gray-400 flex justify-between"><span>Konaklama Tutarı</span><span className="text-amber-300">✏️</span></div>
                        <div className="text-sm font-bold text-white">{sym}{Number(activeRes.guest_paid_total || 0).toLocaleString('tr-TR')}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomPriceEdit({ open: true, total: String(activeRes.guest_paid_total || 0), extras: String(activeRes.folio_extras_total || 0), paid: String(activeRes.paid_amount || 0), currency: activeRes.currency || 'TRY', notes: activeRes.notes || '', booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '' })}
                        className="rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-amber-400/20 p-2.5 text-left transition"
                        title="Ekstra / Bahçe tutarını hızlı düzenle veya sıfırla"
                      >
                        <div className="text-[10px] text-gray-400 flex justify-between"><span>Ekstra / Bahçe</span><span className="text-amber-300">✏️</span></div>
                        <div className="text-sm font-bold text-amber-300">₺{Number(activeRes.folio_extras_total || 0).toLocaleString('tr-TR')}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomPriceEdit({ open: true, total: String(activeRes.guest_paid_total || 0), extras: String(activeRes.folio_extras_total || 0), paid: String(activeRes.paid_amount || 0), currency: activeRes.currency || 'TRY', notes: activeRes.notes || '', booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '' })}
                        className="rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/20 p-2.5 text-left transition"
                        title="Alınan ödemeyi hızlı düzenle"
                      >
                        <div className="text-[10px] text-emerald-300 flex justify-between"><span>Alınan (Ödenen)</span><span>✏️</span></div>
                        <div className="text-sm font-bold text-emerald-300">{sym}{Number(activeRes.paid_amount || 0).toLocaleString('tr-TR')}</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoomPriceEdit({ open: true, total: String(activeRes.guest_paid_total || 0), extras: String(activeRes.folio_extras_total || 0), paid: String(activeRes.paid_amount || 0), currency: activeRes.currency || 'TRY', notes: activeRes.notes || '', booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '' })}
                        className="rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 p-2.5 text-left transition"
                        title="Tutarları düzenleyip kalan bakiyeyi güncelle"
                      >
                        <div className="text-[10px] text-rose-300 flex justify-between"><span>Kalan Bakiye</span><span>✏️</span></div>
                        <div className="text-sm font-bold text-rose-300">
                          {sym}{Number(activeRes.remaining_balance || 0).toLocaleString('tr-TR')}
                          {(activeRes.currency === 'EUR' || activeRes.currency === 'USD') && Number(activeRes.folio_extras_total || 0) > 0 && (
                            <span className="text-xs text-amber-300 font-semibold"> + ₺{Number(activeRes.folio_extras_total).toLocaleString('tr-TR')} Ekstra</span>
                          )}
                        </div>
                      </button>
                    </div>

                    {/* ⏱️ HIZLI SÜRE & KONAKLAMA UZATMA (+SAAT / +GECE — FİYAT SEÇİMLİ) */}
                    {activeRes.status !== 'cancelled' && activeRes.status !== 'checked_out' && (() => {
                      const openHourExt = (addHours) => {
                        const curT = (activeRes.check_out_time || '11:00').split(':').map(Number);
                        const baseMin = (curT[0] || 11) * 60 + (curT[1] || 0) + addHours * 60;
                        const clampedMin = Math.min(23 * 60 + 45, baseMin);
                        const nextTime = `${String(Math.floor(clampedMin / 60)).padStart(2, '0')}:${String(clampedMin % 60).padStart(2, '0')}`;
                        setStayExtDraft({
                          resId: activeRes.id,
                          mode: 'hours',
                          label: `+${addHours} Saat`,
                          newCheckOut: activeRes.check_out,
                          newTime: nextTime,
                          amount: 0,
                          paidNow: false,
                          collector: activeRes.payment_collector || 'hotel_cash',
                        });
                      };
                      const openNightExt = (addNights) => {
                        const oldCo = activeRes.check_out || todayStr;
                        const nextCo = toLocalDateStr(new Date(new Date(`${oldCo}T12:00:00`).getTime() + addNights * 86400000));
                        const conflict = getDateConflict(activeRes.room_id, oldCo, nextCo, activeRes.id);
                        if (conflict) {
                          setStatusMsg(`⚠️ Uzatılamadı (${oldCo} → ${nextCo} dolu): ${conflict.reason}`);
                          return;
                        }
                        const suggestedAmt = calcRoomStayPrice(activeRes.room_id, oldCo, nextCo);
                        setStayExtDraft({
                          resId: activeRes.id,
                          mode: 'nights',
                          label: `+${addNights} Gece`,
                          newCheckOut: nextCo,
                          newTime: activeRes.check_out_time || '11:00',
                          amount: suggestedAmt,
                          paidNow: false,
                          collector: activeRes.payment_collector || 'hotel_cash',
                        });
                      };
                      const confirmStayExt = async () => {
                        if (!stayExtDraft || stayExtDraft.resId !== activeRes.id) return;
                        const addAmt = Math.max(0, Number(stayExtDraft.amount || 0));
                        const nextTotal = Number(activeRes.guest_paid_total || 0) + addAmt;
                        const nextPaid = stayExtDraft.paidNow && addAmt > 0
                          ? Number(activeRes.paid_amount || 0) + addAmt
                          : Number(activeRes.paid_amount || 0);
                        const patchBody = {
                          check_out: stayExtDraft.newCheckOut,
                          check_out_time: stayExtDraft.newTime,
                          guest_paid_total: nextTotal,
                          ...(stayExtDraft.paidNow && addAmt > 0 ? { paid_amount: nextPaid } : {}),
                        };
                        const pRes = await portalExec('update_res_details', { reservation_id: activeRes.id, ...patchBody });
                        if (pRes?.error) { setStatusMsg(`Uzatma hatası: ${pRes.error.message}`); return; }
                        if (!pRes) {
                          const { error } = await supabase.from('reservations').update(patchBody).eq('id', activeRes.id);
                          if (error) { setStatusMsg(`Uzatma hatası: ${error.message}`); return; }
                        }
                        if (stayExtDraft.paidNow && addAmt > 0) {
                          const mLabel = collectorToLedgerMethod(stayExtDraft.collector);
                          const curCode = activeRes.currency || 'TRY';
                          const ledPayload = {
                            entry_date: todayStr,
                            entry_type: 'gelir',
                            category: 'konaklama',
                            payment_method: `${mLabel} [${curCode}]`,
                            amount: addAmt,
                            description: `Oda ${rm?.room_number} Süre Uzatma (${stayExtDraft.label} • ${activeRes.reservation_code})`,
                          };
                          const lRes = await portalExec('ledger_add', ledPayload);
                          if (!lRes) await supabase.from('finance_ledger').insert(ledPayload);
                        }
                        await recordStaffAction(
                          'REZERVASYON_UZAT',
                          activeRes.reservation_code,
                          `Oda ${rm?.room_number} ${stayExtDraft.label} → ${stayExtDraft.newCheckOut} ${stayExtDraft.newTime} (+${sym}${addAmt})`
                        );
                        setStatusMsg(`✅ Oda ${rm?.room_number} ${stayExtDraft.label} uzatıldı! Yeni çıkış: ${stayExtDraft.newCheckOut} ${stayExtDraft.newTime} (+${sym}${addAmt.toLocaleString('tr-TR')})`);
                        setStayExtDraft(null);
                        loadAll();
                      };
                      const activeDraft = stayExtDraft?.resId === activeRes.id ? stayExtDraft : null;
                      return (
                        <div className="rounded-2xl bg-indigo-500/10 border border-indigo-400/30 p-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-indigo-200 text-xs">⏱️ Hızlı Süre / Gece Uzatma</span>
                            <span className="text-[10px] text-gray-300">Mevcut Çıkış: <strong className="text-white">{activeRes.check_out} {activeRes.check_out_time || '11:00'}</strong></span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[1, 2, 3].map((h) => (
                              <button
                                key={`ext-h-${h}`}
                                type="button"
                                onClick={() => openHourExt(h)}
                                className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-indigo-400 hover:text-slate-950 border border-white/15 text-[11px] font-bold text-indigo-100 transition active:scale-95"
                              >
                                +{h} Saat
                              </button>
                            ))}
                            {[
                              { n: 1, label: '+1 Gece' },
                              { n: 2, label: '+2 Gece' },
                              { n: 7, label: '+1 Hafta' },
                            ].map((d) => (
                              <button
                                key={`ext-n-${d.n}`}
                                type="button"
                                onClick={() => openNightExt(d.n)}
                                className="px-2.5 py-1 rounded-xl bg-indigo-500/25 hover:bg-indigo-400 hover:text-slate-950 border border-indigo-400/40 text-[11px] font-bold text-white transition active:scale-95"
                              >
                                📅 {d.label}
                              </button>
                            ))}
                            <div className="flex items-center gap-1 bg-black/35 border border-indigo-400/35 rounded-xl px-2 py-0.5">
                              <input
                                type="number"
                                min="1"
                                max="90"
                                value={manualDaysVal}
                                onChange={(e) => setManualDaysVal(e.target.value)}
                                className="w-11 bg-transparent text-white font-bold text-[11px] focus:outline-none text-center"
                                title="Manuel gün sayısı"
                              />
                              <span className="text-[10px] text-gray-300">Gün</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const n = Math.max(1, Math.min(90, Number(manualDaysVal) || 1));
                                  openNightExt(n);
                                }}
                                className="px-2 py-0.5 rounded-lg bg-indigo-400 hover:bg-indigo-300 text-slate-950 font-extrabold text-[10px]"
                              >
                                Uzat
                              </button>
                            </div>
                          </div>
                          {activeDraft && (
                            <div className="rounded-xl bg-black/40 border border-indigo-400/45 p-2.5 space-y-2 text-[11px]">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-indigo-200 font-bold">
                                <span>{activeDraft.label} Uzatma → Yeni Çıkış: {activeDraft.newCheckOut} {activeDraft.newTime}</span>
                                <button type="button" onClick={() => setStayExtDraft(null)} className="text-gray-400 hover:text-white">✕ Vazgeç</button>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="flex items-center gap-1.5">
                                  <span className="text-gray-300">Uzatma Ücreti ({sym}):</span>
                                  <input
                                    type="number"
                                    min="0"
                                    value={activeDraft.amount}
                                    onChange={(e) => setStayExtDraft((prev) => ({ ...prev, amount: e.target.value }))}
                                    className="w-24 rounded-lg bg-[#0e1933] border border-amber-400/45 px-2 py-1 text-amber-300 font-bold"
                                  />
                                </label>
                                <label className="flex items-center gap-1 text-emerald-200 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={activeDraft.paidNow}
                                    onChange={(e) => setStayExtDraft((prev) => ({ ...prev, paidNow: e.target.checked }))}
                                    className="accent-emerald-400"
                                  />
                                  <span>Peşin Ödendi (Kasaya İşle)</span>
                                </label>
                                {activeDraft.paidNow && (
                                  <select
                                    value={activeDraft.collector}
                                    onChange={(e) => setStayExtDraft((prev) => ({ ...prev, collector: e.target.value }))}
                                    className="rounded-lg bg-[#0e1933] border border-white/15 px-2 py-1 text-white"
                                  >
                                    <option value="hotel_cash">Nakit</option>
                                    <option value="hotel_pos">POS / Kart</option>
                                    <option value="hotel_iban_gulex">🏢 Şirket IBAN</option><option value="hotel_iban_nurcan">👤 Şahıs IBAN</option>
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={confirmStayExt}
                                  className="ml-auto px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold shadow"
                                >
                                  ✅ Uzatmayı Onayla
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* ☕ HIZLI ÇAY / KAHVE / MİNİBAR & İKRAM EKLEME */}
                    {(() => {
                      const addRoomExtraItem = async (itemName, itemPrice, isPaidNow = false) => {
                        const amt = Math.max(0, Number(itemPrice || 0));
                        const nextExtras = Number(activeRes.folio_extras_total || 0) + amt;
                        const nextPaid = isPaidNow && amt > 0 ? Number(activeRes.paid_amount || 0) + amt : Number(activeRes.paid_amount || 0);
                        const stamp = `[${amt > 0 ? `Ekstra: ${itemName} ₺${amt}${isPaidNow ? ' (Peşin)' : ''}` : `İkram: ${itemName}`}]`;
                        const nextNotes = `${activeRes.notes || ''} ${stamp}`.trim();
                        const pRes = await portalExec('update_res_details', {
                          reservation_id: activeRes.id,
                          folio_extras_total: nextExtras,
                          ...(isPaidNow && amt > 0 ? { paid_amount: nextPaid } : {}),
                          notes: nextNotes,
                        });
                        if (pRes?.error) { setStatusMsg(`Ekstra hatası: ${pRes.error.message}`); return; }
                        if (!pRes) {
                          const { error } = await supabase.from('reservations').update({
                            folio_extras_total: nextExtras,
                            ...(isPaidNow && amt > 0 ? { paid_amount: nextPaid } : {}),
                            notes: nextNotes,
                          }).eq('id', activeRes.id);
                          if (error) { setStatusMsg(`Ekstra hatası: ${error.message}`); return; }
                        }
                        if (isPaidNow && amt > 0) {
                          const ledPayload = {
                            entry_date: todayStr,
                            entry_type: 'gelir',
                            category: 'oda_ekstra',
                            payment_method: 'Nakit [TRY]',
                            amount: amt,
                            description: `Oda ${rm?.room_number} • ${itemName} (${activeRes.reservation_code})`,
                          };
                          const lRes = await portalExec('ledger_add', ledPayload);
                          if (!lRes) await supabase.from('finance_ledger').insert(ledPayload);
                        }
                        await recordStaffAction('ODA_EKSTRA', activeRes.reservation_code, `Oda ${rm?.room_number} • ${itemName}${amt > 0 ? ` (₺${amt})` : ' (Ücretsiz İkram)'}`);
                        setRoomExtraQuick({ item: '', amount: '', paidNow: false });
                        setStatusMsg(`☕ Oda ${rm?.room_number}: ${itemName}${amt > 0 ? ` (₺${amt})` : ' (İkram)'} eklendi!`);
                        loadAll();
                      };
                      return (
                        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-amber-300 text-xs">☕ Hızlı Çay / Kahve / Minibar &amp; İkram Ekle</span>
                            <label className="flex items-center gap-1.5 text-[10px] text-emerald-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={roomExtraQuick.paidNow}
                                onChange={(e) => setRoomExtraQuick((prev) => ({ ...prev, paidNow: e.target.checked }))}
                                className="accent-emerald-400"
                              />
                              <span>Peşin Ödendi (Kasaya İşle)</span>
                            </label>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[
                              { label: '☕ Çay (₺50)', name: 'Çay', price: 50 },
                              { label: '🇹🇷 Türk Kahvesi (₺120)', name: 'Türk Kahvesi', price: 120 },
                              { label: '☕ Latte / Espresso (₺160)', name: 'Latte / Espresso', price: 160 },
                              { label: '💧 Su (₺40)', name: 'Su', price: 40 },
                              { label: '🥤 Soğuk İçecek (₺100)', name: 'Soğuk İçecek', price: 100 },
                              { label: '🍳 Kahvaltı (₺350)', name: 'Kahvaltı', price: 350 },
                              { label: '🎁 Ücretsiz İkram', name: 'Çay / Kahve İkramı', price: 0 },
                            ].map((q) => (
                              <button
                                key={q.label}
                                type="button"
                                onClick={() => addRoomExtraItem(q.name, q.price, q.price > 0 && roomExtraQuick.paidNow)}
                                className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-amber-400 hover:text-slate-950 border border-white/15 text-[11px] font-bold text-white transition active:scale-95"
                              >
                                {q.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <input
                              placeholder="Özel ürün (ör. 2 Çay + Tost)"
                              value={roomExtraQuick.item}
                              onChange={(e) => setRoomExtraQuick((prev) => ({ ...prev, item: e.target.value }))}
                              className="flex-1 min-w-[140px] rounded-xl bg-black/35 border border-white/15 px-2.5 py-1.5 text-[11px] text-white"
                            />
                            <input
                              type="number"
                              min="0"
                              placeholder="₺ Tutar"
                              value={roomExtraQuick.amount}
                              onChange={(e) => setRoomExtraQuick((prev) => ({ ...prev, amount: e.target.value }))}
                              className="w-24 rounded-xl bg-black/35 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200 font-bold"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!roomExtraQuick.item.trim()) return;
                                addRoomExtraItem(roomExtraQuick.item.trim(), roomExtraQuick.amount, roomExtraQuick.paidNow);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-[11px]"
                            >
                              + Odaya Ekle
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* B3: Depozito (Güvence) & Logolu Folio Makbuz Çıktısı */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-gray-400">🔒 Depozito:</span>
                        {activeRes.payment_breakdown?.deposit_amount > 0 ? (
                          <>
                            <span className={`px-2 py-0.5 rounded font-bold ${activeRes.payment_breakdown?.deposit_status === 'returned' ? 'bg-white/10 text-gray-300 line-through' : 'bg-sky-500/20 text-sky-200 border border-sky-400/30'}`}>
                              {sym}{Number(activeRes.payment_breakdown.deposit_amount).toLocaleString('tr-TR')} ({activeRes.payment_breakdown?.deposit_status === 'returned' ? 'İade Edildi' : 'Kasada Tutuluyor'})
                            </span>
                            {activeRes.payment_breakdown?.deposit_status !== 'returned' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const pb = { ...(activeRes.payment_breakdown || {}), deposit_status: 'returned' };
                                  await supabase.from('reservations').update({ payment_breakdown: pb }).eq('id', activeRes.id);
                                  await recordStaffAction('DEPOZITO_IADE', activeRes.reservation_code, `${sym}${pb.deposit_amount} iade edildi`);
                                  setStatusMsg(`Depozito (${sym}${pb.deposit_amount}) iade edildi olarak işaretlendi.`);
                                  await loadAll();
                                }}
                                className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 font-bold"
                              >
                                🔓 İade Et
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              const val = Number(window.prompt('Alınan Depozito Tutarı:', '2000') || 0);
                              if (!val || val <= 0) return;
                              const pb = { ...(activeRes.payment_breakdown || {}), deposit_amount: val, deposit_status: 'held' };
                              await supabase.from('reservations').update({ payment_breakdown: pb }).eq('id', activeRes.id);
                              await recordStaffAction('DEPOZITO_AL', activeRes.reservation_code, `${sym}${val} depozito alındı`);
                              setStatusMsg(`${sym}${val} depozito kaydedildi.`);
                              await loadAll();
                            }}
                            className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/30 text-sky-200 font-semibold"
                          >
                            + Depozito Al
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => printGuestInvoiceFolio(activeRes, rm)}
                        className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-bold"
                      >
                        🧾 Folio / Fatura Dökümü (PDF)
                      </button>
                    </div>
                  </div>

                  {/* Oda Harcama, Bahçe & Tahsilat Geçmişi */}
                  {(() => {
                    const roomLedRows = ledger.filter((l) => String(l.description || '').includes(activeRes.reservation_code));
                    const roomOrdRows = orders.filter((o) => o.status !== 'cancelled' && o.reservation_id === activeRes.id);
                    if (roomLedRows.length === 0 && roomOrdRows.length === 0) return null;
                    return (
                      <div className="rounded-2xl bg-white/[0.05] border border-sky-400/25 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-sky-300">🧾 Oda Harcama, Bahçe &amp; Kasa Tahsilat Geçmişi ({roomLedRows.length + roomOrdRows.length})</span>
                        </div>
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                          {roomOrdRows.map((o) => (
                            <div key={`rm-ord-${o.id}`} className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="min-w-0">
                                <span className="font-bold text-emerald-300 mr-1.5">🌿 Bahçe / Sipariş</span>
                                <span className="text-gray-300">{fmtDateTR(String(o.created_at || '').slice(0, 10))}</span>
                                <span className="text-white ml-1.5">{(o.folio_order_items || []).map((it) => `${it.quantity}× ${it.item_name || 'Ürün'}`).join(', ') || o.source_unit}</span>
                              </div>
                              <span className="font-bold text-emerald-300">+₺{Number(o.total_amount || 0).toLocaleString('tr-TR')}</span>
                            </div>
                          ))}
                          {roomLedRows.map((l) => {
                            const lCur = parseLedgerCurrency(l);
                            const isB = l.category === 'bahce' || /bahçe|bahce/i.test(l.description || '');
                            const isE = l.category === 'oda_ekstra' || /ekstra/i.test(l.description || '');
                            return (
                              <div key={`rm-led-${l.id}`} className="rounded-xl bg-white/[0.06] border border-white/10 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="min-w-0 flex-1">
                                  <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] mr-1.5 ${isB ? 'bg-emerald-500/20 text-emerald-200' : isE ? 'bg-amber-400/20 text-amber-200' : 'bg-sky-500/20 text-sky-200'}`}>
                                    {isB ? '🌿 Arka Bahçe' : isE ? '➕ Ekstra' : '🏨 Konaklama'}
                                  </span>
                                  <span className="text-amber-200 font-mono">{fmtDateTR(l.entry_date)}</span>
                                  <span className="text-gray-300 ml-1.5">({l.payment_method})</span>
                                  <div className="text-gray-200 truncate mt-0.5">{l.description}</div>
                                </div>
                                <span className={`font-bold shrink-0 ${l.entry_type === 'gelir' ? 'text-emerald-300' : 'text-rose-300'}`}>
                                  {l.entry_type === 'gelir' ? '+' : '-'}{currencySymbol(lCur)}{Number(l.amount || 0).toLocaleString('tr-TR')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* 📚 ODA BAZLI TAM GEÇMİŞ (TÜM KONAKLAMALAR, MİSAFİRLER & KASA/SİPARİŞ KAYITLARI) */}
                  {(() => {
                    const rmNo = rm?.room_number || rm?.id;
                    const roomAllRes = (historyReservations.length ? historyReservations : reservations)
                      .filter((r) => Number(r.room_id) === Number(rm?.id) && r.status !== 'cancelled')
                      .sort((a, b) => String(b.check_in || '').localeCompare(String(a.check_in || '')));
                    const rmRx = new RegExp(`\\bOda\\s*0?${rmNo}\\b`, 'i');
                    const roomAllLedger = ledger
                      .filter((l) => rmRx.test(String(l.description || '')) || roomAllRes.some((rr) => String(l.description || '').includes(rr.reservation_code)))
                      .sort((a, b) => String(b.entry_date || '').localeCompare(String(a.entry_date || '')));
                    const roomAllOrders = orders
                      .filter((o) => Number(o.room_id) === Number(rm?.id) && o.status !== 'cancelled')
                      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
                    return (
                      <div className="rounded-2xl bg-white/[0.04] border border-purple-400/25 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-purple-200">
                            📚 Oda {rmNo} Tam Arşiv &amp; Hesap Geçmişi ({roomAllRes.length} Konaklama • {roomAllLedger.length + roomAllOrders.length} Finans/Sipariş)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const resHtml = roomAllRes
                                .map((rr) => {
                                  const gs = (rr.reservation_guests?.length ? rr.reservation_guests : guests.filter((g) => g.reservation_id === rr.id)).map((g) => `${g.full_name}${g.id_number ? ` (${g.id_number})` : ''}`).join(', ') || rr.raw_excel_text || '—';
                                  const s = currencySymbol(rr.currency);
                                  return `<tr><td>${rr.reservation_code}</td><td>${fmtDateTR(rr.check_in)} → ${fmtDateTR(rr.check_out)}</td><td>${getChannelLabel(rr.channel)}</td><td>${gs}</td><td>${s}${Number(rr.guest_paid_total || 0).toLocaleString('tr-TR')}${Number(rr.folio_extras_total || 0) > 0 ? ` + ₺${rr.folio_extras_total}` : ''}</td><td>${s}${Number(rr.paid_amount || 0).toLocaleString('tr-TR')}</td><td>${rr.notes || '—'}</td></tr>`;
                                })
                                .join('') || '<tr><td colspan="7">Kayıt yok</td></tr>';
                              const ledHtml = [
                                ...roomAllOrders.map((o) => `<tr><td>${fmtDateTR(String(o.created_at || '').slice(0, 10))}</td><td>🌿 Sipariş</td><td>${(o.folio_order_items || []).map((it) => `${it.quantity}× ${it.item_name || 'Ürün'}`).join(', ') || o.source_unit}</td><td>Oda Hesabı</td><td>+₺${Number(o.total_amount || 0).toLocaleString('tr-TR')}</td></tr>`),
                                ...roomAllLedger.map((l) => `<tr><td>${fmtDateTR(l.entry_date)}</td><td>${l.entry_type === 'gelir' ? '💳 Kasa Geliri' : '➖ Gider'}</td><td>${l.description || ''}</td><td>${l.payment_method || '—'}</td><td>${l.entry_type === 'gelir' ? '+' : '-'}${currencySymbol(parseLedgerCurrency(l))}${Number(l.amount || 0).toLocaleString('tr-TR')}</td></tr>`),
                              ].join('') || '<tr><td colspan="5">Finans hareketi yok</td></tr>';
                              printHtmlReport(
                                `Oda ${rmNo} Tam Konaklama &amp; Harcama Arşivi`,
                                `${roomAllRes.length} Konaklama • ${roomAllLedger.length + roomAllOrders.length} Harcama/Tahsilat`,
                                `<h3>Oda ${rmNo} Tüm Konaklamalar</h3>
                                <table><thead><tr><th>Kod</th><th>Tarih</th><th>Kanal</th><th>Misafirler</th><th>Toplam</th><th>Ödenen</th><th>Notlar</th></tr></thead><tbody>${resHtml}</tbody></table>
                                <h3>Oda ${rmNo} Tüm Harcama, Sipariş &amp; Kasa Hareketleri</h3>
                                <table><thead><tr><th>Tarih</th><th>Tür</th><th>Detay / Kalemler</th><th>Yöntem</th><th>Tutar</th></tr></thead><tbody>${ledHtml}</tbody></table>`
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/35 text-purple-200 font-bold text-[11px]"
                          >
                            🖨️ Oda Tam Geçmiş PDF
                          </button>
                        </div>
                        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1 text-[11px]">
                          {roomAllRes.slice(0, 30).map((rr) => {
                            const gNames = (rr.reservation_guests?.length ? rr.reservation_guests : guests.filter((g) => g.reservation_id === rr.id)).map((g) => g.full_name).filter(Boolean).join(' & ') || rr.raw_excel_text || rr.reservation_code;
                            const s = currencySymbol(rr.currency);
                            return (
                              <div key={`hist-${rr.id}`} className="rounded-xl bg-black/35 border border-white/10 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <span className="font-mono text-amber-300 font-bold mr-1.5">{rr.reservation_code}</span>
                                  <span className="text-white font-semibold">{gNames}</span>
                                  <span className="text-gray-400 ml-1.5">• {fmtDateTR(rr.check_in)}→{fmtDateTR(rr.check_out)} • {getChannelLabel(rr.channel)}</span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="font-bold text-emerald-300">{s}{Number(rr.paid_amount || 0).toLocaleString('tr-TR')} / {s}{Number(rr.guest_paid_total || 0).toLocaleString('tr-TR')}</span>
                                  <button
                                    type="button"
                                    onClick={() => printGuestInvoiceFolio(rr, rm)}
                                    className="px-2 py-0.5 rounded bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-bold text-[10px]"
                                    title="Bu misafirin fatura / hesap dökümünü yazdır"
                                  >
                                    🧾 Döküm
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                          {roomAllLedger.slice(0, 30).map((l) => (
                            <div key={`rled-${l.id}`} className="rounded-xl bg-white/[0.04] border border-white/10 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0 flex-1 truncate text-gray-200">
                                <span className="text-amber-200 font-mono mr-1.5">{fmtDateTR(l.entry_date)}</span>
                                <span className="text-sky-300 mr-1.5">[{l.payment_method}]</span>
                                <span>{l.description}</span>
                              </div>
                              <span className="font-bold text-emerald-300 shrink-0">+{currencySymbol(parseLedgerCurrency(l))}{Number(l.amount || 0).toLocaleString('tr-TR')}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Alınan / Kısmi Ödeme & Odaya Ekstra Ekleme */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const cat = roomPayForm.category || 'konaklama';
                        const isExtraCat = cat === 'bahce' || cat === 'oda_ekstra';
                        const payCur = roomPayForm.currency || activeRes.currency || 'TRY';
                        const defaultAmt = isExtraCat ? Number(activeRes.folio_extras_total || 0) : Number(activeRes.remaining_balance || 0);
                        const payAmt = Number(roomPayForm.amount || defaultAmt || 0);
                        if (!payAmt || payAmt <= 0) return;

                        const desc = `Oda ${rm?.room_number} ${cat === 'bahce' ? 'Arka Bahçe' : cat === 'oda_ekstra' ? 'Oda Ekstra' : 'Konaklama'} Tahsilat (${activeRes.reservation_code}) ${roomPayForm.note ? `- ${roomPayForm.note}` : ''}`.replace(/\s+/g, ' ').trim();

                        if (isExtraCat) {
                          // Önce kasaya (finance_ledger) işle; kasa kaydı başarısız olursa odanın ekstra borcundan düşme!
                          const ledPayload = {
                            entry_date: todayStr,
                            entry_type: 'gelir',
                            category: cat,
                            payment_method: `${roomPayForm.method} [${payCur}]`,
                            amount: payAmt,
                            description: desc,
                          };
                          const pLed = await portalExec('ledger_add', ledPayload);
                          if (pLed?.error) { setStatusMsg(`Kasa kayıt hatası: ${pLed.error.message}`); return; }
                          if (!pLed) {
                            const { error: ledErr } = await supabase.from('finance_ledger').insert(ledPayload);
                            if (ledErr) { setStatusMsg(`Kasa kayıt hatası: ${ledErr.message}`); return; }
                            await recordStaffAction('EKSTRA_TAHSILAT', activeRes.reservation_code, `${currencySymbol(payCur)}${payAmt} (${roomPayForm.method})`);
                          }
                          const tryEq = payCur === 'EUR' ? payAmt * Number(fxRates?.EUR || 38.5) : payCur === 'USD' ? payAmt * Number(fxRates?.USD || 35.5) : payAmt;
                          const nextExtras = Math.max(0, Number((Number(activeRes.folio_extras_total || 0) - tryEq).toFixed(2)));
                          const pRes = await portalExec('update_res_details', {
                            reservation_id: activeRes.id,
                            folio_extras_total: nextExtras,
                          });
                          if (pRes?.error) { setStatusMsg(`Tahsilat hatası: ${pRes.error.message}`); return; }
                          if (!pRes) {
                            await supabase.from('reservations').update({ folio_extras_total: nextExtras }).eq('id', activeRes.id);
                          }
                          setRoomPayForm({ amount: '', currency: activeRes.currency || 'TRY', method: 'Nakit', category: 'konaklama', note: '' });
                          setStatusMsg(`Oda ${rm?.room_number} için ${currencySymbol(payCur)}${payAmt} ${cat === 'bahce' ? 'Arka Bahçe' : 'Ekstra'} tahsilatı kasaya işlendi.`);
                          loadAll();
                          return;
                        }

                        // Konaklama tahsilatı: oda dövizi EUR/USD iken ₺ TRY girilirse kurdan çevir
                        const resCur = activeRes.currency || 'TRY';
                        const fxDiv = resCur === 'EUR' ? Number(fxRates?.EUR || 38.5) : resCur === 'USD' ? Number(fxRates?.USD || 35.5) : 1;
                        const creditedAmt = payCur === resCur ? payAmt : (payCur === 'TRY' && fxDiv > 1 ? Number((payAmt / fxDiv).toFixed(2)) : payAmt);

                        const pRes = await portalExec('collect_payment', {
                          reservation_id: activeRes.id,
                          amount: creditedAmt,
                          category: cat,
                          payment_method: `${roomPayForm.method} [${payCur}]`,
                          description: `${desc}${payCur !== resCur ? ` (₺${payAmt} ≈ ${currencySymbol(resCur)}${creditedAmt})` : ''}`,
                        });
                        if (pRes) {
                          if (pRes.error) { setStatusMsg(`Tahsilat hatası: ${pRes.error.message}`); return; }
                        } else {
                          const newPaid = Number(activeRes.paid_amount || 0) + creditedAmt;
                          const isPaidFull = newPaid >= Number(activeRes.guest_paid_total || 0);
                          await supabase.from('reservations').update({
                            paid_amount: newPaid,
                            payment_status: isPaidFull ? 'paid' : 'partial',
                          }).eq('id', activeRes.id);
                          await supabase.from('finance_ledger').insert({
                            entry_date: todayStr,
                            entry_type: 'gelir',
                            category: cat,
                            payment_method: `${roomPayForm.method} [${payCur}]`,
                            amount: payAmt,
                            description: desc,
                          });
                          await recordStaffAction('ODA_TAHSILAT', activeRes.reservation_code, `${currencySymbol(payCur)}${payAmt} (${roomPayForm.method})`);
                        }
                        setLastCollectedUndo({
                          resId: activeRes.id,
                          prevPaid: Number(activeRes.paid_amount || 0),
                          addedAmt: creditedAmt,
                          code: activeRes.reservation_code,
                          cur: resCur,
                          roomNum: rm?.room_number,
                        });
                        setRoomPayForm({ amount: '', currency: activeRes.currency || 'TRY', method: 'Nakit', category: 'konaklama', note: '' });
                        setStatusMsg(`Oda ${rm?.room_number} için ${currencySymbol(payCur)}${payAmt} tahsilat işlendi.`);
                        loadAll();
                      }}
                      className="min-w-0 rounded-2xl bg-white/[0.06] border border-emerald-400/25 p-3 sm:p-3.5 space-y-2"
                    >
                      <div className="font-bold text-emerald-300">💳 Ödeme / Tahsilat Al (Kısmi veya Tam)</div>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5 min-w-0">
                        <input
                          type="number"
                          step="0.01"
                          placeholder={
                            roomPayForm.category === 'bahce' || roomPayForm.category === 'oda_ekstra'
                              ? `Ekstra (₺${activeRes.folio_extras_total || 0})`
                              : `Tutar (${activeRes.remaining_balance || 0})`
                          }
                          value={roomPayForm.amount}
                          onChange={(e) => setRoomPayForm({ ...roomPayForm, amount: e.target.value })}
                          className="w-full min-w-0 rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white"
                        />
                        <select
                          value={roomPayForm.category || 'konaklama'}
                          onChange={(e) => {
                            const nextCat = e.target.value;
                            setRoomPayForm({
                              ...roomPayForm,
                              category: nextCat,
                              currency: nextCat === 'bahce' || nextCat === 'oda_ekstra' ? 'TRY' : (activeRes.currency || roomPayForm.currency || 'TRY'),
                            });
                          }}
                          className="w-full min-w-0 rounded-lg bg-[#101c36] border border-sky-400/30 px-2 py-1.5 text-sky-200 font-semibold"
                        >
                          <option value="konaklama">🏨 Otel Tahsilat</option>
                          <option value="oda_ekstra">➕ Odaya Ekstra</option>
                          <option value="bahce">🌿 Arka Bahçe</option>
                        </select>
                        <select
                          value={roomPayForm.currency || 'TRY'}
                          onChange={(e) => setRoomPayForm({ ...roomPayForm, currency: e.target.value })}
                          className="w-full min-w-0 rounded-lg bg-[#101c36] border border-white/15 px-2 py-1.5 text-amber-300 font-bold"
                        >
                          <option value="TRY">₺ TRY</option><option value="EUR">€ EUR</option><option value="USD">$ USD</option>
                        </select>
                        <select value={roomPayForm.method} onChange={(e) => setRoomPayForm({ ...roomPayForm, method: e.target.value })} className="w-full min-w-0 rounded-lg bg-[#101c36] border border-white/15 px-2 py-1.5 text-white">
                          <option value="Nakit">Nakit</option><option value="POS">POS / Kart</option><option value="IBAN (Gulex Şirket)">🏢 Şirket IBAN</option><option value="IBAN (Nurcan)">👤 Şahıs IBAN</option><option value="Airbnb">Airbnb</option><option value="Expedia">Expedia</option>
                        </select>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-1.5 min-w-0">
                        <input placeholder="Tahsilat notu (opsiyonel)" value={roomPayForm.note} onChange={(e) => setRoomPayForm({ ...roomPayForm, note: e.target.value })} className="w-full sm:flex-1 min-w-0 rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <button type="submit" className="w-full sm:w-auto shrink-0 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold">Tahsil Et</button>
                      </div>
                    </form>

                    <div className="min-w-0 rounded-2xl bg-white/[0.06] border border-amber-400/25 p-3 sm:p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-amber-300">➕ Odaya Ekstra / Harcama Ekle</div>
                        {Number(activeRes.folio_extras_total || 0) > 0 && (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/30 text-amber-200 font-bold">
                              Mevcut: ₺{Number(activeRes.folio_extras_total).toLocaleString('tr-TR')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setRoomPriceEdit({ open: true, total: String(activeRes.guest_paid_total || 0), extras: String(activeRes.folio_extras_total || 0), paid: String(activeRes.paid_amount || 0), currency: activeRes.currency || 'TRY', notes: activeRes.notes || '', booking_date: normalizeBookingDateIso(activeRes.payment_breakdown?.booking_date) || '' })}
                              className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 font-bold"
                              title="Ekstra tutarını düzenle"
                            >
                              ✏️ Düzenle
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction({
                                title: `Ekstra / Bahçe Sıfırlama — Oda ${rm?.room_number}`,
                                message: `Bu odadaki ₺${Number(activeRes.folio_extras_total).toLocaleString('tr-TR')} ekstra/bahçe tutarını 0₺ olarak sıfırlamak istiyor musunuz?`,
                                confirmLabel: 'Evet, 0₺ Yap',
                                tone: 'rose',
                                onConfirm: async () => {
                                  const pRes = await portalExec('update_res_details', { reservation_id: activeRes.id, folio_extras_total: 0 });
                                  if (!pRes) {
                                    await supabase.from('reservations').update({ folio_extras_total: 0 }).eq('id', activeRes.id);
                                    await recordStaffAction('EKSTRA_SIFIRLA', activeRes.reservation_code, 'Ekstra / Bahçe 0₺ yapıldı');
                                  }
                                  setStatusMsg(`Oda ${rm?.room_number} ekstra/bahçe hesabı 0₺ olarak sıfırlandı.`);
                                  await loadAll();
                                },
                              })}
                              className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 font-bold"
                              title="Ekstra tutarını sıfırla"
                            >
                              🗑️ 0₺
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: 'Kahvaltı', amt: 400 },
                          { label: 'Çay', amt: 50 },
                          { label: 'Kahve', amt: 100 },
                          { label: 'Soda', amt: 45 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={async () => {
                              const nextExtra = Number(activeRes.folio_extras_total || 0) + preset.amt;
                              setReservations((prev) => prev.map((row) => (row.id === activeRes.id ? { ...row, folio_extras_total: nextExtra, notes: `${row.notes || ''} | +₺${preset.amt} ${preset.label}`.trim() } : row)));
                              setStatusMsg(`Oda ${rm?.room_number} hesabına +₺${preset.amt} (${preset.label}) eklendi.`);
                              const pRes = await portalExec('add_extra', { reservation_id: activeRes.id, amount: preset.amt, label: preset.label });
                              if (!pRes) {
                                await supabase.from('reservations').update({
                                  folio_extras_total: nextExtra,
                                  notes: `${activeRes.notes || ''} | +₺${preset.amt} ${preset.label}`.trim(),
                                }).eq('id', activeRes.id);
                                await recordStaffAction('ODA_EKSTRA', activeRes.reservation_code, `+₺${preset.amt} ${preset.label}`);
                              }
                              void loadAll();
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 text-amber-200 font-semibold"
                          >
                            +₺{preset.amt} {preset.label}
                          </button>
                        ))}
                      </div>
                      <div className="pt-1.5 border-t border-white/10 space-y-1">
                        <div className="text-[10px] font-bold text-emerald-300">🌿 Arka Bahçe → Odaya İşle (Ayrı Sipariş Kaydı):</div>
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { id: null, label: 'Kahvaltı', amt: 400 },
                            { id: null, label: 'Çay', amt: 50 },
                            { id: null, label: 'Kahve', amt: 100 },
                            { id: null, label: 'Soda', amt: 45 },
                          ].map((item) => (
                            <button
                              key={`b-${item.label}`}
                              type="button"
                              onClick={async () => {
                                const nextExtra = Number(activeRes.folio_extras_total || 0) + item.amt;
                                const noteAdd = `${activeRes.notes || ''} | +₺${item.amt} ${item.label} (Arka Bahçe)`.trim();
                                setReservations((prev) => prev.map((row) => (row.id === activeRes.id ? { ...row, folio_extras_total: nextExtra, notes: noteAdd } : row)));
                                setStatusMsg(`🌿 Oda ${rm?.room_number} hesabına +₺${item.amt} (${item.label}) Arka Bahçe siparişi işlendi.`);
                                const pRes = await portalExec('add_extra', { reservation_id: activeRes.id, amount: item.amt, label: `${item.label} (Arka Bahçe)` });
                                if (!pRes) {
                                  await supabase.from('reservations').update({ folio_extras_total: nextExtra, notes: noteAdd }).eq('id', activeRes.id);
                                  const { data: ordRow } = await supabase.from('folio_orders').insert({
                                    room_id: activeRes.room_id,
                                    reservation_id: activeRes.id,
                                    source_unit: `Oda ${rm?.room_number} — Arka Bahçe`,
                                    total_amount: item.amt,
                                    charge_to_room: true,
                                    status: 'served',
                                  }).select().single();
                                  if (ordRow?.id) {
                                    await supabase.from('folio_order_items').insert({
                                      order_id: ordRow.id,
                                      menu_item_id: item.id || null,
                                      item_name: item.label,
                                      quantity: 1,
                                      unit_price: item.amt,
                                      line_total: item.amt,
                                    });
                                  }
                                  await recordStaffAction('BAHCE_ODAYA', activeRes.reservation_code, `+₺${item.amt} ${item.label} (Arka Bahçe)`);
                                }
                                void loadAll();
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 font-semibold text-[11px]"
                            >
                              +₺{item.amt} {item.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const amt = Number(roomExtraForm.amount);
                          if (!amt || amt <= 0) return;
                          const pRes = await portalExec('add_extra', {
                            reservation_id: activeRes.id,
                            amount: amt,
                            label: roomExtraForm.label || 'Ekstra',
                          });
                          if (pRes) {
                            if (pRes.error) { setStatusMsg(`Ekstra hatası: ${pRes.error.message}`); return; }
                          } else {
                            const nextExtra = Number(activeRes.folio_extras_total || 0) + amt;
                            await supabase.from('reservations').update({
                              folio_extras_total: nextExtra,
                              notes: `${activeRes.notes || ''} | +₺${amt} ${roomExtraForm.label || 'Ekstra'}`.trim(),
                            }).eq('id', activeRes.id);
                            await recordStaffAction('ODA_EKSTRA', activeRes.reservation_code, `+₺${amt} ${roomExtraForm.label}`);
                          }
                          setRoomExtraForm({ amount: '', label: '' });
                          setStatusMsg(`Oda ${rm?.room_number} hesabına +₺${amt} ekstra eklendi.`);
                          loadAll();
                        }}
                        className="flex flex-col sm:flex-row gap-1.5 min-w-0"
                      >
                        <input type="number" placeholder="₺ Tutar" value={roomExtraForm.amount} onChange={(e) => setRoomExtraForm({ ...roomExtraForm, amount: e.target.value })} className="w-full sm:w-24 min-w-0 rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <input placeholder="Açıklama (ör. Oda Servisi)" value={roomExtraForm.label} onChange={(e) => setRoomExtraForm({ ...roomExtraForm, label: e.target.value })} className="w-full sm:flex-1 min-w-0 rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <button type="submit" className="w-full sm:w-auto shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 text-black font-bold">Ekle</button>
                      </form>
                    </div>
                  </div>

                  {/* Odadaki Tüm Kişiler (Kişi Boxları + Kimlik Fotoğrafı & Kamera OCR Tarama) */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-white">🪪 Odadaki Kişi Boxları &amp; Kimlik Fotoğrafları ({activeRes.reservation_guests?.length || 0} / {activeRes.guest_count} Kişi)</div>
                      <div className="flex items-center gap-2">
                        {scanProgress && <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-bold animate-pulse">{scanProgress}</span>}
                        <button
                          type="button"
                          onClick={() => {
                            const rGuests = activeRes.reservation_guests || [];
                            const cardsHtml = rGuests.length === 0
                              ? '<p>Kayıtlı misafir yok.</p>'
                              : rGuests.map((g, i) => `
                                <div style="border:1px solid #cbd5e1;border-radius:10px;padding:12px;margin-bottom:12px;page-break-inside:avoid;">
                                  <div style="font-size:15px;font-weight:700;margin-bottom:6px;">${i + 1}. ${g.full_name || 'Misafir'} (${g.is_primary_guest ? 'Ana Misafir' : 'Refakatçi'})</div>
                                  <table style="width:100%;font-size:12px;margin-bottom:8px;">
                                    <tr><td><strong>Belge Tipi:</strong> ${g.id_type || 'TC_KIMLIK'}</td><td><strong>TC / Pasaport No:</strong> ${g.id_number || '—'}</td></tr>
                                    <tr><td><strong>Seri No / Ülke Kodu:</strong> ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.doc_serial || '—'} ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.country_code ? `(${activeRes.payment_breakdown.guest_extra_meta[g.id].country_code})` : ''}</td><td><strong>Veriliş / Geçerlilik:</strong> ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.doc_issue_date || '—'} → ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.doc_expiry || '—'}</td></tr>
                                    <tr><td><strong>Doğum Yeri:</strong> ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.birth_place || '—'}</td><td><strong>Veren Makam:</strong> ${activeRes.payment_breakdown?.guest_extra_meta?.[g.id]?.doc_authority || '—'}</td></tr>
                                    <tr><td><strong>Uyruk:</strong> ${g.nationality || 'TR'}</td><td><strong>Doğum Tarihi:</strong> ${g.birth_date || '—'}</td></tr>
                                    <tr><td><strong>Cinsiyet:</strong> ${g.gender || '—'}</td><td><strong>Telefon:</strong> ${g.phone || '—'}</td></tr>
                                    <tr><td><strong>Araç Plakası:</strong> ${g.vehicle_plate || '—'}</td><td><strong>KBS Durumu:</strong> ${g.kbs_reported ? '✅ Bildirildi' : '⏳ Bekliyor'}</td></tr>
                                  </table>
                                  ${g.id_document_path
                                    ? `<div><div style="font-size:11px;font-weight:700;margin-bottom:4px;">Kimlik Fotoğrafı:</div><img src="${g.id_document_path}" style="max-width:340px;max-height:220px;border-radius:8px;border:1px solid #94a3b8;object-fit:contain;" /></div>`
                                    : '<div style="font-size:11px;color:#64748b;">Kimlik fotoğrafı yüklenmemiş.</div>'}
                                </div>
                              `).join('');
                            printHtmlReport(
                              `Oda ${rm?.room_number} — Misafir & Kimlik Fotoları Dökümü`,
                              `${activeRes.reservation_code} • ${activeRes.check_in} → ${activeRes.check_out} • ${rGuests.length} Kişi`,
                              cardsHtml
                            );
                          }}
                          className="px-3 py-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/40 text-amber-200 font-bold text-[11px]"
                        >
                          🖨️ Kişi Boxları &amp; Kimlik Fotoları Yazdır
                        </button>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      {(activeRes.reservation_guests || []).map((g) => (
                        <div key={g.id} className="rounded-2xl bg-white/[0.07] border border-white/10 p-3 space-y-2.5">
                          {editingGuestId === g.id ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const fullName = `${editGuestDraft.first_name || ''} ${editGuestDraft.last_name || ''}`.trim() || g.full_name || 'Misafir';
                                const pRes = await portalExec('update_guest', {
                                  guest_id: g.id,
                                  first_name: (editGuestDraft.first_name || '').trim() || g.first_name || 'Misafir',
                                  last_name: (editGuestDraft.last_name || '').trim() || null,
                                  full_name: fullName,
                                  id_type: editGuestDraft.id_type,
                                  id_number: (editGuestDraft.id_number || '').trim() || null,
                                  nationality: (editGuestDraft.nationality || '').trim().toUpperCase() || 'TÜRKİYE',
                                  vehicle_plate: (editGuestDraft.vehicle_plate || '').trim().toUpperCase() || null,
                                  phone: (editGuestDraft.phone || '').trim() || null,
                                  gender: editGuestDraft.gender,
                                  birth_date: editGuestDraft.birth_date || null,
                                  id_document_path: editGuestDraft.id_document_path || g.id_document_path || null,
                                });
                                if (pRes) {
                                  if (pRes.error) { setStatusMsg(`Misafir güncelleme hatası: ${pRes.error.message}`); return; }
                                } else {
                                  await supabase.from('reservation_guests').update({
                                    first_name: (editGuestDraft.first_name || '').trim() || g.first_name || 'Misafir',
                                    last_name: (editGuestDraft.last_name || '').trim() || null,
                                    full_name: fullName,
                                    id_type: editGuestDraft.id_type,
                                    id_number: (editGuestDraft.id_number || '').trim() || null,
                                    nationality: (editGuestDraft.nationality || '').trim().toUpperCase() || 'TÜRKİYE',
                                    vehicle_plate: (editGuestDraft.vehicle_plate || '').trim().toUpperCase() || null,
                                    phone: (editGuestDraft.phone || '').trim() || null,
                                    gender: editGuestDraft.gender,
                                    age: editGuestDraft.age ? Number(editGuestDraft.age) : null,
                                    birth_date: editGuestDraft.birth_date || null,
                                    id_document_path: editGuestDraft.id_document_path || g.id_document_path || null,
                                  }).eq('id', g.id);
                                  await recordStaffAction('KBS_KISI_GUNCELLE', activeRes.reservation_code, `${fullName} (${editGuestDraft.id_number || '—'})`);
                                }
                                if (
                                  (editGuestDraft.doc_serial || '').trim() ||
                                  editGuestDraft.doc_expiry ||
                                  editGuestDraft.doc_issue_date ||
                                  (editGuestDraft.country_code || '').trim() ||
                                  (editGuestDraft.birth_place || '').trim() ||
                                  (editGuestDraft.doc_authority || '').trim()
                                ) {
                                  const nextPb = {
                                    ...(activeRes.payment_breakdown || {}),
                                    guest_extra_meta: {
                                      ...(activeRes.payment_breakdown?.guest_extra_meta || {}),
                                      [g.id]: {
                                        doc_serial: (editGuestDraft.doc_serial || '').trim().toUpperCase() || null,
                                        doc_expiry: editGuestDraft.doc_expiry || null,
                                        doc_issue_date: editGuestDraft.doc_issue_date || null,
                                        country_code: (editGuestDraft.country_code || '').trim().toUpperCase() || null,
                                        birth_place: (editGuestDraft.birth_place || '').trim() || null,
                                        doc_authority: (editGuestDraft.doc_authority || '').trim() || null,
                                      },
                                    },
                                  };
                                  const pbRes = await portalExec('update_res_details', { reservation_id: activeRes.id, payment_breakdown: nextPb });
                                  if (!pbRes) await supabase.from('reservations').update({ payment_breakdown: nextPb }).eq('id', activeRes.id);
                                }
                                setEditingGuestId(null);
                                setStatusMsg('Misafir kimlik bilgileri güncellendi.');
                                loadAll();
                              }}
                              className="space-y-1.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-amber-300">Kişi Düzenle</span>
                                <label className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold cursor-pointer flex items-center gap-1">
                                  <Camera className="w-3.5 h-3.5" /> Kimlik Tara
                                  <input
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    className="hidden"
                                    onChange={async (ev) => {
                                      if (!ev.target.files?.length) return;
                                      try {
                                        const res = await scanIdDocuments(ev.target.files, setScanProgress);
                                        setScanProgress('');
                                        if (!res) return;
                                        setEditGuestDraft((prev) => ({
                                          ...prev,
                                          first_name: res.first_name || prev.first_name,
                                          last_name: res.last_name || prev.last_name,
                                          id_type: res.id_type || prev.id_type,
                                          id_number: res.id_number || prev.id_number,
                                          birth_date: res.birth_date || prev.birth_date,
                                          gender: res.gender !== 'belirtilmedi' ? res.gender : prev.gender,
                                          nationality: res.nationality || prev.nationality,
                                          id_document_path: res.id_document_path || prev.id_document_path,
                                        }));
                                      } catch { setScanProgress(''); }
                                    }}
                                  />
                                </label>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input placeholder="Adı (İsteğe Bağlı)" value={editGuestDraft.first_name} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, first_name: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input placeholder="Soyadı" value={editGuestDraft.last_name} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, last_name: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <select value={editGuestDraft.id_type} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, id_type: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white">
                                  <option value="TC_KIMLIK">T.C. Kimlik</option><option value="PASAPORT">Pasaport / ID</option><option value="EHLIYET">Ehliyet</option>
                                </select>
                                <input placeholder="TC / Pasaport No" value={editGuestDraft.id_number} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, id_number: e.target.value })} className="rounded-lg bg-black/60 border border-amber-400/35 px-2 py-1 text-white font-mono" />
                                <input placeholder="Seri No (ör. A31Y86856)" value={editGuestDraft.doc_serial || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, doc_serial: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white font-mono" />
                                <input placeholder="Ülke Kodu (ör. TUR / AUT)" value={editGuestDraft.country_code || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, country_code: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white font-mono" />
                                <input type="date" title="Veriliş Tarihi" placeholder="Veriliş Tarihi" value={editGuestDraft.doc_issue_date || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, doc_issue_date: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input type="date" title="Son Geçerlilik Tarihi" placeholder="Son Geçerlilik" value={editGuestDraft.doc_expiry || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, doc_expiry: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input type="date" title="Doğum Tarihi" value={editGuestDraft.birth_date || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, birth_date: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input placeholder="Doğum Yeri (Pasaport)" value={editGuestDraft.birth_place || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, birth_place: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <select value={editGuestDraft.gender} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, gender: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white">
                                  <option value="kadin">Kadın</option><option value="erkek">Erkek</option><option value="belirtilmedi">Belirtilmedi</option>
                                </select>
                                <input placeholder="Uyruk" value={editGuestDraft.nationality} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, nationality: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input placeholder="Telefon" value={editGuestDraft.phone} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, phone: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input placeholder="Veren Makam (Pasaport)" value={editGuestDraft.doc_authority || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, doc_authority: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                                <input placeholder="Araç Plakası" value={editGuestDraft.vehicle_plate || ''} onChange={(e) => setEditGuestDraft({ ...editGuestDraft, vehicle_plate: e.target.value })} className="col-span-2 rounded-lg bg-black/60 border border-white/15 px-2 py-1 text-white" />
                              </div>
                              {(() => {
                                const matches = findMatchingCoupons({
                                  fullName: `${editGuestDraft.first_name || ''} ${editGuestDraft.last_name || ''}`.trim(),
                                  phone: editGuestDraft.phone,
                                  idNumber: editGuestDraft.id_number,
                                });
                                if (matches.length === 0) return null;
                                return (
                                  <div className="rounded-xl bg-amber-500/20 border border-amber-400/60 p-2.5 space-y-1.5 text-[11px]">
                                    <div className="font-extrabold text-amber-300">🎁 BU MİSAFİRİN AKTİF VIP KUPONU / HEDİYESİ VAR!</div>
                                    {matches.map((mc) => {
                                      const md = mc.details || {};
                                      const srcBadges = [
                                        md.did_google_review ? '⭐ Google Yorum (%5 İndirim)' : '',
                                        md.did_instagram ? '📸 Instagram Takip' : '',
                                        md.did_tiktok ? '🎵 TikTok Takip' : '',
                                      ].filter(Boolean).join(' • ');
                                      return (
                                        <div key={mc.id} className="rounded-lg bg-black/40 p-2 flex flex-wrap items-center justify-between gap-2">
                                          <div>
                                            <div className="font-mono font-bold text-white">{md.code} — <span className="text-emerald-300">{md.reward_title}</span></div>
                                            {srcBadges && <div className="text-[10px] text-amber-200">{srcBadges}</div>}
                                          </div>
                                          <button type="button" onClick={() => redeemCouponInline(md.code)} className="px-2 py-1 rounded bg-emerald-500 text-slate-950 font-extrabold text-[10px]">
                                            ✅ Kullanıldı İşaretle
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                              <div className="flex gap-1.5">
                                <button type="submit" className="flex-1 rounded-lg bg-emerald-500 text-black font-bold py-1.5">Kaydet</button>
                                <button type="button" onClick={() => setEditingGuestId(null)} className="px-3 rounded-lg bg-white/10 text-white">İptal</button>
                              </div>
                            </form>
                          ) : (
                            <>
                              {/* Kimlik Fotoğrafı veya Mini Portre (Çıkışta belge silinir, portre korunur) */}
                              {(() => {
                                const gImgs = parseGuestImages(g.id_document_path);
                                const previewSrc = gImgs.doc || gImgs.face;
                                if (previewSrc) {
                                  return (
                                    <div className="relative group">
                                      <img
                                        src={previewSrc}
                                        alt={g.full_name}
                                        onClick={() => setZoomedIdPhoto(previewSrc)}
                                        className="w-full h-28 object-cover rounded-xl border border-emerald-400/40 cursor-zoom-in"
                                      />
                                      <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded bg-black/75 text-[10px] text-emerald-300 font-semibold pointer-events-none">
                                        {gImgs.doc ? '🔍 Büyüt' : '🪪 Portre (KVKK)'}
                                      </span>
                                      <label className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded bg-[#0b1326]/70 hover:bg-emerald-500 hover:text-black text-[10px] text-amber-300 font-bold cursor-pointer flex items-center gap-1 transition">
                                        <Camera className="w-3 h-3" /> Yeniden Tara
                                        <input
                                          type="file"
                                          accept="image/*"
                                          multiple
                                          className="hidden"
                                          onChange={async (ev) => {
                                            const files = ev.target.files;
                                            if (!files?.length) return;
                                            try {
                                              const res = await scanIdDocuments(files, setScanProgress);
                                              setScanProgress('');
                                              if (!res) return;
                                              await supabase.from('reservation_guests').update({
                                                id_document_path: res.id_document_path || g.id_document_path,
                                                id_number: res.id_number || g.id_number,
                                                id_type: res.id_type || g.id_type,
                                                birth_date: res.birth_date || g.birth_date,
                                                gender: res.gender !== 'belirtilmedi' ? res.gender : g.gender,
                                                nationality: res.nationality || g.nationality,
                                              }).eq('id', g.id);
                                              setStatusMsg(res.id_number ? `✅ ${g.full_name} kimliği tarandı (${res.id_number})!` : `📷 ${g.full_name} fotoğrafı kaydedildi.`);
                                              await loadAll();
                                            } catch (err) {
                                              setScanProgress('');
                                              setStatusMsg(`Tarama hatası: ${err?.message || 'Görsel okunamadı'}`);
                                            } finally {
                                              ev.target.value = '';
                                            }
                                          }}
                                        />
                                      </label>
                                    </div>
                                  );
                                }
                                return null;
                              })() || (
                                <div className="rounded-xl bg-gradient-to-br from-[#203869] to-[#152547] border border-amber-400/25 p-2.5 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[9px] uppercase tracking-widest text-amber-300 font-bold">MODA SUITES KBS KİMLİK</div>
                                    <div className="font-bold text-white truncate">{g.full_name}</div>
                                    <div className="text-[10px] font-mono text-emerald-300">{g.id_type}: {g.id_number || 'Bekleniyor'}</div>
                                  </div>
                                  <label className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold cursor-pointer shrink-0 flex items-center gap-1">
                                    <Camera className="w-3.5 h-3.5" /> Ön/Arka Tara
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      className="hidden"
                                      onChange={async (ev) => {
                                        const files = ev.target.files;
                                        if (!files?.length) return;
                                        try {
                                          const res = await scanIdDocuments(files, setScanProgress);
                                          setScanProgress('');
                                          if (!res) return;
                                          await supabase.from('reservation_guests').update({
                                            id_document_path: res.id_document_path,
                                            id_number: res.id_number || g.id_number,
                                            id_type: res.id_type || g.id_type,
                                            birth_date: res.birth_date || g.birth_date,
                                            gender: res.gender !== 'belirtilmedi' ? res.gender : g.gender,
                                            nationality: res.nationality || g.nationality,
                                          }).eq('id', g.id);
                                          setStatusMsg(res.id_number ? `✅ ${g.full_name} kimliği tarandı (${res.id_number})!` : `📷 ${g.full_name} fotoğrafı kaydedildi; net ön/arka çekim ile OCR otomatik okur.`);
                                          await loadAll();
                                        } catch (err) {
                                          setScanProgress('');
                                          setStatusMsg(`Tarama hatası: ${err?.message || 'Görsel okunamadı'}`);
                                        } finally {
                                          ev.target.value = '';
                                        }
                                      }}
                                    />
                                  </label>
                                </div>
                              )}
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-bold text-white truncate">{g.full_name} {g.is_primary_guest ? '★' : ''}</div>
                                  <div className="text-[10px] text-gray-300">
                                    {g.gender === 'erkek' ? '👨 Erkek' : g.gender === 'kadin' ? '👩 Kadın' : '👤 Misafir'} • {g.nationality} {g.birth_date ? `• 🎂 ${g.birth_date}` : g.age ? `• ${g.age} yaş` : ''}
                                  </div>
                                  <div className="text-[10px] text-gray-400">📞 {g.phone || '—'} {g.vehicle_plate ? `• 🚗 ${g.vehicle_plate}` : ''}</div>
                                  {(() => {
                                    const gMeta = activeRes.payment_breakdown?.guest_extra_meta?.[g.id] || {};
                                    if (!g.id_number && !gMeta.doc_serial && !gMeta.doc_expiry && !gMeta.country_code && !gMeta.birth_place && !gMeta.doc_authority) return null;
                                    return (
                                      <div className="text-[10px] text-amber-200/90 font-mono">
                                        {g.id_number ? `🪪 ${g.id_number}` : ''}
                                        {gMeta.country_code ? ` (${gMeta.country_code})` : ''}
                                        {gMeta.doc_serial ? ` • Seri: ${gMeta.doc_serial}` : ''}
                                        {gMeta.doc_issue_date ? ` • Veriliş: ${gMeta.doc_issue_date}` : ''}
                                        {gMeta.doc_expiry ? ` • Geçerlilik: ${gMeta.doc_expiry}` : ''}
                                        {gMeta.birth_place ? ` • Doğum Yeri: ${gMeta.birth_place}` : ''}
                                        {gMeta.doc_authority ? ` • Makam: ${gMeta.doc_authority}` : ''}
                                      </div>
                                    );
                                  })()}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    title="Bu Kişi İçin KBS Excel İndir"
                                    onClick={() => exportKbsCsv([{ ...g, reservations: { ...activeRes, rooms: rm } }], `kisi-${(g.first_name || 'misafir').toLowerCase()}`)}
                                    className="px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 font-semibold"
                                  >
                                    📥
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const gMeta = activeRes.payment_breakdown?.guest_extra_meta?.[g.id] || {};
                                      setEditingGuestId(g.id);
                                      setEditGuestDraft({
                                        first_name: g.first_name || (g.full_name || '').split(' ')[0] || '',
                                        last_name: g.last_name || (g.full_name || '').split(' ').slice(1).join(' ') || '',
                                        id_type: g.id_type || 'TC_KIMLIK',
                                        id_number: g.id_number || '',
                                        doc_serial: gMeta.doc_serial || '',
                                        doc_expiry: gMeta.doc_expiry || '',
                                        doc_issue_date: gMeta.doc_issue_date || '',
                                        country_code: gMeta.country_code || '',
                                        birth_place: gMeta.birth_place || '',
                                        doc_authority: gMeta.doc_authority || '',
                                        nationality: g.nationality || 'TÜRKİYE',
                                        vehicle_plate: g.vehicle_plate || '',
                                        phone: g.phone || '',
                                        gender: g.gender || 'kadin',
                                        age: g.age || '',
                                        birth_date: g.birth_date || '',
                                        id_document_path: g.id_document_path || '',
                                      });
                                    }}
                                    className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-amber-300 font-semibold"
                                  >
                                    ✏️
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const pRes = await portalExec('delete_guest', { guest_id: g.id });
                                      if (pRes) {
                                        if (pRes.error) { setStatusMsg(`Kişi silme hatası: ${pRes.error.message}`); return; }
                                      } else {
                                        await supabase.from('reservation_guests').delete().eq('id', g.id);
                                      }
                                      const remCnt = Math.max(1, (activeRes.reservation_guests?.length || guests.filter((gx) => gx.reservation_id === activeRes.id).length) - 1);
                                      const syncRes = await portalExec('update_res_details', { reservation_id: activeRes.id, guest_count: remCnt });
                                      if (!syncRes) {
                                        await supabase.from('reservations').update({ guest_count: remCnt }).eq('id', activeRes.id);
                                      }
                                      setStatusMsg(`${g.full_name} odadan çıkarıldı.`);
                                      loadAll();
                                    }}
                                    className="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
                                  >
                                    🗑️
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* + Yeni KBS Kişisi Ekle (Kamera OCR Tarama Destekli) */}
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const fullName = `${extraGuest.first_name} ${extraGuest.last_name}`.trim();
                        if (!fullName) return;
                        const guestPayload = {
                          reservation_id: activeRes.id,
                          is_primary_guest: false,
                          first_name: extraGuest.first_name.trim(),
                          last_name: extraGuest.last_name.trim() || null,
                          full_name: fullName,
                          id_type: extraGuest.id_type,
                          id_number: extraGuest.id_number.trim() || null,
                          vehicle_plate: extraGuest.vehicle_plate.trim().toUpperCase() || null,
                          arrival_at: new Date().toISOString(),
                          gender: extraGuest.gender,
                          age: extraGuest.age ? Number(extraGuest.age) : null,
                          birth_date: extraGuest.birth_date || null,
                          nationality: extraGuest.nationality.trim().toUpperCase() || 'TÜRKİYE',
                          phone: extraGuest.phone.trim() || null,
                          id_document_path: extraGuest.id_document_path || null,
                        };
                        const pRes = await portalExec('add_guest', guestPayload);
                        if (pRes) {
                          if (pRes.error) { setStatusMsg(`Misafir ekleme hatası: ${pRes.error.message}`); return; }
                        } else {
                          await supabase.from('reservation_guests').insert(guestPayload);
                          await recordStaffAction('KBS_KISI_EKLE', activeRes.reservation_code, `${fullName} (${extraGuest.id_number || 'Kimliksiz'})`);
                        }
                        const nextCnt = Math.max(1, (activeRes.reservation_guests?.length || guests.filter((gx) => gx.reservation_id === activeRes.id).length) + 1);
                        if (nextCnt > Number(activeRes.guest_count || 0)) {
                          const syncRes = await portalExec('update_res_details', { reservation_id: activeRes.id, guest_count: nextCnt });
                          if (!syncRes) {
                            await supabase.from('reservations').update({ guest_count: nextCnt }).eq('id', activeRes.id);
                          }
                        }
                        setExtraGuest({ first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', vehicle_plate: '', gender: 'kadin', age: '', birth_date: '', nationality: 'TÜRKİYE', phone: '', id_document_path: '' });
                        setStatusMsg('Misafir KBS bilgileriyle odaya eklendi.');
                        loadAll();
                      }}
                      className="rounded-2xl bg-white/[0.06] border border-emerald-400/20 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-emerald-300">+ Yeni Misafir / KBS Kişi Box Ekle</span>
                        <label className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold cursor-pointer flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5" /> 📷 Kimlik / Pasaport Tara (Oto-Doldur)
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={async (ev) => {
                              if (!ev.target.files?.length) return;
                              try {
                                const res = await scanIdDocuments(ev.target.files, setScanProgress);
                                setScanProgress('');
                                if (!res) return;
                                setExtraGuest((prev) => ({
                                  ...prev,
                                  first_name: res.first_name || prev.first_name,
                                  last_name: res.last_name || prev.last_name,
                                  id_type: res.id_type || prev.id_type,
                                  id_number: res.id_number || prev.id_number,
                                  birth_date: res.birth_date || prev.birth_date,
                                  gender: res.gender !== 'belirtilmedi' ? res.gender : prev.gender,
                                  nationality: res.nationality || prev.nationality,
                                  id_document_path: res.id_document_path || prev.id_document_path,
                                }));
                              } catch { setScanProgress(''); }
                            }}
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                        <input required placeholder="Adı" value={extraGuest.first_name} onChange={(e) => setExtraGuest({ ...extraGuest, first_name: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <input required placeholder="Soyadı" value={extraGuest.last_name} onChange={(e) => setExtraGuest({ ...extraGuest, last_name: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <select value={extraGuest.id_type} onChange={(e) => setExtraGuest({ ...extraGuest, id_type: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                          <option value="TC_KIMLIK">T.C. Kimlik</option><option value="PASAPORT">Pasaport / ID</option><option value="EHLIYET">Ehliyet</option>
                        </select>
                        <input required placeholder="T.C. / Pasaport / ID No" value={extraGuest.id_number} onChange={(e) => setExtraGuest({ ...extraGuest, id_number: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white font-mono" />
                        <input type="date" value={extraGuest.birth_date || ''} onChange={(e) => setExtraGuest({ ...extraGuest, birth_date: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <input placeholder="Uyruk (TÜRKİYE...)" value={extraGuest.nationality} onChange={(e) => setExtraGuest({ ...extraGuest, nationality: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <input placeholder="Telefon" value={extraGuest.phone} onChange={(e) => setExtraGuest({ ...extraGuest, phone: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <input placeholder="Araç Plaka (Ops.)" value={extraGuest.vehicle_plate} onChange={(e) => setExtraGuest({ ...extraGuest, vehicle_plate: e.target.value })} className="rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                        <select value={extraGuest.gender} onChange={(e) => setExtraGuest({ ...extraGuest, gender: e.target.value })} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                          <option value="kadin">Kadın / Kız</option><option value="erkek">Erkek</option><option value="belirtilmedi">Diğer</option>
                        </select>
                        <button type="submit" className="rounded-lg bg-emerald-500 text-black font-bold py-1.5">+ Kişi Ekle</button>
                      </div>
                    </form>
                  </div>

                  {/* Akıllı Oda Taşıma & Kişi Transferi (Toplu veya Kişi Seçerek + Çakışma Uyarılı) */}
                  <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-amber-300">🔄 Akıllı Oda Taşıma &amp; Kişi Transferi</span>
                      {Number(activeRes.remaining_balance || 0) > 0 && (
                        <button type="button" onClick={() => collectReservationBalance(activeRes)} className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold">
                          Kalan {sym}{activeRes.remaining_balance} Tam Tahsil Et
                        </button>
                      )}
                    </div>

                    {(activeRes.reservation_guests || []).length > 0 && (

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-gray-400">Taşınacak Kişiler:</span>
                        {(activeRes.reservation_guests || []).map((g) => {
                          const checked = moveGuestIds.includes(g.id);
                          return (
                            <label key={g.id} className={`px-2.5 py-1 rounded-full cursor-pointer border transition flex items-center gap-1.5 ${checked ? 'bg-amber-400/25 border-amber-400 text-amber-200 font-bold' : 'bg-white/5 border-white/10 text-gray-300'}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => setMoveGuestIds((prev) => checked ? prev.filter((id) => id !== g.id) : [...prev, g.id])}
                                className="accent-amber-400"
                              />
                              <span>{g.full_name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {(() => {
                      const targetRoomObj = rooms.find((r) => r.id === Number(moveTargetRoom));
                      const targetConflict = Number(moveTargetRoom) !== rm?.id
                        ? reservations.find((r) => r.room_id === Number(moveTargetRoom) && r.status !== 'cancelled' && r.check_in < activeRes.check_out && r.check_out > activeRes.check_in)
                        : null;
                      const targetGuestLabel = targetConflict
                        ? (targetConflict.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || targetConflict.raw_excel_text || targetConflict.notes || targetConflict.reservation_code)
                        : '';
                      const selectedIds = moveGuestIds.length > 0 ? moveGuestIds : (activeRes.reservation_guests || []).map((g) => g.id);

                      return (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <select value={moveTargetRoom} onChange={(e) => setMoveTargetRoom(Number(e.target.value))} className="rounded-lg bg-black/60 border border-white/15 px-3 py-1.5 text-white">
                              {rooms.filter((r) => r.id !== rm?.id).map((r) => <option key={r.id} value={r.id}>{r.name || `Oda ${r.room_number}`}</option>)}
                            </select>
                            {!targetConflict ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const { error } = await supabase.from('reservations').update({
                                      room_id: Number(moveTargetRoom),
                                      notes: `${activeRes.notes || ''} | Oda ${rm?.room_number} → Oda ${targetRoomObj?.room_number} toplu taşındı`.trim(),
                                    }).eq('id', activeRes.id);
                                    if (error) { setStatusMsg(`Taşıma hatası: ${error.message}`); return; }
                                    await recordStaffAction('ODA_TOPLU_TASI', activeRes.reservation_code, `Oda ${rm?.room_number} → Oda ${targetRoomObj?.room_number}`);
                                    setMoveGuestIds([]);
                                    setSelectedRoomModal(Number(moveTargetRoom));
                                    setStatusMsg(`Tüm oda ve içindeki tüm kişiler Oda ${targetRoomObj?.room_number}'e taşındı.`);
                                    await loadAll();
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-bold"
                                >
                                  Tüm Odayı &amp; Kişileri Taşı
                                </button>
                                {moveGuestIds.length > 0 && moveGuestIds.length < (activeRes.reservation_guests || []).length && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const splitCode = `SPLIT-${todayStr.replace(/-/g, '')}-R${targetRoomObj?.room_number}-${Math.floor(100 + Math.random() * 899)}`;
                                      const { data: newSplit, error: spErr } = await supabase.from('reservations').insert({
                                        reservation_code: splitCode,
                                        room_id: Number(moveTargetRoom),
                                        check_in: activeRes.check_in,
                                        check_out: activeRes.check_out,
                                        channel: activeRes.channel,
                                        status: activeRes.status,
                                        guest_count: selectedIds.length,
                                        guest_paid_total: 0,
                                        paid_amount: 0,
                                        notes: `Oda ${rm?.room_number}'den ayrılan ${selectedIds.length} kişi`,
                                      }).select().single();
                                      if (spErr || !newSplit) { setStatusMsg(`Kişi taşıma hatası: ${spErr?.message}`); return; }
                                      await supabase.from('reservation_guests').update({ reservation_id: newSplit.id }).in('id', selectedIds);
                                      await recordStaffAction('KISI_ODA_TASI', splitCode, `${selectedIds.length} kişi Oda ${targetRoomObj?.room_number}'e aktarıldı`);
                                      setMoveGuestIds([]);
                                      setSelectedRoomModal(Number(moveTargetRoom));
                                      setStatusMsg(`${selectedIds.length} seçili kişi Oda ${targetRoomObj?.room_number}'e taşındı.`);
                                      await loadAll();
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-black font-bold"
                                  >
                                    Seçili {moveGuestIds.length} Kişiyi Yeni Odaya Taşı
                                  </button>
                                )}
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (selectedIds.length === 0) { setStatusMsg('Hedef odada zaten rezervasyon var; taşınacak kişi bulunamadı.'); return; }
                                  const selectedNames = (activeRes.reservation_guests || []).filter((g) => selectedIds.includes(g.id)).map((g) => g.full_name).join(', ');
                                  setConfirmAction({
                                    title: `⚠️ Dolu Odaya Kişi Ekleme / Birleştirme`,
                                    message: `Hedef oda (${targetRoomObj?.name || `Oda ${targetRoomObj?.room_number}`}) şu an "${targetGuestLabel}" tarafından dolu (${targetConflict.check_in} → ${targetConflict.check_out}).`,
                                    details: `Taşınacak Kişiler (${selectedIds.length}): ${selectedNames}`,
                                    confirmLabel: `Yine de Ekle / Birleştir (${selectedIds.length} Kişi)`,
                                    tone: 'rose',
                                    onConfirm: async () => {
                                      await supabase.from('reservation_guests').update({ reservation_id: targetConflict.id, is_primary_guest: false }).in('id', selectedIds);
                                      await supabase.from('reservations').update({ guest_count: Number(targetConflict.guest_count || 1) + selectedIds.length }).eq('id', targetConflict.id);
                                      await recordStaffAction('ODA_BIRLESTIR', targetConflict.reservation_code, `${selectedIds.length} kişi Oda ${rm?.room_number} → Oda ${targetRoomObj?.room_number} eklendi`);
                                      setMoveGuestIds([]);
                                      setSelectedRoomModal(Number(moveTargetRoom));
                                      setStatusMsg(`${selectedIds.length} kişi Oda ${targetRoomObj?.room_number}'deki ${targetGuestLabel} kaydına eklendi!`);
                                      await loadAll();
                                    },
                                  });
                                }}
                                className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold"
                              >
                                ⚠️ Yine de Ekle / Birleştir ({selectedIds.length} Kişi)
                              </button>
                            )}
                          </div>
                          {targetConflict && (
                            <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-2 text-[11px] text-rose-200">
                              ⚠️ <strong>Uyarı:</strong> Hedef oda ({targetRoomObj?.name || `Oda ${targetRoomObj?.room_number}`}) şu an <strong>{targetGuestLabel}</strong> ({targetConflict.check_in} → {targetConflict.check_out}) tarafından dolu! Seçtiğiniz kişileri yine de bu odaya ekleyebilirsiniz.
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 space-y-2.5 text-emerald-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>Bu oda bugün ({todayStr}) müsait • {getNightlyPriceForDate(rm, todayStr) > 0 ? `₺${getNightlyPriceForDate(rm, todayStr).toLocaleString('tr-TR')}/gece` : 'Fiyat tanımlanmamış'}</span>
                    </div>
                    <div className="pt-2 border-t border-emerald-400/20 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-rose-200 font-bold">🔒 Satışa Kapat (Blokaj):</span>
                      {[
                        { label: '1 Gün', days: 1 },
                        { label: '1 Hafta', days: 7 },
                        { label: '1 Ay (30 Gün)', days: 30 },
                        { label: '3 Ay (90 Gün)', days: 90 },
                      ].map((blk) => (
                        <button
                          key={blk.label}
                          type="button"
                          onClick={async () => {
                            const ci = newRes.check_in || todayStr;
                            const co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + blk.days * 86400000));
                            const blkCode = `BLK-${ci.replace(/-/g, '')}-R${rm.room_number}-${Math.floor(100 + Math.random() * 899)}`;
                            const blkNote = `Yönetim Blokajı (${blk.label})`;
                            const pRes = await portalExec('create_reservation', {
                              reservation_code: blkCode,
                              room_id: rm.id,
                              check_in: ci,
                              check_out: co,
                              channel: 'walk_in',
                              status: 'blocked',
                              guest_count: 1,
                              guest_paid_total: 0,
                              paid_amount: 0,
                              payment_collector: 'unpaid',
                              currency: 'TRY',
                              notes: blkNote,
                            });
                            if (pRes) {
                              if (pRes.error) { setStatusMsg(`Blokaj hatası: ${pRes.error.message}`); return; }
                            } else {
                              const { error } = await supabase.from('reservations').insert({
                                reservation_code: blkCode,
                                room_id: rm.id,
                                check_in: ci,
                                check_out: co,
                                channel: 'walk_in',
                                status: 'blocked',
                                notes: blkNote,
                              });
                              if (error) { setStatusMsg(`Blokaj hatası: ${error.message}`); return; }
                              await recordStaffAction('BLOKAJ_KAPAT', `Oda ${rm.room_number}`, `${blk.label} (${ci} → ${co})`);
                            }
                            setStatusMsg(`🔒 Oda ${rm.room_number} ${blk.label} boyunca (${ci} → ${co}) satışa kapatıldı.`);
                            setSelectedRoomModal(null);
                            await loadAll();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-rose-200 font-semibold"
                        >
                          {blk.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const suspendedForRoom = reservations.filter((r) => Number(r.room_id) === Number(rm?.id) && r.status === 'no_show' && r.check_out >= todayStr);
                    if (suspendedForRoom.length === 0) return null;
                    return (
                      <div className="rounded-2xl bg-purple-500/15 border border-purple-400/40 p-3.5 space-y-2 text-xs">
                        <div className="font-bold text-purple-200">👻 Bu Odada Askıda / Gelmedi Bekleyen Kayıtlar ({suspendedForRoom.length})</div>
                        {suspendedForRoom.map((sr) => {
                          const sGuests = sr.reservation_guests?.length ? sr.reservation_guests : guests.filter((g) => g.reservation_id === sr.id);
                          const sName = sGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || sr.reservation_code;
                          return (
                            <div key={`susp-${sr.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/35 border border-white/10 p-2.5">
                              <div className="min-w-0">
                                <div className="font-bold text-white truncate">{sName}</div>
                                <div className="text-[11px] text-gray-300">{fmtDateTR(sr.check_in)} → {fmtDateTR(sr.check_out)} • {sr.reservation_code}</div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await quickFixReservation(sr, { status: 'checked_in' }, `${sName} askıdan çıkarılıp Oda ${rm.room_number}'a alındı`);
                                    setSelectedRoomModal(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-[11px]"
                                >
                                  🏨 Askıdan Çıkar &amp; Odaya Al
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await quickFixReservation(sr, { status: 'confirmed' }, `${sName} rezerve durumuna alındı`);
                                    setSelectedRoomModal(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/40 text-sky-200 font-bold text-[11px]"
                                >
                                  📅 Rezerve Yap
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  <form
                    onSubmit={async (e) => {
                      await handleCreateReservation(e);
                      setSelectedRoomModal(null);
                    }}
                    className="rounded-2xl bg-white/[0.06] border border-white/10 p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-amber-300">⚡ Oda {rm?.room_number} İçin Hızlı Satış / Aylık &amp; Günlük Rezervasyon</div>
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        {[
                          { label: '1 Gece', days: 1 },
                          { label: '2 Gece', days: 2 },
                          { label: '3 Gece', days: 3 },
                          { label: '1 Hafta', days: 7 },
                          { label: '1 Ay (30g)', days: 30 },
                          { label: '3 Ay (90g)', days: 90 },
                        ].map((dur) => (
                          <button
                            key={dur.label}
                            type="button"
                            onClick={() => {
                              const ci = newRes.check_in || todayStr;
                              const co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + dur.days * 86400000));
                              setNewRes({
                                ...newRes,
                                room_id: rm.id,
                                check_in: ci,
                                check_out: co,
                                guest_paid_total: calcRoomStayPrice(rm.id, ci, co),
                              });
                            }}
                            className="px-2 py-1 rounded bg-white/10 hover:bg-emerald-500 hover:text-black text-emerald-200 font-bold transition"
                          >
                            {dur.label}
                          </button>
                        ))}
                        <div className="flex items-center gap-1 bg-black/35 border border-emerald-400/35 rounded-lg px-1.5 py-0.5">
                          <input
                            type="number"
                            min="1"
                            max="365"
                            value={manualDaysVal}
                            onChange={(e) => setManualDaysVal(e.target.value)}
                            className="w-10 bg-transparent text-white font-bold text-[10px] focus:outline-none text-center"
                            title="Manuel gece sayısı"
                          />
                          <span className="text-[10px] text-gray-300">Gün</span>
                          <button
                            type="button"
                            onClick={() => {
                              const n = Math.max(1, Math.min(365, Number(manualDaysVal) || 1));
                              const ci = newRes.check_in || todayStr;
                              const co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + n * 86400000));
                              setNewRes({
                                ...newRes,
                                room_id: rm.id,
                                check_in: ci,
                                check_out: co,
                                guest_paid_total: calcRoomStayPrice(rm.id, ci, co),
                              });
                            }}
                            className="px-1.5 py-0.5 rounded bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-[10px]"
                          >
                            Seç
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                      <label className="space-y-1">
                        <span className="text-gray-400">📥 Giriş Tarihi</span>
                        <input type="date" value={newRes.check_in} onChange={(e) => setNewRes({ ...newRes, check_in: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-gray-400">📤 Çıkış Tarihi</span>
                        <input type="date" value={newRes.check_out} onChange={(e) => setNewRes({ ...newRes, check_out: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-gray-400">👤 Misafir Ad Soyad (Zorunlu)</span>
                        <input required placeholder="Ad Soyad" value={newRes.guest_name} onChange={(e) => setNewRes({ ...newRes, guest_name: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-gray-400">📞 Telefon (İsteğe Bağlı)</span>
                        <input placeholder="+90 5XX..." value={newRes.phone} onChange={(e) => setNewRes({ ...newRes, phone: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-gray-400">🌐 Satış Kanalı</span>
                        <select value={newRes.channel} onChange={(e) => setNewRes({ ...newRes, channel: e.target.value })} className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white">
                          <option value="direct">Otel Müşterisi</option><option value="phone">Rezervasyon Hattı</option><option value="whatsapp">WhatsApp</option><option value="walk_in">Elden / Walk-in</option><option value="airbnb">Airbnb</option><option value="expedia">Expedia</option><option value="booking">Booking.com</option><option value="corporate">Kurumsal / VIP</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-gray-400">💳 Ödeme Biçimi</span>
                        <select value={newRes.payment_collector} onChange={(e) => setNewRes({ ...newRes, payment_collector: e.target.value })} className="w-full rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white">
                          <option value="hotel_cash">Nakit</option><option value="hotel_pos">POS / Kart</option><option value="hotel_iban_gulex">🏢 Şirket IBAN</option><option value="hotel_iban_nurcan">👤 Şahıs IBAN</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-amber-300 font-semibold">💰 Toplam Konaklama Tutarı (₺)</span>
                        <input type="number" placeholder="Örn: 4000" value={newRes.guest_paid_total} onChange={(e) => setNewRes({ ...newRes, guest_paid_total: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-amber-400/30 px-2.5 py-1.5 text-white font-bold" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-emerald-300 font-semibold">💵 Alınan Peşinat (₺)</span>
                        <input type="number" placeholder="Örn: 1000" value={newRes.paid_amount} onChange={(e) => setNewRes({ ...newRes, paid_amount: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-emerald-400/30 px-2.5 py-1.5 text-white font-bold" />
                      </label>
                      <label className="space-y-1">
                        <span className="text-sky-300 font-semibold">📅 Ödeme Tarihi</span>
                        <input type="date" value={newRes.payment_date || todayStr} onChange={(e) => setNewRes({ ...newRes, payment_date: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-sky-400/30 px-2.5 py-1.5 text-white" />
                      </label>
                    </div>
                    <label className="block space-y-1 text-[11px]">
                      <span className="text-gray-400">👥 Odadaki Diğer Kişiler (varsa virgülle ayırın)</span>
                      <input placeholder="Örn: Ahmet Yılmaz, Ayşe Yılmaz" value={newRes.other_guests} onChange={(e) => setNewRes({ ...newRes, other_guests: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2.5 py-1.5 text-white" />
                    </label>
                    {(() => {
                      const conflict = getDateConflict(rm?.id, newRes.check_in, newRes.check_out);
                      return renderConflictResolverBox(conflict, newRes.check_in, newRes.check_out, (altRm) => {
                        setNewRes((prev) => ({
                          ...prev,
                          room_id: altRm.id,
                          guest_paid_total: calcRoomStayPrice(altRm.id, prev.check_in, prev.check_out),
                        }));
                        setSelectedRoomModal(altRm.id);
                      });
                    })()}
                    <button type="submit" disabled={Boolean(getDateConflict(rm?.id, newRes.check_in, newRes.check_out))} className="w-full py-2.5 rounded-xl bg-emerald-500 disabled:bg-gray-600 disabled:text-gray-300 text-black font-bold">
                      Oda {rm?.room_number}'i Doldur &amp; Takvimi Kilitle
                    </button>
                  </form>
                </div>
              )}

              {upcomingRes.length > 0 && (
                <div className="pt-3 border-t border-amber-400/25 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-amber-300 text-sm flex items-center gap-1.5">📅 Yaklaşan Rezervasyonlar ({upcomingRes.length})</div>
                    <span className="text-[10px] text-amber-200/80">Bu tarihler takvimde kilitlidir</span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {upcomingRes.map((u) => {
                      const uGuests = u.reservation_guests?.map((g) => g.full_name).filter(Boolean).join(' & ') || u.raw_excel_text || u.notes || u.reservation_code;
                      const uNights = Math.max(1, Math.round((new Date(u.check_out) - new Date(u.check_in)) / 86400000));
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setFocusedResId(u.id);
                            roomModalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="rounded-2xl bg-gradient-to-br from-amber-500/15 to-black/50 border border-amber-400/40 hover:border-amber-300 hover:-translate-y-0.5 p-3.5 space-y-1.5 shadow text-left transition cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-bold text-[10px]">{u.check_in} → {u.check_out} ({uNights} Gece)</span>
                            <span className="px-2 py-0.5 rounded bg-white/10 text-emerald-300 font-bold uppercase text-[10px]">{u.channel}</span>
                          </div>
                          <div className="font-bold text-white truncate" title={uGuests}>{uGuests}</div>
                          <div className="text-[10px] text-gray-300 flex justify-between">
                            <span>👥 {u.guest_count || 1} Kişi • {u.status === 'blocked' ? '🔒 Blokaj' : '📅 Onaylı'}</span>
                            <span className="text-amber-300 underline font-semibold">Detay &amp; Düzenle →</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-gray-300 pt-1 border-t border-white/10">
                            <span>Toplam: <strong className="text-white">{currencySymbol(u.currency)}{u.guest_paid_total}</strong></span>
                            <span>Alınan: <strong className="text-emerald-300">{currencySymbol(u.currency)}{u.paid_amount}</strong></span>
                            <span>Kalan: <strong className={Number(u.remaining_balance || 0) > 0 ? 'text-rose-300' : 'text-emerald-300'}>{currencySymbol(u.currency)}{u.remaining_balance}</strong></span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* B3: Oda Tüm Hareket & Rezervasyon Geçmişi (Giriş • Çıkış • Askıda • İptal) */}
              {(() => {
                const roomPool = historyReservations.length > 0 ? historyReservations : reservations;
                const roomHistory = roomPool
                  .filter((r) => Number(r.room_id) === Number(selectedRoomModal) && r.status !== 'blocked')
                  .sort((a, b) => String(b.check_in || '').localeCompare(String(a.check_in || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')))
                  .slice(0, 40);
                if (roomHistory.length === 0) return null;
                return (
                  <div className="pt-3 border-t border-white/10 space-y-2">
                    <div className="font-bold text-gray-200 text-xs flex items-center justify-between">
                      <span>📜 Oda {rm?.room_number} Tüm Hareket &amp; Rezervasyon Geçmişi ({roomHistory.length} Kayıt)</span>
                      <span className="text-[10px] text-gray-400">Giriş • Çıkış • Askıda • İptal</span>
                    </div>
                    <div className="max-h-60 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.05] divide-y divide-white/10 text-[11px]">
                      {roomHistory.map((hr) => {
                        const hrGuests = hr.reservation_guests?.length ? hr.reservation_guests : guests.filter((g) => g.reservation_id === hr.id);
                        const hrName = hrGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || hr.raw_excel_text || hr.reservation_code;
                        const stBadge = hr.status === 'checked_in'
                          ? { t: '🏨 Odada', c: 'bg-rose-500/25 text-rose-200' }
                          : hr.status === 'confirmed'
                          ? { t: '📅 Rezerve', c: 'bg-sky-500/25 text-sky-200' }
                          : hr.status === 'no_show'
                          ? { t: '👻 Askıda', c: 'bg-purple-500/25 text-purple-200' }
                          : hr.status === 'cancelled'
                          ? { t: '❌ İptal', c: 'bg-gray-500/30 text-gray-300 line-through' }
                          : { t: '✅ Çıkış Yaptı', c: 'bg-emerald-500/20 text-emerald-200' };
                        return (
                          <div key={`hr-${hr.id}`} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${stBadge.c}`}>{stBadge.t}</span>
                                <span className="font-bold text-white truncate">{hrName}</span>
                                {isShortStayRes(hr) && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 text-[9px] font-bold">
                                    ⏱️ {hr.check_in_time || '12:00'}→{hr.check_out_time || '11:00'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-gray-400">
                                {fmtDateTR(hr.check_in)} → {fmtDateTR(hr.check_out)} • {getChannelLabel(hr.channel)} • {hr.reservation_code}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-emerald-300 font-bold">{currencySymbol(hr.currency)}{Number(hr.guest_paid_total || 0).toLocaleString('tr-TR')}</span>
                              {(hr.status === 'no_show' || hr.status === 'checked_out' || hr.status === 'cancelled') && hr.check_out >= todayStr && (
                                <button
                                  type="button"
                                  onClick={() => quickFixReservation(hr, { status: 'checked_in' }, `${hrName} Oda ${rm?.room_number}'a geri alındı`)}
                                  className="px-2 py-0.5 rounded bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-200 font-bold text-[10px]"
                                  title="Odaya geri al (Check-in)"
                                >
                                  ↩️ Geri Al
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            
          </div>
        );
      })()}

      {/* KPI KUTU DETAY MODALI (TÜM 9 KUTU İÇİN ŞIK DETAY) */}
      {activeKpiModal && (() => {
        const occupiedRooms = rooms.filter((rm) => reservations.some((r) => r.room_id === rm.id && isResActiveNow(r)));
        const vacantRooms = rooms.filter((rm) => rm.housekeeping_status === 'clean' && !reservations.some((r) => r.room_id === rm.id && isResActiveNow(r)));
        const cleaningRooms = rooms.filter((rm) => rm.housekeeping_status !== 'clean');
        const todayInRows = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.check_in === todayStr);
        const todayOutRows = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && (r.check_out === todayStr || r.payment_breakdown?.actual_check_out_date === todayStr));
        const todayOrders = orders.filter((o) => String(o.created_at || '').slice(0, 10) === todayStr);
        const todayLedgerIn = ledger.filter((l) => l.entry_date === todayStr && l.entry_type === 'gelir');
        const monthRes = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && getRevenueMonthPrefix(r) === activeMonthPrefix && isRevenueSinceTakeover(r));
        const expediaDeferredThisMonth = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && String(r.check_in || '').startsWith(activeMonthPrefix) && isExpediaDeferred(r) && isRevenueSinceTakeover(r));
        const titleMap = {
          rooms: `Toplam Oda Listesi (${rooms.length} Suit)`,
          occupied: `Bugün Dolu Odalar (${occupiedToday}/${rooms.length || 10} • %${occupancyPct})`,
          vacant: `Boş & Temiz Hazır Odalar (${vacantCleanCount} Oda)`,
          cleaning: `Temizlik / Bakım Bekleyen Odalar (${dirtyCount} Oda)`,
          checkin: `Bugün Giriş Yapacaklar (${todayInCount} Giriş)`,
          checkout: `Bugün Çıkış Yapacaklar (${todayOutCount} Çıkış)`,
          movement: `Bugünkü Tüm Hareket (${todayInCount} Giriş / ${todayOutCount} Çıkış)`,
          daily: `Günlük Otel + Arka Bahçe Gelir Detayı (₺${dailyIncome.toLocaleString('tr-TR')})`,
          monthly: `Aylık Ciro & Döviz Dağılımı (${activeMonthPrefix})`,
          remaining: `Kalan Tahsilat Detayı (${remainingRows.length} Rezervasyon)`,
        };
        return (
          <div
            onClick={(e) => { if (e.target === e.currentTarget) setActiveKpiModal(null); }}
            className="fixed inset-0 z-50 bg-[#0b1326]/75 backdrop-blur-md flex items-end sm:items-center justify-center p-1.5 sm:p-4"
          >
            <div className="max-w-5xl w-full rounded-3xl bg-gradient-to-br from-[#1b305c] to-[#142344] border border-amber-400/35 p-3.5 sm:p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto overflow-x-hidden break-words shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">CANLI ÖZET TABLOSU</span>
                  <h3 className="font-serif text-xl font-bold text-white">{titleMap[activeKpiModal]}</h3>
                </div>
                <button type="button" onClick={() => setActiveKpiModal(null)} className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0 transition" aria-label="Kapat">✕</button>
              </div>

              {/* Akıllı KPI Sekme Geçiş Barı */}
              <div className="flex flex-wrap gap-1.5 pb-1">
                {[
                  { id: 'rooms', label: `🏨 Odalar (${rooms.length})` },
                  { id: 'occupied', label: `🟢 Dolu (${occupiedToday})` },
                  { id: 'vacant', label: `⚪ Boş (${vacantCleanCount})` },
                  { id: 'cleaning', label: `🧹 Temizlik (${dirtyCount})` },
                  { id: 'checkin', label: `🛎️ Giriş (${todayInCount})` },
                  { id: 'checkout', label: `🚪 Çıkış (${todayOutCount})` },
                  { id: 'movement', label: '🔄 Hareket' },
                  ...(isPatron ? [
                    { id: 'daily', label: '💵 Günlük' },
                    { id: 'monthly', label: '📈 Aylık Ciro' },
                  ] : []),
                  { id: 'remaining', label: `💳 Kalan (${remainingRows.length})` },
                ].map((kt) => (
                  <button
                    key={kt.id}
                    type="button"
                    onClick={() => setActiveKpiModal(kt.id)}
                    className={`px-3 py-1.5 rounded-full whitespace-nowrap font-semibold transition ${
                      activeKpiModal === kt.id ? 'bg-emerald-500 text-black font-bold shadow' : 'bg-white/[0.05] hover:bg-white/10 text-gray-300 border border-white/10'
                    }`}
                  >
                    {kt.label}
                  </button>
                ))}
              </div>

              {(activeKpiModal === 'rooms' || activeKpiModal === 'occupied' || activeKpiModal === 'vacant' || activeKpiModal === 'cleaning') && (() => {
                const list = activeKpiModal === 'rooms' ? rooms : activeKpiModal === 'occupied' ? occupiedRooms : activeKpiModal === 'vacant' ? vacantRooms : cleaningRooms;
                return list.length === 0 ? (
                  <div className="rounded-xl bg-emerald-500/15 p-4 text-emerald-200">Bu kategoride bekleyen oda bulunmuyor — tüm odalar hazır!</div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.06]">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                        <tr>
                          <th className="py-2.5 px-3">Oda Adı</th>
                          <th className="py-2.5 px-3">Durum</th>
                          <th className="py-2.5 px-3">Misafir / Konaklayan</th>
                          <th className="py-2.5 px-3">Çıkış Tarihi</th>
                          <th className="py-2.5 px-3">Fiyat / Kalan</th>
                          <th className="py-2.5 px-3 text-right">İşlem</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {list.map((rm) => {
                          const rRes = reservations.find((r) => r.room_id === rm.id && isResActiveNow(r));
                          const gNames = rRes ? (guests.filter((g) => g.reservation_id === rRes.id).map((g) => g.full_name).join(' & ') || rRes.raw_excel_text || rRes.notes) : 'Müsait Suit';
                          return (
                            <tr key={rm.id} onClick={() => { setActiveKpiModal(null); setSelectedRoomModal(rm.id); }} className="hover:bg-white/[0.04] cursor-pointer transition">
                              <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  {renderRoomThumb(rm.room_number || rm.id, 'w-8 h-8')}
                                  <span>{rm.name || `Oda ${rm.room_number}`}</span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${rRes ? 'bg-amber-400/20 text-amber-300' : rm.housekeeping_status === 'clean' ? 'bg-emerald-500/20 text-emerald-300' : rm.housekeeping_status === 'dirty' ? 'bg-purple-500/20 text-purple-300' : 'bg-amber-500/20 text-amber-300'}`}>
                                  {rRes ? 'Dolu' : rm.housekeeping_status === 'clean' ? 'Boş & Temiz' : rm.housekeeping_status === 'dirty' ? '🧹 Temizlik' : '🔧 Bakımda'}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-gray-200 min-w-[200px]">{gNames}</td>
                              <td className="py-2.5 px-3 text-amber-200 whitespace-nowrap">{rRes ? rRes.check_out : '—'}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                {rRes ? (
                                  <span className={Number(rRes.remaining_balance || 0) > 0 ? 'text-rose-300 font-bold' : 'text-emerald-300'}>
                                    Kalan: {currencySymbol(rRes.currency)}{rRes.remaining_balance}
                                  </span>
                                ) : (
                                  <span className="text-gray-300">₺{rm.weekday_price}/gece</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {activeKpiModal === 'cleaning' ? (
                                  <button type="button" onClick={(e) => { e.stopPropagation(); updateHkStatus(rm.id, 'clean'); }} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold">Temizle ✓</button>
                                ) : (
                                  <span className="text-amber-300 underline font-semibold">Oda Detayı →</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              {(activeKpiModal === 'checkin' || activeKpiModal === 'checkout' || activeKpiModal === 'movement') && (
                <div className={activeKpiModal === 'movement' ? 'grid lg:grid-cols-2 gap-4' : 'space-y-3'}>
                  {/* SOLDA: BUGÜN ÇIKIŞ YAPACAKLAR */}
                  {(activeKpiModal === 'checkout' || activeKpiModal === 'movement') && (
                    <div className="rounded-2xl border border-sky-400/25 bg-white/[0.06] overflow-hidden">
                      <div className="px-4 py-2.5 bg-sky-500/10 border-b border-sky-400/20 font-bold text-sky-300 flex justify-between">
                        <span>🚪 Bugün Çıkış Yapacaklar</span>
                        <span>{todayOutRows.length} Oda</span>
                      </div>
                      {todayOutRows.length === 0 ? (
                        <div className="p-4 text-gray-400">Bugün çıkış kaydı yok.</div>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead className="text-gray-400 border-b border-white/10">
                            <tr><th className="py-2 px-3">Oda</th><th className="py-2 px-3">Misafir</th><th className="py-2 px-3">Kalan</th><th className="py-2 px-3 text-right">İşlem</th></tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {todayOutRows.map((r) => {
                              const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                              const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                              const pb = r.payment_breakdown || {};
                              return (
                                <tr key={r.id} className="hover:bg-white/[0.03]">
                                  <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                                    <div className="flex items-center gap-2">
                                      {renderRoomThumb(r.rooms?.room_number || r.room_id, 'w-8 h-8')}
                                      <div>
                                        <div>Oda {r.rooms?.room_number || r.room_id}</div>
                                        <div className="text-[10px] font-normal text-gray-400">Çıkış: {r.check_out_time || '11:00'}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-gray-200">
                                    <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                                      <span>{gFull}</span>
                                      {r.status === 'checked_out' && pb.early_checkout && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                                          ⚡ Erken Çıkış{pb.original_check_out ? ` (Plan: ${fmtDateTR(pb.original_check_out)})` : ''}
                                        </span>
                                      )}
                                      {isShortStayRes(r) && (() => {
                                        const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                                        const kbsOk = rG.length > 0 && rG.every((g) => g.id_number && g.kbs_reported);
                                        return (
                                          <>
                                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[10px] font-bold">
                                              ⏱️ Kısa / Saatlik ({r.check_in_time || '12:00'}→{r.check_out_time || '11:00'})
                                            </span>
                                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${kbsOk ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' : 'bg-rose-500/20 border-rose-400/40 text-rose-200'}`}>
                                              {kbsOk ? '✅ KBS Yapıldı' : '🚨 KBS Yapılmadı'}
                                            </span>
                                          </>
                                        );
                                      })()}
                                    </div>
                                    <div className="text-[11px] text-gray-400">
                                      {getChannelLabel(r.channel)} • {pb.confirmation_code || r.reservation_code} • 👥 {r.guest_count || 1} kişi
                                      {pb.door_code ? ` • 🔑 ${pb.door_code}` : ''}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 font-bold text-rose-300 whitespace-nowrap">
                                {currencySymbol(r.currency)}{r.remaining_balance}
                                {(r.currency === 'EUR' || r.currency === 'USD') && Number(r.folio_extras_total || 0) > 0 ? ` + ₺${r.folio_extras_total}` : ''}
                              </td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {r.status === 'checked_out' ? (
                                      <span className="px-2.5 py-1 rounded-lg bg-white/10 text-emerald-300 font-bold">🚪 Çıkış Yapıldı ✓</span>
                                    ) : (
                                      <button type="button" onClick={() => updateReservationStatus(r, 'checked_out')} className="px-2.5 py-1 rounded-lg bg-orange-400 text-black font-bold">Check-out</button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* SAĞDA: BUGÜN GİRİŞ YAPACAKLAR */}
                  {(activeKpiModal === 'checkin' || activeKpiModal === 'movement') && (
                    <div className="rounded-2xl border border-amber-400/25 bg-white/[0.06] overflow-hidden">
                      <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-400/20 font-bold text-amber-300 flex justify-between">
                        <span>🛎️ Bugün Giriş Yapacaklar</span>
                        <span>{todayInRows.length} Oda</span>
                      </div>
                      {todayInRows.length === 0 ? (
                        <div className="p-4 text-gray-400">Bugün giriş kaydı yok.</div>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead className="text-gray-400 border-b border-white/10">
                            <tr><th className="py-2 px-3">Oda</th><th className="py-2 px-3">Misafir / Detay</th><th className="py-2 px-3">Çıkış</th><th className="py-2 px-3 text-right">İşlem</th></tr>
                          </thead>
                          <tbody className="divide-y divide-white/5">
                            {todayInRows.map((r) => {
                              const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                              const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.channel;
                              const pb = r.payment_breakdown || {};
                              const nights = Math.max(1, Math.round((new Date(`${r.check_out}T12:00:00`) - new Date(`${r.check_in}T12:00:00`)) / 86400000));
                              return (
                                <tr key={r.id} className="hover:bg-white/[0.03]">
                                  <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                                    <div className="flex items-center gap-2">
                                      {renderRoomThumb(r.rooms?.room_number || r.room_id, 'w-8 h-8')}
                                      <div>
                                        <div>Oda {r.rooms?.room_number || r.room_id}</div>
                                        <div className="text-[10px] font-normal text-emerald-300">Giriş: {r.check_in_time || '13:00'}</div>
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-gray-200">
                                    <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                                      <span>{gFull}</span>
                                      {r.status === 'checked_out' && pb.early_checkout && (
                                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                                          ⚡ Erken Çıkış{pb.original_check_out ? ` (Plan: ${fmtDateTR(pb.original_check_out)})` : ''}
                                        </span>
                                      )}
                                      {isShortStayRes(r) && (() => {
                                        const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                                        const kbsOk = rG.length > 0 && rG.every((g) => g.id_number && g.kbs_reported);
                                        return (
                                          <>
                                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200 text-[10px] font-bold">
                                              ⏱️ Kısa / Saatlik ({r.check_in_time || '12:00'}→{r.check_out_time || '11:00'})
                                            </span>
                                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${kbsOk ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' : 'bg-rose-500/20 border-rose-400/40 text-rose-200'}`}>
                                              {kbsOk ? '✅ KBS Yapıldı' : '🚨 KBS Yapılmadı'}
                                            </span>
                                          </>
                                        );
                                      })()}
                                    </div>
                                    <div className="text-[11px] text-gray-400 mt-0.5">
                                      {getChannelLabel(r.channel)} • {pb.confirmation_code || r.reservation_code} • 👥 {r.guest_count || 1} kişi • {nights} gece
                                      {pb.door_code ? ` • 🔑 Kapı: ${pb.door_code}` : ''}
                                      {Number(r.guest_paid_total || 0) > 0 ? ` • Toplam: ${currencySymbol(r.currency)}${Number(r.guest_paid_total).toLocaleString('tr-TR')}` : ''}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3 text-amber-200 whitespace-nowrap">{fmtDateTR(r.check_out)}</td>
                                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {r.status === 'checked_in' ? (
                                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold">✅ Giriş Yapıldı</span>
                                    ) : r.status === 'checked_out' ? (
                                      <span className="px-2.5 py-1 rounded-lg bg-white/10 text-gray-300 font-bold">🚪 Çıktı</span>
                                    ) : (
                                      <button type="button" onClick={() => updateReservationStatus(r, 'checked_in')} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold">Check-in</button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeKpiModal === 'daily' && (() => {
                const todayHotelLedger = todayLedgerIn.filter((l) => !isBahceLedgerRow(l));
                const todayGardenLedger = todayLedgerIn.filter((l) => isBahceLedgerRow(l));
                return (
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-white/[0.06] border border-emerald-400/25 overflow-hidden">
                    <div className="px-4 py-2.5 bg-emerald-500/10 border-b border-emerald-400/20 font-bold text-emerald-300">🏨 Otel Günlük Geliri: ₺{dailyHotelIncome.toLocaleString('tr-TR')}</div>
                    {todayHotelLedger.length === 0 ? <div className="p-4 text-gray-400">Bugün otel kasa girişi yok.</div> : (
                      <table className="w-full text-left text-xs">
                        <thead className="text-gray-400 border-b border-white/10"><tr><th className="py-2 px-3">Açıklama</th><th className="py-2 px-3">Yöntem</th><th className="py-2 px-3 text-right">Tutar</th></tr></thead>
                        <tbody className="divide-y divide-white/5">
                          {todayHotelLedger.map((l) => (
                            <tr key={l.id}><td className="py-2 px-3 text-gray-200">{l.description}</td><td className="py-2 px-3 text-gray-400">{l.payment_method}</td><td className="py-2 px-3 text-right text-emerald-300 font-bold">+{currencySymbol(parseLedgerCurrency(l))}{l.amount}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  <div className="rounded-2xl bg-white/[0.06] border border-amber-400/25 overflow-hidden">
                    <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-400/20 font-bold text-amber-300">🌿 Arka Bahçe Günlük Geliri: ₺{dailyGardenIncome.toLocaleString('tr-TR')}</div>
                    {todayGardenLedger.length === 0 && todayOrders.length === 0 ? <div className="p-4 text-gray-400">Bugün bahçe/oda servisi tahsilatı yok.</div> : (
                      <table className="w-full text-left text-xs">
                        <thead className="text-gray-400 border-b border-white/10"><tr><th className="py-2 px-3">Birim / Açıklama</th><th className="py-2 px-3">Yöntem / Durum</th><th className="py-2 px-3 text-right">Tutar</th></tr></thead>
                        <tbody className="divide-y divide-white/5">
                          {todayGardenLedger.map((l) => (
                            <tr key={`gd-${l.id}`}><td className="py-2 px-3 text-gray-200">{l.description}</td><td className="py-2 px-3 text-gray-400">{l.payment_method}</td><td className="py-2 px-3 text-right text-amber-300 font-bold">+{currencySymbol(parseLedgerCurrency(l))}{l.amount}</td></tr>
                          ))}
                          {todayOrders.map((o) => (
                            <tr key={o.id}><td className="py-2 px-3 text-gray-200">{o.source_unit || 'Bahçe'}</td><td className="py-2 px-3 text-gray-400">{o.status}</td><td className="py-2 px-3 text-right text-amber-300 font-bold">₺{o.total_amount}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
                );
              })()}

              {activeKpiModal === 'monthly' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-2xl bg-black/45 border border-emerald-400/30 p-3">
                      <div className="text-gray-400">TL Ciro (₺)</div>
                      <div className="font-serif text-lg font-bold text-emerald-300">₺{Math.round(monthlyRevenue).toLocaleString('tr-TR')}</div>
                    </div>
                    <div className="rounded-2xl bg-black/45 border border-amber-400/30 p-3">
                      <div className="text-gray-400">Euro Ciro (€)</div>
                      <div className="font-serif text-lg font-bold text-amber-300">€{monthlyRevenueEur.toFixed(2)}</div>
                    </div>
                    <div className="rounded-2xl bg-black/45 border border-sky-400/30 p-3">
                      <div className="text-gray-400">Dolar Ciro ($)</div>
                      <div className="font-serif text-lg font-bold text-sky-300">${monthlyRevenueUsd.toFixed(2)}</div>
                    </div>
                  </div>
                  {(expediaDeferredThisMonth.length > 0 || monthRes.some((r) => ['expedia', 'hotels_com'].includes(String(r.channel || '').toLowerCase()))) && (() => {
                    const monthExpHotel = monthRes.filter((r) => ['expedia', 'hotels_com'].includes(String(r.channel || '').toLowerCase()));
                    const totalExpCount = expediaDeferredThisMonth.length + monthExpHotel.length;
                    return (
                    <details className="rounded-2xl bg-sky-500/10 border border-sky-400/35 p-3 text-[11px]">
                      <summary className="cursor-pointer font-bold text-sky-300 flex flex-wrap items-center justify-between gap-2 list-none">
                        <span>✈️ Tüm Expedia Kayıtları (+38g Vade: {expediaDeferredThisMonth.length} • Otelde Tahsil: {monthExpHotel.length}) ▾</span>
                        <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200">{totalExpCount} Kayıt (Detay için tıkla)</span>
                      </summary>
                      <div className="space-y-1.5 mt-2.5 pt-2 border-t border-sky-400/20">
                        {expediaDeferredThisMonth.map((er) => {
                          const pDt = getExpediaPayoutDate(er);
                          const eGuest = (er.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(' & ') || er.raw_excel_text || er.reservation_code;
                          return (
                            <div key={`exp-def-${er.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-gray-200">
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-bold mr-1.5">+38g Vade</span>
                                <strong>Oda {er.rooms?.room_number || er.room_id}</strong> • {eGuest} ({fmtDateTR(er.check_in)} → {fmtDateTR(er.check_out)})
                              </span>
                              <span className="text-sky-200 font-bold">
                                📅 Ödeme: {fmtDateTR(pDt)} ({pDt.slice(0, 7)}) • {currencySymbol(er.currency)}{Number(er.guest_paid_total || 0).toLocaleString('tr-TR')}
                              </span>
                            </div>
                          );
                        })}
                        {monthExpHotel.map((er) => {
                          const eGuest = (er.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(' & ') || er.raw_excel_text || er.reservation_code;
                          const remAmt = Number(er.remaining_balance || 0);
                          return (
                            <div key={`exp-hot-${er.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-gray-200">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-bold mr-1.5">Otelde Tahsil</span>
                                <strong>Oda {er.rooms?.room_number || er.room_id}</strong> • {eGuest} ({fmtDateTR(er.check_in)} → {fmtDateTR(er.check_out)})
                              </span>
                              <span className={remAmt > 0 ? 'text-rose-200 font-bold' : 'text-emerald-200 font-bold'}>
                                {remAmt > 0 ? `⏳ Alınacak: ${currencySymbol(er.currency)}${remAmt.toLocaleString('tr-TR')}` : `✅ Alındı: ${currencySymbol(er.currency)}${Number(er.guest_paid_total || 0).toLocaleString('tr-TR')}`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </details>
                    );
                  })()}
                  {(() => {
                    const effPaid = (r) => {
                      const ch = String(r.channel || '').toLowerCase();
                      const tot = Number(r.guest_paid_total || 0);
                      if (ch === 'airbnb') return (r.status === 'checked_in' || r.status === 'checked_out') ? tot : 0;
                      return Number(r.paid_amount || 0);
                    };
                    const effRem = (r) => {
                      const ch = String(r.channel || '').toLowerCase();
                      const tot = Number(r.guest_paid_total || 0);
                      if (ch === 'airbnb') return (r.status === 'checked_in' || r.status === 'checked_out') ? 0 : tot;
                      return Number(r.remaining_balance || 0);
                    };
                    const mPaidTry = monthRes.filter((r) => r.currency !== 'EUR' && r.currency !== 'USD').reduce((s, r) => s + effPaid(r), 0) + standaloneMonthLedgerIn.filter((l) => parseLedgerCurrency(l) === 'TRY').reduce((s, l) => s + Number(l.amount || 0), 0);
                    const mRemTry = monthRes.filter((r) => r.currency !== 'EUR' && r.currency !== 'USD').reduce((s, r) => s + effRem(r), 0);
                    const mPaidEur = monthRes.filter((r) => r.currency === 'EUR').reduce((s, r) => s + effPaid(r), 0) + standaloneMonthLedgerIn.filter((l) => parseLedgerCurrency(l) === 'EUR').reduce((s, l) => s + Number(l.amount || 0), 0);
                    const mRemEur = monthRes.filter((r) => r.currency === 'EUR').reduce((s, r) => s + effRem(r), 0);
                    const paidCnt = monthRes.filter((r) => effRem(r) <= 0 && Number(r.guest_paid_total || 0) > 0).length + standaloneMonthLedgerIn.length;
                    const remCnt = monthRes.filter((r) => effRem(r) > 0).length;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap gap-2">
                          <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-bold">
                            ✅ Ödemesi Alınan: ₺{Math.round(mPaidTry).toLocaleString('tr-TR')}{mPaidEur > 0 ? ` + €${mPaidEur.toFixed(2)}` : ''}
                          </span>
                          <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 font-bold">
                            ⏳ Alınacak (Kalan): ₺{Math.round(mRemTry).toLocaleString('tr-TR')}{mRemEur > 0 ? ` + €${mRemEur.toFixed(2)}` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {[
                            { id: 'all', label: `📊 Tümü (${monthRes.length + standaloneMonthLedgerIn.length})` },
                            { id: 'paid', label: `✅ Ödemesi Alınanlar (${paidCnt})` },
                            { id: 'unpaid', label: `⏳ Alınacaklar (${remCnt})` },
                          ].map((pf) => (
                            <button
                              key={pf.id}
                              type="button"
                              onClick={() => setMonthlyPayFilter(pf.id)}
                              className={`px-2.5 py-1 rounded-full font-bold transition ${monthlyPayFilter === pf.id ? 'bg-amber-400 text-slate-950' : 'bg-white/[0.06] border border-white/15 text-gray-300'}`}
                            >
                              {pf.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Arama Kutusu & Kanal / Ödeme Yöntemi Sekmeleri */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={monthlySearch}
                        onChange={(e) => setMonthlySearch(e.target.value)}
                        placeholder="🔍 Misafir adı, oda no, not veya kod ara..."
                        className="flex-1 min-w-[200px] rounded-xl bg-white/[0.07] border border-white/15 px-3 py-1.5 text-xs text-white"
                      />
                      {monthlySearch && (
                        <button type="button" onClick={() => setMonthlySearch('')} className="px-2.5 py-1.5 rounded-xl bg-white/10 text-gray-200 text-[11px] font-bold">
                          Temizle ✕
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {[
                        { id: 'all', label: '📊 Tümü' },
                        { id: 'airbnb', label: '🏠 Airbnb' },
                        { id: 'expedia', label: `✈️ Expedia (${new Set([...monthRes.filter((r) => ['expedia', 'hotels_com'].includes(String(r.channel || '').toLowerCase())).map((r) => r.id), ...expediaDeferredThisMonth.map((r) => r.id)]).size})` },
                        { id: 'cash', label: '💵 Otel / Nakit' },
                        { id: 'pos', label: '💳 POS / Kart' },
                        { id: 'iban', label: '🏦 Havale / IBAN' },
                        { id: 'whatsapp', label: '💬 WhatsApp' },
                      ].map((chTab) => (
                        <button
                          key={chTab.id}
                          type="button"
                          onClick={() => setMonthlyChannelFilter(chTab.id)}
                          className={`px-2.5 py-1 rounded-full font-bold transition ${monthlyChannelFilter === chTab.id ? 'bg-sky-400 text-slate-950 shadow' : 'bg-white/[0.06] border border-white/15 text-gray-300 hover:bg-white/[0.12]'}`}
                        >
                          {chTab.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="max-h-[340px] overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.06]">
                    <table className="w-full text-left text-xs">
                      <thead className="text-gray-400 border-b border-white/10 sticky top-0 bg-[#152547]">
                        <tr><th className="py-2 px-3">Oda</th><th className="py-2 px-3">Tarih</th><th className="py-2 px-3">Kanal</th><th className="py-2 px-3">Misafir / Kod</th><th className="py-2 px-3">Ödeme Durumu</th><th className="py-2 px-3 text-right">Tutar</th></tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {monthlyPayFilter !== 'unpaid' && monthlyChannelFilter === 'all' && standaloneMonthLedgerIn.filter((l) => !monthlySearch.trim() || String(l.description || '').toLowerCase().includes(monthlySearch.toLowerCase())).map((l) => {
                          const cur = parseLedgerCurrency(l);
                          return (
                            <tr key={`led-${l.id}`} className="hover:bg-white/[0.03] bg-emerald-500/[0.04]">
                              <td className="py-2 px-3 font-bold text-emerald-300 whitespace-nowrap">💵 Kasa Gelir</td>
                              <td className="py-2 px-3 text-amber-200 whitespace-nowrap">{fmtDateTR(l.entry_date)}</td>
                              <td className="py-2 px-3 uppercase text-gray-300">{l.payment_method}</td>
                              <td className="py-2 px-3 text-white font-medium min-w-[180px]">{l.description}</td>
                              <td className="py-2 px-3 whitespace-nowrap"><span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 font-bold text-[10px]">✅ Ödemesi Alındı</span></td>
                              <td className="py-2 px-3 text-right font-bold text-emerald-300 whitespace-nowrap">{currencySymbol(cur)}{Number(l.amount || 0).toLocaleString('tr-TR')}</td>
                            </tr>
                          );
                        })}
                        {(monthlyChannelFilter === 'expedia'
                          ? [...monthRes, ...expediaDeferredThisMonth.filter((er) => !monthRes.some((mr) => mr.id === er.id))]
                          : monthRes
                        ).filter((r) => {
                          const ch = String(r.channel || '').toLowerCase();
                          const tot = Number(r.guest_paid_total || 0);
                          const isAbnb = ch === 'airbnb';
                          const abnbCollected = isAbnb && (r.status === 'checked_in' || r.status === 'checked_out');
                          const rem = isAbnb ? (abnbCollected ? 0 : tot) : Number(r.remaining_balance || 0);
                          if (monthlyPayFilter === 'paid' && !(rem <= 0 && tot > 0)) return false;
                          if (monthlyPayFilter === 'unpaid' && !(rem > 0)) return false;
                          const pc = String(r.payment_collector || '').toLowerCase();
                          if (monthlyChannelFilter === 'airbnb' && ch !== 'airbnb') return false;
                          if (monthlyChannelFilter === 'expedia' && ch !== 'expedia' && ch !== 'hotels_com') return false;
                          if (monthlyChannelFilter === 'whatsapp' && ch !== 'whatsapp') return false;
                          if (monthlyChannelFilter === 'pos' && pc !== 'hotel_pos') return false;
                          if (monthlyChannelFilter === 'iban' && !String(pc || '').startsWith('hotel_iban')) return false;
                          if (monthlyChannelFilter === 'cash' && !(['direct', 'walk_in', 'phone'].includes(ch) && pc === 'hotel_cash')) return false;
                          if (monthlySearch.trim()) {
                            const q = monthlySearch.toLowerCase();
                            const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                            const hay = [r.reservation_code, r.rooms?.name, `oda ${r.rooms?.room_number || r.room_id}`, r.notes, r.raw_excel_text, ...rGuests.map((g) => g.full_name)].filter(Boolean).join(' ').toLowerCase();
                            if (!hay.includes(q)) return false;
                          }
                          return true;
                        }).map((r) => {
                          const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                          const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                          const symR = currencySymbol(r.currency);
                          const tot = Number(r.guest_paid_total || 0);
                          const isAbnb = String(r.channel || '').toLowerCase() === 'airbnb';
                          const abnbCollected = isAbnb && (r.status === 'checked_in' || r.status === 'checked_out');
                          const paid = isAbnb ? (abnbCollected ? tot : 0) : Number(r.paid_amount || 0);
                          const rem = isAbnb ? (abnbCollected ? 0 : tot) : Number(r.remaining_balance || 0);
                          return (
                            <tr key={r.id} className="hover:bg-white/[0.03]">
                              <td className="py-2 px-3 font-bold text-white whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  {renderRoomThumb(r.rooms?.room_number || r.room_id, 'w-7 h-7')}
                                  <span>Oda {r.rooms?.room_number || r.room_id}</span>
                                </div>
                              </td>
                              <td className="py-2 px-3 text-amber-200 whitespace-nowrap">{fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)}</td>
                              <td className="py-2 px-3 uppercase text-gray-300">{getChannelLabel(r.channel)}</td>
                              <td className="py-2 px-3 text-white font-medium min-w-[160px]">{gFull}</td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {isExpediaDeferred(r) ? (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 font-bold text-[10px]">
                                    ⏳ +38g Vade: {fmtDateTR(getExpediaPayoutDate(r))}
                                  </span>
                                ) : tot <= 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-gray-300 text-[10px]">⚪ 0₺</span>
                                ) : isAbnb && !abnbCollected ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/35 text-amber-200 font-bold text-[10px]">
                                    ⏳ Check-in Sonrası Alınacak
                                  </span>
                                ) : rem <= 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 font-bold text-[10px]">
                                    {isAbnb ? '✅ Ödemesi Alındı (Airbnb)' : '✅ Ödemesi Alındı'}
                                  </span>
                                ) : paid > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/35 text-amber-200 font-bold text-[10px]">
                                    💳 Alınan: {symR}{paid.toLocaleString('tr-TR')} • Alınacak: {symR}{rem.toLocaleString('tr-TR')}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/35 text-rose-200 font-bold text-[10px]">
                                    ⏳ Alınacak: {symR}{rem.toLocaleString('tr-TR')}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-emerald-300 whitespace-nowrap">{symR}{tot.toLocaleString('tr-TR')}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeKpiModal === 'remaining' && (() => {
                const airbnbPendingRows = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.status !== 'checked_in' && r.status !== 'checked_out' && String(r.channel || '').toLowerCase() === 'airbnb' && Number(r.guest_paid_total || 0) > 0);
                const baseRemRows = remainingCategory === 'airbnb' ? airbnbPendingRows : remainingRows;
                const filteredRemRows = baseRemRows.filter((r) => {
                  const ch = String(r.channel || '').toLowerCase();
                  if (remainingCategory === 'due_now' && !(r.check_in <= todayStr)) return false;
                  if (remainingCategory === 'future' && !(r.check_in > todayStr)) return false;
                  if (remainingCategory === 'extras' && !(Number(r.folio_extras_total || 0) > 0)) return false;
                  if (remainingCategory === 'direct' && !['direct', 'walk_in', 'phone', 'whatsapp'].includes(ch)) return false;
                  if (remainingSearch.trim()) {
                    const q = remainingSearch.toLowerCase();
                    const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                    const hay = [r.reservation_code, r.rooms?.name, `oda ${r.rooms?.room_number || r.room_id}`, r.notes, r.raw_excel_text, ...rGuests.map((g) => g.full_name)].filter(Boolean).join(' ').toLowerCase();
                    if (!hay.includes(q)) return false;
                  }
                  return true;
                });
                return (
                <>
                {lastCollectedUndo && (
                  <div className="rounded-xl bg-amber-400/15 border border-amber-400/40 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-amber-200 font-semibold">Son tahsilat: Oda {lastCollectedUndo.roomNum} — {currencySymbol(lastCollectedUndo.cur)}{lastCollectedUndo.addedAmt}</span>
                    <button type="button" onClick={undoLastCollection} className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold">
                      ↩️ Yanlışlıkla Bastım, Geri Al
                    </button>
                  </div>
                )}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={remainingSearch}
                      onChange={(e) => setRemainingSearch(e.target.value)}
                      placeholder="🔍 Misafir, Oda, Not veya Kod ara..."
                      className="flex-1 min-w-[200px] rounded-xl bg-white/[0.07] border border-white/15 px-3 py-1.5 text-xs text-white"
                    />
                    {remainingSearch && (
                      <button type="button" onClick={() => setRemainingSearch('')} className="px-2.5 py-1.5 rounded-xl bg-white/10 text-gray-200 text-[11px] font-bold">
                        Temizle ✕
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {[
                      { id: 'all', label: `📊 Tümü (${remainingRows.length})` },
                      { id: 'due_now', label: `🏨 Bugün / İçeride (${remainingRows.filter((r) => r.check_in <= todayStr).length})` },
                      { id: 'extras', label: `🌿 Ekstra / Bahçe (${remainingRows.filter((r) => Number(r.folio_extras_total || 0) > 0).length})` },
                      { id: 'future', label: `📅 İleri Tarih (${remainingRows.filter((r) => r.check_in > todayStr).length})` },
                      { id: 'direct', label: `💵 Otel / Direkt (${remainingRows.filter((r) => ['direct', 'walk_in', 'phone', 'whatsapp'].includes(String(r.channel || '').toLowerCase())).length})` },
                      { id: 'airbnb', label: `🏠 Airbnb Bekleyen (${airbnbPendingRows.length})` },
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setRemainingCategory(cat.id)}
                        className={`px-2.5 py-1 rounded-full font-bold transition ${remainingCategory === cat.id ? 'bg-amber-400 text-slate-950 shadow' : 'bg-white/[0.06] border border-white/15 text-gray-300 hover:bg-white/[0.12]'}`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredRemRows.length === 0 ? (
                  <div className="rounded-xl bg-emerald-500/15 p-4 text-emerald-200">Seçili kategoride kalan tahsilat kaydı bulunamadı.</div>
                ) : (
                  <>
                  {/* Mobil Kart Görünümü */}
                  <div className="md:hidden space-y-2 max-h-[380px] overflow-y-auto text-xs">
                    {filteredRemRows.map((r) => {
                      const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                      const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                      const isAbnb = String(r.channel || '').toLowerCase() === 'airbnb';
                      return (
                        <div key={`rem-mob-${r.id}`} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-amber-300">Oda {r.rooms?.room_number || r.room_id} • {getChannelLabel(r.channel)}</span>
                            <span className="text-[11px] text-gray-300">{fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)}</span>
                          </div>
                          <div className="text-white font-semibold">{gFull}</div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                            <span>
                              Toplam: <strong>{currencySymbol(r.currency)}{r.guest_paid_total}</strong> • Ödenen: <strong className="text-emerald-300">{currencySymbol(r.currency)}{Number(r.paid_amount || 0)}</strong> • Kalan:{' '}
                              <strong className={isAbnb ? 'text-amber-300' : 'text-rose-300'}>
                                {isAbnb ? `${currencySymbol(r.currency)}${r.guest_paid_total} (Check-in)` : `${currencySymbol(r.currency)}${r.remaining_balance}`}
                              </strong>
                            </span>
                            <div className="flex gap-1.5">
                              {!isAbnb && (
                                <button type="button" onClick={() => collectReservationBalance(r)} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold">✅ Tahsil</button>
                              )}
                              <button type="button" onClick={() => { setActiveKpiModal(null); setFocusedResId(r.id); setSelectedRoomModal(r.room_id); }} className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 font-semibold">✏️ Detay</button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {/* Masaüstü Tablo */}
                  <div className="hidden md:block overflow-x-auto max-h-[380px] overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.06]">
                    <table className="w-full text-left text-xs">
                      <thead className="text-gray-400 border-b border-white/10 sticky top-0 bg-[#152547]">
                        <tr><th className="py-2.5 px-3">Oda</th><th className="py-2.5 px-3">Tarih</th><th className="py-2.5 px-3">Misafir / Not</th><th className="py-2.5 px-3">Toplam</th><th className="py-2.5 px-3">Alınan</th><th className="py-2.5 px-3">Kalan</th><th className="py-2.5 px-3 text-right">İşlem</th></tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredRemRows.map((r) => {
                          const rGuests = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                          const gFull = rGuests.map((g) => g.full_name).filter(Boolean).join(' & ') || r.raw_excel_text || r.notes || r.reservation_code;
                          return (
                            <tr key={r.id} className="hover:bg-white/[0.03]">
                              <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  {renderRoomThumb(r.rooms?.room_number || r.room_id, 'w-7 h-7')}
                                  <span>Oda {r.rooms?.room_number || r.room_id}</span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-amber-200 whitespace-nowrap">{fmtDateTR(r.check_in)} → {fmtDateTR(r.check_out)}</td>
                              <td className="py-2.5 px-3 text-white font-medium min-w-[180px]">{gFull}</td>
                              <td className="py-2.5 px-3 whitespace-nowrap">{currencySymbol(r.currency)}{r.guest_paid_total}</td>
                              <td className="py-2.5 px-3 text-emerald-300 whitespace-nowrap">{currencySymbol(r.currency)}{r.paid_amount}</td>
                              <td className="py-2.5 px-3 font-bold text-rose-300 whitespace-nowrap">
                                {currencySymbol(r.currency)}{r.remaining_balance}
                                {(r.currency === 'EUR' || r.currency === 'USD') && Number(r.folio_extras_total || 0) > 0 ? ` + ₺${r.folio_extras_total}` : ''}
                              </td>
                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <button type="button" onClick={() => collectReservationBalance(r)} className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold" title="Kalan tutarı kasaya tahsil et">
                                    ✅ Tahsil Et
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveKpiModal(null);
                                      setFocusedResId(r.id);
                                      setSelectedRoomModal(r.room_id);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 font-semibold"
                                    title="Oda detayına git (kısmi ödeme / fiyat düzenle)"
                                  >
                                    ✏️ Detay
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openSmartClearDebtModal(r)}
                                    className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-semibold"
                                    title="Ödeme alındı mı, almadan mı sıfırlansın, tamamen iptal mi?"
                                  >
                                    💸 Borcu Sil
                                  </button>
                                  {isPatron && (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmAction({
                                        title: `Rezervasyonu İptal Et / Kaldır — Oda ${r.rooms?.room_number || r.room_id}`,
                                        message: `${r.reservation_code} (${gFull}) kaydını iptal edip listeden kaldırmak istiyor musunuz?`,
                                        details: `${fmtDateTR(r.check_in)} → ${fmtDateTR(r.check_out)} • Oda takvimde boşa düşer ve kalan borçtan kaldırılır.`,
                                        confirmLabel: 'Evet, İptal Et & Kaldır',
                                        tone: 'rose',
                                        onConfirm: async () => {
                                          await updateReservationStatus(r, 'cancelled');
                                        },
                                      })}
                                      className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/35 text-rose-200 font-bold"
                                      title="Rezervasyonu iptal et ve listeden kaldır"
                                    >
                                      🗑️
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
                </>
                );
              })()}
            </div>

            
          </div>
        );
      })()}

      {/* MODAAI AKILLI ASİSTAN MODALI */}
      {showModaAi && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowModaAi(false); }}
          className="fixed inset-0 z-50 bg-[#0b1326]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-2 sm:p-4"
        >
          <div className="max-w-2xl w-full rounded-3xl bg-gradient-to-br from-[#1b2952] to-[#111b36] border border-purple-400/50 p-5 sm:p-6 space-y-4 text-xs shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-purple-300 font-bold">YAPAY ZEKÂ OPERASYON ASİSTANI</span>
                <h3 className="font-serif text-xl font-bold text-white flex items-center gap-2">
                  <span>✨</span> ModaAI — Akıllı Giriş, Çıkış &amp; Oda Asistanı
                </h3>
              </div>
              <button type="button" onClick={() => setShowModaAi(false)} className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold">✕</button>
            </div>

            <p className="text-gray-300 leading-relaxed">
              Bana yazar gibi yazın veya kimlik/pasaport fotoğrafı çekin: örn. <em>&quot;Oda 4&apos;e 16:30 giriş 20:00 çıkış 2000 TL nakit aldım&quot;</em>, <em>&quot;4 numaradaki müşteriler çıktı&quot;</em> ya da <em>&quot;9 numaraya 2 ekstra havlu gönder&quot;</em>.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const onModaAiScanFiles = async (ev) => {
                  const files = ev.target.files;
                  if (!files?.length) return;
                  setModaAiLoading(true);
                  try {
                    const res = await scanIdDocuments(files, setScanProgress);
                    const ocrSnippet = [
                      res.full_name && `Ad Soyad: ${res.full_name}`,
                      res.id_type && `Belge: ${res.id_type}`,
                      res.id_number && `No: ${res.id_number}`,
                      res.birth_date && `Doğum: ${res.birth_date}`,
                      res.nationality && `Uyruk: ${res.nationality}`,
                      res.gender && `Cinsiyet: ${res.gender}`,
                    ].filter(Boolean).join(' | ');
                    if (ocrSnippet) {
                      setModaAiText((prev) => (prev ? `${prev}\n${ocrSnippet}` : ocrSnippet));
                    }
                    setScanProgress('');
                  } catch (err) {
                    setModaAiError(`Kimlik okuma hatası: ${err.message}`);
                  } finally {
                    setModaAiLoading(false);
                    ev.target.value = '';
                  }
                };
                return (
                  <>
                    <label className="cursor-pointer px-3 py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/45 text-amber-200 font-bold flex items-center gap-1.5">
                      <Camera className="w-4 h-4" />
                      <span>📷 Kameradan Çek</span>
                      <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={onModaAiScanFiles} />
                    </label>
                    <label className="cursor-pointer px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-bold flex items-center gap-1.5">
                      <Upload className="w-4 h-4" />
                      <span>🖼️ Galeriden Kimlik Yükle</span>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={onModaAiScanFiles} />
                    </label>
                  </>
                );
              })()}
              {scanProgress && <span className="text-amber-300 font-bold animate-pulse">{scanProgress}</span>}
            </div>

            <textarea
              rows={5}
              value={modaAiText}
              onChange={(e) => setModaAiText(e.target.value)}
              placeholder="Kimlik bilgilerini yapıştırın veya komutu yazın (ör. Oda 4'e giriş yapacaklar, 2000₺ nakit alındı, akşam 20:00 çıkış)..."
              className="w-full rounded-2xl bg-black/45 border border-white/15 p-3.5 text-xs text-white placeholder:text-gray-500 focus:border-purple-400 focus:outline-none"
            />

            {modaAiError && <div className="rounded-xl bg-rose-500/20 border border-rose-400/45 p-3 text-rose-200 font-semibold">{modaAiError}</div>}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={modaAiLoading || !modaAiText.trim()}
                onClick={async () => {
                  setModaAiError('');
                  const txt = modaAiText.trim();
                  const phoneM = txt.match(/(?:\+?\d[\d\s.-]{8,16}\d)/);
                  let targetPhone = phoneM ? phoneM[0].replace(/\D/g, '') : '';
                  let cleanMsg = txt;
                  if (!targetPhone) {
                    const rmM = txt.match(/(?:oda\s*#?|numara\s*)(\d{1,2})|(\d{1,2})\s*(?:numara|nolu|no)/i);
                    const rmNo = rmM ? (rmM[1] || rmM[2]) : '';
                    if (rmNo) {
                      const rmObj = rooms.find((x) => String(x.room_number) === String(rmNo));
                      const actRes = rmObj && reservations.find((r) => r.room_id === rmObj.id && isResActiveNow(r));
                      const gWithPhone = actRes?.reservation_guests?.find((g) => (g.phone || '').replace(/\D/g, '').length >= 10);
                      targetPhone = (gWithPhone?.phone || '').replace(/\D/g, '');
                    }
                  } else {
                    cleanMsg = txt.replace(phoneM[0], '').replace(/^[\s:,-]+/, '').trim() || txt;
                  }
                  if (!targetPhone || targetPhone.length < 10) {
                    setModaAiError('WhatsApp göndermek için metinde telefon numarası (ör. 0535...) veya telefonu kayıtlı bir oda numarası (ör. Oda 8) belirtin.');
                    return;
                  }
                  const { error } = await supabase.from('automation_logs').insert({
                    job_name: 'wa_outbox',
                    status: 'pending',
                    details: { phone: targetPhone, message: cleanMsg, source: 'ModaAI' },
                  });
                  if (error) { setModaAiError(`Kuyruk hatası: ${error.message}`); return; }
                  setStatusMsg(`💬 WhatsApp bot kuyruğuna eklendi (${targetPhone}) — otel PC botu 15 sn içinde gönderecek!`);
                  setModaAiText('');
                  setShowModaAi(false);
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/45 disabled:opacity-50 text-emerald-100 font-extrabold shadow"
                title="Örn: '05351234567 Yarın kahvaltı 09:30da' veya 'Oda 8 Yarın çıkış saati 11:00'"
              >
                💬 WhatsApp Botuna Gönder
              </button>
              <button
                type="button"
                disabled={modaAiLoading || !modaAiText.trim()}
                onClick={analyzeWithModaAi}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-400 hover:to-indigo-400 disabled:opacity-50 text-white font-extrabold shadow"
              >
                {modaAiLoading ? '⏳ ModaAI Çözümlüyor...' : '🧠 ModaAI ile Çözümle'}
              </button>
            </div>

            {modaAiPreview && (() => {
              const prevRm = rooms.find((r) => Number(r.room_number) === Number(modaAiPreview.room_number));
              const ciNow = modaAiPreview.check_in || todayStr;
              const matchedRes = prevRm
                ? reservations.find((r) => Number(r.room_id) === Number(prevRm.id) && (r.status === 'confirmed' || r.status === 'no_show' || r.status === 'checked_in') && r.check_in <= ciNow && r.check_out >= ciNow)
                : null;
              return (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/40 p-4 space-y-2.5">
                <div className="font-bold text-emerald-300 text-sm">✅ ModaAI Planı Hazır: {modaAiPreview.summary_tr || modaAiPreview.action}</div>
                {matchedRes && (modaAiPreview.action === 'new_booking' || modaAiPreview.action === 'checkin') && (
                  <div className="rounded-xl bg-indigo-500/20 border border-indigo-400/45 px-3 py-2 text-[11px] text-indigo-100">
                    🔗 <strong>Mevcut Kayıt Korunacak:</strong> {matchedRes.reservation_code} ({getChannelLabel(matchedRes.channel)} • Tutar: {currencySymbol(matchedRes.currency)}{Number(matchedRes.guest_paid_total || 0).toLocaleString('tr-TR')} • Ödenen: {currencySymbol(matchedRes.currency)}{Number(matchedRes.paid_amount || 0).toLocaleString('tr-TR')}) — Mevcut fiyat ve kanal bilgileri bozulmadan sadece giriş ve kimlikler işlenecektir.
                  </div>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-gray-200">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Oda</span>
                    <select
                      value={modaAiPreview.room_number || ''}
                      onChange={(e) => setModaAiPreview((prev) => ({ ...prev, room_number: Number(e.target.value) }))}
                      className="w-full rounded-lg bg-[#0e1933] border border-white/15 px-2 py-1 text-white font-bold"
                    >
                      {rooms.map((rm) => <option key={rm.id} value={rm.room_number}>Oda {rm.room_number}</option>)}
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Giriş Saati</span>
                    <input
                      value={modaAiPreview.check_in_time || '12:00'}
                      onChange={(e) => setModaAiPreview((prev) => ({ ...prev, check_in_time: e.target.value }))}
                      className="w-full rounded-lg bg-black/35 border border-white/15 px-2 py-1 text-white font-mono"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Çıkış Saati</span>
                    <input
                      value={modaAiPreview.check_out_time || '11:00'}
                      onChange={(e) => setModaAiPreview((prev) => ({ ...prev, check_out_time: e.target.value }))}
                      className="w-full rounded-lg bg-black/35 border border-white/15 px-2 py-1 text-white font-mono"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Tutar ({currencySymbol(modaAiPreview.currency)})</span>
                    <input
                      type="number"
                      value={modaAiPreview.amount ?? 0}
                      onChange={(e) => setModaAiPreview((prev) => ({ ...prev, amount: Number(e.target.value) || 0 }))}
                      className="w-full rounded-lg bg-black/35 border border-amber-400/35 px-2 py-1 text-amber-200 font-bold"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Ödeme &amp; Yöntem</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setModaAiPreview((prev) => ({ ...prev, paid: !prev.paid }))}
                        className={`px-2 py-1 rounded-lg font-bold border shrink-0 ${modaAiPreview.paid ? 'bg-emerald-500 text-black border-emerald-400' : 'bg-amber-400/20 text-amber-200 border-amber-400/35'}`}
                      >
                        {modaAiPreview.paid ? 'Ödendi' : 'Borç'}
                      </button>
                      <select
                        value={modaAiPreview.payment_method || 'Nakit'}
                        onChange={(e) => setModaAiPreview((prev) => ({ ...prev, payment_method: e.target.value }))}
                        className="w-full min-w-0 rounded-lg bg-[#0e1933] border border-white/15 px-1.5 py-1 text-white"
                      >
                        <option value="Nakit">Nakit</option>
                        <option value="POS">POS / Kart</option>
                        <option value="IBAN (Gulex Şirket)">🏢 Şirket IBAN</option>
                        <option value="IBAN (Nurcan)">👤 Şahıs IBAN</option>
                      </select>
                    </div>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-gray-400">Durum &amp; Tip</span>
                    <div className="flex gap-1">
                      <select
                        value={modaAiPreview.status || 'checked_in'}
                        onChange={(e) => setModaAiPreview((prev) => ({ ...prev, status: e.target.value }))}
                        className="w-full min-w-0 rounded-lg bg-[#0e1933] border border-white/15 px-1.5 py-1 text-white"
                      >
                        <option value="checked_in">İçeride</option>
                        <option value="confirmed">Rezerve</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setModaAiPreview((prev) => ({ ...prev, is_short_stay: !prev.is_short_stay }))}
                        className={`px-2 py-1 rounded-lg font-bold border shrink-0 ${modaAiPreview.is_short_stay ? 'bg-purple-500/35 text-purple-100 border-purple-400' : 'bg-white/5 text-gray-300 border-white/15'}`}
                        title="Kısa/Saatlik aç/kapa"
                      >
                        ⏱️
                      </button>
                    </div>
                  </label>
                </div>
                {Array.isArray(modaAiPreview.guests) && modaAiPreview.guests.length > 0 && (
                  <div className="text-[11px] text-gray-200 border-t border-white/10 pt-2 space-y-1">
                    <div className="font-bold text-amber-300">Okunan Misafirler ({modaAiPreview.guests.length}):</div>
                    {modaAiPreview.guests.map((g, i) => (
                      <div key={i}>• {g.full_name} ({g.id_type}: {g.id_number || '—'} • {g.nationality || 'TR'} • {g.birth_date || '—'})</div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  disabled={modaAiExecBusy}
                  onClick={executeModaAiAction}
                  className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs shadow-lg"
                >
                  {modaAiExecBusy ? '⏳ Veritabanına İşleniyor...' : '🚀 Onayla & Veritabanına İşle'}
                </button>
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* YENİ OTEL REZERVASYONU MODALI (DETAYLI KİŞİ BOXLARI + KAMERA KİMLİK TARAMA) */}
      {showNewBookingForm && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowNewBookingForm(false); }}
          className="fixed inset-0 z-50 bg-[#0b1326]/75 backdrop-blur-md flex items-end sm:items-center justify-center p-1.5 sm:p-4"
        >
          <form onSubmit={handleCreateReservation} className="max-w-4xl w-full rounded-3xl bg-gradient-to-br from-[#1b305c] to-[#142344] border border-amber-400/40 p-5 sm:p-6 space-y-4 text-xs max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">ÇAKIŞMA KİLİTLİ REZERVASYON &amp; KAMERA KİMLİK OKUMA</span>
                <h3 className="font-serif text-xl font-bold text-white flex items-center gap-2"><Plus className="w-5 h-5 text-emerald-400" /> Yeni Otel Rezervasyonu</h3>
              </div>
              <button type="button" onClick={() => setShowNewBookingForm(false)} className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0 transition" aria-label="Kapat">✕</button>
            </div>

            {scanProgress && <div className="rounded-xl bg-amber-400/20 border border-amber-400/40 px-3 py-2 text-amber-200 font-bold animate-pulse">{scanProgress}</div>}

            <div className="grid sm:grid-cols-4 gap-2.5">
              <label className="sm:col-span-2 space-y-1">
                <span className="text-gray-400">Oda Seçimi</span>
                <select
                  value={newRes.room_id}
                  onChange={(e) => {
                    const rid = Number(e.target.value);
                    setNewRes({ ...newRes, room_id: rid, guest_paid_total: calcRoomStayPrice(rid, newRes.check_in, newRes.check_out) });
                  }}
                  className="w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white"
                >
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} (₺{r.weekday_price}/gece)</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Giriş Tarihi</span>
                <input
                  type="date"
                  value={newRes.check_in}
                  onChange={(e) => {
                    const ci = e.target.value;
                    let co = newRes.check_out;
                    if (!co || co <= ci) {
                      co = toLocalDateStr(new Date(new Date(`${ci}T12:00:00`).getTime() + 86400000));
                    }
                    setNewRes({ ...newRes, check_in: ci, check_out: co, guest_paid_total: calcRoomStayPrice(newRes.room_id, ci, co) });
                  }}
                  className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Çıkış Tarihi</span>
                <input
                  type="date"
                  value={newRes.check_out}
                  onChange={(e) => {
                    const co = e.target.value;
                    setNewRes({ ...newRes, check_out: co, guest_paid_total: calcRoomStayPrice(newRes.room_id, newRes.check_in, co) });
                  }}
                  className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white"
                />
              </label>
            </div>

            {(() => {
              const selRmHk = rooms.find((x) => x.id === Number(newRes.room_id));
              const topConflict = getDateConflict(newRes.room_id, newRes.check_in, newRes.check_out);
              return (
                <>
                  {selRmHk && selRmHk.housekeeping_status !== 'clean' && (
                    <div className="rounded-xl bg-purple-500/20 border border-purple-400/50 p-3 text-xs text-purple-200 font-bold flex items-center gap-2">
                      <span>{selRmHk.housekeeping_status === 'dirty' ? '🧹' : '🔧'}</span>
                      <span>
                        DİKKAT: {selRmHk.name || `Oda ${selRmHk.room_number}`} şu an {selRmHk.housekeeping_status === 'dirty' ? 'TEMİZLİKTE (temizlik henüz bitmedi)' : 'BAKIMDA'}!
                      </span>
                    </div>
                  )}
                  {topConflict && (
                    <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 p-3 text-xs text-rose-200 font-bold flex items-center gap-2">
                      <span>⚠️</span>
                      <span>{topConflict.reason}</span>
                    </div>
                  )}
                </>
              );
            })()}

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setNewRes((prev) => ({
                    ...prev,
                    notes: toggleNoteTag(prev.notes, '⏱️ Kısa / Saatlik Konaklama', /⏱️?\s*Kısa\s*\/?\s*Saatlik(?:\s*Konaklama)?/gi),
                  }));
                }}
                className={`px-3 py-1.5 rounded-xl font-bold border transition ${
                  /kısa|saatlik/i.test(newRes.notes || '')
                    ? 'bg-purple-500/30 border-purple-400 text-purple-100'
                    : 'bg-white/[0.06] border-white/15 text-gray-200 hover:bg-white/10'
                }`}
              >
                {/kısa|saatlik/i.test(newRes.notes || '') ? '✓ ⏱️ Kısa / Saatlik (Kaldırmak için tıkla)' : '⏱️ Kısa / Saatlik İşaretle'}
              </button>
              <span className="text-gray-400">Saatlik / günlük giriş-çıkışlar için işaretleyin</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-gray-400">Hızlı Süre (Oto Fiyat):</span>
              {[
                { label: '1 Gece', days: 1 },
                { label: '2 Gece', days: 2 },
                { label: '3 Gece', days: 3 },
                { label: '1 Hafta (7g)', days: 7 },
                { label: '2 Hafta (14g)', days: 14 },
                { label: '1 Ay (30g)', days: 30 },
                { label: '3 Ay (90g)', days: 90 },
              ].map((dur) => (
                <button
                  key={dur.label}
                  type="button"
                  onClick={() => {
                    const ci = newRes.check_in || todayStr;
                    const co = new Date(new Date(`${ci}T12:00:00`).getTime() + dur.days * 86400000).toISOString().slice(0, 10);
                    setNewRes({
                      ...newRes,
                      check_in: ci,
                      check_out: co,
                      guest_paid_total: calcRoomStayPrice(newRes.room_id, ci, co),
                    });
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-emerald-500 hover:text-black border border-white/10 text-emerald-200 font-semibold transition"
                >
                  {dur.label}
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-4 gap-2.5">
              <label className="space-y-1">
                <span className="text-gray-400">Kanal</span>
                <select value={newRes.channel} onChange={(e) => setNewRes({ ...newRes, channel: e.target.value })} className="w-full rounded-xl bg-black/60 border border-white/15 px-3 py-2 text-white">
                  <option value="direct">Otel Müşterisi</option><option value="phone">Rezervasyon Hattı</option><option value="whatsapp">WhatsApp</option><option value="airbnb">Airbnb</option><option value="expedia">Expedia</option><option value="booking">Booking.com</option><option value="walk_in">Elden / Walk-in</option><option value="corporate">Kurumsal / VIP</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Para Birimi</span>
                <select value={newRes.currency} onChange={(e) => setNewRes({ ...newRes, currency: e.target.value })} className="w-full rounded-xl bg-black/60 border border-amber-400/35 px-3 py-2 text-amber-300 font-bold">
                  <option value="TRY">₺ TRY (TL)</option><option value="EUR">€ EUR (Euro)</option><option value="USD">$ USD (Dolar)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Toplam Tutar</span>
                <input type="number" step="0.01" value={newRes.guest_paid_total} onChange={(e) => setNewRes({ ...newRes, guest_paid_total: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
              </label>
              <label className="space-y-1">
                <span className="text-gray-400">Alınan Peşinat</span>
                <input type="number" step="0.01" value={newRes.paid_amount} onChange={(e) => setNewRes({ ...newRes, paid_amount: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-[11px]">
              <label className="space-y-0.5"><span className="text-gray-400">Yetişkin</span><input type="number" min="0" value={newRes.adults} onChange={(e) => setNewRes({ ...newRes, adults: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" /></label>
              <label className="space-y-0.5"><span className="text-gray-400">Çocuk</span><input type="number" min="0" value={newRes.children} onChange={(e) => setNewRes({ ...newRes, children: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" /></label>
              <label className="space-y-0.5"><span className="text-gray-400">Bebek</span><input type="number" min="0" value={newRes.infants} onChange={(e) => setNewRes({ ...newRes, infants: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" /></label>
              <label className="space-y-0.5"><span className="text-gray-400">Erkek</span><input type="number" min="0" value={newRes.male_count} onChange={(e) => setNewRes({ ...newRes, male_count: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" /></label>
              <label className="space-y-0.5"><span className="text-gray-400">Kadın</span><input type="number" min="0" value={newRes.female_count} onChange={(e) => setNewRes({ ...newRes, female_count: e.target.value })} className="w-full rounded-lg bg-white/[0.07] border border-white/15 px-2 py-1.5 text-white" /></label>
              <label className="space-y-0.5">
                <span className="text-gray-400">Tahsilat Yöntemi</span>
                <select value={newRes.payment_collector} onChange={(e) => setNewRes({ ...newRes, payment_collector: e.target.value })} className="w-full rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                  <option value="hotel_cash">Nakit</option><option value="hotel_pos">POS / Kart</option><option value="hotel_iban_gulex">🏢 Şirket IBAN</option><option value="hotel_iban_nurcan">👤 Şahıs IBAN</option><option value="airbnb_payout">Airbnb</option><option value="expedia_payout">Expedia</option>
                </select>
              </label>
            </div>

            {/* Detaylı Kişi Boxları + Kamera Kimlik Tarama */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-emerald-300">🪪 Konaklayacak Kişi Boxları ({newResGuests.length} Kişi — Kamera ile Oto-Doldur)</span>
                <button
                  type="button"
                  onClick={() => setNewResGuests([...newResGuests, { first_name: '', last_name: '', id_type: 'TC_KIMLIK', id_number: '', nationality: 'TÜRKİYE', birth_date: '', phone: '', gender: 'belirtilmedi', id_document_path: '' }])}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-amber-300 font-bold"
                >
                  + Kişi Box Ekle
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {newResGuests.map((ng, idx) => (
                  <div key={idx} className="rounded-2xl bg-black/45 border border-white/10 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white">{idx + 1}. Kişi {idx === 0 ? '(Ana Misafir)' : ''}</span>
                      <div className="flex items-center gap-1.5">
                        <label className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-bold cursor-pointer flex items-center gap-1">
                          <Camera className="w-3.5 h-3.5" /> 📷 Kimlik Tara
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={async (ev) => {
                              if (!ev.target.files?.length) return;
                              try {
                                const res = await scanIdDocuments(ev.target.files, setScanProgress);
                                setScanProgress('');
                                if (!res) return;
                                const updated = newResGuests.map((item, i) => i === idx ? {
                                  ...item,
                                  first_name: res.first_name || item.first_name,
                                  last_name: res.last_name || item.last_name,
                                  id_type: res.id_type || item.id_type,
                                  id_number: res.id_number || item.id_number,
                                  birth_date: res.birth_date || item.birth_date,
                                  gender: res.gender !== 'belirtilmedi' ? res.gender : item.gender,
                                  nationality: res.nationality || item.nationality,
                                  id_document_path: res.id_document_path || item.id_document_path,
                                } : item);
                                setNewResGuests(updated);
                                if (idx === 0 && (res.first_name || res.last_name)) {
                                  setNewRes((prev) => ({ ...prev, guest_name: `${res.first_name} ${res.last_name}`.trim() }));
                                }
                              } catch { setScanProgress(''); }
                            }}
                          />
                        </label>
                        {newResGuests.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setNewResGuests(newResGuests.filter((_, i) => i !== idx))}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 font-bold"
                            title="Kişi Box'ı Sil"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </div>
                    {ng.id_document_path && (() => {
                      const ngImgs = parseGuestImages(ng.id_document_path);
                      const ngPreview = ngImgs.doc || ngImgs.face;
                      return ngPreview ? <img src={ngPreview} alt="Kimlik" className="w-full h-24 object-cover rounded-xl border border-emerald-400/40" /> : null;
                    })()}
                    <div className="grid grid-cols-2 gap-1.5">
                      <input required={idx === 0} placeholder="Adı" value={ng.first_name} onChange={(e) => {
                        const next = [...newResGuests]; next[idx].first_name = e.target.value; setNewResGuests(next);
                        if (idx === 0) setNewRes((p) => ({ ...p, guest_name: `${e.target.value} ${ng.last_name}`.trim() }));
                      }} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white" />
                      <input placeholder="Soyadı" value={ng.last_name} onChange={(e) => {
                        const next = [...newResGuests]; next[idx].last_name = e.target.value; setNewResGuests(next);
                        if (idx === 0) setNewRes((p) => ({ ...p, guest_name: `${ng.first_name} ${e.target.value}`.trim() }));
                      }} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white" />
                      <select value={ng.id_type} onChange={(e) => { const next = [...newResGuests]; next[idx].id_type = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                        <option value="TC_KIMLIK">T.C. Kimlik</option><option value="PASAPORT">Pasaport / Yabancı ID</option><option value="EHLIYET">Ehliyet</option>
                      </select>
                      <input placeholder="TC / Pasaport No" value={ng.id_number} onChange={(e) => { const next = [...newResGuests]; next[idx].id_number = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-amber-400/30 px-2.5 py-1.5 text-white font-mono" />
                      <input type="date" value={ng.birth_date} onChange={(e) => { const next = [...newResGuests]; next[idx].birth_date = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white" />
                      <select value={ng.gender} onChange={(e) => { const next = [...newResGuests]; next[idx].gender = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-white/15 px-2 py-1.5 text-white">
                        <option value="kadin">Kadın</option><option value="erkek">Erkek</option><option value="belirtilmedi">Diğer</option>
                      </select>
                      <input placeholder="Uyruk" value={ng.nationality} onChange={(e) => { const next = [...newResGuests]; next[idx].nationality = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white" />
                      <input placeholder="Telefon" value={ng.phone} onChange={(e) => { const next = [...newResGuests]; next[idx].phone = e.target.value; setNewResGuests(next); }} className="rounded-lg bg-black/60 border border-white/15 px-2.5 py-1.5 text-white" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <input placeholder="Özel Not (örn: 13:00 erken giriş, kredi kartı ödeme)" value={newRes.notes} onChange={(e) => setNewRes({ ...newRes, notes: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3 py-2 text-white" />

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setNewRes({ ...newRes, initial_status: 'confirmed' })}
                className={`py-2.5 px-3 rounded-xl font-bold border transition ${newRes.initial_status !== 'checked_in' ? 'bg-amber-400/20 border-amber-400 text-amber-200' : 'bg-white/[0.06] border-white/10 text-gray-400'}`}
              >
                📅 Rezervasyon Oluştur (Onaylı)
              </button>
              <button
                type="button"
                onClick={() => setNewRes({ ...newRes, initial_status: 'checked_in' })}
                className={`py-2.5 px-3 rounded-xl font-bold border transition ${newRes.initial_status === 'checked_in' ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200' : 'bg-white/[0.06] border-white/10 text-gray-400'}`}
              >
                🛎️ Hemen Odaya Giriş Yap (Check-in)
              </button>
            </div>

            {(() => {
              const conflict = getDateConflict(newRes.room_id, newRes.check_in, newRes.check_out);
              return renderConflictResolverBox(conflict, newRes.check_in, newRes.check_out, (altRm) => {
                setNewRes((prev) => ({
                  ...prev,
                  room_id: altRm.id,
                  guest_paid_total: calcRoomStayPrice(altRm.id, prev.check_in, prev.check_out),
                }));
              });
            })()}

            {statusMsg && (statusMsg.toLowerCase().includes('hata') || statusMsg.toLowerCase().includes('kaydedilemedi')) ? (
              <div className="rounded-2xl bg-rose-500/20 border border-rose-400/50 p-3 text-rose-200 font-semibold">
                ⚠️ {statusMsg}
              </div>
            ) : null}

            <button type="submit" disabled={Boolean(getDateConflict(newRes.room_id, newRes.check_in, newRes.check_out))} className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-gray-600 disabled:text-gray-300 text-black font-bold text-sm shadow-lg shadow-emerald-500/20">
              ✅ Rezervasyonu Kaydet &amp; Takvimi Kilitle
            </button>
          </form>
        </div>
      )}

      {/* 🔔 MİNİ & TATLI BİLDİRİM MERKEZİ MODÜLÜ (Kök katmanda z-[90], mobil & masaüstü tam uyumlu) */}
      {showNotifCenter && (() => {
        const sourceList = historyReservations.length ? historyReservations : reservations;
        const nowMs = Date.now();
        const ackSet = new Set(ackNewResIds || []);
        const windowMsMap = { '24h': 24 * 3600 * 1000, '3d': 72 * 3600 * 1000, '7d': 7 * 24 * 3600 * 1000, all: 365 * 24 * 3600 * 1000 };
        const cutoffMs = windowMsMap[notifWindow] || windowMsMap['24h'];

        const allActiveRes = sourceList
          .filter((r) => r && r.status !== 'cancelled' && r.status !== 'checked_out' && r.status !== 'blocked')
          .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

        const windowFiltered = allActiveRes.filter((r) => {
          if (notifWindow === 'all') return !ackSet.has(r.id) || showAckedNewRes;
          const cMs = r.created_at ? new Date(r.created_at).getTime() : 0;
          return (cMs > 0 && (nowMs - cMs) <= cutoffMs) || r.status === 'pending';
        });
        const unreadInWindow = windowFiltered.filter((r) => !ackSet.has(r.id));
        const visibleBookings = showAckedNewRes ? windowFiltered : unreadInWindow;

        const markAckOne = (id) => {
          const next = Array.from(new Set([...(ackNewResIds || []), id]));
          setAckNewResIds(next);
          try { localStorage.setItem('modasuite_ack_new_res_v1', JSON.stringify(next.slice(-500))); } catch {}
        };
        const markAckAll = () => {
          const next = Array.from(new Set([...(ackNewResIds || []), ...windowFiltered.map((r) => r.id)]));
          setAckNewResIds(next);
          try { localStorage.setItem('modasuite_ack_new_res_v1', JSON.stringify(next.slice(-500))); } catch {}
        };
        const formatAgo = (iso) => {
          if (!iso) return 'Yeni';
          const diffMin = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 60000));
          if (diffMin < 2) return 'Az önce';
          if (diffMin < 60) return `${diffMin} dk önce`;
          const diffH = Math.floor(diffMin / 60);
          if (diffH < 24) return `${diffH} saat önce`;
          return `${Math.floor(diffH / 24)} gün önce`;
        };
        const chLabel = (ch) => {
          const c = String(ch || '').toLowerCase();
          if (c.includes('web')) return { text: '🌐 Web / WA', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
          if (c.includes('airbnb')) return { text: '🏠 Airbnb', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' };
          if (c.includes('expedia')) return { text: '✈️ Expedia', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' };
          if (c.includes('booking')) return { text: '🏨 Booking', cls: 'bg-blue-500/20 text-blue-200 border-blue-400/40' };
          return { text: '📞 Direkt', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/40' };
        };

        const actionLabelTr = (act, ref, det) => {
          const dLow = String(det || '').toLowerCase();
          if (act === 'REZERVASYON_DURUM') {
            if (dLow.includes('checked_in') || dLow.includes('giriş')) return { text: '🏨 Odaya Giriş Yapıldı', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
            if (dLow.includes('checked_out') || dLow.includes('çıkış')) return { text: '🚪 Çıkış Yapıldı (Temizliğe Alındı)', cls: 'bg-orange-500/20 text-orange-200 border-orange-400/40' };
            if (dLow.includes('cancelled') || dLow.includes('iptal')) return { text: '❌ Rezervasyon İptal Edildi', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' };
            if (dLow.includes('no_show') || dLow.includes('askı')) return { text: '👻 Gelmedi / Askıya Alındı', cls: 'bg-purple-500/20 text-purple-200 border-purple-400/40' };
          }
          const map = {
            REZERVASYON_OLUSTUR: { text: '🆕 Yeni Rezervasyon Alındı', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
            REZERVASYON_DURUM: { text: '🏨 Rezervasyon Durumu Güncellendi', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
            REZERVASYON_DUZELT: { text: '✏️ Rezervasyon Güncellendi', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40' },
            REZERVASYON_UZAT: { text: '📅 Konaklama Uzatıldı', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40' },
            ODA_DEGISTIR: { text: '🔀 Oda Taşıma Yapıldı', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
            ODA_TOPLU_TASI: { text: '🔀 Toplu Oda Taşıma', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
            KISI_ODA_TASI: { text: '🔀 Kişi Oda Taşıma', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
            ODA_BIRLESTIR: { text: '🔗 Oda Birleştirme', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
            ODA_BOSA_AL: { text: '🟢 Oda Müsaite Alındı', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
            ODA_MUSAIT: { text: '🟢 Oda Müsaite Alındı', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
            TAHSILAT: { text: '💰 Ödeme / Tahsilat Alındı', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/45' },
            ODA_TAHSILAT: { text: '💰 Oda Tahsilatı Alındı', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/45' },
            EKSTRA_TAHSILAT: { text: '💰 Ekstra Tahsilat Alındı', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/45' },
            ODA_EKSTRA: { text: '➕ Oda Ekstrası Eklendi', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/40' },
            ASKIYA_AL: { text: '👻 Gelmedi / Askıya Alındı', cls: 'bg-purple-500/20 text-purple-200 border-purple-400/40' },
            BLOKAJ_KAPAT: { text: '🔒 Oda Satışa Kapatıldı', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' },
            BLOKAJ_KALDIR: { text: '🔓 Oda Satışa Açıldı', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
            TOPLU_FIYAT_GUNCELLE: { text: '🛏️ Toplu Fiyat Güncellendi', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/40' },
            ODA_GUNCELLE: { text: '🛏️ Oda Bilgisi Güncellendi', cls: 'bg-amber-400/20 text-amber-200 border-amber-400/40' },
            MUTFAK_KDS: { text: '🍽️ Mutfak / Sipariş', cls: 'bg-orange-500/20 text-orange-200 border-orange-400/40' },
            HOUSEKEEPING: { text: '🧹 Temizlik / Oda İsteği', cls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40' },
            PERSONEL_GIRIS: { text: '🔑 Personel Girişi', cls: 'bg-white/10 text-gray-200 border-white/20' },
            PERSONEL_CIKIS: { text: '🔑 Personel Çıkışı', cls: 'bg-white/10 text-gray-200 border-white/20' },
          };
          return map[act] || { text: `⚡ ${act || 'Operasyon'}`, cls: 'bg-white/10 text-gray-200 border-white/20' };
        };

        const trCleanText = (s) => String(s || '')
          .replace(/checked_in/gi, 'Giriş Yapıldı')
          .replace(/checked_out/gi, 'Çıkış Yapıldı')
          .replace(/cancelled/gi, 'İptal Edildi')
          .replace(/no_show/gi, 'Gelmedi / Askıda');

        const enrichResMeta = (targetRef, details) => {
          const byCode = targetRef ? sourceList.find((r) => r.reservation_code === targetRef) : null;
          if (byCode) return byCode;
          const rmMatch = `${targetRef || ''} ${details || ''}`.match(/Oda\s*(\d{1,2})/i);
          if (rmMatch) {
            const rNum = Number(rmMatch[1]);
            const rmObj = rooms.find((x) => Number(x.room_number) === rNum);
            return rmObj ? { room_id: rmObj.id, rooms: rmObj } : null;
          }
          return null;
        };

        const combinedEvents = [
          ...liveEventFeed.map((e) => ({
            id: e.id,
            badge: { text: trCleanText(e.title), cls: e.tone === 'alert' ? 'bg-amber-400/20 text-amber-200 border-amber-400/45' : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
            body: trCleanText(e.body),
            at: e.at,
            isLive: true,
            resMeta: enrichResMeta('', `${e.title} ${e.body}`),
          })),
          ...(staffLogs || []).slice(0, 30).map((l) => ({
            id: `log-${l.id}`,
            badge: actionLabelTr(l.action_type, l.target_ref, l.details),
            body: `${trCleanText(l.details) || 'İşlem kaydedildi'} — 👤 ${l.staff_name || l.staff_code || 'Sistem'}`,
            at: l.created_at,
            isLive: false,
            resMeta: enrichResMeta(l.target_ref, l.details),
          })),
          ...(hkLogs || [])
            .filter((h) => h.status === 'dirty' || h.status === 'inspecting')
            .slice(0, 10)
            .map((h) => {
              const rmObj = rooms.find((x) => Number(x.id) === Number(h.room_id));
              const rmNo = rmObj?.room_number || h.room_id;
              return {
                id: `hk-${h.id}`,
                badge: {
                  text: h.status === 'dirty' ? `🧹 Oda ${rmNo} Temizliğe Atıldı` : `🛎️ Oda ${rmNo} Yeni İstek`,
                  cls: 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40',
                },
                body: `${h.note || 'Oda hareketi'} — 👤 ${h.staff_name || 'Temizlik / Resepsiyon'}`,
                at: h.created_at,
                isLive: false,
                resMeta: rmObj ? { room_id: rmObj.id, rooms: rmObj } : null,
              };
            }),
          ...(autoLogs || [])
            .filter((a) => a.job_name === 'site_analytics' || a.job_name === 'guest_feedback')
            .slice(0, 35)
            .map((a) => {
              const d = a.details || {};
              const ev = a.status || d.event || 'site_click';
              const meta = d.meta || {};
              const devTxt = d.device === 'mobile' ? '📱 Mobil' : d.device === 'desktop' ? '💻 Masaüstü' : '🌐 Web';
              const langTxt = d.lang ? ` [${String(d.lang).toUpperCase()}]` : '';
              const badgeMap = {
                page_view: { text: '👁️ Site Ziyareti', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' },
                site_click: { text: `🖱️ Sitede Tıklandı: ${meta.label || meta.type || 'Buton'}`, cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
                booking_modal_open: { text: `🛎️ Rezervasyon Formu Açıldı (Oda ${meta.roomNum || '?'})`, cls: 'bg-amber-400/20 text-amber-200 border-amber-400/40' },
                booking_submit: { text: `🌐 Siteden Rezervasyon (Oda ${meta.roomNum || '?'})`, cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
                table_reservation: { text: '🌿 Bahçe Masa Rezervasyonu', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' },
                self_checkin: { text: '🪪 Online Self Check-in', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40' },
                cafe_order: { text: `🍽️ Online Sipariş (${meta.unit || ''})`, cls: 'bg-orange-500/20 text-orange-200 border-orange-400/40' },
                guest_feedback: { text: `⭐ Misafir Geri Bildirimi (${ev})`, cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' },
              };
              const badge = badgeMap[ev] || { text: `🌐 Site: ${ev}`, cls: 'bg-white/10 text-gray-200 border-white/20' };
              const infoParts = [
                devTxt + langTxt,
                meta.guest ? `Misafir: ${meta.guest}` : '',
                meta.checkInDate ? `${meta.checkInDate} (${meta.nights || 1} gece)` : '',
                meta.zone ? meta.zone : '',
                d.note ? d.note : '',
                d.referrer && d.referrer !== 'direct' ? `Kaynak: ${d.referrer}` : '',
              ].filter(Boolean).join(' • ');
              return {
                id: `auto-${a.id}`,
                badge,
                body: infoParts || 'Web sitesi etkileşimi kaydedildi',
                at: a.created_at,
                isLive: false,
                resMeta: meta.roomNum ? enrichResMeta('', `Oda ${meta.roomNum}`) : null,
              };
            }),
        ].sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime()).slice(0, 50);

        return (
          <div
            className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-start justify-center sm:justify-end pt-12 sm:pt-16 px-2.5 sm:px-0 sm:pr-6"
            onClick={() => setShowNotifCenter(false)}
          >
            <div
              className="w-full max-w-md rounded-3xl bg-gradient-to-br from-[#132244] via-[#0e1933] to-[#0a1224] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] sm:max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Üst Başlık */}
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-white/[0.02]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400/25 to-indigo-500/25 border border-emerald-400/40 flex items-center justify-center text-base shrink-0">
                    🔔
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-serif text-sm sm:text-base font-bold text-white truncate">Bildirimler</h3>
                    <p className="text-[10px] text-gray-400 truncate">Yeni rezervasyon &amp; canlı hareketler</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {notifPerm === 'granted' ? (
                    <button
                      type="button"
                      onClick={() => pushLiveNotification('🔔 Test Bildirimi', 'Telefon ve tarayıcı bildirimleri sorunsuz çalışıyor!', 'info')}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-300 text-[10px] font-bold active:scale-95"
                    >
                      🔊 Test
                    </button>
                  ) : typeof Notification !== 'undefined' ? (
                    <button
                      type="button"
                      onClick={requestPhoneNotifPermission}
                      className="min-h-[34px] px-2.5 py-1 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[10px] font-extrabold shadow active:scale-95"
                    >
                      📲 Bildirim Aç
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowNotifCenter(false)}
                    className="w-8 h-8 rounded-xl bg-white/10 hover:bg-rose-500/30 text-gray-200 font-bold text-xs flex items-center justify-center active:scale-95"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Ana Sekmeler */}
              <div className="px-4 py-2.5 flex items-center gap-2 border-b border-white/10 bg-black/15">
                <button
                  type="button"
                  onClick={() => setNotifTab('bookings')}
                  className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    notifTab === 'bookings'
                      ? 'bg-emerald-400 text-slate-950 shadow'
                      : 'bg-white/5 hover:bg-white/10 text-gray-300'
                  }`}
                >
                  🆕 Rezervasyonlar ({unreadInWindow.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNotifTab('events')}
                  className={`flex-1 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                    notifTab === 'events'
                      ? 'bg-amber-400 text-slate-950 shadow'
                      : 'bg-white/5 hover:bg-white/10 text-gray-300'
                  }`}
                >
                  ⚡ Hareketler ({combinedEvents.length})
                </button>
              </div>

              {/* İçerik */}
              <div className="p-3.5 sm:p-4 space-y-2.5 overflow-y-auto flex-1">
                {notifTab === 'bookings' ? (
                  <>
                    {/* Zaman Filtresi Tabları */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: '24h', label: 'Son 24 Saat' },
                        { id: '3d', label: '3 Gün' },
                        { id: '7d', label: '7 Gün' },
                        { id: 'all', label: 'Tümü' },
                      ].map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setNotifWindow(w.id)}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition active:scale-95 ${
                            notifWindow === w.id
                              ? 'bg-indigo-500/35 border-indigo-400/60 text-white'
                              : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                          }`}
                        >
                          {w.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowAckedNewRes((v) => !v)}
                        className="ml-auto min-h-[32px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-gray-300 font-semibold"
                      >
                        {showAckedNewRes ? 'Görülmemişler' : `Tümü (${windowFiltered.length})`}
                      </button>
                    </div>

                    {unreadInWindow.length > 0 && (
                      <button
                        type="button"
                        onClick={markAckAll}
                        className="w-full min-h-[34px] py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold active:scale-98"
                      >
                        ✓ Tümünü Görüldü İşaretle ({unreadInWindow.length})
                      </button>
                    )}

                    {tableResLogs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">🌿 Arka Bahçe Masa Rezervasyonları</div>
                        {tableResLogs.slice(0, 5).map((tb) => (
                          <div key={`tb-${tb.id}`} className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-2.5 text-xs flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-white truncate">{tb.guest_name || 'Misafir'} • {tb.guest_count || 2} Kişi</div>
                              <div className="text-[11px] text-emerald-200 truncate">{tb.reserved_date} {tb.reserved_time} • {tb.zone_preference || 'Avlu'}</div>
                              {tb.phone && <a href={`tel:${tb.phone}`} className="text-[10px] text-amber-300 hover:underline">📞 {tb.phone}</a>}
                            </div>
                            <span className="text-[10px] text-gray-300 shrink-0">{formatAgo(tb.created_at)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {visibleBookings.length === 0 ? (
                      <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-6 text-center text-xs text-gray-400">
                        ✅ Bu aralıkta yeni rezervasyon yok.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {visibleBookings.map((r) => {
                          const rmNo = Number(r.rooms?.room_number || r.room_id);
                          const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
                          const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code;
                          const gPhone = rG.map((g) => g.phone).find(Boolean) || '';
                          const ch = chLabel(r.channel);
                          const isUnread = !ackSet.has(r.id);
                          const isFuture = r.check_in > todayStr;
                          const isToday = r.check_in === todayStr;

                          return (
                            <div
                              key={`notif-res-${r.id}`}
                              className={`rounded-2xl p-3 border transition space-y-2 text-xs ${
                                isUnread
                                  ? 'bg-emerald-500/10 border-emerald-400/45'
                                  : 'bg-white/[0.03] border-white/10 opacity-75'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  {renderRoomThumb(rmNo, 'w-9 h-9')}
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-amber-300">Oda {rmNo}</span>
                                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${ch.cls}`}>{ch.text}</span>
                                    </div>
                                    <div className="font-bold text-white truncate">{gName}</div>
                                    {gPhone && (
                                      <a href={`tel:${gPhone}`} className="text-[11px] text-emerald-300 hover:underline">
                                        📞 {gPhone}
                                      </a>
                                    )}
                                  </div>
                                </div>
                                <span className="text-[10px] text-gray-300 whitespace-nowrap font-semibold">
                                  🕒 {formatAgo(r.created_at)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] pt-1.5 border-t border-white/10">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono text-gray-200 font-semibold">{r.check_in} → {r.check_out}</span>
                                  {isFuture && <span className="px-1.5 py-0.5 rounded bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-[10px] font-bold">📅 İleri</span>}
                                  {isToday && <span className="px-1.5 py-0.5 rounded bg-amber-400/25 border border-amber-400/45 text-amber-200 text-[10px] font-bold">⚡ Bugün</span>}
                                </div>
                                <span className="font-bold text-amber-300">{currencySymbol(r.currency)}{Number(r.guest_paid_total || 0).toLocaleString('tr-TR')}</span>
                              </div>

                              <div className="flex items-center gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => { setShowNotifCenter(false); setSelectedRoomModal(r.room_id); }}
                                  className="flex-1 min-h-[36px] py-1.5 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-[11px] active:scale-95"
                                >
                                  🔍 Odayı Aç
                                </button>
                                {isUnread && (
                                  <button
                                    type="button"
                                    onClick={() => markAckOne(r.id)}
                                    className="min-h-[36px] py-1.5 px-3 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/40 text-emerald-200 font-bold text-[11px] active:scale-95"
                                  >
                                    ✓ Görüldü
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    {combinedEvents.length === 0 ? (
                      <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-6 text-center text-xs text-gray-400">
                        Henüz canlı hareket kaydı yok.
                      </div>
                    ) : (
                      combinedEvents.map((ev) => {
                        const rm = ev.resMeta;
                        const rmNo = rm?.rooms?.room_number || (rm?.room_id ? (rooms.find((x) => x.id === rm.room_id)?.room_number || rm.room_id) : null);
                        const hasFullRes = Boolean(rm?.reservation_code);
                        const rG = hasFullRes ? (rm.reservation_guests?.length ? rm.reservation_guests : guests.filter((g) => g.reservation_id === rm.id)) : [];
                        const gName = hasFullRes ? (rG.map((g) => g.full_name).filter(Boolean).join(' & ') || rm.reservation_code) : '';
                        const nCount = hasFullRes && rm.check_in && rm.check_out ? Math.max(1, Math.round((new Date(rm.check_out) - new Date(rm.check_in)) / 86400000)) : 0;
                        const curSym = hasFullRes ? currencySymbol(rm.currency) : '₺';
                        return (
                          <div
                            key={ev.id}
                            className={`rounded-2xl p-3 border space-y-2 text-xs ${
                              ev.isLive ? 'bg-amber-400/10 border-amber-400/35' : 'bg-white/[0.04] border-white/10'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {rmNo && renderRoomThumb(rmNo, 'w-9 h-9')}
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {rmNo && <span className="font-bold text-amber-300">Oda {rmNo}</span>}
                                    <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${ev.badge.cls}`}>
                                      {ev.badge.text}
                                    </span>
                                  </div>
                                  {gName && <div className="font-bold text-white truncate">{gName}</div>}
                                </div>
                              </div>
                              <span className="text-[10px] text-gray-400 whitespace-nowrap font-mono shrink-0">
                                🕒 {ev.at ? new Date(ev.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : ''}
                              </span>
                            </div>

                            {hasFullRes && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] bg-black/25 rounded-xl px-2.5 py-1.5 border border-white/10">
                                <span className="text-gray-200 font-mono">{rm.check_in} → {rm.check_out}</span>
                                <span className="text-gray-400">•</span>
                                <span className="text-sky-200 font-semibold">{nCount} Gece • {rm.guest_count || 1} Kişi</span>
                                <span className="text-gray-400">•</span>
                                <span className="text-amber-300 font-bold">Fiyat: {curSym}{Number(rm.guest_paid_total || 0).toLocaleString('tr-TR')}</span>
                                <span className="text-emerald-300 font-bold">• Tahsilat: {curSym}{Number(rm.paid_amount || 0).toLocaleString('tr-TR')}</span>
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 text-[11px] text-gray-300">
                              <span className="truncate">{ev.body}</span>
                              {rm?.room_id && (
                                <button
                                  type="button"
                                  onClick={() => { setShowNotifCenter(false); setSelectedRoomModal(rm.room_id); }}
                                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-[10px] shrink-0"
                                >
                                  🔍 Odayı Aç
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* AKILLI ONAY & UYARI POPUP MODALI */}
      {confirmAction && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setConfirmAction(null); }}
          className="fixed inset-0 z-[70] bg-[#0b1326]/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
        >
          <div className={`max-w-md w-full rounded-3xl bg-gradient-to-br from-[#1f3666] to-[#142344] border p-6 space-y-4 text-xs shadow-2xl ${confirmAction.tone === 'rose' ? 'border-rose-400/50' : 'border-amber-400/45'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className={`text-[10px] uppercase tracking-widest font-bold ${confirmAction.tone === 'rose' ? 'text-rose-300' : 'text-amber-300'}`}>İŞLEM ONAYI</span>
                <h3 className="font-serif text-lg font-bold text-white mt-0.5">{confirmAction.title}</h3>
              </div>
              <button type="button" onClick={() => setConfirmAction(null)} className="w-8 h-8 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0" aria-label="Kapat">✕</button>
            </div>
            <p className="text-sm text-gray-200 leading-relaxed">{confirmAction.message}</p>
            {confirmAction.details && (
              <div className="rounded-xl bg-black/45 border border-white/10 p-3 text-amber-200 font-medium">{confirmAction.details}</div>
            )}
            {Array.isArray(confirmAction.choices) && confirmAction.choices.length > 0 ? (
              <div className="space-y-2 pt-2 border-t border-white/10">
                {confirmAction.choices.map((ch, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={async () => {
                      const fn = ch.onSelect;
                      setConfirmAction(null);
                      if (fn) await fn();
                    }}
                    className={`w-full px-4 py-2.5 rounded-xl font-bold shadow text-left transition ${ch.cls || 'bg-amber-400 hover:bg-amber-300 text-black'}`}
                  >
                    {ch.label}
                  </button>
                ))}
                <div className="flex justify-end pt-1">
                  <button type="button" onClick={() => setConfirmAction(null)} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 font-semibold">Vazgeç (ESC)</button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button type="button" onClick={() => setConfirmAction(null)} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 font-semibold">Vazgeç (ESC)</button>
                <button
                  type="button"
                  onClick={async () => {
                    const fn = confirmAction.onConfirm;
                    setConfirmAction(null);
                    if (fn) await fn();
                  }}
                  className={`px-4 py-2 rounded-xl font-bold shadow ${confirmAction.tone === 'rose' ? 'bg-rose-500 hover:bg-rose-400 text-white' : 'bg-emerald-500 hover:bg-emerald-400 text-black'}`}
                >
                  {confirmAction.confirmLabel || 'Onayla'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* KİMLİK FOTOĞRAFI BÜYÜTME MODALI (TAM SAYFA) */}
      {zoomedIdPhoto && (
        <div onClick={() => setZoomedIdPhoto(null)} className="fixed inset-0 z-[60] bg-black/95 backdrop-blur-md flex items-center justify-center p-1 sm:p-3 cursor-zoom-out">
          <div className="relative w-full h-full flex items-center justify-center">
            <button type="button" onClick={() => setZoomedIdPhoto(null)} className="absolute top-2 right-2 z-10 w-10 h-10 rounded-full bg-rose-500 text-white font-bold flex items-center justify-center shadow-lg">✕</button>
            <img src={zoomedIdPhoto} alt="Kimlik Belgesi" className="w-full h-full object-contain rounded-xl" />
          </div>
        </div>
      )}

      {/* KALAN TAHSİLAT DETAY MODALI (TABLO GÖRÜNÜMÜ) */}
      {showRemainingModal && (
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowRemainingModal(false); }}
          className="fixed inset-0 z-50 bg-[#0b1326]/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-1.5 sm:p-4"
        >
          <div className="max-w-4xl w-full rounded-3xl bg-gradient-to-br from-[#1d3361] to-[#16274a] border border-rose-400/35 p-6 space-y-4 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] uppercase tracking-widest text-rose-300 font-bold">ÖDEME BEKLEYEN KAYITLAR</span>
                <h3 className="font-serif text-xl font-bold text-white">Kalan Tahsilat Detayı (₺{totalRemaining.toLocaleString('tr-TR')}{totalRemainingEur > 0 ? ` + €${totalRemainingEur.toFixed(0)}` : ''}{totalRemainingUsd > 0 ? ` + $${totalRemainingUsd.toFixed(0)}` : ''})</h3>
              </div>
              <button type="button" onClick={() => setShowRemainingModal(false)} className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center shrink-0 transition" aria-label="Kapat">✕</button>
            </div>
            {remainingRows.length === 0 ? (
              <div className="rounded-xl bg-emerald-500/15 p-4 text-emerald-200">Tüm aktif rezervasyonların ödemesi tamamlanmış!</div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.06]">
                <table className="w-full text-left text-xs">
                  <thead className="text-gray-400 border-b border-white/10 bg-white/[0.03]">
                    <tr><th className="py-2.5 px-3">Oda</th><th className="py-2.5 px-3">Tarih</th><th className="py-2.5 px-3">Misafir / Not</th><th className="py-2.5 px-3">Toplam</th><th className="py-2.5 px-3">Alınan</th><th className="py-2.5 px-3">Kalan</th><th className="py-2.5 px-3 text-right">İşlem</th></tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {remainingRows.map((r) => (
                      <tr key={r.id} className="hover:bg-white/[0.03]">
                        <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">Oda {r.rooms?.room_number}</td>
                        <td className="py-2.5 px-3 text-amber-200 whitespace-nowrap">{r.check_in} → {r.check_out}</td>
                        <td className="py-2.5 px-3 text-gray-300 max-w-[180px] truncate">{r.raw_excel_text || r.notes || r.reservation_code}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{currencySymbol(r.currency)}{r.guest_paid_total}</td>
                        <td className="py-2.5 px-3 text-emerald-300 whitespace-nowrap">{currencySymbol(r.currency)}{r.paid_amount}</td>
                        <td className="py-2.5 px-3 font-bold text-rose-300 whitespace-nowrap">{currencySymbol(r.currency)}{r.remaining_balance}</td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button type="button" onClick={() => collectReservationBalance(r)} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black font-bold">
                              ✅ Tahsil Et
                            </button>
                            <button
                              type="button"
                              onClick={() => openSmartClearDebtModal(r)}
                              className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 font-semibold"
                              title="Ödeme alındı mı, almadan mı sıfırlansın, tamamen iptal mi?"
                            >
                              💸 Borcu Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShowRemainingModal(false);
                                setFocusedResId(r.id);
                                setSelectedRoomModal(r.room_id);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 font-semibold"
                            >
                              ✏️ Detay
                            </button>
                            {isPatron && (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({
                                  title: `Rezervasyonu İptal Et — Oda ${r.rooms?.room_number || r.room_id}`,
                                  message: `${r.reservation_code} kaydını iptal edip listeden kaldırmak istiyor musunuz?`,
                                  confirmLabel: 'Evet, İptal Et',
                                  tone: 'rose',
                                  onConfirm: async () => {
                                    await updateReservationStatus(r, 'cancelled');
                                  },
                                })}
                                className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 font-bold"
                                title="İptal Et & Kaldır"
                              >
                                🗑️
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {/* MİNİ EKİP SOHBETİ & BİLDİRİM MERKEZİ (DEPARTMAN + KİŞİ ID) */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
        {chatOpen && (
          <div className="w-[calc(100vw-2rem)] sm:w-96 rounded-3xl pms-modal border border-amber-400/35 overflow-hidden shadow-2xl flex flex-col max-h-[75vh] text-xs">
            <div className="px-4 py-3 bg-gradient-to-r from-[#1a2e57] to-[#132242] border-b border-white/10 flex items-center justify-between gap-2">
              <div>
                <div className="font-serif font-bold text-white text-sm flex items-center gap-1.5">
                  <span>💬 Ekip &amp; Departman Sohbeti</span>
                </div>
                <div className="text-[10px] text-amber-300">Mutfak • Temizlik • Resepsiyon • Patron • Yazılımcı</div>
              </div>
              <div className="flex items-center gap-1.5">
                {notifPerm !== 'granted' && typeof Notification !== 'undefined' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const p = await Notification.requestPermission();
                      setNotifPerm(p);
                    }}
                    className="px-2 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold text-[10px]"
                    title="Telefona / Tarayıcıya anlık bildirim aç"
                  >
                    🔔 Bildirim Aç
                  </button>
                )}
                <button type="button" onClick={() => setChatOpen(false)} className="w-7 h-7 rounded-full bg-white/10 hover:bg-rose-500/30 text-white font-bold flex items-center justify-center">✕</button>
              </div>
            </div>

            {/* 2 Ayrı Seçim Modu: Departman veya Personel ID */}
            <div className="p-2.5 bg-white/[0.04] border-b border-white/10 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setChatMode('department')}
                  className={`py-1.5 rounded-xl font-bold transition ${chatMode === 'department' ? 'bg-amber-400 text-slate-950' : 'bg-white/[0.06] text-gray-300'}`}
                >
                  🏢 Departman Seç
                </button>
                <button
                  type="button"
                  onClick={() => setChatMode('direct')}
                  className={`py-1.5 rounded-xl font-bold transition ${chatMode === 'direct' ? 'bg-emerald-400 text-slate-950' : 'bg-white/[0.06] text-gray-300'}`}
                >
                  👤 ID ile Kişi Seç
                </button>
              </div>
              {chatMode === 'department' ? (
                <div className="flex flex-wrap gap-1">
                  {[
                    { id: 'all', label: '📢 Tümü' },
                    { id: 'patron', label: '👑 Patron' },
                    { id: 'reception', label: '🏨 Resepsiyon' },
                    { id: 'kitchen', label: '👨‍🍳 Mutfak' },
                    { id: 'housekeeping', label: '🧹 Temizlik' },
                    { id: 'developer', label: '💻 Yazılımcı' },
                  ].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setChatTargetDept(d.id)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${chatTargetDept === d.id ? 'bg-sky-400 text-slate-950' : 'bg-white/[0.07] text-gray-300 hover:bg-white/15'}`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              ) : (
                <select
                  value={chatTargetStaff}
                  onChange={(e) => setChatTargetStaff(e.target.value)}
                  className="w-full rounded-xl bg-[#101c36] border border-emerald-400/35 px-2.5 py-1.5 text-white font-semibold"
                >
                  <option value="">— Personel ID Seçin —</option>
                  {!staffList.some((s) => String(s.staff_code || '').toUpperCase() === 'ADMIN') && (
                    <option value="ADMIN">ADMIN • Patron / Yönetim (patron)</option>
                  )}
                  {staffList.filter((s) => s.active !== false).map((s) => (
                    <option key={s.id || s.staff_code} value={s.staff_code}>
                      {s.staff_code} • {s.full_name} ({s.role})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Mesaj Akışı */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-[200px] max-h-[300px]">
              {chatMessages.length === 0 ? (
                <div className="text-center text-gray-400 py-8">Henüz mesaj yok — ilk mesajı gönderin!</div>
              ) : chatMessages.filter((m) => {
                const myC = (staffSession?.staff_code || 'ADMIN').toUpperCase();
                if (chatMode === 'direct') {
                  if (m.target_type !== 'direct') return false;
                  if (chatTargetStaff) {
                    const tC = chatTargetStaff.toUpperCase();
                    return (m.sender_code?.toUpperCase() === tC && m.target_staff_code?.toUpperCase() === myC)
                      || (m.sender_code?.toUpperCase() === myC && m.target_staff_code?.toUpperCase() === tC);
                  }
                  return m.sender_code?.toUpperCase() === myC || m.target_staff_code?.toUpperCase() === myC;
                }
                if (m.target_type !== 'department') return false;
                if (chatTargetDept === 'all') return m.target_dept === 'all';
                return m.target_dept === chatTargetDept;
              }).map((m) => {
                const isMine = (m.sender_code || '').toUpperCase() === (staffSession?.staff_code || 'ADMIN').toUpperCase();
                return (
                  <div key={m.id} className={`rounded-2xl p-2.5 border ${isMine ? 'bg-emerald-500/15 border-emerald-400/30 ml-6' : 'bg-white/[0.07] border-white/10 mr-6'}`}>
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold text-amber-300">{m.sender_name} ({m.sender_code})</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-gray-400">{new Date(m.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
                        {isPatron && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (session) {
                                await supabase.from('staff_messages').delete().eq('id', m.id);
                              } else if (staffSession) {
                                const delPin = staffPinRef.current || staffPin || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('ms_staff_pin') || '' : '');
                                await supabase.rpc('delete_staff_message', {
                                  p_staff_code: staffSession.staff_code,
                                  p_pin_code: delPin,
                                  p_message_id: m.id,
                                });
                              }
                              setChatMessages((prev) => prev.filter((x) => x.id !== m.id));
                            }}
                            className="px-1.5 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 font-bold"
                            title="Mesajı Sil (Admin/Patron)"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[10px] text-sky-300 font-semibold mt-0.5">
                      {m.target_type === 'direct' ? `👤 Kişiye: ${m.target_staff_code}` : `🏢 Departman: ${m.target_dept === 'all' ? 'Tüm Ekip' : m.target_dept}`}
                    </div>
                    <div className="text-white mt-1 leading-relaxed break-words">{m.message}</div>
                  </div>
                );
              })}
            </div>

            {chatError && <div className="px-3 py-1.5 bg-rose-500/20 text-rose-200 text-[11px]">{chatError}</div>}

            <form onSubmit={sendChatMessage} className="p-2.5 border-t border-white/10 flex gap-1.5 bg-[#0f1a33]">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={chatMode === 'direct' ? 'Kişiye mesaj yaz...' : 'Departmana mesaj yaz...'}
                className="flex-1 min-w-0 rounded-xl bg-white/[0.08] border border-white/15 px-3 py-2 text-white"
              />
              <button type="submit" className="px-3.5 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold shrink-0">
                Gönder
              </button>
            </form>
          </div>
        )}

        <button
          type="button"
          onClick={() => { setChatOpen((v) => !v); setChatUnread(0); fetchChatMessages(false); }}
          className="px-4 py-3 rounded-full bg-gradient-to-r from-amber-400 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-slate-950 font-extrabold text-xs shadow-xl shadow-black/40 flex items-center gap-2 transition active:scale-95"
        >
          <span>💬 Ekip Sohbet</span>
          {chatUnread > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-extrabold animate-pulse">
              {chatUnread}
            </span>
          )}
        </button>
      </div>

      {/* Z-Raporu JPEG Önizleme & +90 544 715 82 00 WhatsApp Gönderim Modalı */}
      {zReportPreview && createPortal(
        <div className="fixed inset-0 z-[10000] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-[#101c36] border border-amber-400/40 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="font-serif text-lg font-bold text-amber-300">📸 Gün Sonu Z-Raporu (JPEG)</h3>
                <p className="text-xs text-gray-300">Oda Servisi, Arka Bahçe, Kasa (Nakit/POS/Şirket IBAN/Şahıs IBAN) ve KBS Özeti</p>
              </div>
              <button type="button" onClick={() => setZReportPreview(null)} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold">✕ Kapat</button>
            </div>
            <div className="rounded-2xl overflow-hidden border border-white/15 bg-black/40">
              <img src={zReportPreview.dataUrl} alt="Z-Raporu JPEG" className="w-full h-auto max-h-[55vh] object-contain mx-auto" />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
              <a
                href={zReportPreview.dataUrl}
                download={zReportPreview.fileName}
                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold"
              >
                ⬇️ JPEG İndir ({zReportPreview.fileName})
              </a>
              <button
                type="button"
                onClick={async () => {
                  try { await navigator.clipboard.writeText(zReportPreview.textSummary); } catch {}
                  setStatusMsg('Z-Raporu özeti panoya kopyalandı!');
                }}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold"
              >
                📋 Özeti Kopyala
              </button>
              <a
                href={`https://wa.me/${Z_REPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(zReportPreview.textSummary)}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold"
              >
                💬 +90 544 715 82 00 WhatsApp’a Gönder
              </a>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
