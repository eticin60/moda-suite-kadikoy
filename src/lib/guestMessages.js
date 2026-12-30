// Misafire otomatik giden ödeme / kayıt mesajları, misafirin dilinde (tr, en, ru, de, ar).
// Panel, WhatsApp botu ve Fikret aynı metni buradan alır. Dil: automationUtils.detectGuestLanguage (telefon ülke kodu / uyruk).

const LINE = '┈┈┈┈┈┈┈┈┈┈┈┈┈┈';
const SITE = 'https://www.modasuitehotel.com/';
const T = {
  tr: {
    times: 'Giriş 12:00 • Çıkış 11:00', where: 'Konum',
    hi: (n) => (n ? `Merhaba ${n},` : 'Merhaba,'), loc: 'tr-TR',
    gotReceipt: 'dekontunuz bize ulaştı, teşekkür ederiz ✅', willCheck: 'Ekibimiz bankadan kontrol edip onaylayınca rezervasyonunuz kesinleşecek.',
    paid: 'ödemeniz onaylandı ✅', paidBooked: 'ödemeniz onaylandı, rezervasyonunuz kesinleşti ✅',
    amount: 'Tutar', code: 'Rezervasyon kodu', room: 'Oda', thisPay: 'Bu ödeme', left: 'Kalan bakiye', closed: 'Toplam bakiye kapandı',
    status: 'Rezervasyon durumunuzu dilediğiniz zaman kontrol edin', bye: 'Sizi ağırlamayı sabırsızlıkla bekliyoruz 🌿',
    rejected: 'yüklediğiniz dekontu inceledik ama onaylayamadık ❌', reason: 'Sebep', noMatch: 'Dekont bilgileri (tutar/hesap) rezervasyonla eşleşmedi.',
    again: (c) => (c ? `Lütfen doğru dekontu ${c} kodlu rezervasyonunuz için tekrar yükleyin` : 'Lütfen doğru dekontu tekrar yükleyin.'), ask: 'Sorularınız için bize yazabilirsiniz.',
    fikret: "ben Fikret 🌿 Moda Suite Hotel'in yapay zekâ rezervasyon asistanıyım.", saved: 'Rezervasyonunuzu az önce kaydettim ✅',
    nights: (n) => `${n} gece`, short: 'kısa konaklama', sign: '_Fikret · Moda Suite Hotel Dijital Asistanı_',
  },
  en: {
    times: 'Check-in 12:00 • Check-out 11:00', where: 'Location',
    hi: (n) => (n ? `Hello ${n},` : 'Hello,'), loc: 'en-US',
    gotReceipt: 'we have received your payment receipt, thank you ✅', willCheck: 'Your booking will be confirmed once our team has checked it with the bank.',
    paid: 'your payment has been approved ✅', paidBooked: 'your payment has been approved and your booking is confirmed ✅',
    amount: 'Amount', code: 'Booking code', room: 'Room', thisPay: 'This payment', left: 'Remaining balance', closed: 'Your balance is fully paid',
    status: 'You can check your booking at any time', bye: 'We look forward to welcoming you 🌿',
    rejected: 'we checked the receipt you uploaded but could not approve it ❌', reason: 'Reason', noMatch: 'The receipt details (amount/account) do not match the booking.',
    again: (c) => (c ? `Please upload the correct receipt for booking ${c}` : 'Please upload the correct receipt again.'), ask: 'If you have any questions, just write to us.',
    fikret: "I'm Fikret 🌿 Moda Suite Hotel's AI booking assistant.", saved: 'I have just registered your booking ✅',
    nights: (n) => `${n} ${Number(n) === 1 ? 'night' : 'nights'}`, short: 'short stay', sign: '_Fikret · Moda Suite Hotel Digital Assistant_',
  },
  ru: {
    times: 'Заезд 12:00 • Выезд 11:00', where: 'Адрес',
    hi: (n) => (n ? `Здравствуйте, ${n}!` : 'Здравствуйте!'), loc: 'ru-RU',
    gotReceipt: 'Мы получили вашу квитанцию об оплате, спасибо ✅', willCheck: 'Бронирование будет подтверждено, когда наша команда проверит платёж в банке.',
    paid: 'Ваш платёж подтверждён ✅', paidBooked: 'Ваш платёж подтверждён, бронирование подтверждено ✅',
    amount: 'Сумма', code: 'Код бронирования', room: 'Номер', thisPay: 'Этот платёж', left: 'Остаток к оплате', closed: 'Бронирование полностью оплачено',
    status: 'Проверить бронирование можно в любое время', bye: 'С нетерпением ждём вас 🌿',
    rejected: 'Мы проверили загруженную квитанцию, но не смогли её подтвердить ❌', reason: 'Причина', noMatch: 'Данные квитанции (сумма/счёт) не совпадают с бронированием.',
    again: (c) => (c ? `Пожалуйста, загрузите правильную квитанцию для бронирования ${c}` : 'Пожалуйста, загрузите правильную квитанцию ещё раз.'), ask: 'Если есть вопросы, напишите нам.',
    fikret: 'Я Fikret 🌿 ИИ-ассистент по бронированию Moda Suite Hotel.', saved: 'Я только что оформил ваше бронирование ✅',
    nights: (n) => `ночей: ${n}`, short: 'короткое пребывание', sign: '_Fikret · цифровой ассистент Moda Suite Hotel_',
  },
  de: {
    times: 'Check-in 12:00 • Check-out 11:00', where: 'Adresse',
    hi: (n) => (n ? `Hallo ${n},` : 'Hallo,'), loc: 'de-DE',
    gotReceipt: 'wir haben Ihren Zahlungsbeleg erhalten, vielen Dank ✅', willCheck: 'Ihre Buchung wird bestätigt, sobald unser Team die Zahlung bei der Bank geprüft hat.',
    paid: 'Ihre Zahlung wurde bestätigt ✅', paidBooked: 'Ihre Zahlung wurde bestätigt, Ihre Buchung ist fest ✅',
    amount: 'Betrag', code: 'Buchungscode', room: 'Zimmer', thisPay: 'Diese Zahlung', left: 'Restbetrag', closed: 'Ihre Buchung ist vollständig bezahlt',
    status: 'Ihre Buchung können Sie jederzeit hier prüfen', bye: 'Wir freuen uns auf Sie 🌿',
    rejected: 'wir haben Ihren Beleg geprüft, konnten ihn aber nicht bestätigen ❌', reason: 'Grund', noMatch: 'Die Angaben auf dem Beleg (Betrag/Konto) passen nicht zur Buchung.',
    again: (c) => (c ? `Bitte laden Sie den richtigen Beleg für die Buchung ${c} hoch` : 'Bitte laden Sie den richtigen Beleg erneut hoch.'), ask: 'Bei Fragen schreiben Sie uns gerne.',
    fikret: 'ich bin Fikret 🌿 der KI-Buchungsassistent des Moda Suite Hotel.', saved: 'Ich habe Ihre Buchung gerade eingetragen ✅',
    nights: (n) => `${n} ${Number(n) === 1 ? 'Nacht' : 'Nächte'}`, short: 'Kurzaufenthalt', sign: '_Fikret · Digitaler Assistent des Moda Suite Hotel_',
  },
  ar: {
    times: 'تسجيل الوصول 12:00 • المغادرة 11:00', where: 'الموقع',
    hi: (n) => (n ? `مرحبًا ${n}،` : 'مرحبًا،'), loc: 'en-US',
    gotReceipt: 'لقد وصلنا إيصال الدفع، شكرًا لك ✅', willCheck: 'سيتم تأكيد حجزك بعد أن يتحقق فريقنا من الدفع لدى البنك.',
    paid: 'تمت الموافقة على دفعتك ✅', paidBooked: 'تمت الموافقة على دفعتك وتم تأكيد حجزك ✅',
    amount: 'المبلغ', code: 'رمز الحجز', room: 'الغرفة', thisPay: 'هذه الدفعة', left: 'المبلغ المتبقي', closed: 'تم سداد كامل المبلغ',
    status: 'يمكنك التحقق من حجزك في أي وقت', bye: 'نتطلع إلى استقبالك 🌿',
    rejected: 'راجعنا الإيصال الذي أرسلته ولم نتمكن من الموافقة عليه ❌', reason: 'السبب', noMatch: 'بيانات الإيصال (المبلغ/الحساب) لا تطابق الحجز.',
    again: (c) => (c ? `يرجى رفع الإيصال الصحيح للحجز ${c}` : 'يرجى رفع الإيصال الصحيح مرة أخرى.'), ask: 'إذا كانت لديك أسئلة فاكتب لنا.',
    fikret: 'أنا Fikret 🌿 مساعد الحجز بالذكاء الاصطناعي في Moda Suite Hotel.', saved: 'لقد سجلت حجزك الآن ✅',
    nights: (n) => `عدد الليالي: ${n}`, short: 'إقامة قصيرة', sign: '_Fikret · المساعد الرقمي لفندق Moda Suite Hotel_',
  },
};
const pick = (lang) => T[lang] || T.en;
const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.split('-').reverse().join('.') : d);
const MAP = 'Caferağa Mah. Rıza Paşa Sok. No:33, Moda, Kadıköy • https://maps.app.goo.gl/u4JCWSmk3KDNT2WeA';
const statusLine = (t, code) => `🔎 ${t.status}: ${SITE}?durum${code ? `=${encodeURIComponent(code)}` : ''}`;
const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || '';
const tl = (t, n) => `₺${Number(n || 0).toLocaleString(t.loc)}`;
const join = (rows) => rows.filter((x) => x !== null).join('\n');

