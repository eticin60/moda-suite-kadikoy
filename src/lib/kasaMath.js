import { airbnbArrivalDate } from './otaPayouts.js';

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
export const airbnbCode = (r) => {
  const d = String(r.external_reservation_id || '').toUpperCase();
  if (/^HM[A-Z0-9]{6,12}$/.test(d)) return d;
  return (String(r.reservation_code || '').toUpperCase().match(/HM[A-Z0-9]{8}/) || [''])[0];
};

// Airbnb ödeme satırları → { onay kodu: { net, gelen, son, eksik } }. gelen: bankaya geçen kısım; eksik: payı bilinmeyen satır var.
export function airbnbPaidMap(rows = [], today = '') {
  const m = {};
  rows.forEach((x) => {
    if (x.line_type === 'payout' || !x.confirmation_code) return;
    const o = m[String(x.confirmation_code).toUpperCase()] || (m[String(x.confirmation_code).toUpperCase()] = { net: 0, gelen: 0, son: '', eksik: false, aylar: {} });
    if (x.amount === null || x.amount === undefined) o.eksik = true;
    o.net += Number(x.amount || 0);
    if (x.arrival_date && x.arrival_date <= today) o.gelen += Number(x.amount || 0);
    if (x.arrival_date) o.aylar[x.arrival_date.slice(0, 7)] = (o.aylar[x.arrival_date.slice(0, 7)] || 0) + Number(x.amount || 0);
    if (x.arrival_date > o.son) o.son = x.arrival_date;
  });
  return m;
}

// paid verilirse Airbnb'nin GERÇEKTEN ödediği tutar esas alınır (Airbnb iptal edip geri aldıysa 0).
export function netOfReservation(r, paid = {}) {
  const p = r.channel === 'airbnb' ? paid[airbnbCode(r)] : null;
  if (p && !p.eksik) return Math.max(0, p.net);
  const gross = Number(r.guest_paid_total || 0); const net = Number(r.net_payout_to_hotel || 0);
  if (gross <= 0) return 0;
  if (net > 0) return net;
  return r.channel === 'airbnb' ? gross * AIRBNB_NET : gross;
}

