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
  if ((req.body || {}).mode === 'agent') return handleAgent(req, res, gate);
  if ((req.body || {}).mode === 'receipt_check') return handleReceiptCheck(req, res);

  const { text, mode = 'booking', today = new Date().toISOString().slice(0, 10) } = req.body || {};
  if (!text) return res.status(400).json({ error: 'Text required' });

  if (!process.env.VERCEL_AI_GATEWAY_API_KEY && !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'AI anahtarı tanımlı değil (VERCEL_AI_GATEWAY_API_KEY veya GEMINI_API_KEY)' });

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
    const aiResp = await llmFetch({
        model: 'google/gemini-2.5-flash',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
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

  if (!process.env.VERCEL_AI_GATEWAY_API_KEY && !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'AI anahtarı tanımlı değil (VERCEL_AI_GATEWAY_API_KEY veya GEMINI_API_KEY)' });

  const prompt = `Bu fotoğraf bir kimlik kartı, pasaport veya ehliyet. Belgede YAZANI aynen oku; tahmin etme, uydurma.
Pasaportta alttaki MRZ satırları varsa numara, doğum ve geçerlilik tarihini MRZ ile doğrula (MRZ ile ön yüz çelişirse MRZ'yi kullan).
Okuyamadığın alanı boş string bırak. Sadece şu JSON'u döndür:
{"doc_kind":"TC_KIMLIK|PASAPORT|EHLIYET|YABANCI_KIMLIK","first_name":"","last_name":"","id_number":"(T.C. kimlik no veya pasaport no)","doc_serial":"(T.C. kartındaki Seri No, ör. A03J21559)","nationality_iso3":"(ör. TUR, USA, DEU)","nationality_name":"","birth_date":"YYYY-MM-DD","birth_place":"","gender":"erkek|kadin|","doc_issue_date":"YYYY-MM-DD","doc_expiry":"YYYY-MM-DD","doc_authority":"","confidence":"high|medium|low","side":"front|back"}`;

  try {
    const aiResp = await llmFetch({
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
      });
    const data = await aiResp.json();
    if (!aiResp.ok) return res.status(aiResp.status || 502).json({ error: data?.error?.message || `AI Gateway HTTP ${aiResp.status}` });
    const content = data?.choices?.[0]?.message?.content || '{}';
    return res.status(200).json({ ok: true, parsed: JSON.parse(content) });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}

// ── Dekont otomatik kontrolü (yasal/kurumsal güvence: tutar, alıcı hesap, gönderen isim) ────────────────
// Yalnızca STAFF çağırır (verifyStaff gate üstte). Hiçbir şeyi otomatik onaylamaz/reddetmez — sadece
// personele "bu alanlar uyuşmuyor" diye işaretler, son kararı insan verir (owner'ın standing kuralı).
const normName = (s) => String(s || '')
  .toLocaleLowerCase('tr-TR')
  .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim();

function namesLikelyMatch(a, b) {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return null; // karşılaştırılamadı
  if (na === nb) return true;
  const wa = na.split(' ').filter((w) => w.length > 1);
  const wb = nb.split(' ').filter((w) => w.length > 1);
  if (!wa.length || !wb.length) return false;
  const common = wa.filter((w) => wb.includes(w)).length;
  return common >= Math.min(wa.length, wb.length, 2); // en az ad+soyad kelimelerinin çoğu eşleşsin
}

async function handleReceiptCheck(req, res) {
  const { receipt_url, expected } = req.body || {};
  if (!receipt_url || !/^https?:\/\//.test(String(receipt_url))) return res.status(400).json({ error: 'receipt_url (imzalı URL) gerekli' });
  if (!process.env.VERCEL_AI_GATEWAY_API_KEY && !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'AI anahtarı tanımlı değil' });

  let dataUrl;
  try {
    const fileRes = await fetch(receipt_url);
    if (!fileRes.ok) return res.status(502).json({ error: `Dekont indirilemedi (${fileRes.status})` });
    const ct = (fileRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
    if (ct === 'application/pdf') return res.status(200).json({ ok: true, skipped: 'pdf', note: 'PDF dekontlar şu an otomatik okunamıyor, elle kontrol edin.' });
    const buf = Buffer.from(await fileRes.arrayBuffer());
    if (buf.length > 8_000_000) return res.status(413).json({ error: 'Dekont dosyası çok büyük' });
    dataUrl = `data:${ct};base64,${buf.toString('base64')}`;
  } catch (err) {
    return res.status(502).json({ error: `Dekont indirilemedi: ${String(err)}` });
  }

  const prompt = `Bu görsel bir banka havale/EFT dekontu veya ödeme ekran görüntüsü. Dekontta YAZANI aynen oku, tahmin etme.
Sadece şu JSON'u döndür: {"sender_name":"(gönderen/hesap sahibi adı soyadı)","recipient_name":"(alıcı adı/unvanı)","recipient_iban_tail":"(alıcı IBAN'ının görünen son 4 hanesi, yoksa boş)","amount":(sayı, TL/EUR tutarı),"currency":"TRY|EUR|diğer","date":"(dekonttaki tarih, YYYY-MM-DD veya boş)","confidence":"high|medium|low","is_receipt":true|false}`;

  try {
    const aiResp = await llmFetch({
      model: 'google/gemini-2.5-flash',
      temperature: 0,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }],
      response_format: { type: 'json_object' },
    });
    const data = await aiResp.json();
    if (!aiResp.ok) return res.status(aiResp.status || 502).json({ error: data?.error?.message || `AI Gateway HTTP ${aiResp.status}` });
    const extracted = JSON.parse(data?.choices?.[0]?.message?.content || '{}');

    const exp = expected || {};
    const matches = {
      is_receipt: extracted.is_receipt !== false,
      amount: exp.amount > 0 && extracted.amount > 0 ? Math.abs(Number(extracted.amount) - Number(exp.amount)) <= 1 : null,
      recipient: exp.bank_holder ? namesLikelyMatch(extracted.recipient_name, exp.bank_holder) : null,
      recipient_iban_tail: exp.bank_iban_tail && extracted.recipient_iban_tail ? String(extracted.recipient_iban_tail).slice(-4) === String(exp.bank_iban_tail).slice(-4) : null,
      sender_vs_guest: exp.guest_name ? namesLikelyMatch(extracted.sender_name, exp.guest_name) : null,
    };
    const warnings = [];
    if (matches.is_receipt === false) warnings.push('Bu görsel bir dekonta benzemiyor.');
    if (matches.amount === false) warnings.push(`Tutar uyuşmuyor: dekontta ₺${extracted.amount}, beklenen ₺${exp.amount}.`);
    if (matches.recipient === false) warnings.push(`Alıcı adı uyuşmuyor: dekontta "${extracted.recipient_name}", hesap sahibi "${exp.bank_holder}".`);
    if (matches.recipient_iban_tail === false) warnings.push('Alıcı IBAN son hanesi beklenenle uyuşmuyor.');
    if (matches.sender_vs_guest === false) warnings.push(`Gönderen adı misafir adıyla uyuşmuyor: dekontta "${extracted.sender_name}", rezervasyonda "${exp.guest_name}". Başkası adına mı ödendi, sorun.`);

    return res.status(200).json({ ok: true, extracted, matches, warnings });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}

// ── ModaAI Asistan (sohbet + çok adımlı işlem planı) ─────────────────────────
// İstemci otelin anlık özetini (odalar, rezervasyonlar, menü, son kasa hareketleri) gönderir.
// Model yalnızca PLAN üretir; işlemler panelde kullanıcı "Onayla" deyince çalışır. Hiçbir şey burada değişmez.
const AGENT_SYSTEM = (today, role) => `Sen "ModaAI"sın: Moda Suite Hotel & Arka Bahçe'nin (Kadıköy Moda, İstanbul; 9 oda: 2-10, Oda 1 uzun süreli/özel) operasyon asistanısın.
Bugün: ${today}. Konuşan kullanıcının rolü: ${role || 'bilinmiyor'}. Türkçe, kısa, net ve kibar konuş.
Görevin: kullanıcının yazdığını anla; soru ise OTEL VERİSİNE bakarak cevap ver, işlem istiyorsa çalıştırılacak adımları planla.
Kurallar:
- SADECE verilen otel verisine dayan. Veride olmayan şeyi uydurma; emin değilsen "actions" boş bırak ve "reply_tr" içinde netleştirici soru sor.
- Oda numaraları 1-10. "5 numara", "5'teki", "beşteki" = Oda 5. Tarihlerde yıl söylenmezse ${today.slice(0, 4)} (geçmişte kalıyorsa sonraki yıl). "yarın", "hafta sonu", "cuma" gibi ifadeleri bugüne göre YYYY-MM-DD'ye çevir.
- Para: "bin"=1000, "2,5"=2500 değil 2.5 (bağlama bak), TL varsayılan. Ödeme yöntemi: Nakit | POS | IBAN (Gulex Şirket) | IBAN (Nurcan).
- "paid": yalnız kullanıcı açıkça "aldım / ödendi / ödedi / tahsil" dediyse true.
- Ekstra fiyatı söylenmediyse menüdeki fiyatı kullan; menüde yoksa fiyat sor (actions boş).
- Var olan rezervasyonu bozacak (iptal, taşıma, fiyat düşürme) işlemlerde "summary_tr" içinde etkisini açıkça yaz.
- Birden fazla işlem istenirse hepsini sırayla "actions" dizisine koy.
Kullanılabilir işlemler (type ve alanlar):
1) new_booking: {room_number, check_in, check_out, check_in_time?, check_out_time?, status:"checked_in"|"confirmed", channel:"direct"|"whatsapp"|"airbnb"|"expedia"|"booking"|"walk_in", amount, currency, paid, payment_method, note, guests:[{full_name, id_type:"TC_KIMLIK"|"PASAPORT"|"EHLIYET", id_number, birth_date, nationality, gender:"erkek"|"kadin"|"belirtilmedi", phone}]}
2) checkin: {room_number, guests?}   (o odadaki bugünkü bekleyen rezervasyonu girişe alır)
3) checkout: {room_number, amount?, currency?, paid?, payment_method?}
4) extend_stay: {room_number, extend_days, amount?, currency?, paid?, payment_method?}
5) move_room: {room_number, target_room_number}
6) hk_request: {room_number, note}   (temizlik/havlu vb. istek)
7) block_rooms: {rooms:[...], start, end, note}   (satışa kapat; end = çıkış günü, kapanan son gece end'in bir önceki günü)
8) unblock_rooms: {rooms:[...], start, end}
9) add_extra: {room_number, items:[{name, qty, unit_price, category:"oda_ekstra"|"bahce"|"minibar"|"hizmet"|"diger"}]}
10) add_payment: {room_number, amount, currency, payment_method, note?}   (konaklayan misafirden tahsilat)
11) set_hk: {rooms:[...], status:"clean"|"dirty"|"inspecting"|"maintenance"}
12) mark_kbs: {room_number}   (o odadaki misafirleri KBS'ye bildirildi işaretle)
13) set_base_price: {rooms:[...] veya all_rooms:true, weekday_price?, weekend_price?, percent?}  (yalnız rol patron ise; percent ör. 10 = %10 artır, -15 = %15 indir)
14) cancel_reservation: {reservation_code, reason}
15) send_whatsapp: {room_number? veya phone?, message}   (misafire mesaj; metni kibar yaz)
Her işlemde ayrıca "summary_tr" (insanın okuyacağı tek cümle) olsun ve o işlemin TÜM alanlarını doldur (ör. add_payment: amount, currency, payment_method; block_rooms: rooms, start, end).
İşlemler kullanıcı onaylayınca yapılır: "reply_tr" içinde işlem yapılmış gibi yazma ("eklendi" değil "Onaylarsanız ekleyeceğim").
ÇIKTI: yalnız şu JSON: {"reply_tr": "kullanıcıya cevap / açıklama", "actions": [ {"type": "...", "summary_tr": "...", ...alanlar} ]}`;

// Model şemaya uymazsa (kendi alan adlarını uydurursa) cevap boş kalıyordu → yapılandırılmış çıktı zorunlu.
const STR = { type: 'string' };
const NUM = { type: 'number' };
const BOOL = { type: 'boolean' };
const AGENT_SCHEMA = {
  type: 'object',
  properties: {
    reply_tr: STR,
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['new_booking', 'checkin', 'checkout', 'extend_stay', 'move_room', 'hk_request', 'block_rooms', 'unblock_rooms', 'add_extra', 'add_payment', 'set_hk', 'mark_kbs', 'set_base_price', 'cancel_reservation', 'send_whatsapp'] },
          summary_tr: STR,
          room_number: NUM, target_room_number: NUM, rooms: { type: 'array', items: NUM }, all_rooms: BOOL,
          check_in: STR, check_out: STR, check_in_time: STR, check_out_time: STR, start: STR, end: STR,
          status: STR, channel: STR, amount: NUM, currency: STR, paid: BOOL, payment_method: STR, note: STR,
          extend_days: NUM, weekday_price: NUM, weekend_price: NUM, percent: NUM,
          reservation_code: STR, reason: STR, phone: STR, message: STR,
          items: { type: 'array', items: { type: 'object', properties: { name: STR, qty: NUM, unit_price: NUM, category: STR }, required: ['name', 'qty', 'unit_price'] } },
          guests: { type: 'array', items: { type: 'object', properties: { full_name: STR, id_type: STR, id_number: STR, birth_date: STR, nationality: STR, gender: STR, phone: STR }, required: ['full_name'] } },
        },
        required: ['type', 'summary_tr'],
      },
    },
  },
  required: ['reply_tr', 'actions'],
};

