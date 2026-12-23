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

## Pazarlama / Görünürlük İşleri — 23 Aralık 2026 (sahibinin isteği, sırayla)
Kural: her yerde ad **"Moda Suite Hotel"**; görseller 4K, gerçek fotoğraf, en şık olan seçilir. Mevcut düzen bozulmaz.
1. [ ] 🔴 Hotels.com/Expedia: Oda 10 panelde satıldı ama Hotels.com'da açık → Partner Central'dan kapat; kalıcı çözüm: kanal yöneticisi araştır (Expedia iCal okumaz).
2. [ ] 🔴 Hotels.com/Expedia'da ad hâlâ "Moda Pansiyon" → Partner Central isim değişikliği / devir belgesi maili takibi.
3. [ ] 🟠 PMS: fiyat/kanal/ödeme tarihi "Düzenle" → Kaydet bazen kaydetmiyor; sebep bul, düzelt.
4. [ ] 🟠 Meta: Oda 3/4/9 reklamlarına fiyatlı 4K görsel; "Bu Gece" + EN/RU/DE bahçe/extra reklamları; her yerleşime doğru boyut (1:1 WhatsApp/akış, 9:16 story). Sahibinin attığı Oda 10 çatı katı fotoğrafı da reklam + GBP'ye.
5. [ ] 🟠 Google Ads: görsel öğeleri (4K kare/yatay), fiyat öğesi ("2.500₺'den başlayan"), PMax/Demand Gen kapakları.
6. [ ] 🟠 Konum adı: Facebook konum (yoksa oluştur), Instagram/TikTok konum etiketi "Moda Suite Hotel"; GBP kapak görselindeki "Moda Suit Hotel" yazısı yeni adla yenilenmeli; GBP 2. ve 3. küçük görsel için yeni şık fotoğraflar.
7. [ ] 🟠 Instagram öne çıkanlar: harf sıralaması (MODA SUITE) + başlıklara uygun yeni kapaklar.
8. [ ] 🟠 Yandex Haritalar + Bing Places: 4K fotoğraflar, ad/adres/telefon aynı.
9. [ ] 🟠 Görseller Google/Bing/Yandex Görseller'de: sitede 4K galeri + alt metin + image sitemap; Search Console, Bing Webmaster, Yandex Webmaster kayıt/gönderim.
10. [ ] 🟠 "Kadıköy otel" ilk sayfa: GBP haftalık güncelleme+fotoğraf, yorum toplama/cevap, NAP tutarlılığı (OTA adları dahil), schema (Hotel, LocalBusiness), backlink.
11. [ ] 🟠 Drone tarzı walkthrough reels (otele giriş → oda), 4K 9:16, premium animasyon.
12. [ ] 🟠 TikTok işletme hesabı onayı (e-vergi levhası PDF; VKN'yi sahibi yazar) + paylaşımlar.
13. [ ] 🟢 Sürekli içerik: IG/FB/WhatsApp story, reels; Threads + IG mizah/meme (Z kuşağı + aile, otel konseptine uygun). Ajanlar: .claude/agents/ (manager, social-content, designer-video, ads-manager, seo-site, analyst, legal-compliance, ota-ops, finance-kasa).
14. [ ] 🟢 Sanal POS başvuruları takibi (PayTR/iyzico) — madde 7 ile birlikte.
15. [ ] 🟢 Haftalık rapor: WhatsApp lead başı maliyet, rezervasyon, OTA komisyonuyla karşılaştırma.
16. [ ] 🟠 "Fikret Tüpçü" WhatsApp yapay zeka çalışanı: mevcut scripts/lib/waAssistant.mjs genişletilecek — personel modu (Nurcan/Onurcan/Özlem, esprili), müşteri modu (kurumsal), panel çizelgesinden dolu/boş, kısa konaklama fiyat + nakit indirim kuralları (sahibi rakamları verecek). Ucuz model (Haiku), önce test numarası.
17. [ ] 🟢 Kapaklar tek estetik: Facebook kapak, WhatsApp profil/kapak, TikTok profil; tüm görsellerde eski "Moda Suit" → "Moda Suite Hotel".
18. [ ] 🟢 Instagram ana ızgara: tekli gönderi yok; 3'lü set veya story/reels (akışta paylaş kapalı).
19. [ ] 🟢 Diğer yapay zekalar (Codex/ChatGPT/Gemini/Antigravity) basit işler için — hesapları sahibi açar; agency-agents (GitHub) kurulumu sahibi onaylarsa.
20. [ ] 🟠 Fikret ek özellikler: sesli mesaj atma/anlama, ekiple sohbet/şaka (Onurcan ile komedi ikilisi), yılbaşı/hafta sonu kapora kuralı, kaçan müşteriye 2 saat sonra hatırlatma (sadece kendisi yazanlara, ret edene asla), geri dönen misafiri tanıma, gece özeti (Z-raporu genişlet), acil uyarılar (çift satış, ödeme yok, kötü yorum), haftalık rakip fiyat, sahibin WhatsApp yazışmalarından fiyat kalıbı öğrenme.
21. [ ] 🟠 Ekip yönlendirme: tamir/dekor → Bilal, fatura/vergi → Murat Bey, resepsiyon 09–18 → Özlem, temizlik → Kirve, ayak işi → Baran, karar → Nurcan; belirsiz her şey önce Onurcan (numaralar hafızada / bot ayarında).
22. [ ] 🟢 Ofis uygulaması: sitede gizli bölüm (yönetici girişi arkasında, noindex), gerçekçi 3D ofis + karakterler (Meshy tarzı), ajanların canlı işleri ve ekiple WhatsApp konuşmaları "dizi gibi"; mobil/masaüstü uyumlu, uygulama (PWA). Şimdilik taslak: https://claude.ai/artifact/MfDMmkm1GfKjq5P1Jdf75G
23. [ ] 🟢 Codex + Gemini girişleri (sahibi `codex login`, `gemini` → Login with Google), sonra basit işler onlara.

24. [ ] 🟠 Fikret telefon araması: ElevenLabs sesli ajan + Türkiye numarası (Twilio/Netgsm, ücretli; numarayı sahibi alır). Önce sadece ekibi arar (Onurcan ile test); müşteri araması İYS/KVKK izni olmadan yok. WhatsApp sesli mesaj (TTS) daha ucuz, önce o.
25. [ ] 🟠 Gece kamera nöbeti Fikret'e: 00–08 arası kamera görüntülerinden anlamlı olay (kapıda bekleyen, giriş, hareket) özeti; düz bot uyarısı yerine yorumlu mesaj, acilse Onurcan'ı arar/yazar. Mevcut kamera köprüsü (go2rtc) üstüne.
26. [ ] 🟢 Instagram E öne çıkanı (Ekstralar) hazır: Desktop\Instagram-Izgara\profil\one-cikan-E (kapak + 3 hikaye). Hikayeler paylaşılıp telefondan öne çıkana eklenecek; sıra T→İ→U→S→A→D→O→M→E yeniden eklenerek düzelir.
27. [ ] 🟢 Giden maillerde logo: Gmail'de logo = BIMI (DMARC enforce + ücretli VMC/CMC sertifika) ya da rezervasyon@modasuitehotel.com için ücretsiz Google hesabı + profil fotoğrafı (hesap açma ve doğrulama kodu sahibinde).
28. [ ] 🟠 Booking: aktif tesis 17924131 bizim hesap (modasuite34@gmail.com, 0535 020 90 63). Bizde olmayan eski hesap 17610429 kurtarılmayacak; Booking destekten kapatılması istenecek (mükerrer ilan).

29. [ ] 🟢 WhatsApp kanalı "Moda Suite Hotel": ücretsiz; otel WhatsApp hesabından açılır (Güncellemeler → Kanallar → + → Kanal oluştur). Haftada 2–3 paylaşım: boş oda/son dakika, hafta sonu/yılbaşı kapora duyurusu, bahçe kahvaltısı, Moda önerileri. Link bio/site/Google profiline eklenir.

### 23 Aralık öğleden sonra — Fikret canlı (durum)
- [x] Fikret v1 canlı (9d7d014, b594c15): ekip içi sohbet, doluluk, giriş taslağı→onay→panel (KBS/fatura bekliyor), m.reply düzeltmesi (@lid kullanıcı adı).
- [x] Site: Oda 5/6/7 mutfak notu (kahve/kahvaltılık/aperatif, yemek pişirilmez) TR/EN/RU/DE.
- [x] Fikret ses (6e0abcc): ekibin sesli notunu ElevenLabs Scribe ile yazıya çevirir; sesli cevap ElevenLabs "Liam" ile YALNIZCA Onurcan "izin verdim / sesli at" derse (utangaç persona). Ücretsiz ElevenLabs: kütüphane sesleri API'de yok; ~60 kısa ses/ay.
- [x] Nurcan Abla kuralı (dd18da7): hep "Nurcan Abla", saygı, argo yok, öncelik.
- [ ] YAYIN BEKLİYOR (4594974, "yayınla" gerek): tüm ekip Fikret'te (liste Supabase `hotel_team`, numaralar repoda yok), kişiye göre ton, kayıt yetkisi yalnız Onurcan/Nurcan/Özlem; misafir oda isteği → nöbetçiye bildirim (09–18 Özlem, diğer Onurcan+Nurcan), 10 dk insan cevabı yoksa hatırlatma; müşteri asistanı "Fikret, dijital asistan" diye kendini tanıtır, Meta AI/ekip sonrası 90 sn–10 dk sessizlikte devreye girer, günlük 150 cevap sınırı.
- [ ] Yayından sonra: otel PC `.env.local` → `ELEVENLABS_API_KEY` satırı; `scripts/update-bot.ps1`; müşteri asistanı için Onurcan/Nurcan "asistan aç".
- [x] Meta Business Agent: yeni talimat eklendi (marka adı, @modasuitehotel, moda.suit34 yasak, sahil 20 m / plaj 7–8 dk, Oda 5-6-7 mutfak kuralı, "saatlik" yasak, sonra Fikret/resepsiyon döner). Hızlı cevaplar +7: /instagram /kapora /mutfak /fikret /sahil /kanal /musait.
- [ ] Meta Agent bilgi dağarcığında sahip kararı bekleyen: ürün "2 saatlik hizmet 2000 TL" (kural: "saatlik" yok, taban 2.500₺) ve "3 numaralı oda 2 gece 12000 TL"; giriş saati çelişkisi (hızlı cevap 12:00, örnek yanıt 13:00).
- [ ] Yapay zeka kredisi: Vercel ücretsiz $5/ay ≈ 1000 mesaj; müşteri asistanı da açıkça yetmeyebilir → aylık 10–20$ kredi kararı sahibinde.

### Önceki oturumlardan açık kalanlar (23 Aralık derlemesi)
- Meta: "Bu Gece" reklamı ve EN/RU/DE bahçe/extra reklamları henüz eklenmedi; Oda 3/4/9 eski görselli yayında.
- Google: Akıllı kampanya duraklatıldı (açılmayacak); fiyat öğesi yok; Haritalar fotoğraf/güncellemeler incelemede.
- Facebook sayfa adı/konum; Instagram konum etiketi "Moda Suites"; TikTok biyografide "deniz manzaralı/özel hamam" hatası (uygulamadan düzelt).
- Instagram anında yanıt eski "Moda Suit Hotel" metni (sadece uygulamadan düzelir).
- Meta FB→reklam hesabı 836 atama tekrar denemesi (~24 Ara); Yandex eski kayıt kapatıldı, yenisi kontrol.
- Luca e-arşiv: muhasebeci (Murat Bey) cevabı bekleniyor.
- Sanal POS (PayTR/iyzico) teklif maili.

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

### 23 Aralık akşam — Meta ↔ Fikret devri (canlı)
- [x] Fikret, Meta Business Agent "net fiyat ve müsaitlik için dijital asistanımız veya resepsiyonumuz size kısa sürede dönecek" deyince ~45 sn sonra devreye girer; kendini tanıtır, siteyle aynı fiyat kuralıyla (yılbaşı +%, hafta sonu) net fiyat + rezervasyon linki verir, yılbaşı/hafta sonu kaporasını söyler.
- [x] Meta mesajı WhatsApp Web'de okunamazsa ("desteklenmiyor"): 2 dk sonra Fikret sohbete bakar; misafir fiyat/müsaitlik sorduysa girer, sadece selamsa susar. Okunamayan Meta mesajı oda-isteği hatırlatmasını iptal etmez.
- [x] Meta talimatları: "Fikret ya da resepsiyon" → "dijital asistanımız veya resepsiyonumuz"; açılış talimatındaki moda.suit34 ve "10 daire" düzeltildi (@modasuitehotel, 9 süit).
- [x] Meta bilgi dağarcığı: 2000 TL'lik 3 kayıt silindi (2 saatlik hizmet, Room rental 2-3 hours, 3-hour service).
- [ ] Sahip kararı: bilgi dağarcığında eski sohbetlerden öğrenilmiş ~75 "ürün" kaydı (geçmiş pazarlıklar, saatlik ifadeleri, çelişkili fiyatlar: Otel odası hafta içi 15.000 TL, 3 nolu oda 2 gece 12.000 TL vb.) — toptan temizlik önerildi.
- [ ] Sahip kararı: giriş saati 12:00 mı 13:00 mı (talimatlar ve örnek yanıtlar çelişiyor).
- [ ] Örnek yanıtlarda hâlâ moda.suit34 / "Moda Suit" geçen ~6 eski kayıt var — temizlenecek.
- [ ] Otel PC: update-bot.ps1 + ELEVENLABS_API_KEY satırı + "asistan aç"; ilk gün `automation_logs` içinde wa_ai_reply via=meta_handoff/meta_opaque kontrol.
- Reklam durumu 23 Ara: Meta 4 kampanya aktif ve teslimatta (bugün ~2.800 erişim), hesap borcu ₺20, sorun yok. Google arama kampanyası "Uygun (Öğreniyor)", dün 157 gösterim / 12 tık / ₺54 / 1 dönüşüm.
