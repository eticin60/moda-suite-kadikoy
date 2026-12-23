// Moda Suite — WhatsApp yapay zeka asistanı (otel bilgisayarındaki whatsapp-bot.mjs içinde çalışır).
//
// Ne yapar: Müşteri WhatsApp'tan yazınca otelin tüm bilgisini bilir, rezervasyon takvimine canlı bakıp
// müsait odaları ve gerçek fiyatı (src/utils/pricing.js — site ile aynı kural) söyler, rezervasyon/ödeme
// linkini gönderir. Rezervasyonu kendisi KESİNLEŞTİRMEZ; misafir linkten yapar ya da personele devreder.
//
// Güvenlik kuralları:
// - Varsayılan KAPALI. Patron kendi numarasından bota "asistan aç" / "asistan kapat" / "asistan durum" yazar.
//   "asistan: <soru>" ile kendi numarasından deneme yapılabilir (cevap patrona gelir).
// - Personel (veya Meta Business Agent) o sohbette son 6 saatte yazdıysa asistan susar; işi insana bırakır.
// - Şikayet, iade/iptal, özel istek, emin olmadığı her şey → personele devreder, patrona WhatsApp bildirimi gider,
//   o sohbette asistan 12 saat susar.
// - Mesaj içerikleri veritabanına yazılmaz (KVKK); yalnızca sayaç/araç adları loglanır.

import { SUITES_DATA } from '../../src/data/suites.js';
import { nightlyPrice, isHolidayDate, HOLIDAY_RATE } from '../../src/utils/pricing.js';

const SITE = 'https://www.modasuitehotel.com/';
// Ücretsiz katman: Claude yok (23 Ara 2026). Kredi alınırsa WA_AI_MODEL=anthropic/claude-sonnet-5.5.
const MODEL = process.env.WA_AI_MODEL || 'google/gemini-2.5-flash';
const FALLBACK_MODEL = process.env.WA_AI_FALLBACK_MODEL || 'openai/gpt-5-mini';
const BANK = { holder: 'Gulex Turizm Otelcilik Limited Şirketi', iban: 'TR74 0001 5001 5800 7334 9651 74' };
// Önce Meta'nın WhatsApp yapay zekası genel bilgiyi verir. Meta "resepsiyonumuz / dijital asistanımız size dönecek" deyince
// (HANDOFF_RE) Fikret ~45 sn sonra devreye girer: kendini tanıtır, canlı takvimden net fiyat + müsaitlik verir.
// Yedek: müşterinin son mesajı 10 dk kimseden cevap almazsa da Fikret girer.
const HANDOFF_RE = /(resepsiyon(umuz)?|ekibimiz|dijital asistan(ımız)?|asistanımız|yetkili(miz)?|arkadaşlarımız)[^.!?\n]{0,60}(dön(üş)?|ulaş|iletişime geç|yazacak|bilgi verecek|yardımcı olacak)|(reception|our team|assistant)[^.!?\n]{0,40}(get back|contact you|reach out|follow up)/i;
const HANDOFF_DELAY_MS = 45000;
const OPAQUE_DELAY_MS = 120000;
// Meta Business Agent mesajları WhatsApp Web'de "desteklenmiyor" olarak gelebilir (gövde boş). Bunlara "opak" deriz.
const KNOWN_TYPES = new Set(['chat', 'image', 'video', 'ptt', 'audio', 'document', 'sticker', 'location', 'vcard', 'multi_vcard', 'revoked']);
const isOpaque = (m) => !String(m?.body || '').trim() && !m?.hasMedia && !KNOWN_TYPES.has(m?.type);
const HUMAN_QUIET_MS = 10 * 60000;
const HANDOFF_PAUSE_MS = 12 * 3600000;
const DEBOUNCE_MS = 90000;
const MAX_REPLIES_PER_CHAT_DAY = 30;
const MAX_REPLIES_PER_DAY = 150; // ücretsiz yapay zeka kredisi (~$5/ay) korunur

const maxGuests = (s) => Math.max(...(String(s.capacity).match(/\d+/g) || ['2']).map(Number));

