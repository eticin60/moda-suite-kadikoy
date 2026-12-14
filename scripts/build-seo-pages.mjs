// SEO statik sayfa üreticisi — `npm run build` sonrası dist/ içine gerçek HTML sayfalar yazar.
// Amaç: Google'ın "kadıköy otel", "moda otel", "kadıköy günlük kiralık daire" gibi aramalarda
// ayrı ayrı listeleyebileceği, hızlı açılan, gerçek içerikli sayfalar (tek sayfalık React sitesine ek).
// Oda verisi src/data/suites.js'ten gelir (ana siteyle aynı kaynak).
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUITES_DATA } from '../src/data/suites.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = 'https://www.modasuitehotel.com';
const TODAY = new Date().toISOString().slice(0, 10);

const H = {
  name: 'Moda Suite Hotel & Arka Bahçe',
  legal: 'Moda Pansiyon — Gulex Turizm Otelcilik Ltd. Şti.',
  street: 'Caferağa Mah., Rıza Paşa Sok. No:33',
  district: 'Moda, Kadıköy',
  postal: '34710',
  city: 'İstanbul',
  phone: '+90 544 715 82 00',
  phoneHref: 'tel:+905447158200',
  wa: '905350209063',
  waPretty: '+90 535 020 90 63',
  mail: 'rezervasyon@modasuitehotel.com',
  lat: 40.9838,
  lng: 29.0268,
  maps: 'https://share.google/1x5O0dVjI0omEJDDd',
  reviewUrl: 'https://g.page/r/CYG73DeQQ_LWEBM/review',
  rating: '4,0',
  reviews: 379,
  checkIn: '12:00',
  checkOut: '11:00',
  breakfast: '09:30–11:30',
  ig: 'https://www.instagram.com/moda.suit34/',
  tt: 'https://www.tiktok.com/@moda.suite',
  fb: 'https://www.facebook.com/modasuithotel',
};

const tl = (n) => '₺' + Number(n).toLocaleString('tr-TR');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const img = (p) => '/' + p.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
const minPrice = Math.min(...SUITES_DATA.map((s) => s.price));
const maxPrice = Math.max(...SUITES_DATA.map((s) => s.weekendPrice));
const wa = (text) => `https://wa.me/${H.wa}?text=${encodeURIComponent(text)}`;
const roomUrl = (s) => `/odalar/${s.id}/`;
const bookUrl = (s) => `/?oda=${s.roomNum}`;

// Yakın yerler — yaklaşık kuş uçuşu mesafeye göre, yuvarlanmış süreler.
const NEARBY = [
  ['Süreyya Operası & Bahariye Caddesi', '3–5 dk yürüyüş'],
  ['Kadife Sokak (Barlar Sokağı)', '5 dk yürüyüş'],
  ['Moda Sahili & Moda Parkı', '7–8 dk yürüyüş'],
  ['Nostaljik Moda Tramvayı', 'kapıya çok yakın durak'],
  ['Kadıköy Çarşısı & Boğa Heykeli', '8–10 dk yürüyüş'],
  ['Kadıköy Vapur İskelesi (Karaköy, Eminönü, Beşiktaş, Adalar)', '12–15 dk yürüyüş'],
  ['M4 Kadıköy Metro', '10–12 dk yürüyüş'],
  ['Marmaray Ayrılık Çeşmesi / Söğütlüçeşme Metrobüs', '5–8 dk araçla'],
  ['Yeldeğirmeni', '15 dk yürüyüş'],
  ['Kalamış & Fenerbahçe Parkı', '5–10 dk araçla'],
  ['Bağdat Caddesi (Caddebostan)', '10–15 dk araçla'],
  ['Acıbadem & Göztepe', '10–15 dk araçla'],
  ['Ülker Stadyumu (Fenerbahçe)', '20 dk yürüyüş / 7 dk araçla'],
  ['Sabiha Gökçen Havalimanı', '35–50 dk araçla (trafiğe göre)'],
];

const CSS = `
:root{--bg:#0b1222;--card:#121c33;--line:#22304f;--gold:#e9b949;--txt:#e8ecf5;--mut:#9fb0cf}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--txt);font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--gold)}img{max-width:100%;display:block}
.wrap{max-width:1080px;margin:0 auto;padding:0 18px}
header.top{position:sticky;top:0;z-index:5;background:rgba(11,18,34,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
header.top .wrap{display:flex;align-items:center;gap:14px;height:62px}
header.top .brand{display:flex;align-items:center;gap:10px;color:var(--txt);text-decoration:none;font-weight:700;letter-spacing:.04em}
header.top .brand img{width:38px;height:38px;border-radius:50%}
header.top nav{margin-left:auto;display:flex;gap:14px;font-size:14px;flex-wrap:wrap}
header.top nav a{color:var(--mut);text-decoration:none}header.top nav a:hover{color:var(--txt)}
.hero{position:relative;min-height:360px;display:flex;align-items:flex-end;overflow:hidden}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;filter:brightness(.55)}
.hero .wrap{position:relative;padding-bottom:34px;padding-top:80px}
.crumb{font-size:13px;color:var(--mut);margin:0 0 8px}.crumb a{color:var(--mut)}
h1{font-size:clamp(28px,4.6vw,44px);line-height:1.15;margin:0 0 12px}
h2{font-size:26px;margin:44px 0 14px}h3{font-size:19px;margin:0 0 6px}
.lead{font-size:18px;color:#d5dcec;max-width:760px}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
.btn{display:inline-block;padding:12px 18px;border-radius:999px;font-weight:700;text-decoration:none}
.btn.gold{background:var(--gold);color:#111}.btn.wa{background:#1fae5b;color:#fff}.btn.line{border:1px solid var(--line);color:var(--txt)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden}
.card img{aspect-ratio:4/3;object-fit:cover;width:100%}
.card .b{padding:14px 16px 18px}.card .m{color:var(--mut);font-size:14px}
.price{color:var(--gold);font-weight:800}
.facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;padding:0;list-style:none}
.facts li{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 14px;font-size:15px}
ul.feat{columns:2;gap:24px;padding-left:18px}@media(max-width:640px){ul.feat{columns:1}}
table{width:100%;border-collapse:collapse;font-size:15px}td{padding:9px 6px;border-bottom:1px solid var(--line)}td:last-child{color:var(--mut);text-align:right}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.gal img{aspect-ratio:4/3;object-fit:cover;border-radius:12px;width:100%}
details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:8px 0}
summary{cursor:pointer;font-weight:700}
footer{margin-top:60px;border-top:1px solid var(--line);padding:28px 0 90px;color:var(--mut);font-size:14px}
footer .cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:18px}
.float{position:fixed;right:14px;bottom:14px;z-index:9;display:flex;gap:8px}
.float a{padding:12px 16px;border-radius:999px;font-weight:700;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.4)}
`;

