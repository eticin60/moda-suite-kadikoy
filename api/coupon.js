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

  const normalizePhone10 = (raw = '') => {
    const d = String(raw || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
  };
  const maskPhone = (raw = '') => {
    const p = normalizePhone10(raw);
    if (p.length < 10) return '';
    return `0${p.slice(0, 3)} *** ** ${p.slice(-2)}`;
  };

  // GET ?code=... -> Kupon doğrula veya rezervasyon kodundan misafiri tanı
  if (req.method === 'GET') {
    const code = String(req.query?.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ ok: false, error: 'code required' });
    const rows = await fetch(
      `${baseUrl}/rest/v1/automation_logs?job_name=eq.guest_coupon&details->>code=eq.${encodeURIComponent(code)}&limit=1&select=id,status,details,created_at`,
      { headers }
    ).then((r) => r.json()).catch(() => []);
    const row = Array.isArray(rows) ? rows[0] : null;
    if (row) {
      const ownerPhone10 = normalizePhone10(row.details?.phone || '');
      const checkPhoneRaw = String(req.query?.phone || '').trim();
      const isLocked = Boolean(ownerPhone10) && row.details?.transferable !== true;
      if (isLocked && checkPhoneRaw) {
        const reqPhone10 = normalizePhone10(checkPhoneRaw);
        if (!reqPhone10 || reqPhone10 !== ownerPhone10) {
          return res.status(403).json({
            ok: false,
            error: `🔒 Bu VIP kupon sadece tanımlı telefon numarasına (${maskPhone(ownerPhone10)}) özeldir.`,
          });
        }
      }
      const expired = row.details?.expires_at && new Date(row.details.expires_at).getTime() < Date.now();
      const safeCoupon = {
        ...row.details,
        phone: undefined,
        email: undefined,
        id_number: undefined,
        phone_masked: ownerPhone10 ? maskPhone(ownerPhone10) : '',
        locked_to_guest: isLocked,
      };
      return res.status(200).json({
        ok: true,
        id: row.id,
        status: expired && row.status === 'active' ? 'expired' : row.status,
        coupon: safeCoupon,
      });
    }
    if (req.query?.lookupGuest === '1' && code !== 'YENI') {
      const resRows = await fetch(
        `${baseUrl}/rest/v1/reservations?reservation_code=eq.${encodeURIComponent(code)}&limit=1&select=id,reservation_code,room_id,check_in,check_out,rooms(room_number,name),reservation_guests(full_name,phone,email,id_number,is_primary_guest)`,
        { headers }
      ).then((r) => r.json()).catch(() => []);
      const resRow = Array.isArray(resRows) ? resRows[0] : null;
      if (resRow) {
        const gList = Array.isArray(resRow.reservation_guests) ? resRow.reservation_guests : [];
        const primary = gList.find((g) => g.is_primary_guest) || gList[0] || {};
        return res.status(200).json({
          ok: true,
          status: 'guest_found',
          guest: {
            fullName: primary.full_name || '',
            phone: primary.phone || '',
            email: primary.email || '',
            idNumber: primary.id_number || '',
            roomNumber: resRow.rooms?.room_number || resRow.room_id || '',
            roomName: resRow.rooms?.name || '',
            partySize: Math.max(1, gList.length || 2),
            reservationCode: resRow.reservation_code,
          },
        });
      }
    }
    return res.status(404).json({ ok: false, error: 'Kupon bulunamadı' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};
  const action = body.action || 'claim';

  // Kupon Kullan (Resepsiyon / Mutfak / Web Rezervasyon)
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
      return res.status(400).json({ ok: false, error: 'Kuponun geçerlilik süresi dolmuş!' });
    }
    const ownerPhone10 = normalizePhone10(row.details?.phone || '');
    const isLocked = Boolean(ownerPhone10) && row.details?.transferable !== true;
    if (isLocked && body.staff_override !== true) {
      const reqPhone10 = normalizePhone10(body.phone || '');
      if (!reqPhone10 || reqPhone10 !== ownerPhone10) {
        return res.status(403).json({
          ok: false,
          error: `🔒 Bu kupon sadece tanımlı telefon numarasına (${maskPhone(ownerPhone10)}) özeldir.`,
        });
      }
    }
    const redeemedAtIso = new Date().toISOString();
    await fetch(`${baseUrl}/rest/v1/automation_logs?id=eq.${row.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        status: 'redeemed',
        details: { ...row.details, redeemed_at: redeemedAtIso, redeemed_by: staffName },
      }),
    });
    await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        staff_name: staffName,
        action_type: 'KUPON_KULLANILDI',
        target_ref: code,
        details: `${row.details?.guest_name || 'Misafir'} — ${row.details?.reward_title || ''}`,
      }),
    }).catch(() => {});
    return res.status(200).json({ ok: true, status: 'redeemed', redeemed_at: redeemedAtIso, redeemed_by: staffName });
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
    ocrVerifiedSteps = {},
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

  let googleApiVerified = false;
  if (didGoogleReview && process.env.GOOGLE_PLACES_API_KEY && googleReviewerName.trim()) {
    const targetRev = googleReviewerName.trim().toLowerCase();
    try {
      // Places API (New) — Yerler API'si (Yeni)
      const v1Res = await fetch(
        `https://places.googleapis.com/v1/places/ChIJF86CM164yhQRgbvcN5BD8tY?fields=reviews&key=${encodeURIComponent(process.env.GOOGLE_PLACES_API_KEY)}`
      ).then((r) => r.json()).catch(() => null);
      const v1Reviews = v1Res?.reviews || [];
      googleApiVerified = v1Reviews.some(
        (rv) => Number(rv.rating || 0) >= 5 && String(rv.authorAttribution?.displayName || '').toLowerCase().includes(targetRev)
      );
      if (!googleApiVerified) {
        // Legacy Places API fallback
        const pRes = await fetch(
          `https://maps.googleapis.com/maps/api/place/details/json?place_id=ChIJF86CM164yhQRgbvcN5BD8tY&fields=reviews&key=${encodeURIComponent(process.env.GOOGLE_PLACES_API_KEY)}`
        ).then((r) => r.json()).catch(() => null);
        const revList = pRes?.result?.reviews || [];
        googleApiVerified = revList.some(
          (rv) => Number(rv.rating || 0) >= 5 && String(rv.author_name || '').toLowerCase().includes(targetRev)
        );
      }
    } catch {}
  }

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
    google_api_verified: googleApiVerified,
    did_instagram: Boolean(didInstagram),
    instagram_handle: instagramHandle.trim(),
    did_insta_story: Boolean(didInstaStory),
    did_tiktok: Boolean(didTiktok),
    tiktok_handle: tiktokHandle.trim(),
    ocr_verified_steps: ocrVerifiedSteps && typeof ocrVerifiedSteps === 'object' ? ocrVerifiedSteps : {},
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

  // Misafirin e-posta adresi varsa siteyle birebir uyumlu VIP QR Hediye Kartı mailini otomatik gönder
  if (details.email && process.env.RESEND_API_KEY) {
    const rewardUrl = `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(code)}`;
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&color=0c1427&bgcolor=ffffff&data=${encodeURIComponent(rewardUrl)}`;
    const emailHtml = `<!doctype html><html lang="tr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head><body style="margin:0;padding:0;background-color:#0c1427;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f5f5f4;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0c1427" style="background-color:#0c1427;background-image:linear-gradient(180deg,rgba(12,20,39,0.52) 0%,rgba(12,20,39,0.72) 100%),url('https://www.modasuitehotel.com/assets/69258.jpg');background-size:cover;background-position:center;padding:24px 10px;"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;width:100%;background-color:rgba(12,20,39,0.58);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,0.28);border-radius:26px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.55);"><tr><td style="padding:0;background-color:#132140;"><img src="https://www.modasuitehotel.com/assets/69258.jpg" alt="Kadıköy Moda Suite" width="580" style="width:100%;max-width:580px;height:120px;object-fit:cover;display:block;opacity:0.85;" /></td></tr><tr><td style="padding:20px 20px 16px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.16);"><div style="display:inline-block;background-color:rgba(255,255,255,0.12);border:1px solid rgba(251,191,36,0.65);border-radius:999px;padding:5px 15px;font-size:10px;letter-spacing:2px;color:#fcd34d;font-weight:700;text-transform:uppercase;">✨ KADIKÖY MODA SUITE &amp; ARKA BAHÇE</div><div style="margin-top:14px;"><img src="https://www.modasuitehotel.com/og-preview.jpg" alt="Kadıköy Moda Suite" width="84" height="84" style="border-radius:20px;border:2px solid #fbbf24;object-fit:cover;display:inline-block;" /></div><h1 style="margin:12px 0 8px;font-size:24px;line-height:1.25;color:#ffffff;font-family:Georgia,serif;">Sayın ${details.guest_name}, VIP Kartınız Hazır</h1><p style="margin:0;font-size:13px;color:#e7e5e4;line-height:1.6;">Bir sonraki direkt konaklamanızda ve Arka Bahçe’de geçerli kişisel QR Hediye Kartınız hazırlanmıştır.</p></td></tr><tr><td style="padding:18px 18px 20px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:rgba(255,255,255,0.07);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,0.28);border-radius:22px;"><tr><td style="padding:22px 16px;text-align:center;"><div style="display:inline-block;background-color:#ffffff;padding:10px;border-radius:16px;border:2px solid #fbbf24;"><img src="${qrImgUrl}" alt="${code}" width="166" height="166" style="display:block;border-radius:8px;" /></div><div style="margin-top:14px;font-size:10px;color:#d6d3d1;letter-spacing:2px;">KİŞİSEL VIP KUPON KODUNUZ</div><div style="margin-top:4px;font-size:23px;font-weight:800;color:#fcd34d;font-family:monospace;">${code}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;background-color:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.5);border-radius:12px;"><tr><td style="padding:11px 12px;color:#a7f3d0;font-size:12px;font-weight:700;text-align:center;">✓ ${rewardTitle}</td></tr></table></td></tr></table></td></tr><tr><td style="padding:0 18px 24px;text-align:center;"><a href="https://www.modasuitehotel.com/" style="display:block;max-width:300px;margin:0 auto 10px;background-color:#fbbf24;color:#091020;font-weight:800;font-size:14px;text-decoration:none;padding:14px 18px;border-radius:14px;">🏨 %5 İndirimli Rezervasyon Yap →</a><a href="${rewardUrl}" style="display:block;max-width:300px;margin:0 auto;background-color:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.3);color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;padding:12px 18px;border-radius:14px;">🎁 Dijital Kartı Aç</a></td></tr><tr><td style="background-color:rgba(8,14,28,0.68);padding:22px 18px;border-top:1px solid rgba(255,255,255,0.16);text-align:center;font-size:12px;color:#d6d3d1;line-height:1.7;"><div style="color:#fcd34d;font-family:Georgia,serif;font-weight:700;font-size:14px;">Kadıköy Moda Suite Hotel &amp; Arka Bahçe</div><div>📍 Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul</div><div>🌐 www.modasuitehotel.com • ✉️ iletisim@modasuitehotel.com</div></td></tr></table></td></tr></table></body></html>`;
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Moda Suite Hotel <rezervasyon@modasuitehotel.com>',
        reply_to: 'iletisim@modasuitehotel.com',
        to: [details.email],
        subject: `✨ Kadıköy Moda Suite | VIP Hediye Kartınız (${code})`,
        html: emailHtml,
      }),
    }).catch(() => {});
  }

  return res.status(200).json({ ok: true, coupon: details });
}