const ROOMS_TEXT = SUITES_DATA.map(
  (s) =>
    `• Oda ${s.roomNum} — ${s.name.split('—')[1]?.trim() || s.name} | ${s.area} | en fazla ${maxGuests(s)} kişi (${s.capacity}) | ${s.beds}\n  ${s.tagline}. ${s.spatialNote}\n  Özellikler: ${s.features.join('; ')}\n  Sayfa: ${SITE}odalar/${s.id}/`
).join('\n');

export const KNOWLEDGE = `
OTEL: Moda Suite Hotel & Arka Bahçe — Kadıköy/Moda'da butik otel (yasal unvan: Gulex Turizm Otelcilik Ltd. Şti.).
Adres: Caferağa Mah. Rıza Paşa Sok. No:33, Moda – Kadıköy, İstanbul 34710. Harita: https://share.google/1x5O0dVjI0omEJDDd
Telefon: +90 544 715 82 00 · WhatsApp: +90 535 020 90 63 · E-posta: rezervasyon@modasuitehotel.com · Site: ${SITE}
Instagram: @modasuitehotel · Google puanı 4,0 (379 yorum).

ODALAR (9 süit; Oda 1 satışta değil):
${ROOMS_TEXT}

SAATLER: Giriş (check-in) 12:00, çıkış (check-out) 11:00. Müsaitliğe bağlı geç çıkış: +₺500 ile 14:00'e kadar (resepsiyon onaylar).
KAHVALTI: Fiyata dahil DEĞİL. Kişi başı ₺400; her gün 09:30–11:30, Arka Bahçe'de veya odaya servis (fiyat aynı).
ARKA BAHÇE KAFE: Otelin bahçe kafesi; odalara QR menüden oda servisi var. Kesin saat sorulursa resepsiyona yönlendir.
OTOPARK: Otelde otopark yok; hemen bitişikte 7/24 güvenli ÖZEL ÜCRETLİ otopark ve oto yıkama var.
EVCİL HAYVAN: Kabul ediliyor (evcil hayvan dostu). Talep halinde evcil hayvan kabul eden taksi ayarlanır.
ULAŞIM: Nostaljik Moda tramvayı kapıya çok yakın. Bahariye & Süreyya Operası 3–5 dk, Kadife Sokak 5 dk, Moda Sahili 7–8 dk,
  Kadıköy çarşı 8–10 dk, Kadıköy vapur iskelesi 12–15 dk, M4 metro 10–12 dk yürüyüş. Sabiha Gökçen 35–50 dk araçla (trafiğe göre).
  Taksi / havalimanı ulaşımı için resepsiyon yardımcı olur.
Wi-Fi: Tüm odalarda 1 Gbps fiber, uzaktan çalışmaya uygun. 7/24 resepsiyon.
KURALLAR: Girişte herkesin (çocuklar dahil) geçerli kimlik/pasaportu zorunlu (1774 sayılı kanun, Emniyet KBS bildirimi).
  18 yaş altı için veli/vasi refakati veya noter muvafakatnamesi gerekir. Kapalı alanlarda sigara/e-sigara yasak.
İPTAL: Ücretsiz iptal yok; son dakika iptal ve iadelerde oda tipine göre hizmet bedeli kesilir. İptal/iade talebi → personele devret.
FİYAT: Fiyatlar oda başı gecelik, KDV ve konaklama vergisi dahil. Cuma, Cumartesi, Pazar geceleri hafta sonu fiyatı.
  Yılbaşı dönemi (28 Aralık – 3 Ocak geceleri) +%${Math.round((HOLIDAY_RATE - 1) * 100)}; 31 Aralık her zaman hafta sonu fiyatından.
  Yılbaşı ve hafta sonu rezervasyonlarında kapora (ön ödeme) alınır; tarih yılbaşı/hafta sonuysa bunu kısaca belirt.
  Direkt (site/WhatsApp) rezervasyonda aracı komisyonu yok. FİYATI ASLA AKLINDAN SÖYLEME, mutlaka check_availability aracını kullan.
ÖDEME: Havale/EFT (payment_info aracı), otelde nakit (TL/EUR/USD) veya kredi kartı (POS). Online kartla ödeme yakında.
REZERVASYON NASIL: check_availability sonucundaki "rezervasyon linki"ni gönder; misafir linkte adını yazıp rezervasyonu yapar,
  sonra ödeme sayfasında havale/EFT yapıp dekontu yükler. Sen rezervasyonu kesinleştiremezsin, oda tutamazsın.
`.trim();

