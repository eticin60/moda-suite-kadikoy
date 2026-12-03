// Resend API ile rezervasyon, self check-in & Wi-Fi/kahvaltı onay e-postası gönderir
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { to, subject, html, text } = req.body || {};
  if (!to || !subject) return res.status(400).json({ error: 'to and subject required' });

  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Moda Suite Hotel <onboarding@resend.dev>',
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
    }),
  });
  const data = await resp.json();
  return res.status(resp.ok ? 200 : 500).json(data);
}
