import { verifyStaff } from './_lib/auth.js';

// Resend API ile rezervasyon, self check-in & iletişim e-postaları gönderir
const ALLOWED_SENDERS = {
  rezervasyon: 'Moda Suite Hotel <rezervasyon@modasuitehotel.com>',
  iletisim: 'Moda Suite Hotel <iletisim@modasuitehotel.com>',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const gate = await verifyStaff(req, req.body || {});
  if (!gate.ok) return res.status(401).json({ error: 'Unauthorized' });
  const { to, subject, html, text, sender = 'rezervasyon', replyTo } = req.body || {};
  if (!to || !subject) return res.status(400).json({ error: 'to and subject required' });

  const from = ALLOWED_SENDERS[String(sender).toLowerCase()] || ALLOWED_SENDERS.rezervasyon;

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      reply_to: replyTo || 'iletisim@modasuitehotel.com',
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
    }),
  });
  const data = await resp.json();
  return res.status(resp.ok ? 200 : 500).json(data);
}
