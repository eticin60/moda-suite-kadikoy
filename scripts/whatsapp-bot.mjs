// Kadıköy Moda Suite — 0 TL Otomatik WhatsApp Web Köprüsü
// 1) Yeni check-in olan ve telefonu girilen misafirlere (oda no olmadan) Hoş Geldin & Ek Satış mesajı atar.
// 2) Her gece 23:55'te Oda Servisi + Arka Bahçe + Kasa + KBS Z-Raporunu JPEG olarak +90 544 715 82 00'a gönderir.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import QRCode from 'qrcode';
import { runHealthCheck, formatHealthMessage } from './lib/healthCheck.mjs';
import { findOrphanOtaLocks, summarizeOrphans } from './lib/otaLockCheck.mjs';
import { collectMorningBrief, formatMorningBriefText, buildMorningBriefHtml } from './lib/morningBrief.mjs';
import { createWaAssistant, isSystemNotice } from './lib/waAssistant.mjs';
import { createFikret } from './lib/fikret.mjs';
import { createGuestAlerts } from './lib/guestAlerts.mjs';
import { sourceFromWhatsApp } from '../src/lib/leadSource.js';
import { createStaffShift } from './lib/staffShift.mjs';
import { QUESTION as NIGHT_QUESTION, createNightPresence } from './lib/nightPresence.mjs';
import {
  buildWelcomeUpsellMessage,
  buildArrivalDayPrepMessage,
  buildCheckoutMorningReminderMessage,
  buildMorningBreakfastMessage,
  buildEveningGardenMessage,
  buildLateCheckoutOfferMessage,
  buildNightLastCallMessage,
  buildOneHourSatisfactionMessage,
  buildCheckoutRewardMessage,
  buildCouponExpiryReminderMessage,
  detectGuestLanguage,
  buildZReportData,
  Z_REPORT_WHATSAPP_NUMBER,
} from '../src/lib/automationUtils.js';
import { receiptReceivedText } from '../src/lib/guestMessages.js';
import { readReceipt } from '../api/_lib/receiptRead.js';
import { dueReminders, istanbulClock, reminderMessage } from './lib/opsReminders.mjs';
import { daysLeft, elevenLevel, gatewayLevel, quotaMessage, readAiQuota } from './lib/aiQuota.mjs';

const require = createRequire(import.meta.url);
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnv() {
  const envPath = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(envPath, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l && !l.trim().startsWith('#') && l.includes('='))
      .map((l) => {
        const i = l.indexOf('=');
        return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')];
      })
  );
}

const env = loadEnv();
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || env.SUPABASE_SECRET_KEY;
const RESEND_API_KEY = process.env.RESEND_API_KEY || env.RESEND_API_KEY || '';
const Z_REPORT_EMAIL = 'lighit79@gmail.com';

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('❌ .env.local içinde VITE_SUPABASE_URL veya SUPABASE_SECRET_KEY eksik!');
  process.exit(1);
}

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
};

// Otel içi alıcılar (rapor / yeni OTA rezervasyonu bildirimi). Ret listesi bunları etkilemez.
const NURCAN_PHONE = '905447158200';
const ONURCAN_PHONE = '905072419850';
const RECEPTION_PHONE = '905445986509';
const INTERNAL_PHONES = new Set([NURCAN_PHONE, ONURCAN_PHONE]);
// Otel ekibi: Fikret bunlarla konuşur; müşteri asistanı bunlara cevap vermez. Telefonlar herkese açık repoda durmasın diye
// tam liste Supabase `hotel_team` tablosundan (yalnızca service role) açılışta yüklenir; burada sadece zaten bilinen 3 numara var.
const TEAM = { [ONURCAN_PHONE]: 'Onurcan', [NURCAN_PHONE]: 'Nurcan Abla', [RECEPTION_PHONE]: 'Özlem' };
const TEAM_PHONES = new Set(Object.keys(TEAM));
async function loadTeam() {
  const rows = await sbGet('hotel_team?active=eq.true&select=phone,name');
  if (!Array.isArray(rows)) return;
  for (const r of rows) {
    const p = normalizePhoneDigits(r.phone);
    if (p && r.name) { TEAM[p] = r.name; TEAM_PHONES.add(p); }
  }
  console.log(`👥 Ekip yüklendi: ${TEAM_PHONES.size} kişi`);
}
// Sabah özeti + çift satış alarmı alıcıları (patron, yönetici, resepsiyon)
const OPS_ALERT_PHONES = [NURCAN_PHONE, ONURCAN_PHONE, RECEPTION_PHONE];
const AI_GATEWAY_KEY = process.env.VERCEL_AI_GATEWAY_API_KEY || env.VERCEL_AI_GATEWAY_API_KEY || '';

// Botun kendi gönderdiği mesajların kimlikleri: asistan, sohbetteki "insan (personel) yazdı mı?" kontrolünde
// bunları personel mesajı saymaz. Yeniden başlatmada kaybolmasın diye dosyada tutulur.
const BOT_SENT_FILE = path.join(ROOT, '.wa-bot-sent.json');
// Anahtar: mesajın kendi kimliği (true_<sohbet>_<KİMLİK>). Aynı mesaj @lid ve @c.us sohbet kimliğiyle iki farklı
// _serialized değeriyle gelebiliyor; yalnızca sohbet kısmına bakarsak Fikret kendi mesajını "personel yazdı" sanıyor.
const botKey = (id) => { const p = String(id || '').split('_'); return p.length >= 3 ? p[2] : String(id || ''); };
const BOT_SENT = new Set((() => { try { return JSON.parse(fs.readFileSync(BOT_SENT_FILE, 'utf8')); } catch { return []; } })().map(botKey));
let botSentSaveTimer = null;
function markBotSent(id) {
  if (!id) return;
  BOT_SENT.add(botKey(id));
  clearTimeout(botSentSaveTimer);
  botSentSaveTimer = setTimeout(() => {
    try { fs.writeFileSync(BOT_SENT_FILE, JSON.stringify([...BOT_SENT].slice(-3000))); } catch {}
  }, 2000);
}
const isBotSent = (id) => Boolean(id && BOT_SENT.has(botKey(id)));

const toLocalDateStr = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function normalizePhoneDigits(raw = '') {
  let d = String(raw || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('5')) return `90${d}`;
  if (d.length === 11 && d.startsWith('05')) return `90${d.slice(1)}`;
  if (d.length >= 10 && d.length <= 15) return d;
  return '';
}

function extractPhonesFromReservation(r) {
  const guests = Array.isArray(r.reservation_guests) ? r.reservation_guests : [];
  const seen = new Set();
  const list = [];
  for (const g of guests) {
    const d = normalizePhoneDigits(g.phone);
    if (d && !seen.has(d)) {
      seen.add(d);
      list.push({ digits: d, guest: g });
    }
  }
  if (list.length === 0) {
    const text = `${r.notes || ''} ${r.raw_excel_text || ''}`;
    const m = text.match(/(?:\+?90|0)?\s*5\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}/);
    if (m) {
      const d = normalizePhoneDigits(m[0]);
      if (d) list.push({ digits: d, guest: guests[0] || null });
    }
  }
  return list;
}

