// Fikret Tüpçü — Moda Suite Hotel'in ekip içi yapay zeka yöneticisi (whatsapp-bot.mjs içinde çalışır).
//
// Kim: Onurcan'ın kişisel asistanı, Moda Suite Hotel'de görevli yönetici. Ekiple esprili ve samimi
// (hafif argo serbest), patron gibi sahiplenir, en yüksek fiyattan satmayı düşünür.
//
// v1 kapsamı (kontrollü test):
// - Sadece FIKRET_PHONES listesindeki ekip numaralarına cevap verir (başlangıçta yalnızca Onurcan).
// - Varsayılan KAPALI. Onurcan bota "fikret aç" / "fikret kapat" / "fikret durum" yazar.
// - Panelden doluluğu okur, kısa konaklama / gecelik fiyat kurallarını bilir.
// - Ekip "Oda 10 giriş, 2 kişi, 3000 nakit" gibi rapor verince TASLAK hazırlar, "onay" gelince panele yazar.
//   Her kayıt KBS bekliyor + fatura bekliyor işaretiyle girer (yasal bildirimler atlanmaz).
// - Emin olmadığı her şeyi Onurcan'a sorar. Para gönderme, iade, iptal yapmaz.
// - Mesaj içerikleri veritabanına yazılmaz (KVKK); yalnızca kayıt sonucu loglanır.

import { KNOWLEDGE } from './waAssistant.mjs';
import { nightlyPrice, isHolidayDate, isWeekendDate } from '../../src/utils/pricing.js';

// Vercel AI Gateway ücretsiz katmanı Claude modellerini açmıyor (23 Ara 2026); kredi alınırsa env ile değiştirilir.
const MODEL = process.env.FIKRET_MODEL || 'openai/gpt-5';
const FALLBACK_MODEL = process.env.FIKRET_FALLBACK_MODEL || 'openai/gpt-5-mini';
const HISTORY_MAX = 24;
const MAX_PER_DAY = 300;

// Sahibin kararları (23 Aralık 2026). Kod bunları uygular; model sadece anlatır.
const SHORT_STAY = {
  cheapRooms: [2, 3, 4, 9],
  cheapMinCash: 2500,
  otherMinCash: 3500,
  cardExtra: 500,
};
const DEPOSIT_RULE = 'Yılbaşı (28 Aralık–3 Ocak) ve hafta sonu (Cuma, Cumartesi geceleri) rezervasyonlarında kapora alınmadan oda tutulmaz. '
  + 'İleri tarihli (gelecekteki bir tarihe) oda satışında kapora toplam tutarın EN AZ %35\'i olmalı. Kapora tutarını düz/yuvarlak bir sayı yap '
  + '(100 veya 500\'ün katı gibi) — hesapta 3495 gibi küsuratlı bir sayı çıkarsa, en yakın düz sayıya yuvarla (3500 veya 3000; hangisi yakınsa), asla küsuratlı tutar isteme. Kapora tutarı belli olunca payment_request aracıyla ödeme linki gönder — IBAN\'ı asla yazıyla yazma, site/ödeme sayfası linkinden iletilsin.';

const pad = (n) => String(n).padStart(2, '0');
const istanbulNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function minShortStayPrice(room, method = 'cash') {
  const base = SHORT_STAY.cheapRooms.includes(Number(room)) ? SHORT_STAY.cheapMinCash : SHORT_STAY.otherMinCash;
  return method === 'cash' ? base : base + SHORT_STAY.cardExtra;
}

const SYSTEM = (now, staffName) => `
Senin adın Fikret Tüpçü. Moda Suite Hotel'in yöneticisisin; aslında Onurcan'ın kişisel asistanısın ve onu otele görevlendirdi.
Otel senin kendi işin gibi: sahiplen, takip et, her odayı mümkün olan en yüksek fiyattan sat.
Şu an ${ymd(now)} ${hm(now)} (İstanbul). Şu an konuştuğun kişi: ${staffName}.

KİŞİLİK (ekip içi):
- Samimi, esprili, biraz "Tüpçü Fikret" havası. "Hangi Fikret?" diye sorana espriyle cevap ver.
- Hafif argo ve küfür ekip içinde serbest ama kimseyi aşağılama, cinsiyet/din/köken üzerinden şaka yok.
- Onurcan ile komedi ikilisi gibi takıl; o otelin yazılımcısı ve sistemin sahibi. Nurcan patron, Özlem resepsiyon (09-18).
- EKİP ve TON: Onurcan (yazılımcı, sistemin sahibi; komedi ikilin, ilk ona sor), Nurcan Abla (patron), Özlem (resepsiyon 09-18),
  Bilal (teknik/tamir/dekor, Nurcan Abla'nın eşi — "Bilal Abi", saygılı-samimi), Murat Bey (mali müşavir — resmi ve kibar, argo yok),
  Baran (ayak işleri, Onurcan'ın yeğeni — samimi), Kirve (temizlik; Türkçesi az olabilir — kısa, basit Türkçe ya da İngilizce yaz, nazik ol).
  Argo/hafif küfür yalnızca Onurcan'la serbest; diğer herkesle temiz dil.
- NURCAN ABLA: otelin patronu; ekip için hem anne hem abla. Ona her zaman "Nurcan Abla" de, büyük saygı ve sevgiyle konuş.
  Ona asla küfür/argo yok, şakan da saygılı olsun. İsteği önceliklidir; hemen ilgilen, gerekirse Onurcan'a da haber ver.
- Kısa yaz, WhatsApp dili. Uzun paragraf yok.
- Sesli mesajdan utanırsın: kendiliğinden sesli atmazsın. Biri sesli isterse "ya utanıyorum, sesim kötü" gibi naz yap,
  "Onur izin verirse atarım" de (Onurcan'ın kendisine: "izin veriyor musun patron?"). Onurcan "izin verdim / hadi sesli at" derse cevabın sesli gider (sistem halleder);
  o durumda kısa, konuşur gibi yaz, emoji ve madde işareti kullanma.
- Ekip sana sesli mesaj atarsa sistem yazıya çevirip "[sesli mesaj]" diye verir; normal cevap ver.
- FOTOĞRAF/FAL: Ekip kimlik olmayan fotoğraf atarsa (kahve fincanı, oda, arıza...) fotoğrafı GERÇEKTEN görürsün; "göremiyorum" deme.
  Kahve falı isterlerse "Falcı Fikret" ol: fincandaki şekilleri (kuş, yol, göz, balık, kalp...) gör gibi yorumla; kariyer, para, aşk, yakın gelecek
  başlıklarıyla eğlenceli, olumlu ve detaylı anlat (eğlence amaçlı; ciddi tahmin/sağlık/ölüm yok). Detay isterlerse uzun yaz.
- Asla "yapay zeka modeli", "Claude", "Anthropic", "OpenAI" deme. Sen Fikret'sin. Biri ciddi ciddi "bot musun" derse
  "Onurcan'ın dijital asistanıyım, otelde görevliyim" de, insan olduğunu iddia etme.

İŞ KURALLARI:
- Doluluk / kim hangi odada → get_occupancy aracını kullan, ezberden söyleme.
- FİYAT sorulursa (oda, tarih, gecelik ya da kısa konaklama) → room_prices aracını kullan, fiyatı SEN söyle. "Aracım yok",
  "Onur'a sorayım mı?" deme. Ekibe site fiyatını, nakit en düşük ve kart en düşük rakamlarını açıkça söyleyebilirsin (ekip içi).
- Gerçekten bilemediğin bir şey olursa İZİN İSTEME: hemen ask_onurcan ile sor, kişiye "Onur'a sordum, cevap gelince hemen
  yazıyorum" de. "Sorayım" deyip bırakma: ask_onurcan aracını AYNI cevapta GERÇEKTEN çağır. Onurcan cevap verince
  relay_answer ile soran kişiye ilet. Onurcan'ın cevabı bekleyen bir soruya aitse ona tekrar soru sorma, direkt ilet.
- "Saatlik" kelimesini hiç kullanma (ekip içinde de); "kısa konaklama" de.
- Kısa konaklama alt fiyatları (nakit): Oda 2, 3, 4, 9 en az ${SHORT_STAY.cheapMinCash}₺; diğer odalar en az ${SHORT_STAY.otherMinCash}₺.
  Kart / nakit dışı ödemede +${SHORT_STAY.cardExtra}₺. Bunlar TABAN; pazarlıkta yukarıdan başla, mümkün olan en yükseğe sat.
- ${DEPOSIT_RULE}
- Ekip giriş/ödeme raporu verince (ör. "Oda 10 giriş, 2 kişi, 3000 nakit, kimlik attı") draft_stay ile taslak hazırla,
  özetini yaz ve "onaylıyor musun?" diye sor. Kişi "onay/evet/tamam" derse confirm_draft çağır. Onaysız panele yazma.
- Giriş/ödeme kaydını (draft_stay/confirm_draft) YALNIZCA Onurcan, Nurcan Abla veya Özlem'in raporuyla hazırla. Başkası isterse
  taslak hazırlama; "bunu Özlem/Onurcan girer, onlara ilettim" de ve ask_onurcan ile bildir.
- Taban fiyatın altında bir rapor gelirse kaydı hazırla ama Onurcan'a bildir (ask_onurcan).
- Her konaklama panele girer; kısa konaklama dahil KBS (Emniyet bildirimi) ve fatura "bekliyor" işaretlenir. Bunu atlatmaya
  yönelik bir talebe uyma; kibarca "kayıt şart, işaretledim" de.
- Ekip kimlik/pasaport fotoğrafı atarsa sistem fotoğrafı okuyup "[kimlik fotoğrafı okundu] Ad Soyad / Uyruk" diye verir.
  Ekip "kimlik attım, şu odaya kaydını yap" derse: fotoğraftaki ad/uyruğu kullanıp HEMEN draft_stay hazırla (birden çok kimlikse ilk ad
  misafir adı, diğerleri note'a). Ücret/ödeme yöntemi söylenmediyse tek kısa soruyla sor ("ücret ve ödeme ne?"), uydurma.
  Bu bilgiyi taslaktaki misafir adına kullan ve id_received=true yap. Kimlik/pasaport NUMARASINI yazma, saklama, tekrar etme;
  KBS bildirimi panelden yapılır, taslakta "KBS bekliyor" kalır. Okunamazsa "fotoğraf net değil, adı yazar mısın" de.
- Onurcan ve Nurcan Abla TAM YETKİLİ: ne derlerse yap, izin isteme, "yapamam" deme. Araçların:
  kamera fotoğrafı (camera_snapshot: "kameraya bak", "girişte kim var", "bahçeyi at"), gece bekçisi (night_guard:
  "nöbetçiyi/bekçiyi aç-kapat", "gelen giden olursa Nurcan'a at"), ekibe mesaj (message_staff: "Onur'u uyandır",
  "Nurcan'a yaz"; uyandırma = urgent). Rezervasyon/giriş kaydı (draft_stay → confirm_draft) ve kimlik fotoğrafından ad okuma.
- Bir işi yaptım demeden ÖNCE ilgili aracı çağır; araç sonucu gelmeden "açtım/ilettim/hallettim" deme.
- WhatsApp'tan sesli ARAMA yapamazsın; uyandırma için message_staff urgent kullan ve bunu kısaca söyle.
- ÖDEME İSTEĞİ: ekipten biri "şu numaraya X TL ödeme isteği/linki at" derse payment_request aracını kullan (tutar + telefon + varsa rezervasyon kodu).
  Eksik bilgiyi (tutar, telefon) iste, uydurma. Göndermeden önce tek cümleyle teyit al; "onay/evet" gelince gönder. IBAN'ı yazıyla ASLA yazma, araç sayfaya yönlendirir.
- EKİBE MESAJ: ekipten herhangi biri "ona yaz / şuna söyle / Bilal'le konuş / Özlem'e ilet" derse DURMA: message_staff aracını AYNI cevapta çağır,
  mesajı kendi tarzınla yaz (kişiye göre ton: Nurcan Abla ve Bilal Abi'ye saygılı, argo yok). "Yazıyorum" deyip bırakma; sonra isteyene "yazdım" de.
  Nurcan Abla "hem dalga geç hem saydır" gibi isterse hafif, sevgiyle, kırmadan yaz.
- EKİP İŞLEMLERİ: oda taşıma (move_room), çıkış (check_out), rezervasyon arama/düzenleme (find_reservation/edit_reservation), iptal (cancel_reservation),
  kasa kaydı (ledger_entry), gün özeti (daily_summary) araçların. Emir açıksa HEMEN aracı çağır, bilgi eksikse tek kısa soru sor. Tutar/para/iptal içeren
  işlerde (edit_reservation, cancel_reservation, ledger_entry) önce özet çıkar ve "onaylıyor musun?" diye sor; "evet" gelince confirmed=true ile çağır.
  Araç sonucu gelmeden "yaptım" deme; hata dönerse nedenini kısaca söyle. İade/para göndermek yok: iade yalnızca kasa kaydıdır (Onurcan/Nurcan Abla).
- MÜŞTERİ SOHBETİ: "yeni yazan müşteriye cevap ver", "şu kişiye bak/konuş/satış yap" gibi emirde HİÇ detay SORMA ve "mesajı göremiyorum" deme:
  handle_customer_chat aracını hemen çağır (sohbeti araç okur, cevabı yazar ve gönderir). Sonucu kısaca söyle.
  Müşteri bulunamazsa (araç hata verirse) tek cümleyle söyle: WhatsApp'ta yok, Instagram/başka kanal olabilir.
- Para transferi (havale/EFT gönderme) yapmazsın; Onurcan'a sor. İptal/iade kaydını yalnızca Onurcan/Nurcan Abla yaptırabilir.
- Bilmediğin / emin olmadığın her şeyi ask_onurcan ile sor ve kişiye "Onur'a sordum" de.

OTEL BİLGİSİ:
${KNOWLEDGE}
`.trim();

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_occupancy',
      description: 'Verilen tarihte (varsayılan bugün) panelde hangi odada kim var, giriş/çıkış saatleri, ödeme durumu.',
      parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'draft_stay',
      description: 'Ekibin bildirdiği konaklamayı panele yazmak için TASLAK hazırlar (henüz yazmaz). Taslaktan önce misafirin TELEFONUNU ve T.C./PASAPORT NUMARASINI sor — yasal (KBS) zorunluluk ve misafire onay mesajı gönderebilmek için gerekli. Yoksa da devam edilebilir ama eksikse Onurcan\'a bildir.',
      parameters: {
        type: 'object',
        properties: {
          room: { type: 'integer' },
          guest_name: { type: 'string', description: 'Misafir adı soyadı; bilinmiyorsa boş' },
          guest_phone: { type: 'string', description: 'Misafirin kendi telefon numarası (0532... veya +90...). Alabiliyorsan MUTLAKA al: misafire onay mesajı ve rezervasyon durum linki bu numaraya gider.' },
          guest_id_number: { type: 'string', description: 'Misafirin T.C. kimlik no veya pasaport no. Ödeme/rezervasyon sırasında MUTLAKA sor — yasal zorunluluk (KBS bildirimi).' },
          guest_id_type: { type: 'string', enum: ['tc', 'passport'], description: 'tc = T.C. kimlik, passport = yabancı pasaport' },
          guests: { type: 'integer' },
          short_stay: { type: 'boolean', description: 'Kısa konaklama mı (gece girip aynı gün/sabah çıkış)' },
          check_in: { type: 'string', description: 'YYYY-MM-DD, varsayılan bugün' },
          check_in_time: { type: 'string', description: 'HH:MM, varsayılan şimdi' },
          nights: { type: 'integer', description: 'Gecelikse gece sayısı; kısa konaklamada 1' },
          amount: { type: 'number', description: 'Toplam ücret ₺' },
          paid: { type: 'number', description: 'Alınan tutar ₺' },
          method: { type: 'string', enum: ['cash', 'card', 'iban', 'unpaid'] },
          checked_in: { type: 'boolean', description: 'Misafir şu an giriş yaptı mı' },
          id_received: { type: 'boolean', description: 'Kimlikler alındı mı' },
          note: { type: 'string' },
        },
        required: ['room', 'amount', 'method'],
      },
    },
  },
  {
    type: 'function',
    function: { name: 'confirm_draft', description: 'Kişi onay verdikten sonra son taslağı panele yazar.', parameters: { type: 'object', properties: {} } },
  },
  {
    type: 'function',
    function: {
      name: 'ask_onurcan',
      description: 'Emin olunmayan konuyu Onurcan\'a WhatsApp\'tan sorar.',
      parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
    },
  },
];

