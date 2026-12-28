// Kasa hesapları (saf fonksiyonlar — ekrandan bağımsız test edilebilir).

// "2.500" → 2500 • "2.500,50" → 2500.5 • "2500.50" → 2500.5 • "2,500.75" → 2500.75
// (iPhone klavyesi dile göre nokta ya da virgül verir; eskiden 2500.50 → 250050 oluyordu.)
export function parseTutar(v) {
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  const lastDot = s.lastIndexOf('.'); const lastCom = s.lastIndexOf(',');
  if (lastDot >= 0 && lastCom >= 0) {
    const dec = lastDot > lastCom ? '.' : ',';
    s = s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (lastDot >= 0 || lastCom >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = s.split(sep);
    const thousands = parts.length > 2 || (parts[parts.length - 1].length === 3 && parts[0] !== '0' && parts[0] !== '');
    s = thousands ? parts.join('') : parts.join('.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export const currencyOf = (l) => (/\[EUR\]/i.test(l?.payment_method || '') ? 'EUR' : /\[USD\]/i.test(l?.payment_method || '') ? 'USD' : 'TRY');

const pad = (n) => String(n).padStart(2, '0');
export const addDaysIso = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
export const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };

export function periodRange(key, today, from) {
  const ym = today.slice(0, 7);
  if (key === 'today') return { from: today, to: today };
  if (key === 'yesterday') { const y = addDaysIso(today, -1); return { from: y, to: y }; }
  if (key === 'last7') return { from: addDaysIso(today, -6), to: today };
  if (key === 'week') { const wd = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7; const mon = addDaysIso(today, -wd); return { from: mon, to: addDaysIso(mon, 6) }; }
  if (key === 'next') { const n = nextMonth(ym); return { from: `${n}-01`, to: monthEnd(n) }; }
  if (key === 'all') return { from, to: '9999-12-31' };
  return { from: `${ym}-01`, to: monthEnd(ym) };
}

// Paranın kaynağı: Airbnb / Expedia / Booking / doğrudan (otelin kendi tahsilatı)
export function sourceOf(l) {
  const s = `${l.payment_method || ''} ${l.external_uid || ''}`.toLowerCase();
  if (/airbnb/.test(s)) return 'airbnb';
  if (/expedia/.test(s)) return 'expedia';
  if (/booking/.test(s)) return 'booking';
  return 'otel';
}

// Alınan ciro (kasa defterindeki gelir) + alacak (konaklaması başlamış, parası bekleniyor) = toplam ciro.
// expected: [{ source, date, amount(₺), earned }] — tarihi geçmiş alacaklar "bugün" sayılır.
// earned === false: misafir henüz gelmedi (iptal olabilir) → "ileri" toplanır, ciroya KATILMAZ.
// Borç ödemesi (category borc_odeme) işletme gideri değildir; ayrı gösterilir ama kalandan düşülür.
export function ciroSummary({ ledger = [], expected = [], range, today, fx = {} }) {
  const toTry = (amt, cur) => (cur === 'TRY' ? amt : amt * Number(fx[cur] || 0));
  const inR = (d) => d >= range.from && d <= range.to;
  const src = {};
  const row = (k) => src[k] || (src[k] = { alinan: 0, alinacak: 0, ileri: 0 });
  const out = { alinan: 0, alinacak: 0, ileri: 0, gider: 0, borc: 0, eur: 0, usd: 0, kurEksik: false, kaynak: src };
  ledger.forEach((l) => {
    const d = String(l.entry_date || '');
    if (!inR(d) || d > today) return;
    const amt = Number(l.amount || 0); const cur = currencyOf(l);
    if (cur !== 'TRY' && !Number(fx[cur] || 0)) out.kurEksik = true;
    const t = toTry(amt, cur);
    if (l.entry_type === 'gelir') {
      out.alinan += t; row(sourceOf(l)).alinan += t;
      if (cur === 'EUR') out.eur += amt;
      if (cur === 'USD') out.usd += amt;
    } else if (l.category === 'borc_odeme') out.borc += t;
    else out.gider += t;
  });
  expected.forEach((e) => {
    const d = e.date < today ? today : e.date;
    if (!inR(d)) return;
    const k = e.earned === false ? 'ileri' : 'alinacak';
    out[k] += Number(e.amount || 0); row(e.source)[k] += Number(e.amount || 0);
  });
  out.toplam = out.alinan + out.alinacak;
  out.net = out.alinan - out.gider - out.borc;
  return out;
}

// Gecelik ciro: rezervasyonun otele kalan neti, kalınan gecelere eşit bölünür. Para ne zaman yatarsa yatsın
// o günün gerçek satışını gösterir (Airbnb parası 1 hafta, Expedia ~1 ay sonra gelir).
const AIRBNB_NET = 0.814; // net bilinmiyorsa: %18,6 Airbnb kesintisi
export function netOfReservation(r) {
  const gross = Number(r.guest_paid_total || 0); const net = Number(r.net_payout_to_hotel || 0);
  if (gross <= 0) return 0;
  if (net > 0) return net;
  return r.channel === 'airbnb' ? gross * AIRBNB_NET : gross;
}

const mondayOf = (d) => addDaysIso(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

// Gün / hafta / ay raporu: [{ key, from, to, dolu, gecelik, giren, gider, borc }]. Boş günler de listelenir.
export function periodReport({ ledger = [], reservations = [], range, group = 'day', fx = {} }) {
  const rate = (cur) => (!cur || cur === 'TRY' ? 1 : Number(fx[cur] || 0));
  const days = {};
  for (let d = range.from, i = 0; d <= range.to && i < 1100; d = addDaysIso(d, 1), i += 1) days[d] = { rooms: new Set(), gecelik: 0, giren: 0, gider: 0, borc: 0 };
  ledger.forEach((l) => {
    const t = days[l.entry_date]; if (!t) return;
    const v = Number(l.amount || 0) * rate(currencyOf(l));
    if (l.entry_type === 'gelir') t.giren += v; else if (l.category === 'borc_odeme') t.borc += v; else t.gider += v;
  });
  reservations.forEach((r) => {
    if (!r.check_in || !r.check_out) return;
    const nights = Math.max(1, Math.round((Date.parse(`${r.check_out}T12:00:00Z`) - Date.parse(`${r.check_in}T12:00:00Z`)) / 86400000));
    const per = (netOfReservation(r) * rate(r.currency)) / nights;
    for (let i = 0; i < nights; i += 1) {
      const t = days[addDaysIso(r.check_in, i)];
      if (t) { t.gecelik += per; t.rooms.add(r.rooms?.room_number ?? r.room_id ?? r.id); }
    }
  });
  const out = {};
  Object.entries(days).forEach(([d, t]) => {
    const key = group === 'month' ? d.slice(0, 7) : group === 'week' ? mondayOf(d) : d;
    const o = out[key] || (out[key] = { key, from: d, to: d, dolu: 0, gecelik: 0, giren: 0, gider: 0, borc: 0 });
    o.to = d; o.dolu += t.rooms.size;
    ['gecelik', 'giren', 'gider', 'borc'].forEach((k) => { o[k] += t[k]; });
  });
  return Object.values(out);
}

// Panelin en son çektiği canlı kur. Hiç çekilmediyse live=false döner; o durumda dövizli tahsilat çevrilmez.
export function savedFx() {
  // Otel bilgisayarındaki bot (tarayıcı yok) kuru buraya yazar
  const g = globalThis.__msFx;
  if (Number(g?.EUR) > 0 && Number(g?.USD) > 0) return { EUR: Number(g.EUR), USD: Number(g.USD), live: true };
  try {
    const x = JSON.parse(localStorage.getItem('ms_fx_rates') || 'null');
    if (Number(x?.EUR) > 0 && Number(x?.USD) > 0) return { EUR: Number(x.EUR), USD: Number(x.USD), live: true };
  } catch { /* depolama kapalı */ }
  return { EUR: 55, USD: 51.5, live: false }; // yalnız ekran için yaklaşık değer (Aralık 2026)
}
