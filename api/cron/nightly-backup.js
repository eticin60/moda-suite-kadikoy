// Her gece 03:00 TRT (00:00 UTC) Resend üzerinden tam yedek e-postası gönderir
export default async function handler(req, res) {
  const auth = req.headers.authorization || '';
  // Vercel Cron yalnız CRON_SECRET'i gönderir; harici tetikleyiciler CRONJOB_SECRET kullanır.
  const tokens = [process.env.CRON_SECRET, process.env.CRONJOB_SECRET].filter(Boolean);
  if (tokens.length && !tokens.some((t) => auth === `Bearer ${t}`)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const baseUrl = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const resendKey = process.env.RESEND_API_KEY;
  const today = new Date().toISOString().slice(0, 10);

  const [resData, ledgerData, ordersData] = await Promise.all([
    fetch(`${baseUrl}/rest/v1/reservations?check_out=gte.${today}&select=*`, {
      headers: { apikey: secret },
    }).then((r) => r.json()),
    fetch(`${baseUrl}/rest/v1/finance_ledger?entry_date=eq.${today}&select=*`, {
      headers: { apikey: secret },
    }).then((r) => r.json()),
    fetch(`${baseUrl}/rest/v1/folio_orders?created_at=gte.${today}T00:00:00&select=*`, {
      headers: { apikey: secret },
    }).then((r) => r.json()).catch(() => []),
  ]);

  const safeLedger = Array.isArray(ledgerData) ? ledgerData : [];
  const safeOrders = Array.isArray(ordersData) ? ordersData : [];
  const sumBy = (fn) => safeLedger.filter(fn).reduce((s, l) => s + Number(l.amount_try ?? l.amount ?? 0), 0);
  const cashIn = sumBy((l) => l.entry_type === 'income' && l.payment_method === 'cash');
  const posIn = sumBy((l) => l.entry_type === 'income' && l.payment_method === 'pos');
  const sirketIban = sumBy((l) => l.entry_type === 'income' && l.payment_method === 'sirket_iban');
  const sahisIban = sumBy((l) => l.entry_type === 'income' && (l.payment_method === 'sahis_iban' || l.payment_method === 'iban'));
  const totalExp = sumBy((l) => l.entry_type === 'expense');
  const gardenIn = sumBy((l) => l.entry_type === 'income' && String(l.category || l.description || '').toLowerCase().includes('bah'));
  const roomSvcOrders = safeOrders.filter((o) => !String(o.table_or_room || '').toLowerCase().includes('masa') && o.status !== 'cancelled');
  const gardenOrders = safeOrders.filter((o) => String(o.table_or_room || '').toLowerCase().includes('masa') && o.status !== 'cancelled');

  const backupJson = JSON.stringify({ date: today, activeReservations: resData, todayLedger: safeLedger, todayOrders: safeOrders }, null, 2);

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
      to: ['iletisim@modasuitehotel.com'],
      subject: `Moda Suite Z-Raporu & Gece Yedeği — ${today} (${resData?.length || 0} Aktif Rezervasyon)`,
      text: [
        `Günlük otomatik Z-Raporu ve PMS/Kasa yedeği ektedir (${today}).`,
        ``,
        `--- Z-RAPORU ÖZETİ ---`,
        `Nakit: ₺${Math.round(cashIn)} | POS: ₺${Math.round(posIn)}`,
        `Şirket IBAN: ₺${Math.round(sirketIban)} | Şahıs IBAN: ₺${Math.round(sahisIban)}`,
        `Arka Bahçe Kasa Geliri: ₺${Math.round(gardenIn)}`,
        `Oda Servisi: ${roomSvcOrders.length} sipariş (₺${Math.round(roomSvcOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0))})`,
        `Arka Bahçe Masa: ${gardenOrders.length} sipariş (₺${Math.round(gardenOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0))})`,
        `Toplam Gider: -₺${Math.round(totalExp)}`,
        `Aktif/Gelecek Rezervasyon: ${resData?.length || 0} | Kasa Hareketi: ${safeLedger.length}`,
      ].join('\n'),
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