async function sbGet(tableQuery) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tableQuery}`, { headers: sbHeaders });
  return r.json();
}

// ── Oda değişikliği / kesintisiz konaklama tespiti ──────────────────────────
// Oda değişikliğinde misafir iki (veya daha fazla) ardışık rezervasyona bölünür.
// Aynı telefon veya aynı isim, bir kaydın bittiği gün başka bir kayıtla devam ediyorsa
// bu tek bir konaklamadır: "hoş geldin / varış / 1 saat" mesajları yalnızca İLK kayıtta,
// "çıkış sabahı / geç çıkış / hediye kartı" mesajları yalnızca SON kayıtta gider.
const GENERIC_NAMES = new Set(['MISAFIR', 'MİSAFİR', 'GUEST', 'DEĞERLI MISAFIR', 'DEĞERLİ MİSAFİR']);
const normGuestName = (s) => String(s || '').toLocaleUpperCase('tr-TR').replace(/\s+/g, ' ').trim();
let stayIndexCache = { at: 0, byId: new Map(), byKey: new Map() };

function stayKeysOf(r) {
  const keys = new Set();
  for (const p of extractPhonesFromReservation(r)) keys.add(`tel:${p.digits}`);
  for (const g of (r.reservation_guests || [])) {
    const n = normGuestName(g.full_name);
    if (n.length > 3 && !GENERIC_NAMES.has(n)) keys.add(`ad:${n}`);
  }
  return keys;
}

async function getStayIndex() {
  if (Date.now() - stayIndexCache.at < 60000) return stayIndexCache;
  const now = new Date();
  const from = toLocalDateStr(new Date(now.getTime() - 10 * 86400000));
  const to = toLocalDateStr(new Date(now.getTime() + 3 * 86400000));
  const rows = await sbGet(`reservations?status=in.(confirmed,checked_in,checked_out)&check_out=gte.${from}&check_in=lte.${to}&select=id,check_in,check_out,notes,raw_excel_text,reservation_guests(full_name,phone)`);
  if (!Array.isArray(rows)) return stayIndexCache; // hata olursa eski indeksle devam (yoksa boş = eski davranış)
  const byId = new Map();
  const byKey = new Map();
  for (const r of rows) {
    const keys = stayKeysOf(r);
    byId.set(r.id, { ...r, keys });
    for (const k of keys) {
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(r.id);
    }
  }
  stayIndexCache = { at: Date.now(), byId, byKey };
  return stayIndexCache;
}

function linkedStays(idx, r) {
  const me = idx.byId.get(r.id);
  if (!me) return [];
  const others = new Set();
  for (const k of me.keys) for (const id of (idx.byKey.get(k) || [])) if (id !== r.id) others.add(idx.byId.get(id));
  return [...others].map((o) => ({ o, me }));
}

// Bu kayıttan ÖNCE aynı misafirin bu kayda bağlanan bir kaydı var mı? (oda değişikliğiyle gelmiş)
function hasPreviousStay(idx, r) {
  return linkedStays(idx, r).some(({ o, me }) => o.check_in < me.check_in && o.check_out >= me.check_in);
}

// Bu kayıttan SONRA aynı misafirin devam eden bir kaydı var mı? (başka odaya geçecek / geçti)
function hasNextStay(idx, r) {
  return linkedStays(idx, r).some(({ o, me }) => o.check_out > me.check_out && o.check_in <= me.check_out);
}

async function logAutomation(jobName, status, details) {
  await fetch(`${SUPABASE_URL}/rest/v1/automation_logs`, {
    method: 'POST',
    headers: sbHeaders,
    body: JSON.stringify({ job_name: jobName, status, details }),
  }).catch(() => {});
}

// Özlem Pazartesi, Kirve Çarşamba izinli; tek günlük değişiklikler tablodan okunur (scripts/lib/staffShift.mjs)
const staffShift = createStaffShift({ sbGet, logAutomation });
setInterval(() => { void staffShift.refresh(); }, 3 * 60000).unref();
void staffShift.refresh();
let nurcanChatId = ''; // WhatsApp numarayı @lid kimliğiyle döndürebilir
const nightPresence = createNightPresence({ sbGet, logAutomation });
setInterval(() => { void nightPresence.refresh(); }, 2 * 60000).unref();
void nightPresence.refresh();

async function renderZReportJpegBuffer(client, report) {
  const fmtTry = (n) => { const v = Math.round(Number(n || 0)); return `${v < 0 ? '−' : ''}₺${Math.abs(v).toLocaleString('tr-TR')}`; };
  const roomRows = Array.isArray(report.roomDetails) ? report.roomDetails : [];
  const ledgerRows = Array.isArray(report.ledgerItems) ? report.ledgerItems : [];
  let logoSrc = 'https://www.modasuitehotel.com/assets/main-logo.png';
  try {
    const localLogoPath = path.join(ROOT, 'public', 'assets', 'main-logo.png');
    if (fs.existsSync(localLogoPath)) {
      logoSrc = `data:image/png;base64,${fs.readFileSync(localLogoPath).toString('base64')}`;
    }
  } catch {}
  const occPct = report.occupancy.totalRooms ? Math.round((report.occupancy.occupied / report.occupancy.totalRooms) * 100) : 0;
  const totalH = 2000 + roomRows.length * 44 + Math.max(1, ledgerRows.length) * 44;
  const html = `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;width:1080px;box-sizing:border-box;padding:34px 44px;border:2px solid #e5e7eb;">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #065f46;padding-bottom:18px;margin-bottom:20px;">
      <div style="display:flex;align-items:center;gap:18px;">
        <img src="${logoSrc}" style="width:86px;height:86px;border-radius:16px;object-fit:cover;border:3px solid #059669;" />
        <div>
          <div style="font-size:28px;font-weight:800;color:#065f46;">MODA SUITE KADIKÖY &amp; ARKA BAHÇE</div>
          <div style="font-size:16px;color:#6b7280;margin-top:3px;">Caferağa Mah. Kadıköy / İstanbul • www.modasuitehotel.com</div>
          <div style="font-size:21px;font-weight:700;color:#111827;margin-top:6px;">Günlük Z-Raporu (${report.dateStr}) — Doluluk: ${report.occupancy.occupied}/${report.occupancy.totalRooms} (%${occPct})</div>
        </div>
      </div>
      <div style="text-align:right;font-size:16px;color:#4b5563;">
        <div><strong>Saat:</strong> ${report.generatedAt}</div>
        <div>Resmî İşletme Çıktısı</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:22px;">
      ${[
        ['💵 Nakit Giriş', fmtTry(report.finance.cashIn)],
        ['💳 POS / Kart', fmtTry(report.finance.posIn)],
        ['🏦 IBAN + Airbnb', fmtTry(report.finance.companyIbanIn + report.finance.personalIbanIn + (report.finance.airbnbIn || 0) + (report.finance.expediaIn || 0))],
        ['➖ Gider / Net Kasa', `−${fmtTry(report.finance.totalExpense)} / ${fmtTry(report.finance.netCashflow)}`],
      ].map(([k, v]) => `<div style="border:1.5px solid #d1d5db;border-radius:12px;padding:14px 16px;background:#f9fafb;"><div style="font-size:15px;color:#6b7280;font-weight:600;">${k}</div><div style="font-size:22px;font-weight:800;color:#111827;margin-top:6px;">${v}</div></div>`).join('')}
    </div>

    ${[
      ['💰 Kasa & Tahsilat Dağılımı (Bugün)', [
        ['Nakit Tahsilat', fmtTry(report.finance.cashIn), '#047857'],
        ['POS / Kredi Kartı', fmtTry(report.finance.posIn), '#0369a1'],
        ['Şirket IBAN (Gulex)', fmtTry(report.finance.companyIbanIn), '#6d28d9'],
        ['Şahıs IBAN / Havale', fmtTry(report.finance.personalIbanIn), '#7c3aed'],
        ['Airbnb ödemesi (Gulex IBAN hesabına geçti)', fmtTry(report.finance.airbnbIn || 0), '#be185d'],
        ['Expedia ödemesi (hesaba geçti)', fmtTry(report.finance.expediaIn || 0), '#1d4ed8'],
        ...(report.finance.otherIn ? [['Diğer Gelirler', fmtTry(report.finance.otherIn), '#374151']] : []),
        ['TOPLAM GİREN', fmtTry(report.finance.totalIncome), '#047857'],
        ['Toplam Gider / Masraf', `-${fmtTry(report.finance.totalExpense)}`, '#be123c'],
        ['NET KASA (GELİR - GİDER)', fmtTry(report.finance.netCashflow), '#065f46'],
      ]],
      [`🧾 Bugünkü Kasa, Tahsilat & Kapora Hareketleri (${ledgerRows.length} İşlem)`, ledgerRows.length
        ? ledgerRows.map((it) => [
            `${it.isExp ? '🔻 GİDER • ' : it.isKapora ? '📌 KAPORA • ' : ''}${it.description} <span style="color:#6b7280">(${String(it.method || 'Kasa').split(' [')[0]})</span>`,
            `${it.isExp ? '-' : '+'}${fmtTry(it.amount)}`,
            it.isExp ? '#be123c' : it.isKapora ? '#6d28d9' : '#047857',
          ])
        : [['Bugün kasa / kapora hareketi yok', '₺0', '#6b7280']]],
      ['🍽️ Oda Servisi & Arka Bahçe Detayı', [
        [`Oda Servisi Siparişleri (${report.fb.roomServiceCount} Adet)`, fmtTry(report.fb.roomServiceTotal), '#047857'],
        [`Arka Bahçe Masa Siparişleri (${report.fb.gardenOrderCount} Adet)`, fmtTry(report.fb.gardenOrderTotal), '#047857'],
        ['Arka Bahçe Kasa Geliri (Toplam)', fmtTry(report.fb.gardenIncome), '#047857'],
        ['Arka Bahçe Gideri', `-${fmtTry(report.fb.gardenExpense)}`, '#be123c'],
        ['Açık Bakiyeler (Bugün & Geçmiş)', `${report.finance.pendingCount} Rez • ${fmtTry(report.finance.pendingTotalTry)}`, '#b45309'],
      ]],
      ['🏨 Operasyon, Temizlik, KBS & Platform Hakedişleri', [
        ['Aktif Doluluk & Giriş/Çıkış', `${report.occupancy.occupied}/${report.occupancy.totalRooms} Oda (${report.occupancy.checkInsToday} Giriş • ${report.occupancy.checkOutsToday} Çıkış)`, '#111827'],
        ['Temizlik Durumu', `${report.occupancy.cleanRooms} Temiz • ${report.occupancy.dirtyRooms} Temizlik Bekliyor`, '#047857'],
        ['Emniyet KBS / Kimlik Eksik (Aktif)', report.occupancy.kbsMissingGuests > 0 ? `${report.occupancy.kbsMissingGuests} Kişi Eksik` : 'Tamam (0 Eksik)', report.occupancy.kbsMissingGuests > 0 ? '#be123c' : '#047857'],
        [`Bu gece Airbnb misafiri: ${report.ota?.airbnbCount || 0} oda (gecelik pay — Airbnb öder, ödeme günü kasaya girer)`, report.ota?.airbnbLabel || '₺0', '#be185d'],
        [`Bu gece Expedia misafiri: ${report.ota?.expediaCount || 0} oda (Expedia fatura + 38 gün sonra öder)`, report.ota?.expediaLabel || '₺0', '#1d4ed8'],
      ]],
      [`🛏️ Oda Oda Durum (${report.occupancy.occupied} Dolu / ${report.occupancy.totalRooms - report.occupancy.occupied} Boş)`, roomRows.map((rm) => [
        `<b>Oda ${rm.roomNumber}</b> ${rm.occupied ? '🔴' : '🟢'} ${rm.occupied ? rm.guestName + ' <span style="color:#6b7280">(' + rm.span + ')</span>' : ''}`,
        rm.occupied ? rm.payNote : rm.summary,
        rm.occupied ? '#b45309' : '#047857',
      ])],
    ].map(([secTitle, rows]) => `
      <div style="margin-bottom:22px;">
        <div style="color:#065f46;font-size:21px;font-weight:800;margin-bottom:8px;">${secTitle}</div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;"><colgroup><col style="width:68%"/><col style="width:32%"/></colgroup>
          ${rows.map(([k, v, vc], i) => `<tr style="background:${i % 2 === 0 ? '#ecfdf5' : '#ffffff'};"><td style="border:1px solid #d1d5db;padding:9px 14px;font-size:18px;color:#1f2937;">${k}</td><td style="border:1px solid #d1d5db;padding:9px 14px;font-size:19px;font-weight:800;text-align:right;color:${vc};">${v}</td></tr>`).join('')}
        </table>
      </div>
    `).join('')}

    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:34px;padding-top:18px;border-top:2px dashed #9ca3af;">
      ${['Ön Büro / Resepsiyon İmza', 'Misafir / İlgili İmza', 'Yönetim Onay & Kaşe'].map((s) => `<div style="text-align:center;font-size:16px;color:#374151;"><div style="margin-top:42px;border-top:1.5px solid #6b7280;padding-top:6px;font-weight:700;">${s}</div></div>`).join('')}
    </div>
  </body></html>`;

  const browser = client.pupBrowser;
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1080, height: Math.min(totalH, 1600), deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    // yükseklik içeriğe göre: kesik/boşluk olmasın
    return Buffer.from(await page.screenshot({ type: 'jpeg', quality: 92, fullPage: true }));
  } finally {
    await page.close().catch(() => {});
    await client.pupPage?.bringToFront().catch(() => {});
  }
}

async function safeSendMessage(client, chatId, content, options = {}) {
  const { allowOptedOut = false, force = false, ...sendOpts } = options;
  // Nurcan Abla gece otelden çıktıysa otomatik bildirim gitmez: metinler sabah özetine, dosyalı rapor sabah 08:05'e kalır.
  if (!force && (String(chatId || '').startsWith(`${NURCAN_PHONE}@`) || (nurcanChatId && chatId === nurcanChatId))) {
    await nightPresence.refresh();
    if (nightPresence.shouldHold()) {
      if (content instanceof MessageMedia) {
        const at = new Date(); const morning = new Date(at.getFullYear(), at.getMonth(), at.getDate() + (at.getHours() >= 8 ? 1 : 0), 8, 5);
        await logAutomation('wa_outbox', 'scheduled', { phone: NURCAN_PHONE, source: 'night_hold', message: String(sendOpts.caption || ''), media_base64: content.data, media_mime: content.mimetype, filename: content.filename || undefined, send_after: morning.toISOString() });
      } else await nightPresence.hold(content);
      console.log('🌙 Nurcan Abla otelde değil, bildirim sabaha bırakıldı');
      return { held: true };
    }
  }
  if (!allowOptedOut) {
    const digits = String(chatId || '').split('@')[0].replace(/\D/g, '');
    if (digits && !INTERNAL_PHONES.has(digits) && (await getOptOutPhonesCached()).has(digits)) {
      console.log('🚫 Mesaj atlanmadı/atlandı — misafir mesajları durdurmuş:', digits);
      return null;
    }
  }
  options = sendOpts;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await client.pupPage
        ?.waitForFunction(() => Boolean(window.WWebJS && window.WWebJS.getChat), { timeout: 15000 })
        .catch(() => {});
      // Uzun rapor JPEG'leri normal kalitede WhatsApp tarafından küçültülüp yazılar okunmaz hale geliyordu → resimler HD gider.
      const isImg = content instanceof MessageMedia && String(content.mimetype || '').startsWith('image/') && !options.sendMediaAsDocument;
      const sent = await client.sendMessage(chatId, content, { sendSeen: false, ...(isImg ? { sendMediaAsHd: true } : {}), ...options });
      markBotSent(sent?.id?._serialized);
      return sent;
    } catch (err) {
      const msg = err?.message || '';
      if (attempt === 1 && (msg.includes('getChat') || msg.includes('WWebJS'))) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      throw err;
    }
  }
}

async function renderCouponQrJpegBuffer(client, { guestName = '', rewardUrl = '', code = '', rewardTitle = '', lang = 'tr' }) {
  const qrDataUrl = await QRCode.toDataURL(rewardUrl || `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(code)}`, {
    width: 390,
    margin: 2,
    color: { dark: '#0b1426', light: '#ffffff' },
  });
  let logoSrc = 'https://www.modasuitehotel.com/assets/main-logo.png';
  try {
    const localLogoPath = path.join(ROOT, 'public', 'assets', 'main-logo.png');
    if (fs.existsSync(localLogoPath)) {
      logoSrc = `data:image/png;base64,${fs.readFileSync(localLogoPath).toString('base64')}`;
    }
  } catch {}
  const isTr = lang === 'tr';
  const html = `<!doctype html><html><body style="margin:0;width:960px;height:1320px;background:linear-gradient(155deg,#070e1d 0%,#0f1f40 55%,#091326 100%);font-family:'Segoe UI',Arial,sans-serif;color:#fff;box-sizing:border-box;padding:44px 48px;border-top:14px solid #f59e0b;display:flex;flex-direction:column;justify-content:space-between;align-items:center;text-align:center;">
    <div style="width:100%;display:flex;flex-direction:column;align-items:center;">
      <div style="display:inline-flex;align-items:center;gap:18px;background:rgba(255,255,255,0.06);border:1.5px solid rgba(251,191,36,0.45);border-radius:24px;padding:14px 28px;">
        <img src="${logoSrc}" style="width:82px;height:82px;object-fit:contain;border-radius:16px;background:#0b1426;padding:4px;" />
        <div style="text-align:left;">
          <div style="color:#fbbf24;font-size:24px;font-weight:800;letter-spacing:1.5px;">KADIKÖY MODA SUITE HOTEL</div>
          <div style="color:#a7f3d0;font-size:17px;font-weight:700;margin-top:2px;">&amp; ARKA BAHÇE KAFE • RESTORAN</div>
          <div style="color:#cbd5e1;font-size:14px;margin-top:4px;">${isTr ? '1+1 &amp; Jakuzili Süitler • Evcil Hayvan Dostu • Tramvay Kapıda' : '1+1 &amp; Jacuzzi Suites • Pet-Friendly • Tram at Doorstep'}</div>
        </div>
      </div>
      <div style="font-size:42px;font-weight:800;margin-top:24px;letter-spacing:1px;">${isTr ? 'VIP HEDİYE KARTI' : 'VIP GIFT CARD'}</div>
      <div style="color:#cbd5e1;font-size:24px;margin-top:8px;">${isTr ? 'Sayın' : 'Dear'} <strong style="color:#fff;">${guestName || (isTr ? 'Değerli Misafirimiz' : 'Valued Guest')}</strong></div>
    </div>

    <div style="background:#ffffff;padding:22px;border-radius:30px;border:4px solid #fbbf24;box-shadow:0 20px 55px rgba(0,0,0,0.5);">
      <img src="${qrDataUrl}" style="width:350px;height:350px;display:block;" />
    </div>

    <div style="width:100%;background:rgba(255,255,255,0.07);border:2px solid rgba(251,191,36,0.45);border-radius:24px;padding:22px 28px;box-sizing:border-box;">
      <div style="font-size:32px;font-weight:800;color:#fbbf24;letter-spacing:2.5px;font-family:monospace;">${code}</div>
      <div style="font-size:23px;color:#6ee7b7;font-weight:700;margin-top:8px;">${rewardTitle || (isTr ? '%5 Direkt Konaklama İndirimi &amp; İkram' : '5% Direct Stay Discount &amp; Treat')}</div>
      <div style="font-size:17px;color:#e2e8f0;margin-top:10px;">${isTr ? '🔒 Kişiye &amp; tanımlı telefon numarasına özeldir. Direkt rezervasyonda veya resepsiyonda geçerlidir.' : '🔒 Personal &amp; phone-locked VIP card. Valid for direct bookings or at reception.'}</div>
    </div>

    <div style="width:100%;background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.14);border-radius:18px;padding:14px 20px;box-sizing:border-box;color:#cbd5e1;font-size:16px;line-height:1.6;">
      <div style="color:#fbbf24;font-weight:700;">🌐 www.modasuitehotel.com &nbsp;•&nbsp; 📞 +90 544 715 82 00 &nbsp;•&nbsp; 💬 WhatsApp: +90 535 020 90 63</div>
      <div style="color:#94a3b8;font-size:15px;">📍 Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul</div>
    </div>
  </body></html>`;

  const browser = client.pupBrowser;
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 960, height: 1320, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    return Buffer.from(await page.screenshot({ type: 'jpeg', quality: 92 }));
  } finally {
    await page.close().catch(() => {});
    await client.pupPage?.bringToFront().catch(() => {});
  }
}

async function processWelcomeMessages(client) {
  const today = toLocalDateStr();
  const wifiRows = await sbGet('hotel_digital_accounts?service_name=ilike.Wi-Fi*&share_with_checked_in=eq.true&select=service_name,account_email,account_secret&order=service_name').catch(() => []);
  const [checkedInRes, sentLogs] = await Promise.all([
    sbGet(`reservations?status=eq.checked_in&check_out=gte.${today}&select=id,room_id,reservation_code,check_in,created_at,updated_at,notes,raw_excel_text,rooms(room_number),reservation_guests(full_name,phone,nationality,arrival_at)`),
    sbGet(`automation_logs?job_name=eq.wa_welcome_sent&order=created_at.desc&limit=200&select=status`),
  ]);
  if (!Array.isArray(checkedInRes)) return;
  const alreadySent = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));
  const stayIdx = await getStayIndex();

  for (const r of checkedInRes) {
    if (hasPreviousStay(stayIdx, r)) continue; // oda değişikliği: misafir zaten karşılandı
    const targets = extractPhonesFromReservation(r);
    for (const found of targets) {
      const dedupeKey = `${r.id}:${found.digits}`;
      if (alreadySent.has(dedupeKey) || alreadySent.has(r.id)) continue;
      // DURDUR bir konaklama içindir: misafir daha önceki bir konaklamada durdurmuş ve şimdi YENİ bir konaklamayla
      // geldiyse ret kaydı kalkar, hoş geldin ve bu konaklamanın mesajları gider. Bu konaklamada durdurduysa gitmez.
      await resetOptOutForNewStay(found.digits, r);
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const msg = buildWelcomeUpsellMessage({ guestName: found.guest?.full_name || '', roomNumber: r.rooms?.room_number || r.room_id, lang, accounts: wifiRows });

      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) {
          console.log(`⚠️ WhatsApp hesabı bulunamadı: ${found.digits} (${r.reservation_code})`);
          await logAutomation('wa_welcome_sent', dedupeKey, { code: r.reservation_code, phone: found.digits, skipped: 'not_on_whatsapp' });
          continue;
        }
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
        await logAutomation('wa_welcome_sent', dedupeKey, { code: r.reservation_code, phone: found.digits, lang });
        console.log(`✅ Hoş Geldin mesajı gönderildi: ${found.digits} (${r.reservation_code})`);
        await new Promise((res) => setTimeout(res, 2500));
      } catch (err) {
        console.error(`❌ Mesaj hatası (${r.reservation_code}):`, err.message);
      }
    }
  }
}

async function processArrivalDayPrepMessages(client) {
  const now = new Date();
  const hh = now.getHours();
  if (hh < 10 || hh >= 20) return;
  const today = toLocalDateStr(now);
  const [todayArrivals, sentLogs] = await Promise.all([
    sbGet(`reservations?status=eq.confirmed&check_in=eq.${today}&select=id,reservation_code,reservation_guests(full_name,phone,nationality)`),
    sbGet(`automation_logs?job_name=eq.wa_arrival_prep_sent&order=created_at.desc&limit=200&select=status`),
  ]);
  if (!Array.isArray(todayArrivals)) return;
  const alreadySent = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));

  const stayIdx = await getStayIndex();
  for (const r of todayArrivals) {
    if (hasPreviousStay(stayIdx, r)) continue; // oda değişikliği: misafir zaten otelde
    for (const found of extractPhonesFromReservation(r)) {
      const key = `${today}:${r.id}:${found.digits}`;
      if (alreadySent.has(key)) continue;
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const msg = buildArrivalDayPrepMessage({ guestName: found.guest?.full_name || '', reservationCode: r.reservation_code, lang });
      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
        await logAutomation('wa_arrival_prep_sent', key, { code: r.reservation_code, phone: found.digits, lang });
        console.log(`✅ Varış günü hazırlık mesajı gönderildi: ${found.digits} (${r.reservation_code})`);
        await new Promise((res) => setTimeout(res, 2500));
      } catch {}
    }
  }
}

async function processCheckoutMorningReminder(client) {
  const now = new Date();
  const hh = now.getHours();
  const mm = now.getMinutes();
  // Çıkış sabahı 08:30 - 09:15 arası nazik hatırlatma + ücretsiz valiz emaneti
  if (!((hh === 8 && mm >= 30) || (hh === 9 && mm <= 15))) return;
  const today = toLocalDateStr(now);
  const [todayOuts, sentLogs] = await Promise.all([
    sbGet(`reservations?status=eq.checked_in&check_out=eq.${today}&select=id,reservation_code,reservation_guests(full_name,phone,nationality)`),
    sbGet(`automation_logs?job_name=eq.wa_checkout_morning_sent&order=created_at.desc&limit=200&select=status`),
  ]);
  if (!Array.isArray(todayOuts)) return;
  const alreadySent = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));

  const stayIdx = await getStayIndex();
  for (const r of todayOuts) {
    if (hasNextStay(stayIdx, r)) continue; // başka odaya geçecek: otelden çıkmıyor
    for (const found of extractPhonesFromReservation(r)) {
      const key = `${today}:${r.id}:${found.digits}`;
      if (alreadySent.has(key)) continue;
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const msg = buildCheckoutMorningReminderMessage({ guestName: found.guest?.full_name || '', lang });
      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
        await logAutomation('wa_checkout_morning_sent', key, { code: r.reservation_code, phone: found.digits, lang });
        console.log(`✅ Çıkış sabahı hatırlatması gönderildi: ${found.digits} (${r.reservation_code})`);
        await new Promise((res) => setTimeout(res, 2500));
      } catch {}
    }
  }
}

// --- 6563 / Ticari İletişim Yönetmeliği: tanıtım mesajlarında ret hakkı ---
// Misafir STOP / RET yazarsa (İPTAL rezervasyon iptaliyle karışmasın diye yok) tanıtım (kahvaltı, akşam, geç çıkış, kupon) mesajları durur.
// Zorunlu bilgilendirmeler (hoş geldin, giriş günü, çıkış hatırlatma) bundan etkilenmez.
const OPTOUT_WORDS = new Set(['STOP', 'STOPP', 'RET', 'DUR', 'DURDUR', 'DURDURUN', 'СТОП', 'ОТПИСАТЬСЯ', 'ABMELDEN', 'UNSUBSCRIBE', 'توقف', 'إيقاف', 'ايقاف', 'الغاء', 'إلغاء']);
// Kısa mesajda (≤ 60 karakter) bu kalıplardan biri geçerse de ret sayılır: "durdur", "mesaj atmayın", "istemiyorum" vb.
// "iptal" tek başına YOK — rezervasyon iptaliyle karışmasın.
const OPTOUT_RE = /^(stop|unsubscribe|abmelden)\b|\b(durdur\w*|dursun)\b|mesaj\w*\s+(at|gönder)ma(y[ıi]n|s[ıi]n)|mesaj\w*\s+(istemiyorum|gelmesin|durdur\w*)|rahats[ıi]z\s+etme|reklam\s+(istemiyorum|atma\w*)|bildirim\w*\s+(istemiyorum|kapat\w*)|listeden\s+ç[ıi]kar|engelle/i;
function isOptOutText(body = '') {
  const raw = String(body || '').trim();
  if (!raw) return false;
  const w = raw.toLocaleUpperCase('tr-TR').replace(/[.!?]+$/, '');
  if (OPTOUT_WORDS.has(w) || OPTOUT_WORDS.has(raw.toUpperCase().replace(/[.!?]+$/, ''))) return true;
  return raw.length <= 60 && OPTOUT_RE.test(raw.toLocaleLowerCase('tr-TR'));
}
let optOutCache = { at: 0, set: new Set() };
async function getOptOutPhonesCached() {
  if (Date.now() - optOutCache.at < 60000) return optOutCache.set;
  optOutCache = { at: Date.now(), set: await getOptOutPhones() };
  return optOutCache.set;
}
async function getOptOutPhones() {
  const rows = await sbGet('automation_logs?job_name=eq.wa_optout&select=status&limit=5000');
  return new Set((Array.isArray(rows) ? rows : []).map((r) => String(r.status || '')));
}
// Misafir yeni bir konaklamayla geldiyse (ret, bu konaklamanın başlangıcından ÖNCE verilmişse) ret kaydını kaldır.
async function resetOptOutForNewStay(digits, r) {
  try {
    if (!(await getOptOutPhones()).has(digits)) return false;
    const rows = await sbGet(`automation_logs?job_name=eq.wa_optout&status=eq.${digits}&select=id,created_at,details`);
    if (!Array.isArray(rows) || !rows.length) return false;
    const optAt = Math.max(...rows.map((x) => new Date(x.details?.at || x.created_at).getTime()).filter(Number.isFinite));
    const arrIso = r.reservation_guests?.find((g) => g.arrival_at)?.arrival_at;
    const stayStart = arrIso ? new Date(arrIso).getTime() : new Date(`${r.check_in}T00:00:00+03:00`).getTime();
    if (!Number.isFinite(stayStart) || !(optAt < stayStart)) return false; // bu konaklamada durdurmuş: dokunma
    for (const x of rows) {
      await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${x.id}`, { method: 'DELETE', headers: sbHeaders }).catch(() => {});
    }
    await logAutomation('wa_optout_reset', digits, { code: r.reservation_code, opted_out_at: new Date(optAt).toISOString(), reason: 'new_stay' });
    optOutCache = { at: 0, set: new Set() };
    console.log(`🔄 Yeni konaklama: ret kaydı kaldırıldı -> ${digits} (${r.reservation_code})`);
    return true;
  } catch (e) { console.error('⚠️ Ret sıfırlama:', e?.message || e); return false; }
}
function optOutLine(lang = 'tr') {
  if (lang === 'en') return '\n\n_To stop promotional messages, reply STOP._';
  if (lang === 'ru') return '\n\n_Чтобы отказаться от рекламных сообщений, ответьте СТОП._';
  if (lang === 'de') return '\n\n_Um keine Werbenachrichten mehr zu erhalten, antworten Sie STOP._';
  if (lang === 'ar') return '\n\n_لإيقاف الرسائل الترويجية، أرسل STOP._';
  return '\n\n_Otomatik mesaj almak istemiyorsanız DURDUR yazmanız yeterli._';
}

