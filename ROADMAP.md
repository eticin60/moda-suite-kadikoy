# Moda Suite Hotel & Arka Bahçe — Tam Sistem Yol Haritası & Durum Raporu

## Tamamlananlar (Canlı & Doğrulandı)
- [x] **Vitrin Sitesi (`https://www.modasuitehotel.com/`):** `index.html`, `src/App.jsx` dokunulmadı. `src/utils/bookingSync.js` üzerinden Supabase `get_public_occupied_dates()` RPC ile canlı oda müsaitliği senkronize edildi.
- [x] **Supabase PostgreSQL & Prisma (`001`–`004` SQL):**
  - `rooms` (10 oda), `reservations` (5.203 kayıt `2024–2027` + `İlyas Bey`, `btree_gist` çifte rezervasyon kilidi), `reservation_guests` (5.384 kayıt), `finance_ledger` (66 kayıt), `garden_tables` (12 masa), `cafe_menu_items` (8), `cafe_inventory` (8), `cameras` (4 kanal `192.168.1.31`), `get_public_occupied_dates()`, `get_room_availability()`.
  - `004_checkin_and_ical_rls.sql`: KVKK uyumlu `submit_self_checkin` RPC + `authenticated` RLS politikaları.
  - Supabase Auth yetkili hesabı aktif (`rezervasyon@modasuitehotel.com`).
- [x] **Ayrı Müşteri Portalı (`musteri.html`):** İki ayrı müşteri girişi (**Otel Misafiri:** T.C./Pasaport + `modasuite` ile çıkışta otomatik iptal korumalı; **Arka Bahçe Kafe:** Ad Soyad + Telefon + E-posta), QR Menü, Oda Servisi `%10`, Hesap Bölüşme, Bahçe Masa & Canlı Oda Müsaitlik, 0 TL Tarayıcı İçi MRZ/Kimlik OCR Self Check-in (`submit_self_checkin` + KVKK AES-256), Oda İçi Akıllı Tablet & TV/Netflix, Google Yorum Şablonları.
- [x] **Ayrı Yönetim & PMS Portalı (`yonetim.html`):** `admin@modasuitehotel.com` tam yetkili giriş + izole personel linkleri (`?portal=resepsiyon`, `?portal=mutfak`, `?portal=hizmetli`), Çalışan ID/PIN + **"Hangi Çalışan Ne Yaptı?"** denetim logları, `1 Aralık 2026+` varsayılan PMS, 10 Oda Detaylı Box (maskesiz T.C./Belge/Plaka, `+ KBS Kişi Ekle`, Oda Taşıma, Tahsilat), **Emniyet KBS Birebir CSV (`Tc Kimlik No,Geçerli Belge,Adı,Soyadı,Araç Plaka,Geliş Tarihi,Uyruğu,Verilen Oda`) & XML**, KDS & Stok, Housekeeping 4 maddeli checklist, Kasa, WhatsApp/CSV/0 TL WhatsApp Business, QR Stüdyo, iCal, TV Kasası ve `192.168.1.31` Kamera Duvarı.
- [x] **Vercel Serverless & Cron API (`api/*`, `vercel.json`):** Çift yönlü `.ics` (`api/ical/[room].js`), 5 dk OTA tarama (`api/cron/sync-ota.js`), gece `03:00` Resend yedeği (`api/cron/nightly-backup.js`), WhatsApp AI webhook (`api/webhooks/whatsapp.js`), Gemini AI metin ayrıştırıcı (`api/ai-parse.js`), Resend bildirim (`api/send-email.js`), Gmail rezervasyon okuyucu (`api/gmail-import.js`).

