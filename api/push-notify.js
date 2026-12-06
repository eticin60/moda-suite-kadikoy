import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const VAPID_PUBLIC = process.env.VITE_VAPID_PUBLIC_KEY || 'BCvvdcplMA3UFfZqV9NyQ0w5ow5R_mYkSzjJlhvoQuOF6h8vqxJkDdnE3HusZT4i2ha19FzncQWx4NrwweEhjVM';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!baseUrl || !secret) return res.status(500).json({ error: 'Missing Supabase env' });
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  const { action = 'send', subscription, role = 'patron', targetRoles = ['patron', 'developer'], title = 'Moda Suite PMS', body = '', url = '/yonetim.html', tag = 'modasuite' } = req.body || {};

  // 1. Abonelik Kaydet (Yönetici / Yazılımcı cihazı)
  if (action === 'subscribe' && subscription?.endpoint) {
    const existing = await fetch(
      `${baseUrl}/rest/v1/automation_logs?job_name=eq.push_subscription&select=id,details`,
      { headers }
    ).then((r) => r.json()).catch(() => []);
    const dup = Array.isArray(existing) ? existing.find((row) => row.details?.subscription?.endpoint === subscription.endpoint) : null;
    if (dup) {
      await fetch(`${baseUrl}/rest/v1/automation_logs?id=eq.${dup.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: role, details: { role, subscription, updated_at: new Date().toISOString() } }),
      });
    } else {
      await fetch(`${baseUrl}/rest/v1/automation_logs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          job_name: 'push_subscription',
          status: role,
          details: { role, subscription, updated_at: new Date().toISOString() },
        }),
      });
    }
    return res.status(200).json({ ok: true, subscribed: true });
  }

  // 2. Yönetici & Yazılımcı cihazlarına arka plan Web Push gönder
  if (!VAPID_PRIVATE) return res.status(200).json({ ok: false, reason: 'VAPID_PRIVATE_KEY missing' });
  const webpush = require('web-push');
  webpush.setVapidDetails('mailto:rezervasyon@modasuitehotel.com', VAPID_PUBLIC, VAPID_PRIVATE);

  const allowedRoles = Array.isArray(targetRoles) && targetRoles.length > 0 ? targetRoles : ['patron', 'developer'];
  const subs = await fetch(
    `${baseUrl}/rest/v1/automation_logs?job_name=eq.push_subscription&status=in.(${allowedRoles.join(',')})&select=id,details`,
    { headers }
  ).then((r) => r.json()).catch(() => []);

  if (!Array.isArray(subs) || subs.length === 0) {
    return res.status(200).json({ ok: true, sent: 0 });
  }

  const payload = JSON.stringify({ title, body, url, tag });
  let sent = 0;
  for (const row of subs) {
    const sub = row.details?.subscription;
    if (!sub?.endpoint) continue;
    try {
      await webpush.sendNotification(sub, payload);
      sent += 1;
    } catch (err) {
      if (err?.statusCode === 410 || err?.statusCode === 404) {
        await fetch(`${baseUrl}/rest/v1/automation_logs?id=eq.${row.id}`, { method: 'DELETE', headers }).catch(() => {});
      }
    }
  }
  return res.status(200).json({ ok: true, sent });
}
