// Her gece 03:00 TRT (00:00 UTC) Resend üzerinden tam yedek e-postası gönderir
export default async function handler(req, res) {
  const auth = req.headers.authorization || '';
  if (process.env.CRONJOB_SECRET && auth !== `Bearer ${process.env.CRONJOB_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const resendKey = process.env.RESEND_API_KEY;
  const today = new Date().toISOString().slice(0, 10);

  const [resData, ledgerData] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/reservations?check_out=gte.${today}&select=*`, {
      headers: { apikey: secret },
    }).then((r) => r.json()),
    fetch(`${baseUrl}/rest/v1/finance_ledger?entry_date=eq.${today}&select=*`, {
      headers: { apikey: secret },
    }).then((r) => r.json()),
  ]);

  const backupJson = JSON.stringify({ date: today, activeReservations: resData, todayLedger: ledgerData }, null, 2);

  // Süresi dolan KVKK kimlik yollarını otomatik temizle
  await fetch(`${baseUrl}/rest/v1/rpc/cleanup_expired_kvkk_ids`, {
    method: 'POST',
    headers: { apikey: secret, 'Content-Type': 'application/json' },
    body: '{}',
  }).catch(() => {});

  const mailResp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Moda Suite PMS <onboarding@resend.dev>',
      to: ['rezervasyon@modasuitehotel.com'],
      subject: `Moda Suite Gece Yedeği — ${today} (${resData?.length || 0} Aktif Rezervasyon)`,
      text: `Günlük otomatik PMS & Kasa yedeği ektedir.\nAktif/Gelecek Rezervasyon: ${resData?.length || 0}\nBugünkü Kasa Hareketi: ${ledgerData?.length || 0}`,
      attachments: [
        {
          filename: `modasuite-backup-${today}.json`,
          content: Buffer.from(backupJson).toString('base64'),
        },
      ],
    }),
  });

  await fetch(`${baseUrl}/rest/v1/automation_logs`, {
    method: 'POST',
    headers: { apikey: secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      job_name: 'nightly-backup',
      status: mailResp.ok ? 'sent' : 'failed',
      details: { date: today, reservations: resData?.length || 0 },
    }),
  });

  return res.status(200).json({ ok: mailResp.ok, date: today });
}
