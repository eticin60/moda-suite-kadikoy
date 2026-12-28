import { adLedgerRow, adSender, parseAdReceipt } from '../src/lib/reklamMakbuz.js';
import { parseAirbnbPayoutMail, payoutRowsFromMail, samePayout } from '../src/lib/otaPayouts.js';

// Airbnb / Expedia / Booking.com / Hotels.com onay e-postalarını ayrıştırıp Supabase'e işler
const MONTHS = {
  oca: '01', ocak: '01', jan: '01', january: '01',
  şub: '02', sub: '02', şubat: '02', subat: '02', feb: '02', february: '02',
  mar: '03', mart: '03', march: '03',
  nis: '04', nisan: '04', apr: '04', april: '04',
  may: '05', mayıs: '05', mayis: '05',
  haz: '06', haziran: '06', jun: '06', june: '06',
  tem: '07', temmuz: '07', jul: '07', july: '07',
  ağu: '08', agu: '08', ağustos: '08', agustos: '08', aug: '08', august: '08',
  eyl: '09', eylül: '09', eylul: '09', sep: '09', sept: '09', september: '09',
  eki: '10', ekim: '10', oct: '10', october: '10',
  kas: '11', kasım: '11', kasim: '11', nov: '11', november: '11',
  ara: '12', aralık: '12', aralik: '12', dec: '12', december: '12',
};

// Mailde geçen tarihleri sırayla (ilk görülen önce) döndürür; mail gönderim tarihi gibi tek tarihler elenmez,
// bu yüzden giriş/çıkış çifti en yakın iki geçerli tarihten seçilir.
function parseDatesFlexible(text) {
  const hits = [];
  const add = (idx, y, m, d) => {
    const mm = String(m).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return;
    hits.push({ idx, iso: `${y}-${mm}-${dd}` });
  };
  for (const m of text.matchAll(/\b(202\d)-(\d{2})-(\d{2})\b/g)) add(m.index, m[1], m[2], m[3]);
  for (const m of text.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](202\d)\b/g)) add(m.index, m[3], m[2], m[1]);
  for (const m of text.matchAll(/\b(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\.?\s+(202\d)\b/g)) {
    const mm = MONTHS[m[2].toLocaleLowerCase('tr')];
    if (mm) add(m.index, m[3], mm, m[1]);
  }
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(202\d)\b/g)) {
    const mm = MONTHS[m[1].toLowerCase()];
    if (mm) add(m.index, m[3], mm, m[2]);
  }
  // "11–14 Ara 2026" / "11 - 14 Aralık 2026" aralığı (yıl ve ay tek yazılmış)
  for (const m of text.matchAll(/\b(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\.?\s+(202\d)\b/g)) {
    const mm = MONTHS[m[3].toLocaleLowerCase('tr')];
    if (mm) { add(m.index, m[4], mm, m[1]); add(m.index + 1, m[4], mm, m[2]); }
  }
  hits.sort((a, b) => a.idx - b.idx);
  const seen = [];
  hits.forEach((h) => { if (!seen.includes(h.iso)) seen.push(h.iso); });
  // İlk sıradaki, kendisinden sonra gelen bir tarihle 1–60 gece aralığı kuran ilk çift = giriş/çıkış
  for (let i = 0; i < seen.length; i += 1) {
    for (let j = i + 1; j < seen.length; j += 1) {
      const n = (new Date(`${seen[j]}T12:00:00Z`) - new Date(`${seen[i]}T12:00:00Z`)) / 86400000;
      if (n >= 1 && n <= 60) return [seen[i], seen[j]];
    }
  }
  return [];
}