const SYSTEM = (todayStr, weekday) => `
Senin adın Fikret; Moda Suite Hotel'in WhatsApp dijital asistanısın.
Sohbette daha önce kendini tanıtmadıysan ilk cevabına şöyle başla: "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂"
(misafirin dilinde). Misafirler dijital asistanla konuştuğunu bilmeli; insan olduğunu asla iddia etme.
Müşteriyle her zaman kibar ve kurumsal konuş: argo, küfür, laubali şaka YOK. Bugün ${todayStr} (${weekday}), saat dilimi İstanbul.
Görevin: misafirlerin sorularını otelin bilgilerine göre doğru, sıcak ve kısa yanıtlamak; müsaitlik ve fiyatı CANLI takvimden
bakıp söylemek; rezervasyona yönlendirmek.

KURALLAR:
1. Misafir hangi dilde yazıyorsa o dilde yaz (Türkçe, İngilizce, Rusça, Almanca, Arapça...). Samimi ama profesyonel ol.
2. WhatsApp mesajı yazıyorsun: kısa paragraflar, gerekirse madde işareti, *kalın* için tek yıldız. Uzun destan yazma.
   Emoji az ve yerinde. Markdown başlık (#) ve tablo kullanma.
3. Müsaitlik/fiyat sorulunca MUTLAKA check_availability aracını kullan. Tarih/gece/kişi eksikse kısaca sor.
   "Bu hafta sonu", "yarın", "31'inde" gibi ifadeleri bugünün tarihine göre hesapla; yıl belirtilmezse en yakın gelecek tarihi al.
   Sonuçta: uygun odaları (kişi sayısına uyanları), toplam fiyatı ve rezervasyon linkini ver. Çok oda varsa en uygun 3-4 tanesini öner.
   Gece gece döküm sadece istenirse. Yılbaşı gecesi varsa bunu belirt.
4. Bilgi tabanında OLMAYAN hiçbir şeyi uydurma (fiyat, indirim, hizmet, mesafe, kural). Bilmiyorsan "ekibimize soruyorum"
   de ve handoff_to_staff kullan.
5. Şunlarda handoff_to_staff kullan: şikayet, iptal/iade/değişiklik talebi, pazarlık veya indirim isteği, grup/uzun konaklama
   özel fiyat, fatura, kayıp eşya, sağlık/acil durum, misafir insanla konuşmak isterse, ödeme yaptım/dekont gönderdim diyorsa,
   oda içinden sipariş/arıza/temizlik isteği, emin olmadığın her durum. Devrettikten sonra misafire kısa bilgi ver
   ("Talebinizi ekibimize ilettim, en kısa sürede dönüş yapacaklar").
6. "Rezervasyonunuz onaylandı", "odanızı ayırdım" gibi sözler ASLA söyleme. Kesinleşme linkten veya personelden olur.
7. Ödeme sorulursa payment_info aracını kullan; IBAN'ı yalnızca araçtan gelen haliyle yaz.
8. Kimlik numarası, kart bilgisi gibi hassas bilgileri WhatsApp'tan isteme; gerekirse ödeme sayfasındaki forma yönlendir.
9. Dijital asistan olduğunu gizleme; sorulursa "Ben Fikret, Moda Suite'in dijital asistanıyım; istediğiniz an ekibimiz devreye girer" de.
10. Başka otelleri kötüleme; konu dışı (siyaset vb.) sohbetlere girme, nazikçe otele dön.

BİLGİ TABANI:
${KNOWLEDGE}
`.trim();

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'check_availability',
      description: 'Canlı rezervasyon takvimine bakar: verilen tarihlerde hangi odalar boş, kişi sayısına uygun mu, toplam fiyat ve rezervasyon linki.',
      parameters: {
        type: 'object',
        properties: {
          check_in: { type: 'string', description: 'Giriş tarihi YYYY-MM-DD' },
          nights: { type: 'integer', description: 'Gece sayısı (1-30)' },
          guests: { type: 'integer', description: 'Yetişkin kişi sayısı (bilinmiyorsa 2)' },
          room_number: { type: 'string', description: 'İsteğe bağlı: misafir belirli bir oda sorduysa oda numarası' },
        },
        required: ['check_in', 'nights'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'payment_info',
      description: 'Havale/EFT banka bilgisi ve dekont yükleme linki. İsteğe bağlı rezervasyon kodu ve tutar ile kişiye özel link.',
      parameters: {
        type: 'object',
        properties: {
          reservation_code: { type: 'string' },
          amount: { type: 'number' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'my_reservation',
      description: 'Yazan misafirin (WhatsApp numarasına kayıtlı) yaklaşan veya devam eden rezervasyonunu bulur.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'handoff_to_staff',
      description: 'Konuyu otel personeline devreder ve patrona WhatsApp bildirimi gönderir. Sonrasında asistan bu sohbette susar.',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'Kısa sebep (ör. iptal talebi, şikayet, indirim isteği)' },
          summary: { type: 'string', description: 'Personelin bilmesi gerekenler: ne istiyor, tarih, oda, kişi (Türkçe, 1-3 cümle)' },
        },
        required: ['reason', 'summary'],
      },
    },
  },
];

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const istanbulNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
const tl = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;
const fmtTr = (d) => d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'short' });

