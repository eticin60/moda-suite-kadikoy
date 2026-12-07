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

  const { action = 'send', subscription, role = 'patron', targetRoles = ['patron', 'developer'], title = 'Moda Suite PMS', body = '', url = '/yonetim.html', tag = 'modasuite', staff_code = '', pin_code = '' } = req.body || {};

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
      fetch(`${baseUrl}/rest/v1/automation_logs?select=*&order=created_at.desc&limit=80`, { headers }),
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
    return res.status(200).json({ ok: true, staffLogs, autoLogs, tableResLogs, ledger, orders });
  }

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
  const wpMod = await import('web-push');
  const webpush = wpMod.default || wpMod;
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
