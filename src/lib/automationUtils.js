import { savedFx } from './kasaMath.js';
// Kadıköy Moda Suite — Otomasyon Yardımcıları (Hoş Geldin & Ek Satış, 23:55 Z-Raporu JPEG)

export const Z_REPORT_WHATSAPP_NUMBER = '905447158200'; // +90 544 715 82 00

// Google İşletme Profili "Yorum yaz" kısa linki (misafiri doğrudan yorum ekranına götürür).
// Google kuralı: yorum karşılığında ikram/indirim vaat edilmez, yıldız sayısı istenmez.
export const GOOGLE_REVIEW_URL = 'https://g.page/r/CYG73DeQQ_LWEBM/review';

/**
 * Telefon ülke kodu + uyruğa göre otomatik misafir dili belirler
 * +90 / 05xx -> 'tr', +7/+375 -> 'ru', Körfez/Arap ülkeleri -> 'ar', +49/+43/+41 -> 'de', diğer -> 'en'
 */
export function detectGuestLanguage({ phone = '', nationality = '' } = {}) {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  if (digits) {
    if (
      (digits.length === 10 && digits.startsWith('5')) ||
      (digits.length === 11 && digits.startsWith('05')) ||
      digits.startsWith('90')
    ) {
      return 'tr';
    }
    if (digits.startsWith('7') || digits.startsWith('375') || digits.startsWith('380')) return 'ru';
    if (/^(966|971|965|974|973|968|962|961|964|20|212)/.test(digits)) return 'ar';
    if (/^(49|43|41)/.test(digits)) return 'de';
    return 'en';
  }
  const nat = String(nationality || '').trim().toUpperCase();
  if (!nat || /^(TR|TC|TUR|TURKEY|TÜRKİYE)$/.test(nat)) return 'tr';
  if (/RUS|UKRA|BELARUS|KAZAK/.test(nat)) return 'ru';
  if (/SUUD|SAUDI|ARAB|UAE|EMIRAT|KUWAIT|QATAR|EGYPT|MISIR|IRAQ|IRAK|JORDAN|ÜRDÜN|LEBANON|LÜBNAN|MOROCCO|FAS/.test(nat)) return 'ar';
  if (/ALMAN|GERMAN|DEU|AUSTRIA|AVUSTUR|SWISS|İSVİÇRE/.test(nat)) return 'de';
  return 'en';
}

/**
 * Madde 1: Misafir Hoş Geldin & Ek Satış (Upsell) WhatsApp Mesajı
 */
// Ağ adı ve şifre koda yazılmaz (repo herkese açık); panelde kayıtlı "Wi-Fi • Bölge" satırlarından gelir.
function buildWifiBlock(lang = 'tr', accounts = []) {
  const nets = (accounts || []).filter((a) => /^wi-?fi/i.test(a.service_name || '') && a.share_with_checked_in !== false && a.account_email && a.account_secret);
  const titles = {
    tr: '📶 *Ücretsiz Yüksek Hızlı Wi-Fi Ağlarımız:*',
    en: '📶 *Complimentary High-Speed Wi-Fi:*',
    ru: '📶 *Бесплатный высокоскоростной Wi-Fi:*',
    ar: '📶 *شبكات الواي فاي المجانية السريعة:*',
    de: '📶 *Kostenloses Highspeed-WLAN:*',
  };
  const passWord = {
    tr: 'Şifre',
    en: 'Password',
    ru: 'Пароль',
    ar: 'كلمة المرور',
    de: 'Passwort',
  }[lang] || 'Password';
  const askWifi = {
    tr: 'Şifre, misafir sayfanızda görünür: https://www.modasuitehotel.com/musteri.html — ya da bu sohbete yazın.',
    ru: 'Пароль — на странице гостя: https://www.modasuitehotel.com/musteri.html — или напишите нам здесь.',
    ar: 'كلمة المرور في صفحة الضيف: https://www.modasuitehotel.com/musteri.html أو راسلونا هنا.',
    de: 'Das Passwort finden Sie auf Ihrer Gästeseite: https://www.modasuitehotel.com/musteri.html — oder schreiben Sie uns hier.',
  }[lang] || 'Find the password on your guest page: https://www.modasuitehotel.com/musteri.html — or just message us here.';
  return [
    titles[lang] || titles.en,
    ...(nets.length ? nets.map((a) => `• \`${a.account_email}\` — ${passWord}: *${a.account_secret}*`) : [`• ${askWifi}`]),
  ];
}

