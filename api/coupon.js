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
    idNumber = '',
    partySize = 2,
    didGoogleReview = false,
    googleReviewerName = '',
    didInstagram = false,
    instagramHandle = '',
    didInstaStory = false,
    didTiktok = false,
    tiktokHandle = '',
    customGiftNote = '',
    validityDays = 7,
  } = body;

  if (!guestName.trim() || (!didGoogleReview && !didInstagram && !didInstaStory && !didTiktok && !customGiftNote.trim())) {
    return res.status(400).json({ ok: false, error: 'Ad Soyad ve en az bir doğrulama adımı veya hediye tanımı gerekli.' });
  }

  // Eski konaklama & kimlik kayıtlarından gerçek kişiyi otomatik eşleştir
  const normDigits10 = (v = '') => String(v || '').replace(/\D/g, '').slice(-10);
  const normDoc = (v = '') => String(v || '').trim().toUpperCase();
  const normName = (v = '') => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let matchedGuest = null;
  try {
    const allGuests = await fetch(
      `${baseUrl}/rest/v1/reservation_guests?select=id,full_name,phone,email,id_number,id_type,nationality,birth_date,gender,reservation_id,reservations(reservation_code,check_in,check_out,room_id,rooms(room_number))&order=id.desc&limit=500`,
      { headers }
    ).then((r) => r.json()).catch(() => []);
    if (Array.isArray(allGuests)) {
      const targetDoc = normDoc(idNumber);
      const targetTel = normDigits10(phone);
      const targetEmail = String(email || '').trim().toLowerCase();
      const targetName = normName(guestName);
      matchedGuest =
        (targetDoc && allGuests.find((g) => normDoc(g.id_number) === targetDoc)) ||
        (targetTel.length >= 10 && allGuests.find((g) => normDigits10(g.phone) === targetTel)) ||
        (targetEmail && allGuests.find((g) => String(g.email || '').trim().toLowerCase() === targetEmail)) ||
        (targetName && allGuests.find((g) => normName(g.full_name) === targetName)) ||
        null;
    }
  } catch {}

  // Ödül hesaplama matrisi (mevcut konaklama ödemesini bozmadan: anında içecek ikramı + sonraki direkt konaklamada %5 indirim)
  const isCouple = Number(partySize || 1) >= 2;
  const drinkText = isCouple ? 'Çift Kişilik Çay veya Kahve İkramı' : 'Tek Kişilik Çay veya Kahve İkramı';
  const parts = [];
  if (didGoogleReview) parts.push('Anında Türk Kahvesi / Çay İkramı + Sonraki Direkt Konaklamada %5 İndirim');
  if (didInstagram || didTiktok) parts.push(`Anında veya Sonraki Gelişte ${drinkText}`);
  if (didInstaStory) parts.push('Story (@moda.suit34) Hediyesi: Anında Soğuk/Sıcak İçecek İkramı');
  if (customGiftNote.trim()) parts.push(customGiftNote.trim());
  const rewardTitle = parts.join(' + ');

  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  const code = `MS-VIP-${rand}`;
  const now = new Date();
  const days = Math.max(1, Math.min(365, Number(validityDays || 7)));
  const expires = new Date(now.getTime() + days * 86400000);

  const details = {
    code,
    guest_name: (matchedGuest?.full_name || guestName).trim(),
    email: (email || matchedGuest?.email || '').trim(),
    phone: (phone || matchedGuest?.phone || '').trim(),
    id_number: (idNumber || matchedGuest?.id_number || '').trim(),
    id_type: matchedGuest?.id_type || '',
    nationality: matchedGuest?.nationality || '',
    birth_date: matchedGuest?.birth_date || '',
    gender: matchedGuest?.gender || '',
    matched_guest_id: matchedGuest?.id || null,
    last_reservation_code: matchedGuest?.reservations?.reservation_code || '',
    last_room_number: matchedGuest?.reservations?.rooms?.room_number || '',
    last_stay_dates: matchedGuest?.reservations?.check_in ? `${matchedGuest.reservations.check_in} → ${matchedGuest.reservations.check_out || ''}` : '',
    party_size: Number(partySize || 1),
    did_google_review: Boolean(didGoogleReview),
    google_reviewer_name: googleReviewerName.trim(),
    did_instagram: Boolean(didInstagram),
    instagram_handle: instagramHandle.trim(),
    did_insta_story: Boolean(didInstaStory),
    did_tiktok: Boolean(didTiktok),
    tiktok_handle: tiktokHandle.trim(),
    custom_gift_note: customGiftNote.trim(),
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