const mondayOf = (d) => addDaysIso(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

// Gün / hafta / ay raporu: [{ key, from, to, dolu, gecelik, giren, gider, borc }]. Boş günler de listelenir.
export function periodReport({ ledger = [], reservations = [], range, group = 'day', fx = {}, paid = {} }) {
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
    const per = (netOfReservation(r, paid) * rate(r.currency)) / nights;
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

const isOta = (r) => /airbnb_payout|expedia_payout|booking_payout/.test(String(r.payment_collector || ''));
const nextMonths = (from, to) => { const out = []; let [y, m] = from.split('-').map(Number); for (let i = 0; i < 60; i += 1) { const k = `${y}-${String(m).padStart(2, '0')}`; out.push(k); if (k >= to) break; m += 1; if (m > 12) { m = 1; y += 1; } } return out; };

// Ay ay döküm: o ay GİRİŞ yapan misafirlerin parası (satış = alınan + alacak) + o ayın gideri.
// ileri: misafir henüz gelmedi; satışa katılmaz.
export function monthStatement({ ledger = [], reservations = [], paid = {}, from, today, fx = {} }) {
  const rate = (cur) => (!cur || cur === 'TRY' ? 1 : Number(fx[cur] || 0));
  const months = {};
  const blank = () => ({ satis: 0, alinan: 0, alacak: 0, ileri: 0, adet: 0 });
  const add = (o, x) => { Object.keys(x).forEach((k) => { o[k] += x[k]; }); };
  const M = (k) => months[k] || (months[k] = { key: k, ...blank(), gider: 0, borc: 0, kaynak: {}, sonra: {}, onceki: 0 });
  const last = reservations.reduce((m, r) => (r.check_in > m ? r.check_in : m), today).slice(0, 7);
  nextMonths(from.slice(0, 7), last).forEach(M);
  reservations.forEach((r) => {
    if (!r.check_in || r.check_in < from) return;
    const net = netOfReservation(r, paid) * rate(r.currency);
    if (net <= 0) return;
    const src = isOta(r) ? sourceOfCollector(r) : 'otel';
    let got;
    if (src === 'airbnb') got = Number(paid[airbnbCode(r)]?.gelen || 0);
    else if (src !== 'otel') got = r.payment_breakdown?.ota_payout_received ? net : 0;
    else got = net - Number(r.remaining_balance || 0) * rate(r.currency);
    got = Math.min(net, Math.max(0, got));
    const x = r.check_in > today
      ? { satis: 0, alinan: 0, alacak: 0, ileri: net, adet: 0 }
      : { satis: net, alinan: got, alacak: net - got, ileri: 0, adet: 1 };
    const m = M(r.check_in.slice(0, 7));
    add(m, x);
    add(m.kaynak[src] || (m.kaynak[src] = blank()), x);
    // Bu ayın konaklaması, parası sonraki ayda girecek (Airbnb birkaç gün, Expedia ~38 gün sonra öder)
    if (src !== 'otel') {
      Object.entries(otaMoneyMonths(r, src, net, paid)).forEach(([ay, v]) => {
        if (ay === m.key || !(v > 0.5)) return;
        const k = `${ay}|${src}`;
        m.sonra[k] = (m.sonra[k] || 0) + v;
        if (/^\d{4}-\d{2}$/.test(ay)) M(ay).onceki += v;
      });
    }
  });
  ledger.forEach((l) => {
    if (!l.entry_date || l.entry_date < from || l.entry_type === 'gelir') return;
    const v = Number(l.amount || 0) * rate(currencyOf(l));
    if (l.category === 'borc_odeme') M(l.entry_date.slice(0, 7)).borc += v; else M(l.entry_date.slice(0, 7)).gider += v;
  });
  return Object.values(months).sort((a, b) => (a.key < b.key ? -1 : 1));
}
// OTA parasının gireceği ay(lar): { '2027-01': tutar } | 'talep': ödeme talebi henüz yok
function otaMoneyMonths(r, src, net, paid) {
  if (src === 'airbnb') {
    const p = paid[airbnbCode(r)];
    if (p && !p.eksik && Object.keys(p.aylar || {}).length) return p.aylar;
    return { [airbnbArrivalDate(addDaysIso(r.check_in, 1)).slice(0, 7)]: net };
  }
  const inv = r.payment_breakdown?.expedia_invoice_date;
  return { [inv ? addDaysIso(inv, EXPEDIA_DAYS).slice(0, 7) : 'talep']: net };
}
/**
 * Bir günde gelmesi beklenen para (kendi para biriminde).
 * Airbnb girişten bir gün sonra gönderir; otelde ödenecek kalan, girişte (giriş geçtiyse bugün) alınır.
 * Expedia/Booking ödemesi talep tarihine bağlıdır, burada sayılmaz.
 */
export function cashDueOn(r, d, today) {
  if (['cancelled', 'no_show', 'blocked', 'checked_out'].includes(r.status)) return 0;
  if (/airbnb/.test(`${r.payment_collector || ''} ${r.channel || ''}`)) return addDaysIso(String(r.check_in).slice(0, 10), 1) === d ? netOfReservation(r) : 0;
  if (isOta(r)) return 0;
  const from = String(r.check_in).slice(0, 10) < today ? today : String(r.check_in).slice(0, 10);
  return from === d ? Math.max(0, Number(r.remaining_balance || 0)) : 0;
}

const sourceOfCollector = (r) => (/airbnb/.test(r.payment_collector) ? 'airbnb' : /expedia/.test(r.payment_collector) ? 'expedia' : 'booking');

// OTA denetimi: her konaklamanın parası nerede? sorun: true olanlar yapılacak iş ister.
export const EXPEDIA_DAYS = 38;
export function otaAudit({ reservations = [], paid = {}, today, from }) {
  const out = [];
  reservations.forEach((r) => {
    if (!isOta(r) || !(Number(r.guest_paid_total) > 0) || r.check_in > today || (from && r.check_in < from)) return;
    const src = sourceOfCollector(r);
    const cur = r.currency || 'TRY';
    const beklenen = netOfReservation(r);
    const row = { id: r.id, r, src, cur, beklenen, gelen: null, durum: '', metin: '', sorun: false };
    const set = (durum, metin, sorun = false) => { row.durum = durum; row.metin = metin; row.sorun = sorun; };
    if (src === 'airbnb') {
      const code = airbnbCode(r); const p = paid[code];
      if (!code) set('kod', 'Airbnb onay kodu yok, ödeme eşleşemez', true);
      else if (!p) {
        if (addDaysIso(r.check_in, 3) <= today) set('gecikti', 'girişten 3 gün geçti, Airbnb ödemesi görünmüyor', true);
        else set('bekliyor', 'Airbnb girişten 1 gün sonra gönderir');
      } else if (p.eksik) { row.gelen = null; set('toplu', 'toplu ödemenin içinde, payı ödeme dosyasıyla netleşir'); }
      else {
        row.gelen = p.net;
        if (p.net < 1) set('iptal', 'Airbnb iptal etti, parayı geri aldı');
        else if (Math.abs(p.net - beklenen) > 5) set('fark', `beklenenden ${p.net > beklenen ? 'fazla' : 'eksik'} geldi`, p.net < beklenen);
        else if (p.son > today) set('yolda', `${p.son} günü bankada`);
        else set('geldi', 'bankaya geçti');
      }
    } else if (r.payment_breakdown?.ota_payout_received) set('geldi', 'ödeme geldi');
    else if (src === 'expedia') {
      const inv = r.payment_breakdown?.expedia_invoice_date;
      if (inv) { const due = addDaysIso(inv, EXPEDIA_DAYS); if (due < today) set('gecikti', `${due} günü gelmeliydi`, true); else set('yolda', `talep ${inv}, beklenen ${due}`); }
      else if (r.check_out <= today) set('talep', 'ödeme talebi gönderilmedi', true);
      else set('bekliyor', 'çıkıştan sonra talep gönderilecek');
    } else if (r.check_out <= today) set('talep', 'ödeme takip edilmiyor', true); else set('bekliyor', 'konaklıyor');
    out.push(row);
  });
  return out.sort((a, b) => (a.sorun === b.sorun ? (a.r.check_in < b.r.check_in ? 1 : -1) : a.sorun ? -1 : 1));
}

// Aylık ödemenin (kira, stopaj, maaş, Ferhat Gül) hareketleri: her satırdan sonra ne kaldı?
export function payTrail(due, pays = []) {
  let left = Number(due || 0);
  return [...pays].sort((a, b) => (a.entry_date === b.entry_date ? String(a.created_at || '').localeCompare(String(b.created_at || '')) : a.entry_date < b.entry_date ? -1 : 1)).map((l) => {
    left -= Number(l.amount || 0);
    const d = String(l.description || '');
    return { row: l, amount: Number(l.amount || 0), tur: /mahsup|düşüldü/i.test(d) ? 'Düşüldü' : /(^|• )avans/i.test(d) ? 'Avans' : 'Ödeme', kalan: left };
  });
}

// Hangi hesaba girdi / hangi hesaptan çıktı. POS ayrı bir hesap değildir: çekilen para şirket hesabınındır,
// kartla yapılan harcama da oradan düşer. Banka parayı ertesi gün yatırır (posDays → arrived).
export function accountOfLedger(l) {
  const m = String(l?.payment_method || '').toLowerCase();
  const eur = currencyOf(l) === 'EUR';
  if (/karma|belirsiz/.test(m)) return 'belirsiz';
  if (/airbnb|expedia|booking/.test(m)) return eur ? 'gulex_eur' : 'gulex';
  if (/nakit|cash/.test(m)) return eur ? 'nakit_eur' : 'nakit_try';
  if (/\bonur(can)?\b/.test(m)) return 'onur';
  if (/nurcan|şahıs|sahis/.test(m)) return 'nurcan';
  if (/pos|kart|card|gulex|şirket|sirket|iban|havale|eft/.test(m)) return eur ? 'gulex_eur' : 'gulex';
  return 'belirsiz';
}

const isPos = (l) => /pos|kart|card/i.test(l?.payment_method || '') && ['gulex', 'gulex_eur'].includes(accountOfLedger(l));

// POS çekimleri gün gün: ne çekildi, banka ne kadar keser, para bankaya ne zaman düşer. rate: kesinti yüzdesi
export const POS_BANK_DAYS = 1;
export function posDays(ledger = [], from, today, rate = 0) {
  const byDay = {};
  ledger.forEach((l) => {
    if (l.entry_type !== 'gelir' || !(l.entry_date >= from) || l.entry_date > today || currencyOf(l) !== 'TRY' || !isPos(l) || !(Number(l.amount) > 0)) return;
    const d = byDay[l.entry_date] || (byDay[l.entry_date] = { amount: 0, count: 0 });
    d.amount += Number(l.amount); d.count += 1;
  });
  return Object.entries(byDay).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, v]) => {
    const fee = Math.round(v.amount * Number(rate || 0)) / 100;
    const date = addDaysIso(day, POS_BANK_DAYS);
    return { day, date, ...v, fee, net: v.amount - fee, arrived: date <= today };
  });
}

