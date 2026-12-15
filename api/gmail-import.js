// Airbnb / Expedia / Booking.com / Hotels.com onay e-postalarını ayrıştırıp Supabase'e işler
function parseOtaEmail(subject = '', body = '') {
  const full = `${subject}\n${body}`;
  const lower = full.toLowerCase();

  let channel = 'direct';
  let payment_collector = 'hotel_cash';
  if (lower.includes('airbnb')) {
    channel = 'airbnb';
    payment_collector = 'airbnb_payout';
  } else if (lower.includes('expedia') || lower.includes('hotels.com')) {
    channel = 'expedia';
    payment_collector = 'expedia_payout';
  } else if (lower.includes('booking.com')) {
    channel = 'booking';
    payment_collector = 'booking_payout';
  }

  // Tarihler (YYYY-MM-DD veya DD.MM.YYYY / DD/MM/YYYY)
  const isoDates = [...full.matchAll(/\b(202\d-\d{2}-\d{2})\b/g)].map((m) => m[1]);
  const trDates = [...full.matchAll(/\b(\d{2})[./](\d{2})[./](202\d)\b/g)].map((m) => `${m[3]}-${m[2]}-${m[1]}`);
  const dates = isoDates.length >= 2 ? isoDates : trDates;
  const check_in = dates[0] || null;
  const check_out = dates[1] || null;

  // Oda numarası (Oda 6, Suite 7, Room 10 vb.)
  const roomMatch = full.match(/\b(?:oda|suite|suit|room)\s*#?\s*(10|[1-9])\b/i);
  const room_id = roomMatch ? Number(roomMatch[1]) : null;

  // Tutar (₺, TL, EUR, €, USD, $)
  let currency = 'TRY';
  if (/€|\bEUR\b/i.test(full)) currency = 'EUR';
  else if (/\$|\bUSD\b/i.test(full)) currency = 'USD';

  const payoutMatch = full.match(/(?:net\s*kazanç|payout|you\s*earn|alacağınız|ödenen)[^\d]{0,20}(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?|\d{3,6})/i);
  const anyAmountMatch = full.match(/(?:₺|€|\$|TL|TRY|EUR|USD)\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?)/i);
  const rawAmt = (payoutMatch?.[1] || anyAmountMatch?.[1] || '0').replace(/\.(?=\d{3})/g, '').replace(',', '.');
  const amount = Number(rawAmt) || 0;
  // Airbnb/OTA "ödeme gönderdik / sent you a payout" mailleri: tutar NET (elimize geçen) tutardır, satış fiyatı değil.
  const is_payout = /ödeme\s*gönderdik|ödemeniz\s*gönderil|sent\s*you\s*a\s*payout|payout\s*(?:of|was\s*sent|sent)|net\s*kazanç|you\s*earn/i.test(full);

  // Onay kodu (Airbnb HM... veya Expedia/Booking numarası)
  const confMatch = full.match(/\b(HM[A-Z0-9]{7,10})\b/) || full.match(/(?:rezervasyon\s*(?:kodu|no)|confirmation|itinerary)\s*[#:\s-]*(\d{8,12})/i);
  const confirmation_code = confMatch ? confMatch[1] : '';

  // Misafir adı
  const guestMatch = full.match(/(?:misafir|guest|konuk|rezervasyon\s*sahibi)\s*[:\-]\s*([A-ZÇĞİÖŞÜa-zçğıöşü\s]{3,45})/i);
  const guest_name = guestMatch ? guestMatch[1].trim() : '';

  // Olay tipi: İptal, Tarih Değişikliği veya Onay
  let event_type = 'confirmed';
  if (/\b(iptal|cancelled|canceled|cancellation|rezervasyonunuz iptal|was canceled|has been cancelled)\b/i.test(full)) {
    event_type = 'cancelled';
  } else if (/\b(değişiklik|güncellendi|tarih değişikliği|modified|alteration|date change|amended|updated reservation|reservation change)\b/i.test(full)) {
    event_type = 'modified';
  }

  return { channel, payment_collector, event_type, check_in, check_out, room_id, currency, amount, guest_name, confirmation_code, is_payout };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = req.headers.authorization || '';
  if (process.env.CRONJOB_SECRET && auth !== `Bearer ${process.env.CRONJOB_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subject = '', body = '', messageId = '' } = req.body || {};
  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret, Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };

  const parsed = parseOtaEmail(subject, body);
  let resAction = 'logged_only';

  if (baseUrl && secret && (parsed.confirmation_code || (parsed.room_id && parsed.check_in && parsed.check_out && parsed.check_out > parsed.check_in))) {
    // Mevcut iCal rezervasyonu varsa (onay kodu veya oda+tarih ile) güncelle, yoksa yeni oluştur
    let existing = [];
    if (parsed.confirmation_code) {
      const byCodeResp = await fetch(
        `${baseUrl}/rest/v1/reservations?or=(reservation_code.ilike.*${parsed.confirmation_code}*,notes.ilike.*${parsed.confirmation_code}*)&status=neq.cancelled&select=id,reservation_code,notes,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      existing = await byCodeResp.json().catch(() => []);
    }
    if ((!Array.isArray(existing) || existing.length === 0) && parsed.room_id && parsed.check_in && parsed.check_out) {
      const existingResp = await fetch(
        `${baseUrl}/rest/v1/reservations?room_id=eq.${parsed.room_id}&check_in=eq.${parsed.check_in}&check_out=eq.${parsed.check_out}&status=neq.cancelled&select=id,reservation_code,notes,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      existing = await existingResp.json().catch(() => []);
    }
    if (Array.isArray(existing) && existing.length > 0) {
      const ex = existing[0];
      // Notlar ASLA ezilmez: yeni bilgi mevcut notun sonuna eklenir (oda siparişleri, ekstralar korunur).
      const appendNote = (add) => {
        const prev = String(ex.notes || '').trim();
        if (prev.includes(add)) return prev;
        return `${prev}${prev ? ' • ' : ''}${add}`.slice(0, 2000);
      };
      // Tutarlar: satış fiyatı (guest_paid_total) sadece boşsa doldurulur; payout mailinde gelen tutar NET'tir.
      const gross = Number(ex.guest_paid_total || 0);
      const amountPatch = {};
      if (parsed.amount > 0) {
        if (parsed.is_payout) {
          amountPatch.net_payout_to_hotel = parsed.amount;
          if (gross > 0) amountPatch.platform_commission = Math.max(0, Math.round((gross - parsed.amount) * 100) / 100);
          else { amountPatch.guest_paid_total = parsed.amount; amountPatch.paid_amount = parsed.amount; }
        } else if (gross <= 0) {
          amountPatch.guest_paid_total = parsed.amount;
          amountPatch.paid_amount = parsed.amount;
        }
      }
      if (parsed.event_type === 'cancelled') {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            status: 'cancelled',
            notes: appendNote(`[GMAIL OTO-İPTAL] ${parsed.guest_name || subject}`.slice(0, 220)),
          }),
        });
        await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action_type: 'OTA_OTO_IPTAL',
            target: existing[0].reservation_code || parsed.confirmation_code,
            details: `Gmail oto-algılama ile iptal edildi: ${subject}`.slice(0, 220),
            staff_name: 'Gmail Oto-Sync',
          }),
        }).catch(() => {});
        resAction = 'auto_cancelled';
      } else if (parsed.event_type === 'modified' && parsed.check_in && parsed.check_out && parsed.check_out > parsed.check_in) {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            check_in: parsed.check_in,
            check_out: parsed.check_out,
            ...amountPatch,
            notes: appendNote(`[GMAIL OTO-TARİH GÜNCELLEME] ${parsed.check_in} → ${parsed.check_out} • ${parsed.guest_name || subject}`.slice(0, 220)),
          }),
        });
        await fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action_type: 'OTA_OTO_DEGISIKLIK',
            target: existing[0].reservation_code || parsed.confirmation_code,
            details: `Yeni tarih: ${parsed.check_in} → ${parsed.check_out} • ${subject}`.slice(0, 220),
            staff_name: 'Gmail Oto-Sync',
          }),
        }).catch(() => {});
        resAction = 'auto_modified';
      } else {
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${existing[0].id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            channel: parsed.channel,
            currency: parsed.currency,
            ...amountPatch,
            payment_collector: parsed.payment_collector,
            notes: appendNote(
              parsed.is_payout && parsed.amount > 0
                ? `💸 ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} ödemesi geldi: ${parsed.amount} ${parsed.currency} (net)`
                : `Gmail Oto-Aktarım: ${parsed.guest_name || subject}`.slice(0, 220)
            ),
          }),
        });
        if (parsed.guest_name && !parsed.is_payout) {
          await fetch(`${baseUrl}/rest/v1/reservation_guests`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              reservation_id: existing[0].id,
              is_primary_guest: true,
              first_name: parsed.guest_name.split(' ')[0],
              last_name: parsed.guest_name.split(' ').slice(1).join(' ') || null,
              full_name: parsed.guest_name,
            }),
          });
        }
        resAction = 'enriched_existing';
      }
    } else if (parsed.event_type !== 'cancelled') {
      const code = `MAIL-${parsed.room_id}-${parsed.check_in.replace(/-/g, '')}`;
      const insResp = await fetch(`${baseUrl}/rest/v1/reservations`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({
          reservation_code: code,
          room_id: parsed.room_id,
          check_in: parsed.check_in,
          check_out: parsed.check_out,
          channel: parsed.channel,
          currency: parsed.currency,
          guest_paid_total: parsed.amount,
          net_payout_to_hotel: parsed.amount,
          paid_amount: parsed.amount,
          payment_status: parsed.amount > 0 ? 'paid' : 'unpaid',
          payment_collector: parsed.payment_collector,
          external_uid: messageId ? `gmail-${messageId}` : null,
          notes: `Gmail Oto-Aktarım: ${parsed.guest_name || subject}`.slice(0, 220),
        }),
      });
      const created = await insResp.json();
      if (Array.isArray(created) && created[0]?.id && parsed.guest_name) {
        await fetch(`${baseUrl}/rest/v1/reservation_guests`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            reservation_id: created[0].id,
            is_primary_guest: true,
            first_name: parsed.guest_name.split(' ')[0],
            last_name: parsed.guest_name.split(' ').slice(1).join(' ') || null,
            full_name: parsed.guest_name,
          }),
        });
      }
      resAction = 'created_new';
    }
  }

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      job_name: 'gmail-import',
      status: resAction,
      details: { messageId, subject, parsed },
    }),
  });

  return res.status(200).json({ ok: true, messageId, action: resAction, parsed });
}
