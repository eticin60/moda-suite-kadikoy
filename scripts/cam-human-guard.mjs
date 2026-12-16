// Kadıköy Moda Suite — 7/24 Arka Plan İnsan Tespiti & Rol Bazlı Alarm Servisi
// Doğrudan yerel go2rtc (127.0.0.1:1984) üzerinden kameraları tarar; telefon kilitliyken bile Web Push gönderir.
// Varsayılan hedef rol: YALNIZCA "developer" (Yazılımcı). Değiştirmek için .env.local içine ALERT_ROLES=developer,patron yazılabilir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';

const require = createRequire(import.meta.url);
const jpeg = require('jpeg-js');
const webpush = require('web-push');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnvLocal() {
  const envPath = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return out;
}

const env = { ...loadEnvLocal(), ...process.env };
const GO2RTC_BASE = (env.GO2RTC_URL || 'http://127.0.0.1:1984').replace(/\/$/, '');
const SB_URL = env.VITE_SUPABASE_URL;
const SB_SECRET = env.SUPABASE_SECRET_KEY;
const VAPID_PUBLIC = env.VITE_VAPID_PUBLIC_KEY || 'BCvvdcplMA3UFfZqV9NyQ0w5ow5R_mYkSzjJlhvoQuOF6h8vqxJkDdnE3HusZT4i2ha19FzncQWx4NrwweEhjVM';
const VAPID_PRIVATE = env.VAPID_PRIVATE_KEY || '';

const TARGET_ROLES = String(env.ALERT_ROLES || 'developer')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const ALERT_WHATSAPP_TO = String(env.ALERT_WHATSAPP_TO || '905072419850').replace(/\D/g, '');

const WATCH_CAMS = String(env.ALERT_CAMERAS || '1,2,3,4,5,6,7,8')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => n >= 1 && n <= 16);

const MIN_SCORE = Number(env.ALERT_MIN_SCORE || 0.35);
const COOLDOWN_MS = Number(env.ALERT_COOLDOWN_SEC || 35) * 1000;
const SCAN_INTERVAL_MS = Number(env.ALERT_SCAN_MS || 3000);
// Çalışma saatleri (İstanbul saati): "0-7" = 00:00–06:59. Gündüz lobide insan görüp alarm vermesin. "0-24" = 7/24.
const [ACTIVE_FROM, ACTIVE_TO] = String(env.ALERT_ACTIVE_HOURS || '0-7').split('-').map((n) => Number(n));
function istanbulHour() {
  return Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Istanbul' }).format(new Date())) % 24;
}
function isActiveNow() {
  const h = istanbulHour();
  if (ACTIVE_FROM === ACTIVE_TO || (ACTIVE_FROM === 0 && ACTIVE_TO >= 24)) return true;
  return ACTIVE_FROM < ACTIVE_TO ? h >= ACTIVE_FROM && h < ACTIVE_TO : h >= ACTIVE_FROM || h < ACTIVE_TO;
}

const CAM_NAMES = {
  1: 'Kamera 1 — Ana Giriş & Sokak',
  2: 'Kamera 2 — Resepsiyon & Lobi',
  3: 'Kamera 3 — Arka Bahçe Avlu',
  4: 'Kamera 4 — Koridor & Merdiven',
  5: 'Kamera 5 — 1. Kat Koridor',
  6: 'Kamera 6 — 2. Kat Koridor',
  7: 'Kamera 7 — Çatı / Teras',
  8: 'Kamera 8 — Arka Giriş / Bahçe',
};

if (VAPID_PRIVATE) {
  webpush.setVapidDetails('mailto:rezervasyon@modasuitehotel.com', VAPID_PUBLIC, VAPID_PRIVATE);
}

const lastAlertByCam = new Map();

async function sendRolePush(camNum, score, jpegBuf) {
  if (!SB_URL || !SB_SECRET) {
    console.warn('⚠️ Supabase eksik, yalnızca konsol alarmı verildi.');
    return;
  }
  const headers = { apikey: SB_SECRET, Authorization: `Bearer ${SB_SECRET}`, 'Content-Type': 'application/json' };
  const camTitle = CAM_NAMES[camNum] || `Kamera ${camNum}`;
  const timeStr = new Date().toLocaleTimeString('tr-TR');

  // 1. WhatsApp'tan anlık fotoğrafı 905072419850 numarasına (wa_outbox kuyruğuyla) gönder
  if (ALERT_WHATSAPP_TO && jpegBuf) {
    await fetch(`${SB_URL}/rest/v1/automation_logs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        job_name: 'wa_outbox',
        status: 'pending',
        details: {
          phone: ALERT_WHATSAPP_TO,
          message: `🚨 *İnsan Tespiti — ${camTitle}*\n🎯 Güven: %${Math.round(score * 100)}\n🕒 Saat: ${timeStr}`,
          media_base64: jpegBuf.toString('base64'),
          media_mime: 'image/jpeg',
          filename: `cam${camNum}-${Date.now()}.jpg`,
        },
      }),
    }).catch(() => {});
    console.log(`📸 WhatsApp fotoğraf kuyruğa eklendi -> ${ALERT_WHATSAPP_TO} (Cam ${camNum})`);
  }

  if (!VAPID_PRIVATE) return;
  const subs = await fetch(
    `${SB_URL}/rest/v1/automation_logs?job_name=eq.push_subscription&status=in.(${TARGET_ROLES.join(',')})&select=id,status,details`,
    { headers }
  ).then((r) => r.json()).catch(() => []);

  const title = `🚨 İnsan Tespit Edildi — ${camTitle}`;
  const body = `Güven: %${Math.round(score * 100)} • Saat: ${timeStr} • Canlı yayını açmak için dokunun.`;
  const payload = JSON.stringify({ title, body, url: '/kameralar.html', tag: `cam-human-${camNum}` });

  let sent = 0;
  for (const row of Array.isArray(subs) ? subs : []) {
    if (!row?.details?.subscription?.endpoint) continue;
    try {
      await webpush.sendNotification(row.details.subscription, payload);
      sent++;
    } catch (err) {
      if (err?.statusCode === 410 || err?.statusCode === 404) {
        await fetch(`${SB_URL}/rest/v1/automation_logs?id=eq.${row.id}`, { method: 'DELETE', headers }).catch(() => {});
      }
    }
  }

  await fetch(`${SB_URL}/rest/v1/automation_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      job_name: 'cam_human_alert',
      status: 'sent',
      details: { cam: camNum, score: Number(score.toFixed(2)), targetRoles: TARGET_ROLES, sent },
    }),
  }).catch(() => {});

  console.log(`📲 Push gönderildi (${TARGET_ROLES.join(',')}): ${sent} cihaz | Cam ${camNum} (%${Math.round(score * 100)})`);
}

