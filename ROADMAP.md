# Moda Suite Hotel & Arka Bahçe — Tam Sistem Yol Haritası & Durum Raporu

## Tamamlananlar (Canlı & Doğrulandı)
- [x] **Vitrin Sitesi (`https://www.modasuitehotel.com/`):** `index.html`, `src/App.jsx` ve PWA ikonları (`favicon.ico`, `app-icon-192.png`, `app-icon-512.png`) eksiksiz yayında ve **dokunulmadı**.
- [x] **Supabase PostgreSQL & Prisma (`001_pms_full_schema.sql` & `002_portal_extensions.sql`):**
  - `rooms` (Oda 1–10: gerçek fiyatlar, kapasiteler, `is_public`, `housekeeping_status`)
  - `reservations` (5.203 kayıt: `2024–2027` Excel + `İlyas Bey`, `btree_gist` çift rezervasyon kilidi, kanal, komisyon, net kâr, ödeme kırılımı)
  - `reservation_guests` (5.384 kayıt: ad, soyad, cinsiyet, yaş, uyruk, kimlik/pasaport, telefon, KBS durumu)
  - `finance_ledger` (66 `KASA-GELİR-GİDER` kaydı)
  - `garden_tables` (12 masa), `table_reservations`, `cafe_menu_items` (8 ürün), `cafe_inventory` (8 stok), `folio_orders`, `guest_coupons`, `social_posts_queue`, `ical_feeds`, `automation_logs`, `get_room_availability` RPC.
- [x] **Ayrı Müşteri Portalı (`musteri.html`):** QR Menü, Oda Servisi `%10` indirim, Hesap Bölüşme, Bahçe Masa & Canlı Oda Müsaitlik, 0 TL Tarayıcı İçi MRZ/Kimlik OCR Self Check-in, Google Yorum Şablonları.
- [x] **Ayrı Yönetim & PMS Portalı (`yonetim.html`):** Supabase Auth korumalı Oda 1–10 PMS, Misafir/Emniyet KBS CSV çıktısı, Arka Bahçe KDS & Stok, Housekeeping, Kasa Defteri, WhatsApp/AI Akıllı Aktarım ve Pazarlama/iCal Merkezi.
- [x] **Vercel Serverless & Cron API (`api/*`, `vercel.json`):** Çift yönlü `.ics` (`api/ical/[room].js`), 5 dk OTA tarama (`api/cron/sync-ota.js`), gece `03:00` Resend yedeği (`api/cron/nightly-backup.js`), WhatsApp AI webhook (`api/webhooks/whatsapp.js`), Gemini AI metin ayrıştırıcı (`api/ai-parse.js`), Resend bildirim (`api/send-email.js`), Gmail rezervasyon okuyucu (`api/gmail-import.js`).

## Sizin Tarafınızda Yapılacak Son Kurulumlar (Harici Hesap Bağlantıları)
1. **Vercel Ortam Değişkenleri:** Projeyi Vercel'e bağlayıp `.env.local` içindeki `VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRONJOB_SECRET`, `VERCEL_AI_GATEWAY_API_KEY` değişkenlerini ekleyin (bu sayede `03:00` yedekleme ve 5 dk OTA cronları otomatik çalışır).
2. **Meta WhatsApp & Instagram/TikTok Tokenları:** Meta Developer / TikTok Business onaylı `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `META_IG_ACCESS_TOKEN` anahtarlarını Vercel Environment Variables'a ekleyin.
3. **Google İşletme & Search Console:** `https://www.modasuitehotel.com/sitemap.xml` haritasını Search Console'a gönderip Google İşletme Profili'nden `@moda.suit34` / `@moda.suite` / WhatsApp linklerini ekleyin.