const NAV = {
  tr: [['/odalar/', 'Odalar'], ['/galeri/', 'Galeri'], ['/kadikoy-otel/', 'Kadıköy Otel'], ['/kadikoy-semtleri-ve-ulasim/', 'Konum'], ['/', 'Rezervasyon']],
  en: [['/en/#rooms', 'Rooms'], ['/galeri/', 'Gallery'], ['/', 'Book']],
  ru: [['/ru/#rooms', 'Номера'], ['/galeri/', 'Галерея'], ['/', 'Бронирование']],
  de: [['/de/#rooms', 'Zimmer'], ['/galeri/', 'Galerie'], ['/', 'Buchen']],
};
const LANG_SWITCH = [['/', 'TR'], ['/en/', 'EN'], ['/ru/', 'RU'], ['/de/', 'DE']];

const hotelLd = () => ({
  '@context': 'https://schema.org',
  '@type': ['Hotel', 'LodgingBusiness'],
  '@id': `${SITE}/#hotel`,
  name: H.name,
  alternateName: ['Moda Suite', 'Kadıköy Moda Suite', 'Moda Suit Otel', 'Moda Pansiyon'],
  url: `${SITE}/`,
  telephone: H.phone,
  email: H.mail,
  image: [`${SITE}/og-preview.jpg`, `${SITE}${img(SUITES_DATA[8].cover)}`],
  logo: `${SITE}/assets/main-logo.png`,
  priceRange: `${tl(minPrice)} – ${tl(maxPrice)}`,
  numberOfRooms: SUITES_DATA.length,
  checkinTime: H.checkIn,
  checkoutTime: H.checkOut,
  address: { '@type': 'PostalAddress', streetAddress: H.street, addressLocality: 'Kadıköy', addressRegion: 'İstanbul', postalCode: H.postal, addressCountry: 'TR' },
  geo: { '@type': 'GeoCoordinates', latitude: H.lat, longitude: H.lng },
  hasMap: H.maps,
  sameAs: [H.ig, H.tt, H.fb],
  amenityFeature: ['Ücretsiz Wi-Fi', 'Klima', 'Kahvaltı (Arka Bahçe)', 'Mutfaklı süitler', 'Jakuzili teras süit', '7/24 resepsiyon'].map((n) => ({ '@type': 'LocationFeatureSpecification', name: n, value: true })),
  aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.0, reviewCount: H.reviews, bestRating: 5 },
});

function layout({ path, lang = 'tr', title, desc, h1, crumbs = [], heroImg, lead, body, ld = [], alternates, noindex = false }) {
  const canon = SITE + path;
  const alt = alternates
    ? alternates.map(([hl, p]) => `<link rel="alternate" hreflang="${hl}" href="${SITE}${p}">`).join('\n')
    : '';
  const crumbLd = crumbs.length
    ? [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['/', 'Moda Suite Hotel'], ...crumbs, [path, h1]].map(([p, n], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + p })) }]
    : [];
  const lds = [...ld, ...crumbLd].map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const nav = (NAV[lang] || NAV.tr).map(([h, t]) => `<a href="${h}">${t}</a>`).join('');
  const langs = LANG_SWITCH.map(([h, t]) => `<a href="${h}" hreflang="${t.toLowerCase()}">${t}</a>`).join(' · ');
  const waText = { tr: 'Merhaba, rezervasyon için bilgi almak istiyorum.', en: 'Hello, I would like to book a room.', ru: 'Здравствуйте, хочу забронировать номер.', de: 'Hallo, ich möchte ein Zimmer buchen.' }[lang];
  const waLbl = { tr: 'WhatsApp', en: 'WhatsApp', ru: 'WhatsApp', de: 'WhatsApp' }[lang];
  const bookLbl = { tr: 'Rezervasyon', en: 'Book now', ru: 'Забронировать', de: 'Jetzt buchen' }[lang];
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canon}">
${alt}
<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large'}">
<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(H.name)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canon}"><meta property="og:image" content="${SITE}${heroImg ? img(heroImg) : '/og-preview.jpg'}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0b1222">
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}var __c=false;try{__c=localStorage.getItem('modasuite_cookie_consent_v1')==='all'}catch(e){}gtag('consent','default',{ad_storage:__c?'granted':'denied',ad_user_data:__c?'granted':'denied',ad_personalization:__c?'granted':'denied',analytics_storage:__c?'granted':'denied',wait_for_update:500});gtag('js',new Date());gtag('config','AW-18606224749');
document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var h = a.getAttribute('href') || '';
        var to = null;
        if (/^tel:/i.test(h)) to = 'AW-18606224749/HusFCM71vModEO3qkahF';
        else if (/wa\\.me\\/\\d|api\\.whatsapp\\.com\\/send\\?phone=|whatsapp:\\/\\/send\\?phone=/i.test(h)) to = 'AW-18606224749/nuC6CMv1vModEO3qkahF';
        if (to) gtag('event', 'conversion', { send_to: to, value: 1.0, currency: 'TRY' });
        if (to) {
          // Yönetim paneli sayacı: kimliksiz (ziyaretçi/oturum/cihaz bilgisi yok)
          var src = 'Direkt';
          try {
            var q = new URLSearchParams(location.search), r = document.referrer || '';
            if (q.has('gclid') || q.has('gbraid') || q.has('wbraid')) src = 'Google Reklam';
            else if (sessionStorage.getItem('ms_src')) src = sessionStorage.getItem('ms_src');
            else if (/google\\./i.test(r)) src = 'Google';
            else if (r && r.indexOf('modasuitehotel.com') < 0) src = new URL(r).hostname.replace(/^www\\./, '');
            sessionStorage.setItem('ms_src', src);
          } catch (x) {}
          var cons = ''; try { cons = localStorage.getItem('modasuite_cookie_consent_v1') || ''; } catch (x) {}
          try {
            fetch('https://moda-suite-kadikoy.vercel.app/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
              body: JSON.stringify({ event: 'site_click', lang: document.documentElement.lang || 'tr', consent: cons || 'pending', source: src,
                meta: { type: /^tel:/i.test(h) ? 'phone' : 'whatsapp', label: (a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60), path: location.pathname } }) }).catch(function () {});
          } catch (x) {}
        }
      }, true);
      (function () { try { var q = new URLSearchParams(location.search); if (q.has('gclid') || q.has('gbraid') || q.has('wbraid')) sessionStorage.setItem('ms_src', 'Google Reklam'); } catch (x) {} })();</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=AW-18606224749"></script>