## Sizin Tarafınızda Yapılacak Son Kurulumlar (Harici Hesap & Cihaz Bağlantıları)
1. **Supabase SQL (`004`–`009`):** Tek parça `supabase/migrations/run_004_to_009_combined.sql` dosyasını Supabase SQL Editor'de çalıştırın (Self Check-in, RLS, oda folyosu/stok trigger'ları, KVKK `id_documents`, TV/Mi Stick kasası, Otel/Kafe müşteri girişleri, Çalışan ID/PIN & İşlem Denetim Logları ve Emniyet KBS `Araç Plaka`/`Geliş Tarihi` kolonları tek seferde aktif olur).
2. **Kamera Şifresiz Köprü (`192.168.1.31` — Xiongmai / XMEye NVR):**
   - NVR şifresi eski işletmeciden/cihazdan alındıktan sonra `scripts/go2rtc.yaml` içindeki `SIFRENIZ` alanına 1 kez yazılacak.
   - Windows açılışında otomatik başlaması için `.\scripts\install_camera_autostart.ps1` çalıştırılacak.
   - Mobil veriden/dış ağdan izlemek için `.\scripts\start_camera_bridge.ps1 -WithTunnel` (veya PC kapalıyken telefondan **XMEye / iCSee** P2P uygulaması) kullanılacak.
3. **Airbnb / Expedia iCal & Vercel Cron:** Projeyi Vercel'e bağlayıp `.env.local` değişkenlerini (`VITE_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, `CRONJOB_SECRET`, `VERCEL_AI_GATEWAY_API_KEY`) ekleyin; ardından `yonetim.html → Pazarlama & Sosyal` sekmesinden odaların `.ics` linklerini karşılıklı girin ve `cron-job.org` üzerinden 5 dk `/api/cron/sync-ota` tetikleyin.
4. **WhatsApp Business (0 TL Hazır / Opsiyonel Meta API):** `yonetim.html → Akıllı Aktarım` içindeki 0 TL WhatsApp Business gönderici canlıda hazır. İleride tam insansız bot istenirse Meta Webhook veya yerel WhatsApp Web QR köprüsü bağlanabilir.

## Planlanan Ek Otomasyonlar (Sonraki Adımlar)
- [ ] **Tek Tık / Otomatik Misafir Hoş Geldin & Kapı Kodu Mesajı:** Misafir girişe alındığında (veya giriş saatinde) kapı kodu, Wi-Fi şifresi, konum ve Arka Bahçe QR menü linkini içeren hazır WhatsApp mesajı otomatik üretilecek.
- [ ] **Otomatik Gece 23:55 Gün Sonu Z-Raporu & Kasa Özeti:** Günlük Nakit / POS / IBAN toplamları, açık bakiyeler ve yarının girişleri her gece yöneticinin e-postasına otomatik raporlanacak.
- [ ] **Sabah 10:30 Çıkış & Kat Hizmetleri Otomatik İş Emri:** O gün çıkacak odalar ve bugün girişi olan kirli odalar sabah otomatik öncelik sırasıyla temizlik ekibine bildirim olarak düşecek.
- [ ] **Otomatik Kimlik / KBS Eksik Alarmı:** İçeride (`checked_in`) olup henüz kimliği veya ödemesi girilmemiş odalar için resepsiyona canlı tek tık tamamlama kartı çıkacak.
- [ ] **Airbnb / Expedia İptal & Tarih Değişikliği Oto-Algılama (Gmail):** Mevcut Gmail scriptine iptal/tarih değişikliği maili geldiğinde takvimdeki kaydı otomatik güncelleme/iptal etme desteği eklenecek.

