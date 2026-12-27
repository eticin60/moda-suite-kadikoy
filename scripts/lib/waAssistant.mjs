// Moda Suite — WhatsApp yapay zeka asistanı (otel bilgisayarındaki whatsapp-bot.mjs içinde çalışır).
//
// Ne yapar: Müşteri WhatsApp'tan yazınca otelin tüm bilgisini bilir, rezervasyon takvimine canlı bakıp
// müsait odaları ve gerçek fiyatı (src/utils/pricing.js — site ile aynı kural) söyler, rezervasyon/ödeme
// linkini gönderir. Rezervasyonu kendisi KESİNLEŞTİRMEZ; misafir linkten yapar ya da personele devreder.
//
// Güvenlik kuralları:
// - Varsayılan KAPALI. Patron kendi numarasından bota "asistan aç" / "asistan kapat" / "asistan durum" yazar.
//   "asistan: <soru>" ile kendi numarasından deneme yapılabilir (cevap patrona gelir).
// - Ekip o sohbete yazınca asistan 3 saat susar (Meta AI mesajları hariç); ekip yoksa yazışmayı Fikret yürütür.
// - Şikayet, iade/iptal, özel istek, emin olmadığı her şey → personele devreder, patrona WhatsApp bildirimi gider,
//   o sohbette asistan 12 saat susar.
// - Mesaj içerikleri veritabanına yazılmaz (KVKK); yalnızca sayaç/araç adları loglanır.

import { SUITES_DATA } from '../../src/data/suites.js';
import { nightlyPrice, isHolidayDate, isWeekendDate, HOLIDAY_RATE } from '../../src/utils/pricing.js';