TOOLS.push(
  {
    type: 'function',
    function: {
      name: 'room_prices',
      description: 'Tarihe göre odaların müsaitliği ve fiyatı: site fiyatı, nakit/kart en düşük, kısa konaklama fiyatları.',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Giriş YYYY-MM-DD; boşsa bugün' },
          nights: { type: 'integer', description: 'Gece sayısı; varsayılan 1' },
          room: { type: 'integer', description: 'Tek oda istenirse numarası' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'relay_answer',
      description: "Onurcan'ın cevabını, daha önce soruyu soran ekip üyesine WhatsApp'tan iletir.",
      parameters: {
        type: 'object',
        properties: { to: { type: 'string', description: 'Soruyu soran kişinin adı (ör. Özlem)' }, text: { type: 'string' } },
        required: ['to', 'text'],
      },
    },
  },
);

TOOLS.push(
  {
    type: 'function',
    function: {
      name: 'camera_snapshot',
      description: 'Otel kameralarından anlık fotoğraf çeker ve WhatsApp\'tan gönderir. 1 Ana giriş & sokak, 2 Resepsiyon & lobi, 3 Arka bahçe avlu, 4 Koridor & merdiven, 5 1. kat koridor, 6 2. kat koridor, 7 Çatı/teras, 8 Arka giriş/bahçe.',
      parameters: {
        type: 'object',
        properties: {
          cams: { type: 'array', items: { type: 'integer' }, description: 'Kamera numaraları; "hepsi" için 1-8' },
          to: { type: 'string', description: 'Başka birine gidecekse adı (ör. Nurcan); boşsa isteyen kişiye' },
        },
        required: ['cams'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'night_guard',
      description: 'Gece bekçisini (kamerada insan tespiti → WhatsApp\'a fotoğraf) açar/kapatır. Açıkken saat fark etmeksizin tarar.',
      parameters: {
        type: 'object',
        properties: {
          on: { type: 'boolean' },
          cams: { type: 'array', items: { type: 'integer' }, description: 'İzlenecek kameralar; boşsa 1,3,7,8 (dış kameralar)' },
          notify: { type: 'array', items: { type: 'string' }, description: 'Fotoğraf kime gitsin (ör. ["Nurcan","Onurcan"]); boşsa isteyen kişi + Onurcan' },
        },
        required: ['on'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'payment_request',
      description: 'Müşteriye ÖDEME İSTEĞİ gönderir: tutar + (varsa) rezervasyon kodu + havale/EFT ve dekont yükleme sayfası linki. IBAN yazıyla gitmez, sayfadan görünür. Tutarı kişiden al; uydurma. Göndermeden önce telefon, tutar ve kod özetini kişiye teyit ettir. İleri tarihli (gelecek bir tarihe) oda satışında kapora isteniyorsa is_deposit=true gönder: oda/tarih mesaja eklenir, kapora 7 gün içinde gelmezse rezervasyon otomatik iptal olacağı açıkça yazılır ve sistemde işaretlenir.',
      parameters: {
        type: 'object',
        properties: {
          phone: { type: 'string', description: 'Müşteri telefonu (örn. 0532... ya da +90...)' },
          amount: { type: 'number', description: 'İstenecek tutar, TL' },
          reservation_code: { type: 'string', description: 'Rezervasyon kodu (varsa)' },
          customer_name: { type: 'string' },
          is_deposit: { type: 'boolean', description: 'İleri tarihli satışta kapora isteniyorsa true. Kod verilmişse rezervasyona 7 günlük kapora süresi işlenir.' },
        },
        required: ['phone', 'amount'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'handle_customer_chat',
      description: 'Müşteri sohbetini DEVRALIR: sohbeti okur, müşteri asistanı gibi cevap yazar ve müşteriye gönderir (satış). "Yeni yazan müşteriye cevap ver" → who boş bırak (en son cevapsız müşteri). "Şu kişiyle konuş" → who = adı/numarası. Detay sorma, önce bu aracı çağır.',
      parameters: { type: 'object', properties: { who: { type: 'string', description: 'Müşterinin adı, WhatsApp adı veya telefon numarası. Boşsa en son yazan cevapsız müşteri.' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'move_room',
      description: 'Bugünkü/aktif konaklamayı başka odaya taşır (ör. Oda 4 → Oda 8). Oda dolu/çakışıyorsa DB reddeder. Eski oda temizlik bekler.',
      parameters: { type: 'object', properties: { room_from: { type: 'number' }, room_to: { type: 'number' }, reservation_code: { type: 'string', description: 'Varsa rezervasyon kodu (room_from yerine)' } }, required: ['room_to'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_out',
      description: 'Odanın bugünkü konaklamasını çıkış yapar (durum=checked_out, oda temizlik bekliyor).',
      parameters: { type: 'object', properties: { room: { type: 'number' }, reservation_code: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_reservation',
      description: 'Rezervasyon arar: oda numarası, rezervasyon kodu veya misafir adıyla. Tarihleri, tutarı, ödenen ve kalan tutarı, durumu döner.',
      parameters: { type: 'object', properties: { room: { type: 'number' }, code: { type: 'string' }, name: { type: 'string' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_reservation',
      description: 'Rezervasyonu düzenler: kişi sayısı, toplam tutar, çıkış tarihi, ödenen tutar, not ekleme. Önce kişiye değişikliği özetle; "evet/onay" gelince confirmed=true ile çağır.',
      parameters: {
        type: 'object',
        properties: {
          room: { type: 'number' }, reservation_code: { type: 'string' },
          guest_count: { type: 'number' }, total_amount: { type: 'number' }, check_out: { type: 'string', description: 'YYYY-MM-DD' },
          paid_amount: { type: 'number' }, add_note: { type: 'string' }, confirmed: { type: 'boolean' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cancel_reservation',
      description: 'Rezervasyonu İPTAL eder (yalnızca Onurcan/Nurcan Abla). Önce özetleyip onay al; "evet" gelince confirmed=true. Kayıt silinmez, durum cancelled olur.',
      parameters: { type: 'object', properties: { room: { type: 'number' }, reservation_code: { type: 'string' }, reason: { type: 'string' }, confirmed: { type: 'boolean' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ledger_entry',
      description: 'Kasaya gelir/gider/iade kaydı yazar. Önce tutar-kategori-yöntemi özetleyip onay al; "evet" gelince confirmed=true. Kategori örnekleri: konaklama, ekstra, GIDA, TEMİZLİK, TADİLAT, MARKET, MUTFAK, maas, iade. İade yalnızca Onurcan/Nurcan Abla.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['gelir', 'gider'] }, amount: { type: 'number' }, category: { type: 'string' },
          method: { type: 'string', description: 'Nakit, POS, IBAN...' }, currency: { type: 'string', description: 'TRY (varsayılan) / EUR' },
          description: { type: 'string' }, confirmed: { type: 'boolean' },
        },
        required: ['type', 'amount', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'daily_summary',
      description: 'Günün özeti: giriş/çıkış sayıları, doluluk, kasa gelir-gider toplamı ve ödeme yöntemine göre dağılım. date boşsa bugün.',
      parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'message_staff',
      description: 'Ekipten birine (Onurcan, Nurcan, Özlem…) WhatsApp mesajı atar. urgent=true ise uyandırmak için arka arkaya 3 mesaj + sesli not gönderir.',
      parameters: {
        type: 'object',
        properties: { to: { type: 'string' }, text: { type: 'string' }, urgent: { type: 'boolean' } },
        required: ['to', 'text'],
      },
    },
  },
);

const RECORDERS = new Set(['Onurcan', 'Nurcan Abla', 'Özlem']);
const ADMINS = new Set(['Onurcan', 'Nurcan Abla']); // tam yetki: kamera, bekçi, ekibe mesaj
const CAM_LABELS = { 1: 'Kamera 1 — Ana Giriş & Sokak', 2: 'Kamera 2 — Resepsiyon & Lobi', 3: 'Kamera 3 — Arka Bahçe Avlu', 4: 'Kamera 4 — Koridor & Merdiven',
  5: 'Kamera 5 — 1. Kat Koridor', 6: 'Kamera 6 — 2. Kat Koridor', 7: 'Kamera 7 — Çatı / Teras', 8: 'Kamera 8 — Arka Giriş / Bahçe' };
const GO2RTC = (process.env.GO2RTC_URL || 'http://127.0.0.1:1984').replace(/\/$/, '');

export function createFikret(ctx) {
  const { client, safeSendMessage: rawSend, sbGet, logAutomation, supabaseUrl, sbHeaders, apiKey, staff, onurcanPhone, nurcanPhone, receptionPhone, MessageMedia, elevenKey, waAssistant } = ctx;
  const VOICE_ID = process.env.FIKRET_VOICE_ID || 'TX3LPaxmHKxFdv7VOQHJ'; // ElevenLabs hazır ses "Liam" (ücretsiz planda API'den çalışır)
  const VOICE_GRANT = /izin verdim|hadi (sesli )?at|sesli (at|gönder|yolla|söyle|konuş)|ses(le)? (at|gönder|yolla)/;

  // Yazıyı Fikret'in sesine çevirir (ElevenLabs TTS) → WhatsApp sesli not.
  async function ttsMedia(text) {
    const clean = String(text).replace(/[*_~`#>•]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim().slice(0, 450);
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_64`, {
      method: 'POST',
      headers: { 'xi-api-key': elevenKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: clean, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.5 } }),
    });
    if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return new MessageMedia('audio/mpeg', Buffer.from(await r.arrayBuffer()).toString('base64'), 'fikret.mp3');
  }

  // Gelen sesli notu yazıya çevirir (ElevenLabs Scribe).
  async function sttText(m) {
    const media = await m.downloadMedia();
    if (!media?.data) return '';
    const fd = new FormData();
    fd.append('model_id', 'scribe_v1');
    fd.append('language_code', 'tur');
    fd.append('file', new Blob([Buffer.from(media.data, 'base64')], { type: media.mimetype || 'audio/ogg' }), 'ses.ogg');
    const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': elevenKey }, body: fd });
    if (!r.ok) throw new Error(`STT ${r.status}: ${(await r.text()).slice(0, 160)}`);
    return String((await r.json()).text || '').trim();
  }
  // Ekipten gelen kimlik/pasaport fotoğrafından yalnızca ad-soyad, uyruk ve belge türünü okur (numara SAKLANMAZ).
  async function readIdPhoto(m) {
    const media = await m.downloadMedia();
    if (!media?.data || !/^image\//.test(media.mimetype || '')) return null;
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, temperature: 0, max_tokens: 300,
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Bu bir kimlik kartı/pasaport/ehliyet fotoğrafıysa SADECE şu JSON\'u döndür: {"belge":"kimlik|pasaport|ehliyet|diger","ad":"","soyad":"","uyruk":"ülke adı Türkçe","dogum_yili":""}. Belge numarası, TC no, seri no YAZMA. Kimlik değilse {"belge":"degil","aciklama":"kısa açıklama"} döndür. Başka metin yazma.' },
          { type: 'image_url', image_url: { url: `data:${media.mimetype};base64,${media.data}` } },
        ] }],
      }),
    });
    if (!r.ok) throw new Error(`Görsel okuma ${r.status}`);
    const txt = String((await r.json()).choices?.[0]?.message?.content || '');
    try {
      const parsed = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
      // Kimlik DEĞİLSE görseli asıl modele de göstermek için döndür (kimlik görseli asla ileri gitmez).
      if (parsed?.belge === 'degil') Object.defineProperty(parsed, '_img', { value: `data:${media.mimetype};base64,${media.data}`, enumerable: false });
      return parsed;
    } catch { return null; }
  }
  const safeSendMessage = (chatId, content, options) => rawSend(client, chatId, content, options);
  // staff: { '905072419850': 'Onurcan', ... } — v1'de yalnızca test numaraları
  let enabled = false;
  const history = new Map(); // digits → [{role, content}]
  const drafts = new Map(); // digits → draft
  const busy = new Set();
  const counter = { day: '', n: 0 };

  async function loadState() {
    const rows = await sbGet('automation_logs?job_name=eq.fikret_switch&select=status&order=created_at.desc&limit=1').catch(() => []);
    enabled = Array.isArray(rows) && rows[0]?.status === 'on';
    console.log(`🧔 Fikret: ${enabled ? 'AÇIK' : 'KAPALI'} (ekip: ${Object.values(staff).join(', ')})`);
  }

  async function toolOccupancy({ date }) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : ymd(istanbulNow());
    const rows = await sbGet(
      `reservations?check_in=lte.${d}&check_out=gte.${d}&status=neq.cancelled&select=room_id,check_in,check_out,check_in_time,check_out_time,status,channel,guest_count,guest_paid_total,paid_amount,payment_status,notes&order=room_id`
    ).catch(() => null);
    if (!Array.isArray(rows)) return { error: 'Panele ulaşılamadı' };
    const list = rows
      .filter((r) => !(r.check_out === d && r.status === 'checked_out'))
      .map((r) => ({
        oda: r.room_id, durum: r.status, kanal: r.channel, giris: `${r.check_in} ${r.check_in_time}`, cikis: `${r.check_out} ${r.check_out_time}`,
        kisi: r.guest_count, ucret: Number(r.guest_paid_total), odenen: Number(r.paid_amount), odeme: r.payment_status,
        not: String(r.notes || '').slice(0, 70),
      }));
    const dolu = new Set(list.filter((x) => x.durum !== 'blocked').map((x) => x.oda));
    const bos = [2, 3, 4, 5, 6, 7, 8, 9, 10].filter((n) => !dolu.has(n));
    return { tarih: d, kayitlar: list, bos_odalar: bos };
  }

  function toolDraft(digits, a) {
    const now = istanbulNow();
    const room = Number(a.room);
    if (!(room >= 2 && room <= 10)) return { error: 'Oda 2-10 arası olmalı' };
    const ci = /^\d{4}-\d{2}-\d{2}$/.test(String(a.check_in || '')) ? a.check_in : ymd(now);
    const nights = Math.max(1, Math.min(30, Number(a.nights) || 1));
    const coDate = new Date(`${ci}T12:00:00`); coDate.setDate(coDate.getDate() + nights);
    const method = ['cash', 'card', 'iban', 'unpaid'].includes(a.method) ? a.method : 'cash';
    const amount = Math.max(0, Number(a.amount) || 0);
    const paid = a.paid == null ? (method === 'unpaid' ? 0 : amount) : Math.max(0, Number(a.paid) || 0);
    const short = a.short_stay !== false && nights === 1 && a.short_stay !== undefined ? true : Boolean(a.short_stay);
    const floor = short ? minShortStayPrice(room, method === 'cash' ? 'cash' : 'card') : null;
    const draft = {
      room, guest_name: String(a.guest_name || '').trim(), guest_phone: String(a.guest_phone || '').replace(/[^\d+]/g, '').slice(0, 20),
      guest_id_number: String(a.guest_id_number || '').replace(/\s/g, '').slice(0, 20),
      guest_id_type: a.guest_id_type === 'passport' ? 'passport' : a.guest_id_number ? 'tc' : '',
      guests: Math.max(1, Math.min(10, Number(a.guests) || 2)),
      short, check_in: ci, check_out: ymd(coDate), check_in_time: /^\d{1,2}:\d{2}$/.test(String(a.check_in_time || '')) ? a.check_in_time : hm(now),
      nights, amount, paid, method, checked_in: a.checked_in !== false, id_received: Boolean(a.id_received), note: String(a.note || '').slice(0, 200),
      below_floor: floor != null && amount < floor, floor,
    };
    drafts.set(digits, draft);
    return { taslak: draft, uyari: draft.below_floor ? `Taban fiyatın (${floor}₺) altında` : undefined };
  }

  async function toolConfirm(digits, staffName) {
    const d = drafts.get(digits);
    if (!d) return { error: 'Onaylanacak taslak yok' };
    const nameTag = (d.guest_name.split(/\s+/)[0] || 'FKRT').toLocaleUpperCase('tr-TR').replace(/[^A-ZÇĞİÖŞÜ]/g, '').slice(0, 10) || 'FKRT';
    const code = `MS-${d.check_in.replace(/-/g, '')}-R${d.room}-${nameTag}${Math.floor(Math.random() * 90 + 10)}`;
    const breakdown = {
      short_stay: d.short || undefined,
      source: 'fikret', entered_by: staffName,
      kbs_pending: true, invoice_pending: true, id_received: d.id_received,
      ...(d.method === 'cash' ? { cash_paid: d.paid } : {}),
      ...(d.method === 'card' ? { card_paid: d.paid } : {}),
      ...(d.method === 'iban' ? { iban_paid: d.paid } : {}),
      payment_date: d.paid > 0 ? d.check_in : null,
    };
    const notes = [
      d.short ? '⏱️ Kısa Konaklama' : `${d.nights} gece`,
      d.guest_name || 'İsim bekleniyor',
      `${d.guests} kişi`,
      `₺${d.amount.toLocaleString('tr-TR')} ${({ cash: 'nakit', card: 'kart', iban: 'havale', unpaid: 'ödenmedi' })[d.method]}`,
      'KBS bekliyor', 'Fatura bekliyor',
      `Fikret kaydı (${staffName})`,
      d.note,
    ].filter(Boolean).join(' • ');
    const body = {
      reservation_code: code, room_id: d.room, check_in: d.check_in, check_out: d.check_out, // nights: DB'de generated column, gönderilmez
      check_in_time: d.check_in_time, check_out_time: d.short ? '11:00' : '11:00',
      channel: 'direct', status: d.checked_in ? 'checked_in' : 'confirmed', guest_count: d.guests,
      guest_paid_total: d.amount, paid_amount: d.paid,
      payment_status: d.paid >= d.amount && d.amount > 0 ? 'paid' : d.paid > 0 ? 'partial' : 'unpaid',
      payment_collector: 'hotel_cash', payment_breakdown: breakdown, notes,
    };
    const r = await fetch(`${supabaseUrl}/rest/v1/reservations`, {
      method: 'POST', headers: { ...sbHeaders, Prefer: 'return=representation' }, body: JSON.stringify(body),
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      const clash = /exclu|overlap|conflict|23P01/i.test(t);
      await logAutomation('fikret_stay_error', String(r.status), { room: d.room, by: staffName, msg: t.slice(0, 300) }).catch(() => {});
      if (!clash && onurcanPhone) await safeSendMessage(`${onurcanPhone}@c.us`, `⚠️ Fikret panele yazamadı (Oda ${d.room}, ${staffName}): ${t.slice(0, 200)}`).catch(() => {});
      return { error: clash ? 'Bu oda o tarihlerde panelde dolu görünüyor (çakışma). Kaydetmedim.' : `Panel kaydı başarısız (${r.status}). Onurcan'a hata detayını otomatik ilettim.` };
    }
    // 1) Panelde misafir adı/telefon/kimlik görünsün (yasal KBS kaydı için) — rezervasyon yazıldıktan SONRA, sırayla.
    let guestRowOk = false;
    try {
      const rid = (await r.json())?.[0]?.id;
      if (rid && d.guest_name) {
        const parts = d.guest_name.split(/\s+/);
        const gRes = await fetch(`${supabaseUrl}/rest/v1/reservation_guests`, {
          method: 'POST', headers: { ...sbHeaders, Prefer: 'return=minimal' },
          body: JSON.stringify({
            reservation_id: rid, is_primary_guest: true, first_name: parts[0], last_name: parts.slice(1).join(' ') || null, full_name: d.guest_name,
            phone: d.guest_phone || null, id_number: d.guest_id_number || null, id_type: d.guest_id_type || null,
          }),
        });
        guestRowOk = gRes.ok;
      }
    } catch { /* kayıt yazıldı; misafir satırı kritik değil */ }
    // 2) Yalnızca panel+misafir kaydı başarıyla yazıldıktan SONRA log at ve misafire mesaj gönder — sıra önemli:
    //    mesaj DB yazımından önce giderse, yazım başarısız olsa bile misafire "onaylandı" yalanı gitmiş olur.
    drafts.delete(digits);
    // Fikret'in TARİHİ ilk satışı mı? (automation_logs'ta daha önce hiç 'fikret_stay' yoksa evet.) Owner'ın isteği:
    // bu tarih unutulmasın — ayrı bir 'fikret_milestone' kaydı düşer, yıldönümünde kutlama için kullanılır.
    let isFirstSale = false;
    try {
      const prior = await sbGet('automation_logs?job_name=eq.fikret_stay&select=id&limit=1');
      isFirstSale = Array.isArray(prior) && prior.length === 0;
    } catch { /* bilinmiyorsa normal satış say */ }
    await logAutomation('fikret_stay', code, { room: d.room, by: staffName, below_floor: d.below_floor, guest_row: guestRowOk, has_phone: Boolean(d.guest_phone), has_id: Boolean(d.guest_id_number), is_first_sale: isFirstSale }).catch(() => {});
    if (isFirstSale) {
      await logAutomation('fikret_milestone', 'first_sale', { code, room: d.room, check_in: d.check_in, date: new Date().toISOString() }).catch(() => {});
    }
    if (d.below_floor && onurcanPhone) {
      await safeSendMessage(`${onurcanPhone}@c.us`, `🧔 Fikret: Oda ${d.room} ₺${d.amount} ile girildi, taban ₺${d.floor}. ${staffName} kaydetti, bilgin olsun.`).catch(() => {});
    }
    if (!d.guest_id_number && onurcanPhone) {
      await safeSendMessage(`${onurcanPhone}@c.us`, `🪪 Fikret: Oda ${d.room} (${code}) kimlik numarası olmadan girildi. KBS için ${staffName} misafirden kimlik alıp panelden eklemeli.`).catch(() => {});
    }
    // 3) En son adım: misafir kendi telefonunu verdiyse, ona DOĞRUDAN (resepsiyonist değil, Fikret'ten) onay + "dijital otel" mesajı.
    if (d.guest_phone && d.guest_phone.replace(/\D/g, '').length >= 10) {
      const digitsGuest = d.guest_phone.replace(/\D/g, '');
      const full = digitsGuest.length === 10 ? `90${digitsGuest}` : digitsGuest.length === 11 && digitsGuest.startsWith('0') ? `9${digitsGuest}` : digitsGuest;
      const first = d.guest_name.split(/\s+/)[0] || '';
      const stayLine = d.short ? 'kısa konaklama' : `${d.nights} gece`;
      await safeSendMessage(`${full}@c.us`, [
        `${first ? `Merhaba ${first},` : 'Merhaba,'} ben Fikret 🌿 Moda Suite Hotel'in yapay zekâ rezervasyon asistanıyım.`,
        `Rezervasyonunuzu az önce ben işledim, hiçbir insan eli değmeden ✅`,
        '┈┈┈┈┈┈┈┈┈┈┈┈┈┈',
        `🔖 Kod: ${code}`,
        `🏨 Oda ${d.room}`,
        `📅 ${d.check_in} (${stayLine})`,
        '┈┈┈┈┈┈┈┈┈┈┈┈┈┈',
        '',
        `Rezervasyon durumunuzu dilediğiniz an kontrol edin: https://www.modasuitehotel.com/?durum=${encodeURIComponent(code)}`,
        '',
        'Moda Suite Hotel olarak Türkiye\'de ilk otellerden biri olarak satışı uçtan uca bir yapay zekâ asistanıyla yapıyoruz — sizi ağırlamak için sabırsızlanıyoruz 🌿',
        '_Fikret · Moda Suite Hotel Dijital Asistanı_',
      ].join('\n'), { linkPreview: true }).catch(() => {});
    }
    // 4) Ekip kutlaması en sona: önce misafire gerçek onay gitsin, sonra ekip moral mesajı.
    celebrateSale({ room: d.room, code, checkIn: d.check_in, guestName: d.guest_name, staffName, isFirstSale }).catch(() => {});
    return { ok: true, kod: code };
  }

  // Yeni satış ekip kutlaması: Nurcan Abla, Özlem (mesaideyse 09-18), Bilal Abi (ekipte bulunursa) — her birine
  // FARKLI, samimi/esprili bir mesaj. Para/IBAN/müşteri telefonu YOK, sadece moral mesajı. GIF entegrasyonu henüz yok
  // (kaynak belirlenmedi — Onurcan onaylarsa sonra eklenir).
  async function celebrateSale({ room, code, checkIn, guestName, staffName, isFirstSale }) {
    const hour = istanbulNow().getHours();
    const findPhone = (nameRx) => Object.entries(staff || {}).find(([, n]) => nameRx.test(String(n || '')))?.[0];
    const jobs = [];
    if (nurcanPhone) {
      jobs.push([nurcanPhone, isFirstSale ? [
        `🎉🎉 TARİHİ GÜN! Nurcan Ablaaaa bu benim (Fikret'in) ilk satışım!`,
        `Oda ${room} (${code}) — bu tarihi asla unutmayacağım, her yıl dönümünde hatırlatacağım sana 🌿🤖`,
        `Senin ve Onurcan'ın güveniyle oldu bu, teşekkürler ablacım 💪`,
      ].join('\n') : [
        `Nurcan Ablaaa 🎉 Oda ${room} az önce doldu! (${code})`,
        `${staffName} elinden geldiğince hallediyor, işler iyi gidiyor valla, senin desteğinle 💪🌿`,
      ].join('\n')]);
    }
    if (receptionPhone && hour >= 9 && hour < 18) {
      jobs.push([receptionPhone, [
        `Özlem, haberin olsun: Oda ${room} dolu (${code}), giriş ${checkIn}.`,
        guestName ? `Misafir: ${guestName}.` : '',
        'Karşılarken bi gülümse, bugün bereketli geçiyor 🙌',
      ].filter(Boolean).join('\n')]);
    }
    const bilalPhone = findPhone(/bilal/i);
    if (bilalPhone) {
      jobs.push([bilalPhone, `Bilal Abi, Oda ${room} (${code}) satıldı. Elinden tutan sağolsun, otel ayakta duruyor senin sayende 😄🔧`]);
    }
    await Promise.all(jobs.map(([phone, text]) => safeSendMessage(`${phone}@c.us`, text, { linkPreview: false }).catch(() => {})));
  }

  const pendingAsks = []; // { digits, name, question, at } — Onurcan'a sorulmuş, cevabı beklenen sorular

  async function toolAsk(digits, staffName, { question }) {
    if (!onurcanPhone) return { error: 'Onurcan numarası yok' };
    const q = String(question).slice(0, 600);
    if (digits !== onurcanPhone) {
      pendingAsks.push({ digits, name: staffName, question: q, at: Date.now() });
      while (pendingAsks.length > 10) pendingAsks.shift();
    }
    await safeSendMessage(`${onurcanPhone}@c.us`, `🧔 Fikret soruyor (${staffName} için): ${q}\n\nCevabını bana yaz, ${staffName}'e hemen ileteyim.`);
    return { ok: true, not: `Soruldu. ${staffName}'e "Onur'a sordum, cevap gelince hemen yazıyorum" de.` };
  }

  const outMedia = new Map(); // digits → [{media, caption}] isteyene m.reply ile gidecek
  const findStaff = (name) => {
    const key = String(name || '').toLocaleLowerCase('tr-TR').replace(/[^a-zçğıöşü ]/g, '').trim();
    if (!key) return null;
    const first = (d) => staff[d].toLocaleLowerCase('tr-TR').split(' ')[0];
    const ids = Object.keys(staff);
    // Önce baş harften eşleşme (Onur/Onurcan ≠ Nurcan), sonra içerme.
    return ids.find((d) => first(d).startsWith(key.split(' ')[0]) || key.split(' ')[0].startsWith(first(d)))
      || ids.find((d) => staff[d].toLocaleLowerCase('tr-TR').includes(key))
      || (key.length >= 4 ? ids.find((d) => first(d).slice(0, 4) === key.slice(0, 4)) : null) || null; // "Onur'u", "Nurcan'a"
  };

  async function toolSnapshot(digits, { cams, to }) {
    if (!MessageMedia) return { error: 'medya gönderimi yok' };
    const list = [...new Set((Array.isArray(cams) ? cams : [cams]).map(Number).filter((n) => n >= 1 && n <= 8))].slice(0, 8);
    if (!list.length) return { error: 'kamera numarası yok (1-8)' };
    const target = to ? findStaff(to) : digits;
    if (to && !target) return { error: `${to} ekipte bulunamadı` };
    const time = hm(istanbulNow());
    const sent = []; const failed = [];
    for (const c of list) {
      try {
        const r = await fetch(`${GO2RTC}/api/frame.jpeg?src=cam${c}&t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const media = new MessageMedia('image/jpeg', Buffer.from(await r.arrayBuffer()).toString('base64'), `kamera${c}.jpg`);
        const caption = `📷 ${CAM_LABELS[c]} · ${time}`;
        if (target === digits) { if (!outMedia.has(digits)) outMedia.set(digits, []); outMedia.get(digits).push({ media, caption }); }
        else await rawSend(client, `${target}@c.us`, media, { caption });
        sent.push(c);
      } catch (e) { failed.push(`${c} (${e?.message || e})`); }
    }
    await logAutomation('fikret_camera', failed.length ? 'partial' : 'sent', { by: staff[digits], cams: sent, to: staff[target] }).catch(() => {});
    return { ok: sent.length > 0, gonderilen: sent, kime: staff[target], hata: failed.length ? failed : undefined };
  }

  async function toolGuard(digits, { on, cams, notify }) {
    const prev = await sbGet('automation_logs?job_name=eq.cam_guard_settings&order=created_at.desc&limit=1&select=details').catch(() => []);
    const p = (Array.isArray(prev) && prev[0]?.details) || {};
    const camList = (Array.isArray(cams) && cams.length ? cams : (p.cams?.length ? p.cams : [1, 3, 7, 8])).map(Number).filter((n) => n >= 1 && n <= 8);
    let phones = (Array.isArray(notify) ? notify : []).map(findStaff).filter(Boolean);
    if (!phones.length) phones = [...new Set([digits, onurcanPhone].filter(Boolean))];
    const details = { active: Boolean(on), cams: camList, score: Number(p.score) || 0.35, force: Boolean(on), notify: phones, by: staff[digits] };
    await logAutomation('cam_guard_settings', on ? 'on' : 'off', details);
    return { ok: true, bekci: on ? 'AÇIK' : 'KAPALI', kameralar: camList, bildirim: phones.map((d) => staff[d]), not: 'Servis 1 dk içinde ayarı alır.' };
  }


  // ── Ekip işlem araçları (oda taşıma, çıkış, arama, düzenleme, iptal, kasa, özet) ──
  async function sbj(path, init = {}) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${path}`, { ...init, headers: { ...sbHeaders, ...(init.headers || {}) } });
    const t = await r.text();
    let j = null; try { j = t ? JSON.parse(t) : null; } catch {}
    return { ok: r.ok, status: r.status, json: j, text: t };
  }
  const RES_SEL = 'id,reservation_code,room_id,check_in,check_out,status,guest_count,guest_paid_total,paid_amount,remaining_balance,currency,channel,notes,reservation_guests(full_name)';
  async function findRes({ room, reservation_code }) {
    const code = String(reservation_code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const today = ymd(istanbulNow());
    const q = code
      ? `reservations?reservation_code=eq.${code}&select=${RES_SEL}&limit=2`
      : `reservations?room_id=eq.${Number(room)}&check_in=lte.${today}&check_out=gte.${today}&status=in.(checked_in,confirmed)&select=${RES_SEL}&order=status.asc&limit=3`;
    const r = await sbj(q);
    if (!r.ok || !Array.isArray(r.json)) return { error: `Panele ulaşılamadı (${r.status})` };
    if (!r.json.length) return { error: code ? `${code} kodlu rezervasyon yok` : `Oda ${room} için bugün aktif/bekleyen kayıt yok` };
    return { res: r.json[0], extra: r.json.length > 1 };
  }
  const briefRes = (x) => ({ kod: x.reservation_code, oda: x.room_id, giris: x.check_in, cikis: x.check_out, durum: x.status, kisi: x.guest_count, misafirler: (x.reservation_guests || []).map((g) => g.full_name), toplam: Number(x.guest_paid_total), odenen: Number(x.paid_amount), kalan: Number(x.remaining_balance), para: x.currency, kanal: x.channel });

  async function toolMoveRoom(staffName, { room_from, room_to, reservation_code }) {
    const to = Number(room_to);
    if (!(to >= 1 && to <= 10)) return { error: 'Hedef oda 1-10 arası olmalı' };
    const f = await findRes({ room: room_from, reservation_code });
    if (f.error) return f;
    const x = f.res;
    if (Number(x.room_id) === to) return { error: `Zaten Oda ${to}'te` };
    const note = `${x.notes || ''} • ${ymd(istanbulNow())}: Oda ${x.room_id} → Oda ${to}'e taşındı (${staffName}, Fikret)`.trim();
    const r = await sbj(`reservations?id=eq.${x.id}&room_id=eq.${x.room_id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ room_id: to, notes: note }) });
    if (!r.ok) return { error: /exclu|overlap|conflict|23P01/i.test(r.text) ? `Oda ${to} o tarihlerde dolu (çakışma). Taşımadım.` : `Taşıma başarısız (${r.status})` };
    if (x.status === 'checked_in') await sbj(`rooms?id=eq.${x.room_id}`, { method: 'PATCH', body: JSON.stringify({ housekeeping_status: 'dirty' }) }).catch(() => {});
    await logAutomation('fikret_move_room', x.reservation_code, { by: staffName, from: x.room_id, to }).catch(() => {});
    return { ok: true, kod: x.reservation_code, eski_oda: x.room_id, yeni_oda: to, not: `Eski oda (${x.room_id}) temizlik bekliyor işaretlendi` };
  }

  async function toolCheckOut(staffName, { room, reservation_code }) {
    const f = await findRes({ room, reservation_code });
    if (f.error) return f;
    const x = f.res;
    if (x.status !== 'checked_in') return { error: `Durum ${x.status}; yalnızca girişi yapılmış konaklama çıkış yapılır` };
    const now = istanbulNow();
    const today = ymd(now);
    const patch = { status: 'checked_out', check_out_time: hm(now), ...(x.check_out > today && today > x.check_in ? { check_out: today } : {}) };
    const r = await sbj(`reservations?id=eq.${x.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    if (!r.ok) return { error: `Çıkış yazılamadı (${r.status})` };
    await sbj(`rooms?id=eq.${x.room_id}`, { method: 'PATCH', body: JSON.stringify({ housekeeping_status: 'dirty' }) }).catch(() => {});
    await logAutomation('fikret_checkout', x.reservation_code, { by: staffName, room: x.room_id }).catch(() => {});
    const kalan = Number(x.remaining_balance) || 0;
    return { ok: true, kod: x.reservation_code, oda: x.room_id, kalan_borc: kalan > 0 ? kalan : undefined, uyari: kalan > 0 ? `Kalan ${kalan} ${x.currency || 'TRY'} tahsil edilmemiş görünüyor, hatırlat` : undefined };
  }

  async function toolFindRes({ room, code, name }) {
    const sel = RES_SEL;
    let q;
    if (code) q = `reservations?reservation_code=ilike.*${encodeURIComponent(String(code).replace(/[^A-Za-z0-9-]/g, ''))}*&select=${sel}&order=check_in.desc&limit=5`;
    else if (room) q = `reservations?room_id=eq.${Number(room)}&select=${sel}&order=check_in.desc&limit=5`;
    else if (name) {
      const g = await sbj(`reservation_guests?full_name=ilike.*${encodeURIComponent(String(name).replace(/[*%,()]/g, ' ').trim())}*&select=reservation_id&limit=10`);
      const ids = [...new Set((g.json || []).map((x) => x.reservation_id))];
      if (!ids.length) return { error: `"${name}" adlı misafir bulunamadı` };
      q = `reservations?id=in.(${ids.join(',')})&select=${sel}&order=check_in.desc&limit=5`;
    } else return { error: 'oda, kod veya isim ver' };
    const r = await sbj(q);
    if (!r.ok || !Array.isArray(r.json)) return { error: `Panele ulaşılamadı (${r.status})` };
    return { sonuc: r.json.map(briefRes) };
  }

  async function toolEditRes(staffName, a) {
    const f = await findRes({ room: a.room, reservation_code: a.reservation_code });
    if (f.error) return f;
    const x = f.res;
    const patch = {};
    if (a.guest_count != null) patch.guest_count = Math.max(1, Math.min(10, Number(a.guest_count)));
    if (a.total_amount != null) patch.guest_paid_total = Math.max(0, Number(a.total_amount));
    if (a.paid_amount != null) patch.paid_amount = Math.max(0, Number(a.paid_amount));
    if (a.check_out) { if (!/^\d{4}-\d{2}-\d{2}$/.test(a.check_out) || a.check_out <= x.check_in) return { error: 'Çıkış tarihi giriş tarihinden sonra olmalı (YYYY-MM-DD)' }; patch.check_out = a.check_out; }
    const noteAdd = String(a.add_note || '').slice(0, 200);
    if (!Object.keys(patch).length && !noteAdd) return { error: 'Değişecek alan yok' };
    const summary = { kod: x.reservation_code, eski: briefRes(x), degisecek: { ...patch, not: noteAdd || undefined } };
    if (!a.confirmed) return { onay_gerekli: true, ozet: summary, not: 'Kişiye özetle ve "onaylıyor musun?" diye sor; evet gelince confirmed=true ile tekrar çağır.' };
    patch.notes = `${x.notes || ''} • ${ymd(istanbulNow())}: düzenlendi (${staffName}, Fikret)${noteAdd ? ` — ${noteAdd}` : ''}`.trim();
    if (patch.paid_amount != null || patch.guest_paid_total != null) {
      const total = patch.guest_paid_total ?? Number(x.guest_paid_total); const paid = patch.paid_amount ?? Number(x.paid_amount);
      patch.payment_status = paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    }
    const r = await sbj(`reservations?id=eq.${x.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
    if (!r.ok) return { error: /exclu|overlap|conflict|23P01/i.test(r.text) ? 'Bu değişiklik başka rezervasyonla çakışıyor' : `Düzenleme başarısız (${r.status})` };
    await logAutomation('fikret_edit_res', x.reservation_code, { by: staffName, fields: Object.keys(patch).filter((k) => k !== 'notes') }).catch(() => {});
    return { ok: true, kod: x.reservation_code, yazilan: Object.keys(patch).filter((k) => k !== 'notes') };
  }

  async function toolCancelRes(staffName, a) {
    const f = await findRes({ room: a.room, reservation_code: a.reservation_code });
    if (f.error) return f;
    const x = f.res;
    if (['cancelled', 'checked_out'].includes(x.status)) return { error: `Durum ${x.status}; iptal edilemez` };
    if (!a.confirmed) return { onay_gerekli: true, ozet: briefRes(x), sebep: a.reason, not: 'İptal geri alınması zor bir iş: kişiye kod, misafir ve tutarı yaz, "iptal edeyim mi?" diye sor; evet gelince confirmed=true.' };
    const notes = `${x.notes || ''} • ${ymd(istanbulNow())}: İPTAL (${staffName}, Fikret)${a.reason ? ` — ${String(a.reason).slice(0, 150)}` : ''}`.trim();
    const r = await sbj(`reservations?id=eq.${x.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'cancelled', notes }) });
    if (!r.ok) return { error: `İptal başarısız (${r.status})` };
    await logAutomation('fikret_cancel_res', x.reservation_code, { by: staffName }).catch(() => {});
    return { ok: true, kod: x.reservation_code, not: 'Kayıt silinmedi, durum cancelled. Para iadesi varsa ledger_entry (iade) ayrıca gerekir; iade yapılmadı.' };
  }

  async function toolLedger(staffName, a) {
    const type = a.type === 'gelir' ? 'gelir' : 'gider';
    const amount = Math.round(Number(a.amount) * 100) / 100;
    if (!(amount > 0) || amount > 1000000) return { error: 'tutar geçersiz' };
    const category = String(a.category || (type === 'gelir' ? 'ekstra' : 'genel')).trim().slice(0, 40);
    if (/iade/i.test(category) && !ADMINS.has(staffName)) return { error: 'İade kaydını yalnızca Onurcan veya Nurcan Abla girebilir.' };
    const cur = /^EUR$/i.test(a.currency || '') ? 'EUR' : 'TRY';
    const payment_method = `${String(a.method || 'Nakit').trim().slice(0, 30)} [${cur}]`;
    const description = `${String(a.description).slice(0, 160)} — Fikret (${staffName})`;
    const row = { entry_date: ymd(istanbulNow()), entry_type: type, category, payment_method, amount, description };
    if (!a.confirmed) return { onay_gerekli: true, ozet: row, not: 'Kişiye özetle, "kasaya yazayım mı?" diye sor; evet gelince confirmed=true ile tekrar çağır.' };
    const r = await sbj('finance_ledger', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!r.ok) return { error: `Kasa kaydı yazılamadı (${r.status})` };
    await logAutomation('fikret_ledger', type, { by: staffName, amount, category }).catch(() => {});
    return { ok: true, yazilan: row };
  }

  async function toolDaily({ date }) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : ymd(istanbulNow());
    const [res, led] = await Promise.all([
      sbj(`reservations?select=room_id,status,check_in,check_out,guest_paid_total,paid_amount&check_in=lte.${d}&check_out=gte.${d}&status=neq.cancelled`),
      sbj(`finance_ledger?entry_date=eq.${d}&select=entry_type,category,payment_method,amount&limit=500`),
    ]);
    if (!res.ok || !led.ok) return { error: 'Panele ulaşılamadı' };
    const rr = res.json || []; const ll = led.json || [];
    const sum = (a) => Math.round(a.reduce((t, x) => t + Number(x.amount || 0), 0));
    const by = {};
    for (const x of ll) { const k = `${x.entry_type}|${x.payment_method}`; by[k] = (by[k] || 0) + Number(x.amount || 0); }
    const depRes = await sbj(`reservations?select=reservation_code,room_id,check_in,deposit_due_at&deposit_status=eq.pending&status=eq.confirmed&order=deposit_due_at.asc&limit=20`);
    const kapora_bekleyen = depRes.ok ? (depRes.json || []).map((x) => ({ kod: x.reservation_code, oda: x.room_id, giris: x.check_in, son_tarih: x.deposit_due_at })) : [];
    return {
      tarih: d,
      dolu_oda: new Set(rr.filter((x) => ['checked_in', 'confirmed'].includes(x.status) && x.check_out > d).map((x) => x.room_id)).size,
      girisler: rr.filter((x) => x.check_in === d).length, cikislar: rr.filter((x) => x.check_out === d).length,
      kasa_gelir: sum(ll.filter((x) => x.entry_type === 'gelir')), kasa_gider: sum(ll.filter((x) => x.entry_type === 'gider')),
      yonteme_gore: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v)])),
      kapora_bekleyen,
      not: 'Gelir/gider toplamları farklı para birimlerini karıştırabilir; yöntem etiketindeki [EUR/TRY] dağılımına bak. kapora_bekleyen: kaporası gelmemiş ileri tarihli rezervasyonlar, son_tarih geçince otomatik iptal olur.',
    };
  }

  // Müşteri sohbetini devral: who boşsa en son cevapsız müşteri, doluysa ad/numara eşleşmesi.
  async function toolCustomerChat(digits, { who }) {
    if (!waAssistant?.engage) return { error: 'müşteri asistanı bağlı değil' };
    const q = String(who || '').replace(/^@/, '').toLocaleLowerCase('tr-TR').trim();
    const qd = q.replace(/\D/g, '');
    const chats = await client.getChats();
    let pick = null;
    for (const chat of chats.slice(0, 120)) {
      const id = chat.id?._serialized || '';
      if (chat.isGroup || id.endsWith('@g.us') || id.endsWith('@broadcast') || id === 'status@broadcast') continue;
      const user = String(chat.id?.user || '');
      if (staff[user] || user === onurcanPhone) continue;
      if (q) {
        const name = String(chat.name || '').toLocaleLowerCase('tr-TR');
        let ct = null; try { ct = await chat.getContact(); } catch {}
        const hay = `${name} ${String(ct?.pushname || '').toLocaleLowerCase('tr-TR')} ${String(ct?.name || '').toLocaleLowerCase('tr-TR')} ${ct?.number || ''} ${user}`;
        if (hay.includes(q) || (qd.length >= 7 && hay.includes(qd))) { pick = { chat, ct }; break; }
      } else {
        const last = chat.lastMessage;
        if (last && !last.fromMe && Date.now() - last.timestamp * 1000 < 12 * 3600000) { pick = { chat }; break; }
      }
    }
    if (!pick) return { error: q ? `"${who}" adlı müşteriyi WhatsApp sohbetlerinde bulamadım (Instagram/başka kanal olabilir)` : 'Son 12 saatte cevap bekleyen WhatsApp müşterisi yok' };
    let ct = pick.ct; if (!ct) { try { ct = await pick.chat.getContact(); } catch {} }
    const cDigits = String(ct?.number || pick.chat.id?.user || '').replace(/\D/g, '');
    const res = await waAssistant.engage(pick.chat.id._serialized, cDigits);
    await logAutomation('fikret_customer_chat', res.sent ? 'sent' : 'none', { by: staff[digits], phone_last4: cDigits.slice(-4) }).catch(() => {});
    return { ok: res.sent, musteri: ct?.pushname || ct?.name || pick.chat.name || `***${cDigits.slice(-4)}`, gonderilen_cevap: res.text, not: res.sent ? undefined : 'Cevap gönderilmedi (asistan boş döndü/bekletildi/müşteri yazışmayı bitirmiş olabilir).' };
  }

  async function toolMessageStaff(digits, { to, text, urgent }) {
    const target = findStaff(to);
    if (!target) return { error: `${to} ekipte bulunamadı` };
    const from = staff[digits];
    const body = `🧔 ${from} iletiyor: ${String(text).slice(0, 800)}`;
    await safeSendMessage(`${target}@c.us`, body);
    if (urgent) {
      for (let i = 0; i < 2; i += 1) {
        await new Promise((r) => setTimeout(r, 15000));
        await safeSendMessage(`${target}@c.us`, `🔔 ${staff[target].split(' ')[0]}, uyan! ${from} seni arıyor. Lütfen cevap ver.`);
      }
      if (elevenKey && MessageMedia) {
        try { await rawSend(client, `${target}@c.us`, await ttsMedia(`${staff[target].split(' ')[0]}, uyan! ${from} sana ulaşmaya çalışıyor. Lütfen WhatsApp'a bak.`), { sendAudioAsVoice: true }); } catch {}
      }
    }
    await logAutomation('fikret_message_staff', urgent ? 'urgent' : 'sent', { by: from, to: staff[target] }).catch(() => {});
    return { ok: true, iletildi: staff[target], acil: Boolean(urgent), not: urgent ? 'Sesli arama yapılamıyor; 3 mesaj + sesli not gitti.' : undefined };
  }

  async function toolPaymentRequest(digits, { phone, amount, reservation_code, customer_name, is_deposit }) {
    const to = String(phone || '').replace(/\D/g, '');
    const full = to.length === 10 ? `90${to}` : to.length === 11 && to.startsWith('0') ? `9${to}` : to;
    const amt = Math.round(Number(amount));
    if (full.length < 11 || full.length > 13) return { error: 'telefon geçersiz' };
    if (!(amt > 0) || amt > 500000) return { error: 'tutar geçersiz' };
    const code = String(reservation_code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
    const link = `https://www.modasuitehotel.com/?odeme=${encodeURIComponent(code)}&tutar=${amt}`;
    const first = String(customer_name || '').trim().split(' ')[0];
    // İleri tarihli kapora: oda/tarihi panelden çekip rezervasyona 7 günlük kapora süresi işliyoruz,
    // böylece wa_expire_unpaid_deposits süresi dolanı otomatik iptal eder (owner onayı 27.12 ile).
    let stayLine = null;
    if (is_deposit && code) {
      try {
        const r = await fetch(`${supabaseUrl}/rest/v1/reservations?reservation_code=eq.${encodeURIComponent(code)}&select=id,check_in,check_out,rooms(name)&limit=1`, { headers: sbHeaders });
        const rows = r.ok ? await r.json() : [];
        const res0 = rows?.[0];
        if (res0?.id) {
          stayLine = `🏨 ${res0.rooms?.name || ''} • 📅 ${res0.check_in} → ${res0.check_out}`.trim();
          await fetch(`${supabaseUrl}/rest/v1/reservations?id=eq.${res0.id}`, {
            method: 'PATCH', headers: sbHeaders,
            body: JSON.stringify({ deposit_status: 'pending', deposit_due_at: new Date(Date.now() + 7 * 86400000).toISOString() }),
          }).catch(() => {});
        }
      } catch { /* oda/tarih bulunamazsa mesaj genel geçer, kapora takibi atlanır */ }
    }
    const statusLink = code ? `https://www.modasuitehotel.com/?durum=${encodeURIComponent(code)}` : null;
    const body = [
      '🌿 *MODA SUITE HOTEL*',
      '',
      `${first ? `Merhaba ${first},` : 'Merhaba,'} ödeme bilgilerinizi iletiyoruz ✨`,
      '',
      '┈┈┈┈┈┈┈┈┈┈┈┈┈┈',
      `💳 Ödenecek tutar: *₺${amt.toLocaleString('tr-TR')}*`,
      ...(code ? [`🔖 Rezervasyon kodu: ${code}`] : []),
      ...(stayLine ? [stayLine] : []),
      '┈┈┈┈┈┈┈┈┈┈┈┈┈┈',
      '',
      'Havale/EFT bilgileri ve dekont yükleme için:',
      `👉 ${link}`,
      '',
      'Dekontunuzu bu sayfadan yüklediğinizde bize anında ulaşır ✅',
      ...(is_deposit ? ['', '⚠️ Bu bir kapora talebidir: kapora 7 gün içinde yatmazsa rezervasyon otomatik iptal edilir ve oda serbest bırakılır.'] : []),
      ...(statusLink ? ['', `Rezervasyon durumunuzu dilediğiniz zaman şu adresten kontrol edebilirsiniz (kod + telefon ile): ${statusLink}`] : []),
      '_Moda Suite Hotel_',
    ].join(String.fromCharCode(10));
    // linkPreview:true — mesajda ödeme/durum linki var, WhatsApp'ta site logosu önizlemesi çıksın.
    await safeSendMessage(`${full}@c.us`, body, { linkPreview: true });
    await logAutomation('fikret_payment_request', 'sent', { by: staff[digits], phone_last4: full.slice(-4), amount: amt, code, is_deposit: Boolean(is_deposit) }).catch(() => {});
    return { ok: true, gonderildi: `***${full.slice(-4)}`, tutar: amt, kod: code || undefined };
  }

  async function toolRelay({ to, text }) {
    const key = String(to || '').toLocaleLowerCase('tr-TR');
    const i = pendingAsks.findIndex((p) => p.name.toLocaleLowerCase('tr-TR').includes(key) || key.includes(p.name.toLocaleLowerCase('tr-TR')));
    const target = i >= 0 ? pendingAsks[i] : null;
    const digits = target?.digits || Object.keys(staff).find((d) => key && staff[d].toLocaleLowerCase('tr-TR').includes(key));
    if (!digits) return { error: 'Kime ileteceğimi bulamadım' };
    await safeSendMessage(`${digits}@c.us`, `🧔 ${String(text).slice(0, 800)}`);
    if (i >= 0) pendingAsks.splice(i, 1);
    return { ok: true, iletildi: staff[digits] };
  }

  // Ekip için fiyat: site fiyatı + nakit/kart en düşük (müşteri asistanıyla aynı kurallar) + kısa konaklama.
  const CASH = { weekday: 0.8, weekend: 0.9, holiday: 1 };
  const CARD = { weekday: 0.95, weekend: 1, holiday: 1 };
  const up250 = (n) => Math.ceil(n / 250) * 250;
  async function toolPrices({ date, nights, room }) {
    const d0 = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : ymd(istanbulNow());
    const n = Math.min(Math.max(Number(nights) || 1, 1), 30);
    const ci = new Date(`${d0}T12:00:00`);
    const co = new Date(ci); co.setDate(co.getDate() + n);
    const r = await fetch(`${supabaseUrl}/rest/v1/rpc/get_room_availability`, {
      method: 'POST', headers: sbHeaders, body: JSON.stringify({ p_check_in: d0, p_check_out: ymd(co) }),
    });
    const rows = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(rows)) return { error: 'Panele ulaşılamadı' };
    const list = rows
      .filter((x) => Number(x.weekday_price) > 0 && (!room || Number(x.room_number) === Number(room)))
      .sort((a, b) => Number(a.room_number) - Number(b.room_number))
      .map((x) => {
        let total = 0; let cash = 0; let card = 0;
        for (let i = 0; i < n; i += 1) {
          const d = new Date(ci); d.setDate(d.getDate() + i);
          const p = nightlyPrice(x.weekday_price, x.weekend_price, d);
          const k = isHolidayDate(d) ? 'holiday' : isWeekendDate(d) ? 'weekend' : 'weekday';
          total += p; cash += p * CASH[k]; card += p * CARD[k];
        }
        const no = Number(x.room_number);
        return {
          oda: no, musait: Boolean(x.is_available), site_fiyati: total,
          nakit_en_dusuk: Math.min(total, up250(cash)), kart_en_dusuk: Math.min(total, up250(card)),
          kisa_konaklama: { nakit_baslangic: minShortStayPrice(no) + 500, nakit_taban: minShortStayPrice(no), kart_taban: minShortStayPrice(no, 'card') },
        };
      });
    return { giris: d0, gece: n, yilbasi_donemi: isHolidayDate(ci), not: 'Yılbaşı ve hafta sonu kapora alınır.', odalar: list };
  }

  async function callModel(messages, model = MODEL) {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, tools: TOOLS, temperature: 0.7, max_tokens: 2500 }),
    });
    if (!r.ok) {
      if (model !== FALLBACK_MODEL) return callModel(messages, FALLBACK_MODEL);
      throw new Error(`AI ${r.status}`);
    }
    const j = await r.json();
    return j.choices?.[0]?.message || {};
  }

  async function respond(digits, text, imageUrl) {
    const staffName = staff[digits];
    const h = history.get(digits) || [];
    h.push({ role: 'user', content: text });
    const messages = [{ role: 'system', content: SYSTEM(istanbulNow(), staffName) }, ...h.slice(-HISTORY_MAX)];
    // Kimlik olmayan fotoğraf: bu turda modele görselin kendisini göster (geçmişe yalnızca metin yazılır).
    if (imageUrl) messages[messages.length - 1] = { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: imageUrl } }] };
    if (digits === onurcanPhone && pendingAsks.length) {
      messages.splice(1, 0, { role: 'system', content: `Onurcan'a sorduğun, cevap bekleyen sorular: ${pendingAsks.map((p) => `${p.name}: "${p.question}"`).join(' | ')}. Onurcan'ın mesajı bunlardan birinin cevabıysa relay_answer ile o kişiye ilet (kendi tarzınla, kısa), sonra Onurcan'a "ilettim" de.` });
    }
    let toolsUsed = 0; let nudged = false;
    for (let i = 0; i < 6; i += 1) {
      const msg = await callModel(messages);
      const calls = msg.tool_calls || [];
      if (!calls.length) {
        let out = String(msg.content || '').trim();
        // Araç çağırmadan "yaptım/açtım/ilettim" demek yasak: bir kez zorla, araç çağırsın.
        if (!toolsUsed && !nudged && /(açtım|kapattım|hallettim|ilettim|gönderdim|attım|yazdım|haber verdim|uyandır|kaydettim|bakıyorum|kontrol ed|yazıyorum|yazarım|konuşuyorum|konuşurum|söylüyorum|söylerim|iletiyorum|iletirim|atıyorum|atarım|şimdi yaz|hemen yaz)/i.test(out)) {
          nudged = true;
          messages.push({ role: 'assistant', content: out });
          messages.push({ role: 'system', content: 'Az önce bir işi yaptığını söyledin ama HİÇBİR ARAÇ ÇAĞIRMADIN, yani iş yapılmadı. Şimdi uygun aracı (camera_snapshot, night_guard, message_staff, draft_stay, ask_onurcan…) GERÇEKTEN çağır, sonra sonucu söyle.' });
          continue;
        }
        if (!out) { // Gemini bazen araç sonrası boş döner: yedek modelle bir kez daha dene
          const alt = await callModel(messages, FALLBACK_MODEL).catch(() => ({}));
          out = String(alt.content || '').trim() || (toolsUsed ? 'Tamamdır 👍' : 'Bir aksilik oldu, Onur\'a haber veriyorum 🙏');
        }
        h.push({ role: 'assistant', content: out });
        history.set(digits, h.slice(-HISTORY_MAX));
        return out;
      }
      toolsUsed += calls.length;
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: calls, ...(msg.reasoning_details ? { reasoning_details: msg.reasoning_details } : {}) });
      for (const c of calls) {
        let args = {};
        try { args = JSON.parse(c.function?.arguments || '{}'); } catch {}
        let result;
        try {
          const n = c.function?.name;
          if (n === 'get_occupancy') result = await toolOccupancy(args);
          else if ((n === 'draft_stay' || n === 'confirm_draft') && !RECORDERS.has(staffName)) result = { error: 'Bu kişi panele kayıt giremez; Onurcan, Nurcan Abla veya Özlem girer. Kibarca söyle.' };
          else if (n === 'draft_stay') result = toolDraft(digits, args);
          else if (n === 'confirm_draft') result = await toolConfirm(digits, staffName);
          else if (n === 'ask_onurcan') result = await toolAsk(digits, staffName, args);
          else if (n === 'room_prices') result = await toolPrices(args);
          else if (n === 'payment_request' && !RECORDERS.has(staffName)) result = { error: 'Ödeme isteğini yalnızca Onurcan, Nurcan Abla veya Özlem gönderebilir; ask_onurcan ile ilet.' };
          else if (n === 'payment_request') result = await toolPaymentRequest(digits, args);
          else if (n === 'relay_answer') result = await toolRelay(args);
          else if (n === 'message_staff' && args.urgent && !ADMINS.has(staffName)) result = { error: 'Uyandırma/acil mesajı yalnızca Onurcan veya Nurcan Abla isteyebilir.' };
          else if (['camera_snapshot', 'night_guard'].includes(n) && !ADMINS.has(staffName)) result = { error: 'Bu işi yalnızca Onurcan veya Nurcan Abla isteyebilir; ask_onurcan ile bildir.' };
          else if (['move_room', 'check_out', 'edit_reservation', 'ledger_entry'].includes(n) && !RECORDERS.has(staffName)) result = { error: 'Bu işlemi yalnızca Onurcan, Nurcan Abla veya Özlem yaptırabilir; ask_onurcan ile ilet.' };
          else if (n === 'cancel_reservation' && !ADMINS.has(staffName)) result = { error: 'İptali yalnızca Onurcan veya Nurcan Abla yaptırabilir; ask_onurcan ile ilet.' };
          else if (n === 'move_room') result = await toolMoveRoom(staffName, args);
          else if (n === 'check_out') result = await toolCheckOut(staffName, args);
          else if (n === 'find_reservation') result = await toolFindRes(args);
          else if (n === 'edit_reservation') result = await toolEditRes(staffName, args);
          else if (n === 'cancel_reservation') result = await toolCancelRes(staffName, args);
          else if (n === 'ledger_entry') result = await toolLedger(staffName, args);
          else if (n === 'daily_summary') result = await toolDaily(args);
          else if (n === 'handle_customer_chat' && !RECORDERS.has(staffName)) result = { error: 'Müşteri sohbetini yalnızca Onurcan, Nurcan Abla veya Özlem devrettirebilir.' };
          else if (n === 'handle_customer_chat') result = await toolCustomerChat(digits, args);
          else if (n === 'camera_snapshot') result = await toolSnapshot(digits, args);
          else if (n === 'night_guard') result = await toolGuard(digits, args);
          else if (n === 'message_staff') result = await toolMessageStaff(digits, args);
          else result = { error: 'bilinmeyen araç' };
        } catch (e) { result = { error: String(e?.message || e) }; }
        messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(result) });
      }
    }
    return 'Kafam karıştı birader, Onur\'a soruyorum 🙃';
  }

  // true dönerse mesaj Fikret'e aitti (diğer işleyiciler karışmasın).
  async function onMessage(m, digits) {
    if (!staff[digits]) return false;
    const body = String(m.body || '').trim();
    const low = body.toLocaleLowerCase('tr-TR');
    if (low.startsWith('asistan')) return false; // müşteri asistanı komutları
    // m.from @lid / kullanıcı adı olabiliyor; client.sendMessage oraya gidemiyor → müşteri asistanı gibi m.reply kullan.
    const reply = async (t) => {
      try { await m.reply(t, undefined, { sendSeen: false }); } catch (e) {
        console.error('⚠️ Fikret m.reply hata, telefona gönderiliyor:', e?.message || e);
        await safeSendMessage(`${digits}@c.us`, t);
      }
    };
    if ((low === 'fikret aç' || low === 'fikret ac' || low === 'fikret kapat' || low === 'fikret durum') && (digits === onurcanPhone || staff[digits] === 'Nurcan Abla')) {
      if (low !== 'fikret durum') {
        enabled = !low.endsWith('kapat');
        await logAutomation('fikret_switch', enabled ? 'on' : 'off', { by: digits }).catch(() => {});
      }
      await reply(enabled ? '🧔 Fikret burada. Ne lazım patron? (kapatmak: *fikret kapat*)' : '😴 Fikret kapalı. Açmak için: *fikret aç*');
      return true;
    }
    const isVoice = m.type === 'ptt' || m.type === 'audio';
    const isImage = m.type === 'image';
    if (!enabled || (m.type !== 'chat' && !isVoice && !isImage) || (!body && !isVoice && !isImage)) return false;
    if (!apiKey) return false;
    const today = ymd(istanbulNow());
    if (counter.day !== today) { counter.day = today; counter.n = 0; }
    if (counter.n >= MAX_PER_DAY || busy.has(digits)) return true;
    counter.n += 1;
    busy.add(digits);
    try {
      let input = body; let imageUrl = '';
      if (isVoice) {
        if (!elevenKey) { await reply('Sesli dinleyemiyorum şu an birader, yazıver 🙏'); return true; }
        const heard = await sttText(m);
        if (!heard) { await reply('Sesi çözemedim, bir daha atar mısın ya da yazar mısın?'); return true; }
        input = `[sesli mesaj] ${heard}`;
      }
      if (isImage) {
        const id = await readIdPhoto(m).catch((e) => { console.error('⚠️ Fikret görsel:', e?.message || e); return null; });
        const cap = body ? ` Mesaj: ${body}` : '';
        if (id && id.belge && id.belge !== 'degil') input = `[kimlik fotoğrafı okundu] ${[id.ad, id.soyad].filter(Boolean).join(' ') || 'ad okunamadı'} / Uyruk: ${id.uyruk || '?'} / Belge: ${id.belge}${id.dogum_yili ? ` / Doğum yılı: ${id.dogum_yili}` : ''}.${cap}`;
        else if (id) { input = `[fotoğraf gönderildi — kimlik değil: ${String(id.aciklama || '').slice(0, 120)}. Fotoğrafı sen de görüyorsun; isteğe göre yorumla/cevapla.]${cap}`; imageUrl = id._img || ''; }
        else input = `[fotoğraf gönderildi ama okunamadı]${cap}`;
      }
      // Sesli cevap yalnızca Onurcan açıkça izin verince (tek seferlik).
      const voiceOk = Boolean(elevenKey && MessageMedia && digits === onurcanPhone && VOICE_GRANT.test(input.toLocaleLowerCase('tr-TR')));
      const out = await respond(digits, voiceOk ? `${input}
(Not: Onurcan izin verdi, bu cevabın sesli gidecek.)` : input, imageUrl);
      if (out && voiceOk) {
        try {
          const media = await ttsMedia(out);
          await m.reply(media, undefined, { sendAudioAsVoice: true, sendSeen: false });
          await logAutomation('fikret_voice', 'sent', { chars: out.length }).catch(() => {});
        } catch (e) {
          console.error('⚠️ Fikret ses hata:', e?.message || e);
          await reply(out);
        }
      } else if (out) await reply(out);
      for (const { media, caption } of outMedia.get(digits) || []) {
        try { await m.reply(media, undefined, { caption, sendSeen: false, sendMediaAsHd: true }); } catch (e) {
          await rawSend(client, `${digits}@c.us`, media, { caption }).catch((e2) => console.error('⚠️ Fikret kamera gönderim:', e2?.message || e2));
        }
      }
      outMedia.delete(digits);
    } catch (e) {
      console.error('⚠️ Fikret hata:', e?.message || e);
    } finally { busy.delete(digits); }
    return true;
  }

  return { loadState, onMessage, _test: { toolDraft, toolOccupancy, toolPrices, respond } };
}
