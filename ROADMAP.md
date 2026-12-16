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

## Sıradaki İşler — önem sırasına göre (güncelleme 16 Aralık 2026 akşam)
Sırayla, bitince işaretle. 🔴 yasal/para riski · 🟠 gelir/operasyon · 🟢 iyileştirme.
1. [ ] 🔴 KBS bildirimi yapılmamış: Oda 2, Oda 8. Kimlik no eksik misafir: Oda 1, Oda 2 (sağlık kontrolü 16.12).
2. [ ] 🔴 Ferhat Gül ₺15.000 açık bakiye (MS-20261209-R2-902, 5 oda) — sahibi tahsil edecek.
3. [ ] 🔴 Elle takip (iCal izleyemez, iptal sadece e-postayla gelir): Oda 9 26–31 Ara €350,95 (MS-202612-1372, eski oda tipi) ve Oda 8 31 Ara–3 Oca €279,90 (MS-202612-1198, "Moda Suit" hesabı). Ödeme panelinde pembe kutu, girişe ≤7 gün kalınca kırmızı. Expedia'dan geçerliliği kontrol edilsin.
4. [ ] 🟠 Expedia: fatura/iletişim e-postası hâlâ eski işletmecide → sahibi güncellesin (iptal e-postaları bize gelsin); destekle EFT ödemeye geçiş. Bundan sonra sadece "moda pansiyon" (137173827); "Moda Suit" bırakıldı. 31 Ara sonrası eski oda tipi 329654447 pasife alınsın.
5. [ ] 🟠 Çizelgeye (timeline) satış / kesinti / net tutarları eklensin (sahibi istedi, yarım kalmasın diye ayrı oturuma bırakıldı).
6. [ ] 🟠 Kasa: kira ₺270.000 ve borçlar "Hesaplara dağıt" ile hangi hesaptan/hesaba girilsin.
7. [ ] 🟠 Sanal POS: PayTR / iyzico teklif maili (Non-3D, EUR/yabancı kart, komisyon, valör) — metin sahibine onaylatılıp gönderilecek; sonra siteye ödeme.
8. [ ] 🟠 Panelde "Günlük Müşteri Listesi" çıktısı (oda, ad soyad, giriş, çıkış, ücret, FTD no) — matbu forma.
9. [ ] 🟠 Mobil PIN portalında veri çekmeyen sekmeler (portal_get_workspace_data eksikleri).
10. [ ] 🟢 Gmail'e iletisim@modasuitehotel.com "farklı adres olarak gönder" (Resend SMTP, anahtarı sahibi girer).
11. [ ] 🟢 SEO: Search Console, OG/meta/schema, sitemap/robots.
12. [ ] 🟢 Panel genel düzen (ortalı, hizalı, sığan yazılar).
13. [ ] 🟢 Müşteri portalı (musteri.html) sekmeleri gerçek içerikle aktif.
14. [ ] 🟢 Küçükler: Gemini anahtarı yenilensin; Airbnb Oda 4 Wi-Fi şifresini sahibi girsin; Bora (Oda 5) ₺500 ekstra kasaya "nakit" varsayımıyla işlendi — POS ise düzelt.
- BEKLEMEDE (sahibi isteyince): Luca e-arşiv/e-fatura (konaklama + konaklama vergisi %1, 2027'den %2); "fatura bekliyor" listesi.

### Yapıldı — 16 Aralık 2026
- Panel ↔ Airbnb ↔ Expedia takvimleri 9 odada üç yönlü bağlı ve güncel (doğrulandı). Oda 3/4 ve Oda 7 çift kayıtlar birleştirildi; Oda 10 25–31 Oca Airbnb'de açıldı.
- 51 Airbnb kaydı: satış (brüt) / Airbnb kesintisi (%18,6) / net ayrıldı; Expedia net ≈ brüt × 0,835 tahmini. Migration 039: direkt rezervasyonda elle fiyat değişince net de güncelleniyor.
- Düzeltilen kayıtlar: Oda 2 16 Ara ₺2.500 nakit; Oda 8 16 Ara ₺7.000 POS; Oda 6 13–14 Ara (AIRBNB-HMMAY2H9N4) rezervasyon değil, iptal; Olga ₺4.000 devir öncesi (net 0); Funda ₺40 indirim ve Berfin onaylı.
- İptal fark etme: sync-ical takvimden kalkan OTA rezervasyonunu işaretler (otomatik iptal etmez), bot sahibine + Onurcan'a WhatsApp atar; Gmail iptal/iade e-postaları da bildirilir. Otel PC'de güncel (commit 3031309).
- Ürün ekleme kutusu (RoomExtrasPanel): hata olunca form silinmiyor, "Ekstra toplamı" ile "Kalan borç" ayrı, 0₺ uyarısı.
