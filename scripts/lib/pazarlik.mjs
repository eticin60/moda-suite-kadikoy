// Fikret'in pazarlık aklı (sahip kararı, 28 Ara 2026). Saf hesap: ağ ve yapay zeka yok, testleri tests/pazarlik.test.mjs.
//
// Fikir: indirim payını GECENİN DOLULUĞU belirler. Otel boşsa iner, doluysa inmez. Yılbaşı zamlı geceler de aynı kurala
// uyar. Nakitte en çok %40 (sahip kararı 31.12: 7.500'lük oda nakit 5.500 → 5.000 → 4.500), kart ve havalede en çok %12.
// Gece fiyatı indirimle 2.500'ün altına inmez. Fiyatlar 100'ün katıdır (küsurat yok).
// Yapay zeka alt sınırı hiç görmez; her adımda koddan yalnız TEK bir fiyat alır.
import { nightlyPrice, isHolidayDate, isWeekendDate } from '../../src/utils/pricing.js';

// Oranları değiştirmek için yalnız bu tablo: o gece satılabilir odaların en az "empty" kadarı boşsa bu indirim payı geçerli.
export const DISCOUNT_TIERS = [
  { empty: 0.6, cash: 0.40, card: 0.12 },
  { empty: 0.4, cash: 0.33, card: 0.07 },
  { empty: 0.2, cash: 0.27, card: 0.03 },
  { empty: 0, cash: 0, card: 0 },
];
// Hafta sonu geceleri (Cuma, Cumartesi, Pazar) talep yüksek: indirim yarıdan az (sahip kararı 31.12).
export const WEEKEND_TIERS = [
  { empty: 0.6, cash: 0.20, card: 0.07 },
  { empty: 0.4, cash: 0.15, card: 0.05 },
  { empty: 0.2, cash: 0.10, card: 0 },
  { empty: 0, cash: 0, card: 0 },
];
const MIN_NIGHT = 2500;
// Uzun konaklama (14+ gece): tek fiyat yok, ARALIK var (sahip kararı 28.12: "oda 3-4 için 65.000 – 80.000 arası"). Fikret pazarlık
// yapmaz, kayıt açmaz; kesin fiyatı ekip arayıp verir. low/high: liste toplamından düşülen pay; otel doldukça azalır (k). step: yuvarlama.
export const LONG_STAY = {
  minNights: 14,
  byNights: [{ nights: 28, low: 0.52, high: 0.4, step: 5000 }, { nights: 14, low: 0.33, high: 0.22, step: 1000 }],
  byEmpty: [{ empty: 0.6, k: 1 }, { empty: 0.4, k: 0.8 }, { empty: 0.2, k: 0.55 }, { empty: 0, k: 0.3 }],
};
const EARLY_DAYS = 14; // bundan ileri geceler nasılsa boş görünür: bir basamak az indirim
const LATE_HOUR = 19; // bu akşam 19.00'dan sonraki girişte bir basamak fazla indirim (sahip kararı 31.12)
const OPEN_FROM = 0.10; // nakit payı en az bu kadarsa ilk mesajda nakit fiyatı kendiliğinden söylenir

const down100 = (n) => Math.floor(n / 100) * 100;
const up100 = (n) => Math.ceil(n / 100 - 1e-9) * 100;
const dayDiff = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400000);
const addDay = (s, n) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function tierFor(emptyShare, { leadDays = 1, hour = 12, weekend = false } = {}) {
  const tiers = weekend ? WEEKEND_TIERS : DISCOUNT_TIERS;
  let i = tiers.findIndex((t) => emptyShare >= t.empty - 1e-9);
  if (i < 0) i = tiers.length - 1;
  if (leadDays > EARLY_DAYS) i = Math.min(tiers.length - 1, i + 1);
  else if (leadDays <= 0 && hour >= LATE_HOUR) i = Math.max(0, i - 1);
  return tiers[i];
}

// İki ara adım + son fiyat; hepsi listenin altında, tekrar yok.
function stepsFor(list, floor) {
  const gap = list - floor;
  return [...new Set([up100(list - gap * 0.67), up100(list - gap * 0.85), floor])].filter((n) => n < list && n >= floor).sort((a, b) => b - a);
}