// Bankanın kestiği POS komisyonu: kasa defterine yazılmaz, her çekim günü için gider satırı olarak hesaplanır
export const posFeeRows = (days = []) => days.filter((d) => d.fee > 0).map((d) => ({
  id: `pos-kesinti-${d.day}`, auto: true, entry_date: d.day, entry_type: 'gider', category: 'pos_komisyon', amount: d.fee,
  payment_method: 'IBAN (Gulex Şirket) [TRY]', description: 'Banka POS kesintisi',
}));

// Çekilen tutar ve bankaya yatan tutardan kesinti yüzdesi; anlamsızsa null
export function posRateFrom(gross, net) {
  const g = Number(gross); const n = Number(net);
  if (!(g > 0) || !(n > 0) || n > g) return null;
  const r = Math.round((1 - n / g) * 10000) / 100;
  return r <= 10 ? r : null;
}

// Şirket hesabının dökümü: gelen para kaynağa göre toplanır, harcamalar tek tek listelenir
export function companySources(lines = [], today) {
  const inn = {}; const out = []; const fee = { label: 'Banka POS kesintisi', amount: 0, count: 0 };
  lines.filter((x) => x.account === 'gulex' && x.date <= today).forEach((x) => {
    const m = String(x.row?.payment_method || '').toLowerCase();
    if (x.amount > 0) {
      const label = /pos|kart|card/.test(m) ? 'POS (kart çekimleri)' : /airbnb/.test(m) ? 'Airbnb' : /expedia/.test(m) ? 'Expedia' : /booking/.test(m) ? 'Booking' : x.kind === 'gelir' ? 'Havale / EFT' : 'Diğer (borç, aktarım, düzeltme)';
      const t = inn[label] || (inn[label] = { label, amount: 0, count: 0 });
      t.amount += x.amount; t.count += 1;
    } else if (x.src === 'auto') { fee.amount -= x.amount; fee.count += 1; } else if (x.amount < 0) out.push({ label: `${x.date.slice(8, 10)}.${x.date.slice(5, 7)} ${String(x.desc || '').split('📝')[0].trim()}`, amount: -x.amount, count: 1 });
  });
  return { in: Object.values(inn).sort((a, b) => b.amount - a.amount), out: [...(fee.count ? [fee] : []), ...out.reverse()] };
}