async function processScheduledUpsellMessages(client) {
  const now = new Date();
  const hh = now.getHours();
  const mm = now.getMinutes();
  // Sessiz saatler (22:00 - 08:59): misafirleri gece geç saatte veya sabah erken rahatsız etme
  if (hh < 9 || hh >= 22) return;
  const today = toLocalDateStr(now);

  // Tanıtımlar KONAKLAMA BAŞINA BİR KEZ (misafiri her gün rahatsız etmemek için):
  // 09:30 Kahvaltı (ilk sabah) | 10:00 Geç Check-out (yalnız çıkış günü) | 18:00 Arka Bahçe (ilk akşam)
  // 21:30 "Gece Son Çağrı" kapatıldı — fazla mesaj şikâyeti (sahip kararı 14.12.2026).
  let mode = null;
  if (hh === 9 && mm >= 30) mode = 'breakfast';
  else if (hh === 10 && mm <= 45) mode = 'late_co';
  else if (hh === 18 && mm <= 45) mode = 'evening';
  if (!mode) return;

  const jobMap = {
    breakfast: 'wa_breakfast_sent',
    late_co: 'wa_lateco_sent',
    evening: 'wa_evening_sent',
    night_call: 'wa_nightcall_sent',
  };
  const jobName = jobMap[mode];
  const [checkedInRes, todayArrivals, sentLogs] = await Promise.all([
    sbGet(`reservations?status=eq.checked_in&check_out=gte.${today}&select=id,room_id,check_out,reservation_code,notes,raw_excel_text,rooms(room_number),reservation_guests(full_name,phone,nationality)`),
    mode === 'late_co'
      ? sbGet(`reservations?status=eq.confirmed&check_in=eq.${today}&select=room_id`)
      : Promise.resolve([]),
    sbGet(`automation_logs?job_name=eq.${jobName}&order=created_at.desc&limit=1000&select=status`),
  ]);
  if (!Array.isArray(checkedInRes)) return;
  const alreadySent = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));
  // Anahtar biçimi "GÜN:rezervasyonId:telefon" — gün kısmı atılınca bu konaklamada daha önce gönderilip gönderilmediği çıkar.
  const sentThisStay = new Set([...alreadySent].map((k) => String(k).split(':').slice(1).join(':')));
  const optedOut = await getOptOutPhones();
  const incomingRoomsToday = new Set((Array.isArray(todayArrivals) ? todayArrivals : []).map((x) => x.room_id));
  // Aynı telefona aynı gün aynı mesaj bir kez (oda değişikliği veya aynı numarayla birden çok oda)
  const sentTodayPhones = new Set([...alreadySent].filter((k) => String(k).startsWith(`${today}:`)).map((k) => String(k).split(':').pop()));
  const stayIdx = await getStayIndex();

  const logoPath = path.join(ROOT, 'public', 'og-preview.jpg');
  const useLogo = mode === 'breakfast' || mode === 'evening' || mode === 'night_call';
  const logoMedia = useLogo && fs.existsSync(logoPath) ? MessageMedia.fromFilePath(logoPath) : null;

  for (const r of checkedInRes) {
    if (mode === 'late_co' && (r.check_out !== today || incomingRoomsToday.has(r.room_id))) continue;
    if (mode === 'late_co' && hasNextStay(stayIdx, r)) continue; // başka odaya geçiyor: geç çıkış teklifi anlamsız
    const targets = extractPhonesFromReservation(r);
    for (const found of targets) {
      const dedupeKey = `${today}:${r.id}:${found.digits}`;
      if (alreadySent.has(dedupeKey) || sentTodayPhones.has(found.digits) || optedOut.has(found.digits)) continue;
      // Kahvaltı / bahçe tanıtımı bu konaklamada zaten yapıldıysa tekrar atma; oda değişikliğiyle gelen
      // (önceki kaydın devamı olan) rezervasyonda da atma — tanıtım ilk kayıtta yapılmıştı.
      if (mode !== 'late_co' && (sentThisStay.has(`${r.id}:${found.digits}`) || hasPreviousStay(stayIdx, r))) continue;
      sentTodayPhones.add(found.digits);
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const rmNo = r.rooms?.room_number || r.room_id;
      const gName = found.guest?.full_name || '';
      const msg = mode === 'breakfast'
        ? buildMorningBreakfastMessage({ guestName: gName, roomNumber: rmNo, lang })
        : mode === 'late_co'
        ? buildLateCheckoutOfferMessage({ guestName: gName, roomNumber: rmNo, lang })
        : mode === 'evening'
        ? buildEveningGardenMessage({ guestName: gName, roomNumber: rmNo, lang })
        : buildNightLastCallMessage({ guestName: gName, roomNumber: rmNo, lang });
      const msgOut = msg + optOutLine(lang);
      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) continue;
        if (logoMedia) {
          await client.sendMessage(wid._serialized, logoMedia, { caption: msgOut });
        } else {
          await client.sendMessage(wid._serialized, msgOut);
        }
        await logAutomation(jobName, dedupeKey, { code: r.reservation_code, phone: found.digits, lang });
        console.log(`✅ ${mode} mesajı gönderildi: ${found.digits}`);
        await new Promise((res) => setTimeout(res, 2500));
      } catch {}
    }
  }
}

async function processSatisfactionAndCheckoutRewards(client) {
  const now = new Date();
  const hh = now.getHours();
  // Sessiz saatler (22:00 - 08:59): uyuyan misafire 1 saat memnuniyet / hediye kuponu mesajı atma
  if (hh < 9 || hh >= 22) return;

  const nowMs = now.getTime();
  const today = toLocalDateStr(now);
  const tomorrow = toLocalDateStr(new Date(nowMs + 86400000));
  const [checkedInRes, checkedOutRes, sent1h, sent2h, upcomingRes] = await Promise.all([
    sbGet(`reservations?status=eq.checked_in&check_out=gte.${today}&select=id,room_id,reservation_code,created_at,updated_at,rooms(room_number),reservation_guests(full_name,phone,nationality,arrival_at)`),
    sbGet(`reservations?status=eq.checked_out&check_out=gte.${today}&select=id,room_id,reservation_code,check_out,check_out_time,updated_at,rooms(room_number),reservation_guests(full_name,phone,nationality)`),
    sbGet(`automation_logs?job_name=eq.wa_1h_review_sent&order=created_at.desc&limit=200&select=status`),
    sbGet(`automation_logs?job_name=eq.wa_checkout_reward_sent&order=created_at.desc&limit=200&select=status`),
    sbGet(`reservations?status=eq.confirmed&check_in=lte.${tomorrow}&check_out=gte.${today}&select=id,notes,raw_excel_text,reservation_guests(full_name,phone)`),
  ]);

  // Oda değiştiren / konaklaması devam eden misafir: otelde aktif (veya bugün-yarın başlayan)
  // başka bir rezervasyonu varsa çıkış hediye kartı GÖNDERME — gerçekten otelden ayrılmadı.
  const normName = normGuestName;
  const stayingPhones = new Set();
  const stayingNames = new Set();
  for (const r of [...(Array.isArray(checkedInRes) ? checkedInRes : []), ...(Array.isArray(upcomingRes) ? upcomingRes : [])]) {
    for (const p of extractPhonesFromReservation(r)) stayingPhones.add(p.digits);
    for (const g of (r.reservation_guests || [])) { const n = normName(g.full_name); if (n.length > 3 && !GENERIC_NAMES.has(n)) stayingNames.add(n); }
  }
  const stayIdx = await getStayIndex();
  const isStillStaying = (r) => r.id && (
    extractPhonesFromReservation(r).some((p) => stayingPhones.has(p.digits)) ||
    (r.reservation_guests || []).some((g) => stayingNames.has(normName(g.full_name)))
  );

  const set1h = new Set((Array.isArray(sent1h) ? sent1h : []).map((l) => l.status));
  const set2h = new Set((Array.isArray(sent2h) ? sent2h : []).map((l) => l.status));
  const logoPath = path.join(ROOT, 'public', 'og-preview.jpg');
  const rewardMedia = fs.existsSync(logoPath) ? MessageMedia.fromFilePath(logoPath) : null;

  // Girişten 1 saat sonra (55 - 240 dk arası) "Rahatça yerleştiniz mi?" ilgi mesajı (yalnızca 09:00-21:59)
  for (const r of (Array.isArray(checkedInRes) ? checkedInRes : [])) {
    // updated_at artık her düzenlemede değişir (017 trigger) → giriş anı için kullanılmaz
    const arrIso = r.reservation_guests?.find((g) => g.arrival_at)?.arrival_at || r.created_at;
    const elapsedMin = (nowMs - new Date(arrIso).getTime()) / 60000;
    if (elapsedMin < 55 || elapsedMin > 240) continue;
    if (hasPreviousStay(stayIdx, r)) continue; // oda değişikliği: bu mesaj ilk odada zaten gitti
    for (const found of extractPhonesFromReservation(r)) {
      const key = `${r.id}:${found.digits}`;
      if (set1h.has(key)) continue;
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const rewardUrl = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(r.reservation_code)}`;
      const msg = buildOneHourSatisfactionMessage({ guestName: found.guest?.full_name || '', roomNumber: r.rooms?.room_number || r.room_id, rewardUrl, lang });
      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
        await logAutomation('wa_1h_review_sent', key, { code: r.reservation_code, phone: found.digits });
      } catch {}
    }
  }

  // Çıkıştan 2 saat sonra (110 - 360 dk arası) Hediye Kartı Linki + Gerçek QR Görseli (dil otomatik)
  for (const r of (Array.isArray(checkedOutRes) ? checkedOutRes : [])) {
    // Çıkış anı: panel çıkışta check_out + check_out_time (SS:DD) kaydeder. reservations.updated_at DB'de
    // otomatik güncellenmediği için ona güvenilmez (çoğu çıkışta hediye mesajı hiç gitmiyordu).
    const coTime = /^\d{1,2}:\d{2}$/.test(String(r.check_out_time || '')) ? String(r.check_out_time).padStart(5, '0') : '11:00';
    const coMs = new Date(`${r.check_out}T${coTime}:00`).getTime();
    const refMs = Number.isFinite(coMs) ? coMs : new Date(r.updated_at || 0).getTime();
    const elapsedMin = (nowMs - refMs) / 60000;
    if (elapsedMin < 110 || elapsedMin > 360) continue;
    if (isStillStaying(r) || hasNextStay(stayIdx, r)) continue; // oda değişikliği: misafir hâlâ otelde
    for (const found of extractPhonesFromReservation(r)) {
      const key = `${r.id}:${found.digits}`;
      if (set2h.has(key)) continue;
      const lang = detectGuestLanguage({ phone: found.digits, nationality: found.guest?.nationality || '' });
      const rewardUrl = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(r.reservation_code)}`;
      const msg = buildCheckoutRewardMessage({ guestName: found.guest?.full_name || '', rewardUrl, lang });
      try {
        const wid = await client.getNumberId(found.digits);
        if (!wid) continue;
        try {
          const qrBuf = await renderCouponQrJpegBuffer(client, {
            guestName: found.guest?.full_name || '',
            rewardUrl,
            code: r.reservation_code,
            rewardTitle: lang === 'tr' ? '%5 Direkt Konaklama İndirimi & İkram' : '5% Direct Stay Discount & Treat',
            lang,
          });
          const qrMedia = new MessageMedia('image/jpeg', qrBuf.toString('base64'), `modasuite-vip-qr-${r.reservation_code}.jpg`);
          await safeSendMessage(client, wid._serialized, qrMedia, { caption: msg, linkPreview: true });
        } catch {
          if (rewardMedia) {
            await safeSendMessage(client, wid._serialized, rewardMedia, { caption: msg, linkPreview: true });
          } else {
            await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
          }
        }
        await logAutomation('wa_checkout_reward_sent', key, { code: r.reservation_code, phone: found.digits, lang });
      } catch {}
    }
  }
}

