# Moda Suite Hotel & Arka Bahçe — Tam Sistem Yol Haritası & Durum Raporu

## Tamamlananlar (Canlı & Doğrulandı)
- [x] **Vitrin Sitesi (`https://www.modasuitehotel.com/`):** `index.html`, `src/App.jsx` dokunulmadı. `src/utils/bookingSync.js` üzerinden Supabase `get_public_occupied_dates()` RPC ile canlı oda müsaitliği senkronize edildi.
- [x] **Supabase PostgreSQL & Prisma (`001`–`004` SQL):**
  - `rooms` (10 oda), `reservations` (5.203 kayıt `2024–2027` + `İlyas Bey`, `btree_gist` çifte rezervasyon kilidi), `reservation_guests` (5.384 kayıt), `finance_ledger` (66 kayıt), `garden_tables` (12 masa), `cafe_menu_items` (8), `cafe_inventory` (8), `cameras` (4 kanal `192.168.1.31`), `get_public_occupied_dates()`, `get_room_availability()`.
  - `004_checkin_and_ical_rls.sql`: KVKK uyumlu `submit_self_checkin` RPC + `authenticated` RLS politikaları.
  - Supabase Auth yetkili hesabı aktif (`rezervasyon@modasuitehotel.com`).
- [x] **Ayrı Müşteri Portalı (`musteri.html`):** QR Menü, Oda Servisi `%10` indirim, Hesap Bölüşme, Bahçe Masa & Canlı Oda Müsaitlik, 0 TL Tarayıcı İçi MRZ/Kimlik OCR Self Check-in (`submit_self_checkin` RPC ile doğrudan Supabase'e kayıt), Google Yorum Şablonları.
- [x] **Ayrı Yönetim & PMS Portalı (`yonetim.html`):** Supabase Auth şifreli giriş (`rezervasyon@modasuitehotel.com`), `2024–2027` Yıl/Ay/Arama filtreli Oda 1–10 PMS, Misafir Kimlik & Emniyet KBS CSV/XML çıktısı + `Bildirildi` işaretleme, Arka Bahçe KDS & Stok, Housekeeping, Kasa Defteri, WhatsApp/AI Akıllı Aktarım, Airbnb/Expedia Çift Yönlü iCal Kanal Yöneticisi ve Şifresiz `192.168.1.31` IP Kamera Duvarı (`scripts/go2rtc.yaml` + `scripts/start_camera_bridge.ps1`).
- [x] **Vercel Serverless & Cron API (`api/*`, `vercel.json`):** Çift yönlü `.ics` (`api/ical/[room].js`), 5 dk OTA tarama (`api/cron/sync-ota.js`), gece `03:00` Resend yedeği (`api/cron/nightly-backup.js`), WhatsApp AI webhook (`api/webhooks/whatsapp.js`), Gemini AI metin ayrıştırıcı (`api/ai-parse.js`), Resend bildirim (`api/send-email.js`), Gmail rezervasyon okuyucu (`api/gmail-import.js`).

## Sizin Tarafınızda Yapılacak Son Kurulumlar (Harici Hesap & Cihaz Bağlantıları)
1. **Supabase SQL (`004`, `005`, `006`):** `supabase/migrations/004_checkin_and_ical_rls.sql`, `005_folio_and_inventory_triggers.sql` ve `006_kvkk_storage_and_checkout.sql` dosyalarını Supabase SQL Editor'de çalıştırın (Self Check-in RPC, RLS, oda folyosu borç ekleme, stok düşümü ve KVKK AES-256 `id_documents` Storage aktif olur).
2. **Kamera Şifresiz Köprü (`192.168.1.31` — Xiongmai / XMEye NVR):**
   - NVR şifresi eski işletmeciden/cihazdan alındıktan sonra `scripts/go2rtc.yaml` içindeki `SIFRENIZ` alanına 1 kez yazılacak.
   - Windows açılışında otomatik başlaması için `.\scripts\install_camera_autostart.ps1` çalıştırılacak.
   - Mobil veriden/dış ağdan izlemek için `.\scripts\start_camera_bridge.ps1 -WithTunnel` (veya PC kapalıyken telefondan **XMEye / iCSee** P2P uygulaması) kullanılacak.
3. **Airbnb / Expedia iCal & Vercel Cron:** Projeyi Vercel'e bağlayıp `.env.local` değişkenlerini (`VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRONJOB_SECRET`, `VERCEL_AI_GATEWAY_API_KEY`) ekleyin; ardından `yonetim.html → Pazarlama & Sosyal` sekmesinden odaların `.ics` linklerini karşılıklı girin ve `cron-job.org` üzerinden 5 dk `/api/cron/sync-ota` tetikleyin.
4. **WhatsApp Business (0 TL Hazır / Opsiyonel Meta API):** `yonetim.html → Akıllı Aktarım` içindeki 0 TL WhatsApp Business gönderici canlıda hazır. İleride tam insansız bot istenirse Meta Webhook veya yerel WhatsApp Web QR köprüsü bağlanabilir.
