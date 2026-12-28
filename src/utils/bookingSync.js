import { sourceNote } from '../lib/leadSource.js';
import { getBookingSource } from './siteAnalytics.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../lib/supabaseClient';

export const SYNC_STORAGE_KEY = 'modasuite_sync_v1';
export const SEED_VER_KEY = 'modasuite_seed_ver';
// KVKK: eski Excel tohum verisi (misafir ad/telefon) artık site paketine GİRMEZ; sürüm değişince ziyaretçinin
// tarayıcısında kalan eski kopya da silinir. Takvim yalnızca canlı, kişisel veri içermeyen dolu-tarih servisinden gelir.
export const CURRENT_SEED_VER = 'v2026_12_live_only';
export const ICAL_STORAGE_KEY = 'modasuite_ical_urls_v1';

// Sayfa açıldığında, pencere odaklandığında ve 60 sn'de bir Supabase'deki canlı dolu tarihleri çekip vitrin takvimini günceller (Pİİ olmadan)
export function refreshPublicOccupiedDates() {
  if (typeof window === 'undefined') return;
  fetch(`${SUPABASE_URL}/rest/v1/rpc/get_public_occupied_dates`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      'Content-Type': 'application/json',
    },
    body: '{}',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((rows) => {
      if (Array.isArray(rows)) {
        const mapped = rows.map((r, idx) => ({
          id: `sb-${r.room}-${r.checkIn}-${idx}`,
          room: String(r.room),
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          source: 'supabase',
        }));
        localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(mapped));
        localStorage.setItem(SEED_VER_KEY, CURRENT_SEED_VER);
        window.dispatchEvent(new Event('modasuite:sync'));
      }
    })
    .catch(() => {});
}

if (typeof window !== 'undefined') {
  refreshPublicOccupiedDates();
  const pathNow = window.location.pathname || '';
  if (!pathNow.includes('yonetim')) {
    window.addEventListener('focus', refreshPublicOccupiedDates);
    setInterval(refreshPublicOccupiedDates, 60000);
  }

  // Ana vitrin sitesinde yalnızca Müşteri Girişleri (Otel & Arka Bahçe Kafe) üst menü kutusunun hemen altında gösterilir
  const path = window.location.pathname || '';
  if (!path.includes('yonetim') && !path.includes('musteri')) {
    const mountGuestBar = () => {
      if (document.getElementById('ms-guest-entry-pill')) return true;
      const header = document.querySelector('header');
      if (!header) return false;
      const bar = document.createElement('div');
      bar.id = 'ms-guest-entry-pill';
      bar.className = 'pointer-events-auto liquid-glass-pill rounded-full px-2 py-1 flex items-center gap-1.5 shadow-lg';
      bar.innerHTML =
        '<a href="/musteri.html?tip=otel" style="color:#fcd34d;font-size:clamp(9.5px,3vw,11px);font-weight:700;text-decoration:none;padding:4px clamp(5px,2vw,10px);border-radius:9999px;background:rgba(245,158,11,0.16);white-space:nowrap;">🏨 Otel Misafiri Girişi</a>' +
        '<a href="/musteri.html?tip=kafe" style="color:#6ee7b7;font-size:clamp(9.5px,3vw,11px);font-weight:700;text-decoration:none;padding:4px clamp(5px,2vw,10px);border-radius:9999px;background:rgba(16,185,129,0.16);white-space:nowrap;">🌿 Arka Bahçe Kafe Giriş / Kayıt</a>';
      header.appendChild(bar);
      return true;
    };
    const timer = setInterval(() => {
      if (mountGuestBar()) clearInterval(timer);
    }, 250);
    setTimeout(() => clearInterval(timer), 8000);
  }
}

// 10 Gerçek Otel Odası ve Web Sitesi Süit Eşleşmesi
export const HOTEL_ROOMS = [
  { num: '1', suiteId: 'deluxe-1plus1', type: '1+1 Çift Yataklı Deluxe Süit', rate: 4850 },
  { num: '2', suiteId: 'deluxe-1plus1', type: '1+1 Çift Yataklı Deluxe Süit', rate: 4850 },
  { num: '3', suiteId: 'garden-deluxe', type: 'Yeşil Avlu & Deluxe Süit', rate: 4350 },
  { num: '4', suiteId: 'garden-deluxe', type: 'Yeşil Avlu & Deluxe Süit', rate: 4350 },
  { num: '5', suiteId: 'deluxe-1plus1', type: '1+1 Çift Yataklı Deluxe Süit', rate: 4850 },
  { num: '6', suiteId: 'deluxe-1plus1', type: '2+1 Çift Yataklı Süit', rate: 5350 },
  { num: '7', suiteId: 'garden-deluxe', type: 'Yeşil Avlu & Deluxe Süit', rate: 4350 },
  { num: '8', suiteId: 'garden-deluxe', type: 'Yeşil Avlu & Deluxe Süit', rate: 4350 },
  { num: '9', suiteId: 'moda-attic', type: 'Moda Çatı & Teras Süit', rate: 5250 },
  { num: '10', suiteId: 'moda-attic', type: 'Moda Çatı & Teras Süit', rate: 5250 },
];

export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + Number(days || 1));
  return d.toISOString().slice(0, 10);
}