const OUTBOX_MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  json: 'application/json',
  xml: 'application/xml',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  '3gp': 'video/3gpp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

function inferExtFromMime(mime = '') {
  const clean = String(mime || '').split(';')[0].trim().toLowerCase();
  const found = Object.entries(OUTBOX_MIME_BY_EXT).find(([, m]) => m === clean);
  return found ? found[0] : 'bin';
}

async function buildOutboxMedia(details = {}) {
  let base64Data = '';
  let mime = String(details.media_mime || details.mimetype || '').split(';')[0].trim().toLowerCase();
  let filename = String(details.media_name || details.filename || '').trim();

  if (details.media_base64) {
    const raw = String(details.media_base64).trim();
    const dataUriMatch = raw.match(/^data:([^;]+);base64,(.+)$/i);
    if (dataUriMatch) {
      if (!mime || mime === 'application/octet-stream') mime = dataUriMatch[1].trim().toLowerCase();
      base64Data = dataUriMatch[2].replace(/\s+/g, '');
    } else {
      base64Data = raw.replace(/\s+/g, '');
    }
  } else if (details.media_url) {
    const urlStr = String(details.media_url).trim();
    if (!filename) {
      try {
        const u = new URL(urlStr);
        const base = path.basename(u.pathname);
        if (base && base.includes('.')) filename = decodeURIComponent(base);
      } catch {}
    }
    const res = await fetch(urlStr);
    if (!res.ok) throw new Error(`Medya indirilemedi (HTTP ${res.status})`);
    if (!mime || mime === 'application/octet-stream') {
      const hdrMime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (hdrMime && hdrMime !== 'application/octet-stream') mime = hdrMime;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    base64Data = buf.toString('base64');
  }

  if (!base64Data) return null;

  const extFromName = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
  if ((!mime || mime === 'application/octet-stream') && extFromName && OUTBOX_MIME_BY_EXT[extFromName]) {
    mime = OUTBOX_MIME_BY_EXT[extFromName];
  }
  if (!mime) mime = 'application/octet-stream';
  if (!filename) filename = `modasuite-belge.${inferExtFromMime(mime)}`;

  const isInlineVisualOrAudio =
    (mime.startsWith('image/') && mime !== 'image/svg+xml') ||
    mime.startsWith('video/') ||
    mime.startsWith('audio/');
  const sendAsDocument = details.as_document === true ? true : !isInlineVisualOrAudio;

  return {
    media: new MessageMedia(mime, base64Data, filename),
    mime,
    filename,
    sendAsDocument,
  };
}

// Gönderilen/başarısız medya (özellikle kamera fotoğrafları — KVKK) veritabanında tutulmaz; base64 silinir.
const stripMedia = (details = {}) => {
  const { media_base64, ...rest } = details || {};
  return media_base64 ? { ...rest, media_removed: true } : rest;
};

async function processOutboxQueue(client) {
  const pending = await sbGet(`automation_logs?job_name=in.(wa_outbox,wa_delete)&status=in.(pending,scheduled)&order=created_at.asc&limit=40&select=id,details`);
  if (!Array.isArray(pending) || pending.length === 0) return;

  for (const row of pending) {
    // Zamanlı gönderim: send_after (ISO) gelmeden dokunma.
    if (row.details?.send_after && Date.now() < Date.parse(row.details.send_after)) continue;
    // Doğrudan sohbet kimliği: WhatsApp Durum (status@broadcast) veya kanal (...@newsletter).
    const directId = String(row.details?.chat_id || '');
    if (/^status@broadcast$|@newsletter$/.test(directId)) {
      try {
        const built = row.details?.media_base64 || row.details?.media_url ? await buildOutboxMedia(row.details) : null;
        const cap = String(row.details?.message || '').trim();
        await safeSendMessage(client, directId, built ? built.media : cap, { ...(built && cap ? { caption: cap } : {}), allowOptedOut: true, force: true });
        await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
          method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: 'sent', details: stripMedia(row.details) }),
        }).catch(() => {});
        console.log(`📣 Paylaşıldı -> ${directId}`);
      } catch (e) {
        console.error(`⚠️ ${directId} paylaşım hatası:`, e?.message || e);
        await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
          method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: 'failed', details: { ...stripMedia(row.details), error: String(e?.message || e).slice(0, 200) } }),
        }).catch(() => {});
      }
      continue;
    }
    // Bota ait SON mesajı karşı taraftan da sil ("herkesten sil"). details: {action:'delete_last_sent', phone, contains?}
    // contains verilirse yalnız metni bunu içeren son mesaj silinir (yanlış mesajı silmek için güvenlik).
    if (row.details?.action === 'delete_last_sent') {
      let st = 'failed'; let err = '';
      try {
        const wid = await client.getNumberId(normalizePhoneDigits(row.details?.phone || ''));
        if (!wid) throw new Error('numara WhatsApp’ta yok');
        const chat = await client.getChatById(wid._serialized);
        const msgs = await chat.fetchMessages({ limit: 30 });
        const needle = String(row.details?.contains || '');
        const target = [...msgs].reverse().find((m) => m.fromMe && (!needle || String(m.body || '').includes(needle)));
        if (!target) throw new Error('silinecek mesaj bulunamadı');
        await target.delete(true);
        st = 'sent';
      } catch (e) { err = String(e?.message || e).slice(0, 200); }
      await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
        method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: st, details: { ...row.details, ...(err ? { error: err } : {}) } }),
      }).catch(() => {});
      continue;
    }
    const digits = normalizePhoneDigits(row.details?.phone || '');
    const text = String(row.details?.message || '').trim();
    const hasMedia = Boolean(
      row.details?.media_base64 ||
      row.details?.media_url ||
      (row.details?.source === 'coupon_qr' && row.details?.qr_code)
    );
    if (!digits || (!text && !hasMedia)) {
      await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
        method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: 'failed', details: stripMedia(row.details) }),
      }).catch(() => {});
      continue;
    }
    try {
      const wid = await client.getNumberId(digits);
      if (!wid) {
        await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
          method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: 'not_on_whatsapp', details: stripMedia(row.details) }),
        }).catch(() => {});
        continue;
      }
      if (row.details?.source === 'coupon_qr' && row.details?.qr_code) {
        const lang = detectGuestLanguage({ phone: digits });
        const qrBuf = await renderCouponQrJpegBuffer(client, {
          guestName: row.details.guest_name || '',
          rewardUrl: row.details.qr_url || '',
          code: row.details.qr_code,
          rewardTitle: row.details.reward_title || '',
          lang,
        });
        const qrMedia = new MessageMedia('image/jpeg', qrBuf.toString('base64'), `${row.details.qr_code}.jpg`);
        await safeSendMessage(client, wid._serialized, qrMedia, { caption: text || undefined, linkPreview: true, allowOptedOut: true, force: true });
      } else if (row.details?.media_base64 || row.details?.media_url) {
        const built = await buildOutboxMedia(row.details);
        if (!built) throw new Error('Medya içeriği boş');
        const sendOpts = {
          caption: text || undefined,
          linkPreview: true,
          allowOptedOut: true, force: true,
          ...(built.sendAsDocument ? { sendMediaAsDocument: true } : {}),
        };
        try {
          await safeSendMessage(client, wid._serialized, built.media, sendOpts);
        } catch (mediaErr) {
          // Video/özel format inline gönderilemezse belge (dosya) olarak tekrar dene
          if (!built.sendAsDocument) {
            await safeSendMessage(client, wid._serialized, built.media, {
              caption: text || undefined,
              linkPreview: true,
              sendMediaAsDocument: true,
              allowOptedOut: true, force: true,
            });
          } else {
            throw mediaErr;
          }
        }
      } else {
        // respect_optout: tanıtım/otomatik türü kuyruk mesajı -> DURDUR diyene gitmez (elle gönderimler gider)
        const sentMsg = await safeSendMessage(client, wid._serialized, text, { linkPreview: true, allowOptedOut: !row.details?.respect_optout, force: true });
        if (!sentMsg && row.details?.respect_optout) {
          await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
            method: 'PATCH', headers: sbHeaders, body: JSON.stringify({ status: 'skipped_optout', details: stripMedia(row.details) }),
          }).catch(() => {});
          console.log(`🚫 Kuyruk mesajı atlandı (DURDUR demiş) -> ${digits}`);
          continue;
        }
      }
      await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?id=eq.${row.id}`, {
        method: 'PATCH', headers: sbHeaders,
        body: JSON.stringify({ status: 'sent', details: { ...stripMedia(row.details), sent_at: new Date().toISOString() } }),
      }).catch(() => {});
      console.log(`✅ Kuyruk mesajı gönderildi -> ${digits}`);
      await new Promise((res) => setTimeout(res, 2000));
    } catch (err) {
      console.error(`❌ Kuyruk hatası (${digits}):`, err.message);
    }
  }
}

// Z raporu döviz kuru: canlı kur alınır, alınamazsa son iyi değer kalır (hiç yoksa rapor kendi varsayılanını kullanır).
async function refreshFxRates() {
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/TRY', { signal: AbortSignal.timeout(6000) });
    const rates = r.ok ? (await r.json())?.rates : null;
    const toTry = (code) => (Number(rates?.[code]) > 0 ? Math.round(100 / Number(rates[code])) / 100 : 0);
    const EUR = toTry('EUR'); const USD = toTry('USD');
    if (EUR > 1 && USD > 1) globalThis.__msFx = { EUR, USD };
  } catch (err) {
    console.warn('⚠️ Döviz kuru alınamadı, son değer kullanılıyor:', err?.message || err);
  }
}

async function processNightlyZReport(client, force = false, catchUpDate = null) {
  const now = new Date();
  // Her gece 00:00 - 00:45 arası (az önce biten günün raporu!) — catchUpDate verilirse saat beklenmez
  if (!force && !catchUpDate && (now.getHours() !== 0 || now.getMinutes() > 45)) return;
  const reportDateObj = force ? now : new Date(now.getTime() - 86400000);
  const reportDate = catchUpDate || toLocalDateStr(reportDateObj);

  const existing = await sbGet(`automation_logs?job_name=eq.wa_zreport_sent&status=eq.${reportDate}&limit=1&select=id`);
  if (!force && Array.isArray(existing) && existing.length > 0) return;

  const [rooms, reservations, guests, ledger, orders] = await Promise.all([
    sbGet('rooms?select=id,room_number,housekeeping_status'),
    sbGet(`reservations?check_out=gte.${reportDate}&status=neq.cancelled&select=*,reservation_guests(*)`),
    sbGet('reservation_guests?select=id,reservation_id,id_number,kbs_reported'),
    sbGet(`finance_ledger?entry_date=eq.${reportDate}&select=*`),
    sbGet(`folio_orders?created_at=gte.${reportDate}T00:00:00&select=*`),
  ]);
  const otaPayouts = await sbGet('ota_payouts?channel=eq.airbnb&line_type=neq.payout&select=confirmation_code,line_date').catch(() => []);

  await refreshFxRates();
  const report = buildZReportData({ dateStr: reportDate, rooms, reservations, guests, ledger, orders, otaPayouts: Array.isArray(otaPayouts) ? otaPayouts : [] });
  const wid = await client.getNumberId(Z_REPORT_WHATSAPP_NUMBER);
  if (!wid) return;

  const fmtTry = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
  const captionText = [
    `🏨 *Kadıköy Moda Suite Hotel & Arka Bahçe*`,
    `Sayın *Nurcan Fırıldak Çağlayan*,`,
    `*${reportDate}* tarihli Gün Sonu Z-Raporunuz ektedir:`,
    ...(catchUpDate ? [`⏰ _Gecikmeli gönderim: o gece WhatsApp botu kapalıydı._`] : []),
    `💰 *Giren:* ${fmtTry(report.finance.totalIncome)}`,
    `   Nakit ${fmtTry(report.finance.cashIn)} • POS ${fmtTry(report.finance.posIn)} • Gulex IBAN ${fmtTry(report.finance.companyIbanIn)} • Nurcan IBAN ${fmtTry(report.finance.personalIbanIn)}${report.finance.airbnbIn ? ` • Airbnb ödemesi ${fmtTry(report.finance.airbnbIn)}` : ''}${report.finance.expediaIn ? ` • Expedia ödemesi ${fmtTry(report.finance.expediaIn)}` : ''}`,
    `🔻 *Çıkan (gider):* ${fmtTry(report.finance.totalExpense)}${(report.ledgerItems || []).filter((x) => x.isExp).length ? ` — ${(report.ledgerItems || []).filter((x) => x.isExp).map((x) => `${String(x.description).split(/[—(.]/)[0].trim().slice(0, 40)} ${fmtTry(x.amount)}`).join('; ')}` : ''}`,
    `📊 *Günün neti:* ${fmtTry(report.finance.netCashflow)}`,
    `🧾 Misafirlerden alınacak: ${report.finance.pendingCount} rez • ${fmtTry(report.finance.pendingTotalTry)}`,
    `• Doluluk: ${report.occupancy.occupied}/${report.occupancy.totalRooms} Oda`,
    ``,
    `🌐 www.modasuitehotel.com • 📞 +90 544 715 82 00 • 💬 +90 535 020 90 63`,
    `📍 Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
  ].join('\n');

  let zJpegBuf = null;
  try {
    zJpegBuf = await renderZReportJpegBuffer(client, report);
    const media = new MessageMedia('image/jpeg', zJpegBuf.toString('base64'), `modasuite-z-raporu-${reportDate}.jpg`);
    await safeSendMessage(client, wid._serialized, media, { caption: captionText });
    await logAutomation('wa_zreport_sent', reportDate, { to: Z_REPORT_WHATSAPP_NUMBER, email: Z_REPORT_EMAIL, totalIncome: report.finance.totalIncome });
    console.log(`✅ Z-Raporu JPEG gönderildi (${reportDate}) -> +${Z_REPORT_WHATSAPP_NUMBER}`);
  } catch (err) {
    console.error('⚠️ Z-Raporu JPEG üretilemedi/gönderilemedi, metin olarak gönderiliyor:', err?.message);
    try {
      await safeSendMessage(client, wid._serialized, captionText);
      await logAutomation('wa_zreport_sent', reportDate, { to: Z_REPORT_WHATSAPP_NUMBER, totalIncome: report.finance.totalIncome, fallback: 'text' });
      console.log(`✅ Z-Raporu metin olarak gönderildi (${reportDate}) -> +${Z_REPORT_WHATSAPP_NUMBER}`);
    } catch (err2) {
      console.error('❌ Z-Raporu metin gönderimi de başarısız:', err2?.message);
    }
  }

  // Her gece aynı Z-Raporu'nu Resend API ile lighit79@gmail.com adresine de gönder
  if (RESEND_API_KEY && Z_REPORT_EMAIL) {
    try {
      const ledgerHtml = (report.ledgerItems || []).length
        ? report.ledgerItems.map((it) => `<li>${it.isKapora ? '<strong>[KAPORA]</strong> ' : ''}${it.description} (${it.method}) — <strong>${it.isExp ? '-' : '+'}${fmtTry(it.amount)}</strong></li>`).join('')
        : '<li>Bugün kasa / kapora hareketi yok</li>';
      const mailPayload = {
        from: 'Moda Suite Hotel <rezervasyon@modasuitehotel.com>',
        reply_to: 'iletisim@modasuitehotel.com',
        to: [Z_REPORT_EMAIL],
        subject: `📊 Kadıköy Moda Suite | Gün Sonu Z-Raporu (${reportDate})`,
        html: `<!doctype html><html lang="tr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
        <body style="margin:0;padding:24px 12px;background:#070d1a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f5f5f4;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#0e1930;border:1px solid rgba(251,191,36,0.35);border-radius:24px;overflow:hidden;">
            <tr><td style="padding:0;background:#132140;"><img src="https://www.modasuitehotel.com/assets/69258.jpg" width="620" style="width:100%;max-width:620px;height:120px;object-fit:cover;display:block;opacity:0.88;" /></td></tr>
            <tr><td style="padding:22px 24px 16px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.12);">
              <img src="https://www.modasuitehotel.com/assets/main-logo.png" width="84" height="84" style="border-radius:18px;border:2px solid #fbbf24;background:#0b1426;object-fit:contain;" />
              <h1 style="margin:12px 0 6px;font-size:21px;color:#fff;font-family:Georgia,serif;">Sayın Nurcan Fırıldak Çağlayan,<br/>Gün Sonu Z-Raporu (${reportDate})</h1>
              <p style="margin:0;font-size:13px;color:#cbd5e1;">Kadıköy Moda Suite Hotel &amp; Arka Bahçe günlük finans, kapora ve operasyon özetiniz ektedir.</p>
            </td></tr>
            <tr><td style="padding:20px 24px;font-size:13.5px;line-height:1.7;color:#e2e8f0;">
              <div style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.14);border-radius:16px;padding:16px;margin-bottom:14px;">
                <div>• Nakit: <strong>${fmtTry(report.finance.cashIn)}</strong> • POS: <strong>${fmtTry(report.finance.posIn)}</strong></div>
                <div>• Şirket IBAN: <strong>${fmtTry(report.finance.companyIbanIn)}</strong> • Şahıs IBAN: <strong>${fmtTry(report.finance.personalIbanIn)}</strong></div>
                <div>• Gider: <strong style="color:#fb7185;">-${fmtTry(report.finance.totalExpense)}</strong> • <strong style="color:#fbbf24;">NET KASA: ${fmtTry(report.finance.netCashflow)}</strong></div>
                <div>• Platformlar (Ayrı): Airbnb <strong>${report.ota?.airbnbLabel || '₺0'}</strong> • Expedia <strong>${report.ota?.expediaLabel || '€0'}</strong></div>
                <div>• Doluluk: <strong>${report.occupancy.occupied}/${report.occupancy.totalRooms} Oda</strong></div>
              </div>
              <div style="background:rgba(251,191,36,0.07);border:1px solid rgba(251,191,36,0.3);border-radius:16px;padding:16px;">
                <div style="color:#fbbf24;font-weight:800;margin-bottom:6px;">🧾 Bugünkü Kasa, Tahsilat &amp; Kapora Hareketleri</div>
                <ul style="margin:0;padding-left:18px;">${ledgerHtml}</ul>
              </div>
              <div style="margin-top:18px;text-align:center;">
                <a href="https://www.modasuitehotel.com/yonetim.html" style="display:inline-block;background:#fbbf24;color:#091020;font-weight:800;font-size:13px;text-decoration:none;padding:12px 22px;border-radius:12px;">🏨 Yönetim Panelini Aç</a>
              </div>
            </td></tr>
            <tr><td style="background:#081020;padding:18px;text-align:center;font-size:11.5px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.12);line-height:1.6;">
              <div style="color:#fcd34d;font-family:Georgia,serif;font-weight:700;font-size:13px;">Kadıköy Moda Suite Hotel &amp; Arka Bahçe</div>
              <div>🌐 www.modasuitehotel.com • 📞 +90 544 715 82 00 • 💬 +90 535 020 90 63</div>
              <div>📍 Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul</div>
            </td></tr>
          </table>
        </body></html>`,
        ...(zJpegBuf ? { attachments: [{ filename: `modasuite-z-raporu-${reportDate}.jpg`, content: zJpegBuf.toString('base64') }] } : {}),
      };
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mailPayload),
      });
      if (mailRes.ok) console.log(`✅ Z-Raporu e-postası gönderildi (${reportDate}) -> ${Z_REPORT_EMAIL}`);
    } catch (mailErr) {
      console.error('❌ Z-Raporu e-posta hatası:', mailErr?.message);
    }
  }
}

