// Ana Site Çerez & Müşteri Davranış Analitiği (0 TL • PII içermez)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!baseUrl || !secret) return res.status(200).json({ ok: false });

  const { event = 'page_view', meta = {}, lang = 'tr', device = 'unknown', referrer = '' } = req.body || {};
  try {
    await fetch(`${baseUrl}/rest/v1/automation_logs`, {
      method: 'POST',
      headers: {
        apikey: secret,
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        job_name: 'site_analytics',
        status: String(event).slice(0, 60),
        details: {
          event: String(event).slice(0, 60),
          lang,
          device,
          referrer: String(referrer || '').slice(0, 180),
          meta,
          at: new Date().toISOString(),
        },
      }),
    });
  } catch {}
  return res.status(200).json({ ok: true });
}