async function detectFrame(model, ch, logFirst = false) {
  const res = await fetch(`${GO2RTC_BASE}/api/frame.jpeg?src=cam${ch}&t=${Date.now()}`, {
    signal: AbortSignal.timeout(6000),
  }).catch((e) => ({ ok: false, status: 0, errMsg: e?.message || 'fetch_err' }));
  if (!res || !res.ok) {
    if (logFirst) console.log(`⚠️ Cam ${ch} frame.jpeg hata: HTTP ${res?.status || 0} ${res?.errMsg || ''}`);
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const raw = jpeg.decode(buf, { useTArray: true });
  if (logFirst) console.log(`📡 Cam ${ch} kare alındı: ${raw.width}x${raw.height} (${buf.length}B)`);
  const rgb = new Uint8Array(raw.width * raw.height * 3);
  for (let i = 0, j = 0; i < raw.data.length; i += 4, j += 3) {
    rgb[j] = raw.data[i];
    rgb[j + 1] = raw.data[i + 1];
    rgb[j + 2] = raw.data[i + 2];
  }
  const tensor = tf.tensor3d(rgb, [raw.height, raw.width, 3], 'int32');
  try {
    const preds = await model.detect(tensor, 10, Math.min(0.2, MIN_SCORE));
    if (logFirst && preds.length > 0) {
      console.log(`🔎 Cam ${ch} nesneler:`, preds.map((p) => `${p.class}(%${Math.round(p.score * 100)})`).join(', '));
    }
    const people = preds.filter((p) => p.class === 'person' && p.score >= MIN_SCORE);
    if (people.length > 0) {
      const top = people.sort((a, b) => b.score - a.score)[0];
      return { score: top.score, buf };
    }
    return null;
  } finally {
    tensor.dispose();
  }
}

async function main() {
  console.log(`🛡️ Moda Suite 7/24 İnsan Tespiti Bekçisi başlatılıyor...`);
  console.log(`🎯 Hedef Roller: ${TARGET_ROLES.join(', ')} | WhatsApp: ${ALERT_WHATSAPP_TO} | Kameralar: ${WATCH_CAMS.join(', ')} | Eşik: %${Math.round(MIN_SCORE * 100)}`);
  const model = await cocoSsd.load({ base: 'mobilenet_v2' });
  console.log('✅ COCO-SSD (mobilenet_v2 — yüksek doğruluk) İnsan Tespiti modeli hazır.');

  console.log(`🕒 Çalışma saatleri: ${ACTIVE_FROM}:00–${ACTIVE_TO}:00 (İstanbul)`);
  let cycle = 0;
  let wasActive = null;
  while (true) {
    const active = isActiveNow();
    if (active !== wasActive) {
      console.log(active ? `🌙 [${new Date().toLocaleTimeString('tr-TR')}] Bekçi devrede.` : `☀️ [${new Date().toLocaleTimeString('tr-TR')}] Çalışma saati dışında, bekleniyor.`);
      wasActive = active;
    }
    if (!active) {
      await new Promise((r) => setTimeout(r, 60000));
      continue;
    }
    cycle++;
    const logFirst = cycle === 1 || cycle % 20 === 0;
    await Promise.all(
      WATCH_CAMS.map(async (ch) => {
        const hit = await detectFrame(model, ch, logFirst).catch((e) => {
          if (logFirst) console.log(`⚠️ Cam ${ch} decode/detect hata:`, e?.message || e);
          return null;
        });
        if (hit) {
          const now = Date.now();
          const prev = lastAlertByCam.get(ch) || 0;
          if (now - prev >= COOLDOWN_MS) {
            lastAlertByCam.set(ch, now);
            process.stdout.write('\x07\x07');
            console.log(`🚨 [${new Date().toLocaleTimeString('tr-TR')}] İNSAN TESPİTİ: ${CAM_NAMES[ch] || `Cam ${ch}`} (%${Math.round(hit.score * 100)})`);
            await sendRolePush(ch, hit.score, hit.buf);
          }
        }
      })
    );
    await new Promise((r) => setTimeout(r, SCAN_INTERVAL_MS));
  }
}

main().catch((err) => {
  console.error('❌ Bekçi hatası:', err);
  process.exit(1);
});