// 5. Gün VIP Kupon Hatırlatması (11:00 - 19:59 arası, son 2 günü kalan aktif kuponlara + QR JPEG)
async function processCouponExpiryReminders(client) {
  const now = new Date();
  const hh = now.getHours();
  if (hh < 11 || hh >= 20) return;

  const [coupons, sentLogs] = await Promise.all([
    sbGet(`automation_logs?job_name=eq.guest_coupon&status=eq.active&order=created_at.desc&limit=150&select=id,details`),
    sbGet(`automation_logs?job_name=eq.wa_coupon_expiry_reminder_sent&order=created_at.desc&limit=200&select=status`),
  ]);
  if (!Array.isArray(coupons)) return;
  const alreadySent = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));
  const nowMs = now.getTime();

  const optedOut = await getOptOutPhones();
  for (const c of coupons) {
    const d = c.details || {};
    const code = String(d.code || '').trim();
    const digits = normalizePhoneDigits(d.phone || '');
    if (!code || !digits || alreadySent.has(code) || !d.expires_at || optedOut.has(digits)) continue;
    const remHours = (new Date(d.expires_at).getTime() - nowMs) / 3600000;
    if (remHours < 12 || remHours > 54) continue;

    const lang = detectGuestLanguage({ phone: digits, nationality: d.nationality || '' });
    const rewardUrl = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(code)}`;
    const msg = buildCouponExpiryReminderMessage({
      guestName: d.guest_name || '',
      code,
      rewardTitle: d.reward_title || '',
      rewardUrl,
      lang,
    }) + optOutLine(lang);
    try {
      const wid = await client.getNumberId(digits);
      if (!wid) continue;
      try {
        const qrBuf = await renderCouponQrJpegBuffer(client, {
          guestName: d.guest_name || '',
          rewardUrl,
          code,
          rewardTitle: d.reward_title || '',
          lang,
        });
        const qrMedia = new MessageMedia('image/jpeg', qrBuf.toString('base64'), `${code}.jpg`);
        await safeSendMessage(client, wid._serialized, qrMedia, { caption: msg, linkPreview: true });
      } catch {
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: true });
      }
      await logAutomation('wa_coupon_expiry_reminder_sent', code, { phone: digits, guest_name: d.guest_name || '' });
      console.log(`✅ 5. Gün kupon hatırlatması gönderildi: ${digits} (${code})`);
      await new Promise((res) => setTimeout(res, 2500));
    } catch {}
  }
}

// Her Pazartesi 10:00-10:45 Haftalık Patron Özeti (Nurcan Hanım'a JPEG + Özet)
async function renderWeeklyReportJpegBuffer(client, s) {
  const fmtTry = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
  const html = `<!doctype html><html><body style="margin:0;width:1080px;height:1260px;background:#0b1426;font-family:'Segoe UI',Arial,sans-serif;color:#fff;box-sizing:border-box;padding:52px 64px;border-top:14px solid #38bdf8;">
    <div style="color:#38bdf8;font-size:28px;font-weight:800;">KADIKÖY MODA SUITE</div>
    <div style="font-size:44px;font-weight:800;margin-top:6px;">HAFTALIK PATRON ÖZETİ</div>
    <div style="color:#94a3b8;font-size:24px;margin-top:6px;">Dönem: ${s.startDate} → ${s.endDate} (Son 7 Gün)</div>

    <div style="margin-top:32px;background:rgba(255,255,255,0.06);border:2px solid rgba(56,189,248,0.3);border-radius:24px;padding:28px 32px;">
      <div style="color:#fbbf24;font-size:25px;font-weight:800;margin-bottom:16px;">💰 7 GÜNLÜK KASA & GELİR</div>
      ${[
        ['Toplam Otel & Kafe Geliri', fmtTry(s.totalIncome), '#34d399'],
        ['Toplam Gider / Masraf', `-${fmtTry(s.totalExpense)}`, '#fb7185'],
        ['NET HAFTALIK KASA', fmtTry(s.netCash), '#fbbf24'],
        ['Arka Bahçe & Oda Servisi', `${s.fbCount} Sipariş • ${fmtTry(s.fbTotal)}`, '#6ee7b7'],
      ].map(([k, v, c]) => `<div style="display:flex;justify-content:space-between;font-size:25px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.07);"><span style="color:#cbd5e1;">${k}</span><strong style="color:${c};">${v}</strong></div>`).join('')}
    </div>

    <div style="margin-top:28px;background:rgba(255,255,255,0.06);border:2px solid rgba(255,255,255,0.14);border-radius:24px;padding:28px 32px;">
      <div style="color:#f472b6;font-size:25px;font-weight:800;margin-bottom:16px;">🌐 KANAL DAĞILIMI & DOLULUK</div>
      ${[
        ['Ortalama Doluluk Oranı', `%${s.occupancyPct} (${s.occupiedNights} Oda-Gece)`, '#ffffff'],
        ['Direkt / Otel İçi Rezervasyon', `${s.directCount} Rez`, '#34d399'],
        ['Airbnb', `${s.airbnbCount} Rez`, '#f9a8d4'],
        ['Expedia / Booking / Diğer OTA', `${s.otaCount} Rez`, '#93c5fd'],
      ].map(([k, v, c]) => `<div style="display:flex;justify-content:space-between;font-size:25px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,0.07);"><span style="color:#cbd5e1;">${k}</span><strong style="color:${c};">${v}</strong></div>`).join('')}
    </div>
    <div style="margin-top:34px;color:#64748b;font-size:20px;">Moda Suite PMS Otomatik Haftalık Rapor • www.modasuitehotel.com</div>
  </body></html>`;

  const browser = client.pupBrowser;
  const page = await browser.newPage();
  try {
    await page.setViewport({ width: 1080, height: 1260, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    return Buffer.from(await page.screenshot({ type: 'jpeg', quality: 92 }));
  } finally {
    await page.close().catch(() => {});
    await client.pupPage?.bringToFront().catch(() => {});
  }
}

async function processWeeklyMondaySummary(client) {
  const now = new Date();
  if (now.getDay() !== 1 || now.getHours() !== 10 || now.getMinutes() > 45) return;
  const today = toLocalDateStr(now);
  const existing = await sbGet(`automation_logs?job_name=eq.wa_weekly_summary_sent&status=eq.${today}&limit=1&select=id`);
  if (Array.isArray(existing) && existing.length > 0) return;

  const startDate = toLocalDateStr(new Date(now.getTime() - 7 * 86400000));
  const endDate = toLocalDateStr(new Date(now.getTime() - 86400000));
  const [ledger, reservations, orders, rooms] = await Promise.all([
    sbGet(`finance_ledger?entry_date=gte.${startDate}&entry_date=lte.${endDate}&select=entry_type,amount`),
    sbGet(`reservations?check_in=lte.${endDate}&check_out=gte.${startDate}&status=neq.cancelled&select=id,channel,check_in,check_out`),
    sbGet(`folio_orders?created_at=gte.${startDate}T00:00:00&created_at=lte.${endDate}T23:59:59&select=total_amount`),
    sbGet('rooms?select=id'),
  ]);

  const totalIncome = (Array.isArray(ledger) ? ledger : []).filter((x) => x.entry_type === 'gelir' || x.entry_type === 'income').reduce((a, b) => a + Number(b.amount || 0), 0);
  const totalExpense = (Array.isArray(ledger) ? ledger : []).filter((x) => x.entry_type === 'gider' || x.entry_type === 'expense').reduce((a, b) => a + Number(b.amount || 0), 0);
  const netCash = totalIncome - totalExpense;
  const resList = Array.isArray(reservations) ? reservations : [];
  const airbnbCount = resList.filter((r) => /airbnb/i.test(r.channel || '')).length;
  const otaCount = resList.filter((r) => /expedia|booking|hotels|agoda/i.test(r.channel || '')).length;
  const directCount = Math.max(0, resList.length - airbnbCount - otaCount);
  const fbList = Array.isArray(orders) ? orders : [];
  const fbTotal = fbList.reduce((a, b) => a + Number(b.total_amount || 0), 0);
  const totalRooms = Math.max(1, Array.isArray(rooms) ? rooms.length : 10);
  const occupiedNights = resList.reduce((sum, r) => {
    const s = new Date(Math.max(new Date(r.check_in).getTime(), new Date(startDate).getTime()));
    const e = new Date(Math.min(new Date(r.check_out).getTime(), new Date(today).getTime()));
    return sum + Math.max(0, Math.round((e - s) / 86400000));
  }, 0);
  const occupancyPct = Math.min(100, Math.round((occupiedNights / (totalRooms * 7)) * 100));

  const summary = {
    startDate,
    endDate,
    totalIncome,
    totalExpense,
    netCash,
    directCount,
    airbnbCount,
    otaCount,
    fbCount: fbList.length,
    fbTotal,
    occupiedNights,
    occupancyPct,
  };
  const wid = await client.getNumberId(Z_REPORT_WHATSAPP_NUMBER);
  if (!wid) return;
  const fmtTry = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
  const caption = [
    `Sayın Nurcan Fırıldak Çağlayan,`,
    `Kadıköy Moda Suite Hotel *Haftalık Özet (${startDate} → ${endDate})* bilgilerinize sunulur:`,
    `• Toplam Gelir: ${fmtTry(totalIncome)} | Gider: -${fmtTry(totalExpense)} | *NET KASA: ${fmtTry(netCash)}*`,
    `• Doluluk: %${occupancyPct} | Direkt: ${directCount} • Airbnb: ${airbnbCount} • OTA: ${otaCount}`,
    `• Arka Bahçe & Oda Servisi: ${fbList.length} Sipariş (${fmtTry(fbTotal)})`,
  ].join('\n');

  try {
    const buf = await renderWeeklyReportJpegBuffer(client, summary);
    const media = new MessageMedia('image/jpeg', buf.toString('base64'), `modasuite-haftalik-${today}.jpg`);
    await safeSendMessage(client, wid._serialized, media, { caption });
  } catch {
    await safeSendMessage(client, wid._serialized, caption);
  }
  await logAutomation('wa_weekly_summary_sent', today, summary);
  console.log(`✅ Haftalık Pazartesi özeti gönderildi (${today}) -> +${Z_REPORT_WHATSAPP_NUMBER}`);
}

// Haftalık sistem sağlık kontrolü — Pazartesi 10:50-11:30, +90 544 715 82 00 (yalnızca okur, kayıt değiştirmez)
async function sendToOpsPhones(client, text, media = null) {
  let sent = 0;
  await staffShift.refresh();
  for (const phone of OPS_ALERT_PHONES) {
    if (phone === RECEPTION_PHONE && !staffShift.works('Özlem')) continue; // izin günü
    try {
      const wid = await client.getNumberId(phone);
      if (!wid) continue;
      if (media) await safeSendMessage(client, wid._serialized, media, { caption: '☀️ Sabah raporu (görsel). Ayrıntılı liste aşağıda.', allowOptedOut: true });
      await safeSendMessage(client, wid._serialized, text, { linkPreview: false, allowOptedOut: true });
      sent += 1;
    } catch (err) {
      console.error(`⚠️ Operasyon mesajı gönderilemedi (…${phone.slice(-4)}):`, err?.message || err);
    }
  }
  return sent;
}

async function renderMorningBriefJpeg(client, data) {
  let logoSrc = '';
  try {
    const p = path.join(ROOT, 'public', 'assets', 'main-logo.png');
    if (fs.existsSync(p)) logoSrc = `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
  } catch {}
  const page = await client.pupBrowser.newPage();
  try {
    await page.setViewport({ width: 1080, height: 1200, deviceScaleFactor: 1 });
    await page.setContent(buildMorningBriefHtml(data, logoSrc), { waitUntil: 'load' });
    return Buffer.from(await page.screenshot({ type: 'jpeg', quality: 90, fullPage: true }));
  } finally {
    await page.close().catch(() => {});
    await client.pupPage?.bringToFront().catch(() => {});
  }
}

