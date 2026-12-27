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

// Alınan ciro (kasa defterindeki gelir) + alınacak ciro (beklenen ödemeler) = toplam ciro.
// expected: [{ source, date, amount(₺) }] — tarihi geçmiş alacaklar "bugün" sayılır.
export function ciroSummary({ ledger = [], expected = [], range, today, fx = {} }) {
  const toTry = (amt, cur) => (cur === 'TRY' ? amt : amt * Number(fx[cur] || 0));
  const inR = (d) => d >= range.from && d <= range.to;
  const src = {};
  const row = (k) => src[k] || (src[k] = { alinan: 0, alinacak: 0 });
  const out = { alinan: 0, alinacak: 0, gider: 0, eur: 0, usd: 0, kurEksik: false, kaynak: src };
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
    } else out.gider += t;
  });
  expected.forEach((e) => {
    const d = e.date < today ? today : e.date;
    if (!inR(d)) return;
    out.alinacak += Number(e.amount || 0); row(e.source).alinacak += Number(e.amount || 0);
  });
  out.toplam = out.alinan + out.alinacak;
  out.net = out.alinan - out.gider;
  return out;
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
