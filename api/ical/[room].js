import { createHash } from 'crypto';

// Her oda (Oda 1-10) için Airbnb & Expedia'ya verilecek canlı .ics takvim çıktısı
export default async function handler(req, res) {
  const roomParam = String(req.query.room || '').replace(/\D/g, '');
  if (!roomParam) return res.status(400).send('Room number required');

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const headers = { apikey: secret };

  const roomResp = await fetch(`${baseUrl}/rest/v1/rooms?room_number=eq.${roomParam}&select=id,name`, { headers });
  const rooms = await roomResp.json();
  if (!rooms?.length) return res.status(404).send('Room not found');
  const room = rooms[0];

  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const resResp = await fetch(
    `${baseUrl}/rest/v1/reservations?room_id=eq.${room.id}&check_out=gte.${today}&status=not.in.(cancelled,no_show,checked_out)&select=reservation_code,check_in,check_out,channel,external_uid`,
    { headers }
  );
  const rows = await resResp.json().catch(() => null);
  // Veritabanı geçici hata verirse BOŞ takvim göndermeyelim (Airbnb/Expedia tüm günleri boş sanıp satışa açardı) → 503, OTA eski takvimi korur
  if (!resResp.ok || !Array.isArray(rows)) return res.status(503).send('Calendar temporarily unavailable');
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Moda Suite Hotel//Kadikoy PMS//TR',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:Moda Suite Oda ${roomParam}`,
  ];

  // Takvim herkese açık: rezervasyon kodu ve kanal yazılmaz; aynı kayıt her çekimde aynı kimliği alır.
  const publicUid = (r) => createHash('sha256').update(`${r.external_uid || r.reservation_code}|${secret}`).digest('hex').slice(0, 32);
  for (const r of rows) {
    const dtStart = r.check_in.replace(/-/g, '');
    const dtEnd = r.check_out.replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${publicUid(r)}@modasuitehotel.com`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:Moda Suite Oda ${roomParam} Dolu`,
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `inline; filename="oda-${roomParam}.ics"`);
  return res.status(200).send(lines.join('\r\n'));
}
