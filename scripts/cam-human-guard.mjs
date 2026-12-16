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

const WATCH_CAMS = String(env.ALERT_CAMERAS || '1,2,3,4,5,6,7,8')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => n >= 1 && n <= 16);

const MIN_SCORE = Number(env.ALERT_MIN_SCORE || 0.55);
const COOLDOWN_MS = Number(env.ALERT_COOLDOWN_SEC || 45) * 1000;
const SCAN_INTERVAL_MS = Number(env.ALERT_SCAN_MS || 2500);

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

async function sendRolePush(camNum, score) {
  if (!SB_URL || !SB_SECRET || !VAPID_PRIVATE) {
    console.warn('⚠️ Supabase veya VAPID eksik, yalnızca konsol alarmı verildi.');
    return;
  }
  const headers = { apikey: SB_SECRET, Authorization: `Bearer ${SB_SECRET}`, 'Content-Type': 'application/json' };
  const subs = await fetch(
    `${SB_URL}/rest/v1/automation_logs?job_name=eq.push_subscription&status=in.(${TARGET_ROLES.join(',')})&select=id,status,details`,
    { headers }
  ).then((r) => r.json()).catch(() => []);

  const title = `🚨 İnsan Tespit Edildi — ${CAM_NAMES[camNum] || `Kamera ${camNum}`}`;
  const body = `Güven: %${Math.round(score * 100)} • Saat: ${new Date().toLocaleTimeString('tr-TR')} • Canlı yayını açmak için dokunun.`;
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

async function detectFrame(model, ch) {
  const res = await fetch(`${GO2RTC_BASE}/api/frame.jpeg?src=cam${ch}&t=${Date.now()}`, {
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  const raw = jpeg.decode(buf, { useTArray: true });
  const rgb = new Uint8Array(raw.width * raw.height * 3);
  for (let i = 0, j = 0; i < raw.data.length; i += 4, j += 3) {
    rgb[j] = raw.data[i];
    rgb[j + 1] = raw.data[i + 1];
    rgb[j + 2] = raw.data[i + 2];
  }
  const tensor = tf.tensor3d(rgb, [raw.height, raw.width, 3], 'int32');
  try {
    const preds = await model.detect(tensor);
    const people = preds.filter((p) => p.class === 'person' && p.score >= MIN_SCORE);
    if (people.length > 0) {
      const top = people.sort((a, b) => b.score - a.score)[0];
      return top.score;
    }
    return null;
  } finally {
    tensor.dispose();
  }
}

async function main() {
  console.log(`🛡️ Moda Suite 7/24 İnsan Tespiti Bekçisi başlatılıyor...`);
  console.log(`🎯 Hedef Roller: ${TARGET_ROLES.join(', ')} | Kameralar: ${WATCH_CAMS.join(', ')} | Eşik: %${Math.round(MIN_SCORE * 100)}`);
  const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
  console.log('✅ COCO-SSD İnsan Tespiti modeli hazır.');

  while (true) {
    for (const ch of WATCH_CAMS) {
      const score = await detectFrame(model, ch).catch(() => null);
      if (score) {
        const now = Date.now();
        const prev = lastAlertByCam.get(ch) || 0;
        if (now - prev >= COOLDOWN_MS) {
          lastAlertByCam.set(ch, now);
          console.log(`🚨 [${new Date().toLocaleTimeString('tr-TR')}] İNSAN TESPİTİ: ${CAM_NAMES[ch] || `Cam ${ch}`} (%${Math.round(score * 100)})`);
          await sendRolePush(ch, score);
        }
      }
    }
    await new Promise((r) => setTimeout(r, SCAN_INTERVAL_MS));
  }
}

main().catch((err) => {
  console.error('❌ Bekçi hatası:', err);
  process.exit(1);
});
