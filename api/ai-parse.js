import { verifyStaff } from './_lib/auth.js';
// ModaAI — Vercel AI Gateway (Gemini 2.5 Flash) ile serbest metin, kimlik bilgileri ve resepsiyon komutlarini JSON'a cevirir
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const gate = await verifyStaff(req, req.body || {});
  if (!gate.ok) return res.status(401).json({ error: 'Unauthorized' });

  // Kimlik / pasaport fotoğrafı okuma (Hobby planı 12 fonksiyon sınırı nedeniyle burada)
  if ((req.body || {}).mode === 'id_scan') return handleIdScan(req, res);

  const { text, mode = 'booking', today = new Date().toISOString().slice(0, 10) } = req.body || {};
  if (!text) return res.status(400).json({ error: 'Text required' });

  const apiKey = process.env.VERCEL_AI_GATEWAY_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'AI Gateway key missing' });

  const prompt =
    mode === 'marketing'
      ? `Moda Suite Hotel & Arka Bahçe (Kadıköy Moda, İstanbul) için aşağıdaki kısa açıklamadan lüks Türkçe ve İngilizce Instagram/TikTok paylaşım metni ve 8 yerel hashtag üret (JSON: {caption_tr, caption_en, hashtags}):\n${text}`
      : mode === 'smart_checkin'
      ? `Sen Moda Suite Hotel'in akıllı operasyon asistanı ModaAI'sın. Bugünün tarihi: ${today}.
Kullanıcının yazdığı serbest Türkçe komutu veya yapıştırdığı kimlik/pasaport metnini analiz edip TEK bir JSON nesnesi döndür:
{
  "action": "new_booking" | "extend_stay" | "checkout" | "checkin" | "hk_request" | "block_room" | "move_room",
  "summary_tr": "Yapılacak işlemin 1 cümlelik net özeti",
  "room_number": 1-10 arası tam sayı (yoksa null),
  "target_room_number": move_room ise hedef oda 1-10 (yoksa null),
  "extend_days": extend_stay ise uzatılacak gün sayısı (varsayılan 1),
  "check_in": "YYYY-MM-DD" (belirtilmemişse "${today}"),
  "check_out": "YYYY-MM-DD" (belirtilmemişse ertesi gün),
  "check_in_time": "HH:MM" (yoksa "12:00"),
  "check_out_time": "HH:MM" (yoksa "11:00"),
  "is_short_stay": boolean,
  "status": "checked_in" | "confirmed",
  "amount": sayı (toplam tutar, ör. "4 gün günlük 4000 TL" ise 16000; yoksa 0),
  "currency": "TRY" | "EUR" | "USD",
  "paid": boolean (SADECE kullanıcı açıkça "ödendi / alındı / peşin / ödedi / çekildi" dediyse true, aksi halde KESİNLİKLE false),
  "payment_method": "Nakit" | "IBAN / Havale" | "POS / Kart" | "Ödenmedi",
  "channel": "direct" | "whatsapp" | "airbnb" | "expedia" | "booking",
  "note": "kısa özet not veya oda görevlisi isteği",
  "block_days": block_room ise gün sayısı (varsayılan 1),
  "guests": [
    {
      "full_name": "AD SOYAD",
      "id_type": "TC_KIMLIK" | "PASAPORT" | "EHLIYET",
      "id_number": "belge no veya null",
      "birth_date": "YYYY-MM-DD veya null",
      "nationality": "TR veya ülke",
      "gender": "erkek" | "kadin" | "belirtilmedi",
      "phone": "telefon veya null"
    }
  ]
}
Kurallar:
- "X numaradaki müşteri N gün uzatıyor / uzat / daha kalacak" -> action: "extend_stay", extend_days: N, günlük/gecelik fiyat verildiyse amount = N * günlük_fiyat, ödeme alındı denmedikçe paid: false
- "X numaradaki müşteri çıktı / çıkış yap" -> action: "checkout"
- "X numaradaki müşteri geldi / giriş yap" (yeni kimlik yoksa) -> action: "checkin"
- "X numaraya havlu/yastık/temizlik gönder" -> action: "hk_request"
- "X numarayı satışa kapat / bloke et" -> action: "block_room"
- "X'deki müşteriyi Y'ye taşı" -> action: "move_room"
- Kimlik bilgileri veya yeni rezervasyon/giriş verisi varsa -> action: "new_booking"
Metin:\n${text}`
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
    if (!aiResp.ok) {
      const errMsg = data?.error?.message || `AI Gateway HTTP ${aiResp.status}`;
      return res.status(aiResp.status || 502).json({ error: errMsg });
    }
    const content = data?.choices?.[0]?.message?.content || '{}';
    return res.status(200).json({ ok: true, parsed: JSON.parse(content) });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}

// Görsel saklanmaz: sadece okunur ve alanlar JSON olarak döndürülür.
async function handleIdScan(req, res) {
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