// Her sabah 08:00–08:45 arası bir kez: görsel oda panosu + ayrıntılı "bugün yapılacaklar" metni
async function processMorningBrief(client, force = false) {
  const now = new Date();
  if (!force && !(now.getHours() === 8 && now.getMinutes() <= 45)) return;
  const today = toLocalDateStr(now);
  if (!force) {
    const existing = await sbGet(`automation_logs?job_name=eq.wa_morning_brief_sent&status=eq.${today}&limit=1&select=id`);
    if (Array.isArray(existing) && existing.length > 0) return;
    await logAutomation('wa_morning_brief_sent', today, { phase: 'started' }); // iki kez gitmesin
  }
  // Ödeme günü gelen Airbnb ödemelerini önce kasa defterine yaz (tekrarsız)
  await fetch(`${SUPABASE_URL}/rest/v1/rpc/sync_ota_payouts_to_ledger`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
  const data = await collectMorningBrief({ sbGet, now });
  const text = formatMorningBriefText(data);
  let media = null;
  try {
    const buf = await renderMorningBriefJpeg(client, data);
    media = new MessageMedia('image/jpeg', buf.toString('base64'), `sabah-raporu-${today}.jpg`);
  } catch (err) {
    console.error('⚠️ Sabah raporu görseli oluşturulamadı (yalnız metin gidecek):', err?.message || err);
  }
  const sent = await sendToOpsPhones(client, text, media);
  console.log(`☀️ Sabah özeti gönderildi (${today}) -> ${sent} kişi`);
}

// Yaklaşan giriş / gelmeyen misafir / geciken çıkış / tahsil edilmemiş borç / bekleyen dekont → nöbetçiye WhatsApp (5 dk'da bir bakılır).
let opsReminderNextAt = 0;
async function processOpsReminders(client) {
  if (Date.now() < opsReminderNextAt) return;
  opsReminderNextAt = Date.now() + 5 * 60000;
  const { day } = istanbulClock();
  const [reservations, notices, done] = await Promise.all([
    sbGet(`reservations?or=(and(status.eq.confirmed,check_in.lte.${day},check_out.gte.${day}),status.eq.checked_in)&select=id,room_id,reservation_code,status,check_in,check_out,check_in_time,check_out_time,late_checkout_at,remaining_balance,currency,rooms(room_number,housekeeping_status),reservation_guests(full_name,id_number)&order=check_in.asc&limit=60`),
    sbGet('payment_notices?status=eq.pending&select=id,full_name,amount,reservation_code,created_at&limit=20'),
    sbGet(`automation_logs?job_name=eq.wa_ops_reminder&created_at=gte.${new Date(Date.now() - 36 * 3600000).toISOString()}&select=status&limit=1000`),
  ]);
  if (!Array.isArray(reservations) || !Array.isArray(done)) return; // okunamadıysa tekrar mesaj atma riski alma
  const list = dueReminders({ reservations, notices: Array.isArray(notices) ? notices : [], sent: new Set(done.map((d) => d.status)) });
  if (!list.length) return;
  for (const x of list) await logAutomation('wa_ops_reminder', x.key, {}); // önce işaretle: iki kez gitmesin
  await staffShift.refresh();
  const duty = staffShift.receptionOnDuty() ? [RECEPTION_PHONE] : [ONURCAN_PHONE, NURCAN_PHONE];
  const forOwner = list.filter((x) => x.level === 'owner');
  for (const phone of new Set([...duty, ONURCAN_PHONE])) {
    const mine = duty.includes(phone) ? list : forOwner;
    if (!mine.length) continue;
    try {
      const wid = await client.getNumberId(phone);
      if (wid) await safeSendMessage(client, wid._serialized, reminderMessage(mine), { linkPreview: false, allowOptedOut: true });
    } catch (e) { console.error('⚠️ Hatırlatma gönderilemedi:', e?.message || e); }
  }
}

// Yılbaşı gecesi 00:00'da sitede bildirime izin verenlere kutlama. Metni ve tek seferliği sunucu sağlar (api/_lib/guestPush.js).
let newYearPushDone = 0;
async function processNewYearPush() {
  const ist = new Date(Date.now() + 3 * 3600000);
  if (ist.getUTCMonth() !== 0 || ist.getUTCDate() !== 1 || ist.getUTCHours() !== 0 || ist.getUTCMinutes() >= 30 || newYearPushDone === ist.getUTCFullYear()) return;
  const r = await fetch('https://panel.modasuitehotel.com/api/push-notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'guest_newyear' }) });
  const j = await r.json().catch(() => ({}));
  if (r.ok && j.ok) { newYearPushDone = ist.getUTCFullYear(); console.log('🎆 Yılbaşı bildirimi:', JSON.stringify(j)); }
}

// 23:00'te Nurcan Abla'ya "otelde misin?" sorusu; sabah 08:00'de gece tutulan bildirimlerin özeti.
async function processNurcanNight(client) {
  if (!nurcanChatId) nurcanChatId = (await client.getNumberId(NURCAN_PHONE))?._serialized || '';
  const text = (await nightPresence.askDue()) ? NIGHT_QUESTION : await nightPresence.digest();
  if (!text) return;
  const wid = await client.getNumberId(NURCAN_PHONE);
  if (wid) await safeSendMessage(client, wid._serialized, text, { linkPreview: false, force: true });
}

// Çift satış (REZ_CAKISMA) olunca patron, yönetici ve resepsiyona anında WhatsApp
async function processConflictAlerts(client) {
  const since = new Date(Date.now() - 6 * 3600000).toISOString();
  const [rows, done] = await Promise.all([
    sbGet(`staff_action_logs?action_type=eq.REZ_CAKISMA&created_at=gte.${since}&select=id,details,created_at&order=created_at`),
    sbGet(`automation_logs?job_name=eq.wa_conflict_alert&created_at=gte.${since}&select=status`),
  ]);
  if (!Array.isArray(rows) || rows.length === 0) return;
  const doneIds = new Set((Array.isArray(done) ? done : []).map((d) => d.status));
  for (const r of rows) {
    if (doneIds.has(r.id)) continue;
    await logAutomation('wa_conflict_alert', r.id, {});
    await sendToOpsPhones(client, `🚨 *ÇİFT SATIŞ / ÇAKIŞMA*

${String(r.details || '').replace(/^⚠️s*/, '')}

Panelde odayı kontrol edin, gerekirse misafiri başka odaya taşıyın ve OTA'da tarihi kapatın.`);
  }
}

// ── OTA kilit döngüsü kontrolü ─────────────────────────────────────────────
// Airbnb ↔ Expedia takvimleri birbirini içe aldığı için iptal edilen bir rezervasyonun kapalı günü
// iki platform arasında takılı kalabilir. 3 saatte bir OTA feed'lerindeki kapalı geceleri panel
// rezervasyonlarıyla karşılaştırır. Karşılığı olmayan gece en az 5 saat boyunca (iCal yayılma
// gecikmesinden sonra) hâlâ kapalıysa operasyon numaralarına bir kez bildirilir.
const otaLockFirstSeen = new Map();
let otaLockLastRun = 0;
async function processOtaLockCheck(client) {
  if (Date.now() - otaLockLastRun < 3 * 3600000) return;
  otaLockLastRun = Date.now();
  const today = toLocalDateStr(new Date());
  const { orphans, feedErrors } = await findOrphanOtaLocks({ sbGet, today });
  if (feedErrors.length) console.warn('⚠️ OTA kilit kontrolü feed hatası:', feedErrors.join(' ; '));
  const now = Date.now();
  const seenKeys = new Set();
  const due = [];
  for (const o of orphans) {
    const key = `${o.room}|${o.channel}|${o.night}`;
    seenKeys.add(key);
    if (!otaLockFirstSeen.has(key)) otaLockFirstSeen.set(key, now);
    if (now - otaLockFirstSeen.get(key) >= 5 * 3600000) due.push({ ...o, key });
  }
  for (const k of [...otaLockFirstSeen.keys()]) if (!seenKeys.has(k)) otaLockFirstSeen.delete(k);
  if (!due.length) return;
  const done = await sbGet(`automation_logs?job_name=eq.wa_ota_lock&created_at=gte.${new Date(now - 120 * 86400000).toISOString()}&select=status`);
  const doneKeys = new Set((Array.isArray(done) ? done : []).map((d) => d.status));
  const fresh = due.filter((o) => !doneKeys.has(o.key));
  if (!fresh.length) return;
  const lines = summarizeOrphans(fresh);
  const sent = await sendToOpsPhones(client, `🔒 *TAKILI OTA KİLİDİ?*

Aşağıdaki geceler OTA takviminde kapalı ama panelde rezervasyon yok:
${lines.join('\n')}

Elle kapattıysanız sorun yok. Değilse ilgili platformda tarihi satışa açın (Airbnb ↔ Expedia takvim döngüsü olabilir).`);
  if (sent > 0) for (const o of fresh) await logAutomation('wa_ota_lock', o.key, { room: o.room, channel: o.channel, night: o.night });
  console.log(`🔒 OTA kilit uyarısı: ${fresh.length} gece, ${sent} numaraya`);
}

// Yapay zeka kredisi: 3 saatte bir ölçülür (automation_logs: ai_quota). Azalınca Onurcan'a günde en çok bir kez, seviye kötüleşince hemen haber gider.
const AI_QUOTA_EVERY_MS = 3 * 3600000;
const QUOTA_RANK = { az: 1, kritik: 2, bitti: 3 };
let aiQuotaNextAt = 0;
async function processAiQuota(client) {
  if (Date.now() < aiQuotaNextAt) return;
  aiQuotaNextAt = Date.now() + AI_QUOTA_EVERY_MS;
  const q = await readAiQuota({ gatewayKey: AI_GATEWAY_KEY, elevenKey: process.env.ELEVENLABS_API_KEY || env.ELEVENLABS_API_KEY || '' });
  if (!q.gateway || q.gateway.error) { aiQuotaNextAt = Date.now() + 20 * 60000; return; }
  const since = (ms) => new Date(Date.now() - ms).toISOString();
  const past = await sbGet(`automation_logs?job_name=eq.ai_quota&created_at=gte.${since(7 * 86400000)}&select=details,created_at&order=created_at.asc&limit=200`);
  const samples = (Array.isArray(past) ? past : []).map((r) => ({ at: Date.parse(r.created_at), used: Number(r.details?.used) }));
  const days = daysLeft(q.gateway.balance, [...samples, { at: Date.now(), used: q.gateway.used }]);
  await logAutomation('ai_quota', 'ok', { balance: Math.round(q.gateway.balance * 100) / 100, used: q.gateway.used, days: days === null ? null : Math.round(days * 10) / 10 });
  const rank = Math.max(QUOTA_RANK[gatewayLevel(q.gateway.balance, days)] || 0, QUOTA_RANK[elevenLevel(q.eleven)] || 0);
  if (!rank) return;
  const sent = await sbGet(`automation_logs?job_name=eq.ai_quota_alert&created_at=gte.${since(23 * 3600000)}&select=status&limit=20`);
  if (!Array.isArray(sent) || sent.some((r) => Number(r.status) >= rank)) return;
  const wid = await client.getNumberId(ONURCAN_PHONE);
  if (!wid) return;
  await safeSendMessage(client, wid._serialized, quotaMessage(q, days), { linkPreview: false });
  await logAutomation('ai_quota_alert', String(rank), {});
}

async function processWeeklyHealthCheck(client, force = false) {
  const now = new Date();
  const inWindow = now.getDay() === 1 && ((now.getHours() === 10 && now.getMinutes() >= 50) || (now.getHours() === 11 && now.getMinutes() <= 30));
  if (!force && !inWindow) return;
  const today = toLocalDateStr(now);
  if (!force) {
    const existing = await sbGet(`automation_logs?job_name=eq.wa_health_sent&status=eq.${today}&limit=1&select=id`);
    if (Array.isArray(existing) && existing.length > 0) return;
  }
  const result = await runHealthCheck({ sbGet });
  const msg = formatHealthMessage(result, { recipientName: 'Nurcan Fırıldak Çağlayan' });
  const wid = await client.getNumberId(Z_REPORT_WHATSAPP_NUMBER);
  if (!wid) return;
  await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
  await logAutomation('wa_health_sent', today, { fail: result.fail.length, warn: result.warn.length, ok: result.ok.length });
  console.log(`✅ Haftalık sağlık kontrolü gönderildi (${today}) -> +${Z_REPORT_WHATSAPP_NUMBER} [🔴${result.fail.length} 🟡${result.warn.length}]`);
}

const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const detectedChrome = chromeCandidates.find((p) => fs.existsSync(p));

const pairArg = process.argv.find((a) => a.startsWith('--pair='));
const pairPhone = pairArg ? pairArg.split('=')[1].replace(/\D/g, '') : '';

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(ROOT, '.wwebjs_auth') }),
  // Yavaş PC/internet: WhatsApp Web'in yüklenmesi için 30 sn yetmeyebiliyor (TimeoutError: Waiting failed: 30000ms)
  authTimeoutMs: 180000,
  ...(pairPhone ? { pairWithPhoneNumber: { phoneNumber: pairPhone, showNotification: true } } : {}),
  puppeteer: {
    headless: true,
    ...(detectedChrome ? { executablePath: detectedChrome } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  },
});

client.on('code', (code) => {
  console.log(`\n🔑 WHATSAPP EŞLEŞTİRME KODU (QR GEREKMEZ): ${code}`);
  console.log('📱 ANA TELEFONDAN -> WhatsApp Business -> Bağlı Cihazlar -> Cihaz Bağla -> "Telefon numarasıyla bağla" bölümüne bu kodu girin.\n');
});

client.on('qr', (qr) => {
  console.log('\n📱 TELEFONUNUZDAN WHATSAPP -> BAĞLI CİHAZLAR -> CİHAZ BAĞLA İLE OKUTUN:\n');
  qrcode.generate(qr, { small: true });
});


// Bot kapalı kaldığı gecelerin Z-Raporlarını sonradan gönder (son 3 gün, 1 Aralık 2026 devralma sonrası)
let lastZCatchUpRun = 0;
async function processMissedZReports(client) {
  const now = Date.now();
  if (now - lastZCatchUpRun < 60 * 60000) return; // saatte bir kontrol
  lastZCatchUpRun = now;
  const nowD = new Date();
  if (nowD.getHours() === 0 && nowD.getMinutes() <= 45) return; // normal gece gönderimi çalışıyor
  for (let back = 3; back >= 1; back--) {
    const d = toLocalDateStr(new Date(now - back * 86400000));
    if (d < '2026-12-01') continue;
    const done = await sbGet(`automation_logs?job_name=eq.wa_zreport_sent&status=eq.${d}&limit=1&select=id`);
    if (Array.isArray(done) && done.length === 0) {
      console.log(`⏰ Kaçırılan Z-Raporu gönderiliyor: ${d}`);
      await processNightlyZReport(client, false, d);
    }
  }
}

// Kalp atışı: botun açık olduğunu gösterir (tek satır güncellenir, tablo şişmez)
// ── Airbnb / Expedia / Booking iCal senkronu (otel bilgisayarından, 3 dakikada bir — ücretsiz, otel PC) ──
// GitHub Actions zamanlayıcısı saatlerce gecikebiliyor; asıl senkron burada çalışır, GitHub yedek kalır.
let lastIcalSyncAt = 0;
let icalSyncRunning = false;
async function processIcalSync() {
  if (icalSyncRunning || Date.now() - lastIcalSyncAt < 3 * 60000) return;
  icalSyncRunning = true;
  lastIcalSyncAt = Date.now();
  try {
    const { execFile } = await import('node:child_process');
    await new Promise((resolve) => {
      execFile(process.execPath, [path.join(ROOT, 'scripts', 'sync-ical.mjs')], {
        cwd: ROOT,
        timeout: 120000,
        windowsHide: true,
        env: { ...process.env, SUPABASE_URL, SUPABASE_SERVICE_KEY: SUPABASE_KEY },
      }, (err, stdout) => {
        if (err) console.error('⚠️ iCal senkron hatası:', err.message);
        else console.log('🔄', String(stdout || '').trim().split('\n').pop());
        resolve();
      });
    });
  } finally {
    icalSyncRunning = false;
  }
}

