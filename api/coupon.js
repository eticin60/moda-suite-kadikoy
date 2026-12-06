// Kadıköy Moda Suit Hotel — Benzersiz QR Hediye Kartı & Kupon API (0 TL • Supabase automation_logs)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!baseUrl || !secret) return res.status(500).json({ error: 'Missing Supabase env' });
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  // GET ?code=... -> Kupon doğrula
  if (req.method === 'GET') {
    const code = String(req.query?.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ ok: false, error: 'code required' });
    const rows = await fetch(
      `${baseUrl}/rest/v1/automation_logs?job_name=eq.guest_coupon&details->>code=eq.${encodeURIComponent(code)}&limit=1&select=id,status,details,created_at`,
      { headers }
    ).then((r) => r.json()).catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return res.status(404).json({ ok: false, error: 'Kupon bulunamadı' });
    const expired = row.details?.expires_at && new Date(row.details.expires_at).getTime() < Date.now();
    return res.status(200).json({
      ok: true,
      id: row.id,
      status: expired && row.status === 'active' ? 'expired' : row.status,
      coupon: row.details,
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};
  const action = body.action || 'claim';

  // Kupon Kullan (Resepsiyon / Mutfak)
  if (action === 'redeem') {
    const code = String(body.code || '').trim().toUpperCase();
    const staffName = String(body.staff_name || 'Personel').slice(0, 60);
    const rows = await fetch(
      `${baseUrl}/rest/v1/automation_logs?job_name=eq.guest_coupon&details->>code=eq.${encodeURIComponent(code)}&limit=1&select=id,status,details`,
      { headers }
    ).then((r) => r.json()).catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return res.status(404).json({ ok: false, error: 'Kupon bulunamadı' });
    if (row.status === 'redeemed') return res.status(400).json({ ok: false, error: 'Bu kupon daha önce kullanılmış!' });
    if (row.details?.expires_at && new Date(row.details.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ ok: false, error: 'Kuponun 7 günlük geçerlilik süresi dolmuş!' });
    }
    await fetch(`${baseUrl}/rest/v1/automation_logs?id=eq.${row.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        status: 'redeemed',
        details: { ...row.details, redeemed_at: new Date().toISOString(), redeemed_by: staffName },
      }),
    });
    return res.status(200).json({ ok: true, status: 'redeemed' });
  }

  // Yeni Hediye Kartı / Kupon Oluştur
  const {
    guestName = '',
    email = '',
    phone = '',
    partySize = 2,
    didGoogleReview = false,
    googleReviewerName = '',
    didInstagram = false,
    instagramHandle = '',
    didTiktok = false,
    tiktokHandle = '',
  } = body;

  if (!guestName.trim() || (!didGoogleReview && !didInstagram && !didTiktok)) {
    return res.status(400).json({ ok: false, error: 'Ad Soyad ve en az bir doğrulama adımı gerekli.' });
  }

  // Ödül hesaplama matrisi
  const isCouple = Number(partySize || 1) >= 2;
  const drinkText = isCouple ? 'Çift Kişilik Çay veya Kahve İkramı' : 'Tek Kişilik Çay veya Kahve İkramı';
  const parts = [];
  if (didGoogleReview) parts.push('%5 Direkt Konaklama İndirimi');
  if (didInstagram || didTiktok) parts.push(`Tekrar Konaklamada ${drinkText}`);
  const rewardTitle = parts.join(' + ');

  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const code = `MS-VIP-${rand}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 86400000);

  const details = {
    code,
    guest_name: guestName.trim(),
    email: email.trim(),
    phone: phone.trim(),
    party_size: Number(partySize || 1),
    did_google_review: Boolean(didGoogleReview),
    google_reviewer_name: googleReviewerName.trim(),
    did_instagram: Boolean(didInstagram),
    instagram_handle: instagramHandle.trim(),
    did_tiktok: Boolean(didTiktok),
    tiktok_handle: tiktokHandle.trim(),
    reward_title: rewardTitle,
    discount_pct: didGoogleReview ? 5 : 0,
    free_drink: didInstagram || didTiktok ? drinkText : '',
    issued_at: now.toISOString(),
    expires_at: expires.toISOString(),
  };

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ job_name: 'guest_coupon', status: 'active', details }),
  });

  return res.status(200).json({ ok: true, coupon: details });
}