export function buildWelcomeUpsellMessage({ guestName = '', roomNumber = '', lang = 'tr', accounts = [] } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  if (lang === 'ru') {
    const greet = cleanName ? `Здравствуйте, ${cleanName}!` : 'Уважаемый гость,';
    return [
      `✨ *Добро пожаловать в Kadıköy Moda Suite Hotel!*`,
      `${greet}`,
      ...(rmStr ? [`🔑 *Ваш номер: Комната ${rmStr}*`] : []),
      `📍 *Адрес:* Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
      `Мы рады приветствовать вас в самом сердце Моды. Наш ресепшн и кухня работают *круглосуточно (24/7)* — вы всегда можете написать нам в WhatsApp по любому вопросу!`,
      ``,
      `🥐 *Завтрак (09:30 – 11:30 | За доп. плату)*`,
      `Начните утро в нашем саду *Arka Bahçe* или закажите завтрак прямо в номер через *Room Service*.`,
      ``,
      `🛎️ *Круглосуточное обслуживание номеров 24/7 (За доп. плату)*`,
      `Вне зависимости от времени суток вы можете заказать в номер горячий чай, кофе, прохладительные напитки и свежие блюда.`,
      ``,
      `🌿 *Сад Arka Bahçe Lounge (Открыт до 02:00 ночи | За доп. плату)*`,
      `Вечером спускайтесь в наш сад — отдых, напитки и уютная атмосфера ждут вас до *02:00 ночи*.`,
      ``,
      ...buildWifiBlock('ru', accounts),
      ``,
      `📲 *Наши контакты и соцсети:*`,
      `🌐 Сайт: https://www.modasuitehotel.com`,
      `📸 Instagram (@modasuitehotel): https://www.instagram.com/modasuitehotel/`,
      `🎵 TikTok (@moda.suite): https://www.tiktok.com/@moda.suite`,
      ``,
      `Просто напишите нам сюда в любое время — желаем вам прекрасного отдыха! 💛`,
    ].join('\n');
  }
  if (lang === 'ar') {
    const greet = cleanName ? `مرحباً ${cleanName}،` : 'ضيفنا العزيز،';
    return [
      `✨ *أهلاً بكم في Kadıköy Moda Suite Hotel!*`,
      `${greet}`,
      ...(rmStr ? [`🔑 *غرفتكم: غرفة ${rmStr}*`] : []),
      `📍 *العنوان:* Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
      `يسعدنا استضافتكم في قلب منطقة مودا. مكتب الاستقبال والمطبخ لدينا مفتوحان *على مدار الساعة 24/7* — لا تترددوا في مراسلتنا عبر واتساب في أي وقت!`,
      ``,
      `🥐 *الإفطار الصباحي (09:30 – 11:30 | رسوم إضافية)*`,
      `استمتعوا بالإفطار في حديقتنا *Arka Bahçe* أو اطلبوه مباشرة إلى جناحكم عبر *خدمة الغرف*.`,
      ``,
      `🛎️ *خدمة الغرف 24/7 (رسوم إضافية)*`,
      `في أي وقت ليلاً أو نهاراً يمكنكم طلب الشاي الساخن، القهوة، المشروبات الباردة والوجبات الطازجة إلى غرفتكم.`,
      ``,
      `🌿 *حديقة Arka Bahçe (مفتوحة حتى 02:00 بعد منتصف الليل | رسوم إضافية)*`,
      `تفضلوا بالنزول إلى الحديقة للاستمتاع بالأجواء والمشروبات حتى الساعة *02:00 فجراً*.`,
      ``,
      ...buildWifiBlock('ar', accounts),
      ``,
      `📲 *تابعونا واستكشفوا المزيد:*`,
      `🌐 الموقع: https://www.modasuitehotel.com`,
      `📸 إنستغرام (@modasuitehotel): https://www.instagram.com/modasuitehotel/`,
      `🎵 تيك توك (@moda.suite): https://www.tiktok.com/@moda.suite`,
      ``,
      `نتمنى لكم إقامة سعيدة ومريحة! 💛`,
    ].join('\n');
  }
  if (lang === 'de') {
    const greet = cleanName ? `Hallo ${cleanName},` : 'Liebe(r) Gast,';
    return [
      `✨ *Willkommen im Kadıköy Moda Suite Hotel!*`,
      `${greet}`,
      ...(rmStr ? [`🔑 *Ihr Zimmer: Zimmer ${rmStr}*`] : []),
      `📍 *Adresse:* Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
      `Wir freuen uns, Sie im Herzen von Moda begrüßen zu dürfen. Unsere Rezeption & Küche sind *rund um die Uhr (24/7)* für Sie da — schreiben Sie uns jederzeit auf WhatsApp!`,
      ``,
      `🥐 *Frühstück (09:30 – 11:30 Uhr | Gegen Aufpreis)*`,
      `Genießen Sie Ihr Frühstück in unserem Garten *Arka Bahçe* oder bestellen Sie es bequem per *Zimmerservice*.`,
      ``,
      `🛎️ *24/7 Zimmerservice (Gegen Aufpreis)*`,
      `Rund um die Uhr servieren wir Ihnen heißen Tee, Kaffee, Erfrischungsgetränke und frische Speisen direkt aufs Zimmer.`,
      ``,
      `🌿 *Arka Bahçe Garten-Lounge (Bis 02:00 Uhr geöffnet | Gegen Aufpreis)*`,
      `Entspannen Sie abends in unserem Garten bis *02:00 Uhr* nachts bei Drinks und guter Atmosphäre.`,
      ``,
      ...buildWifiBlock('de', accounts),
      ``,
      `📲 *Folgen & Entdecken:*`,
      `🌐 Web: https://www.modasuitehotel.com`,
      `📸 Instagram (@modasuitehotel): https://www.instagram.com/modasuitehotel/`,
      `🎵 TikTok (@moda.suite): https://www.tiktok.com/@moda.suite`,
      ``,
      `Schreiben Sie uns hier jederzeit — wir wünschen Ihnen einen wundervollen Aufenthalt! 💛`,
    ].join('\n');
  }
  if (lang === 'en') {
    const greet = cleanName ? `Dear ${cleanName},` : 'Dear Guest,';
    return [
      `✨ *Welcome to Kadıköy Moda Suite Hotel!*`,
      `${greet}`,
      ...(rmStr ? [`🔑 *Your Room: Room ${rmStr}*`] : []),
      `📍 *Address:* Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
      `We are delighted to host you in the heart of Moda. Our reception & kitchen are open *24/7* — feel free to message us anytime on WhatsApp for whatever you need!`,
      ``,
      `🍽️ *Breakfast (09:30 – 11:30 | Extra Charge)*`,
      `Start your morning in our *Arka Bahçe (Garden)* or order breakfast directly to your suite via *Room Service*.`,
      ``,
      `🛎️ *24/7 Room Service (Extra Charge)*`,
      `Outside breakfast hours, regardless of the time, you can order hot tea, specialty coffee, cold soft drinks & fresh meals directly to your room.`,
      ``,
      `🌿 *Arka Bahçe Lounge (Open until 02:00 AM | Extra Charge)*`,
      `Come downstairs to our garden lounge until *02:00 AM* for drinks, snacks, music & a great atmosphere.`,
      ``,
      ...buildWifiBlock('en', accounts),
      ``,
      `📲 *Follow & Explore Us:*`,
      `🌐 Web: https://www.modasuitehotel.com`,
      `📸 Instagram (@modasuitehotel): https://www.instagram.com/modasuitehotel/`,
      `🎵 TikTok (@moda.suite): https://www.tiktok.com/@moda.suite`,
      ``,
      `Simply reply here anytime — we wish you a wonderful stay! 💛`,
    ].join('\n');
  }

  const greet = cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,';
  return [
    `✨ *Kadıköy Moda Suite Hotel’e Hoş Geldiniz!*`,
    `${greet}`,
    ...(rmStr ? [`🔑 *Odanız: Oda ${rmStr}*`] : []),
    `📍 *Adres:* Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy / İstanbul`,
    `Moda’nın kalbinde sizi ağırlamaktan büyük mutluluk duyuyoruz. Resepsiyonumuz ve mutfağımız *7/24 kesintisiz açıktır* — tüm ihtiyaçlarınız için bize dilediğiniz an WhatsApp’tan ulaşabilirsiniz.`,
    ``,
    `🥐 *Sabah Kahvaltısı (09:30 – 11:30 | Ekstra Ücretli)*`,
    `Sabahları *Arka Bahçe*’mizde keyifli bir kahvaltı yapabilir veya dilerseniz *Oda Servisi* ile odanıza kahvaltı isteyebilirsiniz.`,
    ``,
    `🛎️ *7/24 Oda Servisi (Ekstra Ücretli)*`,
    `Kahvaltı saatleri dışında da saat fark etmeksizin günün ve gecenin her anında odanıza sıcak çay, kahve, soğuk meşrubat ve taze yemek servisi alabilirsiniz.`,
    ``,
    `🌿 *Arka Bahçe Keyfi & Eğlence (Gece 02:00’ye Kadar | Ekstra Ücretli)*`,
    `Akşamları aşağıda yer alan *Arka Bahçe*’mize inerek gece *02:00’ye kadar* keyifli vakit geçirip eğlenceye katılabilirsiniz.`,
    ``,
    ...buildWifiBlock('tr', accounts),
    ``,
    `📲 *Bizi Takip Edin & Keşfedin:*`,
    `🌐 Web: https://www.modasuitehotel.com`,
    `📸 Instagram (@modasuitehotel): https://www.instagram.com/modasuitehotel/`,
    `🎵 TikTok (@moda.suite): https://www.tiktok.com/@moda.suite`,
    ``,
    `Her türlü talebiniz için bu sohbetten 7/24 yazmanız yeterli — keyifli konaklamalar dileriz! 💛`,
  ].join('\n');
}

/**
 * Sabah 09:30 Kahvaltı Hatırlatma Mesajı (Kişi başı ₺400 — Arka Bahçe & Oda Servisi aynı fiyat)
 */