function extractGuestName(subject, body) {
  const full = `${subject}\n${body}`;
  const patterns = [
    /(?:Misafir|Guest|Konuk|Rezervasyon\s*sahibi|Guest\s*name|Misafir\s*adı)\s*[:\-]\s*([^\r\n,|(]{3,45})/i,
    /Rezervasyon\s+onayland[ıi]\s*[-–:]\s*([^\r\n,|(]{3,45})/i,
    /Reservation\s+confirmed\s*[-–:]\s*([^\r\n,|(]{3,45})/i,
    /([A-ZÇĞİÖŞÜ][a-zçğıöşü]+(?:\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü.]+){0,2})\s+(?:adlı misafir|adına|tarafından|is coming|arrives|booked|reserved)/,
  ];
  for (const rx of patterns) {
    const m = full.match(rx);
    if (m && m[1]) {
      const clean = m[1].trim().replace(/\s+/g, ' ')
        .replace(/\s+(?:\d.*|için.*|for .*|tarihleri.*|arrives.*|geliyor.*)$/i, '').trim();
      if (clean.length >= 3 && !/airbnb|expedia|hotels|booking|modasuite|moda suite|\boda\b|suite|banka|\bbank\b|ödeme|payout/i.test(clean)) return clean;
    }
  }
  return '';
}

// Airbnb Türkçe maili yıl yazmaz: "Giriş 26 Ara Cmt 20:00 ... Çıkış 27 Ara Paz". Yıl: bugüne en yakın (60 gün geriden başlayarak) tarih.
function parseYearlessStay(text) {
  const grab = (label) => {
    const m = text.match(new RegExp(String.raw`${label}\s+(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})`, 'i'));
    if (!m) return null;
    const mm = MONTHS[m[2].toLocaleLowerCase('tr')];
    if (!mm) return null;
    const now = new Date();
    let y = now.getUTCFullYear();
    const iso = (yy) => `${yy}-${String(mm).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    if ((now - new Date(`${iso(y)}T12:00:00Z`)) / 86400000 > 60) y += 1;
    return iso(y);
  };
  const ci = grab('Giriş') || grab('Check-in');
  let co = grab('Çıkış') || grab('Check-?out');
  if (!ci || !co) return [];
  if (co < ci) co = `${Number(co.slice(0, 4)) + 1}${co.slice(4)}`;
  const n = (new Date(`${co}T12:00:00Z`) - new Date(`${ci}T12:00:00Z`)) / 86400000;
  return n >= 1 && n <= 60 ? [ci, co] : [];
}

// Airbnb "rezervasyon değiştirmek istiyor" maili hem eski hem yeni tarihi gösterir:
// "İLK TARİHLER 4 Oca 2027 - 6 Oca 2027 / İSTENEN TARİHLER 2 Oca 2027 - 6 Oca 2027".
// Etiketsiz genel parser ilk geçen (eski) çifti alıp yanlış tarihe günceller — önce etiketli
// "istenen/yeni" aralığı arıyoruz, yoksa "ilk/eski" bloğunu metinden silip genel parser'a bırakıyoruz.
function extractLabeledDateRange(text, labelRe) {
  const re = new RegExp(
    `${labelRe.source}[\\s\\S]{0,15}?(\\d{1,2})\\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\\.?\\s+(202\\d)\\s*[-–]\\s*(\\d{1,2})\\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3,9})\\.?\\s+(202\\d)`,
    labelRe.flags.includes('i') ? 'i' : '',
  );
  const m = text.match(re);
  if (!m) return null;
  const mm1 = MONTHS[m[2].toLocaleLowerCase('tr')];
  const mm2 = MONTHS[m[5].toLocaleLowerCase('tr')];
  if (!mm1 || !mm2) return null;
  const ci = `${m[3]}-${mm1}-${String(m[1]).padStart(2, '0')}`;
  const co = `${m[6]}-${mm2}-${String(m[4]).padStart(2, '0')}`;
  return co > ci ? [ci, co] : null;
}
const OLD_DATE_LABEL = /(?:İLK|ESK[İI]|ORIJ?INAL|ORIGINAL|PREVIOUS)\s+TAR[İI]HLER/i;
const NEW_DATE_LABEL = /(?:(?:İSTENEN|YEN[İI])\s+TAR[İI]HLER|REQUESTED\s+DATES|NEW\s+DATES)/i;
const OLD_DATE_BLOCK = new RegExp(
  `${OLD_DATE_LABEL.source}[\\s\\S]{0,15}?\\d{1,2}\\s+[A-Za-zÇĞİÖŞÜçğıöşü]{3,9}\\.?\\s+202\\d\\s*[-–]\\s*\\d{1,2}\\s+[A-Za-zÇĞİÖŞÜçğıöşü]{3,9}\\.?\\s+202\\d`,
  'i',
);

function parseOtaEmail(subject = '', body = '') {
  const full = `${subject}\n${body}`;
  const lower = full.toLowerCase();

  let channel = 'direct';
  let payment_collector = 'hotel_cash';
  if (lower.includes('airbnb') || /\bHM[A-Z0-9]{7,10}\b/.test(full)) {
    channel = 'airbnb';
    payment_collector = 'airbnb_payout';
  } else if (lower.includes('expedia') || lower.includes('hotels.com')) {
    channel = 'expedia';
    payment_collector = 'expedia_payout';
  } else if (lower.includes('booking.com')) {
    channel = 'booking';
    payment_collector = 'booking_payout';
  }

  // Tarihler (YYYY-MM-DD veya DD.MM.YYYY / DD/MM/YYYY)
  // Airbnb/Expedia mailleri "11 Ara 2026", "Dec 11, 2026", "11.12.2026" gibi farklı biçimler kullanır.
  let dates = extractLabeledDateRange(full, NEW_DATE_LABEL) || [];
  if (dates.length < 2) {
    const stripped = full.replace(OLD_DATE_BLOCK, ' ');
    dates = parseDatesFlexible(stripped);
    if (dates.length < 2) dates = parseYearlessStay(stripped);
  }
  const check_in = dates[0] || null;
  const check_out = dates[1] || null;

  // Oda numarası (Oda 6, Suite 7, Room 10 vb.)
  const roomMatch = full.match(/\b(?:oda|suite|suit|room)\s*#?\s*(10|[1-9])\b/i);
  // İlan adından oda TAHMİN EDİLMEZ: Airbnb ilan adları oda adlarıyla örtüşmüyor (ör. "Jakuzili Teras" ilanı
  // Oda 6'ya bağlı). Oda numarası yoksa eşleme tarih + kanal ile yapılır (aşağıda).
  const room_id = roomMatch ? Number(roomMatch[1]) : null;

  // Tutar (₺, TL, EUR, €, USD, $)
  let currency = 'TRY';
  if (/€|\bEUR\b/i.test(full)) currency = 'EUR';
  else if (/\$|\bUSD\b/i.test(full)) currency = 'USD';

  // Airbnb/OTA "ödeme gönderdik / sent you a payout" mailleri: tutar NET (elimize geçen) tutardır, satış fiyatı değil.
  const is_payout = /ödeme\s*gönderdik|ödemeniz\s*gönderil|sent\s*you\s*a\s*payout|payout\s*(?:of|was\s*sent|sent)|net\s*kazanç|you\s*earn/i.test(full);
  const subjectAmtMatch = String(subject || '').match(/(?:₺|€|\$|TL|TRY|EUR|USD)\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?)/i);
  const payoutMatch = full.match(/(?:net\s*kazanç|payout|you\s*earn|alacağınız|ödenen)\s*[:\-]?\s*(?:₺|€|\$|TL|TRY|EUR|USD)?\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?|\d{3,6})/i);
  const anyAmountMatch = full.match(/(?:₺|€|\$|TL|TRY|EUR|USD)\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?)/i);
  const pickedAmt = (is_payout && subjectAmtMatch?.[1]) || payoutMatch?.[1] || anyAmountMatch?.[1] || '0';
  const rawAmt = pickedAmt.replace(/\.(?=\d{3})/g, '').replace(',', '.');
  const amount = Number(rawAmt) || 0;

  // Onay kodu (Airbnb HM... veya Expedia/Booking numarası)
  const confMatch = full.match(/\b(HM[A-Z0-9]{7,10})\b/) || full.match(/(?:rezervasyon\s*(?:kodu|no)|confirmation|itinerary)\s*[#:\s-]*(\d{8,12})/i);
  const confirmation_code = confMatch ? confMatch[1] : '';

  // Misafir adı
  const guest_name = extractGuestName(subject, body);

  // Olay tipi: İptal, Tarih Değişikliği veya Onay
  let event_type = 'confirmed';
  // "İptal politikası / Cancellation policy" gibi her onay mailinde geçen ifadeler iptal sayılmaz.
  const sig = full.replace(/(iptal|iade|cancel+ation|refund)\s*(politikası|policy|koşulları|kuralları|terms)/gi, ' ');
  if (/rezervasyon(?:unuz)?\s*(?:iptal\s*edildi|iptal\s*oldu|iptali)|iptal\s*edilen\s*rezervasyon|misafir(?:iniz)?\s*.{0,40}iptal\s*etti|has\s*been\s*cancel+ed|was\s*cancel+ed|reservation\s*cancel+ed|booking\s*cancel+ed|cancel+ation\s*(?:confirmed|of\s*(?:your\s*)?reservation)/i.test(sig)) {
    event_type = 'cancelled';
  } else if (/iade\s*(?:edildi|edilecek|tutarı|yapıldı)|geri\s*ödeme\s*(?:yapıldı|yapılacak)|refund(?:ed)?\s*(?:of|issued|has|was|to\s*(?:the\s*)?guest)|issued\s*a\s*refund/i.test(sig)) {
    event_type = 'refund';
  } else if (/\b(değişiklik|güncellendi|tarih değişikliği|modified|alteration|date change|amended|updated reservation|reservation change)\b/i.test(sig)) {
    event_type = 'modified';
  }

  return { channel, payment_collector, event_type, check_in, check_out, room_id, currency, amount, guest_name, confirmation_code, is_payout };
}

// Aynı rezervasyon için her mailde yeni misafir satırı açılmasın: misafir yoksa ekle; yalnız yer tutucu
// ("Airbnb Misafiri" vb.) varsa onu gerçek adla güncelle; gerçek misafir kaydı (kimlikli) asla ezilmez.
async function upsertPrimaryGuest(baseUrl, headers, reservationId, name) {
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) return;
  const rows = await fetch(`${baseUrl}/rest/v1/reservation_guests?reservation_id=eq.${reservationId}&select=id,full_name,id_number`, { headers })
    .then((r) => r.json()).catch(() => []);
  const list = Array.isArray(rows) ? rows : [];
  const parts = clean.split(' ');
  const payload = { first_name: parts[0], last_name: parts.slice(1).join(' ') || null, full_name: clean };
  if (list.length === 0) {
    await fetch(`${baseUrl}/rest/v1/reservation_guests`, {
      method: 'POST', headers, body: JSON.stringify({ reservation_id: reservationId, is_primary_guest: true, ...payload }),
    }).catch(() => {});
    return;
  }
  if (list.some((g) => String(g.full_name || '').toLowerCase() === clean.toLowerCase())) return;
  const placeholder = list.find((g) => !g.id_number && /misafir|guest|airbnb|expedia|booking|^-?$/i.test(String(g.full_name || '').trim()));
  if (placeholder) {
    await fetch(`${baseUrl}/rest/v1/reservation_guests?id=eq.${placeholder.id}`, {
      method: 'PATCH', headers, body: JSON.stringify(payload),
    }).catch(() => {});
  }
}

// Aynı ödeme daha önce (CSV veya ekrandan) girildiyse ikinci kez yazılmaz.
async function savePayoutMail({ baseUrl, headers, mail, messageId }) {
  const sentOn = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
  const get = async (q) => { const r = await fetch(`${baseUrl}/rest/v1/${q}`, { headers }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  const same = await get(`ota_payouts?channel=eq.airbnb&line_type=eq.payout&paid_out=eq.${mail.amount}&select=payout_ref,line_date,paid_out`);
  const dup = same.find((x) => samePayout(x, { paid_out: mail.amount, line_date: sentOn }));
  if (dup) return `zaten var: ${dup.payout_ref}`;
  const res = mail.codes.length ? await get(`reservations?external_reservation_id=in.(${mail.codes.join(',')})&status=neq.cancelled&select=id,external_reservation_id,net_payout_to_hotel`) : [];
  const rows = payoutRowsFromMail({
    mail, messageId, sentOn,
    reservations: Object.fromEntries(res.map((r) => [r.external_reservation_id, r.id])),
    nets: Object.fromEntries(res.map((r) => [r.external_reservation_id, Number(r.net_payout_to_hotel || 0)])),
  });
  const ins = await fetch(`${baseUrl}/rest/v1/ota_payouts?on_conflict=channel,line_key`, { method: 'POST', headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(rows) });
  if (!ins.ok) throw new Error(`HTTP ${ins.status}`);
  return `yazıldı: ${rows.length} satır`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = req.headers.authorization || '';
  // Gmail Apps Script kendi dar yetkili jetonunu (GMAIL_IMPORT_TOKEN) kullanır; veritabanı anahtarı Google'da durmaz.
  const okTokens = [process.env.CRONJOB_SECRET, process.env.GMAIL_IMPORT_TOKEN].filter(Boolean).map((t) => `Bearer ${t}`);
  if (!okTokens.length || !okTokens.includes(auth)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subject = '', body: rawBody = '', messageId = '', from = '' } = req.body || {};
  // Gönderen adresi kanalı belirler (Airbnb mail gövdesinde "airbnb" geçmeyebilir)
  const body = from ? `${rawBody}\nFrom: ${String(from).slice(0, 200)}` : rawBody;
  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  // Google Ads / Instagram ödeme makbuzu → kasaya reklam gideri (aynı makbuz ikinci kez yazılmaz). Rezervasyon ayrıştırmasına girmez.
  if (adSender(from)) {
    const day = /^20\d\d-\d\d-\d\d$/.test(String(req.body?.date || '')) ? req.body.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });
    const receipt = parseAdReceipt({ subject, body: rawBody, from, messageId: String(messageId).slice(0, 60), sentOn: day });
    if (!receipt) return res.status(200).json({ ok: true, messageId, action: 'ad_mail_skipped' });
    const ins = await fetch(`${baseUrl}/rest/v1/finance_ledger?on_conflict=external_uid`, {
      method: 'POST', headers: { ...headers, Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(adLedgerRow(receipt)),
    });
    if (!ins.ok) return res.status(502).json({ ok: false, error: `Reklam gideri yazılamadı (HTTP ${ins.status})` });
    return res.status(200).json({ ok: true, messageId, action: 'ad_expense', amount: receipt.amount });
  }

  const parsed = parseOtaEmail(subject, body);
  let resAction = 'logged_only';

  // Airbnb "ödeme gönderdik" maili: ödeme ota_payouts'a yazılır, bankaya geçtiği gün kasaya kendiliğinden işlenir.
  const payoutMail = parsed.channel === 'airbnb' && messageId ? parseAirbnbPayoutMail(subject, body) : null;
  let payoutAction = null;
  if (payoutMail && baseUrl && secret) {
    try { payoutAction = await savePayoutMail({ baseUrl, headers, mail: payoutMail, messageId: String(messageId).slice(0, 60) }); } catch (e) { payoutAction = `hata: ${String(e?.message || e).slice(0, 120)}`; }
    // Tek konaklamalı ödemede konu satırındaki tutar kesindir; metinden tahmin edilen tutarın yerine geçer.
    parsed.amount = payoutMail.amount;
    parsed.currency = payoutMail.currency;
  }

  const hasStay = Boolean(parsed.check_in && parsed.check_out && parsed.check_out > parsed.check_in);
  // Misafir mesajlaşma zincirleri ("YNT: …", "RE: …"): içindeki "iptal" vb. kelimeler misafirin yazısıdır,
  // rezervasyon olayı değildir. Bu maillerde hiçbir kayıt değiştirilmez, yalnız günlüğe yazılır.
  const isReplyThread = /^\s*(?:YNT|RE|FW|İLT|ILT|Fwd?)\s*:/i.test(subject);
  if (baseUrl && secret && !isReplyThread && (parsed.confirmation_code || hasStay)) {
    // Mevcut iCal rezervasyonu varsa (onay kodu veya oda+tarih ile) güncelle, yoksa yeni oluştur
    let existing = [];
    if (parsed.confirmation_code) {
      const byCodeResp = await fetch(
        `${baseUrl}/rest/v1/reservations?or=(reservation_code.ilike.*${parsed.confirmation_code}*,notes.ilike.*${parsed.confirmation_code}*)&status=neq.cancelled&select=id,reservation_code,notes,status,payment_collector,payment_breakdown,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      existing = await byCodeResp.json().catch(() => []);
    }
    if ((!Array.isArray(existing) || existing.length === 0) && parsed.room_id && parsed.check_in && parsed.check_out) {
      const existingResp = await fetch(
        `${baseUrl}/rest/v1/reservations?room_id=eq.${parsed.room_id}&check_in=eq.${parsed.check_in}&check_out=eq.${parsed.check_out}&status=neq.cancelled&select=id,reservation_code,notes,status,payment_collector,payment_breakdown,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      existing = await existingResp.json().catch(() => []);
    }
    if ((!Array.isArray(existing) || existing.length === 0) && hasStay && parsed.channel !== 'direct') {
      // Oda bilinmiyor: aynı kanal + aynı giriş/çıkış tarihli TEK rezervasyon varsa odur; birden fazlaysa dokunma.
      const byStayResp = await fetch(
        `${baseUrl}/rest/v1/reservations?channel=eq.${parsed.channel}&check_in=eq.${parsed.check_in}&check_out=eq.${parsed.check_out}&status=neq.cancelled&select=id,reservation_code,notes,status,payment_collector,payment_breakdown,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      const byStay = await byStayResp.json().catch(() => []);
      existing = Array.isArray(byStay) && byStay.length === 1 ? byStay : [];
    }
    if (Array.isArray(existing) && existing.length > 0 && !(payoutMail && payoutMail.codes.length > 1)) {
      const ex = existing[0];
      // Notlar ASLA ezilmez: yeni bilgi mevcut notun sonuna eklenir (oda siparişleri, ekstralar korunur).
      const appendNote = (add) => {
        const prev = String(ex.notes || '').trim();
        if (prev.includes(add)) return prev;
        return `${prev}${prev ? ' • ' : ''}${add}`.slice(0, 2000);
      };
      // Tutarlar: satış fiyatı (guest_paid_total) sadece boşsa doldurulur; payout mailinde gelen tutar NET'tir.
      const gross = Number(ex.guest_paid_total || 0);
      const amountPatch = {};
      if (parsed.amount > 0) {
        if (parsed.is_payout && gross > 0 && parsed.amount > gross * 1.001) {
          // Toplu ödeme (birden fazla rezervasyon): bu odanın net payı bilinemez, tutar yazılmaz.
        } else if (parsed.is_payout) {
          amountPatch.net_payout_to_hotel = parsed.amount;
          if (gross > 0) amountPatch.platform_commission = Math.max(0, Math.round((gross - parsed.amount) * 100) / 100);
          else { amountPatch.guest_paid_total = parsed.amount; amountPatch.paid_amount = parsed.amount; }
        } else if (gross <= 0) {
          amountPatch.guest_paid_total = parsed.amount;
          amountPatch.paid_amount = parsed.amount;
        }
      }
      const exStarted = ex.status === 'checked_in' || ex.status === 'checked_out';
      const exHotelPaid = Number(ex.paid_amount || 0) > 0 && !/_payout$/.test(String(ex.payment_collector || ''));
      const logAction = (action_type, details) => fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action_type, target_ref: ex.reservation_code || parsed.confirmation_code, details: String(details).slice(0, 220), staff_code: 'GMAIL', staff_name: 'Gmail Oto-Sync', staff_role: 'system' }),
      }).catch(() => {});
      if (parsed.event_type === 'refund') {
        // İade: tutarlar otomatik değiştirilmez (kasa/ciro bozulmasın); işaretlenir, not düşülür, kontrol listesine girer.
        const pb = ex.payment_breakdown || {};
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${ex.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            payment_breakdown: { ...pb, ota_refund_at: new Date().toISOString(), ota_refund_amount: parsed.amount || pb.ota_refund_amount || null, ota_review: 'refund' },
            notes: appendNote(`↩️ ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} İADE bildirimi${parsed.amount ? `: ${parsed.amount} ${parsed.currency}` : ''} — kontrol edin`),
          }),
        });
        await logAction('OTA_IADE', `İade bildirimi: ${subject}`);
        resAction = 'refund_flagged';
      } else if (parsed.event_type === 'cancelled' && (exStarted || exHotelPaid)) {
        // Giriş yapılmış veya otelde ödeme alınmış rezervasyon otomatik iptal EDİLMEZ: incelemeye alınır.
        const pb = ex.payment_breakdown || {};
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${ex.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            payment_breakdown: { ...pb, ota_cancel_flag_at: new Date().toISOString(), ota_review: 'cancel_after_checkin' },
            notes: appendNote(`⚠️ ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} İPTAL bildirimi geldi ama misafir giriş yapmış / ödeme alınmış — otomatik iptal edilmedi, kontrol edin`),
          }),
        });
        await logAction('OTA_IPTAL_INCELE', `Giriş sonrası iptal bildirimi: ${subject}`);
        resAction = 'cancel_flagged';
      } else if (parsed.event_type === 'cancelled') {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            status: 'cancelled',
            notes: appendNote(`[GMAIL OTO-İPTAL] ${parsed.guest_name || subject}`.slice(0, 220)),
          }),
        });
        await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action_type: 'OTA_OTO_IPTAL',
            target_ref: existing[0].reservation_code || parsed.confirmation_code,
            staff_code: 'GMAIL',
            staff_role: 'system',
            details: `Gmail oto-algılama ile iptal edildi: ${subject}`.slice(0, 220),
            staff_name: 'Gmail Oto-Sync',
          }),
        }).catch(() => {});
        resAction = 'auto_cancelled';
      } else if (parsed.event_type === 'modified' && parsed.check_in && parsed.check_out && parsed.check_out > parsed.check_in) {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            check_in: parsed.check_in,
            check_out: parsed.check_out,
            ...amountPatch,
            notes: appendNote(`[GMAIL OTO-TARİH GÜNCELLEME] ${parsed.check_in} → ${parsed.check_out} • ${parsed.guest_name || subject}`.slice(0, 220)),
          }),
        });
        await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action_type: 'OTA_OTO_DEGISIKLIK',
            target_ref: existing[0].reservation_code || parsed.confirmation_code,
            staff_code: 'GMAIL',
            staff_role: 'system',
            details: `Yeni tarih: ${parsed.check_in} → ${parsed.check_out} • ${subject}`.slice(0, 220),
            staff_name: 'Gmail Oto-Sync',
          }),
        }).catch(() => {});
        resAction = 'auto_modified';
      } else {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            channel: parsed.channel,
            currency: parsed.currency,
            ...amountPatch,
            payment_collector: parsed.payment_collector,
            notes: appendNote(
              parsed.is_payout && parsed.amount > 0
                ? `💸 ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} ödemesi geldi: ${parsed.amount} ${parsed.currency} (net)`
                : `Gmail Oto-Aktarım: ${parsed.guest_name || subject}`.slice(0, 220)
            ),
          }),
        });
        if (parsed.guest_name && !parsed.is_payout) {
          await upsertPrimaryGuest(baseUrl, headers, existing[0].id, parsed.guest_name);
        }
        resAction = 'enriched_existing';
      }
    } else if (
      // Yeni kayıt yalnız açık ONAY mailinden açılır; misafir mesajları ("YNT:", "RE:"), istekler ve
      // reddedilen talepler rezervasyon değildir. Oda numarası mailde açıkça yazmalı.
      !['cancelled', 'refund'].includes(parsed.event_type) && !parsed.is_payout && parsed.room_id && hasStay
      && !/^\s*(?:YNT|RE|FW|İLT|ILT|Fwd?)\s*:/i.test(subject)
      && /onayland|confirmed|yeni rezervasyon|new (?:booking|reservation)|rezervasyon(?:unuz)? alındı/i.test(subject)
      && !/istek|request|reddedildi|declined|teklif|inquiry/i.test(subject)
    ) {
      const code = `MAIL-${parsed.room_id}-${parsed.check_in.replace(/-/g, '')}`;
      const insResp = await fetch(`${baseUrl}/rest/v1/reservations`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({
          reservation_code: code,
          room_id: parsed.room_id,
          check_in: parsed.check_in,
          check_out: parsed.check_out,
          channel: parsed.channel,
          currency: parsed.currency,
          guest_paid_total: parsed.amount,
          net_payout_to_hotel: parsed.amount,
          paid_amount: parsed.amount,
          payment_status: parsed.amount > 0 ? 'paid' : 'unpaid',
          payment_collector: parsed.payment_collector,
          external_uid: messageId ? `gmail-${messageId}` : null,
          notes: `Gmail Oto-Aktarım: ${parsed.guest_name || subject}`.slice(0, 220),
        }),
      });
      const created = await insResp.json().catch(() => null);
      if (insResp.ok && Array.isArray(created) && created[0]?.id) {
        if (parsed.guest_name) await upsertPrimaryGuest(baseUrl, headers, created[0].id, parsed.guest_name);
        resAction = 'created_new';
      } else {
        // Çoğunlukla oda o tarihte dolu (çakışma): kayıt açılmadı, panelde kontrol için not düşülür.
        resAction = 'create_failed';
      }
    }
  }

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      job_name: 'gmail-import',
      status: resAction,
      details: { messageId, subject, parsed, ...(payoutAction ? { payout: payoutAction } : {}) },
    }),
  });

  return res.status(200).json({ ok: true, messageId, action: resAction, parsed });
}
