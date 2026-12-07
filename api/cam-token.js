// Sadece giriş yapmış Yönetici (Patron) veya Yazılım (Developer) kullanıcılarına kamera tünel anahtarını verir
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const pubKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const camKey = process.env.CAM_ACCESS_KEY;
  if (!baseUrl || !pubKey || !camKey) {
    return res.status(500).json({ ok: false, error: 'Server config missing' });
  }

  const body = req.body || {};
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // 1) Supabase Admin JWT doğrulama
  if (bearer) {
    const uRes = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: { apikey: pubKey, Authorization: `Bearer ${bearer}` },
    }).catch(() => null);
    if (uRes?.ok) {
      const user = await uRes.json().catch(() => null);
      if (user?.id) return res.status(200).json({ ok: true, key: camKey });
    }
  }

  // 2) Personel ID + PIN doğrulama (yalnızca patron & developer rolleri!)
  const staffCode = String(body.staffCode || '').trim();
  const staffPin = String(body.staffPin || '').trim();
  if (staffCode && staffPin) {
    const rpcRes = await fetch(`${baseUrl}/rest/v1/rpc/staff_pin_login`, {
      method: 'POST',
      headers: { apikey: pubKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_staff_code: staffCode, p_pin_code: staffPin, p_expected_role: null }),
    }).catch(() => null);
    if (rpcRes?.ok) {
      const staff = await rpcRes.json().catch(() => null);
      const role = String(staff?.role || '').toLowerCase();
      if (role === 'patron' || role === 'developer') {
        return res.status(200).json({ ok: true, key: camKey });
      }
      return res.status(403).json({ ok: false, error: 'Kamera erişimi yalnızca Yönetici ve Yazılım içindir.' });
    }
  }

  return res.status(401).json({ ok: false, error: 'Yetkisiz erişim' });
}
