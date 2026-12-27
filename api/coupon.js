import { verifyStaff } from './_lib/auth.js';
// Kadıköy Moda Suite Hotel — Benzersiz QR Hediye Kartı & Kupon API (0 TL • Supabase automation_logs)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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

  // KVKK: bu uç nokta herkese açık. Dışarıya yalnız kartta görünen alanlar döner; kimlik no, telefon, e-posta,
  // doğum tarihi, uyruk ve konaklama bilgisi ASLA dönmez.
  const publicCoupon = (d = {}) => {
    const p10 = normalizePhone10(d.phone || '');
    return {
      code: d.code, guest_name: d.guest_name, party_size: d.party_size, reward_title: d.reward_title,
      discount_pct: d.discount_pct, free_drink: d.free_drink, issued_at: d.issued_at, expires_at: d.expires_at,
      redeemed_at: d.redeemed_at, redeemed_by: d.redeemed_by, custom_gift_note: d.custom_gift_note,
      did_instagram: d.did_instagram, did_insta_story: d.did_insta_story, did_tiktok: d.did_tiktok,
      did_google_review: d.did_google_review,
      phone_masked: p10.length >= 10 ? maskPhone(p10) : '', locked_to_guest: Boolean(p10) && d.transferable !== true,
    };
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
      return res.status(200).json({
        ok: true,
        id: row.id,
        status: expired && row.status === 'active' ? 'expired' : row.status,
        coupon: publicCoupon(row.details),
      });
    }
    // Rezervasyon kodundan misafir bilgisi döndürme KALDIRILDI (kod tahmin edilip kişisel veri çekilebiliyordu).
    return res.status(404).json({ ok: false, error: 'Kupon bulunamadı' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};
  const action = body.action || 'claim';
  const gate = await verifyStaff(req, body);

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
    if (isLocked && !(gate.ok && body.staff_override === true)) {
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
    didInstagram = false,
    instagramHandle = '',
    didInstaStory = false,
    didTiktok = false,
    tiktokHandle = '',
    ocrVerifiedSteps = {},
    customGiftNote = '',
    validityDays = 7,
  } = body;

  // Google kuralı: yorum karşılığında ödül verilemez. Hediye kartı konaklayan herkese koşulsuzdur;
  // Google yorumu hiçbir ödüle bağlanmaz (eski sayfadan gelen didGoogleReview yok sayılır).
  if (!gate.ok) {
    // Herkese açık istek: saatlik sınır (toplu kart üretme ve başkasına e-posta yağdırma önlenir)
    const since = new Date(Date.now() - 3600000).toISOString();
    const recent = await fetch(`${baseUrl}/rest/v1/automation_logs?job_name=eq.guest_coupon&created_at=gte.${since}&select=details`, { headers })
      .then((r) => r.json()).catch(() => []);
    const list = Array.isArray(recent) ? recent : [];
    const tel = normalizePhone10(phone);
    const mail = String(email || '').trim().toLowerCase();
    const same = list.filter((x) => (tel.length >= 10 && normalizePhone10(x.details?.phone) === tel) || (mail && String(x.details?.email || '').toLowerCase() === mail)).length;
    if (list.length >= 30 || same >= 2) return res.status(429).json({ ok: false, error: 'Çok fazla istek. Lütfen daha sonra tekrar deneyin veya resepsiyona yazın.' });
  }
  if (!String(guestName).trim()) {
    return res.status(400).json({ ok: false, error: 'Lütfen Ad Soyad girin.' });
  }

  // Eski konaklama & kimlik kayıtlarından gerçek kişiyi otomatik eşleştir
  const normDigits10 = (v = '') => String(v || '').replace(/\D/g, '').slice(-10);
  const normDoc = (v = '') => String(v || '').trim().toUpperCase();
  const normName = (v = '') => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let matchedGuest = null;
  if (gate.ok) try { // yalnız doğrulanmış personel için: misafir kaydıyla otomatik eşleştirme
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
  const parts = [`Sonraki Direkt Konaklamada %5 İndirim + ${drinkText}`];
  if (didInstagram || didTiktok) parts.push('Takip Hediyesi: Anında Türk Kahvesi / Çay İkramı');
  if (didInstaStory) parts.push('Story (@modasuitehotel) Hediyesi: Anında Soğuk/Sıcak İçecek İkramı');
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
    did_google_review: false, // yorum ödüle bağlanmaz (Google kuralı)
    did_instagram: Boolean(didInstagram),
    instagram_handle: instagramHandle.trim(),
    did_insta_story: Boolean(didInstaStory),
    did_tiktok: Boolean(didTiktok),
    tiktok_handle: tiktokHandle.trim(),
    ocr_verified_steps: ocrVerifiedSteps && typeof ocrVerifiedSteps === 'object' ? ocrVerifiedSteps : {},
    custom_gift_note: customGiftNote.trim(),
    reward_title: rewardTitle,
    discount_pct: 5, // konaklayan herkese koşulsuz
    free_drink: drinkText,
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

  return res.status(200).json({ ok: true, coupon: gate.ok ? details : publicCoupon(details) });
}