export function datesOverlap(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

export function loadSyncedBookings() {
  try {
    const raw = localStorage.getItem(SYNC_STORAGE_KEY);
    const ver = localStorage.getItem(SEED_VER_KEY);
    if (raw && ver === CURRENT_SEED_VER) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    // Eski sürüm (Excel tohumlu, kişisel veri içerebilir) → tamamen sil
    localStorage.removeItem(SYNC_STORAGE_KEY);
  } catch (e) {
    console.warn('Sync okuma hatası:', e);
  }
  return [];
}

export function saveSyncedBookings(bookings) {
  try {
    localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(bookings));
    window.dispatchEvent(new Event('modasuite:sync'));
  } catch (e) {
    console.warn('Sync kayıt hatası:', e);
  }
}

export function isRoomAvailable(roomNum, checkIn, nights, bookings) {
  const checkOut = addDays(checkIn, nights);
  const hasConflict = bookings.some(
    (b) =>
      String(b.room) === String(roomNum) &&
      datesOverlap(checkIn, checkOut, b.checkIn, b.checkOut || addDays(b.checkIn, b.nights || 1))
  );
  return { isAvailable: !hasConflict, checkOut };
}

export function getSuiteAvailability(suiteId, checkIn, nights, bookings, roomNum = null) {
  if (roomNum) {
    const res = isRoomAvailable(roomNum, checkIn, nights, bookings);
    const roomObj = HOTEL_ROOMS.find((r) => String(r.num) === String(roomNum));
    return {
      totalRooms: 1,
      availableCount: res.isAvailable ? 1 : 0,
      availableRooms: res.isAvailable && roomObj ? [roomObj] : [],
      isAvailable: res.isAvailable,
      checkOut: res.checkOut,
    };
  }
  const checkOut = addDays(checkIn, nights);
  const suiteRooms = HOTEL_ROOMS.filter((r) => r.suiteId === suiteId);
  const availableRooms = suiteRooms.filter((room) => {
    const hasConflict = bookings.some(
      (b) =>
        String(b.room) === String(room.num) &&
        datesOverlap(checkIn, checkOut, b.checkIn, b.checkOut || addDays(b.checkIn, b.nights || 1))
    );
    return !hasConflict;
  });
  return {
    totalRooms: suiteRooms.length,
    availableCount: availableRooms.length,
    availableRooms,
    isAvailable: availableRooms.length > 0,
    checkOut,
  };
}

export function createWebReservation({ suiteId, roomNum, suiteName, checkIn, nights, guests, guestName, guestPhone, rate, total, includeArkaBahce }) {
  const bookings = loadSyncedBookings();
  const avail = getSuiteAvailability(suiteId, checkIn, nights, bookings, roomNum);
  const assignedRoom = roomNum || avail.availableRooms[0]?.num || HOTEL_ROOMS.find((r) => r.suiteId === suiteId)?.num || '2';

  const newBooking = {
    id: 'web-' + Date.now(),
    room: assignedRoom,
    guest: guestName || 'Web Misafiri',
    phone: guestPhone || '',
    channel: 'Direkt Web',
    checkIn,
    checkOut: avail.checkOut,
    nights: Number(nights),
    guests: Number(guests),
    // Kuponlu toplamı yuvarlamadan gönder: gece ortalaması × gece, %5 indirimi kuruşla aşıp sunucuda tam fiyata dönüyordu
    rate: Number(total) > 0 ? Math.round(Number(total)) : Number(rate) * Number(nights),
    note: [sourceNote(getBookingSource()), `${suiteName}${includeArkaBahce ? ' + Arka Bahçe VIP Masa' : ''}`].filter(Boolean).join(' • '),
    source: 'web',
    createdAt: new Date().toISOString(),
  };

  const updated = [newBooking, ...bookings];
  saveSyncedBookings(updated);

  let syncPromise = Promise.resolve({ ok: true });
  if (typeof window !== 'undefined') {
    syncPromise = fetch(`${SUPABASE_URL}/rest/v1/rpc/create_public_web_reservation`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        'Content-Type': 'application/json',
      },
      keepalive: true,
      body: JSON.stringify({
        p_room_number: Number(assignedRoom),
        p_check_in: checkIn,
        p_check_out: avail.checkOut,
        p_guest_name: newBooking.guest,
        p_guest_phone: newBooking.phone,
        p_guest_count: Number(guests || 2),
        p_total_amount: newBooking.rate,
        p_notes: newBooking.note,
      }),
    })
      .then(async (r) => {
        if (!r.ok) {
          const errTxt = await r.text().catch(() => '');
          return { ok: false, error: errTxt || `HTTP ${r.status}` };
        }
        // RPC hatada da HTTP 200 + {ok:false} döner (ör. "oda dolu"): gövdeyi okumadan başarı sayma
        const data = await r.json().catch(() => null);
        if (data && data.ok === false) {
          return { ok: false, error: String(data.error || 'rejected') };
        }
        if (data?.reservation_code) newBooking.reservationCode = data.reservation_code;
        if (Number(data?.total) > 0) newBooking.rate = Number(data.total);
        fetch('https://panel.modasuitehotel.com/api/push-notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            action: 'send',
            kind: 'web_booking',
            ref: newBooking.reservationCode || '',
            title: `🆕 Web Rezervasyon — Oda ${assignedRoom}`,
            body: `${newBooking.guest} (${checkIn} → ${avail.checkOut}) • ₺${newBooking.rate}`,
            url: '/yonetim.html',
            tag: `web-${newBooking.id}`,
          }),
        }).catch(() => {});
        return { ok: true, reservationCode: newBooking.reservationCode || '', total: newBooking.rate };
      })
      .catch((e) => ({ ok: false, error: String(e?.message || e) }));
  }

  return { booking: newBooking, updatedBookings: updated, syncPromise };
}