<style>${CSS.replace(/\s*\n\s*/g, '')}</style>
${lds}
</head>
<body>
<header class="top"><div class="wrap"><a class="brand" href="/"><img src="/app-icon-192.png" alt="Moda Suite logo" width="38" height="38">MODA SUITE</a><nav>${nav}</nav></div></header>
<section class="hero">${heroImg ? `<img src="${img(heroImg)}" alt="${esc(h1)}" fetchpriority="high">` : ''}<div class="wrap">
${crumbs.length ? `<p class="crumb"><a href="/">Moda Suite</a> › ${crumbs.map(([p, n]) => `<a href="${p}">${esc(n)}</a> › `).join('')}${esc(h1)}</p>` : ''}
<h1>${esc(h1)}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}
<div class="cta"><a class="btn gold" href="/">${bookLbl}</a><a class="btn wa" href="${wa(waText)}" rel="nofollow">${waLbl} ${H.waPretty}</a><a class="btn line" href="${H.phoneHref}">☎ ${H.phone}</a></div>
</div></section>
<main class="wrap">${body}</main>
<footer><div class="wrap"><div class="cols">
<div><strong>${esc(H.name)}</strong><br>${esc(H.street)}<br>${esc(H.district)}, ${H.postal} ${H.city}<br><a href="${H.maps}" rel="nofollow">Google Haritalar</a></div>
<div>☎ <a href="${H.phoneHref}">${H.phone}</a><br>WhatsApp: <a href="https://wa.me/${H.wa}" rel="nofollow">${H.waPretty}</a><br>✉ <a href="mailto:${H.mail}">${H.mail}</a></div>
<div><a href="/odalar/">Odalar</a> · <a href="/galeri/">Galeri</a> · <a href="/hakkimizda/">Hakkımızda</a><br><a href="/kadikoy-otel/">Kadıköy otel</a> · <a href="/moda-otel/">Moda otel</a> · <a href="/kadikoy-gunluk-kiralik-daire/">Günlük kiralık daire</a><br><a href="/kadikoy-jakuzili-otel/">Jakuzili süit</a> · <a href="/kadikoy-pansiyon/">Pansiyon</a> · <a href="/kadikoy-semtleri-ve-ulasim/">Konum & semtler</a></div>
<div>${langs}<br><a href="${H.ig}" rel="nofollow">Instagram</a> · <a href="${H.tt}" rel="nofollow">TikTok</a> · <a href="${H.fb}" rel="nofollow">Facebook</a><br><a href="/kvkk-aydinlatma-metni.html">KVKK</a> · ${esc(H.legal)}</div>
</div></div></footer>
<div class="float"><a class="btn wa" href="${wa(waText)}" rel="nofollow">💬 ${waLbl}</a></div>
</body></html>`;
}

const roomCard = (s, lang = 'tr', nameOverride) => `<article class="card"><a href="${roomUrl(s)}"><img src="${img(s.cover)}" alt="${esc(s.name)} — Moda Suite Kadıköy" loading="lazy" width="600" height="450"></a><div class="b">
<h3><a href="${roomUrl(s)}">${esc(nameOverride || s.name)}</a></h3>
<p class="m">${esc(s.area)} · ${esc(LANG_CAP[lang](s))}</p>
<p><span class="price">${tl(s.price)}</span> <span class="m">${{ tr: '/ gece’den başlayan', en: '/ night from', ru: '/ ночь, от', de: '/ Nacht ab' }[lang]}</span></p>
</div></article>`;

const LANG_CAP = {
  tr: (s) => s.capacity,
  en: (s) => `up to ${capNum(s)} guests`,
  ru: (s) => `до ${capNum(s)} гостей`,
  de: (s) => `bis ${capNum(s)} Gäste`,
};
function capNum(s) { const m = String(s.capacity).match(/(\d)(?!.*\d)/); return m ? m[1] : '2'; }

const nearbyTable = () => `<table>${NEARBY.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table><p class="m" style="color:var(--mut);font-size:13px">Süreler yaklaşıktır; trafiğe ve yürüyüş hızına göre değişir.</p>`;

const facts = () => `<ul class="facts">
<li>📍 ${esc(H.street)}, ${esc(H.district)}</li><li>🛏 ${SUITES_DATA.length} süit · 1+1, 2+1, bahçe, jakuzili teras</li>
<li>💰 ${tl(minPrice)} – ${tl(maxPrice)} / gece</li><li>⭐ Google ${H.rating} · ${H.reviews} yorum</li>
<li>🕛 Giriş ${H.checkIn} · Çıkış ${H.checkOut}</li><li>☕ Kahvaltı ${H.breakfast} (Arka Bahçe)</li>
<li>📶 Fiber Wi-Fi · Smart TV · Klima</li><li>💬 7/24 WhatsApp destek</li></ul>`;

const faqBlock = (items) => ({
  html: `<h2>Sık sorulan sorular</h2>${items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}`,
  ld: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) },
});

const BASE_FAQ = [
  ['Moda Suite Hotel nerede?', `${H.street}, ${H.district} adresindeyiz — Moda’nın kalbinde, Bahariye ve Kadife Sokak’a birkaç dakika, Kadıköy iskelesine yürüme mesafesinde.`],
  ['Giriş ve çıkış saatleri nedir?', `Giriş ${H.checkIn}, çıkış ${H.checkOut}. Erken giriş / geç çıkış müsaitliğe göre WhatsApp’tan ayarlanır.`],
  ['Kahvaltı var mı?', `Evet. Otelin içindeki Arka Bahçe’de her gün ${H.breakfast} arası kahvaltı servisi vardır (oda fiyatına dahil değilse ayrıca ücretlendirilir).`],
  ['Doğrudan rezervasyon nasıl yapılır?', `Sitemizden tarih seçerek ya da WhatsApp (${H.waPretty}) / telefon (${H.phone}) üzerinden doğrudan rezervasyon yapabilirsiniz. Doğrudan rezervasyonda platform komisyonu yoktur.`],
  ['Mutfaklı oda / daire var mı?', 'Evet. Oda 5, 6, 7 ve 8 mutfaklı 1+1 ve 2+1 süitlerdir; günlük ve uzun süreli konaklamaya uygundur.'],
];

const pages = [];
const add = (p, html) => pages.push([p, html]);

// ---------- Odalar listesi ----------
{
  const body = `<h2>Tüm süitler</h2><p>Moda Suite’te ${SUITES_DATA.length} süit var: bahçeye açılan odalar, mutfaklı 1+1 ve 2+1 daireler, üst kat deluxe oda ve jakuzili teraslı süit. Fiyatlar tarihe göre değişir; güncel fiyat ve müsaitlik için oda sayfasından rezervasyona geçebilirsiniz.</p>
<div class="grid">${SUITES_DATA.map((s) => roomCard(s)).join('')}</div>${facts()}`;
  add('/odalar/', layout({ path: '/odalar/', title: 'Odalar & Süitler | Moda Suite Hotel Kadıköy', desc: `Kadıköy Moda’da ${SUITES_DATA.length} butik süit: bahçeli oda, mutfaklı 1+1 ve 2+1 daire, jakuzili teras süit. ${tl(minPrice)}’den başlayan fiyatlarla doğrudan rezervasyon.`, h1: 'Odalar & Süitler', crumbs: [], heroImg: SUITES_DATA[8].gallery[0] || SUITES_DATA[8].cover, lead: 'Ailenize, iş seyahatinize ya da kaçamağınıza uygun süiti seçin.', body, ld: [hotelLd()] }));
}

// ---------- Her oda ----------
for (const s of SUITES_DATA) {
  const others = SUITES_DATA.filter((x) => x.id !== s.id).slice(0, 3);
  const pics = [s.cover, ...s.gallery];
  const body = `<h2>${esc(s.tagline)}</h2><p>${esc(s.spatialNote)}</p>
<ul class="facts"><li>📐 ${esc(s.area)}</li><li>👥 ${esc(s.capacity)}</li><li>🛏 ${esc(s.beds)}</li><li>💰 Hafta içi ${tl(s.price)} · hafta sonu ${tl(s.weekendPrice)} / gece</li></ul>
<div class="cta"><a class="btn gold" href="${bookUrl(s)}">Bu odayı rezerve et</a><a class="btn wa" href="${wa(`Merhaba, ${s.name} için müsaitlik sormak istiyorum.`)}" rel="nofollow">WhatsApp’tan sor</a></div>
<h2>Fotoğraflar</h2><div class="gal">${pics.map((p, i) => `<img src="${img(p)}" alt="${esc(s.name)} fotoğraf ${i + 1}" loading="${i < 2 ? 'eager' : 'lazy'}" width="460" height="345">`).join('')}</div>
<h2>Odada neler var?</h2><ul class="feat">${s.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
<h2>Konum</h2>${nearbyTable()}
<h2>Diğer süitler</h2><div class="grid">${others.map((o) => roomCard(o)).join('')}</div>`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'HotelRoom', name: s.name, description: s.spatialNote,
    image: pics.slice(0, 4).map((p) => SITE + img(p)), floorSize: { '@type': 'QuantitativeValue', value: parseInt(s.area), unitCode: 'MTK' },
    occupancy: { '@type': 'QuantitativeValue', maxValue: Number(capNum(s)) }, bed: s.beds, containedInPlace: { '@id': `${SITE}/#hotel` },
    offers: { '@type': 'Offer', price: s.price, priceCurrency: 'TRY', url: SITE + bookUrl(s), availability: 'https://schema.org/InStock' },
  };
  add(roomUrl(s), layout({ path: roomUrl(s), title: `${s.name} | Kadıköy Moda Suite Hotel`, desc: `${s.name}: ${s.tagline}. ${s.area}, ${s.capacity}. ${tl(s.price)}’den başlayan fiyat. Kadıköy Moda, Caferağa — doğrudan rezervasyon.`, h1: s.name, crumbs: [['/odalar/', 'Odalar']], heroImg: s.cover, lead: esc(s.tagline), body, ld: [ld, hotelLd()] }));
}