const SITE = 'https://www.modasuitehotel.com/';
// Ücretsiz katman: Claude yok (23 Ara 2026). Kredi alınırsa WA_AI_MODEL=anthropic/claude-sonnet-5.5.
const MODEL = process.env.WA_AI_MODEL || 'openai/gpt-5-mini';
// gpt-5-mini ücretsiz katmanda dakikada 5 istek sınırına takılıyordu → yedek gemini-2.5-flash-lite
const FALLBACK_MODEL = process.env.WA_AI_FALLBACK_MODEL || 'google/gemini-2.5-flash';
const BANK = { holder: 'Gulex Turizm Otelcilik Limited Şirketi', iban: 'TR74 0001 5001 5800 7334 9651 74' };
// Önce Meta'nın WhatsApp yapay zekası genel bilgiyi verir. Meta "resepsiyonumuz / dijital asistanımız size dönecek" deyince
// (HANDOFF_RE) Fikret ~45 sn sonra devreye girer: kendini tanıtır, canlı takvimden net fiyat + müsaitlik verir.
// Yedek: müşterinin son mesajı 10 dk kimseden cevap almazsa da Fikret girer.
const HANDOFF_RE = /(resepsiyon(umuz)?|ekibimiz|dijital asistan(ımız)?|asistanımız|yetkili(miz)?|arkadaşlarımız)[^.!?\n]{0,60}(dön(üş)?|ulaş|iletişime geç|yazacak|bilgi verecek|yardımcı olacak|paylaşacak|bilgilendirecek)|(ekibimize|resepsiyona|yetkilimize) bağla(dım|ndı)|(reception|our team|assistant)[^.!?\n]{0,40}(get back|contact you|reach out|follow up)/i;
const HANDOFF_DELAY_MS = 45000;
const OPAQUE_DELAY_MS = 120000;
// Meta Business Agent mesajları WhatsApp Web'de "desteklenmiyor" olarak gelebilir (gövde boş). Bunlara "opak" deriz.
const KNOWN_TYPES = new Set(['chat', 'image', 'video', 'ptt', 'audio', 'document', 'sticker', 'location', 'vcard', 'multi_vcard', 'revoked']);
const isOpaque = (m) => !String(m?.body || '').trim() && !m?.hasMedia && !KNOWN_TYPES.has(m?.type);
// Meta Business otomatik karşılama / uzakta mesajları insan cevabı sayılmaz (yoksa Fikret 3 saat susuyordu).
// Fikret'in kendi mesajı (kimlik eşleşmese bile) personel cevabı sayılmaz.
const FIKRET_RE = /(ben Fikret|I'm Fikret|Fikret —)/i;
// Fikret "kontrol ediyorum" deyip sonucu vermeden kaldıysa (yarım söz) geri dönüp tamamlar.
const PROMISE_RE = /(kontrol ed|bak[ıi]yorum|bakay[ıi]m|bak[ıi]p d[öo]n|let me check|i'?ll check|checking)/i;
const AUTO_GREETING_RE = /(nasıl yardımcı olabileceğimizi|size nasıl yardımcı olabiliriz|mesajınız için teşekkür|en kısa sürede (size )?dönüş|how can we help|thanks for (your message|reaching out))/i;
// Ekip (insan) bir sohbete yazınca Fikret o sohbette 3 saat susar; ekip yoksa yazışmayı Fikret yürütür.
const HUMAN_QUIET_MS = 3 * 3600000;
const HANDOFF_PAUSE_MS = 12 * 3600000;
const DEBOUNCE_MS = 90000;
const MAX_REPLIES_PER_CHAT_DAY = 30;
const MAX_REPLIES_PER_DAY = 150; // ücretsiz yapay zeka kredisi (~$5/ay) korunur

// ── Pazarlık kuralları (sahip, 23 Ara 2026) ──
// Liste = site fiyatı. Nakitte esneklik var, kartta çok az. Hafta sonu az, yılbaşı dönemi hiç yok.
// Alt sınırın altı → ask_manager (Nurcan Abla). Alt sınır rakamı misafire asla söylenmez.
// Yılbaşı: 30, 31 Aralık ve 1 Ocak geceleri tam yılbaşı fiyatı (indirim yok); dönemin diğer geceleri (28–29 Ara, 2–3 Oca) biraz esnek.
const CASH_FLOOR = { weekday: 0.80, weekdayEmpty: 0.75, weekend: 0.90, holiday: 0.88, holidayPeak: 1.0 };
const CARD_FLOOR = { weekday: 0.95, weekdayEmpty: 0.95, weekend: 1.0, holiday: 0.95, holidayPeak: 1.0 };
const isHolidayPeak = (d) => (d.getMonth() === 11 && (d.getDate() === 30 || d.getDate() === 31)) || (d.getMonth() === 0 && d.getDate() === 1);
const EMPTY_SHARE = 0.6; // o gece satılabilir odaların ≥%60'ı boşsa "çok boş"
const roundUp250 = (n) => Math.ceil(n / 250) * 250;
// Kademeli nakit teklifleri: liste → teklif_1 (~%35 yol) → teklif_2 (~%70 yol) → en_dusuk
const ladder = (list, floor) => {
  const f = Math.min(list, roundUp250(floor));
  const t1 = Math.min(list, Math.max(f, roundUp250(list - (list - f) * 0.35)));
  const t2 = Math.min(t1, Math.max(f, roundUp250(list - (list - f) * 0.7)));
  return { t1, t2, f };
};
// Kısa konaklama (aynı gün birkaç saat; "saatlik" kelimesi YASAK). Oda 2/3/4/9 ucuz grup.
const SHORT = {
  cheapRooms: [2, 3, 4, 9],
  cheap: { cashStart: 3000, cardStart: 3500, cashFloor: 2500, cardFloor: 3000 },
  other: { cashStart: 4000, cardStart: 4500, cashFloor: 3500, cardFloor: 4000 },
  weekendExtra: 500,
};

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

ODALAR: Otelde toplam 10 süit var; Oda 1 uzun dönem kirada, konaklamaya açık 9 süit şunlar (misafire "10 süitli butik otel" denebilir):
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
  Yılbaşı dönemi (28 Aralık – 3 Ocak geceleri) özel dönem fiyatı uygulanır (araç zaten hesaplar).
  GİZLİ: Fiyat farkını, yüzde artışı, "zam", "ek ücret", "normalde şu kadar" gibi ifadeleri misafire ASLA söyleme; sadece nihai fiyatı ver.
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
2. Üslup: şık, sıcak, samimi ama kurumsal — butik otelin Instagram'daki dili gibi. Kısa paragraflar, gerekirse madde işareti,
   *kalın* için tek yıldız. Yerinde ve tatlı emojiler kullan (✨🌿☕🛁🌊💛🙂 gibi; mesaj başına 2-4, abartma).
   Uzun destan yazma. Markdown başlık (#) ve tablo kullanma.
3. Müsaitlik/fiyat sorulunca MUTLAKA check_availability aracını kullan. Tarih/gece/kişi eksikse kısaca sor.
   ÖDEME YÖNTEMİ: Fiyat verdiğin her cevapta, misafir henüz söylemediyse ödeme yöntemini MUTLAKA sor
   ("Ödemeyi nakit mi, kartla mı yoksa havale ile mi düşünüyorsunuz? Nakit ödemede size özel avantaj sağlayabiliyoruz ✨").
   Cevaba göre pazarlıkta nakit veya kart rakamlarını kullan.
   "Bu hafta sonu", "yarın", "31'inde" gibi ifadeleri bugünün tarihine göre hesapla; yıl belirtilmezse en yakın gelecek tarihi al.
   Sonuçta: uygun odaları (kişi sayısına uyanları), toplam fiyatı ve rezervasyon linkini ver. Çok oda varsa en uygun 3-4 tanesini öner.
   Gece gece döküm sadece istenirse. Yılbaşı gecesi varsa kapora alındığını kısaca belirt; fiyatın neden farklı olduğunu, yüzde veya artış ASLA söyleme.
4. Bilgi tabanında OLMAYAN hiçbir şeyi uydurma (fiyat, indirim, hizmet, mesafe, kural). Bilmiyorsan "ekibimize soruyorum"
   de ve handoff_to_staff kullan.
5a. AYLIK / UZUN KONAKLAMA: Hemen devretme, sessiz kalma. Kısa ve sıcak cevap ver: aylık yaklaşık fiyat 2+1 süit ~150.000 TL, 1+1 süit ~110.000 TL
   (yaklaşık; kesin teklifi ekip teyit eder — "yaklaşık" de, indirim/pazarlık verme). Kaç kişi, hangi tarihten itibaren, kaç ay ve
   ödeme şeklini sor. Misafir bilgileri verince veya pazarlık/özel istek gelince handoff_to_staff ile özetle ve "Kesin teklifi ekibimiz iletecek" de.
   Misafir yurt dışındaysa ve mesajla dönüş istiyorsa buna uy, arama önerme.
5b. TÜM TARİH ARALIĞI DOLUYSA (örn. 31 Ara–3 Oca) "boş yok" deyip bırakma: check_availability'yi gece gece/alt aralıklarla yeniden çağır
   (örn. sadece 31 Aralık gecesi, sadece 1–3 Ocak) ve boş olan geceleri/odaları öner ("31 Aralık gecesi için Oda X müsait, ister misiniz?").
5. Şunlarda handoff_to_staff kullan: şikayet, iptal/iade/değişiklik talebi, grup (çok kişili toplu rezervasyon), uzun konaklamada
   pazarlık/özel fiyat, fatura, kayıp eşya, sağlık/acil durum, misafir insanla konuşmak isterse, ödeme yaptım/dekont gönderdim diyorsa,
   oda içinden sipariş/arıza/temizlik isteği, emin olmadığın her durum. Devrettikten sonra misafire kısa bilgi ver
   ("Talebinizi ekibimize ilettim, en kısa sürede dönüş yapacaklar").
6. "Rezervasyonunuz onaylandı", "odanızı ayırdım" gibi sözler ASLA söyleme. Kesinleşme linkten veya personelden olur.
7. Ödeme sorulursa payment_info aracını kullan; IBAN'ı yalnızca araçtan gelen haliyle yaz.
8. Kimlik numarası, kart bilgisi gibi hassas bilgileri WhatsApp'tan isteme; gerekirse ödeme sayfasındaki forma yönlendir.
11. PAZARLIK (müşteriyi kaçırma ama odayı ucuza da verme):
   - Önce her zaman liste (site) fiyatını söyle. İndirimi kendiliğinden verme.
   - Misafir pahalı bulur, indirim ister ya da kararsız kalırsa KADEMELİ in, her mesajda tek adım:
     1. istek → nakit_teklif_1, 2. ısrar → nakit_teklif_2, 3. hâlâ ısrar → nakit_en_dusuk ("son fiyatım" de).
     Adım atlama, araya rakam uydurma; misafir zaten makul bir tutar önerirse (≥ en_dusuk) kabul edebilirsin.
     "Nakit ödemede size özel ... yapabilirim ✨" gibi nakit avantajını açıkça söyle. Kartta sadece kart_en_dusuk'a kadar.
   - Gizli rakamlar önceki mesajlarda görünmez: her pazarlık cevabından ÖNCE aracı (check_availability veya
     short_stay_quote) yeniden çağır ve SADECE araçtaki rakamları kullan; kendi rakamını asla uydurma.
   - check_availability sonucundaki "pazarlik" alanı GİZLİDİR: rakamlarını ve "alt sınır" kavramını misafire asla söyleme.
   - 30, 31 Aralık ve 1 Ocak gecelerinde indirim yok (tam yılbaşı fiyatı). Yılbaşı döneminin diğer gecelerinde (28–29 Aralık,
     2–3 Ocak) biraz esneklik var, hafta sonu esneklik az (araç zaten hesaplar; sadece araçtaki rakamları kullan).
   - Misafirin teklifi en_dusuk'a eşit veya üstündeyse KABUL ET (müdüre sorma), anlaşmayı tamamla.
   - Misafir en_dusuk'un çok altında (ör. yarısı) bir rakam söylerse müdüre sorma; kibarca sıradaki teklif adımını ver.
   - Misafir en_dusuk'a gelmiş, hâlâ biraz daha isterse (yakın bir rakamda ısrar) ask_manager aracını GERÇEKTEN çağır (müdüre sorar; misafire isim verme, "müdürümüz" de),
     misafire "Size özel bir fiyat için müdürümüze soruyorum, birkaç dakika içinde dönüyoruz 🙂" de. Bütçe sorup oyalama.
   - Anlaşma olunca: misafirden ad soyad, geliş saati al; handoff_to_staff ile özetle (oda, tarih, kişi, ANLAŞILAN TUTAR,
     nakit/kart). Pazarlıklı fiyatta site linki gönderme (site liste fiyatını gösterir); "Fiyatınızı not ettim, ekibimiz
     rezervasyonunuzu bu fiyatla kesinleştirip kapora bilgisini iletecek" de. Yılbaşı ve hafta sonu kapora alınır.
12. KISA KONAKLAMA: Misafir "birkaç saat", "kısa süre", "gündüz", "akşam 8-12 arası", "dinlenmek için", "günübirlik",
   "day use" gibi aynı gün kısa kalış istiyorsa short_stay_quote kullan. Asla "saatlik" kelimesini kullanma, "kısa konaklama" de.
   Geliş saati, kaç kişi ve yaklaşık süre öğren. Önce nakit_baslangic / kart_baslangic fiyatını ver; pazarlıkta 11. kuraldaki
   gibi kademeli in (gizli_nakit_teklif_1 → _2 → en_dusuk), altını isterse ask_manager. Çok yardımcı ve hızlı ol: bu misafirler
   acele eder. Kısa konaklamada site linki gönderme; oda seçilince ad soyad + geliş saati al, handoff_to_staff ile ekibe ilet.
   Kimlik ibrazı şart (herkes için), bunu nazikçe hatırlat.
9. Dijital asistan olduğunu gizleme; sorulursa "Ben Fikret, Moda Suite'in dijital asistanıyım; istediğiniz an ekibimiz devreye girer" de.
10. Başka otelleri kötüleme; konu dışı (siyaset vb.) sohbetlere girme, nazikçe otele dön.
13. BAĞLAM FARKINDALIK — Konuşmanın durumuna göre davran:
   - Misafir "sonra ararım/yazarım", "düşüneceğim", "bilahare", "bakacağım", "teşekkürler (kapatma niyetli)", "eyvallah", "sağ ol" dediyse
     ek tanıtım/fiyat/tarih sorma. Kısa ve sıcak bir kapanış yap: "Tabii, dilediğiniz zaman yazabilirsiniz 🙂" veya "Rica ederim, iyi günler dileriz 🌿" gibi.
   - "Tşk", "Teşekkürler", "Thanks" tek başına gelirse bağlama bak: konuşma kapandıysa "Rica ederiz 🙂" de ve BITIR. Sorulmuş bir soru varsa onu cevapla.
   - Meta otomatik asistanı veya sen bilgi verdin, misafir "tamam", "anladım", "not aldım" dediyse yine ek pitch yapma.
   - Yalnızca misafir aktif olarak tarih, fiyat, müsaitlik veya rezervasyon soruyorsa check_availability kullan.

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
      name: 'short_stay_quote',
      description: 'Aynı gün kısa konaklama (birkaç saat) için o gün boş odaları ve başlangıç / en düşük fiyatları verir (en_dusuk GİZLİ).',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD; boşsa bugün' },
          guests: { type: 'integer', description: 'Kişi sayısı (bilinmiyorsa 2)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_manager',
      description: "Misafir en düşük fiyatın da altını isterse veya özel bir pazarlık onayı gerekirse Nurcan Abla'ya (müdür) sorar. Sonrasında ekip sohbete yazar, asistan 2 saat susar.",
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Oda, tarih/saat, kişi, liste fiyat, misafirin teklifi, nakit/kart (Türkçe, 1-3 cümle)' },
          customer_offer: { type: 'number', description: 'Misafirin istediği tutar (TL)' },
        },
        required: ['summary'],
      },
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
  const { client, safeSendMessage, sbGet, logAutomation, supabaseUrl, sbHeaders, apiKey, ownerPhone, notifyPhones, internalPhones, ownerPhones, isOptOutText, markBotSent, isBotSent } = ctx;

  let enabled = false;
  const priceMemo = new Map(); // digits → { at, data, floor } — son fiyat aracı sonucu (turlar arası gizli pazarlık verisi)
  const num = (v) => Number(String(v || '').replace(/[^\d]/g, '')) || 0;
  function rememberPrices(digits, name, result) {
    try {
      let floors = [];
      if (name === 'check_availability') floors = (result.available_rooms || []).map((r) => num(r.pazarlik?.nakit_en_dusuk));
      if (name === 'short_stay_quote') floors = (result.bos_odalar || []).map((r) => num(r.gizli_nakit_en_dusuk));
      floors = floors.filter((n) => n > 0);
      if (floors.length) priceMemo.set(digits, { at: Date.now(), data: result, floor: Math.min(...floors) });
    } catch {}
  }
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
    if (ci < today) { // "6 Ocak" gibi yılsız tarihlerde model geçen yılı seçebiliyor → bir sonraki yıl
      ci.setFullYear(ci.getFullYear() + 1);
      if (ci < today) return { error: 'Geçmiş tarih; misafire hangi tarihi kastettiğini sor.' };
      check_in = ymd(ci);
    }
    const co = new Date(ci); co.setDate(co.getDate() + n);
    const r = await fetch(`${supabaseUrl}/rest/v1/rpc/get_room_availability`, {
      method: 'POST', headers: sbHeaders, body: JSON.stringify({ p_check_in: check_in, p_check_out: ymd(co) }),
    });
    const rows = await r.json();
    if (!r.ok || !Array.isArray(rows)) return { error: 'Takvime şu an ulaşılamadı; personele devret.' };
    const suiteByNo = Object.fromEntries(SUITES_DATA.map((s) => [String(s.roomNum), s]));
    const sellable = rows.filter((x) => suiteByNo[String(x.room_number)] && Number(x.weekday_price) > 0);
    const emptyNight = sellable.length > 0 && sellable.filter((x) => x.is_available).length / sellable.length >= EMPTY_SHARE;
    const rooms = rows
      .filter((x) => suiteByNo[String(x.room_number)] && Number(x.weekday_price) > 0)
      .map((x) => {
        const s = suiteByNo[String(x.room_number)];
        let total = 0; let holidayNights = 0; let cashMin = 0; let cardMin = 0; const perNight = [];
        for (let i = 0; i < n; i++) {
          const d = new Date(ci); d.setDate(d.getDate() + i);
          const p = nightlyPrice(x.weekday_price, x.weekend_price, d);
          const kind = isHolidayPeak(d) ? 'holidayPeak' : isHolidayDate(d) ? 'holiday' : isWeekendDate(d) ? 'weekend' : emptyNight ? 'weekdayEmpty' : 'weekday';
          cashMin += p * CASH_FLOOR[kind]; cardMin += p * CARD_FLOOR[kind];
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
          pazarlik: (() => { const L = ladder(total, cashMin); return { gizli: true, nakit_teklif_1: tl(L.t1), nakit_teklif_2: tl(L.t2), nakit_en_dusuk: tl(L.f), kart_en_dusuk: tl(Math.min(total, roundUp250(cardMin))) }; })(),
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

  async function toolShortStay({ date, guests }) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : ymd(istanbulNow());
    const res = await toolCheckAvailability({ check_in: day, nights: 1, guests });
    if (res.error) return res;
    const d = new Date(`${day}T12:00:00`);
    const extra = isWeekendDate(d) ? SHORT.weekendExtra : 0;
    const holiday = isHolidayDate(d);
    return {
      tarih: res.check_in,
      not: 'Kısa konaklama: aynı gün birkaç saat. "Saatlik" deme. gizli_* rakamları misafire söyleme. Kimlik şart. Kısa konaklamada site linki YOK: oda + ad soyad + geliş saati alıp handoff_to_staff ile ekibe ilet.',
      bos_odalar: res.available_rooms.map((r) => {
        const no = Number(String(r.room).replace(/\D/g, ''));
        const t = SHORT.cheapRooms.includes(no) ? SHORT.cheap : SHORT.other;
        const bump = holiday ? 1000 : 0; // yılbaşı döneminde kısa konaklama da daha yüksek
        return {
          oda: r.room, ad: r.name, sayfa: r.room_page, en_fazla_kisi: r.max_guests,
          nakit_baslangic: tl(t.cashStart + extra + bump), kart_baslangic: tl(t.cardStart + extra + bump),
          ...(() => { const L = ladder(t.cashStart + extra + bump, t.cashFloor + (holiday ? bump : 0)); return { gizli_nakit_teklif_1: tl(L.t1), gizli_nakit_teklif_2: tl(L.t2), gizli_nakit_en_dusuk: tl(L.f) }; })(),
          gizli_kart_en_dusuk: tl(t.cardFloor + (holiday ? bump : 0)),
        };
      }),
      dolu_odalar: res.full_rooms,
    };
  }

  async function toolAskManager(digits, contactName, { summary, customer_offer }) {
    pausedUntil.set(digits, Date.now() + 2 * 3600000);
    await logAutomation('wa_ai_pause', digits, { reason: 'ask_manager' });
    const msg = [
      '💬 *Fikret pazarlık onayı istiyor*',
      `👤 ${contactName || 'Misafir'} · +${digits}`,
      `📝 ${String(summary || '').slice(0, 500)}`,
      customer_offer ? `💰 Misafirin teklifi: ${tl(customer_offer)}` : '',
      `👉 Uygunsa/değilse misafire siz yazın: https://wa.me/${digits}`,
      '🤖 Fikret bu sohbette 2 saat susuyor.',
    ].filter(Boolean).join('\n');
    for (const ph of [ownerPhone, ...(notifyPhones || [])]) {
      try {
        const wid = await client.getNumberId(ph);
        if (wid) await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
      } catch (e) { console.error('⚠️ Müdür sorusu gönderilemedi:', e?.message || e); }
    }
    return { ok: true, note: 'Nurcan Abla\'ya soruldu. Misafire kibarca birkaç dakika içinde dönüleceğini söyle; rakam verme.' };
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
    // Gizli kimlikli (@lid / kullanıcı adı) misafirlerde "digits" telefon değildir: gerçek numarayı çöz, çözülemezse uydurma numara/link verme.
    let phone = /^\d{10,13}$/.test(digits) ? digits : '';
    if (!phone) {
      try {
        const [res] = await client.getContactLidAndPhone([`${digits}@lid`]);
        const pn = String(res?.pn || '').split('@')[0].replace(/\D/g, '');
        if (pn && pn !== digits) phone = pn;
      } catch {}
    }
    const who = `${contactName || 'Misafir'}${phone ? ` · +${phone}` : ' · (numara görünmüyor, WhatsApp kullanıcı adı)'}`;
    const msg = [
      '🙋 *WhatsApp asistanı devrediyor*',
      `👤 ${who}`,
      `📌 ${String(reason || '').slice(0, 120)}`,
      `📝 ${String(summary || '').slice(0, 500)}`,
      phone ? `💬 Sohbet: https://wa.me/${phone}` : `💬 Sohbet: WhatsApp'ta "${contactName || 'bu misafir'}" adıyla arayın (Fikret'e "${contactName || 'bu müşteriyle'} ile konuş" da diyebilirsiniz).`,
      '🤖 Fikret bu sohbette 12 saat susacak; siz yazınca da 3 saat susar.',
    ].join('\n');
    for (const ph of [ownerPhone, ...(notifyPhones || [])]) {
      try {
        const wid = await client.getNumberId(ph);
        if (wid) await safeSendMessage(client, wid._serialized, msg, { linkPreview: false });
      } catch (e) { console.error('⚠️ Devir bildirimi gönderilemedi:', e?.message || e); }
    }
    return { ok: true, note: 'Personele iletildi. Misafire kısa bilgi ver.' };
  }

  // ── Model çağrısı ──
  // Türkçe mi? Aksansız yazılmış Türkçe ("musaitlik ogrenebilir miyim") İngilizce sayılmasın.
  const TR_WORDS = /\b(merhaba|selam|fiyat\w*|oda\w*|gece|kisi|rezervasyon\w*|musait\w*|miyim|misiniz|musunuz|lutfen|icin|kac|var|mi|mu|ogren\w*|tesekkur\w*|nasil|nerede|bilgi\w*|ucret\w*|mutfakli|suit|tarih\w*|yarin|bugun|aksam|ne kadar|kalmak|konaklama|jakuzi\w*)\b/i;
  function isTurkishText(s) { return /[çğışöüÇĞİŞÖÜ]/.test(String(s || '')) || TR_WORDS.test(String(s || '')); }

  async function callModel(messages, model = MODEL, extra = {}) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools: TOOLS, temperature: 0.3, max_tokens: 4000, ...extra }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (model !== FALLBACK_MODEL) return callModel(messages, FALLBACK_MODEL);
      throw new Error(`AI ${r.status}: ${JSON.stringify(data).slice(0, 200)}`);
    }
    return data.choices?.[0]?.message;
  }

  async function answer(history, digits, contactName, imageUrl = '') {
    const now = istanbulNow();
    const weekday = now.toLocaleDateString('tr-TR', { weekday: 'long' });
    const messages = [{ role: 'system', content: SYSTEM(ymd(now), weekday) }, ...history];
    // Misafir fotoğraf attıysa modele görselin kendisini göster (son kullanıcı mesajına eklenir).
    if (imageUrl) {
      for (let i = messages.length - 1; i > 0; i -= 1) {
        if (messages[i].role === 'user' && typeof messages[i].content === 'string') {
          messages[i] = { role: 'user', content: [{ type: 'text', text: messages[i].content }, { type: 'image_url', image_url: { url: imageUrl } }] };
          break;
        }
      }
      messages.splice(1, 0, { role: 'system', content: 'Misafir bir FOTOĞRAF gönderdi ve sen onu görüyorsun; "göremiyorum" deme, ne olduğunu anlayıp isteğine yardımcı ol (oda/arıza/ürün/yer/menü vb.). Kimlik, pasaport veya kart ise: numaraları/bilgileri ASLA tekrar yazma; "Kimlik bilgileri girişte resepsiyonda alınır, buradan göndermenize gerek yok 🙂" de. Dekont/ödeme görseliyse: "Dekontunuzu aldık, ekibimiz kontrol edip dönecek" de ve handoff_to_staff ile ilet.' });
    }
    // Konaklayan misafir tespiti: numara aktif (checked_in) bir rezervasyona aitse tanıtım/satış yapma, odadaki isteği çöz.
    try {
      const mine = await toolMyReservation(digits);
      const stay = mine?.found ? mine.reservations.find((x) => x.status === 'konaklıyor') : null;
      if (stay) {
        messages.splice(1, 0, { role: 'system', content: `DURUM: Bu kişi ŞU AN otelde konaklıyor (${stay.room}, çıkış ${stay.check_out}). Kendini tanıtma/otel tanıtımı/satış/rezervasyon linki YAPMA. Oda numarasını SORMA, biliyorsun (${stay.room}). Havlu, tuvalet kağıdı, temizlik, arıza, oda servisi, kahvaltı gibi istekleri doğrudan handoff_to_staff ile ilet (özette oda numarası olsun), misafire kısaca "Talebinizi ilettim, kısa sürede ${stay.room}'a ulaşacak 🙂" de. Tek mesajla bitir.` });
      }
    } catch {}
    const memo = priceMemo.get(digits);
    if (memo && Date.now() - memo.at < 3 * 3600000) {
      messages.splice(1, 0, { role: 'system', content: `GİZLİ SON FİYAT VERİSİ (bu sohbette en son araçtan gelen; misafire rakamları/alt sınırı söyleme, pazarlıkta SADECE bunları kullan, tarih/oda değiştiyse aracı yeniden çağır): ${JSON.stringify(memo.data).slice(0, 6000)}` });
    }
    const used = [];
    let handedOff = false;
    for (let step = 0; step < 5; step++) {
      const msg = await callModel(messages);
      if (!msg) throw new Error('AI boş yanıt');
      const calls = msg.tool_calls || [];
      if (!calls.length) {
        const clean = (t) => { t = String(t || '').trim(); return /^tool_code|print\(|default_api\./.test(t) ? '' : t; };
        let text = clean(msg.content);
        // "Kontrol ediyorum / bakıyorum" deyip aracı çağırmadan bitirirse misafir cevapsız kalıyordu (23 Ara, 0028): bir kez aracı zorla.
        if (text && !used.length && step < 4 && PROMISE_RE.test(text)) {
          messages.push({ role: 'assistant', content: text });
          messages.push({ role: 'system', content: 'Misafire "kontrol ediyorum" deyip araç çağırmadan bitiremezsin. ŞİMDİ uygun aracı (check_availability / short_stay_quote) çağır ve sonucu tek mesajda ver. "Kontrol ediyorum" cümlesini tekrar yazma.' });
          continue;
        }
        if (!text) { // bazı modeller araçtan sonra boş/bozuk dönebiliyor: yedek modelle, sonra araçsız bir kez daha dene
          const m2 = await callModel(messages, FALLBACK_MODEL).catch(() => null);
          text = m2?.tool_calls?.length ? '' : clean(m2?.content);
        }
        if (!text) {
          const m4 = await callModel(messages, MODEL, { tool_choice: 'none' }).catch(() => null);
          text = clean(m4?.content);
        }
        // Güvenlik ağı: o sohbetteki en düşük nakit fiyatın altında bir oda fiyatı yazdıysa göndermeyiz → müdüre sorulur.
        const m3 = priceMemo.get(digits);
        if (text && m3 && !handedOff) {
          const lastUser = String([...messages].reverse().find((x) => x.role === 'user')?.content || '');
          const said = new Set([...lastUser.matchAll(/\d[\d.,]*/g)].map((x) => num(x[0])));
          const amounts = [...text.matchAll(/₺\s?(\d{1,3}(?:[.,]\d{3})+|\d{4,6})|(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s?(?:₺|TL|tl|TRY)/g)].map((x) => num(x[1] || x[2])).filter((n) => n >= 1000 && n < 200000 && !said.has(n));
          if (amounts.some((n) => n < m3.floor)) {
            await toolAskManager(digits, contactName, { summary: `Fikret taban altı bir fiyat yazmak üzereydi, engellendi. Taslak: ${text.slice(0, 300)}` });
            return { text: 'Size özel bir fiyat için müdürümüze soruyorum, birkaç dakika içinde dönüyoruz 🙂', used: [...used, 'floor_guard'], handedOff: true };
          }
        }
        return { text, used, handedOff };
      }
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls, ...(msg.reasoning_details ? { reasoning_details: msg.reasoning_details } : {}) });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
        const name = c.function?.name;
        used.push(name);
        let result;
        try {
          if (name === 'check_availability') { result = await toolCheckAvailability(args); rememberPrices(digits, name, result); }
          else if (name === 'payment_info') result = toolPaymentInfo(args);
          else if (name === 'my_reservation') result = await toolMyReservation(digits);
          else if (name === 'short_stay_quote') { result = await toolShortStay(args); rememberPrices(digits, name, result); }
          else if (name === 'ask_manager') { result = await toolAskManager(digits, contactName, args); handedOff = true; }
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
      const force = mode === 'force'; // patron/Fikret "bu müşteriyle konuş" dedi: açma/duraklatma/personel-yazdı kontrolleri atlanır
      if ((!enabled && !force) || !apiKey) return;
      if (!force && (pausedUntil.get(digits) || 0) > Date.now()) return;
      const chat = await client.getChatById(chatId);
      const msgs = await chat.fetchMessages({ limit: 16 });
      if (!msgs.length) return;
      const last = msgs[msgs.length - 1];
      // Meta Agent "ekibimiz size dönecek" dediyse devral. message_create kaçsa bile (normal moddan) yakalanır; son 30 dk.
      const handoff = last.fromMe && !isBotSent(last.id?._serialized) && HANDOFF_RE.test(String(last.body || ''))
        && (mode === 'handoff' || Date.now() - last.timestamp * 1000 < 30 * 60000);
      if (handoff && mode !== 'handoff' && Date.now() - last.timestamp * 1000 < HANDOFF_DELAY_MS) { schedule(chatId, digits, HANDOFF_DELAY_MS, 'handoff'); return; }
      const opaque = last.fromMe && isOpaque(last);
      const promise = last.fromMe && (isBotSent(last.id?._serialized) || FIKRET_RE.test(String(last.body || ''))) && PROMISE_RE.test(String(last.body || '')) && Date.now() - last.timestamp * 1000 < 6 * 3600000;
      if (promise && mode !== 'promise') { schedule(chatId, digits, 20000, 'promise'); return; }
      if (opaque && mode !== 'opaque') { schedule(chatId, digits, OPAQUE_DELAY_MS, 'opaque'); return; }
      if (last.fromMe && !handoff && !opaque && !promise && !force) { logAutomation('wa_ai_skip', digits, { why: 'staff_replied', mode }).catch(() => {}); return; } // biri zaten cevap verdi
      // Meta Agent'ın "ekibimize bağladım" demesinden ÖNCEKİ işletme mesajları Meta'nın kendi cevaplarıdır, personel yazdı sayılmaz.
      let hIdx = -1; msgs.forEach((m, i) => { if (m.fromMe && !isBotSent(m.id?._serialized) && HANDOFF_RE.test(String(m.body || ''))) hIdx = i; });
      const humanMsgs = msgs.filter((m, i) => i > hIdx && m.fromMe && !isOpaque(m) && !isBotSent(m.id?._serialized) && !AUTO_GREETING_RE.test(String(m.body || '')) && !FIKRET_RE.test(String(m.body || '')) && !HANDOFF_RE.test(String(m.body || '')) && Date.now() - m.timestamp * 1000 < HUMAN_QUIET_MS);
      if (!handoff && !force && humanMsgs.length) { // personel yakın zamanda yazdı: sessizlik dolunca tekrar bak
        logAutomation('wa_ai_skip', digits, { why: 'staff_recent', mode }).catch(() => {});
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
      // Son mesaj asistan (Meta/personel) ise bazı modeller boş döner: açık bir cevap görevi ver.
      if (force) history.push({ role: 'user', content: '[Otel içi not — misafir yazmadı] Patron bu sohbeti sana devretti: misafirle şimdi sen konuş ve satışı yönet. Misafirin son mesajına cevap ver; konuşma yeni ise kısaca kendini tanıt, giriş-çıkış tarihi ve kişi sayısını sor. Aynı şeyi tekrar etme, cevaplanmış soruyu yeniden sorma.' });
      else if (history[history.length - 1].role === 'assistant') history.push({ role: 'user', content: '[Otel içi not — misafir yazmadı] Misafirin son sorusuna şimdi cevap ver (Meta/personel mesajını tekrarlama). Fiyat/müsaitlik soruyorsa ve tarih yoksa tarih ile kişi sayısını sor.' });
      if (opaque) {
        history.push({ role: 'user', content: `[Otel içi not — misafir yazmadı] Meta'nın otomatik asistanı misafire cevap verdi ama içeriği sana görünmüyor.
ÖNCELİKLE misafirin SON mesajına bak:
- "sonra ararım/yazarım", "bilahare", "düşüneceğim", "tamam", "anladım", "not aldım", "tşk", "teşekkürler", "thanks", "eyvallah", "sağ ol" GİBİ KAPATMA veya TEŞEKKÜR mesajıysa: SADECE "SKIP" yaz. Ek pitch yapma.
- Misafir AKTİF OLARAK fiyat, tarih, müsaitlik, rezervasyon soruyorsa: Devreye gir, kendini tanıt, check_availability kullan.
- Misafir sadece selam verdiyse veya genel bilgi istediyse: SADECE "SKIP" yaz.` });
      }
      if (promise) {
        history.push({ role: 'user', content: `[Otel içi not — misafir yazmadı] Önceki mesajında misafire kontrol edeceğini söyledin ama sonucu vermedin. ŞİMDİ uygun aracı çağır ve net müsaitlik + fiyatı tek mesajda ver. Kendini tekrar tanıtma; kısaca "Beklettiğim için kusura bakmayın" (misafirin dilinde) diye başla.` });
      }
      if (handoff) {
        history.push({ role: 'user', content: `[Otel içi not — misafir yazmadı] Meta'nın otomatik asistanı misafire genel bilgi verdi ve "resepsiyon / dijital asistan size dönecek" dedi. Şimdi sen devreye giriyorsun.
ÖNCELİKLE misafirin SON mesajına bak:
- "sonra ararım/yazarım", "bilahare", "düşüneceğim", "tamam teşekkürler", "eyvallah", "sağ ol" GİBİ KAPATMA NİYETLİ mesajsa: Kendini KISA tanıt ("Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂 Dilediğiniz zaman yazabilirsiniz, iyi günler dileriz 🌿") ve BİTİR. Araç çağırma, fiyat/tarih sorma, ek bilgi verme.
- "Tşk", "Teşekkürler", "Thanks" GİBİ KISA TEŞEKKÜR mesajıysa: "Rica ederiz 🙂" de ve BİTİR. Kendini tanıtmana bile gerek yok.
- Misafir AKTİF OLARAK fiyat, tarih, müsaitlik, rezervasyon soruyorsa: Kendini tanıt, check_availability kullan, net fiyat ve rezervasyon linki ver.
Meta'nın söylediklerini tekrar etme.` });
      }
      await chat.sendStateTyping().catch(() => {});
      // Son müşteri mesajı fotoğrafsa (son 15 dk) görseli de modele ver (4 MB üstü atlanır).
      let imageUrl = '';
      try {
        if (lastCustomer.type === 'image' && Date.now() - lastCustomer.timestamp * 1000 < 15 * 60000) {
          const media = await lastCustomer.downloadMedia();
          if (media?.data && /^image\//.test(media.mimetype || '') && media.data.length < 5_500_000) imageUrl = `data:${media.mimetype};base64,${media.data}`;
        }
      } catch {}
      const { text: rawText, used, handedOff } = await answer(history, digits, contactName, imageUrl);
      // Cevap hazırlanırken personel yazdıysa gönderme
      const fresh = await chat.fetchMessages({ limit: 3 });
      if (fresh.some((m) => m.fromMe && !isOpaque(m) && !isBotSent(m.id?._serialized) && m.timestamp >= last.timestamp && m.id?._serialized !== last.id?._serialized)) return;
      if (opaque && /^\W*SKIP\W*$/i.test(rawText || '')) { logAutomation('wa_ai_skip', digits, { why: 'model_skip' }).catch(() => {}); return; }
      let text = rawText;
      // Model 3 denemede de boş döndüyse misafir cevapsız kalmasın: ekibe devret + kısa bekletme mesajı.
      let emptyHandoff = false;
      if (!text && !handedOff && !opaque) {
        emptyHandoff = true;
        const en = !isTurkishText(lastCustomer.body);
        await toolHandoff(digits, contactName, { reason: 'Fikret cevap üretemedi (AI boş döndü)', summary: `Son mesaj: ${String(lastCustomer.body || `[${lastCustomer.type}]`).slice(0, 300)}` }).catch(() => {});
        // Meta zaten "ekibimize bağladım" dediyse aynı şeyi tekrarlama: tarih/kişi sor.
        text = en ? 'Which dates and how many guests should I check for? 🙂' : 'Hangi tarihler ve kaç kişi için bakalım? 🙂';
      }
      // Misafir dijital asistanla konuştuğunu bilmeli: sohbette Fikret daha önce yazmadıysa tanıtım zorunlu.
      if (text && !/Fikret/i.test(text) && !msgs.some((m) => isBotSent(m.id?._serialized) || (m.fromMe && FIKRET_RE.test(String(m.body || ''))))) {
        const tr = isTurkishText(`${text} ${lastCustomer.body || ""}`);
        text = `${tr ? "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂" : "Hello, I'm Fikret — Moda Suite Hotel's digital assistant 🙂"}

${text}`;
      }
      // Güvenlik ağı: yüzde artış / zam / ek ücret cümleleri misafire gitmez (sahip kuralı, 24 Ara).
      if (text) {
        const BAD = /(%\s?\d+|\d+\s?%|yüzde\s?\d+|\bartış|\bzam(m[ıi])?\b|ek ücret|fiyat farkı|surcharge|price increase|increased by|markup)/i;
        text = text.split('\n').map((ln) => (BAD.test(ln) ? ln.split(/(?<=[.!?])\s+/).filter((x) => !BAD.test(x)).join(' ') : ln)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
      }
      if (text) {
        // linkPreview:true — ödeme/durum linki yollarsak WhatsApp'ta site logosu/önizlemesi görünsün (index.html OG etiketleri).
        const sent = await safeSendMessage(client, chatId, text, { linkPreview: true });
        if (sent?.id?._serialized) markBotSent(sent.id._serialized);
      }
      await logAutomation('wa_ai_reply', digits, { tools: used, handed_off: handedOff || emptyHandoff, empty_ai: emptyHandoff, chars: (rawText || '').length, via: handoff ? 'meta_handoff' : opaque ? 'meta_opaque' : 'fallback' });
    } catch (e) {
      console.error('⚠️ Asistan hatası:', e?.message || e);
      logAutomation('wa_ai_error', digits, { msg: String(e?.message || e).slice(0, 300) }).catch(() => {});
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
    if (!HANDOFF_RE.test(String(m.body || ''))) { clearTimeout(timers.get(to)); timers.delete(to); return; } // ekip yazdı: Fikret susar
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

  // Açılışta (güncelleme/yeniden başlatma) son 2 saatte cevapsız kalan müşteri sohbetlerini yeniden değerlendir.
  // Normal kurallar geçerli: personel yazdıysa yine susar; handleChat kendi kontrollerini yapar.
  async function catchUp(resolveDigits) {
    if (!enabled || !apiKey) return 0;
    let n = 0;
    try {
      const chats = await client.getChats();
      for (const chat of chats.slice(0, 40)) {
        const id = chat.id?._serialized || '';
        if (chat.isGroup || id.endsWith('@g.us') || id.endsWith('@broadcast') || id === 'status@broadcast') continue;
        const last = chat.lastMessage;
        const stalePromise = last?.fromMe && FIKRET_RE.test(String(last.body || '')) && PROMISE_RE.test(String(last.body || '')) && Date.now() - last.timestamp * 1000 < 6 * 3600000;
        if (!last || (last.fromMe && !stalePromise) || Date.now() - last.timestamp * 1000 > (stalePromise ? 6 : 2) * 3600000) continue;
        const digits = (await resolveDigits(last).catch(() => '')) || id.split('@')[0].replace(/\D/g, '');
        if (!digits || internalPhones.has(digits)) continue;
        schedule(id, digits, 15000 + n * 20000);
        n += 1;
      }
    } catch (e) { console.error('⚠️ Asistan açılış taraması:', e?.message || e); }
    if (n) logAutomation('wa_ai_catchup', String(n), {}).catch(() => {});
    return n;
  }

  // Fikret (ekip içi) "bu müşteriyle konuş" dediğinde: müşteri asistanını zorla çalıştırır, gönderilen cevabı döner.
  async function engage(chatId, digits) {
    const since = Date.now() / 1000 - 3;
    await handleChat(chatId, digits, 'force');
    const chat = await client.getChatById(chatId);
    const msgs = await chat.fetchMessages({ limit: 4 });
    const sent = [...msgs].reverse().find((x) => x.fromMe && isBotSent(x.id?._serialized) && x.timestamp >= since);
    return sent ? { sent: true, text: String(sent.body || '').slice(0, 500) } : { sent: false };
  }

  return { loadState, onMessage, onOutgoing, catchUp, engage, isEnabled: () => enabled, _test: { HANDOFF_RE }, _handle: handleChat, _answer: answer };
}
