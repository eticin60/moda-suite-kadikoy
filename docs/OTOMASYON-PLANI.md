# Tam Otomasyon Planı (ücretsiz)

Amaç: otel, kasa, OTA, site, sosyal medya ve reklam işleri kendi kendine dönsün; sahibi yalnızca WhatsApp raporlarını okusun ve para harcayan kararlara "tamam" desin.

## Şu an otomatik çalışanlar
| İş | Nerede | Sıklık |
|---|---|---|
| Airbnb/Expedia rezervasyonlarını panele çekme | `scripts/sync-ical.mjs` (otel PC botu) | 3 dk |
| Panel takvimini Airbnb + Expedia'ya verme | `api/ical/[room].js` (Airbnb ve Expedia 3,5,6,7,8,10 nolu odalarda içe alıyor; Airbnb'de doğrudan Expedia bağlantısı yok, her şey panel üzerinden) | Airbnb ~1–3 saat, Expedia ~2,5 saat |
| Expedia "Studio in a historic building" (oda 2+9, stok 2) | iCal yok — stok elle düzeltilir | elle |
| Çift satış uyarısı | bot `processConflictAlerts` | anında |
| Sabah raporu + takvim mutabakatı | `scripts/lib/morningBrief.mjs` + `otaReconcile.mjs` | her gün 08:00 |
| Gece Z-raporu (Nurcan Hanım) | bot `processNightlyZReport` | 00:00 |
| Airbnb ödemesi → kasa | `sync_ota_payouts_to_ledger()` | panel açılışı + sabah |
| Haftalık sağlık kontrolü | `scripts/lib/healthCheck.mjs` | Pazartesi |

## Eksikler ve gerekenler
| # | İş | Gereken (ücretsiz) | Kim sağlar |
|---|---|---|---|
| 1 | Instagram otomatik paylaşım (story/reels/post) | Instagram Business hesabı + Facebook Sayfası bağlı; Meta Developer uygulaması; uzun ömürlü Page/IG token (`instagram_content_publish`) | Sahibi Meta Business'ta onay verir, token'ı `.env.local`'e kendisi yapıştırır |
| 2 | TikTok otomatik paylaşım | TikTok for Developers uygulaması + Content Posting API onayı (inceleme ~1–2 hafta); onaya kadar dosyalar hazırlanır, sahibi yükler | Sahibi hesap açar |
| 3 | Google Ads rapor/taslak | Ads API developer token (Basic access, ücretsiz başvuru) + mevcut servis hesabı | Sahibi Ads hesabından başvurur |
| 4 | Meta Ads rapor/taslak | Business Manager "system user" token (`ads_read`, `ads_management`) | Sahibi oluşturur |
| 5 | Google Search Console otomatik | Servis hesabını Search Console'a "Tam kullanıcı" ekle; sitemap gönderimi + Indexing API | Sahibi ekler |
| 6 | Google İşletme Profili gönderileri | Business Profile API erişim başvurusu | Sahibi başvurur |
| 7 | Video/görsel üretimi | Gerçek otel fotoğrafları + HTML/HyperFrames/Remotion + headless Chrome (ücretsiz, yerel) | Hazır |
| 8 | Zamanlama | Otel PC botu (zaten 7/24) ya da GitHub Actions cron | Hazır |
| 9 | Site ödemesi | Sanal POS (PayTR/iyzico) — başvuru ücretsiz, işlem başı komisyon | Sahibi başvurur |
| 10 | E-fatura | Luca Excel toplu yükleme (hazır), kontör ücretli | Sahibi kontör alır, "kes" der |

## Ajanlar (`.claude/agents/`)
`ota-ops` (takvim), `finance-kasa` (kasa/fatura), `social-content` (story/reels), `ads-manager` (reklam; para harcayan değişiklik = sahibin "tamam"ı), `seo-site` (site/SEO).

## Kurallar
- Para harcayan hiçbir şey otomatik değil (reklam bütçesi, kontör, satın alma).
- Şifre, kart numarası, API anahtarı Claude tarafından yazılmaz; sahibi `.env.local`'e yapıştırır.
- Tüm misafirlere fatura kesilir; vergiden kaçırma düzeni kurulmaz.
