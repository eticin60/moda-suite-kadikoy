// Vercel AI Gateway ile düzensiz WhatsApp/mail notlarını veya sosyal medya metinlerini ayrıştırır
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { text, mode = 'booking' } = req.body || {};
  if (!text) return res.status(400).json({ error: 'Text required' });

  const apiKey = process.env.VERCEL_AI_GATEWAY_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'AI Gateway key missing' });

  const prompt =
    mode === 'marketing'
      ? `Moda Suite Hotel & Arka Bahçe (Kadıköy Moda, İstanbul) için aşağıdaki kısa açıklamadan lüks Türkçe ve İngilizce Instagram/TikTok paylaşım metni ve 8 yerel hashtag üret (JSON: {caption_tr, caption_en, hashtags}):\n${text}`
      : `Aşağıdaki düzensiz otel rezervasyon notunu JSON formatına çevir: {room_number (2-10), check_in (YYYY-MM-DD), check_out (YYYY-MM-DD), guest_name, phone, guest_count, amount, channel (airbnb|expedia|booking|whatsapp|direct), payment_collector (hotel_cash|hotel_iban|hotel_pos|airbnb_payout|expedia_payout|unpaid)}:\n${text}`;

  try {
    const aiResp = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    });
    const data = await aiResp.json();
    const content = data?.choices?.[0]?.message?.content || '{}';
    return res.status(200).json({ ok: true, parsed: JSON.parse(content) });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}
