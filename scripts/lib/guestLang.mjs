// Misafirin yazdığı dili bulur ve Fikret'in cevabının aynı dilde olmasını denetlemeye yarar.
//
// Neden var: 28 Ara 2026'da İngilizce yazan konaklayan misafire Türkçe cevap gitti (talimattaki hazır Türkçe cümle
// aynen kopyalanmıştı). Dil artık modelin insafına bırakılmaz: önce dil bulunur, cevap gönderilmeden kontrol edilir.
// Bilinçli tercih: emin olunamayan metinde null döner; null iken hiçbir şey zorlanmaz.

export const LANG_NAMES = {
  tr: 'Türkçe', en: 'İngilizce (English)', de: 'Almanca (Deutsch)', ru: 'Rusça (русский)', uk: 'Ukraynaca (українська)', ar: 'Arapça (العربية)',
  fa: 'Farsça (فارسی)', fr: 'Fransızca (français)', es: 'İspanyolca (español)', it: 'İtalyanca (italiano)', az: 'Azerbaycan Türkçesi',
  zh: 'Çince (中文)', ja: 'Japonca (日本語)', ko: 'Korece (한국어)', el: 'Yunanca (ελληνικά)', he: 'İbranice (עברית)',
};

// Yazı sistemi tek başına dili belli edenler
const SCRIPTS = [
  ['ja', /[぀-ヿ]/gu], ['ko', /[가-힯]/gu], ['zh', /[㐀-鿿]/gu],
  ['ru', /[Ѐ-ӿ]/gu], ['ar', /[؀-ۿ]/gu], ['el', /[Ͱ-Ͽ]/gu], ['he', /[֐-׿]/gu],
];

// Latin harfli dillerde sık geçen kelimeler. Birden çok dilde geçen kelimeler (hotel, check, late, ok...) bilerek yok.
const W = (s) => new Set(s.split(/\s+/));
const WORDS = {
  tr: W(`merhaba merhabalar selam selamlar günaydın gunaydin iyi günler gunler akşamlar aksamlar geceler ve bir bu şu için icin var mı mi mu mü
    yok kaç kac ne nasıl nasil nerede nereden hangi oda odanız odaniz odam odamda odada odası süit gece gecelik kişi kisi kişilik kisilik fiyat fiyatı
    fiyatlar ücret ucret rezervasyon müsait musait müsaitlik musaitlik miyim misiniz musunuz miyiz lütfen lutfen teşekkürler tesekkurler teşekkür
    tesekkur ederim ederiz sağolun sagolun tamam evet hayır hayir yarın yarin bugün bugun akşam aksam sabah hafta sonu ocak şubat mart nisan mayıs
    haziran temmuz ağustos eylül ekim kasım aralık aralik istiyorum istiyoruz lazım lazim ama çok cok daha olur olsun değil degil ben biz siz sizin
    bana bize benim bizim kadar sonra önce once jakuzili kahvaltı kahvalti dahil havlu sıcak sicak su gelmiyor çalışmıyor calismiyor şifre sifre
    ilettim ekibimiz ekibimize misafir talebinizi geri dönüş kısa kisa sürede surede giriş giris çıkış cikis kalmak konaklama mümkün mumkun`),
  en: W(`the a an is are was were be been am i i'm im i'd i'll i've you your you're we our us it its this that these those my me he she they there here
    and or but not no yes with for from to of on at in by if can could would will should do does did have has had how what when where which why who
    hi hey hello good morning evening afternoon night thanks thank please sorry room rooms price book booking reservation available availability
    tonight tomorrow today week warm water shower issue issues problem anything something done need want looking stay staying nights people person
    team staff help let know shortly soon still also just about than then any some much many late early arrive arrival checkout dear guest welcome
    passed request take care happy enjoy great sure okay breakfast included towels password working`),
  de: W(`der die das ein eine einen ist sind war und oder aber nicht kein keine mit für fur von zu im am auf bei ich wir sie ihr ihre mein meine unser
    hallo guten morgen abend tag danke bitte zimmer preis buchen buchung verfügbar heute morgen nacht nächte personen haben habe hat können
    kann gibt es wie was wann wo warum möchte möchten brauche warmes wasser dusche frühstück`),
  fr: W(`le la les un une des est sont et ou mais pas avec pour de du au aux je nous vous votre mon ma mes notre bonjour bonsoir merci chambre prix
    réserver réservation disponible ce cette demain nuit nuits personnes avez avons ai peut pouvez comment quand où combien s'il plaît eau chaude`),
  es: W(`el los las un una es son y o pero no con para de del en yo nosotros usted su mi hola buenos buenas días tardes noches gracias por favor
    habitación precio reservar reserva disponible hoy mañana noche noches personas tiene tienen puede cuánto cuando dónde cómo quiero agua caliente`),
  it: W(`il lo gli una è sono e ma non con per di del della io noi voi suo mio ciao buongiorno buonasera grazie favore camera prezzo prenotare
    prenotazione disponibile oggi domani notte notti persone avete possiamo posso quanto quando dove come vorrei acqua calda`),
};

