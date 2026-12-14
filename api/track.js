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

  const {
    event = 'page_view',
    meta = {},
    lang = 'tr',
    device = 'unknown',
    os = '',
    browser = '',
    screen = '',
    tz = '',
    source = 'Direkt',
    referrer = '',
    utm = {},
    visitor_id = '',
    session_id = '',
    is_returning = false,
    consent = 'pending',
  } = req.body || {};

  const country = req.headers['x-vercel-ip-country'] || '';
  const anon = consent !== 'all';
  const cityRaw = anon ? '' : decodeURIComponent(String(req.headers['x-vercel-ip-city'] || '')).replace(/\+/g, ' ');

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
          consent,
          visitor_id: String(visitor_id || '').slice(0, 48),
          session_id: String(session_id || '').slice(0, 48),
          is_returning: Boolean(is_returning),
          device,
          os: String(os || '').slice(0, 24),
          browser: String(browser || '').slice(0, 32),
          screen: String(screen || '').slice(0, 24),
          tz: String(tz || '').slice(0, 48),
          source: String(source || 'Direkt').slice(0, 48),
          city: String(cityRaw || '').slice(0, 48),
          country: String(country || '').slice(0, 12),
          referrer: String(referrer || '').slice(0, 180),
          utm: utm && typeof utm === 'object' ? utm : {},
          meta,
          at: new Date().toISOString(),
        },
      }),
    });
  } catch {}
  return res.status(200).json({ ok: true });
}
