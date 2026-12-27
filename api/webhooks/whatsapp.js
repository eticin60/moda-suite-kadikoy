// Meta WhatsApp Cloud API Webhook + Vercel AI Gateway + Supabase Canlı Müsaitlik
import { createHmac, timingSafeEqual } from 'crypto';

// İmza ham gövde üzerinden hesaplandığı için Vercel'in hazır çözümlemesi kapalı
export const config = { api: { bodyParser: false } };

const readRaw = async (req) => {
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 200000) return null; parts.push(c); }
  return Buffer.concat(parts);
};

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (process.env.WHATSAPP_VERIFY_TOKEN && mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      return res.status(200).send(challenge);
    }
    return res.status(403).send('Forbidden');
  }

  if (req.method === 'POST') {
    // Meta imzası yoksa ya da tutmazsa hiçbir şey kaydedilmez (uç şu an kullanılmıyor; otel botu ayrı çalışıyor)
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    const raw = appSecret ? await readRaw(req) : null;
    const given = Buffer.from(String(req.headers['x-hub-signature-256'] || ''));
    const want = raw ? Buffer.from(`sha256=${createHmac('sha256', appSecret).update(raw).digest('hex')}`) : null;
    if (!want || given.length !== want.length || !timingSafeEqual(given, want)) return res.status(403).send('Forbidden');
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).send('Bad request'); }
    const msg = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg?.text?.body) return res.status(200).json({ ok: true });

    const baseUrl = process.env.VITE_SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const avail = await fetch(`${baseUrl}/rest/v1/rpc/get_room_availability`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_check_in: today, p_check_out: tomorrow }),
    }).then((r) => r.json());

    const summary = (avail || [])
      .filter((r) => r.is_available)
      .map((r) => `${r.room_name}: Hafta İçi ₺${r.weekday_price} / Hafta Sonu ₺${r.weekend_price}`)
      .join('\n');

    await fetch(`${baseUrl}/rest/v1/automation_logs`, {
      method: 'POST',
      headers: { apikey: secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        job_name: 'whatsapp-webhook',
        status: 'received',
        details: { from: msg.from, text: msg.text.body, availableRooms: avail?.length || 0, summary },
      }),
    });

    return res.status(200).json({ ok: true, available: avail?.length || 0 });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