async function handleAgent(req, res, gate = {}) {
  const { text, context, history = [], today = new Date().toISOString().slice(0, 10) } = req.body || {};
  // Rol istemciden değil doğrulamadan gelir (fiyat değişikliği gibi işlemler yalnız patron için planlanır)
  const role = gate.kind === 'user' || gate.kind === 'internal' ? 'patron' : gate.role || 'reception';
  if (!text) return res.status(400).json({ error: 'Text required' });
  if (!process.env.VERCEL_AI_GATEWAY_API_KEY && !process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'AI anahtarı tanımlı değil (VERCEL_AI_GATEWAY_API_KEY veya GEMINI_API_KEY)' });
  const ctx = JSON.stringify(context || {}).slice(0, 60000);
  const msgs = [
    { role: 'system', content: AGENT_SYSTEM(today, role) },
    { role: 'system', content: `OTEL VERİSİ (anlık, JSON):\n${ctx}` },
    ...(Array.isArray(history) ? history.slice(-8) : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
    { role: 'user', content: String(text).slice(0, 6000) },
  ];
  try {
    const aiResp = await llmFetch({ model: 'google/gemini-2.5-flash', temperature: 0.1, messages: msgs, response_format: { type: 'json_schema', json_schema: { name: 'moda_ai_plan', schema: AGENT_SCHEMA } } });
    const data = await aiResp.json();
    if (!aiResp.ok) return res.status(aiResp.status || 502).json({ error: data?.error?.message || `AI Gateway HTTP ${aiResp.status}` });
    let parsed = {};
    try { parsed = JSON.parse(data?.choices?.[0]?.message?.content || '{}'); } catch { parsed = { reply_tr: String(data?.choices?.[0]?.message?.content || '') }; }
    let actions = (Array.isArray(parsed.actions) ? parsed.actions.filter((a) => a && typeof a.type === 'string').slice(0, 20) : [])
      .map((a) => (a.all_rooms || (a.type === 'set_base_price' && !(Array.isArray(a.rooms) && a.rooms.length)) ? { ...a, rooms: 'all' } : a));
    // Zorunlu alanı eksik adımı uygulamaya göndermeyiz; kullanıcıya eksik bilgiyi sorarız
    const NEED = {
      new_booking: ['room_number', 'check_in', 'check_out'], checkin: ['room_number'], checkout: ['room_number'], extend_stay: ['room_number', 'extend_days'],
      move_room: ['room_number', 'target_room_number'], hk_request: ['room_number'], block_rooms: ['rooms', 'start', 'end'], unblock_rooms: ['rooms', 'start', 'end'],
      add_extra: ['room_number', 'items'], add_payment: ['room_number', 'amount', 'payment_method'], set_hk: ['rooms', 'status'], mark_kbs: ['room_number'],
      set_base_price: ['rooms'], cancel_reservation: ['reservation_code'], send_whatsapp: ['message'],
    };
    // Model bazen tahsilatta tutar/yöntemi yalnız açıklamaya yazıyor → açıklamadan tamamla
    const methodFrom = (t) => (/nakit|cash/i.test(t) ? 'Nakit' : /pos|kart|kredi/i.test(t) ? 'POS' : /nurcan/i.test(t) ? 'IBAN (Nurcan)' : /iban|havale|eft/i.test(t) ? 'IBAN (Gulex Şirket)' : '');
    const amountFrom = (t) => { const m = String(t).replace(/\./g, '').match(/(\d+(?:,\d+)?)\s*(?:tl|₺|try|eur|€|usd|\$)/i); return m ? Number(m[1].replace(',', '.')) : undefined; };
    actions = actions.map((a) => {
      if (!['add_payment', 'checkout', 'extend_stay', 'new_booking'].includes(a.type)) return a;
      const src = `${a.summary_tr || ''} ${a.note || ''}`;
      const out = { ...a };
      if (out.amount == null && (a.type === 'add_payment' || /aldım|ödendi|ödedi|tahsil/i.test(text))) out.amount = amountFrom(src);
      if (!out.payment_method && out.amount != null) out.payment_method = methodFrom(src) || methodFrom(text) || undefined;
      if (!out.currency && out.amount != null) out.currency = /eur|€/i.test(src) ? 'EUR' : /usd|\$/i.test(src) ? 'USD' : 'TRY';
      return out;
    });
    const missing = [];
    actions = actions.filter((a) => {
      const miss = (NEED[a.type] || []).filter((k) => a[k] === undefined || a[k] === null || a[k] === '' || (Array.isArray(a[k]) && !a[k].length));
      if (miss.length) missing.push(`${a.summary_tr || a.type}: eksik → ${miss.join(', ')}`);
      return !miss.length;
    });
    if (missing.length) parsed.reply_tr = `${parsed.reply_tr || ''}
⚠️ Şu adımlar için bilgi eksik, lütfen tamamlayın:
${missing.join('\n')}`.trim();
    // İşlemler henüz uygulanmadı: model "eklendi" dese bile kullanıcıya onay gerektiğini net söyle
    if (actions.length) parsed.reply_tr = `${String(parsed.reply_tr || '').trim()}
👉 Henüz hiçbir şey kaydedilmedi. Aşağıdaki adımları kontrol edip onaylayınca uygulanacak.`;
    return res.status(200).json({ ok: true, reply_tr: String(parsed.reply_tr || ''), actions });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
}


// Önce Vercel AI Gateway; anahtar yoksa veya Gateway reddederse (ör. kart doğrulaması istenirse)
// Google AI Studio Gemini API'sine (OpenAI uyumlu uç) düşer. Dönen değer fetch Response'tur.
async function llmFetch(body) {
  const gw = process.env.VERCEL_AI_GATEWAY_API_KEY;
  const gem = process.env.GEMINI_API_KEY;
  if (gw) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${gw}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok || !gem || ![401, 402, 403, 429].includes(r.status)) return r;
  }
  // Google AI Studio (OpenAI uyumlu uç nokta). gemini-2.5 yeni hesaplara kapalı → güncel modeller; sınır/erişim hatasında hafif modele düş.
  const models = [process.env.GEMINI_MODEL || 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let last;
  for (const model of [models[0], models[0], models[1], models[1]]) {
    if (last && last.status === 503) await new Promise((r) => setTimeout(r, 1500)); // geçici yoğunluk → kısa bekle, tekrar dene
    last = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${gem}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, model }),
    });
    if (last.ok || ![400, 404, 429, 503].includes(last.status)) return last;
  }
  return last;
}
