import { verifyStaff } from './_lib/auth.js';
const VAPID_PUBLIC = process.env.VITE_VAPID_PUBLIC_KEY || 'BCvvdcplMA3UFfZqV9NyQ0w5ow5R_mYkSzjJlhvoQuOF6h8vqxJkDdnE3HusZT4i2ha19FzncQWx4NrwweEhjVM';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!baseUrl || !secret) return res.status(500).json({ error: 'Missing Supabase env' });
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  const { action = 'send', subscription, role: reqRole = 'patron', targetRoles = ['patron', 'developer'], title: rawTitle = 'Moda Suite PMS', body: rawBody = '', url: rawUrl = '/yonetim.html', tag: rawTag = 'modasuite', staff_code = '', pin_code = '' } = req.body || {};
  const STAFF_ROLES = ['patron', 'developer', 'reception', 'kitchen', 'housekeeping', 'technical'];
  const gate = action === 'portal_notifs' ? { ok: false } : await verifyStaff(req, req.body || {});
  let role = reqRole;
  let title = rawTitle;
  let body = rawBody;
  let url = rawUrl;
  let tag = rawTag;

  // 0. PIN'li Mobil / Personel Portalları için Bildirim Merkezi Verisi (Hobby 12-fonksiyon limiti için push-notify içinde)
  if (action === 'portal_notifs') {
    if (!staff_code || !pin_code) return res.status(401).json({ error: 'Missing credentials' });
    const authRes = await fetch(`${baseUrl}/rest/v1/rpc/staff_pin_login`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_staff_code: String(staff_code), p_pin_code: String(pin_code) }),
    });
    const authData = await authRes.json().catch(() => null);
    if (!authRes.ok || !authData?.id) return res.status(401).json({ error: 'Unauthorized' });

    const canSeeFinance = ['patron', 'developer'].includes(String(authData.role || '').toLowerCase());
    const [staffRes, autoRes, tableRes, ledgerRes, ordersRes] = await Promise.all([
      fetch(`${baseUrl}/rest/v1/staff_action_logs?select=*&order=created_at.desc&limit=60`, { headers }),
      fetch(`${baseUrl}/rest/v1/automation_logs?select=*&job_name=not.like.push_*&order=created_at.desc&limit=80`, { headers }),
      fetch(`${baseUrl}/rest/v1/table_reservations?select=*&order=created_at.desc&limit=25`, { headers }),
      canSeeFinance
        ? fetch(`${baseUrl}/rest/v1/finance_ledger?select=*&order=entry_date.desc&limit=200`, { headers })
        : Promise.resolve(null),
      fetch(`${baseUrl}/rest/v1/folio_orders?select=*,folio_order_items(*)&order=created_at.desc&limit=60`, { headers }),
    ]);
    const [staffLogs, autoLogs, tableResLogs, ledger, orders] = await Promise.all([
      staffRes.ok ? staffRes.json().catch(() => []) : [],
      autoRes.ok ? autoRes.json().catch(() => []) : [],
      tableRes.ok ? tableRes.json().catch(() => []) : [],
      ledgerRes && ledgerRes.ok ? ledgerRes.json().catch(() => []) : [],
      ordersRes.ok ? ordersRes.json().catch(() => []) : [],
    ]);
    // Mutfak / temizlik personeli misafir rezervasyon ve tahsilat kayıtlarını görmesin (KVKK): yalnız işiyle ilgili satırlar.
    const roleNow = String(authData.role || '').toLowerCase();
    const roleFilter = roleNow === 'kitchen' ? /MUTFAK|KDS|SIPARIS/i
      : roleNow === 'housekeeping' ? /HOUSEKEEPING|ODA_BOSA_AL|ODA_MUSAIT/i
      : null;
    const visibleLogs = roleFilter && Array.isArray(staffLogs)
      ? staffLogs.filter((l) => roleFilter.test(String(l.action_type || '')))
      : staffLogs;
    // Push abonelik satırları cihaz anahtarı içerir: portala asla gönderme.
    const safeAutoLogs = Array.isArray(autoLogs) ? autoLogs.filter((a) => !/^push_/.test(String(a.job_name || ''))) : [];
    return res.status(200).json({ ok: true, staffLogs: visibleLogs, autoLogs: safeAutoLogs, tableResLogs, ledger, orders });
  }

  // 0b. Gece Bekçisi ayarları (kameralar.html) -> otel PC'sindeki cam-human-guard.mjs her dakika okur
  if (action === 'guard_settings') {
    const okRole = gate.ok && (gate.kind !== 'pin' || ['patron', 'developer'].includes(String(gate.role).toLowerCase()));
    if (!okRole) return res.status(401).json({ error: 'Unauthorized' });
    const b = req.body || {};
    const cams = (Array.isArray(b.cams) ? b.cams : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 16);
    const score = Math.min(0.9, Math.max(0.15, Number(b.score) || 0.35));
    const settings = { cams, score, active: b.active !== false, updated_at: new Date().toISOString() };
    await fetch(`${baseUrl}/rest/v1/automation_logs?job_name=eq.cam_guard_settings`, { method: 'DELETE', headers }).catch(() => {});
    await fetch(`${baseUrl}/rest/v1/automation_logs`, {
      method: 'POST', headers, body: JSON.stringify({ job_name: 'cam_guard_settings', status: 'active', details: settings }),
    });
    return res.status(200).json({ ok: true, settings });
  }

  // 1. Abonelik Kaydet (Yönetici / Yazılımcı cihazı)
  if (action === 'subscribe' && subscription?.endpoint) {
    // Yalnız doğrulanmış personel abone olabilir (aksi halde yabancı biri 'patron' bildirimlerini alırdı)
    if (!gate.ok) return res.status(401).json({ error: 'Unauthorized' });
    role = gate.kind === 'pin' && STAFF_ROLES.includes(gate.role) ? gate.role : (STAFF_ROLES.includes(String(reqRole)) ? String(reqRole) : 'patron');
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
  const wpMod = await import('web-push');
  const webpush = wpMod.default || wpMod;
  webpush.setVapidDetails('mailto:rezervasyon@modasuitehotel.com', VAPID_PUBLIC, VAPID_PRIVATE);

  // Doğrulanmamış (site/misafir) gönderimleri: kısa metin, bağlantı yok, sabit adres, saatlik üst sınır
  if (!gate.ok) {
    const since = new Date(Date.now() - 10 * 60000).toISOString();
    const recent = await fetch(`${baseUrl}/rest/v1/automation_logs?job_name=eq.push_public&created_at=gte.${since}&select=id`, { headers: { ...headers, Prefer: 'count=exact' } }).catch(() => null);
    const total = Number(String(recent?.headers?.get('content-range') || '').split('/')[1] || 0);
    if (total >= 20) return res.status(429).json({ ok: false, error: 'Too many notifications' });
    const clean = (v, n) => String(v || '').replace(/https?:\/\/\S+|www\.\S+/gi, '').replace(/[<>]/g, '').slice(0, n);
    title = clean(title, 80) || 'Moda Suite PMS';
    body = clean(body, 240);
    url = '/yonetim.html';
    tag = 'pub-' + clean(tag, 40);
    await fetch(`${baseUrl}/rest/v1/automation_logs`, { method: 'POST', headers, body: JSON.stringify({ job_name: 'push_public', status: 'sent', details: { title } }) }).catch(() => {});
  }
  const allowedRoles = (Array.isArray(targetRoles) ? targetRoles : []).map(String).filter((r) => STAFF_ROLES.includes(r));
  if (allowedRoles.length === 0) allowedRoles.push('patron', 'developer');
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