// ── Yeni OTA rezervasyonu bildirimi → Nurcan + Onurcan (WhatsApp) ──
// Senkron yeni bir Airbnb / Expedia / Booking kaydı eklediğinde bir kez haber verir (automation_logs ile tekil).
const OTA_CHANNELS = ['expedia', 'airbnb', 'booking'];
let otaAlertBootAt = Date.now();
async function processOtaNewBookingAlerts(client) {
  const since = new Date(Math.max(Date.now() - 6 * 3600000, otaAlertBootAt - 30 * 60000)).toISOString();
  const [rows, sentLogs] = await Promise.all([
    sbGet(`reservations?channel=in.(${OTA_CHANNELS.join(',')})&status=in.(confirmed,checked_in)&created_at=gte.${since}&select=id,reservation_code,channel,room_id,check_in,check_out,nights,guest_paid_total,notes,created_at,rooms(room_number),reservation_guests(full_name)&order=created_at.asc&limit=20`),
    sbGet(`automation_logs?job_name=eq.wa_ota_alert&created_at=gte.${since}&select=status&limit=200`),
  ]);
  if (!Array.isArray(rows) || !rows.length) return;
  const done = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));
  const fmtD = (d) => { const [y, m, dd] = String(d || '').split('-'); return dd ? `${dd}.${m}.${y}` : d; };
  for (const r of rows) {
    if (done.has(r.id)) continue;
    const ch = String(r.channel || '').toUpperCase();
    const rm = r.rooms?.room_number || r.room_id;
    const guest = (r.reservation_guests || []).map((g) => g.full_name).filter(Boolean).join(' & ');
    // iCal takvimi isim ve tutar taşımaz; bilgiler Gmail e-postasıyla birkaç dakika içinde tamamlanır. En çok 25 dk bekle, sonra eksik haliyle bildir.
    const ageMin = (Date.now() - Date.parse(r.created_at || 0)) / 60000;
    if ((!guest || !(Number(r.guest_paid_total) > 0)) && ageMin < 25) continue;
    const msg = [
      `🔔 *Yeni ${ch} rezervasyonu*`,
      `🏨 Oda ${rm}`,
      `📅 ${fmtD(r.check_in)} → ${fmtD(r.check_out)} (${r.nights || 1} gece)`,
      guest ? `👤 ${guest}` : `👤 İsim ${ch} e-postasıyla gelecek`,
      Number(r.guest_paid_total) > 0 ? `💰 ₺${Number(r.guest_paid_total).toLocaleString('tr-TR')}` : null,
      `🔖 ${r.reservation_code}`,
      `✅ Panele düştü: www.modasuitehotel.com/yonetim.html`,
    ].filter(Boolean).join('\n');
    let okAny = false;
    for (const ph of [NURCAN_PHONE, ONURCAN_PHONE]) {
      try {
        const wid = await client.getNumberId(ph);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
        okAny = true;
        await new Promise((res) => setTimeout(res, 1500));
      } catch (e) { console.error('⚠️ OTA bildirimi gönderilemedi:', ph, e?.message || e); }
    }
    if (okAny) {
      await logAutomation('wa_ota_alert', r.id, { code: r.reservation_code, channel: r.channel });
      console.log(`🔔 Yeni ${ch} rezervasyonu bildirildi: ${r.reservation_code}`);
    }
  }
}

// ── OTA iptal / iade bildirimi → Nurcan + Onurcan (WhatsApp) ──
// Kaynaklar (staff_action_logs): iCal senkronu "takvimden kalktı" (OTA_IPTAL_SUPHESI), Gmail iptal e-postası ile
// otomatik iptal (OTA_OTO_IPTAL), giriş/ödeme sonrası iptal bildirimi (OTA_IPTAL_INCELE), iade bildirimi (OTA_IADE).
// Her kayıt bir kez gönderilir (automation_logs: wa_ota_cancel_alert, status = log id).
const OTA_CANCEL_ACTIONS = {
  OTA_IPTAL_SUPHESI: '⚠️ *OTA rezervasyonu takvimden kalktı — İPTAL OLABİLİR*',
  OTA_OTO_IPTAL: '❌ *OTA rezervasyonu İPTAL edildi* (e-postadan otomatik)',
  OTA_IPTAL_INCELE: '⚠️ *Giriş/ödeme sonrası İPTAL bildirimi* — kontrol edin',
  OTA_IADE: '↩️ *OTA iade bildirimi geldi*',
};
let otaCancelBootAt = Date.now();
async function processOtaCancelAlerts(client) {
  const since = new Date(Math.max(Date.now() - 24 * 3600000, otaCancelBootAt - 6 * 3600000)).toISOString();
  const [logs, sentLogs] = await Promise.all([
    sbGet(`staff_action_logs?action_type=in.(${Object.keys(OTA_CANCEL_ACTIONS).join(',')})&created_at=gte.${since}&select=id,action_type,target_ref,details,created_at&order=created_at.asc&limit=20`),
    sbGet(`automation_logs?job_name=eq.wa_ota_cancel_alert&created_at=gte.${new Date(Date.now() - 3 * 86400000).toISOString()}&select=status&limit=500`),
  ]);
  if (!Array.isArray(logs) || !logs.length) return;
  const done = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => String(l.status)));
  const fmtD = (d) => { const [y, m, dd] = String(d || '').split('-'); return dd ? `${dd}.${m}.${y}` : d; };
  for (const lg of logs) {
    if (done.has(String(lg.id))) continue;
    const code = String(lg.target_ref || '').split(',')[0].trim();
    const rows = code ? await sbGet(`reservations?reservation_code=eq.${encodeURIComponent(code)}&select=reservation_code,channel,room_id,check_in,check_out,status,guest_paid_total,currency,rooms(room_number),reservation_guests(full_name)&limit=1`) : [];
    const r = Array.isArray(rows) ? rows[0] : null;
    const guest = r ? (r.reservation_guests || []).map((g) => g.full_name).filter(Boolean)[0] : '';
    const msg = [
      OTA_CANCEL_ACTIONS[lg.action_type] || '⚠️ OTA bildirimi',
      r ? `🏨 Oda ${r.rooms?.room_number || r.room_id} • ${String(r.channel || '').toUpperCase()}` : null,
      r ? `📅 ${fmtD(r.check_in)} → ${fmtD(r.check_out)}` : null,
      guest ? `👤 ${guest}` : null,
      r && Number(r.guest_paid_total) > 0 ? `💰 ${r.currency === 'EUR' ? '€' : '₺'}${Number(r.guest_paid_total).toLocaleString('tr-TR')}` : null,
      `🔖 ${code || '-'}`,
      lg.action_type === 'OTA_IPTAL_SUPHESI' ? '👉 Airbnb / Partner Central\'dan kontrol edin; iptalse panelde iptal edin (oda tekrar satışa açılır).' : null,
      String(lg.details || '').slice(0, 160),
    ].filter(Boolean).join('\n');
    let okAny = false;
    for (const ph of [NURCAN_PHONE, ONURCAN_PHONE]) {
      try {
        const wid = await client.getNumberId(ph);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
        okAny = true;
        await new Promise((res) => setTimeout(res, 1500));
      } catch (e) { console.error('⚠️ OTA iptal bildirimi gönderilemedi:', ph, e?.message || e); }
    }
    if (okAny) {
      await logAutomation('wa_ota_cancel_alert', lg.id, { code, action: lg.action_type });
      console.log(`❌ OTA iptal/iade bildirildi: ${code} (${lg.action_type})`);
    }
  }
}

// ── Yeni dekont (havale/EFT ödeme bildirimi) → Nurcan (WhatsApp, dosyasıyla birlikte) ──
// Misafir siteden dekont yükleyince payment_notices'e kayıt düşer; bot dosyayı gizli depodan
// (service key ile) indirip +90 544 715 82 00'a iletir. automation_logs ile her bildirim bir kez gider.
// KVKK: T.C./pasaport numarası mesajda maskelenir; tamamı yalnızca panelde görünür.
async function processPaymentNoticeForwards(client) {
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const [rows, sentLogs] = await Promise.all([
    sbGet(`payment_notices?created_at=gte.${since}&select=id,created_at,reservation_code,reservation_id,full_name,phone,id_number,amount,receipt_path,note,reservations(room_id,check_in,check_out,rooms(name))&order=created_at.asc&limit=20`),
    sbGet(`automation_logs?job_name=eq.wa_receipt_fwd&created_at=gte.${since}&select=status&limit=500`),
  ]);
  if (!Array.isArray(rows) || !rows.length) return;
  const done = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => l.status));
  for (const n of rows) {
    if (done.has(n.id)) continue;
    const idNo = String(n.id_number || '').replace(/\s/g, '');
    const masked = idNo.length > 4 ? `${'•'.repeat(Math.min(7, idNo.length - 4))}${idNo.slice(-4)}` : '—';
    const stay = n.reservations;
    // Dekontta yazanlar (hangi hesabımıza yatmış, gönderen, tarih). Okunamazsa mesaj eskisi gibi gider.
    const read = AI_GATEWAY_KEY ? await readReceipt({
      noticeId: n.id, baseUrl: SUPABASE_URL, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      llm: (body) => fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${AI_GATEWAY_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }).catch((e) => ({ error: e?.message })) : {};
    if (read.error) console.error('⚠️ Dekont okunamadı:', read.error);
    const caption = [
      '💳 *Yeni dekont yüklendi*',
      `👤 ${n.full_name}`,
      `📞 ${n.phone}`,
      `🪪 Kimlik: ${masked}`,
      Number(n.amount) > 0 ? `💰 ₺${Number(n.amount).toLocaleString('tr-TR')}` : null,
      n.reservation_code ? `🔖 ${n.reservation_code}${n.reservation_id ? ' (rezervasyon eşleşti ✓)' : ' (eşleşen rezervasyon yok)'}` : '🔖 Rezervasyon kodu yazılmamış',
      stay ? `🏨 ${stay.rooms?.name || `Oda ${stay.room_id}`}` : null,
      stay ? `📅 ${stay.check_in} → ${stay.check_out}` : null,
      n.note ? `📝 ${String(n.note).slice(0, 200)}` : null,
      ...(read.rows?.length ? ['', '🔍 *Dekontta yazan:*', ...read.rows.map(([k, v]) => `${k}: ${v}`)] : []),
      ...(read.warnings || []).map((w) => `⚠️ ${w}`),
      read.verdict ? { ok: '✅ *Bütün bilgiler uyuyor.* Yalnız bankaya bakın.', check: '🔎 *Uyuşmayan yok, yukarıdaki noktaya bakın.*', bad: '⛔ *BİLGİLER UYUŞMUYOR.* Çözülmeden onaylamayın.' }[read.verdict] : '🔎 Dekont otomatik kontrol edilemedi, elle bakın.',
      '',
      '➡️ Bankadan kontrol edip panelde "💳 Dekontlar" listesinden "Ödeme geldi" işaretleyin.',
    ].filter((x) => x != null).join('\n');
    // Alıcılar: Nurcan Abla + Onurcan (9850, yazılımcı) her zaman; Özlem yalnızca çalıştığı gün mesai saatinde (09:00-18:00).
    await staffShift.refresh();
    const recipientPhones = [NURCAN_PHONE, ONURCAN_PHONE, ...(staffShift.receptionOnDuty() ? [RECEPTION_PHONE] : [])];
    let media = null;
    try {
      const res = await fetch(`${SUPABASE_URL}/storage/v1/object/payment_receipts/${n.receipt_path}`, {
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      });
      if (res.ok) {
        const mime = (res.headers.get('content-type') || 'application/pdf').split(';')[0].trim();
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = String(n.receipt_path).split('.').pop();
        media = new MessageMedia(mime, buf.toString('base64'), `dekont-${(n.reservation_code || n.full_name || 'misafir').replace(/[^\w-]+/g, '_')}.${ext}`);
      } else {
        console.error('⚠️ Dekont dosyası indirilemedi:', n.receipt_path, res.status);
      }
    } catch (e) { console.error('⚠️ Dekont indirme hatası:', e?.message || e); }
    try {
      for (const phone of recipientPhones) {
        const wid = await client.getNumberId(phone);
        if (!wid) continue;
        if (media) {
          const isImage = media.mimetype.startsWith('image/') && !/hei[cf]/.test(media.mimetype);
          await safeSendMessage(client, wid._serialized, media, { caption, sendMediaAsDocument: !isImage });
        } else {
          await safeSendMessage(client, wid._serialized, `${caption}\n⚠️ Dosya mesaja eklenemedi, panelden "Dekontu aç" ile bakın.`, { linkPreview: false });
        }
      }
      await logAutomation('wa_receipt_fwd', n.id, { code: n.reservation_code, with_file: Boolean(media), sent_to: recipientPhones.length });
      console.log(`💳 Dekont iletildi: ${n.full_name} ${n.reservation_code || ''}`);
    } catch (e) { console.error('⚠️ Dekont iletilemedi:', e?.message || e); }
    // Misafire otomatik teşekkür: dekont elimize ulaştı, ekip kontrol ediyor. Onay (ödendi işaretleme) hâlâ insan yapıyor.
    try {
      const guestDigits = String(n.phone || '').replace(/\D/g, '');
      const guestFull = guestDigits.length === 10 ? `90${guestDigits}` : guestDigits.length === 11 && guestDigits.startsWith('0') ? `9${guestDigits}` : guestDigits;
      if (guestFull.length >= 11 && guestFull.length <= 13) {
        const thanks = receiptReceivedText({ lang: detectGuestLanguage({ phone: guestFull }), name: n.full_name, code: n.reservation_id ? n.reservation_code : '' });
        const gwid = await client.getNumberId(guestFull);
        if (gwid) await safeSendMessage(client, gwid._serialized, thanks, { linkPreview: true });
      }
    } catch (e) { console.error('⚠️ Dekont teşekkür mesajı gönderilemedi:', e?.message || e); }
  }
}