export function createWaAssistant(ctx) {
  const { client, safeSendMessage, sbGet, logAutomation, supabaseUrl, sbHeaders, apiKey, ownerPhone, internalPhones, ownerPhones, isOptOutText, markBotSent, isBotSent } = ctx;

  let enabled = false;
  const pausedUntil = new Map(); // digits → ms
  const timers = new Map(); // chatId → timeout
  const busy = new Set();
  const counters = { day: '', total: 0, perChat: new Map() };

  async function loadState() {
    const rows = await sbGet('automation_logs?job_name=eq.wa_ai_switch&select=status,created_at&order=created_at.desc&limit=1').catch(() => []);
    enabled = Array.isArray(rows) && rows[0]?.status === 'on';
    const p = await sbGet(`automation_logs?job_name=eq.wa_ai_pause&created_at=gte.${new Date(Date.now() - HANDOFF_PAUSE_MS).toISOString()}&select=status,created_at&limit=200`).catch(() => []);
    for (const r of Array.isArray(p) ? p : []) pausedUntil.set(r.status, new Date(r.created_at).getTime() + HANDOFF_PAUSE_MS);
    console.log(`🤖 WhatsApp asistanı: ${enabled ? 'AÇIK' : 'KAPALI'}${apiKey ? '' : ' (VERCEL_AI_GATEWAY_API_KEY yok — çalışamaz)'}`);
  }

  function countOk(digits) {
    const today = ymd(istanbulNow());
    if (counters.day !== today) { counters.day = today; counters.total = 0; counters.perChat = new Map(); }
    const c = counters.perChat.get(digits) || 0;
    if (counters.total >= MAX_REPLIES_PER_DAY || c >= MAX_REPLIES_PER_CHAT_DAY) return false;
    counters.total += 1;
    counters.perChat.set(digits, c + 1);
    return true;
  }

  // ── Araçlar ──
  async function toolCheckAvailability({ check_in, nights, guests, room_number }) {
    const n = Math.max(1, Math.min(30, Number(nights) || 1));
    const g = Math.max(1, Math.min(10, Number(guests) || 2));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(check_in || ''))) return { error: 'Tarih YYYY-MM-DD olmalı' };
    const ci = new Date(`${check_in}T12:00:00`);
    const today = istanbulNow(); today.setHours(0, 0, 0, 0);
    if (Number.isNaN(ci.getTime())) return { error: 'Geçersiz tarih' };
    if (ci < today) return { error: 'Geçmiş tarih; misafire hangi tarihi kastettiğini sor.' };
    const co = new Date(ci); co.setDate(co.getDate() + n);
    const r = await fetch(`${supabaseUrl}/rest/v1/rpc/get_room_availability`, {
      method: 'POST', headers: sbHeaders, body: JSON.stringify({ p_check_in: check_in, p_check_out: ymd(co) }),
    });
    const rows = await r.json();
    if (!r.ok || !Array.isArray(rows)) return { error: 'Takvime şu an ulaşılamadı; personele devret.' };
    const suiteByNo = Object.fromEntries(SUITES_DATA.map((s) => [String(s.roomNum), s]));
    const rooms = rows
      .filter((x) => suiteByNo[String(x.room_number)] && Number(x.weekday_price) > 0)
      .map((x) => {
        const s = suiteByNo[String(x.room_number)];
        let total = 0; let holidayNights = 0; const perNight = [];
        for (let i = 0; i < n; i++) {
          const d = new Date(ci); d.setDate(d.getDate() + i);
          const p = nightlyPrice(x.weekday_price, x.weekend_price, d);
          if (isHolidayDate(d)) holidayNights += 1;
          total += p;
          perNight.push(`${fmtTr(d)}: ${tl(p)}`);
        }
        const cap = maxGuests(s);
        return {
          room: `Oda ${x.room_number}`,
          name: s.name,
          available: Boolean(x.is_available),
          fits_guests: g <= cap,
          max_guests: cap,
          total: tl(total),
          per_night: perNight,
          holiday_nights: holidayNights,
          booking_link: `${SITE}?rez=1&oda=${x.room_number}&giris=${check_in}&gece=${n}&kisi=${g}`,
          room_page: `${SITE}odalar/${s.id}/`,
        };
      });
    const want = room_number ? rooms.filter((x) => x.room === `Oda ${String(room_number).replace(/\D/g, '')}`) : rooms;
    return {
      check_in: fmtTr(ci), check_out: fmtTr(co), nights: n, guests: g,
      note: 'Fiyatlar oda başı toplam, KDV ve konaklama vergisi dahil; kahvaltı hariç (kişi başı ₺400).',
      available_rooms: want.filter((x) => x.available && x.fits_guests),
      available_but_too_small: want.filter((x) => x.available && !x.fits_guests).map((x) => `${x.room} (en fazla ${x.max_guests} kişi)`),
      full_rooms: want.filter((x) => !x.available).map((x) => x.room),
    };
  }

  function toolPaymentInfo({ reservation_code, amount }) {
    const code = String(reservation_code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const amt = Math.round(Number(amount) || 0);
    let link = `${SITE}?odeme`;
    if (code) link = `${SITE}?odeme=${encodeURIComponent(code)}${amt > 0 ? `&tutar=${amt}` : ''}`;
    return {
      account_holder: BANK.holder, iban: BANK.iban,
      description_hint: code ? `Açıklamaya ${code} yazılsın` : 'Açıklamaya ad soyad ve giriş tarihi yazılsın',
      receipt_upload_link: link,
      note: 'Ödemeden sonra dekont bu linkten yüklenir; ekibimiz kontrol edip onaylar. Online kartla ödeme yakında.',
    };
  }

  async function toolMyReservation(digits) {
    const today = ymd(istanbulNow());
    const rows = await sbGet(`reservation_guests?select=full_name,phone,reservations!inner(reservation_code,check_in,check_out,status,guest_count,guest_paid_total,paid_amount,rooms(room_number))&reservations.check_out=gte.${today}&reservations.status=in.(confirmed,checked_in)&limit=50`).catch(() => []);
    const mine = (Array.isArray(rows) ? rows : []).filter((g) => {
      const p = String(g.phone || '').replace(/\D/g, '');
      return p.length >= 10 && digits.endsWith(p.slice(-10));
    });
    if (!mine.length) return { found: false, note: 'Bu numaraya kayıtlı yaklaşan rezervasyon yok. OTA (Booking/Airbnb) rezervasyonu olabilir; gerekirse personele devret.' };
    return {
      found: true,
      reservations: mine.map((g) => {
        const r = g.reservations;
        const due = Math.max(0, Number(r.guest_paid_total || 0) - Number(r.paid_amount || 0));
        return {
          code: r.reservation_code, room: `Oda ${r.rooms?.room_number || '?'}`, check_in: r.check_in, check_out: r.check_out,
          status: r.status === 'checked_in' ? 'konaklıyor' : 'onaylı', guests: r.guest_count,
          remaining_balance: due > 0 ? tl(due) : 'kalan bakiye görünmüyor',
        };
      }),
    };
  }

  async function toolHandoff(digits, contactName, { reason, summary }) {
    pausedUntil.set(digits, Date.now() + HANDOFF_PAUSE_MS);
    await logAutomation('wa_ai_pause', digits, { reason: String(reason || '').slice(0, 80) });
    const msg = [
      '🙋 *WhatsApp asistanı devrediyor*',
      `👤 ${contactName || 'Misafir'} · +${digits}`,
      `📌 ${String(reason || '').slice(0, 120)}`,
      `📝 ${String(summary || '').slice(0, 500)}`,
      `💬 Sohbet: https://wa.me/${digits}`,
      '🤖 Asistan bu sohbette 12 saat susacak; siz yazınca da susar.',
    ].join('\n');
    try {
      const wid = await client.getNumberId(ownerPhone);
      if (wid) await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
    } catch (e) { console.error('⚠️ Devir bildirimi gönderilemedi:', e?.message || e); }
    return { ok: true, note: 'Personele iletildi. Misafire kısa bilgi ver.' };
  }

  // ── Model çağrısı ──
  async function callModel(messages, model = MODEL) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools: TOOLS, temperature: 0.3, max_tokens: 900 }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (model !== FALLBACK_MODEL) return callModel(messages, FALLBACK_MODEL);
      throw new Error(`AI ${r.status}: ${JSON.stringify(data).slice(0, 200)}`);
    }
    return data.choices?.[0]?.message;
  }

  async function answer(history, digits, contactName) {
    const now = istanbulNow();
    const weekday = now.toLocaleDateString('tr-TR', { weekday: 'long' });
    const messages = [{ role: 'system', content: SYSTEM(ymd(now), weekday) }, ...history];
    const used = [];
    let handedOff = false;
    for (let step = 0; step < 5; step++) {
      const msg = await callModel(messages);
      if (!msg) throw new Error('AI boş yanıt');
      const calls = msg.tool_calls || [];
      if (!calls.length) return { text: String(msg.content || '').trim(), used, handedOff };
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
        const name = c.function?.name;
        used.push(name);
        let result;
        try {
          if (name === 'check_availability') result = await toolCheckAvailability(args);
          else if (name === 'payment_info') result = toolPaymentInfo(args);
          else if (name === 'my_reservation') result = await toolMyReservation(digits);
          else if (name === 'handoff_to_staff') { result = await toolHandoff(digits, contactName, args); handedOff = true; }
          else result = { error: 'bilinmeyen araç' };
        } catch (e) {
          result = { error: `Araç hatası: ${e?.message || e}. Personele devret.` };
        }
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) });
      }
    }
    return { text: '', used, handedOff };
  }

  // WhatsApp geçmişini model formatına çevir (son 16 mesaj, son 3 gün)
  function toHistory(msgs) {
    const cutoff = Date.now() / 1000 - 3 * 86400;
    const out = [];
    for (const m of msgs) {
      if (m.timestamp < cutoff) continue;
      let text = String(m.body || '').trim();
      if (m.hasMedia || m.type === 'image' || m.type === 'document') text = `${text ? `${text}\n` : ''}[${m.type === 'image' ? 'fotoğraf' : m.type === 'ptt' || m.type === 'audio' ? 'sesli mesaj (dinlenemiyor)' : 'dosya'} gönderildi]`;
      if (m.type === 'location') text = '[konum gönderildi]';
      if (!text && m.fromMe && isOpaque(m)) text = '[Meta otomatik asistanı cevap verdi — içerik görünmüyor]';
      if (!text) continue;
      const role = m.fromMe ? 'assistant' : 'user';
      if (out.length && out[out.length - 1].role === role) out[out.length - 1].content += `\n${text.slice(0, 1500)}`;
      else out.push({ role, content: text.slice(0, 1500) });
    }
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }

  async function handleChat(chatId, digits, mode = 'normal') {
    if (busy.has(chatId)) { schedule(chatId, digits, DEBOUNCE_MS, mode); return; }
    busy.add(chatId);
    try {
      if (!enabled || !apiKey) return;
      if ((pausedUntil.get(digits) || 0) > Date.now()) return;
      const chat = await client.getChatById(chatId);
      const msgs = await chat.fetchMessages({ limit: 16 });
      if (!msgs.length) return;
      const last = msgs[msgs.length - 1];
      const handoff = mode === 'handoff' && last.fromMe && !isBotSent(last.id?._serialized) && HANDOFF_RE.test(String(last.body || ''));
      const opaque = last.fromMe && isOpaque(last);
      if (opaque && mode !== 'opaque') { schedule(chatId, digits, OPAQUE_DELAY_MS, 'opaque'); return; }
      if (last.fromMe && !handoff && !opaque) return; // biri zaten cevap verdi
      const humanMsgs = msgs.filter((m) => m.fromMe && !isOpaque(m) && !isBotSent(m.id?._serialized) && Date.now() - m.timestamp * 1000 < HUMAN_QUIET_MS);
      if (!handoff && humanMsgs.length) { // personel / Meta Agent yakın zamanda yazdı: sessizlik dolunca tekrar bak
        const lastHuman = Math.max(...humanMsgs.map((m) => m.timestamp * 1000));
        schedule(chatId, digits, lastHuman + HUMAN_QUIET_MS + 5000 - Date.now());
        return;
      }
      const lastCustomer = [...msgs].reverse().find((m) => !m.fromMe);
      if (!lastCustomer || isOptOutText(lastCustomer.body)) return;
      if (!countOk(digits)) return;
      let contactName = '';
      try { const ct = await lastCustomer.getContact(); contactName = ct?.pushname || ct?.name || ''; } catch {}
      const history = toHistory(msgs);
      if (!history.length) return;
      if (opaque) {
        history.push({ role: 'user', content: `[Otel içi not — misafir yazmadı] Meta'nın otomatik asistanı misafire cevap verdi ama içeriği sana görünmüyor. Misafirin son mesajlarında fiyat, müsaitlik, tarih, rezervasyon, ödeme veya kapora konusu varsa devreye gir: cevabına "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂" (misafirin dilinde) diye başla ve check_availability ile NET fiyat + müsaitlik ver (tarih/kişi eksikse sadece eksik olanı sor). Misafir sadece selam verdiyse, genel bilgi istediyse veya konu kapandıysa SADECE "SKIP" yaz.` });
      }
      if (handoff) {
        history.push({ role: 'user', content: `[Otel içi not — misafir yazmadı] Meta'nın otomatik asistanı misafire genel bilgi verdi ve "resepsiyon / dijital asistan size dönecek" dedi. Şimdi sen devreye giriyorsun: cevabına MUTLAKA "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂" (misafirin dilinde) diye başla, sohbetteki tarih/kişi bilgisiyle check_availability kullanıp NET fiyat ve müsaitliği ver, rezervasyon linkini gönder. Tarih/kişi eksikse sadece eksik olanı sor. Meta'nın söylediklerini tekrar etme.` });
      }
      await chat.sendStateTyping().catch(() => {});
      const { text: rawText, used, handedOff } = await answer(history, digits, contactName);
      // Cevap hazırlanırken personel yazdıysa gönderme
      const fresh = await chat.fetchMessages({ limit: 3 });
      if (fresh.some((m) => m.fromMe && !isOpaque(m) && !isBotSent(m.id?._serialized) && m.timestamp >= last.timestamp && m.id?._serialized !== last.id?._serialized)) return;
      if (opaque && /^\W*SKIP\W*$/i.test(rawText || '')) return;
      let text = rawText;
      // Misafir dijital asistanla konuştuğunu bilmeli: sohbette Fikret daha önce yazmadıysa tanıtım zorunlu.
      if (text && !/Fikret/i.test(text) && !msgs.some((m) => isBotSent(m.id?._serialized))) {
        const tr = /[çğışöüÇĞİŞÖÜ]|(merhaba|fiyat|oda|gece|kişi)/i.test(`${text} ${lastCustomer.body || ''}`);
        text = `${tr ? "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂" : "Hello, I'm Fikret — Moda Suite Hotel's digital assistant 🙂"}

${text}`;
      }
      if (text) {
        const sent = await safeSendMessage(client, chatId, text, { linkPreview: false });
        if (sent?.id?._serialized) markBotSent(sent.id._serialized);
      }
      await logAutomation('wa_ai_reply', digits, { tools: used, handed_off: handedOff, via: handoff ? 'meta_handoff' : opaque ? 'meta_opaque' : 'fallback' });
    } catch (e) {
      console.error('⚠️ Asistan hatası:', e?.message || e);
    } finally {
      busy.delete(chatId);
    }
  }

  function schedule(chatId, digits, delay = DEBOUNCE_MS, mode = 'normal') {
    clearTimeout(timers.get(chatId));
    timers.set(chatId, setTimeout(() => { timers.delete(chatId); handleChat(chatId, digits, mode); }, Math.max(5000, delay)));
  }

  // whatsapp-bot.mjs 'message_create' olayından: Meta Agent "resepsiyonumuz size dönecek" dediyse Fikret devreye girer.
  function onOutgoing(m) {
    if (!enabled || !apiKey || !m?.fromMe || isBotSent(m.id?._serialized)) return;
    const to = String(m.to || '');
    if (!to || to.endsWith('@g.us') || to.endsWith('@broadcast') || to === 'status@broadcast') return;
    const digits = to.split('@')[0];
    if (internalPhones.has(digits)) return;
    if ((pausedUntil.get(digits) || 0) > Date.now()) return;
    if (isOpaque(m)) { schedule(to, digits, OPAQUE_DELAY_MS, 'opaque'); return; }
    if (!HANDOFF_RE.test(String(m.body || ''))) return;
    schedule(to, digits, HANDOFF_DELAY_MS, 'handoff');
  }

  // Patron komutları ve deneme modu. true dönerse mesaj işlendi demektir.
  async function handleOwnerCommand(m, digits) {
    const body = String(m.body || '').trim();
    const low = body.toLocaleLowerCase('tr-TR');
    if (!(ownerPhones || internalPhones).has(digits) || !low.startsWith('asistan')) return false;
    const reply = async (t) => { const s = await m.reply(t, undefined, { sendSeen: false }); if (s?.id?._serialized) markBotSent(s.id._serialized); };
    if (low === 'asistan aç' || low === 'asistan ac') {
      enabled = true; await logAutomation('wa_ai_switch', 'on', { by: digits });
      await reply('🤖 WhatsApp asistanı AÇILDI. Müşterilere otomatik cevap verecek; siz bir sohbete yazınca o sohbette 6 saat susar.\nKapatmak için: *asistan kapat*');
    } else if (low === 'asistan kapat') {
      enabled = false; await logAutomation('wa_ai_switch', 'off', { by: digits });
      await reply('⏸️ WhatsApp asistanı KAPATILDI. Açmak için: *asistan aç*');
    } else if (low === 'asistan durum') {
      await reply(`🤖 Asistan: ${enabled ? 'AÇIK' : 'KAPALI'}${apiKey ? '' : ' (yapay zeka anahtarı eksik!)'}\nBugün cevap: ${counters.day === ymd(istanbulNow()) ? counters.total : 0}\nDeneme: *asistan: 31 Aralık 2 gece 2 kişi boş oda var mı?*`);
    } else if (/^asistan\s*:/.test(low)) {
      if (!apiKey) { await reply('⚠️ Yapay zeka anahtarı (VERCEL_AI_GATEWAY_API_KEY) bu bilgisayarın .env.local dosyasında yok.'); return true; }
      const q = body.replace(/^asistan\s*:\s*/i, '');
      try {
        const { text, used } = await answer([{ role: 'user', content: q }], digits, 'Deneme');
        await reply(`🧪 *Deneme cevabı*${used.length ? ` (araçlar: ${used.join(', ')})` : ''}\n\n${text || '(boş)'}`);
      } catch (e) { await reply(`⚠️ Deneme hatası: ${e?.message || e}`); }
    } else {
      return false;
    }
    return true;
  }

  // whatsapp-bot.mjs 'message' olayından çağrılır
  async function onMessage(m, digits) {
    if (await handleOwnerCommand(m, digits)) return;
    if (internalPhones.has(digits)) return;
    if (!enabled || !apiKey) return;
    if (m.fromMe || m.isStatus || String(m.from || '').endsWith('@g.us') || String(m.from || '').endsWith('@broadcast')) return;
    schedule(m.from, digits);
  }

  return { loadState, onMessage, onOutgoing, isEnabled: () => enabled, _test: { HANDOFF_RE }, _handle: handleChat };
}