const strip = (s) => String(s || '')
  .replace(/<<VERİ:[\s\S]*?<<VERİ SONU>>/g, ' ') // iletilen mesaj misafirin dili sayılmaz
  .replace(/\[[^\]\n]*\]/g, ' ') // [fotoğraf gönderildi] gibi işaretler
  .replace(/https?:\/\/\S+|\S+@\S+|www\.\S+/gi, ' ')
  // Özel adlar dil belirtmez: "near Kadıköy?" İngilizcedir.
  .replace(/moda suite( hotel)?|arka bahçe|fikret|kad[ıi]k[öo]y|be[şs]ikta[şs]|[üu]sk[üu]dar|i?stanbul|istanbul|[şs]i[şs]li|beyo[ğg]lu|r[ıi]za pa[şs]a|cafera[ğg]a|s[üu]reyya|bahariye|sabiha g[öo]k[çc]en/giu, ' ');

function scores(text) {
  const s = strip(text).toLowerCase().replace(/i̇/g, 'i').replace(/[’`´]/g, "'");
  const letters = (s.match(/\p{L}/gu) || []).length;
  if (!letters) return { lang: null, score: 0 };
  for (const [lang, re] of SCRIPTS) {
    const n = (s.match(re) || []).length;
    if (n >= 2 && n / letters > 0.35) {
      if (lang === 'ru' && /[іїєґ]/.test(s)) return { lang: 'uk', score: n };
      if (lang === 'ar' && /[پچژگ]/.test(s)) return { lang: 'fa', score: n };
      return { lang, score: Math.max(2, n) };
    }
  }
  if (/ə/.test(s)) return { lang: 'az', score: 3 };
  const tokens = s.match(/[\p{L}']+/gu) || [];
  const pts = Object.fromEntries(Object.keys(WORDS).map((k) => [k, 0]));
  for (const t of tokens) {
    for (const k of Object.keys(WORDS)) if (WORDS[k].has(t)) pts[k] += 1;
    if (/[ığş]/.test(t)) pts.tr += 1; // bu harfler yalnız Türkçede
    else if (/(iyorum|ıyorum|uyorum|iyoruz|ıyoruz|ecek|acak|misiniz|mısınız|musunuz|abilir|ebilir|larınız|leriniz|sınız|siniz)$/.test(t)) pts.tr += 1;
    if (/ß/.test(t)) pts.de += 1;
    if (/ñ|¿|¡/.test(t)) pts.es += 1;
  }
  const [first, second] = Object.entries(pts).sort((a, b) => b[1] - a[1]);
  if (!first[1] || first[1] === second[1]) return { lang: null, score: 0 };
  return { lang: first[0], score: first[1] };
}

// Metnin dili; emin değilse null. min: en az kaç kanıt (kısa "Hello" için 1 yeter).
export function detectLang(text, min = 1) {
  const r = scores(text);
  return r.score >= min ? r.lang : null;
}

// Misafirin dili: en yeni satırdan geriye bakılır. Net satır (2+ kanıt) hemen belirler;
// "thanks", "ok" gibi zayıf satırlar ancak başka net satır yoksa sayılır.
export function guestLang(userTexts) {
  const lines = userTexts.flatMap((t) => String(strip(t)).split('\n')).map((l) => l.trim()).filter(Boolean).reverse();
  let weak = null;
  for (const l of lines) {
    const r = scores(l);
    if (r.score >= 2) return r.lang;
    if (r.lang && !weak) weak = r.lang;
  }
  return weak;
}

// Cevap yanlış dilde mi? Yalnız ikisi de net biliniyorsa evet.
export function isWrongLang(reply, lang) {
  if (!lang) return false;
  const got = detectLang(reply, 2);
  if (!got || got === lang) return false;
  if ((lang === 'az' && got === 'tr') || (lang === 'uk' && got === 'ru')) return false;
  return true;
}

// Hazır cümleler (modelden bağımsız, her zaman doğru dilde). Listede olmayan dilde İngilizce kullanılır.
const SAY = {
  tr: {
    intro: "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂",
    hold: "Merhaba, ben Fikret — Moda Suite Hotel'in dijital asistanıyım 🙂 Mesajınızı aldım; kısa süre içinde buradan yanıt vereceğiz 🌿",
    handed: 'Talebinizi ekibimize ilettim; en kısa sürede ilgilenecekler 🙂',
    follow: 'Merhaba, ben Fikret 🙂 Dün baktığımız konaklama için aklınızda bir soru kaldıysa yardımcı olmaktan memnuniyet duyarım. Tarih, oda ya da ödemede size uygun bir yol bulabiliriz 🌿',
    askDates: 'Hangi tarihler ve kaç kişi için bakalım? 🙂',
    manager: 'Size özel bir fiyat için müdürümüze soruyorum, birkaç dakika içinde dönüyoruz 🙂',
  },
  en: {
    intro: "Hello, I'm Fikret — Moda Suite Hotel's digital assistant 🙂",
    hold: "Hello, I'm Fikret — Moda Suite Hotel's digital assistant 🙂 I got your message; we will reply here shortly 🌿",
    handed: "Thank you. I've passed your request to our team and they will take care of it as soon as possible 🙂",
    follow: "Hello, it's Fikret 🙂 If you still have a question about the stay we looked at yesterday, I'd be glad to help. We can find a date, room or payment option that suits you 🌿",
    askDates: 'Which dates and how many guests should I check for? 🙂',
    manager: "I'm asking our manager for a special price for you; we'll be back to you in a few minutes 🙂",
  },
  de: {
    intro: 'Hallo, ich bin Fikret — der digitale Assistent des Moda Suite Hotel 🙂',
    hold: 'Hallo, ich bin Fikret — der digitale Assistent des Moda Suite Hotel 🙂 Ihre Nachricht ist angekommen; wir antworten hier in Kürze 🌿',
    handed: 'Vielen Dank. Ich habe Ihr Anliegen an unser Team weitergegeben; es kümmert sich so schnell wie möglich darum 🙂',
    follow: 'Hallo, hier ist Fikret 🙂 Falls Sie noch eine Frage zu dem gestern angefragten Aufenthalt haben, helfe ich gern. Wir finden eine passende Lösung für Termin, Zimmer oder Zahlung 🌿',
    askDates: 'Für welche Daten und wie viele Personen darf ich nachsehen? 🙂',
    manager: 'Ich frage unseren Manager nach einem besonderen Preis für Sie; wir melden uns in wenigen Minuten 🙂',
  },
  ru: {
    intro: 'Здравствуйте, я Fikret — цифровой ассистент Moda Suite Hotel 🙂',
    hold: 'Здравствуйте, я Fikret — цифровой ассистент Moda Suite Hotel 🙂 Я получил ваше сообщение; мы скоро ответим здесь 🌿',
    handed: 'Спасибо. Я передал вашу просьбу нашей команде, ею займутся как можно скорее 🙂',
    follow: 'Здравствуйте, это Fikret 🙂 Если остались вопросы о проживании, которое мы смотрели вчера, с радостью помогу. Подберём удобные даты, номер или способ оплаты 🌿',
    askDates: 'На какие даты и для скольких гостей посмотреть? 🙂',
    manager: 'Я уточняю у менеджера специальную цену для вас, ответим через несколько минут 🙂',
  },
  ar: {
    intro: 'مرحبًا، أنا Fikret — المساعد الرقمي لفندق Moda Suite Hotel 🙂',
    hold: 'مرحبًا، أنا Fikret — المساعد الرقمي لفندق Moda Suite Hotel 🙂 وصلتني رسالتك وسنرد عليك هنا قريبًا 🌿',
    handed: 'شكرًا لك. لقد نقلت طلبك إلى فريقنا وسيهتمون به في أقرب وقت ممكن 🙂',
    follow: 'مرحبًا، أنا Fikret 🙂 إذا كان لديك أي سؤال عن الإقامة التي اطلعنا عليها أمس فيسعدني مساعدتك 🌿',
    askDates: 'ما التواريخ وكم عدد الضيوف؟ 🙂',
    manager: 'أسأل مديرنا عن سعر خاص لك، وسنعود إليك خلال بضع دقائق 🙂',
  },
};
export const say = (lang, key) => (SAY[lang === 'az' || !lang ? 'tr' : lang] || SAY.en)[key];