let lastHeartbeat = 0;
async function writeHeartbeat() {
  const now = Date.now();
  if (now - lastHeartbeat < 5 * 60000) return;
  lastHeartbeat = now;
  const body = { status: new Date(now).toISOString(), details: { host: process.env.COMPUTERNAME || '', pid: process.pid } };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/automation_logs?job_name=eq.wa_heartbeat`, {
    method: 'PATCH', headers: { ...sbHeaders, Prefer: 'return=representation' }, body: JSON.stringify(body),
  }).catch(() => null);
  const rows = r && r.ok ? await r.json().catch(() => []) : null;
  if (Array.isArray(rows) && rows.length === 0) await logAutomation('wa_heartbeat', body.status, body.details);
}

// WhatsApp artık bazı kişileri telefon yerine gizli kimlikle (@lid) gönderiyor. O zaman contact.number boş gelir ve
// m.from'daki sayı telefon DEĞİLDİR: "DURDUR" kaydı yanlış numaraya düşer, misafire mesaj gitmeye devam eder.
// Gerçek telefonu WhatsApp'tan (lid -> pn) çöz.
async function resolveSenderPhone(m) {
  const from = String(m.from || '');
  if (from.endsWith('@lid')) {
    const lid = from.split('@')[0].replace(/\D/g, '');
    // Önce WhatsApp'ın lid -> telefon eşlemesi (contact.number bu kişilerde lid'in kendisini döndürebiliyor)
    try {
      const [res] = await client.getContactLidAndPhone([from]);
      const pn = normalizePhoneDigits(String(res?.pn || '').split('@')[0]);
      if (pn && pn !== lid) return pn;
    } catch {}
    try {
      const ct = await m.getContact();
      const n = normalizePhoneDigits(ct?.number || '');
      if (n && n !== lid) return n;
    } catch {}
    return ''; // çözülemedi: lid'i telefon diye kaydetme
  }
  let digits = '';
  try { const ct = await m.getContact(); digits = normalizePhoneDigits(ct?.number || ''); } catch {}
  return digits || normalizePhoneDigits(from.split('@')[0]);
}

// Eski ret kayıtlarında telefon yerine @lid kimliği kalmış olabilir: açılışta gerçek telefona çevirip ekle.
async function repairLidOptOuts() {
  try {
    const rows = await sbGet('automation_logs?job_name=eq.wa_optout&select=status,details&limit=5000');
    if (!Array.isArray(rows)) return;
    const have = new Set(rows.map((r) => String(r.status || '')));
    for (const r of rows) {
      const id = String(r.status || '');
      if (id.length < 14 || id.startsWith('90')) continue; // telefon gibi görünüyor
      try {
        const [res] = await client.getContactLidAndPhone([`${id}@lid`]);
        const pn = normalizePhoneDigits(String(res?.pn || '').split('@')[0]);
        if (pn && !have.has(pn)) {
          await logAutomation('wa_optout', pn, { ...(r.details || {}), lid: id, repaired: true });
          have.add(pn);
          console.log('🔧 Ret kaydı düzeltildi (lid -> telefon):', pn);
        }
      } catch {}
    }
    optOutCache = { at: 0, set: new Set() };
  } catch (e) { console.error('⚠️ Ret kaydı onarımı:', e?.message || e); }
}

client.on('message', async (m) => {
  try {
    if (m.fromMe || String(m.from || '').endsWith('@g.us')) return;
    const word = String(m.body || '').trim().slice(0, 60);
    if (!isOptOutText(m.body)) return;
    const lidDigits0 = String(m.from || '').endsWith('@lid') ? String(m.from).split('@')[0].replace(/\D/g, '') : '';
    const digits = (await resolveSenderPhone(m)) || lidDigits0; // telefon çözülemezse lid kaydedilir, açılışta onarılır
    if (!digits) return;
    const lidDigits = String(m.from || '').endsWith('@lid') ? String(m.from).split('@')[0].replace(/\D/g, '') : '';
    const already = await getOptOutPhones();
    if (already.has(digits)) return; // zaten durdurulmuş: tekrar yanıt verip rahatsız etme
    await logAutomation('wa_optout', digits, { word, at: new Date().toISOString(), lid: lidDigits || undefined });
    optOutCache = { at: 0, set: new Set() };
    await m.reply('✅ Otomatik mesajlarımız durduruldu, size bir daha otomatik mesaj gönderilmeyecek. Bir isteğiniz olursa buradan yazabilirsiniz. / Automatic messages stopped.', undefined, { sendSeen: false });
    console.log('🚫 Tanıtım mesajı reddi kaydedildi:', digits);
  } catch (e) { console.error('⚠️ Ret işleme hatası:', e?.message || e); }
});

// ── Yapay zeka WhatsApp asistanı (scripts/lib/waAssistant.mjs). Varsayılan kapalı; patron "asistan aç" yazar. ──
const waAssistant = createWaAssistant({
  client, safeSendMessage, sbGet, logAutomation, supabaseUrl: SUPABASE_URL, sbHeaders, apiKey: AI_GATEWAY_KEY,
  ownerPhone: NURCAN_PHONE, receptionPhone: RECEPTION_PHONE, notifyPhones: [ONURCAN_PHONE], internalPhones: TEAM_PHONES, ownerPhones: INTERNAL_PHONES, isOptOutText, markBotSent, isBotSent, shift: staffShift, MessageMedia,
});
// Fikret (scripts/lib/fikret.mjs): ekip içi yönetici. v1 testte yalnızca Onurcan; varsayılan kapalı ("fikret aç").
const FIKRET_STAFF = TEAM;
const guestAlerts = createGuestAlerts({
  client, safeSendMessage, teamPhones: TEAM_PHONES, onurcanPhone: ONURCAN_PHONE, nurcanPhone: NURCAN_PHONE,
  receptionPhone: RECEPTION_PHONE, isBotSent, logAutomation, shift: staffShift,
});
client.on('message_create', (m) => { try { guestAlerts.onOutgoing(m); } catch {} try { waAssistant.onOutgoing(m); } catch {} });
const fikret = createFikret({
  client, safeSendMessage, sbGet, logAutomation, supabaseUrl: SUPABASE_URL, sbHeaders, apiKey: AI_GATEWAY_KEY,
  staff: FIKRET_STAFF, onurcanPhone: ONURCAN_PHONE, nurcanPhone: NURCAN_PHONE, receptionPhone: RECEPTION_PHONE,
  MessageMedia, elevenKey: process.env.ELEVENLABS_API_KEY || '', waAssistant,
  shift: { ...staffShift, describe: () => `${staffShift.describe()}${nightPresence.describe()}` }, nightPresence,
});
// ── Web rezervasyonu WhatsApp onayı (migration 044): misafir "EVET" yazınca bekleyen rezervasyonu onaylar. ──
const WEB_CONFIRM_RE = /^\s*(evet|evet onayl[ıi]yorum|onayl[ıi]yorum|onay|tamam evet|yes|confirm|confirmed|да|ja|oui|sí|si)\s*[.!✅👍]*\s*$/i;
async function sbRpc(name, args = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers: sbHeaders, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r.json();
}
async function handleWebReservationConfirm(m, digits) {
  try {
    if (m.type && m.type !== 'chat') return false;
    if (!WEB_CONFIRM_RE.test(String(m.body || ''))) return false;
    const res = await sbRpc('wa_confirm_web_reservations', { p_phone: digits });
    if (!res?.count) return false; // bekleyen rezervasyon yok: normal akış (Fikret/asistan) devam etsin
    const codes = (res.codes || []).join(', ');
    const firstCode = String((res.codes || [])[0] || '').trim();
    const statusLink = firstCode ? `\n\nRezervasyon durumunuzu dilediğiniz zaman kontrol edin: https://www.modasuitehotel.com/?durum=${encodeURIComponent(firstCode)}` : '';
    const payLink = firstCode ? `https://www.modasuitehotel.com/?odeme=${encodeURIComponent(firstCode)}` : '';
    // Bu an itibarıyla henüz dekont/ödeme YOK (misafir az önce EVET dedi) — "kontrol ediliyor/onaylanacak" demek YALAN
    // olur. Doğru sıra: önce ödeme bekleniyor denir; dekont gelince ayrı mesaj (processPaymentNoticeForwards) zaten
    // "inceleniyor" diyor, onaylanınca da ayrı "onaylandı" mesajı gidiyor (PaymentNoticesPanel.approve()).
    // linkPreview varsayılan açık bırakılıyor: modasuitehotel.com OG etiketleri (logo) WhatsApp'ta önizleme olarak çıksın.
    await m.reply(`Teşekkürler, onayınız bize ulaştı 🌿
Kod: ${codes}
Odanız şimdilik sizin için ayrıldı. Rezervasyonunuzun kesinleşmesi için ödemenizi yapıp dekontu şu linkten yükleyin: ${payLink}
Dekontu yükleyince ekibimiz kontrol edip onaylayacak, size ayrıca haber vereceğiz.${statusLink}`, undefined, { sendSeen: false, linkPreview: true });
    await logAutomation('web_reservation_confirmed', 'ok', { phone: digits, codes: res.codes });
    console.log('✅ Web rezervasyonu WhatsApp ile onaylandı:', digits, codes);
    return true;
  } catch (e) {
    console.error('⚠️ Web rezervasyon onayı hatası:', e?.message || e);
    return false;
  }
}
async function expireWebReservations() {
  try {
    const res = await sbRpc('wa_expire_web_reservations');
    if (res?.expired) console.log(`⏳ ${res.expired} onaysız web rezervasyonu iptal edildi, oda serbest bırakıldı`);
  } catch (e) { console.error('⚠️ Onaysız rezervasyon temizliği:', e?.message || e); }
}

// Fikret ileri tarihli oda satarken kapora isterse (payment_request), rezervasyona deposit_status='pending'
// + deposit_due_at=+7 gün yazılır. 7 gün içinde kapora gelmezse DB RPC'si rezervasyonu iptal edip oda
// serbest bırakır; misafire ve ekibe (burada) haber verilir.
// Fikret'in ilk satışının yıldönümü: automation_logs'taki 'fikret_milestone' (first_sale) kaydının ay/günü bugünle
// eşleşiyorsa (ve bu yıl henüz kutlanmadıysa) ekibe kutlama mesajı gider. Owner'ın isteği: bu tarih unutulmasın.
async function checkFikretAnniversary(client) {
  try {
    const rows = await sbGet(`automation_logs?job_name=eq.fikret_milestone&status=eq.first_sale&select=id,created_at,details&limit=1`);
    const milestone = Array.isArray(rows) ? rows[0] : null;
    if (!milestone) return;
    const now = new Date();
    const md = new Date(milestone.created_at);
    const sameDay = now.getMonth() === md.getMonth() && now.getDate() === md.getDate();
    const yearsPassed = now.getFullYear() - md.getFullYear();
    if (!sameDay || yearsPassed < 1) return;
    const already = await sbGet(`automation_logs?job_name=eq.fikret_anniversary_sent&status=eq.${now.getFullYear()}&limit=1`);
    if (Array.isArray(already) && already.length) return;
    const code = milestone.details?.code || '';
    const text = [
      `🎂 Bugün Fikret'in ${yearsPassed}. satış yıl dönümü!`,
      `${md.toLocaleDateString('tr-TR')} günü ilk odayı ben satmıştım${code ? ` (${code})` : ''} — o günden beri unutmadım 🌿🤖`,
      'İyi ki varsınız, iyi ki Moda Suite Hotel varmış 💪',
    ].join('\n');
    for (const phone of [NURCAN_PHONE, ONURCAN_PHONE, RECEPTION_PHONE]) {
      const wid = await client.getNumberId(phone).catch(() => null);
      if (wid) await safeSendMessage(client, wid._serialized, text, { linkPreview: false }).catch(() => {});
    }
    await logAutomation('fikret_anniversary_sent', String(now.getFullYear()), { code, years: yearsPassed });
  } catch (e) { console.error('⚠️ Fikret yıldönümü kontrolü:', e?.message || e); }
}

async function expireUnpaidDeposits(client) {
  try {
    const res = await sbRpc('wa_expire_unpaid_deposits');
    if (res?.expired) console.log(`⏳ ${res.expired} kaporası gelmemiş rezervasyon otomatik iptal edildi`);
  } catch (e) { console.error('⚠️ Kapora süresi kontrolü:', e?.message || e); }
  await processDepositExpiredAlerts(client);
}

async function processDepositExpiredAlerts(client) {
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  const [logs, sentLogs] = await Promise.all([
    sbGet(`automation_logs?job_name=eq.wa_staff_alert&created_at=gte.${since}&select=id,status,details&order=created_at.asc&limit=20`),
    sbGet(`automation_logs?job_name=eq.wa_staff_alert_sent&created_at=gte.${since}&select=status&limit=500`),
  ]);
  if (!Array.isArray(logs) || !logs.length) return;
  const done = new Set((Array.isArray(sentLogs) ? sentLogs : []).map((l) => String(l.status)));
  for (const lg of logs) {
    if (done.has(String(lg.id)) || lg.details?.kind !== 'deposit_expired') continue;
    const msg = [
      '⏳ *Kapora gelmedi — rezervasyon otomatik iptal edildi*',
      `🏨 Oda ${lg.details?.room_id ?? '-'}`,
      `📅 Giriş: ${lg.details?.check_in ?? '-'}`,
      `🔖 ${lg.status}`,
      'Oda tekrar satışa açıldı.',
    ].join('\n');
    let okAny = false;
    for (const ph of [NURCAN_PHONE, ONURCAN_PHONE]) {
      try {
        const wid = await client.getNumberId(ph);
        if (!wid) continue;
        await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
        okAny = true;
        await new Promise((res) => setTimeout(res, 1200));
      } catch (e) { console.error('⚠️ Kapora iptal bildirimi gönderilemedi:', ph, e?.message || e); }
    }
    if (okAny) await logAutomation('wa_staff_alert_sent', String(lg.id), { code: lg.status });
  }
}

// Reklamdan yazan misafir: panelde rezervasyonla telefon numarasından eşleşir (src/lib/leadSource.js)
async function logLeadSource(m, digits) {
  const lead = sourceFromWhatsApp(m.body, m._data);
  if (lead) await logAutomation('lead_source', digits, { ...lead, at: new Date().toISOString() });
}

client.on('message', async (m) => {
  try {
    if (m.fromMe || String(m.from || '').endsWith('@g.us') || m.isStatus || isSystemNotice(m)) return;
    let digits = await resolveSenderPhone(m);
    // WhatsApp kullanıcı adı olan (telefonu görünmeyen) müşteriler: @lid kimliğiyle asistana devam et, yoksa hiç cevap alamazlar.
    if (!digits && String(m.from || '').endsWith('@lid')) digits = String(m.from).split('@')[0].replace(/\D/g, '');
    if (!digits) return;
    if (!TEAM_PHONES.has(digits)) await logLeadSource(m, digits);
    if (await handleWebReservationConfirm(m, digits)) return;
    if (digits === NURCAN_PHONE && m.type === 'chat' && !m.isForwarded) {
      const night = await nightPresence.onMessage(m.body, { pendingApproval: fikret.hasPending(digits) });
      if (night) { await m.reply(night, undefined, { sendSeen: false }); return; }
    }
    if (await fikret.onMessage(m, digits)) return;
    if (!TEAM_PHONES.has(digits)) guestAlerts.onCustomerMessage(m, digits).catch((e) => console.error('⚠️ Misafir uyarısı:', e?.message || e));
    await waAssistant.onMessage(m, digits);
  } catch (e) { console.error('⚠️ Asistan olay hatası:', e?.message || e); }
});

client.on('ready', async () => {
  await waAssistant.loadState().catch((e) => console.error('⚠️ Asistan durumu okunamadı:', e?.message || e));
  await loadTeam().catch((e) => console.error('⚠️ Ekip listesi okunamadı:', e?.message || e));
  await fikret.loadState().catch((e) => console.error('⚠️ Fikret durumu okunamadı:', e?.message || e));
  setTimeout(() => { waAssistant.catchUp(resolveSenderPhone).then((n) => n && console.log(`🤖 Açılışta ${n} cevapsız sohbet kuyruğa alındı`)); }, 30000);
  console.log('🚀 Kadıköy Moda Suite WhatsApp Web Köprüsü AKTİF!');
  setInterval(() => waAssistant.tick().catch((e) => console.error('⚠️ Takip/özet:', e?.message || e)), 60 * 60 * 1000);
  repairLidOptOuts();
  setInterval(repairLidOptOuts, 10 * 60 * 1000);
  expireWebReservations();
  setInterval(expireWebReservations, 60 * 1000);
  if (process.argv.includes('--test-zreport')) {
    await processNightlyZReport(client, true);
  }
  if (process.argv.includes('--brief-now')) {
    await processMorningBrief(client, true).catch((e) => console.error('⚠️ Sabah özeti hatası:', e?.message || e));
  }
  if (process.argv.includes('--health-now')) {
    await processWeeklyHealthCheck(client, true).catch((e) => console.error('⚠️ Sağlık kontrolü hatası:', e?.message || e));
  }
  // Kota dostu çalışma: personel mesaj kuyruğu 15 sn'de bir, diğer işler dakikada bir kontrol edilir.
  let slowTickAt = 0;
  let tickBusy = false;
  const tick = async () => {
    if (tickBusy) return; // önceki tur bitmeden yenisi başlamasın (çift mesaj riskine karşı)
    tickBusy = true;
    try { await runTick(); } finally { tickBusy = false; }
  };
  const runTick = async () => {
    try { await processOutboxQueue(client); } catch (err) { console.error('⚠️ outbox döngü hatası:', err?.message || err); }
    try { await processPaymentNoticeForwards(client); } catch (err) { console.error('⚠️ dekont iletme hatası:', err?.message || err); }
    if (Date.now() - slowTickAt < 60000) return;
    slowTickAt = Date.now();
    for (const [name, fn] of [
      ['ical_sync', () => { processIcalSync().catch(() => {}); }], // arka planda; diğer işleri bekletmez
      ['ota_alert', () => processOtaNewBookingAlerts(client)],
      ['ota_cancel_alert', () => processOtaCancelAlerts(client)],
      ['welcome', () => processWelcomeMessages(client)],
      ['arrival_prep', () => processArrivalDayPrepMessages(client)],
      ['checkout_morning', () => processCheckoutMorningReminder(client)],
      ['upsell', () => processScheduledUpsellMessages(client)],
      ['reviews', () => processSatisfactionAndCheckoutRewards(client)],
      ['coupon_expiry', () => processCouponExpiryReminders(client)],
      ['weekly_summary', () => processWeeklyMondaySummary(client)],
      ['ai_quota', () => processAiQuota(client)],
      ['health_check', () => processWeeklyHealthCheck(client, false)],
      ['morning_brief', () => processMorningBrief(client, false)],
      ['nurcan_night', () => processNurcanNight(client)],
      ['yilbasi_bildirim', processNewYearPush],
      ['ops_reminders', () => processOpsReminders(client)],
      ['conflict_alert', () => processConflictAlerts(client)],
      ['ota_lock', () => processOtaLockCheck(client)],
      ['zreport', () => processNightlyZReport(client, false)],
      ['zreport_catchup', () => processMissedZReports(client)],
      ['deposit_expiry', () => expireUnpaidDeposits(client)],
      ['fikret_anniversary', () => checkFikretAnniversary(client)],
      ['heartbeat', () => writeHeartbeat()],
    ]) {
      try {
        await fn();
      } catch (err) {
        console.error(`⚠️ ${name} döngü hatası:`, err?.message || err);
      }
    }
  };
  await tick();
  setInterval(tick, 15000);
});

client.on('auth_failure', (m) => console.error('❌ WhatsApp oturum hatası:', m));
// Açılış hatasında botu öldürmek yerine birkaç kez yeniden dene
async function startClient(attempt = 1) {
  try {
    await client.initialize();
  } catch (err) {
    console.error(`⚠️ WhatsApp açılamadı (deneme ${attempt}/5): ${err?.message || err}`);
    try { await client.destroy(); } catch {}
    if (attempt >= 5) {
      console.error('❌ 5 denemede açılamadı — çıkılıyor (başlatıcı yeniden çalıştıracak).');
      process.exit(1);
    }
    const waitSec = 30 * attempt;
    console.log(`🔁 ${waitSec} sn sonra yeniden denenecek...`);
    setTimeout(() => startClient(attempt + 1), waitSec * 1000);
  }
}
startClient();