// ---------- Konu sayfaları (TR) ----------
const byIds = (...n) => n.map((x) => SUITES_DATA.find((s) => s.roomNum === String(x))).filter(Boolean);
const TOPICS = [
  {
    path: '/kadikoy-otel/', kw: 'Kadıköy otel',
    title: `Kadıköy Otel — Moda’da Butik Süitler | ${tl(minPrice)}’den | Moda Suite Hotel`,
    desc: `Kadıköy’de otel mi arıyorsunuz? Moda’nın kalbinde ${SUITES_DATA.length} butik süit, Arka Bahçe kahvaltısı, iskele ve Bahariye’ye yürüme mesafesi. Google’da ${H.rating}★ (${H.reviews} yorum). Doğrudan rezervasyon.`,
    h1: 'Kadıköy’de Otel: Moda Suite Hotel', hero: 'assets/hotel/10-numara/teras.jpg',
    lead: 'Kadıköy’ün en yaşanası semti Moda’da, kafelere, sahile ve vapura yürüme mesafesinde butik süitler.',
    intro: `<p>Kadıköy’de konaklamak; vapurla Avrupa yakasına 20 dakikada geçmek, akşam Kadife Sokak’ta, sabah Moda sahilinde olmak demek. Moda Suite Hotel, Caferağa Mahallesi Rıza Paşa Sokak’ta, Süreyya Operası’na ve Bahariye Caddesi’ne birkaç dakika uzaklıkta. Klasik otel odası yerine geniş süitler sunuyoruz: çiftler için butik odalar, aileler için 2+1 daireler, özel günler için jakuzili teras süit.</p>
<p>Otelin içindeki <strong>Arka Bahçe</strong>’de her sabah ${H.breakfast} arası kahvaltı servisi var. Resepsiyonumuz ve WhatsApp hattımız 7/24 açık.</p>`,
    rooms: SUITES_DATA,
    faq: [['Kadıköy’de nerede kalınır?', 'Moda, Kadıköy’ün hem sakin hem merkezi bölgesidir: sahil, kafeler, barlar ve iskele yürüme mesafesindedir. Moda Suite Hotel tam bu bölgededir.'], ...BASE_FAQ],
  },
  {
    path: '/moda-otel/', kw: 'Moda otel',
    title: 'Moda Otel — Kadıköy Moda’da Butik Otel & Süitler | Moda Suite',
    desc: 'Kadıköy Moda’da butik otel: Moda sahiline, Kadife Sokak’a ve Bahariye’ye yürüme mesafesinde süitler, Arka Bahçe kahvaltısı. Doğrudan rezervasyon, WhatsApp 7/24.',
    h1: 'Moda’da Otel: Semtin Kalbinde Butik Süitler', hero: 'assets/street-sunset-tall.webp',
    lead: 'Tarihi Moda sokaklarında, tramvay hattının yanında, sahile birkaç dakika.',
    intro: `<p>Moda; Kadıköy’ün sahil kenarındaki, kafeleri, sahafları, dondurmacıları ve gün batımıyla bilinen semti. Moda Suite Hotel, tarihi bir binada, Moda’nın en canlı sokaklarına yürüme mesafesinde. Moda Parkı ve sahil yürüyüş yolu, Moda Caddesi’ndeki kafeler, Kadife Sokak’taki barlar ve Süreyya Operası’ndaki gösteriler kapınızın önünde.</p>
<p>Odalarımız standart otel odasından büyük: çoğu ayrı salonlu, bir kısmı mutfaklı. Uzun konaklamalar ve aileler için idealdir.</p>`,
    rooms: SUITES_DATA,
    faq: [['Moda’da otel fiyatları ne kadar?', `Moda Suite’te süit fiyatları gecelik ${tl(minPrice)}’den başlar; tarih, kişi sayısı ve odaya göre değişir.`], ...BASE_FAQ],
  },
  {
    path: '/kadikoy-gunluk-kiralik-daire/', kw: 'Kadıköy günlük kiralık daire',
    title: 'Kadıköy Günlük Kiralık Daire — Mutfaklı 1+1 & 2+1 | Moda Suite',
    desc: 'Kadıköy Moda’da günlük kiralık daire: mutfaklı 1+1 ve 2+1 süitler, otel hizmeti, temizlik, 7/24 destek. Günlük, haftalık ve uzun süreli konaklama.',
    h1: 'Kadıköy’de Günlük Kiralık Daire (Otel Güvencesiyle)', hero: 'assets/hotel/6-numara/oturma-odasi3.jpg',
    lead: 'Ev konforu + otel hizmeti: mutfaklı, salonlu daireler; temizlik, resepsiyon ve kahvaltı seçeneğiyle.',
    intro: `<p>Günlük kiralık daire arayanların en çok yaşadığı sorunlar belli: anahtar teslimi, temizlik, fotoğraftakinden farklı çıkan ev. Moda Suite’teki mutfaklı süitler <strong>lisanslı bir konaklama tesisinin</strong> parçası; giriş resepsiyondan yapılır, temizlik ekibi ve 7/24 WhatsApp desteği vardır.</p>
<p>Oda 5, 7 ve 8 mutfaklı 1+1, Oda 6 ise iki yatak odalı 2+1 dairedir. Hepsinde ankastre mutfak, buzdolabı, fiber Wi-Fi ve Smart TV bulunur. Haftalık ve aylık konaklamalar için WhatsApp’tan özel fiyat isteyebilirsiniz.</p>`,
    rooms: byIds(5, 6, 7, 8, 10),
    faq: [['Haftalık / aylık kiralama yapıyor musunuz?', 'Evet. Uzun süreli konaklamalar için WhatsApp’tan tarihlerinizi yazın, size özel fiyat iletelim.'], ['Dairelerde mutfak eşyası var mı?', 'Evet: ocak, buzdolabı, kettle, tabak-çatal-bıçak ve temel mutfak gereçleri bulunur.'], ...BASE_FAQ],
  },
  {
    path: '/kadikoy-suit-otel/', kw: 'Kadıköy suit otel',
    title: 'Kadıköy Suit Otel & Apart Otel — 1+1, 2+1 Süitler | Moda Suite',
    desc: 'Kadıköy’de suit otel / apart otel: salonlu 1+1 ve 2+1 süitler, mutfaklı daireler, jakuzili teras süit. Moda’nın merkezinde, doğrudan rezervasyon.',
    h1: 'Kadıköy Suit Otel & Apart Otel', hero: 'assets/hotel/8-numara/oturma-odasi.avif',
    lead: 'Ayrı salonlu, geniş, mutfaklı süitler — klasik otel odasından fazlası.',
    intro: `<p>Suit otel, yatak odasıyla oturma alanı ayrı olan, daha geniş konaklama demektir. Moda Suite’teki süitlerin büyük kısmı 40–68 m² arasındadır; 1+1 süitlerde ayrı salon, 2+1 süitlerde iki ayrı yatak odası vardır. Apart otel konforunu arayanlar için mutfaklı süitlerimiz uygundur.</p>`,
    rooms: byIds(2, 5, 6, 7, 8, 10),
    faq: BASE_FAQ,
  },
  {
    path: '/kadikoy-jakuzili-otel/', kw: 'Kadıköy jakuzili otel',
    title: 'Kadıköy Jakuzili Otel — Teraslı 2+1 Kral Süit | Moda Suite',
    desc: 'Kadıköy Moda’da jakuzili oda: özel teraslı, jakuzili banyolu 2+1 süit (68 m²). Yıldönümü, evlilik teklifi ve özel günler için. Doğrudan rezervasyon.',
    h1: 'Kadıköy’de Jakuzili & Teraslı Süit', hero: 'assets/hotel/10-numara/jakuzi-banyo.jpg',
    lead: 'Özel teras, jakuzili banyo ve iki yatak odası — Moda’nın çatısında.',
    intro: `<p>Oda 10, Moda Suite’in en özel süiti: 68 m², özel açık teras, jakuzili banyo, iki ayrı yatak odası ve geniş salon. Yıldönümleri, doğum günleri, evlilik teklifleri ya da kalabalık aile konaklamaları için idealdir. Özel gün süslemesi için WhatsApp’tan bize yazabilirsiniz.</p>`,
    rooms: byIds(10, 9, 6),
    faq: [['Jakuzi odanın içinde mi?', 'Jakuzi, Oda 10’un kendi banyosundadır; yalnızca o süitin misafirleri kullanır.'], ...BASE_FAQ],
  },
  {
    path: '/kadikoy-pansiyon/', kw: 'Kadıköy pansiyon',
    title: 'Kadıköy Pansiyon — Lisanslı, Kahvaltılı, Moda’da | Moda Suite',
    desc: 'Kadıköy’de pansiyon arayanlara: Kültür ve Turizm Bakanlığı belgeli, Moda’da kahvaltılı butik konaklama. Uygun fiyat, temiz odalar, 7/24 destek.',
    h1: 'Kadıköy’de Belgeli Pansiyon & Butik Konaklama', hero: 'assets/hotel/3-numara/oda1.avif',
    lead: 'Turizm İşletmesi Belgeli (Moda Pansiyon) — samimi, temiz, merkezi.',
    intro: `<p>Moda Suite Hotel, Kültür ve Turizm Bakanlığı Turizm İşletmesi Belgesi’ne sahip <strong>Moda Pansiyon</strong> olarak faaliyet gösterir. Pansiyonun samimiyetini otel düzeniyle birleştiriyoruz: resepsiyon, günlük temizlik, Arka Bahçe kahvaltısı ve 7/24 WhatsApp desteği.</p>`,
    rooms: byIds(3, 4, 9, 2),
    faq: BASE_FAQ,
  },
];