export function receiptReceivedText({ lang, name, code }) {
  const t = pick(lang);
  return join([`${t.hi(firstName(name))} ${t.gotReceipt}`, t.willCheck, '', statusLine(t, code), '', '_Moda Suite Hotel_']);
}

export function receiptRejectedText({ lang, name, reason, code }) {
  const t = pick(lang);
  return join([
    `${t.hi(firstName(name))} ${t.rejected}`,
    reason ? `${t.reason}: ${reason}` : t.noMatch,
    code ? `${t.again(code)}: ${SITE}?odeme=${encodeURIComponent(code)}` : t.again(''),
    '', `${t.ask} _Moda Suite Hotel_`,
  ]);
}

export function paymentApprovedText({ lang, name, amount, code, roomName, roomNo, checkIn, checkOut, remaining = 0 }) {
  const t = pick(lang);
  if (!code) return join(['🌿 *MODA SUITE HOTEL*', '', `${t.hi(firstName(name))} ${t.paid}`, `💳 ${t.amount}: ${tl(t, amount)}`, '', statusLine(t, ''), '', t.bye, '_Moda Suite Hotel_']);
  return join([
    '🌿 *MODA SUITE HOTEL*', '',
    `${t.hi(firstName(name))} ${t.paidBooked}`, LINE,
    `🔖 ${t.code}: ${code}`,
    `🏨 ${lang === 'tr' && roomName ? roomName : `${t.room} ${roomNo}`}`,
    `📅 ${day(checkIn)} → ${day(checkOut)}`,
    checkIn === checkOut ? null : `🕛 ${t.times}`,
    `💳 ${t.thisPay}: ${tl(t, amount)}`,
    remaining > 0 ? `💰 ${t.left}: ${tl(t, remaining)}` : `✅ ${t.closed}`,
    LINE, '',
    statusLine(t, code),
    `📍 ${t.where}: ${MAP}`, '',
    t.bye, '_Moda Suite Hotel_',
  ]);
}

export function fikretBookedText({ lang, name, code, roomNo, checkIn, nights, short = false }) {
  const t = pick(lang);
  return join([
    `${t.hi(firstName(name))} ${t.fikret}`, t.saved, LINE,
    `🔖 ${t.code}: ${code}`, `🏨 ${t.room} ${roomNo}`, `📅 ${checkIn} (${short ? t.short : t.nights(nights)})`,
    LINE, '',
    `${t.status}: ${SITE}?durum=${encodeURIComponent(code)}`, '',
    t.bye, t.sign,
  ]);
}
