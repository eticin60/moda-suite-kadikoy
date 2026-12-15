// Airbnb "Kazanç / Ödeme geçmişi" CSV'sini (Türkçe dışa aktarma) satırlara çevirir.
// Dosya yeniden eskiye sıralıdır: her "Payout" satırını, o ödemeye giren Rezervasyon / Düzeltme satırları izler.
// Tarayıcıda (Kasa → Airbnb Ödemeleri) ve Node betiğinde (scripts/import-airbnb-payouts.mjs) ortak kullanılır.

export const TAKEOVER_DATE = '2026-12-01'; // işletme devri: öncesine ait konaklamalar aktarılmaz

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

// "1.024,86" (TR) ve "4485.14" (EN) ikisini de okur
export function parseAmount(v) {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// MM/DD/YYYY → YYYY-MM-DD
export function parseUsDate(v) {
  const m = String(v || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

const TYPE_MAP = { payout: 'payout', ödeme: 'payout', rezervasyon: 'reservation', reservation: 'reservation', düzeltme: 'adjustment', adjustment: 'adjustment', 'resolution adjustment': 'adjustment' };

export function parseAirbnbPayoutCsv(text, { takeoverDate = TAKEOVER_DATE } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV boş görünüyor.');
  const head = rows[0].map((h) => h.trim().toLocaleLowerCase('tr-TR'));
  const col = (...names) => names.map((n) => head.indexOf(n.toLocaleLowerCase('tr-TR'))).find((i) => i >= 0) ?? -1;
  const C = {
    date: col('Tarih', 'Date'), arrival: col('Hesaba geçeceği tarih', 'Arriving by date'), type: col('Tür', 'Type'),
    code: col('Onay Kodu', 'Confirmation code'), status: col('Rezervasyon durumu', 'Booking status'), booked: col('Rezervasyon tarihi', 'Booking date'),
    start: col('Başlangıç tarihi', 'Start date'), end: col('Bitiş tarihi', 'End date'), nights: col('Gece Sayısı', 'Nights'),
    guest: col('Misafir', 'Guest'), listing: col('İlan', 'Listing'), details: col('Ayrıntılar', 'Details'), ref: col('Referans kodu', 'Reference code'),
    cur: col('Para Birimi', 'Currency'), amount: col('Tutar', 'Amount'), paid: col('Ödenen', 'Paid out'), fee: col('Hizmet bedeli', 'Service fee'),
    clean: col('Temizlik ücreti', 'Cleaning fee'), gross: col('Brüt kazanç', 'Gross earnings'),
  };
  if (C.type < 0 || C.date < 0) throw new Error('Bu dosya Airbnb ödeme geçmişi (CSV) değil gibi görünüyor: "Tarih" ve "Tür" sütunları yok.');
  const get = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');

  const lines = [];
  let currentPayout = null;
  for (const r of rows.slice(1)) {
    const typeRaw = get(r, C.type).toLocaleLowerCase('tr-TR');
    const type = TYPE_MAP[typeRaw];
    if (!type) continue;
    const base = {
      channel: 'airbnb', line_type: type, line_date: parseUsDate(get(r, C.date)), currency: get(r, C.cur) || 'TRY',
      raw: Object.fromEntries(rows[0].map((h, i) => [h, r[i] ?? ''])),
    };
    if (type === 'payout') {
      const ref = get(r, C.ref);
      currentPayout = {
        ...base, line_key: `payout:${ref || `${base.line_date}:${get(r, C.paid)}`}`, payout_ref: ref || null,
        arrival_date: parseUsDate(get(r, C.arrival)), paid_out: parseAmount(get(r, C.paid)), amount: parseAmount(get(r, C.paid)),
        listing: get(r, C.details) || null, children: [],
      };
      lines.push(currentPayout);
      continue;
    }
    const code = get(r, C.code).toUpperCase() || null;
    const amount = parseAmount(get(r, C.amount));
    const line = {
      ...base, payout_ref: currentPayout?.payout_ref || null, confirmation_code: code, status_text: get(r, C.status) || null,
      booked_on: parseUsDate(get(r, C.booked)), check_in: parseUsDate(get(r, C.start)), check_out: parseUsDate(get(r, C.end)),
      nights: Number(get(r, C.nights)) || null, guest_name: get(r, C.guest) || null, listing: get(r, C.listing) || null,
      amount, host_fee: parseAmount(get(r, C.fee)), cleaning_fee: parseAmount(get(r, C.clean)), gross: parseAmount(get(r, C.gross)),
      arrival_date: currentPayout?.arrival_date || null,
    };
    line.line_key = `${type}:${code || '-'}:${line.line_date}:${amount}`;
    if (currentPayout) currentPayout.children.push(line);
    lines.push(line);
  }

  // Devir öncesi konaklamalar ve yalnız onlardan oluşan ödemeler hariç
  const skipped = [];
  const keep = (l) => !(l.line_type !== 'payout' && l.check_in && takeoverDate && l.check_in < takeoverDate);
  for (const l of lines) if (l.line_type === 'payout' && l.children.length && l.children.every((c) => !keep(c))) l.skip = true;
  const out = [];
  for (const l of lines) {
    if (l.skip || !keep(l)) { skipped.push(l); continue; }
    const { children, skip, ...row } = l;
    out.push(row);
  }
  return { lines: out, skipped };
}

// Bir rezervasyon kaydının Airbnb onay kodunu bul (external_reservation_id, kod, not, payment_breakdown)
export function reservationAirbnbCode(r) {
  const direct = String(r?.external_reservation_id || r?.payment_breakdown?.confirmation_code || '').toUpperCase();
  if (/^HM[A-Z0-9]{6,12}$/.test(direct)) return direct;
  const m = `${r?.reservation_code || ''} ${r?.notes || ''} ${r?.raw_excel_text || ''}`.toUpperCase().match(/\bHM[A-Z0-9]{8}\b/);
  return m ? m[0] : '';
}

const DB_COLS = ['channel', 'line_type', 'line_key', 'payout_ref', 'line_date', 'arrival_date', 'confirmation_code', 'status_text', 'booked_on', 'check_in', 'check_out', 'nights', 'guest_name', 'listing', 'currency', 'amount', 'paid_out', 'host_fee', 'cleaning_fee', 'gross', 'raw'];
// Toplu upsert için tüm satırlar aynı anahtarlara sahip olmalı (PostgREST)
export const toPayoutDbRow = (l, extra = {}) => ({ ...Object.fromEntries(DB_COLS.map((c) => [c, l[c] ?? null])), ...extra });

// Rezervasyon başına Airbnb'nin net ödediği (rezervasyon + düzeltme satırları toplamı)
export function airbnbNetByCode(rows) {
  const m = new Map();
  for (const r of rows || []) {
    if (r.line_type === 'payout' || !r.confirmation_code) continue;
    const cur = m.get(r.confirmation_code) || { net: 0, fee: 0, gross: 0, lines: [] };
    cur.net += Number(r.amount || 0);
    cur.fee += Number(r.host_fee || 0);
    cur.gross += Number(r.gross || 0);
    cur.lines.push(r);
    m.set(r.confirmation_code, cur);
  }
  return m;
}