for (const t of TOPICS) {
  const fq = faqBlock(t.faq);
  const body = `${t.intro}${facts()}<h2>Odalar</h2><div class="grid">${t.rooms.map((s) => roomCard(s)).join('')}</div>
<h2>Konum ve ulaşım</h2>${nearbyTable()}${fq.html}
<h2>Misafir yorumları</h2><p>Google’da ${H.reviews} yorumda ${H.rating}★ puanımız var. Konakladıysanız <a href="${H.reviewUrl}" rel="nofollow">yorumunuzu buradan</a> paylaşabilirsiniz.</p>`;
  add(t.path, layout({ path: t.path, title: t.title, desc: t.desc, h1: t.h1, crumbs: [], heroImg: t.hero, lead: t.lead, body, ld: [hotelLd(), fq.ld], alternates: null }));
}

// ---------- Semtler & ulaşım ----------
{
  const SEMT = [
    ['Moda', 'Otelin bulunduğu semt. Sahil, Moda Parkı, kafeler, dondurmacılar, gün batımı.'],
    ['Caferağa', 'Moda’yı da içine alan mahalle; Kadife Sokak (Barlar Sokağı), Bahariye’nin bir kısmı ve Süreyya Operası burada.'],
    ['Bahariye & Osmanağa', 'Kadıköy’ün alışveriş ve kültür aksı; sinemalar, kitapçılar, Süreyya Operası. Yürüyerek birkaç dakika.'],
    ['Kadıköy Çarşı & Rıhtım', 'Balıkçılar çarşısı, Boğa heykeli, vapur iskelesi. Yürüyerek 10–15 dakika.'],
    ['Yeldeğirmeni (Rasimpaşa)', 'Duvar resimleri, üçüncü dalga kahveciler, butik dükkanlar. Yürüyerek ~15 dakika.'],
    ['Fenerbahçe & Kalamış', 'Marina, Fenerbahçe Parkı, sahil yürüyüşü. Araçla 5–10 dakika.'],
    ['Feneryolu, Göztepe, Caddebostan (Bağdat Caddesi)', 'Alışveriş ve restoranlar. Araçla 10–15 dakika.'],
    ['Acıbadem, Koşuyolu, Hasanpaşa', 'Hastaneler ve iş merkezleri; hastane ziyaretleri ve iş seyahatleri için Moda’da konaklamak pratik. Araçla 10–15 dakika.'],
    ['Fikirtepe, Eğitim, Dumlupınar, Sahrayıcedit, Erenköy, Suadiye, Bostancı, Kozyatağı, 19 Mayıs, Merdivenköy, Zühtüpaşa, Rasimpaşa, Feneryolu, Hasanpaşa', 'Kadıköy’ün diğer mahalleleri — hepsine Moda’dan metro, minibüs, otobüs ya da taksiyle kolayca ulaşılır.'],
  ];
  const body = `<p>Moda Suite Hotel, Kadıköy ilçesinin Caferağa Mahallesi’nde, Moda’dadır. Kadıköy’ün hangi semtine gelirseniz gelin — iş, hastane ziyareti, maç, konser ya da tatil — Moda’dan ulaşım kolaydır.</p>
<h2>Kadıköy semtleri ve oteller arası mesafe</h2>${SEMT.map(([a, b]) => `<h3>${esc(a)}</h3><p>${esc(b)}</p>`).join('')}
<h2>Önemli noktalara uzaklık</h2>${nearbyTable()}
<h2>Havalimanından nasıl gelinir?</h2><p><strong>Sabiha Gökçen (SAW):</strong> Taksiyle 35–50 dk; ya da Havabüs ile Kadıköy’e. <strong>İstanbul Havalimanı (IST):</strong> Taksiyle 60–90 dk; ya da Havaist ile Kadıköy’e. Resepsiyonumuz taksi ve transfer için yardımcı olur.</p>
<h2>Odalar</h2><div class="grid">${SUITES_DATA.slice(0, 6).map((s) => roomCard(s)).join('')}</div>`;
  add('/kadikoy-semtleri-ve-ulasim/', layout({ path: '/kadikoy-semtleri-ve-ulasim/', title: 'Kadıköy Semtleri & Ulaşım Rehberi — Moda’dan Her Yere | Moda Suite Hotel', desc: 'Kadıköy’ün semtleri (Moda, Caferağa, Bahariye, Yeldeğirmeni, Fenerbahçe, Göztepe, Acıbadem…) ve Moda Suite Hotel’den ulaşım süreleri; havalimanı transferi.', h1: 'Kadıköy Semtleri & Ulaşım', heroImg: 'assets/manzara1.webp', lead: 'Kadıköy’de nereye gidecekseniz, Moda’dan ulaşmak kolay.', body, ld: [hotelLd()] }));
}