// Bir konaklamanın fiyatı. empty: gece gece boş oda oranı (dizi) ya da tek oran. today/hour: İstanbul.
export function quoteStay({ weekday, weekend, checkIn, nights, empty = 0, today = null, hour = 12 }) {
  let raw = 0; let cash = 0; let card = 0; let holidayNights = 0; let weekendNights = 0; const perNight = [];
  for (let i = 0; i < nights; i += 1) {
    const day = addDay(checkIn, i);
    const d = new Date(`${day}T12:00:00`);
    const p = nightlyPrice(weekday, weekend, d);
    const share = Array.isArray(empty) ? Number(empty[i] ?? 0) : Number(empty);
    const t = tierFor(share, { leadDays: today ? dayDiff(day, today) : 1, hour, weekend: isWeekendDate(d) });
    raw += p; cash += p * (1 - t.cash); card += p * (1 - t.card);
    if (isHolidayDate(d)) holidayNights += 1;
    if (isWeekendDate(d)) weekendNights += 1;
    perNight.push({ date: d, price: p });
  }
  if (nights >= LONG_STAY.minNights) {
    const avg = Array.isArray(empty) ? empty.reduce((s, e) => s + Number(e || 0), 0) / (empty.length || 1) : Number(empty);
    const t = LONG_STAY.byNights.find((x) => nights >= x.nights);
    const k = LONG_STAY.byEmpty.find((x) => avg >= x.empty - 1e-9).k;
    const near = (share) => Math.round((raw * (1 - share * k)) / t.step) * t.step;
    const low = near(t.low);
    const high = Math.max(near(t.high), low + t.step);
    return { list: high, siteList: raw, cashFloor: low, cardFloor: low, cashSteps: [], cardSteps: [], openCash: null, holidayNights, weekendNights, perNight, longStay: true };
  }
  const list = down100(raw);
  const cashFloor = Math.min(list, Math.max(MIN_NIGHT * nights, up100(cash)));
  const cardFloor = Math.min(list, Math.max(MIN_NIGHT * nights, up100(card)));
  const cashSteps = stepsFor(list, cashFloor);
  const openCash = list > 0 && 1 - cash / raw >= OPEN_FROM - 1e-9 && cashSteps.length ? cashSteps[0] : null;
  return { list, siteList: raw, cashFloor, cardFloor, cashSteps, cardSteps: stepsFor(list, cardFloor), openCash, holidayNights, weekendNights, perNight };
}

// Anlaşılan tutar kurala uyuyor mu? Liste üstü listeye çekilir. offered: bu misafire daha önce verilmiş fiyat (sözümüz geçerli kalır).
export function checkAgreedPrice(quote, agreed, method, offered = null) {
  if (!(quote?.list > 0)) return { ok: false, reason: 'price_missing' };
  if (agreed == null || agreed === '') return { ok: true, total: quote.list, discounted: false };
  const n = Number(agreed);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: 'invalid' };
  const floor = method === 'cash' ? quote.cashFloor : quote.cardFloor;
  if (n < Math.min(floor, Number(offered) > 0 ? Number(offered) : floor)) return { ok: false, reason: 'below_floor' };
  const total = Math.min(quote.list, Math.round(n));
  return { ok: true, total, discounted: total < quote.list };
}

// Pazarlığın bir adımı. state: { price, met } bu misafire son verilen fiyat. customerOffer: misafirin söylediği tutar (yoksa null).
// Dönen sonuc: 'kabul' (misafirin teklifi alındı) | 'teklif' (yeni fiyat) | 'son' (daha inilmez).
export function negotiate({ quote, method, state = null, customerOffer = null }) {
  const cash = method === 'cash';
  const floor = cash ? quote.cashFloor : quote.cardFloor;
  const steps = cash ? quote.cashSteps : quote.cardSteps;
  const cur = Math.min(quote.list, state?.price || (cash && quote.openCash) || quote.list);
  const met = Boolean(state?.met);
  const co = Number(customerOffer) > 0 ? Number(customerOffer) : null;
  const next = steps.find((s) => s < cur);
  if (co != null && co >= cur) return { sonuc: 'kabul', fiyat: cur, state: { price: cur, met } };
  if (co != null && co >= floor) {
    const theirs = Math.min(cur, up100(co));
    const middle = up100((co + cur) / 2);
    if (met || cur - co <= quote.list * 0.03 || middle >= cur) return { sonuc: 'kabul', fiyat: theirs, state: { price: theirs, met: true } };
    return { sonuc: 'teklif', fiyat: middle, state: { price: middle, met: true } }; // ortada buluşma, bir kez
  }
  if (next) return { sonuc: 'teklif', fiyat: next, sonFiyat: next === floor, state: { price: next, met } };
  return { sonuc: 'son', fiyat: cur, mudureSor: co != null && co >= floor * 0.9, state: { price: cur, met } };
}

// Gece gece boş oda oranı. sellableIds: satışta olan oda no listesi. Okunamazsa fallback (aralık oranı) kullanılır.
export async function loadEmptyShares(sbGet, { checkIn, nights, sellableIds, fallback = 0 }) {
  const end = addDay(checkIn, nights);
  let rows = null;
  try {
    rows = await sbGet(`reservations?select=room_id,check_in,check_out,status&status=not.in.(cancelled,no_show,checked_out)&check_in=lt.${end}&check_out=gt.${checkIn}&limit=1000`);
  } catch { /* aşağıda yedek oran */ }
  if (!Array.isArray(rows) || !sellableIds.length) return Array(nights).fill(fallback);
  const ids = new Set(sellableIds.map(Number));
  return Array.from({ length: nights }, (_, i) => {
    const day = addDay(checkIn, i);
    const busy = new Set(rows.filter((r) => ids.has(Number(r.room_id)) && r.check_in <= day && r.check_out > day).map((r) => Number(r.room_id)));
    return 1 - busy.size / ids.size;
  });
}
