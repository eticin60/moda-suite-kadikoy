// Booking / Expedia / Hotels.com / Acente onay e-postalarını ayrıştırıp Supabase'e işler
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const auth = req.headers.authorization || '';
  if (process.env.CRONJOB_SECRET && auth !== `Bearer ${process.env.CRONJOB_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subject = '', body = '', messageId = '' } = req.body || {};
  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers: { apikey: secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      job_name: 'gmail-import',
      status: 'received',
      details: { messageId, subject, preview: body.slice(0, 240) },
    }),
  });

  return res.status(200).json({ ok: true, messageId });
}