// ---------- Galeri (eski /galeri adresi) ----------
{
  const all = SUITES_DATA.flatMap((s) => [s.cover, ...s.gallery].map((p) => [p, s]));
  const body = `<p>Odalarımızdan ve Arka Bahçe’den fotoğraflar. Bir fotoğrafa tıklayarak o odanın sayfasına gidebilirsiniz.</p>
<div class="gal">${all.map(([p, s], i) => `<a href="${roomUrl(s)}"><img src="${img(p)}" alt="${esc(s.name)} — fotoğraf" loading="${i < 6 ? 'eager' : 'lazy'}" width="460" height="345"></a>`).join('')}</div>`;
  add('/galeri/', layout({ path: '/galeri/', title: 'Galeri — Moda Suite Hotel Kadıköy Fotoğrafları', desc: 'Moda Suite Hotel & Arka Bahçe fotoğraf galerisi: süitler, jakuzili teras, mutfaklı daireler, bahçe ve Moda manzaraları.', h1: 'Fotoğraf Galerisi', heroImg: 'assets/hotel/10-numara/teras.jpg', body, ld: [hotelLd()] }));
}

// ---------- Hakkımızda (eski /hakkımızda-1) ----------
{
  const fq = faqBlock(BASE_FAQ);
  const body = `<p>Moda Suite Hotel & Arka Bahçe, Kadıköy Moda’da tarihi bir binada hizmet veren butik bir konaklama tesisidir. Resmi olarak <strong>Moda Pansiyon</strong> adıyla, Kültür ve Turizm Bakanlığı Turizm İşletmesi Belgesi ile faaliyet gösterir; işletmeci Gulex Turizm Otelcilik Ltd. Şti.’dir.</p>
<p>${SUITES_DATA.length} süitimiz, otelin içindeki Arka Bahçe kafe-restoranı ve 7/24 resepsiyonumuzla misafirlerimize Moda’da ev rahatlığında bir konaklama sunuyoruz.</p>${facts()}${fq.html}`;
  add('/hakkimizda/', layout({ path: '/hakkimizda/', title: 'Hakkımızda — Moda Suite Hotel & Arka Bahçe, Kadıköy', desc: 'Moda Suite Hotel & Arka Bahçe: Kadıköy Moda’da tarihi binada butik süitler, Arka Bahçe kafe-restoran, 7/24 resepsiyon. Turizm İşletmesi Belgeli Moda Pansiyon.', h1: 'Hakkımızda', heroImg: 'assets/street-sunset-tall.webp', body, ld: [hotelLd(), fq.ld] }));
}

