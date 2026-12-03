// Online Ön Ödeme / Depozito (Stripe Checkout - STRIPE_SECRET_KEY tanımlıysa aktif)
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    return res.status(501).json({
      error: 'STRIPE_SECRET_KEY tanımlı değil. Resepsiyonda Nakit/POS/IBAN veya oda folyosu kullanabilirsiniz.',
    });
  }

  try {
    const { amountTry, title, reservationCode, successUrl, cancelUrl } = req.body || {};
    const unitAmount = Math.max(100, Math.round(Number(amountTry || 0) * 100));

    const params = new URLSearchParams();
    params.append('mode', 'payment');
    params.append('success_url', successUrl || 'https://www.modasuitehotel.com/musteri.html?paid=1');
    params.append('cancel_url', cancelUrl || 'https://www.modasuitehotel.com/musteri.html?paid=0');
    params.append('line_items[0][price_data][currency]', 'try');
    params.append('line_items[0][price_data][product_data][name]', title || 'Moda Suite & Arka Bahçe Ödeme');
    params.append('line_items[0][price_data][unit_amount]', String(unitAmount));
    params.append('line_items[0][quantity]', '1');
    if (reservationCode) params.append('metadata[reservation_code]', String(reservationCode));

    const resp = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const data = await resp.json();
    if (!resp.ok) return res.status(400).json({ error: data?.error?.message || 'Stripe error' });
    return res.status(200).json({ url: data.url, sessionId: data.id });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
