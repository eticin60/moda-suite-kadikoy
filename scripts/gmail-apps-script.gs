// Moda Suite — Gmail OTA mail + reklam ödeme makbuzu aktarımı (Google Apps Script).
// Veritabanı anahtarı BURADA DURMAZ. Mail metni panel sunucusuna gider; sunucu ayrıştırıp işler.
// Kurulum: Proje Ayarları → Komut Dosyası Özellikleri → MODA_TOKEN = (patronun verdiği jeton).
// Tetikleyici: syncModaSuiteOtaEmails, zamana dayalı, 5 dakikada bir.
function syncModaSuiteOtaEmails() {
  var token = PropertiesService.getScriptProperties().getProperty('MODA_TOKEN');
  if (!token) throw new Error('MODA_TOKEN komut dosyası özelliği eksik.');
  var labelName = 'ModaSuite-Islendi';
  var label = GmailApp.getUserLabelByName(labelName) || GmailApp.createLabel(labelName);
  var threads = GmailApp.search(
    '(from:airbnb.com OR from:expedia.com OR from:expediapartnercentral.com OR from:hotels.com OR from:booking.com OR from:payments-noreply@google.com OR (from:(instagram.com OR facebookmail.com) subject:(makbuzunuz OR receipt))) newer_than:7d -label:' + labelName,
    0, 20
  );
  threads.forEach(function (t) {
    var ok = true;
    t.getMessages().forEach(function (msg) {
      var subject = msg.getSubject() || '';
      if (/değerlendir|review|yorum|hatırlatma|reminder/i.test(subject)) return;
      var r = UrlFetchApp.fetch('https://panel.modasuitehotel.com/api/gmail-import', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + token },
        payload: JSON.stringify({ subject: subject, body: msg.getPlainBody(), messageId: msg.getId(), from: msg.getFrom(), date: Utilities.formatDate(msg.getDate(), 'Europe/Istanbul', 'yyyy-MM-dd') }),
        muteHttpExceptions: true
      });
      if (r.getResponseCode() !== 200) ok = false;
    });
    // Mail okunmadı olarak kalır; yalnız etiketlenir (tekrar işlenmez). Hata varsa sonraki turda yeniden denenir.
    if (ok) t.addLabel(label);
  });
}