// ---------- Yabancı dil sayfaları ----------
const ROOM_NAMES = {
  en: { 2: 'Garden Suite with Private Outdoor Seating', 3: 'Moda Boutique Room', 4: 'Street-View Boutique Room', 5: '1-Bedroom Deluxe Suite with Kitchen', 6: '2-Bedroom Family Suite with Kitchen', 7: '1-Bedroom View Suite with Kitchen', 8: '1-Bedroom Corner Deluxe Suite', 9: 'Top-Floor Deluxe Room (King Bed)', 10: '2-Bedroom Rooftop Suite with Terrace & Jacuzzi' },
  ru: { 2: 'Люкс с садом и террасой', 3: 'Бутик-номер Moda', 4: 'Бутик-номер с видом на улицу', 5: 'Люкс с 1 спальней и кухней', 6: 'Семейный люкс с 2 спальнями и кухней', 7: 'Люкс с 1 спальней, кухней и видом', 8: 'Угловой люкс-делюкс с 1 спальней', 9: 'Делюкс на верхнем этаже (King)', 10: 'Пентхаус: 2 спальни, терраса и джакузи' },
  de: { 2: 'Garten-Suite mit eigenem Außenbereich', 3: 'Moda Boutique-Zimmer', 4: 'Boutique-Zimmer mit Straßenblick', 5: 'Suite mit 1 Schlafzimmer & Küche', 6: 'Familien-Suite mit 2 Schlafzimmern & Küche', 7: 'Aussichts-Suite mit 1 Schlafzimmer & Küche', 8: 'Eck-Deluxe-Suite mit 1 Schlafzimmer', 9: 'Deluxe-Zimmer im obersten Stock (King)', 10: 'Dach-Suite mit 2 Schlafzimmern, Terrasse & Whirlpool' },
};
const FOREIGN = {
  en: {
    title: `Hotel in Kadıköy, Istanbul — Boutique Suites in Moda | Moda Suite Hotel`,
    desc: `Boutique hotel in Moda, Kadıköy (Istanbul, Asian side): ${SUITES_DATA.length} suites incl. kitchen apartments and a rooftop Jacuzzi suite, garden breakfast, walk to the ferry, Bahariye and Kadife Street. Book direct.`,
    h1: 'Boutique Hotel in Moda, Kadıköy — Istanbul', lead: 'Spacious suites in Istanbul’s most charming neighbourhood, a short walk from the sea, cafés and the ferry to the old city.',
    intro: `<p>Moda Suite Hotel is located at ${esc(H.street)}, in Moda — the seaside heart of Kadıköy on Istanbul’s Asian side. Take the ferry from Kadıköy pier to Karaköy, Eminönü or Beşiktaş in about 20 minutes, then come back to quiet streets full of cafés, bars and sunsets.</p>
<p>Instead of standard rooms we offer suites: boutique rooms for couples, 1- and 2-bedroom apartments with kitchens for families and long stays, and a rooftop suite with a private terrace and Jacuzzi. Breakfast is served daily ${H.breakfast} in our courtyard café, <em>Arka Bahçe</em>. Reception and WhatsApp support 24/7. Check-in ${H.checkIn}, check-out ${H.checkOut}.</p>`,
    near: [['Bahariye Avenue & Süreyya Opera', '3–5 min walk'], ['Kadife Street (bars)', '5 min walk'], ['Moda seaside & park', '7–8 min walk'], ['Kadıköy ferry pier', '12–15 min walk'], ['M4 metro Kadıköy', '10–12 min walk'], ['Sabiha Gökçen Airport (SAW)', '35–50 min by car'], ['Istanbul Airport (IST)', '60–90 min by car']],
    rooms: 'Rooms & suites', loc: 'Location', faqT: 'FAQ',
    faq: [['Where is Moda Suite Hotel?', `${H.street}, Moda, Kadıköy, ${H.postal} Istanbul, Turkey — the Asian side, near the ferry to the historic peninsula.`], ['Do you have rooms with a kitchen?', 'Yes — suites 5, 6, 7 and 8 have fully equipped kitchens; ideal for families and long stays.'], ['How do I book directly?', `Use the booking form on our website or message us on WhatsApp (${H.waPretty}). Direct bookings have no platform fees.`]],
  },
  ru: {
    title: 'Отель в Кадыкёе, Стамбул — бутик-люксы в районе Мода | Moda Suite Hotel',
    desc: `Бутик-отель в районе Мода, Кадыкёй (азиатская сторона Стамбула): ${SUITES_DATA.length} номеров-люкс, апартаменты с кухней, люкс с террасой и джакузи, завтрак в саду. Бронирование напрямую.`,
    h1: 'Бутик-отель в районе Мода, Кадыкёй — Стамбул', lead: 'Просторные люксы в самом уютном районе Стамбула: море, кафе и паром в старый город рядом.',
    intro: `<p>Moda Suite Hotel находится по адресу ${esc(H.street)}, в районе Мода — у моря, в сердце Кадыкёя на азиатской стороне Стамбула. Паром от причала Кадыкёй доставит вас в Каракёй, Эминёню или Бешикташ примерно за 20 минут.</p>
<p>Мы предлагаем номера-люкс: уютные номера для пар, апартаменты с 1 и 2 спальнями и кухней для семей и длительного проживания, а также люкс на крыше с террасой и джакузи. Завтрак ежедневно ${H.breakfast} в нашем дворике-кафе <em>Arka Bahçe</em>. Ресепшн и WhatsApp 24/7. Заезд ${H.checkIn}, выезд ${H.checkOut}.</p>`,
    near: [['Проспект Бахарие и опера Сурейя', '3–5 мин пешком'], ['Улица Кадифе (бары)', '5 мин пешком'], ['Набережная и парк Мода', '7–8 мин пешком'], ['Паромный причал Кадыкёй', '12–15 мин пешком'], ['Метро M4 Кадыкёй', '10–12 мин пешком'], ['Аэропорт Сабиха Гёкчен (SAW)', '35–50 мин на машине'], ['Аэропорт Стамбул (IST)', '60–90 мин на машине']],
    rooms: 'Номера и люксы', loc: 'Расположение', faqT: 'Вопросы и ответы',
    faq: [['Где находится отель?', `${H.street}, Мода, Кадыкёй, ${H.postal} Стамбул, Турция — азиатская сторона, рядом с паромом в исторический центр.`], ['Есть ли номера с кухней?', 'Да — люксы 5, 6, 7 и 8 с полностью оборудованной кухней.'], ['Как забронировать напрямую?', `Через форму на сайте или в WhatsApp (${H.waPretty}). Мы говорим по-русски.`]],
  },
  de: {
    title: 'Hotel in Kadıköy, Istanbul — Boutique-Suiten in Moda | Moda Suite Hotel',
    desc: `Boutique-Hotel in Moda, Kadıköy (asiatische Seite Istanbuls): ${SUITES_DATA.length} Suiten, Apartments mit Küche, Dach-Suite mit Terrasse & Whirlpool, Frühstück im Garten. Direkt buchen.`,
    h1: 'Boutique-Hotel in Moda, Kadıköy — Istanbul', lead: 'Geräumige Suiten im charmantesten Viertel Istanbuls – Meer, Cafés und die Fähre in die Altstadt zu Fuß erreichbar.',
    intro: `<p>Das Moda Suite Hotel liegt in der ${esc(H.street)}, im Viertel Moda – dem Herzen von Kadıköy auf der asiatischen Seite Istanbuls. Mit der Fähre ab Kadıköy erreichen Sie Karaköy, Eminönü oder Beşiktaş in etwa 20 Minuten.</p>
<p>Statt Standardzimmern bieten wir Suiten: Boutique-Zimmer für Paare, Apartments mit 1 oder 2 Schlafzimmern und Küche für Familien und Langzeitaufenthalte sowie eine Dach-Suite mit Terrasse und Whirlpool. Frühstück täglich ${H.breakfast} in unserem Hofcafé <em>Arka Bahçe</em>. Rezeption & WhatsApp rund um die Uhr. Check-in ${H.checkIn}, Check-out ${H.checkOut}.</p>`,
    near: [['Bahariye-Straße & Süreyya-Oper', '3–5 Min. zu Fuß'], ['Kadife-Straße (Bars)', '5 Min. zu Fuß'], ['Moda-Ufer & Park', '7–8 Min. zu Fuß'], ['Fähranleger Kadıköy', '12–15 Min. zu Fuß'], ['Metro M4 Kadıköy', '10–12 Min. zu Fuß'], ['Flughafen Sabiha Gökçen (SAW)', '35–50 Min. mit dem Auto'], ['Flughafen Istanbul (IST)', '60–90 Min. mit dem Auto']],
    rooms: 'Zimmer & Suiten', loc: 'Lage', faqT: 'Häufige Fragen',
    faq: [['Wo liegt das Hotel?', `${H.street}, Moda, Kadıköy, ${H.postal} Istanbul, Türkei – asiatische Seite, nahe der Fähre zur Altstadt.`], ['Gibt es Zimmer mit Küche?', 'Ja – die Suiten 5, 6, 7 und 8 haben eine voll ausgestattete Küche.'], ['Wie buche ich direkt?', `Über das Buchungsformular auf unserer Website oder per WhatsApp (${H.waPretty}). Direktbuchungen ohne Plattformgebühren.`]],
  },
};
const ALT = [['tr', '/'], ['en', '/en/'], ['ru', '/ru/'], ['de', '/de/'], ['x-default', '/']];
for (const [lang, c] of Object.entries(FOREIGN)) {
  const fq = faqBlock(c.faq);
  fq.html = fq.html.replace('Sık sorulan sorular', c.faqT);
  const body = `${c.intro}<h2 id="rooms">${c.rooms}</h2><div class="grid">${SUITES_DATA.map((s) => roomCard(s, lang, ROOM_NAMES[lang][s.roomNum])).join('')}</div>
<h2>${c.loc}</h2><table>${c.near.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table>${fq.html}`;
  const ld = { ...hotelLd(), description: c.desc };
  add(`/${lang}/`, layout({ path: `/${lang}/`, lang, title: c.title, desc: c.desc, h1: c.h1, heroImg: 'assets/hotel/10-numara/teras.jpg', lead: c.lead, body, ld: [ld, fq.ld], alternates: ALT }));
}