## Güncel Durum — 16 Aralık 2026
Yapıldı:
- [x] **Kasa nakit esası:** Gelir = yalnız hesaba/kasaya giren para. Airbnb ödemeleri ödeme günü (CSV "Tarih") `sync_ota_payouts_to_ledger()` ile deftere otomatik yazılır (migration `037`). Expedia: fatura kesilince +38 gün ödeme beklenir (`payment_breakdown.expedia_invoice_date`), "Para geldi" ile deftere yazılır. Kasa: ① Gelir ② Gider ③ Net ④ Beklenen ⑤ İleri tarihli; kanal bazlı konaklama tablosu; gider kategorileri.
- [x] **Airbnb ödeme CSV içe aktarma + mutabakat** (`ota_payouts`, migration `036`).
- [x] **Sabah raporu 08:00:** oda oda hesap dökümü, defter çapraz kontrolü, dünün kasası, para durumu, Expedia fatura/ödeme tarihi, 7 gecelik doluluk. Otel PC'de `update-bot.ps1` gerekir.
- [x] **Misafir Rehberi (kişi bazlı)** — Misafir Geçmişi sekmesi.
- [x] **ModaAI ajan modu** (`api/ai-parse.js` mode=agent). Model: `GEMINI_API_KEY` (gemini-4-hydrogen → flash-lite yedek).

Sıradakiler:
- [ ] Hesaplar & Borçlar (hesap bakiyeleri, virman, borç takibi, gün sonu sayım farkı) — borç detayları yalnız DB'de tutulur
- [ ] Odalar & Fiyatlar: takvimden aralık, toplu kapat/aç, toplu fiyat, kampanya
- [ ] Oda detayı + yeni rezervasyon ekranı sadeleştirme
- [ ] Misafir hareket zaman çizelgesi, otomatik KBS eksik listesi, Çizelge
- [ ] Entegrasyonlar merkezi (iCal, Gmail, bot durumu, aktarımlar)
- [ ] QR & Sosyal, Coworking, Wi-Fi & Cihazlar
- [ ] Personel & Log: eski/yeni değer, PIN yönetimi
- [ ] Müşteri portalı + Arka Bahçe sitesi
- [ ] Expedia "Unavailable" iCal kayıtları `blocked` yapılmalı (onay bekliyor)

## Sıradaki İşler (sahibi "unutma" dedi — 16 Aralık 2026)
Sırayla, bitince işaretle:
1. [ ] Luca: muhasebecinin açtığı kullanıcıyla e-arşiv/e-fatura kesimi (konaklama + ayrı satır konaklama vergisi %1, 2027'den %2); panelde "fatura bekliyor" listesi + fatura no rezervasyona yazılsın.
2. [ ] Panelde "Günlük Müşteri Listesi" çıktısı (oda, ad soyad, giriş, çıkış, ücret, FTD no) — matbu forma elle geçirmek için.
3. [ ] Sanal POS: PayTR / iyzico'ya teklif maili (Non-3D izni, EUR/yabancı kart, komisyon, valör) — metin sahibine onaylatılıp gönderilecek; sonra siteye ödeme entegrasyonu.
4. [ ] Expedia: destekle EFT ödeme yöntemine geçiş; fatura iletişim kişisi/e-postası güncellensin; panel/Z-raporu Expedia metinleri gerçek sürece göre.
5. [ ] Gmail'e iletisim@modasuitehotel.com "farklı adres olarak gönder" (Resend SMTP, anahtarı sahibi girer).
6. [ ] Kasa: kira ₺270.000 ve borçların hangi hesaptan/hesaba olduğu "Hesaplara dağıt" ile girilsin; AIRBNB-HMMAY2H9N4 (13–14 Ara) gerçekleşti mi sorulsun.
7. [ ] Mobil PIN portalında veri çekmeyen sekmeler (portal_get_workspace_data eksik veriler).
8. [ ] SEO: tüm sayfalar Search Console'a, OG/meta/schema kontrolü, sitemap/robots.
9. [ ] Panel genel düzen (ortalı, hizalı, sığan yazılar).
10. [ ] Müşteri portalı (musteri.html): Arka Bahçe kafe müşterisi ve otel misafiri bölümlerindeki tüm sekmeler gerçek içerikle doldurulup aktif edilecek.
11. [ ] Hatırlatma: otel PC'de update-bot.ps1 çalıştırılsın; Gemini anahtarı yenilensin.
