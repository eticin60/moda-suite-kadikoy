# Gmail (modasuite34@gmail.com) -> PMS Otomatik Aktarım Notu

Airbnb, Expedia ve Booking.com onay e-postalarından misafir adı, oda no, tarih ve net kazancı otomatik çekmek için daha sonra şu adımı uygulayabilirsiniz:

1. `modasuite34@gmail.com` hesabıyla [script.google.com](https://script.google.com) adresine girin ve **Yeni Proje** açın.
2. Aşağıdaki kodu yapıştırın ve kaydedin:

```javascript
function syncOtaEmailsToPms() {
  const threads = GmailApp.search('is:unread (from:airbnb OR from:expedia OR from:booking.com)');
  const url = 'https://moda-suite-kadikoy.vercel.app/api/gmail-import';
  threads.forEach((t) => {
    t.getMessages().forEach((m) => {
      if (!m.isUnread()) return;
      UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          messageId: m.getId(),
          subject: m.getSubject(),
          body: m.getPlainBody(),
        }),
      });
      m.markRead();
    });
  });
}
```

3. Sol menüden **Tetikleyiciler (Triggers - saat simgesi)** -> **Tetikleyici Ekle**:
   - Fonksiyon: `syncOtaEmailsToPms`
   - Etkinlik kaynağı: **Zamana dayalı** -> **Dakika zamanlayıcı** -> **5 dakikada bir**
   - Kaydet ve Google hesabına izin ver.