export function buildArrivalDayPrepMessage({ guestName = '', reservationCode = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const mapUrl = 'https://maps.app.goo.gl/u4JCWSmk3KDNT2WeA';
  // Planlanan özellik (şimdilik pasif): true yapıldığında varış öncesi hızlı self check-in linki eklenir
  const ENABLE_PRE_ARRIVAL_SELF_CHECKIN_LINK = false;
  const selfCheckinUrl = reservationCode
    ? `https://www.modasuitehotel.com/musteri.html?tip=otel&kod=${encodeURIComponent(reservationCode)}`
    : 'https://www.modasuitehotel.com/musteri.html?tip=otel';

  if (lang === 'en') {
    return [
      `✨ *We’re Getting Your Suite Ready for Today!*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      `Your suite at *Kadıköy Moda Suite Hotel* is being prepared for your arrival — we’ve set the room temperature for your comfort. 🌿`,
      `If you arrive early or wish to unwind, our peaceful *Arka Bahçe* garden lounge and 24/7 reception are always ready to welcome you.`,
      ...(ENABLE_PRE_ARRIVAL_SELF_CHECKIN_LINK ? [`🪪 *Fast Self Check-in:* ${selfCheckinUrl}`] : []),
      `📍 *Directions:* ${mapUrl}`,
      `Feel free to share your estimated arrival time whenever convenient — have a pleasant journey! 💛`,
    ].join('\n');
  }
  return [
    `✨ *Bugün Sizi Ağırlamak İçin Sabırsızlanıyoruz!*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    `*Kadıköy Moda Suite Hotel*’deki süitinizi sizin için özenle hazırlıyoruz — oda sıcaklığınızı konforunuz için ayarladık. 🌿`,
    `Erken varırsanız veya dinlenmek isterseniz huzurlu *Arka Bahçe*’miz ve 7/24 açık resepsiyonumuz sizi karşılamak için hazır.`,
    ...(ENABLE_PRE_ARRIVAL_SELF_CHECKIN_LINK ? [`🪪 *Hızlı Ön Check-in:* ${selfCheckinUrl}`] : []),
    `📍 *Konum / Yol Tarifi:* ${mapUrl}`,
    `Tahmini varış saatinizi dilediğiniz zaman paylaşabilirsiniz — keyifli yolculuklar dileriz! 💛`,
  ].join('\n');
}

export function buildCheckoutMorningReminderMessage({ guestName = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  if (lang === 'en') {
    return [
      `☀️ *Good Morning from Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      `We hope you had a restful stay! Just a gentle reminder that our standard check-out time today is *11:00*.`,
      `🧳 If your plans in Kadıköy & Moda continue after check-out, you are welcome to leave your luggage with our reception *free of charge* and relax in our *Arka Bahçe* garden anytime! 🌿`,
      `If you need late check-out or any assistance, simply reply here. 💛`,
    ].join('\n');
  }
  return [
    `☀️ *Günaydın! Kadıköy Moda Suite Hotel*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    `Umarız keyifli bir konaklama geçirdiniz! Bugünkü standart çıkış saatimizin *11:00* olduğunu nazikçe hatırlatmak isteriz.`,
    `🧳 Çıkış sonrası Kadıköy ve Moda’daki planlarınız devam ediyorsa, valizlerinizi resepsiyonumuza *ücretsiz emanet* bırakabilir ve dilediğinizce *Arka Bahçe*’mizde dinlenebilirsiniz. 🌿`,
    `Geç çıkış talebiniz veya herhangi bir ihtiyacınız olursa buradan yazmanız yeterli! 💛`,
  ].join('\n');
}

export function buildMorningBreakfastMessage({ guestName = '', roomNumber = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  const rmLine = rmStr ? (lang === 'en' ? ` (Room ${rmStr})` : lang === 'ru' ? ` (Комната ${rmStr})` : lang === 'ar' ? ` (غرفة ${rmStr})` : lang === 'de' ? ` (Zimmer ${rmStr})` : ` (Oda ${rmStr})`) : '';

  if (lang === 'en') {
    return [
      `☀️ *Good Morning from Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `Dear ${cleanName},` : `Dear Guest,`}`,
      `Our breakfast service has started (*09:30 – 11:30*)! 🥐🍳`,
      `Whether you enjoy it downstairs in our *Arka Bahçe (Garden)* or prefer *Room Service* directly to your suite, the price is the same: *₺400 per person*.`,
      ...(rmStr ? [`🔑 *To order to your room, your room number is: Room ${rmStr}*`] : []),
      `Just reply here on WhatsApp to order or reserve your table! 💛`,
    ].join('\n');
  }
  if (lang === 'ru') {
    return [
      `☀️ *Доброе утро от Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `Здравствуйте, ${cleanName}!` : `Уважаемый гость!`}`,
      `Наш завтрак уже начался (*09:30 – 11:30*)! 🥐🍳`,
      `Вы можете позавтракать в нашем саду *Arka Bahçe* или заказать *завтрак в номер* — цена одинаковая: *₺400 с человека*.`,
      ...(rmStr ? [`🔑 *Для заказа в номер ваш номер комнаты: Комната ${rmStr}*`] : []),
      `Просто напишите нам в WhatsApp для заказа! 💛`,
    ].join('\n');
  }
  if (lang === 'ar') {
    return [
      `☀️ *صباح الخير من Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `مرحباً ${cleanName}،` : `ضيفنا العزيز،`}`,
      `بدأت ساعات الإفطار لدينا (*09:30 – 11:30*)! 🥐🍳`,
      `سواء في حديقتنا *Arka Bahçe* أو عبر *خدمة الغرف*، السعر موحد: *400 ليرة تركية للشخص الواحد*.`,
      ...(rmStr ? [`🔑 *للطلب إلى غرفتكم، رقم غرفتكم هو: غرفة ${rmStr}*`] : []),
      `يسعدنا تلبية طلبكم عبر الرد هنا على واتساب! 💛`,
    ].join('\n');
  }
  if (lang === 'de') {
    return [
      `☀️ *Guten Morgen aus dem Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `Hallo ${cleanName},` : `Liebe(r) Gast,`}`,
      `Unser Frühstück hat begonnen (*09:30 – 11:30 Uhr*)! 🥐🍳`,
      `Ob in unserem Garten *Arka Bahçe* oder per *Zimmerservice* — der Preis ist gleich: *₺400 pro Person*.`,
      ...(rmStr ? [`🔑 *Für Bestellungen aufs Zimmer lautet Ihre Zimmernummer: Zimmer ${rmStr}*`] : []),
      `Schreiben Sie uns einfach hier auf WhatsApp für Ihre Bestellung! 💛`,
    ].join('\n');
  }
  return [
    `☀️ *Günaydın! Kadıköy Moda Suite Hotel’de Kahvaltı Başladı*`,
    `${cleanName ? `Merhaba ${cleanName},` : `Merhaba Değerli Misafirimiz,`}`,
    `Sabah *09:30 – 11:30* arası kahvaltı servisimiz başlamıştır! 🥐🍳`,
    `Dilerseniz aşağıda *Arka Bahçe*’mizde, dilerseniz *Oda Servisi* ile odanızda kahvaltı yapabilirsiniz — her iki seçenekte de fiyat aynıdır: *Kişi başı ₺400*.`,
    ...(rmStr ? [`🔑 *Odanıza sipariş vermek için oda numaranız: Oda ${rmStr}*`] : []),
    `İsteğinizi bu WhatsApp sohbetinden hemen iletebilirsiniz! 💛`,
  ].join('\n');
}

/**
 * Akşam 18:00 Arka Bahçe Çay/Kahve, İçecek & Akşam Yemeği Daveti
 */
export function buildEveningGardenMessage({ guestName = '', roomNumber = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  const rmLine = rmStr ? (lang === 'en' ? ` (Room ${rmStr})` : lang === 'ru' ? ` (Комната ${rmStr})` : lang === 'ar' ? ` (غرفة ${rmStr})` : lang === 'de' ? ` (Zimmer ${rmStr})` : ` (Oda ${rmStr})`) : '';

  if (lang === 'en') {
    return [
      `🌿 *Evening Invitation — Arka Bahçe Lounge (Until 02:00 AM)*`,
      `${cleanName ? `Dear ${cleanName},` : `Dear Guest,`}`,
      `We invite you downstairs to our *Arka Bahçe* garden for hot tea, specialty coffee, refreshing drinks, and delicious dinner options! 🍽️☕`,
      ...(rmStr ? [`🔑 *To order to your room, your room number is: Room ${rmStr}*`] : []),
      `*(Prices vary depending on your menu selection. 24/7 Room Service is also available — simply reply here!)*`,
    ].join('\n');
  }
  if (lang === 'ru') {
    return [
      `🌿 *Вечернее приглашение — Сад Arka Bahçe (до 02:00)*`,
      `${cleanName ? `Здравствуйте, ${cleanName}!` : `Уважаемый гость!`}`,
      `Приглашаем вас в наш сад *Arka Bahçe* на горячий чай, кофе, напитки и вкусный ужин! 🍽️☕`,
      ...(rmStr ? [`🔑 *Для заказа в номер ваш номер комнаты: Комната ${rmStr}*`] : []),
      `*(Цены зависят от выбранных блюд меню. Также доступен круглосуточный Room Service — просто напишите нам!)*`,
    ].join('\n');
  }
  if (lang === 'ar') {
    return [
      `🌿 *دعوة مسائية — حديقة Arka Bahçe (حتى 02:00 بعد منتصف الليل)*`,
      `${cleanName ? `مرحباً ${cleanName}،` : `ضيفنا العزيز،`}`,
      `يسعدنا دعوتكم إلى حديقتنا *Arka Bahçe* للاستمتاع بالشاي والقهوة والمشروبات ووجبات العشاء اللذيذة! 🍽️☕`,
      ...(rmStr ? [`🔑 *للطلب إلى غرفتكم، رقم غرفتكم هو: غرفة ${rmStr}*`] : []),
      `*(الأسعار تختلف حسب اختياركم من القائمة، وخدمة الغرف متوفرة أيضاً على مدار الساعة عبر واتساب.)*`,
    ].join('\n');
  }
  if (lang === 'de') {
    return [
      `🌿 *Abendeinladung — Arka Bahçe Garten (Bis 02:00 Uhr)*`,
      `${cleanName ? `Hallo ${cleanName},` : `Liebe(r) Gast,`}`,
      `Wir laden Sie herzlich in unseren Garten *Arka Bahçe* zu Tee, Kaffee, kühlen Getränken und Abendessen ein! 🍽️☕`,
      ...(rmStr ? [`🔑 *Für Bestellungen aufs Zimmer lautet Ihre Zimmernummer: Zimmer ${rmStr}*`] : []),
      `*(Die Preise variieren je nach Menüauswahl. 24/7 Zimmerservice ist ebenfalls verfügbar — schreiben Sie uns einfach!)*`,
    ].join('\n');
  }
  return [
    `🌿 *İyi Akşamlar! Arka Bahçe’ye Davetlisiniz (Gece 02:00’ye Kadar)*`,
    `${cleanName ? `Merhaba ${cleanName},` : `Merhaba Değerli Misafirimiz,`}`,
    `Akşam keyfi için sizi aşağıda yer alan *Arka Bahçe*’mize bekliyoruz! Sıcak çay, kahve, soğuk içecekler ve taze akşam yemeği seçeneklerimizle gece *02:00’ye kadar* hizmetinizdeyiz. 🍽️☕`,
    ...(rmStr ? [`🔑 *Odanıza sipariş vermek için oda numaranız: Oda ${rmStr}*`] : []),
    `*(Ücretler seçeceğiniz menü içeriğine göre değişkenlik göstermektedir. Dilerseniz odanıza çay, kahve, içecek ve yemek için 7/24 oda servisi de mümkündür — buradan yazmanız yeterli!)*`,
  ].join('\n');
}

/**
 * Sabah 10:00 Geç Check-out Ek Satış Teklifi (Arkası boş odalar için +₺500 -> 14:00)
 */
export function buildLateCheckoutOfferMessage({ guestName = '', roomNumber = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  if (lang === 'en') {
    return [
      `⏰ *Relax Longer Today — Late Check-out Offer*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      ...(rmStr ? [`🔑 *Room ${rmStr}*`] : []),
      `Good news! Your suite is available later today — if you wish, you can extend your stay until *14:00* for just *+₺500*.`,
      `Simply reply here on WhatsApp to confirm! 💛`,
    ].join('\n');
  }
  return [
    `⏰ *Bugün Keyfinizi Uzatın — Geç Çıkış Fırsatı*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    ...(rmStr ? [`🔑 *Odanız: Oda ${rmStr}*`] : []),
    `Bugün odanızın müsaitliği bulunuyor — dilerseniz sadece *+₺500* farkla çıkış saatinizi *14:00*’e kadar uzatabilirsiniz. ✨`,
    `Onaylamak için bu sohbetten yazmanız yeterli! 💛`,
  ].join('\n');
}

/**
 * Gece 21:30 Son Çağrı (Oda Servisi & Arka Bahçe 02:00'ye kadar açık)
 */
export function buildNightLastCallMessage({ guestName = '', roomNumber = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  if (lang === 'en') {
    return [
      `🌙 *Late Night Cravings? We’re Open Until 02:00 AM!*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      ...(rmStr ? [`🔑 *Your Room: Room ${rmStr}*`] : []),
      `Our kitchen & *Arka Bahçe* are open until *02:00 AM* — would you like hot tea, coffee, cold drinks, or fresh snacks delivered straight to your room? ☕🍽️`,
    ].join('\n');
  }
  return [
    `🌙 *Gece Keyfi — Mutfak & Arka Bahçe 02:00’ye Kadar Açık!*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    ...(rmStr ? [`🔑 *Odanız: Oda ${rmStr}*`] : []),
    `Mutfağımız ve *Arka Bahçe* gece *02:00*’ye kadar açıktır — odanıza sıcak çay, kahve, soğuk içecek veya taze atıştırmalık ister misiniz? ☕🍽️`,
  ].join('\n');
}

/**
 * Girişten 1 Saat Sonra "Yerleştiniz mi?" İlgi Mesajı
 * Google yorumu burada İSTENMEZ (misafir yeni geldi; ayrıca yorum karşılığı ikram Google kurallarına aykırı).
 * İkram yalnızca Instagram / TikTok takibine bağlıdır.
 */
export function buildOneHourSatisfactionMessage({ guestName = '', roomNumber = '', rewardUrl = 'https://www.modasuitehotel.com/musteri.html?odul=yeni', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const rmStr = String(roomNumber || '').trim();
  if (lang === 'en') {
    return [
      `💛 *Have You Settled In Comfortably?*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      ...(rmStr ? [`🔑 *Room ${rmStr}*`] : []),
      `We hope everything in your suite is just right! If anything is missing — extra towels, pillows, room temperature or anything else — simply reply here and we’ll take care of it right away, 24/7.`,
      `☕ *A Little Treat:* Follow us on Instagram *@modasuitehotel* or TikTok *@moda.suite* and enjoy a *complimentary Turkish coffee / tea* in our *Arka Bahçe* garden or in your room:`,
      `🎁 ${rewardUrl}`,
    ].join('\n');
  }
  return [
    `💛 *Rahatça Yerleşebildiniz mi?*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    ...(rmStr ? [`🔑 *Odanız: Oda ${rmStr}*`] : []),
    `Umarız odanızda her şey tam istediğiniz gibidir! Ekstra havlu, yastık, oda sıcaklığı ya da aklınıza gelen herhangi bir eksik olursa buradan yazmanız yeterli — 7/24 hemen ilgileniyoruz.`,
    `☕ *Küçük Bir İkramımız Var:* Instagram’da *@modasuitehotel* veya TikTok’ta *@moda.suite* hesabımızı takip ederek *Arka Bahçe*’mizde ya da odanızda *ücretsiz Türk kahvesi / çay* ikramımızın keyfini çıkarabilirsiniz:`,
    `🎁 ${rewardUrl}`,
  ].join('\n');
}

/**
 * Check-out'tan 2 Saat Sonra Teşekkür + QR Hediye Kartı + Google Yorum Ricası (OTA adı geçmez)
 * Hediye kartı HERKESE koşulsuz gider; yorum ricası ayrı ve isteğe bağlıdır (yıldız istenmez, ödül bağlanmaz).
 */
export function buildCheckoutRewardMessage({ guestName = '', rewardUrl = 'https://www.modasuitehotel.com/musteri.html?odul=yeni', reviewUrl = GOOGLE_REVIEW_URL, lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  if (lang === 'en') {
    return [
      `🎁 *Thank You for Staying at Kadıköy Moda Suite Hotel!*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      `We truly enjoyed hosting you! As a small thank-you, here is your personal *7-Day QR Gift Card* — *5% off* your next direct stay plus *complimentary tea/coffee*:`,
      `👉 ${rewardUrl}`,
      ``,
      `⭐ *One small request:* If you enjoyed your stay, a few words about your experience on Google would mean a lot to our small team:`,
      `👉 ${reviewUrl}`,
      ``,
      `We hope to welcome you back to Moda soon! 💛`,
    ].join('\n');
  }
  return [
    `🎁 *Kadıköy Moda Suite Hotel’i Tercih Ettiğiniz İçin Teşekkürler!*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    `Sizi ağırlamaktan çok mutlu olduk! Küçük bir teşekkür olarak, bir sonraki direkt konaklamanızda geçerli *%5 indirim* ve *çay/kahve ikramı* içeren *7 gün geçerli QR Hediye Kartınız* hazır:`,
    `👉 ${rewardUrl}`,
    ``,
    `⭐ *Küçük bir ricamız var:* Konaklamanızdan memnun kaldıysanız, deneyiminizi Google’da birkaç cümleyle paylaşmanız küçük ekibimiz için çok değerli:`,
    `👉 ${reviewUrl}`,
    ``,
    `Sizi yeniden Moda’da ağırlamayı dileriz! 💛`,
  ].join('\n');
}

export function buildCouponExpiryReminderMessage({ guestName = '', code = '', rewardTitle = '', rewardUrl = '', lang = 'tr' } = {}) {
  const cleanName = String(guestName || '').trim();
  const url = rewardUrl || `https://www.modasuitehotel.com/musteri.html?odul=${encodeURIComponent(code)}`;
  if (lang === 'en') {
    return [
      `⏳ *Your VIP Gift Card Expires in 2 Days!*`,
      `${cleanName ? `Dear ${cleanName},` : 'Dear Guest,'}`,
      `Just a friendly reminder that your personal VIP code (*${code}*) is valid for *2 more days*:`,
      `✨ *Reward:* ${rewardTitle || '5% Direct Stay Discount & Complimentary Coffee/Tea'}`,
      `You can use it for your next direct booking or *share this QR card with a friend*! 🎁`,
      `👉 ${url}`,
    ].join('\n');
  }
  return [
    `⏳ *VIP Hediye Kartınızın Son 2 Günü!*`,
    `${cleanName ? `Merhaba ${cleanName},` : 'Merhaba Değerli Misafirimiz,'}`,
    `Size özel VIP kuponunuzun (*${code}*) geçerlilik süresinin dolmasına *2 gün* kaldığını hatırlatmak istedik:`,
    `✨ *Hediyeniz:* ${rewardTitle || '%5 Direkt Konaklama İndirimi + Çay/Kahve İkramı'}`,
    `Bir sonraki direkt konaklamanızda kullanabilir veya *bu QR kartı bir arkadaşınızla paylaşabilirsiniz*! 🎁`,
    `👉 ${url}`,
  ].join('\n');
}

/**
 * Madde 2: Gece 23:55 Kapsamlı Z-Raporu Veri Toplayıcısı
 * Konaklama + Oda Servisi + Arka Bahçe + Kasa + IBAN Ayrımı + Operasyon/KBS
 */
export function buildZReportData({
  dateStr,
  otaPayouts = [],
  rooms = [],
  reservations = [],
  guests = [],
  ledger = [],
  orders = [],
} = {}) {
  const targetDate = dateStr || new Date().toLocaleDateString('sv-SE');
  const todayLedger = ledger.filter((l) => String(l.entry_date || l.created_at || '').slice(0, 10) === targetDate);

  const isGardenEntry = (l) => {
    const cat = String(l.category || '').toLowerCase();
    const desc = String(l.description || '').toLowerCase();
    return cat.includes('bahce') || cat.includes('bahçe') || cat.includes('cafe') || desc.includes('arka bahçe') || desc.includes('bahçe');
  };

  let cashIn = 0;
  let posIn = 0;
  let companyIbanIn = 0;
  let personalIbanIn = 0;
  let otherIn = 0;
  let airbnbIn = 0; // Airbnb'nin Gulex IBAN'a yatırdığı ödeme (o gün hesaba geçen)
  let expediaIn = 0;
  let gardenIncome = 0;
  let gardenExpense = 0;
  let totalExpense = 0;

  const fx = savedFx(); // canlı kur (eskiden sabit 38,5 / 35,5 idi, raporu düşük gösteriyordu)
  todayLedger.forEach((l) => {
    const rawAmt = Number(l.amount_try ?? l.amount ?? 0) || 0;
    const method = String(l.payment_method || '').toLowerCase();
    const desc = String(l.description || '').toLowerCase();
    // EUR/USD dövizli nakit girişlerini TL karşılığına çevir (yaklaşık kur veya mevcut TL)
    const amt = l.amount_try ? rawAmt : method.includes('[eur]') ? rawAmt * fx.EUR : method.includes('[usd]') ? rawAmt * fx.USD : rawAmt;
    const isExp = l.entry_type === 'expense' || l.entry_type === 'gider' || l.entry_type === 'avans_maas'; // maaş avansı = kasadan çıkış
    if (isExp) {
      totalExpense += amt;
      if (isGardenEntry(l)) gardenExpense += amt;
      return;
    }
    if (isGardenEntry(l)) gardenIncome += amt;
    if (method.includes('airbnb')) airbnbIn += amt;
    else if (method.includes('expedia')) expediaIn += amt;
    else if (method.includes('nakit') || method.includes('cash')) cashIn += amt;
    else if (method.includes('pos') || method.includes('kart') || method.includes('card')) posIn += amt;
    else if (method.includes('gulex') || method.includes('şirket') || method.includes('sirket') || desc.includes('şirket iban') || desc.includes('sirket iban')) companyIbanIn += amt;
    else if (method.includes('nurcan') || method.includes('şahıs') || method.includes('sahis') || method.includes('iban') || method.includes('havale') || desc.includes('şahıs iban')) personalIbanIn += amt;
    else otherIn += amt;
  });

  const todayOrders = orders.filter((o) => String(o.created_at || '').slice(0, 10) === targetDate && o.status !== 'cancelled');
  const roomServiceOrders = todayOrders.filter((o) => !String(o.table_or_room || '').toLowerCase().includes('masa'));
  const gardenOrders = todayOrders.filter((o) => String(o.table_or_room || '').toLowerCase().includes('masa'));

  const roomServiceTotal = roomServiceOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const gardenOrderTotal = gardenOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  const activeRes = reservations.filter((r) => r.status === 'checked_in' && r.status !== 'blocked');
  const todayCheckIns = reservations.filter((r) => r.check_in === targetDate && r.status !== 'cancelled' && r.status !== 'blocked');
  const todayCheckOuts = reservations.filter((r) => (r.check_out === targetDate || r.payment_breakdown?.actual_check_out_date === targetDate) && r.status === 'checked_out');

  const pendingCollections = reservations.filter((r) => r.status !== 'cancelled' && r.status !== 'blocked' && r.check_in <= targetDate && Number(r.remaining_balance || 0) > 0);
  const pendingTotalTry = pendingCollections.reduce((s, r) => s + Number(r.remaining_balance || 0), 0);

  // KBS eksik sayısı (aktif odadakiler)
  let kbsMissingGuests = 0;
  activeRes.forEach((r) => {
    const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
    kbsMissingGuests += rG.filter((g) => !g.id_number || !g.kbs_reported).length;
  });

  const cleanRooms = rooms.filter((r) => r.housekeeping_status === 'clean').length;
  const dirtyRooms = rooms.filter((r) => r.housekeeping_status === 'dirty').length;

  // Platform (Airbnb & Expedia) Günlük Hakedişleri — Yalnızca O Günün (targetDate) Gecelik Payı & Kasaya Karışmaz
  const otaToday = reservations.filter(
    (r) =>
      r.status !== 'cancelled' &&
      r.status !== 'blocked' &&
      r.check_in <= targetDate &&
      r.check_out > targetDate &&
      (['airbnb', 'expedia', 'hotels'].some((k) => String(r.channel || '').toLowerCase().includes(k)) ||
        ['airbnb_payout', 'expedia_payout'].includes(r.payment_collector))
  );
  const sumOta = (list) => {
    const byCur = { TRY: 0, EUR: 0, USD: 0 };
    list.forEach((r) => {
      const c = String(r.currency || 'TRY').toUpperCase();
      const nights = Math.max(1, Number(r.nights || 0) || Math.round((new Date(`${r.check_out}T12:00:00`) - new Date(`${r.check_in}T12:00:00`)) / 86400000) || 1);
      const val = Number(r.net_payout_to_hotel || r.guest_paid_total || 0) / nights;
      byCur[c] = (byCur[c] || 0) + val;
    });
    const parts = [];
    if (byCur.TRY > 0) parts.push(`₺${Math.round(byCur.TRY).toLocaleString('tr-TR')}`);
    if (byCur.EUR > 0) parts.push(`€${byCur.EUR.toFixed(2)}`);
    if (byCur.USD > 0) parts.push(`$${byCur.USD.toFixed(2)}`);
    return parts.length ? parts.join(' + ') : '₺0';
  };
  const airbnbRows = otaToday.filter((r) => String(r.channel || '').toLowerCase().includes('airbnb') || r.payment_collector === 'airbnb_payout');
  const expediaRows = otaToday.filter((r) => String(r.channel || '').toLowerCase().includes('expedia') || String(r.channel || '').toLowerCase().includes('hotel') || r.payment_collector === 'expedia_payout');

  // Oda Oda Mevcut Durum (Dolu / Boş + Önceki Gün Ödenmiş İçeridekiler Detayı)
  const roomDetails = [...rooms]
    .sort((a, b) => Number(a.room_number || a.id) - Number(b.room_number || b.id))
    .map((rm) => {
      const rmNo = rm.room_number || rm.id;
      const act = activeRes.find((r) => Number(r.room_id) === Number(rm.id));
      if (!act) {
        const hkTxt = rm.housekeeping_status === 'dirty' ? 'Boş (Temizlik Bekliyor)' : rm.housekeeping_status === 'maintenance' ? 'Bakımda' : 'Boş & Temiz';
        return { roomNumber: rmNo, occupied: false, hk: rm.housekeeping_status, summary: hkTxt };
      }
      const rG = act.reservation_guests?.length ? act.reservation_guests : guests.filter((g) => g.reservation_id === act.id);
      const gName = rG.map((g) => g.full_name).filter(Boolean).join(' & ') || act.reservation_code;
      const sym = act.currency === 'EUR' ? '€' : act.currency === 'USD' ? '$' : '₺';
      const isOta = ['airbnb_payout', 'expedia_payout', 'booking_payout'].includes(act.payment_collector) || (['airbnb', 'expedia', 'booking'].some((k) => String(act.channel || '').toLowerCase().includes(k)) && !String(act.payment_collector || '').startsWith('hotel')); // Hotel Collect = otelde tahsil
      const paid = Number(act.paid_amount || 0);
      const rem = Number(act.remaining_balance || 0);
      const paidToday = todayLedger.some((l) => l.entry_type === 'gelir' && String(l.description || '').includes(act.reservation_code));
      let payNote = '';
      if (isOta) {
        const ch = String(act.channel || '').toLowerCase();
        const price = Number(act.guest_paid_total || 0);
        const priceTxt = price > 0 ? `${sym}${Math.round(price).toLocaleString('tr-TR')}` : '';
        const code = String(act.external_reservation_id || '').toUpperCase() || (String(act.reservation_code || '').toUpperCase().match(/HM[A-Z0-9]{8}/) || [''])[0];
        const pay = code ? otaPayouts.find((p) => String(p.confirmation_code || '').toUpperCase() === code) : null;
        const dm = (d) => (d ? `${String(d).slice(8, 10)}.${String(d).slice(5, 7)}` : '');
        if (ch.includes('airbnb')) payNote = `Airbnb ${priceTxt}${pay ? ` • ödeme ${dm(pay.line_date)} geldi ✓` : ' • ödeme bekleniyor'}`;
        else if (ch.includes('expedia') || ch.includes('hotel')) payNote = `Expedia ${priceTxt} • sanal karttan çekilecek`;
        else payNote = `Platform ${priceTxt}`;
        if (Number(act.folio_extras_total || 0) > 0 && rem > 0) payNote += ` • Ekstra borç: ${sym}${rem.toLocaleString('tr-TR')}`;
      } else if (rem > 0 && paid > 0) {
        payNote = paidToday
          ? `Bugün dahil ödenen: ${sym}${paid.toLocaleString('tr-TR')} • Kalan borç: ${sym}${rem.toLocaleString('tr-TR')}`
          : `Ödenen: ${sym}${paid.toLocaleString('tr-TR')} • Kalan borç: ${sym}${rem.toLocaleString('tr-TR')}`;
      } else if (rem > 0) {
        payNote = `Kalan Borç: ${sym}${rem.toLocaleString('tr-TR')}`;
      } else if (paid > 0) {
        payNote = paidToday ? `Bugün ödendi: ${sym}${paid.toLocaleString('tr-TR')}` : 'Ödendi ✓';
      } else {
        payNote = 'Ücretsiz / Cari (₺0)';
      }
      const span = `${String(act.check_in || '').slice(5)}→${String(act.check_out || '').slice(5)}`;
      return {
        roomNumber: rmNo,
        occupied: true,
        guestName: gName,
        span,
        payNote,
        summary: `${gName.slice(0, 22)} (${span}) • ${payNote}`,
      };
    });

  const pendingTodayList = activeRes
    .filter((r) => Number(r.remaining_balance || 0) > 0)
    .map((r) => {
      const rmObj = rooms.find((x) => Number(x.id) === Number(r.room_id));
      const rG = r.reservation_guests?.length ? r.reservation_guests : guests.filter((g) => g.reservation_id === r.id);
      const sym = r.currency === 'EUR' ? '€' : r.currency === 'USD' ? '$' : '₺';
      return {
        roomNumber: rmObj?.room_number || r.room_id,
        guestName: rG.map((g) => g.full_name).filter(Boolean).join(' & ') || r.reservation_code,
        amountLabel: `${sym}${Number(r.remaining_balance).toLocaleString('tr-TR')}`,
        amount: Number(r.remaining_balance || 0),
      };
    });

  const totalIncome = cashIn + posIn + companyIbanIn + personalIbanIn + airbnbIn + expediaIn + otherIn;
  const netCashflow = totalIncome - totalExpense;
  const ledgerItems = todayLedger.map((l) => {
    const rawAmt = Number(l.amount_try ?? l.amount ?? 0) || 0;
    const method = String(l.payment_method || '');
    const amt = l.amount_try ? rawAmt : method.toLowerCase().includes('[eur]') ? rawAmt * fx.EUR : method.toLowerCase().includes('[usd]') ? rawAmt * fx.USD : rawAmt;
    const isExp = l.entry_type === 'expense' || l.entry_type === 'gider' || l.entry_type === 'avans_maas'; // maaş avansı = kasadan çıkış
    const desc = String(l.description || l.category || (isExp ? 'Gider' : 'Tahsilat')).trim();
    const isKapora = /kapora|ön ödeme/i.test(desc);
    return { isExp, isKapora, method, description: desc, amount: amt };
  });

  return {
    dateStr: targetDate,
    generatedAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    occupancy: {
      occupied: activeRes.length,
      totalRooms: rooms.length || 9,
      checkInsToday: todayCheckIns.length,
      checkOutsToday: todayCheckOuts.length,
      cleanRooms,
      dirtyRooms,
      kbsMissingGuests,
    },
    finance: {
      cashIn,
      posIn,
      companyIbanIn,
      personalIbanIn,
      otherIn,
      airbnbIn,
      expediaIn,
      totalIncome,
      totalExpense,
      netCashflow,
      pendingCount: pendingCollections.length,
      pendingTotalTry,
    },
    ota: {
      airbnbCount: airbnbRows.length,
      airbnbLabel: sumOta(airbnbRows),
      expediaCount: expediaRows.length,
      expediaLabel: sumOta(expediaRows),
    },
    ledgerItems,
    roomDetails,
    pendingTodayList,
    fb: {
      roomServiceCount: roomServiceOrders.length,
      roomServiceTotal,
      gardenOrderCount: gardenOrders.length,
      gardenOrderTotal,
      gardenIncome,
      gardenExpense,
    },
  };
}

const fmtTry = (n) => `₺${Math.round(Number(n || 0)).toLocaleString('tr-TR')}`;

/**
 * HTML5 Canvas üzerinden yüksek çözünürlüklü Z-Raporu JPEG üretir (0 TL, bağımsız)
 */
export async function renderZReportJpeg(report) {
  const roomRows = Array.isArray(report.roomDetails) ? report.roomDetails : [];
  const ledgerRows = Array.isArray(report.ledgerItems) ? report.ledgerItems : [];
  const W = 1080;
  const H = 2000 + Math.max(0, roomRows.length) * 44 + Math.max(1, ledgerRows.length) * 44;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Resmî Beyaz A4 Belge Zemini (Günlük Z-Raporu ile birebir tek tip)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, W - 40, H - 40);

  // Üst Logo (main-logo.png)
  try {
    const logoImg = await new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = `${window.location.origin}/assets/main-logo.png`;
    });
    if (logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(56, 48, 96, 96, 16);
      ctx.clip();
      ctx.drawImage(logoImg, 56, 48, 96, 96);
      ctx.restore();
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(56, 48, 96, 96, 16);
      ctx.stroke();
    }
  } catch {}

  // Resmî Başlık
  ctx.fillStyle = '#065f46';
  ctx.font = 'bold 30px -apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif';
  ctx.fillText('MODA SUITE KADIKÖY & ARKA BAHÇE', 172, 82);

  ctx.fillStyle = '#6b7280';
  ctx.font = '500 19px -apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif';
  ctx.fillText('Caferağa Mah. Kadıköy / İstanbul • www.modasuitehotel.com', 172, 110);

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif';
  const occPct = report.occupancy.totalRooms ? Math.round((report.occupancy.occupied / report.occupancy.totalRooms) * 100) : 0;
  ctx.fillText(`Günlük Z-Raporu (${report.dateStr}) — Doluluk: ${report.occupancy.occupied}/${report.occupancy.totalRooms} (%${occPct})`, 172, 142);

  ctx.fillStyle = '#4b5563';
  ctx.font = '600 18px -apple-system, BlinkMacSystemFont, Segoe UI, Arial, sans-serif';
  const metaRight = `Saat: ${report.generatedAt} • Resmî İşletme Çıktısı`;
  ctx.fillText(metaRight, W - 56 - ctx.measureText(metaRight).width, 82);

  ctx.strokeStyle = '#065f46';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(56, 168);
  ctx.lineTo(W - 56, 168);
  ctx.stroke();

  // 4'lü Özet Kutu (printHtmlReport .grid)
  const stats = [
    ['💵 Nakit Giriş', fmtTry(report.finance.cashIn)],
    ['💳 POS / Kart', fmtTry(report.finance.posIn)],
    ['🏦 Şirket/Şahıs IBAN', fmtTry(report.finance.companyIbanIn + report.finance.personalIbanIn)],
    ['➖ Gider / Net Kasa', `-${fmtTry(report.finance.totalExpense)} / ${fmtTry(report.finance.netCashflow)}`],
  ];
  const boxW = (W - 112 - 36) / 4;
  stats.forEach(([lbl, val], i) => {
    const bx = 56 + i * (boxW + 12);
    ctx.fillStyle = '#f9fafb';
    ctx.beginPath();
    ctx.roundRect(bx, 188, boxW, 96, 12);
    ctx.fill();
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#6b7280';
    ctx.font = '600 17px Segoe UI, Arial, sans-serif';
    ctx.fillText(lbl, bx + 14, 220);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 23px Segoe UI, Arial, sans-serif';
    ctx.fillText(val, bx + 14, 260);
  });

  const drawSection = (y, title, rows) => {
    ctx.fillStyle = '#065f46';
    ctx.font = 'bold 24px Segoe UI, Arial, sans-serif';
    ctx.fillText(title, 56, y);
    let curY = y + 18;
    rows.forEach(([k, v, vc = '#111827'], idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#ecfdf5' : '#ffffff';
      ctx.fillRect(56, curY, W - 112, 42);
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(56, curY, W - 112, 42);
      ctx.fillStyle = '#1f2937';
      ctx.font = '500 20px Segoe UI, Arial, sans-serif';
      ctx.fillText(k, 72, curY + 28);
      ctx.fillStyle = vc;
      ctx.font = 'bold 21px Segoe UI, Arial, sans-serif';
      const mw = ctx.measureText(v).width;
      ctx.fillText(v, W - 72 - mw, curY + 28);
      curY += 42;
    });
    return curY + 28;
  };

  let curY = 324;
  curY = drawSection(curY, '💰 Kasa & Tahsilat Dağılımı (Bugün)', [
    ['Nakit Tahsilat', fmtTry(report.finance.cashIn), '#047857'],
    ['POS / Kredi Kartı', fmtTry(report.finance.posIn), '#0369a1'],
    ['Şirket IBAN (Gulex)', fmtTry(report.finance.companyIbanIn), '#6d28d9'],
    ['Şahıs IBAN / Havale', fmtTry(report.finance.personalIbanIn), '#7c3aed'],
    ['Diğer Gelirler', fmtTry(report.finance.otherIn), '#374151'],
    ['Toplam Gider / Masraf', `-${fmtTry(report.finance.totalExpense)}`, '#be123c'],
    ['NET KASA (GELİR - GİDER)', fmtTry(report.finance.netCashflow), '#065f46'],
  ]);

  curY = drawSection(
    curY,
    `🧾 Bugünkü Kasa, Tahsilat & Kapora Hareketleri (${ledgerRows.length} İşlem)`,
    ledgerRows.length
      ? ledgerRows.map((it) => [
          `${it.isKapora ? '📌 KAPORA • ' : ''}${it.description.slice(0, 54)} (${it.method || 'Kasa'})`,
          `${it.isExp ? '-' : '+'}${fmtTry(it.amount)}`,
          it.isExp ? '#be123c' : it.isKapora ? '#6d28d9' : '#047857',
        ])
      : [['Bugün kasa / kapora hareketi yok', '₺0', '#6b7280']]
  );

  curY = drawSection(curY, '🍽️ Oda Servisi & Arka Bahçe Detayı', [
    [`Oda Servisi Siparişleri (${report.fb.roomServiceCount} Adet)`, fmtTry(report.fb.roomServiceTotal), '#047857'],
    [`Arka Bahçe Masa Siparişleri (${report.fb.gardenOrderCount} Adet)`, fmtTry(report.fb.gardenOrderTotal), '#047857'],
    ['Arka Bahçe Kasa Geliri (Toplam)', fmtTry(report.fb.gardenIncome), '#047857'],
    ['Arka Bahçe Gideri', `-${fmtTry(report.fb.gardenExpense)}`, '#be123c'],
    ['Açık Bakiyeler (Bugün & Geçmiş)', `${report.finance.pendingCount} Rez • ${fmtTry(report.finance.pendingTotalTry)}`, '#b45309'],
  ]);

  curY = drawSection(curY, '🏨 Operasyon, Temizlik, KBS & Platform Hakedişleri', [
    ['Aktif Doluluk & Giriş/Çıkış', `${report.occupancy.occupied}/${report.occupancy.totalRooms} Oda (${report.occupancy.checkInsToday} Giriş • ${report.occupancy.checkOutsToday} Çıkış)`, '#111827'],
    ['Temizlik Durumu', `${report.occupancy.cleanRooms} Temiz • ${report.occupancy.dirtyRooms} Temizlik Bekliyor`, '#047857'],
    ['Emniyet KBS / Kimlik Eksik (Aktif)', report.occupancy.kbsMissingGuests > 0 ? `${report.occupancy.kbsMissingGuests} Kişi Eksik` : 'Tamam (0 Eksik)', report.occupancy.kbsMissingGuests > 0 ? '#be123c' : '#047857'],
    [`Airbnb (${report.ota?.airbnbCount || 0} Rez — Kasadan Ayrı)`, report.ota?.airbnbLabel || '₺0', '#be185d'],
    [`Expedia / Hotels.com (${report.ota?.expediaCount || 0} Rez — Kasadan Ayrı)`, report.ota?.expediaLabel || '₺0', '#1d4ed8'],
  ]);

  drawSection(
    curY,
    `🛏️ Oda Oda Durum (${report.occupancy.occupied} Dolu / ${report.occupancy.totalRooms - report.occupancy.occupied} Boş)`,
    roomRows.map((rm) => [
      `Oda ${rm.roomNumber} ${rm.occupied ? '🔴' : '🟢'} ${rm.occupied ? rm.guestName.slice(0, 24) + ' (' + rm.span + ')' : ''}`,
      rm.occupied ? rm.payNote : rm.summary,
      rm.occupied ? '#b45309' : '#047857',
    ])
  );

  // İmza Alanları (printHtmlReport .sigs)
  const sigY = H - 105;
  ctx.strokeStyle = '#9ca3af';
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(56, sigY - 30);
  ctx.lineTo(W - 56, sigY - 30);
  ctx.stroke();
  ctx.setLineDash([]);
  ['Ön Büro / Resepsiyon İmza', 'Misafir / İlgili İmza', 'Yönetim Onay & Kaşe'].forEach((sLbl, idx) => {
    const sx = 56 + idx * 336;
    ctx.strokeStyle = '#6b7280';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx, sigY + 26);
    ctx.lineTo(sx + 296, sigY + 26);
    ctx.stroke();
    ctx.fillStyle = '#374151';
    ctx.font = '600 17px Segoe UI, Arial, sans-serif';
    const mw = ctx.measureText(sLbl).width;
    ctx.fillText(sLbl, sx + (296 - mw) / 2, sigY + 50);
  });

  const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
  const fileName = `modasuite-z-raporu-${report.dateStr}.jpg`;

  const roomTextLines = roomRows.map((rm) => `• Oda ${rm.roomNumber}: ${rm.occupied ? `🔴 ${rm.summary}` : `🟢 ${rm.summary}`}`);
  const pendingTodayLines = (Array.isArray(report.pendingTodayList) ? report.pendingTodayList : []).map(
    (p) => `• Oda ${p.roomNumber} (${p.guestName}): *${p.amountLabel}*`
  );
  const textSummary = [
    `Sayın Nurcan Fırıldak Çağlayan Hanımefendi,`,
    `Kadıköy Moda Suite Hotel *${report.dateStr}* (${report.generatedAt}) tarihli gün sonu Z-Raporu bilgilerinize saygıyla sunulur:`,
    ``,
    `📊 *GÜN SONU Z-RAPORU (OTEL KASASI)*`,
    `• Nakit: ${fmtTry(report.finance.cashIn)} | POS: ${fmtTry(report.finance.posIn)}`,
    `• Şirket IBAN: ${fmtTry(report.finance.companyIbanIn)} | Şahıs IBAN: ${fmtTry(report.finance.personalIbanIn)}`,
    `• Gider: -${fmtTry(report.finance.totalExpense)} | *NET KASA: ${fmtTry(report.finance.netCashflow)}*`,
    `• Oda Servisi: ${report.fb.roomServiceCount} sipariş (${fmtTry(report.fb.roomServiceTotal)})`,
    `• Arka Bahçe: ${report.fb.gardenOrderCount} masa (${fmtTry(report.fb.gardenOrderTotal)}) | Bahçe Kasa: ${fmtTry(report.fb.gardenIncome)}`,
    `• *Platform Hakedişleri (Kasadan Ayrı):* Airbnb (${report.ota?.airbnbCount || 0}): ${report.ota?.airbnbLabel || '₺0'} | Expedia (${report.ota?.expediaCount || 0}): ${report.ota?.expediaLabel || '₺0'}`,
    `• Doluluk: ${report.occupancy.occupied}/${report.occupancy.totalRooms} | KBS Eksik: ${report.occupancy.kbsMissingGuests}`,
    ``,
    `⏳ *BUGÜN TAHSİL EDİLMEMİŞ AÇIK BORÇLAR (${pendingTodayLines.length} Oda)*`,
    ...(pendingTodayLines.length > 0 ? pendingTodayLines : ['• Bugün içeride tahsil edilmemiş borç yok ✓']),
    ``,
    `🛏️ *ODA ODA DURUM & ÖDEME DETAYI*`,
    ...roomTextLines,
  ].join('\n');

  return { dataUrl, blob, fileName, textSummary };
}
