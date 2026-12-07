export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const baseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !secret) return res.status(500).json({ error: 'Missing Supabase env' });

  const { staff_code = '', pin_code = '' } = req.body || {};
  if (!staff_code || !pin_code) return res.status(401).json({ error: 'Missing credentials' });

  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };
  const authRes = await fetch(`${baseUrl}/rest/v1/rpc/staff_pin_login`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_staff_code: String(staff_code), p_pin_code: String(pin_code) }),
  });
  const authData = await authRes.json().catch(() => null);
  if (!authRes.ok || !authData?.id) return res.status(401).json({ error: 'Unauthorized' });

  const [staffRes, autoRes, tableRes] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/staff_action_logs?select=*&order=created_at.desc&limit=60`, { headers }),
    fetch(`${baseUrl}/rest/v1/automation_logs?select=*&order=created_at.desc&limit=80`, { headers }),
    fetch(`${baseUrl}/rest/v1/table_reservations?select=*&order=created_at.desc&limit=25`, { headers }),
  ]);

  const [staffLogs, autoLogs, tableResLogs] = await Promise.all([
    staffRes.ok ? staffRes.json().catch(() => []) : [],
    autoRes.ok ? autoRes.json().catch(() => []) : [],
    tableRes.ok ? tableRes.json().catch(() => []) : [],
  ]);

  return res.status(200).json({ ok: true, staffLogs, autoLogs, tableResLogs });
}