// ---------- Yaz ----------
if (!existsSync(DIST)) throw new Error('dist/ yok — önce vite build çalışmalı');
for (const [p, html] of pages) {
  const file = join(DIST, p, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

// 404 sayfası: eski site adreslerini yeni sayfalara yönlendir, gerisini ana sayfaya.
const REDIRECTS = {
  '/hakkımızda-1': '/hakkimizda/', '/hakkimizda-1': '/hakkimizda/', '/hakkımızda': '/hakkimizda/', '/hakkimizda': '/hakkimizda/',
  '/galeri': '/galeri/', '/gallery': '/galeri/', '/odalar': '/odalar/', '/rooms': '/en/#rooms', '/en': '/en/', '/ru': '/ru/', '/de': '/de/',
  '/iletisim': '/hakkimizda/', '/iletişim': '/hakkimizda/', '/contact': '/en/', '/arka-bahce': '/', '/arka-bahçe': '/', '/arka-bahce-moda': '/', '/arka-bahçe-moda': '/',
};
for (const s of SUITES_DATA) { REDIRECTS[`/oda-${s.roomNum}`] = roomUrl(s); REDIRECTS[`/${s.roomNum}-numara`] = roomUrl(s); }
writeFileSync(join(DIST, '404.html'), `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Sayfa taşındı — Moda Suite Hotel</title>
<script>(function(){var R=${JSON.stringify(REDIRECTS)};var p=decodeURIComponent(location.pathname).replace(/\\/+$/,'').toLowerCase()||'/';var t=R[p];if(!t){for(var k in R){if(p.indexOf(k+'/')===0){t=R[k];break}}}location.replace(t||'/');})();</script>
</head><body style="background:#0b1222;color:#e8ecf5;font-family:system-ui;text-align:center;padding:80px 20px"><p>Sayfa taşındı. <a style="color:#e9b949" href="/">Ana sayfaya git</a></p></body></html>`);

// Site haritası: ana sayfa + tüm yeni sayfalar + KVKK
const urls = ['/', ...pages.map(([p]) => p), '/kvkk-aydinlatma-metni.html'];
const prio = (u) => (u === '/' ? '1.0' : /^\/(kadikoy-otel|moda-otel|odalar|en|ru|de)\/$/.test(u) ? '0.9' : u.startsWith('/odalar/') ? '0.8' : '0.6');
writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${TODAY}</lastmod><priority>${prio(u)}</priority></url>`).join('\n')}
</urlset>
`);
console.log(`SEO: ${pages.length} sayfa + 404 + sitemap (${urls.length} adres) yazıldı.`);
