import { verifyStaff } from './_lib/auth.js';
// Kimlik / pasaport fotoğrafını Gemini (Vercel AI Gateway) ile okur ve KBS alanlarını JSON döndürür.
// Görsel saklanmaz: bu fonksiyon sadece okuyup sonucu döndürür. Yalnızca giriş yapmış personel kullanabilir.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const gate = await verifyStaff(req, req.body || {});
  if (!gate.ok) return res.status(401).json({ error: 'Unauthorized' });

  const { image } = req.body || {};
  if (!image || !/^data:image\/(jpeg|png|webp);base64,/.test(String(image))) return res.status(400).json({ error: 'image (data URL) required' });
  if (String(image).length > 4_000_000) return res.status(413).json({ error: 'Görsel çok büyük' });

  const apiKey = process.env.VERCEL_AI_GATEWAY_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'AI Gateway key missing' });

  const prompt = `Bu fotoğraf bir kimlik kartı, pasaport veya ehliyet. Belgede YAZANI aynen oku; tahmin etme, uydurma.
Pasaportta alttaki MRZ satırları varsa numara, doğum ve geçerlilik tarihini MRZ ile doğrula (MRZ ile ön yüz çelişirse MRZ'yi kullan).
Okuyamadığın alanı boş string bırak. Sadece şu JSON'u döndür:
{"doc_kind":"TC_KIMLIK|PASAPORT|EHLIYET|YABANCI_KIMLIK","first_name":"","last_name":"","id_number":"(T.C. kimlik no veya pasaport no)","doc_serial":"(T.C. kartındaki Seri No, ör. A03J21559)","nationality_iso3":"(ör. TUR, USA, DEU)","nationality_name":"","birth_date":"YYYY-MM-DD","birth_place":"","gender":"erkek|kadin|","doc_issue_date":"YYYY-MM-DD","doc_expiry":"YYYY-MM-DD","doc_authority":"","confidence":"high|medium|low","side":"front|back"}`;

  try {
    const aiResp = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        temperature: 0,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: image } },
            ],
          },
        ],
        response_format: { type: 'json_object' },
      }),
    });
    const data = await aiResp.json();
    if (!aiResp.ok) return res.status(aiResp.status || 502).json({ error: data?.error?.message || `AI Gateway HTTP ${aiResp.status}` });
    const content = data?.choices?.[0]?.message?.content || '{}';
    return res.status(200).json({ ok: true, parsed: JSON.parse(content) });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}
