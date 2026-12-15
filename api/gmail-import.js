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
  // OTA ilan adları (eski Apps Script'teki eşleme): numara yazmayan maillerde odayı ilan adından bul
  const ROOM_NAME_MAP = [
    [/jakuzi|teras/i, 10], [/üst kat/i, 9], [/corner/i, 8], [/manzaralı 1\+1/i, 7], [/2\+1 çift/i, 6],
    [/1\+1 deluxe|mutfaklı süit/i, 5], [/manzaralı butik/i, 4], [/moda butik/i, 3], [/bahçe.*oturma/i, 2],
  ];
  const nameHit = ROOM_NAME_MAP.find(([rx]) => rx.test(full));
  const room_id = roomMatch ? Number(roomMatch[1]) : nameHit ? nameHit[1] : null;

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
  // "İptal politikası / Cancellation policy" gibi her onay mailinde geçen ifadeler iptal sayılmaz.
  const sig = full.replace(/(iptal|iade|cancel+ation|refund)\s*(politikası|policy|koşulları|kuralları|terms)/gi, ' ');
  if (/rezervasyon(?:unuz)?\s*(?:iptal\s*edildi|iptal\s*oldu|iptali)|iptal\s*edilen\s*rezervasyon|misafir(?:iniz)?\s*.{0,40}iptal\s*etti|has\s*been\s*cancel+ed|was\s*cancel+ed|reservation\s*cancel+ed|booking\s*cancel+ed|cancel+ation\s*(?:confirmed|of\s*(?:your\s*)?reservation)/i.test(sig)) {
    event_type = 'cancelled';
  } else if (/iade\s*(?:edildi|edilecek|tutarı|yapıldı)|geri\s*ödeme\s*(?:yapıldı|yapılacak)|refund(?:ed)?\s*(?:of|issued|has|was|to\s*(?:the\s*)?guest)|issued\s*a\s*refund/i.test(sig)) {
    event_type = 'refund';
  } else if (/\b(değişiklik|güncellendi|tarih değişikliği|modified|alteration|date change|amended|updated reservation|reservation change)\b/i.test(sig)) {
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
  // Gmail Apps Script kendi dar yetkili jetonunu (GMAIL_IMPORT_TOKEN) kullanır; veritabanı anahtarı Google'da durmaz.
  const okTokens = [process.env.CRONJOB_SECRET, process.env.GMAIL_IMPORT_TOKEN].filter(Boolean).map((t) => `Bearer ${t}`);
  if (!okTokens.length || !okTokens.includes(auth)) {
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
        `${baseUrl}/rest/v1/reservations?or=(reservation_code.ilike.*${parsed.confirmation_code}*,notes.ilike.*${parsed.confirmation_code}*)&status=neq.cancelled&select=id,reservation_code,notes,status,payment_collector,payment_breakdown,guest_paid_total,paid_amount,net_payout_to_hotel`,
        { headers }
      );
      existing = await byCodeResp.json().catch(() => []);
    }
    if ((!Array.isArray(existing) || existing.length === 0) && parsed.room_id && parsed.check_in && parsed.check_out) {
      const existingResp = await fetch(
        `${baseUrl}/rest/v1/reservations?room_id=eq.${parsed.room_id}&check_in=eq.${parsed.check_in}&check_out=eq.${parsed.check_out}&status=neq.cancelled&select=id,reservation_code,notes,status,payment_collector,payment_breakdown,guest_paid_total,paid_amount,net_payout_to_hotel`,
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
        if (parsed.is_payout && gross > 0 && parsed.amount > gross * 1.001) {
          // Toplu ödeme (birden fazla rezervasyon): bu odanın net payı bilinemez, tutar yazılmaz.
        } else if (parsed.is_payout) {
          amountPatch.net_payout_to_hotel = parsed.amount;
          if (gross > 0) amountPatch.platform_commission = Math.max(0, Math.round((gross - parsed.amount) * 100) / 100);
          else { amountPatch.guest_paid_total = parsed.amount; amountPatch.paid_amount = parsed.amount; }
        } else if (gross <= 0) {
          amountPatch.guest_paid_total = parsed.amount;
          amountPatch.paid_amount = parsed.amount;
        }
      }
      const exStarted = ex.status === 'checked_in' || ex.status === 'checked_out';
      const exHotelPaid = Number(ex.paid_amount || 0) > 0 && !/_payout$/.test(String(ex.payment_collector || ''));
      const logAction = (action_type, details) => fetch(`${baseUrl}/rest/v1/staff_action_logs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action_type, target: ex.reservation_code || parsed.confirmation_code, details: String(details).slice(0, 220), staff_name: 'Gmail Oto-Sync' }),
      }).catch(() => {});
      if (parsed.event_type === 'refund') {
        // İade: tutarlar otomatik değiştirilmez (kasa/ciro bozulmasın); işaretlenir, not düşülür, kontrol listesine girer.
        const pb = ex.payment_breakdown || {};
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${ex.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            payment_breakdown: { ...pb, ota_refund_at: new Date().toISOString(), ota_refund_amount: parsed.amount || pb.ota_refund_amount || null, ota_review: 'refund' },
            notes: appendNote(`↩️ ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} İADE bildirimi${parsed.amount ? `: ${parsed.amount} ${parsed.currency}` : ''} — kontrol edin`),
          }),
        });
        await logAction('OTA_IADE', `İade bildirimi: ${subject}`);
        resAction = 'refund_flagged';
      } else if (parsed.event_type === 'cancelled' && (exStarted || exHotelPaid)) {
        // Giriş yapılmış veya otelde ödeme alınmış rezervasyon otomatik iptal EDİLMEZ: incelemeye alınır.
        const pb = ex.payment_breakdown || {};
        await fetch(`${baseUrl}/rest/v1/reservations?id=eq.${ex.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            payment_breakdown: { ...pb, ota_cancel_flag_at: new Date().toISOString(), ota_review: 'cancel_after_checkin' },
            notes: appendNote(`⚠️ ${parsed.channel === 'airbnb' ? 'Airbnb' : 'OTA'} İPTAL bildirimi geldi ama misafir giriş yapmış / ödeme alınmış — otomatik iptal edilmedi, kontrol edin`),
          }),
        });
        await logAction('OTA_IPTAL_INCELE', `Giriş sonrası iptal bildirimi: ${subject}`);
        resAction = 'cancel_flagged';
      } else if (parsed.event_type === 'cancelled') {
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
    } else if (!['cancelled', 'refund'].includes(parsed.event_type) && !parsed.is_payout && parsed.room_id && parsed.check_in && parsed.check_out) {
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
