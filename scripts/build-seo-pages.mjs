// SEO statik sayfa üreticisi — `npm run build` sonrası dist/ içine gerçek HTML sayfalar yazar.
// Amaç: Google'ın "kadıköy otel", "moda otel", "kadıköy günlük kiralık daire" gibi aramalarda
// ayrı ayrı listeleyebileceği, hızlı açılan, gerçek içerikli sayfalar (tek sayfalık React sitesine ek).
// Oda verisi src/data/suites.js'ten gelir (ana siteyle aynı kaynak).
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUITES_DATA } from '../src/data/suites.js';
import { TRANSLATIONS } from '../src/i18n/translations.js';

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
  lat: 40.9850,
  lng: 29.0218,
  maps: 'https://maps.app.goo.gl/u4JCWSmk3KDNT2WeA',
  reviewUrl: 'https://g.page/r/CYG73DeQQ_LWEBM/review',
  rating: '4,0',
  reviews: 379,
  checkIn: '12:00',
  checkOut: '11:00',
  breakfast: '09:30–11:30',
  ig: 'https://www.instagram.com/modasuitehotel/',
  tt: 'https://www.tiktok.com/@moda.suite',
  fb: 'https://www.facebook.com/modasuitehotel/',
};

const tl = (n) => '₺' + Number(n).toLocaleString('tr-TR');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const img = (p) => '/' + p.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
const FROM_ROOMS = new Set(['oda-3', 'oda-4', 'oda-9']);
const fromPriceTxt = (s) => (FROM_ROOMS.has(s.id) ? '2.500₺ başlayan fiyatlarla' : '');
const minPrice = Math.min(...SUITES_DATA.map((s) => s.price));
const maxPrice = Math.max(...SUITES_DATA.map((s) => s.weekendPrice));
const wa = (text) => `https://wa.me/${H.wa}?text=${encodeURIComponent(text)}`;
const roomUrl = (s) => `/odalar/${s.id}/`;
const bookUrl = (s) => `/?rez=1&oda=${s.roomNum}`;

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
:root{--bg:#0c1427;--glass:linear-gradient(160deg,rgba(255,255,255,.13),rgba(255,255,255,.05) 45%,rgba(12,20,39,.22));--glass2:rgba(255,255,255,.07);--line:rgba(255,255,255,.2);--gold:#fbbf24;--gold2:#f97316;--txt:#f5f5f4;--mut:#e2e8f0;--serif:'Cormorant Garamond',Georgia,serif;--sans:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth;background:var(--bg)}
body{margin:0;background:transparent;color:var(--txt);font:15.5px/1.7 var(--sans);overflow-x:hidden;-webkit-tap-highlight-color:transparent}
.bgimg{position:fixed;inset:0;z-index:-2;background:url(/assets/69258.jpg) center/cover no-repeat;filter:saturate(1.1)}
.bgfade{position:fixed;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(11,19,36,.42),rgba(14,23,46,.34) 40%,rgba(8,14,28,.62)),radial-gradient(circle at 78% 20%,rgba(245,158,11,.14),transparent 55%),radial-gradient(circle at 15% 85%,rgba(16,185,129,.12),transparent 50%)}
a{color:var(--gold)}img{max-width:100%;display:block}
.wrap{max-width:1180px;margin:0 auto;padding:0 18px}
.glass{background:var(--glass);border:1px solid var(--line);border-radius:28px;backdrop-filter:blur(16px) saturate(1.4);-webkit-backdrop-filter:blur(16px) saturate(1.4);box-shadow:0 24px 60px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.22);text-shadow:0 1px 2px rgba(0,0,0,.35)}
header.top{position:sticky;top:0;z-index:40;padding:10px 10px 0;padding-top:max(10px,env(safe-area-inset-top));display:flex;flex-direction:column;align-items:center;gap:6px;transition:transform .3s,opacity .3s}
header.top.hide{transform:translateY(-130%);opacity:0}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;color:#fff;padding:7px 20px 7px 8px;border-radius:999px;background:rgba(255,255,255,.1);border:1px solid rgba(251,191,36,.45);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 12px 35px rgba(0,0,0,.32)}
.brand:hover{background:rgba(255,255,255,.16)}
.brand img{width:46px;height:46px;border-radius:50%;border:2px solid rgba(251,191,36,.7);object-fit:cover;flex:none}
.brand span{display:flex;flex-direction:column;align-items:center;line-height:1.1}
.brand b{font:700 16px/1 var(--serif);letter-spacing:.18em;white-space:nowrap}
.brand small{font-size:11px;letter-spacing:.06em;color:#fde68a;white-space:nowrap;margin-top:4px;font-weight:500}
.isl{display:flex;align-items:center;gap:8px;max-width:100%;padding:6px 10px;border-radius:999px;background:linear-gradient(135deg,rgba(251,191,36,.16) 0%,rgba(13,21,40,.55) 55%,rgba(255,255,255,.04) 100%);border:1px solid rgba(251,191,36,.35);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 12px 36px rgba(0,0,0,.4)}
.isl nav{display:flex;gap:2px;padding:2px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12)}
.isl nav a{padding:4px 10px;border-radius:999px;font-size:11.5px;color:rgba(231,229,228,.88);text-decoration:none;white-space:nowrap}
.isl nav a:hover{color:#fff}.isl nav a.on{background:linear-gradient(90deg,#fcd34d,#fb923c);color:#0c0a09;font-weight:700}
.lng{display:flex;padding:2px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.15)}
.lng a{padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;color:#d6d3d1;text-decoration:none}.lng a.on{background:#fbbf24;color:#0c0a09}
.ic{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;min-width:28px;padding:0 9px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.15);font-size:11.5px;font-weight:600;text-decoration:none;white-space:nowrap}
.ic{flex:none}.ic svg{width:14px;height:14px;flex:none}.ic.ig{color:#f9a8d4;padding:0}.ic.tt{color:#a5f3fc;padding:0}
.ic.gst{background:rgba(14,165,233,.15);border-color:rgba(125,211,252,.35);color:#bae6fd}.ic.gl{border-color:rgba(251,191,36,.3);color:#fcd34d}
.ic.go{background:linear-gradient(90deg,#fbbf24,#f97316);border:0;color:#0c0a09;font-weight:700;box-shadow:0 8px 20px rgba(245,158,11,.3)}
@media(max-width:1023px){.isl nav{display:none}}
.isl{position:relative;overflow:hidden}.isl .pr{position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,#fbbf24,#f97316,#34d399);transform-origin:0 50%;transform:scaleX(0);opacity:.85;pointer-events:none}
.dock{position:fixed;left:50%;bottom:max(16px,env(safe-area-inset-bottom));z-index:30;display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;transform:translateX(-50%);background:linear-gradient(90deg,rgba(251,191,36,.14),rgba(16,25,46,.72) 50%,rgba(251,191,36,.14));border:1px solid rgba(251,191,36,.35);backdrop-filter:blur(16px) saturate(1.65);-webkit-backdrop-filter:blur(16px) saturate(1.65);box-shadow:0 14px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(240,249,255,.3);transition:opacity .5s,transform .5s}
@media(min-width:1024px){.dock{display:flex}}.dock.off{opacity:0;transform:translate(-50%,24px);pointer-events:none}
.dock .st{display:flex;align-items:center;gap:6px;padding-right:10px;border-right:1px solid rgba(255,255,255,.15);font:600 10px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;text-transform:uppercase;color:#fcd34d;white-space:nowrap}.dock .st svg{width:14px;height:14px}
.dock .ch{display:flex;gap:4px}.dock .ch a{display:flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:11px;color:#a8a29e;text-decoration:none;white-space:nowrap;border:1px solid transparent}
.dock .ch a:hover{color:#fff;background:rgba(255,255,255,.06)}.dock .ch a i{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.25)}
.dock .ch a.ps{color:#e7e5e4}.dock .ch a.ps i{background:#34d399}.dock .ch a.on{color:#fff;font-weight:600;background:rgba(251,191,36,.2);border-color:rgba(251,191,36,.4)}.dock .ch a.on i{background:#fbbf24}
.ny{position:fixed;left:14px;bottom:max(14px,env(safe-area-inset-bottom));z-index:30;display:flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;font-size:12px;font-weight:600;color:#f0f9ff;pointer-events:none;background:linear-gradient(180deg,rgba(224,242,254,.09),rgba(186,230,253,.03));border:1px solid rgba(186,230,253,.35);backdrop-filter:blur(14px) saturate(1.6);-webkit-backdrop-filter:blur(14px) saturate(1.6);box-shadow:0 8px 24px -6px rgba(0,0,0,.45),0 0 18px -4px rgba(251,191,36,.35)}
.ny[hidden]{display:none}@media(max-width:640px){.ny{font-size:11px;padding:7px 11px;left:10px}}
@media(max-width:640px){.ic .t,.ic.ig,.ic.fb,.ic.tt{display:none}.ic.gst,.ic.gl{padding:0;width:28px}.ic.go{padding:0 10px;font-size:11px}header.top .isl{gap:4px;padding:5px 6px}.brand img{width:40px;height:40px}.brand b{font-size:14px}.brand small{font-size:10px}.isl{gap:5px;padding:5px 7px}.lng a{padding:2px 6px}}
.hero{margin:18px auto 0;max-width:1180px;padding:0 18px}
.hero .glass{overflow:hidden;position:relative;min-height:440px;display:flex;align-items:flex-end}
.hero .glass>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero .glass:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,14,28,0) 30%,rgba(8,14,28,.35) 60%,rgba(8,14,28,.82))}
.hero .in{position:relative;z-index:1;padding:28px clamp(18px,4vw,44px) 32px;width:100%}
.crumb{font-size:12.5px;color:var(--mut);margin:0 0 12px}.crumb a{color:var(--mut);text-decoration:none}.crumb a:hover{color:#fff}
.pill{display:inline-flex;align-items:center;gap:6px;padding:5px 13px;border-radius:999px;background:rgba(251,191,36,.14);border:1px solid rgba(251,191,36,.45);color:#fde68a;font-size:11.5px;font-weight:700;letter-spacing:.08em}
h1{font:700 clamp(32px,5.4vw,58px)/1.06 var(--serif);margin:12px 0 10px;color:#fff;text-shadow:0 6px 24px rgba(0,0,0,.9);letter-spacing:-.005em}
h1 .g,h2 .g{background:linear-gradient(90deg,#fcd34d,#fdba74,#fde68a);-webkit-background-clip:text;background-clip:text;color:transparent}
h2{font:700 clamp(26px,3.4vw,36px)/1.15 var(--serif);margin:0 0 14px;color:#fff}
h3{font:700 21px/1.2 var(--serif);margin:0 0 4px;color:#fff}h3 a{color:#fff;text-decoration:none}
.lead{font-size:16.5px;color:#e7e5e4;max-width:720px;margin:0;text-shadow:0 2px 10px rgba(0,0,0,.9)}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:20px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:16px;font-weight:700;font-size:14.5px;text-decoration:none;transition:transform .15s,filter .15s}
.btn:hover{transform:translateY(-1px);filter:brightness(1.08)}
.btn.gold{background:linear-gradient(90deg,var(--gold),var(--gold2));color:#1c1917;box-shadow:0 14px 35px rgba(245,158,11,.35)}
.btn.wa{background:rgba(16,185,129,.18);border:1px solid rgba(52,211,153,.5);color:#a7f3d0}
.btn.line{background:rgba(255,255,255,.08);border:1px solid var(--line);color:#fff}
main.wrap{padding-top:22px}
section.box{padding:clamp(20px,3.2vw,34px);margin:18px 0}
.eyebrow{font-size:11.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);margin:0 0 8px}
.chips{display:flex;flex-wrap:wrap;gap:8px;padding:0;margin:16px 0 0;list-style:none}
.chips li{padding:8px 14px;border-radius:14px;background:var(--glass2);border:1px solid var(--line);font-size:14px;color:#e7e5e4}
.chips li b{color:#fde68a;font-weight:700}
.price{font:700 30px/1 var(--serif);color:#fcd34d}
.pricebox{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px;text-align:center}.pricebox>div{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px 8px;border-radius:16px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14)}.pricebox>div:nth-child(2){background:rgba(251,191,36,.1);border-color:rgba(251,191,36,.35)}.pricebox>.nt{grid-column:1/-1;text-align:center}
.pricebox span{color:var(--mut);font-size:13.5px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
.card{background:var(--glass);border:1px solid var(--line);border-radius:24px;overflow:hidden;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);transition:border-color .2s,transform .2s}
.card:hover{border-color:rgba(251,191,36,.6);transform:translateY(-2px)}
.card img{aspect-ratio:4/3;object-fit:cover;width:100%;height:auto}
.card .b{padding:14px 16px 18px}.card .m{color:var(--mut);font-size:13.5px;margin:2px 0 8px}
.card .price{font-size:22px}
ul.feat{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;padding:0;margin:0;list-style:none}
ul.feat li{padding:10px 14px 10px 38px;border-radius:14px;background:var(--glass2);border:1px solid var(--line);position:relative;font-size:14.5px}
ul.feat li:before{content:"✓";position:absolute;left:14px;top:9px;color:var(--gold);font-weight:800}
.facts{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;padding:0;list-style:none;margin:16px 0 0}
.facts li{background:var(--glass2);border:1px solid var(--line);border-radius:14px;padding:10px 14px;font-size:14.5px}
table{width:100%;border-collapse:collapse;font-size:14.5px}td{padding:10px 4px;border-bottom:1px solid rgba(255,255,255,.08)}td:last-child{color:#fde68a;text-align:right;white-space:nowrap;padding-left:12px}
@media(max-width:520px){td:last-child{white-space:normal}}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.gal img{aspect-ratio:4/3;object-fit:cover;border-radius:18px;width:100%;height:auto;cursor:zoom-in;border:1px solid var(--line)}
.gal.bento{grid-template-columns:repeat(4,1fr);grid-auto-rows:170px}
.gal.bento img{aspect-ratio:auto;height:100%}
.gal.bento img:first-child{grid-column:span 2;grid-row:span 2}.gal.bento img:last-child:not(:first-child){grid-column:span var(--s4,1)}
@media(max-width:760px){.gal.bento{grid-template-columns:repeat(2,1fr);grid-auto-rows:130px}.gal.bento img:last-child:not(:first-child){grid-column:span var(--s2,1)}}
.lb{position:fixed;inset:0;z-index:50;background:rgba(5,9,18,.92);display:none;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(8px)}
.lb.on{display:flex}.lb img{max-height:92vh;border-radius:18px}
details{background:var(--glass2);border:1px solid var(--line);border-radius:16px;padding:12px 16px;margin:8px 0}
summary{cursor:pointer;font-weight:700}
.two{display:grid;grid-template-columns:1.1fr .9fr;gap:18px}@media(max-width:860px){.two{grid-template-columns:1fr}}
.two section.box{margin:0}
footer{margin-top:40px;padding:0 18px 110px}
footer .glass{max-width:1180px;margin:0 auto;padding:26px;color:var(--mut);font-size:13px;position:relative;overflow:hidden;text-align:center}footer .glass>.bn{position:absolute;right:0;bottom:0;width:66%;height:100%;object-fit:contain;object-position:right bottom;opacity:.14;mix-blend-mode:screen;pointer-events:none}footer .glass>.sh{position:absolute;inset:0;background:linear-gradient(90deg,rgba(6,8,15,.8),rgba(6,8,15,.45),transparent);pointer-events:none}footer .fg{position:relative;display:grid;grid-template-columns:5fr 3fr 4fr;gap:24px}@media(max-width:860px){footer .fg{grid-template-columns:1fr}}footer .em{display:flex;align-items:center;justify-content:center;gap:14px;flex-wrap:wrap}footer .em img{width:76px;height:76px;border-radius:50%;object-fit:cover;border:2px solid rgba(251,191,36,.6);box-shadow:0 6px 22px rgba(251,191,36,.35)}footer .em h3{margin:0;font:700 24px var(--serif);letter-spacing:.2em;color:#fff}footer .em p{margin:2px 0;font-size:12px}footer h4{margin:0 0 10px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#fbbf24}footer .bdg{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:12px}@media(max-width:560px){footer .bdg{grid-template-columns:1fr}}footer .bdg span{padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);font-size:11px;color:#e7e5e4}footer .bdg span:nth-child(3){background:rgba(16,185,129,.1);border-color:rgba(52,211,153,.25);color:#a7f3d0}footer .lk{display:grid;gap:6px}footer .lk a{display:flex;justify-content:space-between;padding:8px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);color:#e7e5e4;text-decoration:none;font-size:12px}footer .lk a:hover{color:#fcd34d;background:rgba(255,255,255,.09)}footer .lk a.am{background:rgba(251,191,36,.1);border-color:rgba(251,191,36,.3);color:#fde68a}footer .lk a.gr{background:rgba(16,185,129,.1);border-color:rgba(52,211,153,.25);color:#a7f3d0}footer .ct{display:grid;gap:6px;font-size:12.5px}footer .ct a{color:#e7e5e4;text-decoration:none}footer .ct a:hover{color:#fcd34d}footer .bar2{padding:7px 10px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);font-size:11px;margin-top:8px}footer .waw{display:block;margin-top:6px;padding:9px;border-radius:12px;background:rgba(16,185,129,.15);border:1px solid rgba(52,211,153,.35);color:#a7f3d0!important;font-weight:700;text-decoration:none}footer .mp{display:inline-block;margin-top:10px;padding:8px 16px;border-radius:12px;background:rgba(251,191,36,.15);border:1px solid rgba(251,191,36,.4);color:#fcd34d!important;font-weight:600;font-size:12px;text-decoration:none}footer .pg{position:relative;margin-top:18px;font-size:11.5px;line-height:1.9}footer .pg a{color:#d6d3d1;text-decoration:none}footer .pg a:hover{color:#fcd34d}footer .lg{position:relative;margin-top:16px;padding-top:14px;border-top:1px solid rgba(255,255,255,.1);font-size:11px;color:#a8a29e}footer .lg a{color:#a8a29e}footer .lg a:hover{color:#fcd34d}footer .lg .lic{color:rgba(253,230,138,.9);margin:8px 0 4px}footer .lg .cp{color:#e7e5e4;font-weight:500}
footer .cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:18px}
footer a{color:#fde68a}
.float{position:fixed;right:14px;bottom:max(14px,env(safe-area-inset-bottom));z-index:30;display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.float a{display:flex;align-items:center;gap:8px;padding:10px 15px;border-radius:999px;font-weight:700;font-size:12px;text-decoration:none;color:#0c0a09;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}.float a svg{width:18px;height:18px;flex:none}.float .ph{background:rgba(251,191,36,.95);border:1px solid rgba(253,230,138,.5);box-shadow:0 10px 30px rgba(251,191,36,.4)}.float .wa{background:rgba(16,185,129,.92);border:1px solid rgba(167,243,208,.5);box-shadow:0 12px 35px rgba(16,185,129,.45);padding:12px 15px}@media(max-width:640px){.float a .t{display:none}}
.mob{display:none}
@media(max-width:760px){.hero{padding:0 10px}.hero .glass{min-height:420px;border-radius:24px}.hero .glass:after{background:linear-gradient(180deg,rgba(8,14,28,.05),rgba(8,14,28,.45) 45%,rgba(8,14,28,.88))}.crumb{display:none}.hero .cta .line{display:none}.cta .btn{flex:1 1 auto;justify-content:center}main.wrap{padding:12px 10px 0}section.box{border-radius:24px}}
/* Ana sayfa gibi ortalı, nizami düzen */
.hero .in{text-align:center;display:flex;flex-direction:column;align-items:center}.hero .lead{margin:0 auto}.cta{justify-content:center}.crumb{text-align:center}
section.box{text-align:center}section.box p{margin-left:auto;margin-right:auto;max-width:780px}section.box .cta{margin-left:auto;margin-right:auto}
.chips{justify-content:center}
ul.feat li{padding:10px 14px;text-align:center}ul.feat li:before{position:static;margin-right:7px}section.box table{max-width:760px;margin:0 auto;width:100%}section.box td:first-child{text-align:left}section.box td:last-child{text-align:right;white-space:nowrap}
section.box .facts{display:grid;max-width:none;text-align:center}section.box ul:not(.feat):not(.chips):not(.facts),section.box ol{display:inline-block;text-align:left;margin-left:auto;margin-right:auto;max-width:780px}
details{text-align:left;max-width:860px;margin-left:auto;margin-right:auto}
.card .b{text-align:center}.two{align-items:stretch}.two section.box{display:flex;flex-direction:column;justify-content:center}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}
:focus-visible{outline:2px solid var(--gold);outline-offset:2px}
`;

const LANG_SWITCH = [['/', 'TR'], ['/en/', 'EN'], ['/ru/', 'RU'], ['/de/', 'DE']];

const hotelLd = () => ({
  '@context': 'https://schema.org',
  '@type': ['Hotel', 'LodgingBusiness'],
  '@id': `${SITE}/#hotel`,
  name: H.name,
  alternateName: ['Moda Suite Hotel', 'Moda Suite', 'Kadıköy Moda Suite', 'Moda Suite Otel'],
  url: `${SITE}/`,
  telephone: H.phone,
  email: H.mail,
  image: [`${SITE}/og-preview.jpg`, `${SITE}${img(SUITES_DATA[8].cover)}`],
  logo: `${SITE}/assets/glass-emblem-logo.jpg`,
  numberOfRooms: SUITES_DATA.length,
  checkinTime: H.checkIn,
  checkoutTime: H.checkOut,
  address: { '@type': 'PostalAddress', streetAddress: H.street, addressLocality: 'Kadıköy', addressRegion: 'İstanbul', postalCode: H.postal, addressCountry: 'TR' },
  geo: { '@type': 'GeoCoordinates', latitude: H.lat, longitude: H.lng },
  hasMap: H.maps,
  sameAs: [H.ig, H.tt, H.fb, H.maps, 'https://www.airbnb.com.tr/users/show/1779634924903614075'],
  amenityFeature: ['Ücretsiz Wi-Fi', 'Klima', 'Kahvaltı (Arka Bahçe)', 'Mutfaklı süitler', 'Jakuzili teras süit', '7/24 resepsiyon'].map((n) => ({ '@type': 'LocationFeatureSpecification', name: n, value: true })),
  aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.0, reviewCount: H.reviews, bestRating: 5 },
});

// Başlığın " — " sonrası ana sayfadaki gibi altın tonlu ikinci satır olur.
const h1Html = (t) => { const i = t.indexOf(' — '); return i > 0 ? `${esc(t.slice(0, i))}<br><span class="g">${esc(t.slice(i + 3))}</span>` : esc(t); };
// Gövde içeriği <h2> başlıklarına göre ana sayfadaki gibi ayrı cam kutulara bölünür. "<!--raw-->" ile başlayan gövde olduğu gibi kalır.
// Bento galeride son fotoğraf satırın kalanını doldurur (4 sütun masaüstü, 2 sütun telefon; ilk fotoğraf 2x2).
const bentoSpan = (n) => { const r4 = (n + 3) % 4, r2 = (n + 3) % 2; return ` style="--s4:${r4 ? 5 - r4 : 1};--s2:${r2 ? 2 : 1}"`; };
const boxify = (html) => {
  if (html.startsWith('<!--raw-->')) return html;
  return html.split(/(?=<h2[\s>])/).map((c) => c.trim()).filter(Boolean).map((c) => `<section class="glass box">${c}</section>`).join('\n');
};

function layout({ path, lang = 'tr', title, desc, h1, crumbs = [], heroImg, ogImg = null, lead, body, ld = [], alternates, noindex = false, badge = '', book = '/', heroExtra = '' }) {
  const canon = SITE + path;
  // Oda sayfası paylaşılınca katalog kartı görünsün (WhatsApp link önizlemesi).
  const cardNo = path.match(/^\/odalar\/oda-(\d+)\/$/)?.[1];
  const card = cardNo && `/assets/oda-kartlari/oda-${cardNo}-og.jpg`; // küçük kopya: WhatsApp büyük og görselini göstermeyebiliyor
  const resolvedOg = (card && existsSync(join(ROOT, 'public', card)))
    ? `${SITE}${card}`
    : (ogImg && /\.(jpe?g|png)$/i.test(ogImg))
    ? `${SITE}${img(ogImg)}`
    : (heroImg && /\.(jpe?g|png)$/i.test(heroImg))
      ? `${SITE}${img(heroImg)}`
      : `${SITE}/og-preview.jpg`;
  const ogMime = /\.png$/i.test(resolvedOg) ? 'image/png' : 'image/jpeg';
  const extraLogoOg = resolvedOg !== `${SITE}/og-preview.jpg` ? `\n<meta property="og:image" content="${SITE}/og-preview.jpg"><meta property="og:image:type" content="image/jpeg">` : '';
  const alt = alternates
    ? alternates.map(([hl, p]) => `<link rel="alternate" hreflang="${hl}" href="${SITE}${p}">`).join('\n')
    : '';
  const crumbLd = crumbs.length
    ? [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['/', 'Moda Suite Hotel'], ...crumbs, [path, h1]].map(([p, n], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + p })) }]
    : [];
  const navLd = lang === 'tr' ? [{
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: [
      ['/odalar/', 'Odalar & Süitler'],
      ['/odalar/oda-10/', 'Jakuzili & Teraslı Süit'],
      ['/odalar/oda-2/', 'Türk Hamamlı Bahçe Süit'],
      ['/galeri/', 'Fotoğraf Galerisi'],
      ['/musteri.html', 'Arka Bahçe & QR Menü'],
      ['/hakkimizda/', 'Hakkımızda'],
      ['/kadikoy-semtleri-ve-ulasim/', 'Ulaşım & Konum'],
    ].map(([p, name], i) => ({ '@type': 'SiteNavigationElement', position: i + 1, name, url: SITE + p })),
  }] : [];
  const lds = [...ld, ...crumbLd, ...navLd].map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('\n');
  const waText = { tr: 'Merhaba, rezervasyon için bilgi almak istiyorum.', en: 'Hello, I would like to book a room.', ru: 'Здравствуйте, хочу забронировать номер.', de: 'Hallo, ich möchte ein Zimmer buchen.' }[lang];
  const waLbl = { tr: 'WhatsApp', en: 'WhatsApp', ru: 'WhatsApp', de: 'WhatsApp' }[lang];
  const bookLbl = { tr: 'Rezervasyon', en: 'Book now', ru: 'Забронировать', de: 'Jetzt buchen' }[lang];
  const T = TRANSLATIONS[lang] || TRANSLATIONS.en || TRANSLATIONS.tr;
  const F = T.footer, N = T.nav;
  const home = lang === 'tr' ? '/' : `/${lang}/`;
  const igSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>';
  const ttSvg = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg>';
  const phSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
  const waSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/></svg>';
  const bedSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 4v16M2 8h18a2 2 0 0 1 2 2v10M2 17h20M6 8v9"/></svg>';
  const imgSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>';
  const aboutLbl = { tr: 'Hakkımızda', en: 'About', ru: 'О нас', de: 'Über uns' }[lang] || 'Hakkımızda';
  const sec = [['/', 'Moda Suite'], ['/#rota', N.rota], ['/odalar/', N.suitler], ['/#yorumlar', N.yorumlar], ['/#arkabahce', N.arkaBahce], ['/hakkimizda/', aboutLbl]];
  const onRooms = path.startsWith('/odalar');
  const onAbout = path === '/hakkimizda/';
  const header = `<header class="top"><a class="brand" href="${home}"><img src="/assets/glass-emblem-logo.jpg" alt="Moda Suite Kadıköy İstanbul Logo" width="46" height="46"><span><b>MODA SUITE</b><small>Boutique Suites &amp; Arka Bahçe</small></span></a>
<div class="isl"><nav aria-label="Menü">${sec.map(([h, t], i) => `<a href="${h}"${(i === 2 && onRooms) || (i === 5 && onAbout) ? ' class="on" aria-current="page"' : ''}>${esc(t)}</a>`).join('')}</nav>
<div class="lng" role="group" aria-label="Language">${LANG_SWITCH.map(([h, t]) => `<a href="${h}" hreflang="${t.toLowerCase()}"${t.toLowerCase() === lang ? ' class="on"' : ''}>${t}</a>`).join('')}</div>
<a class="ic ig" href="${H.ig}" rel="nofollow noopener" target="_blank" title="Instagram @modasuitehotel" aria-label="Instagram">${igSvg}</a><a class="ic fb" href="${H.fb}" rel="nofollow noopener" target="_blank" title="Facebook @modasuitehotel" aria-label="Facebook">f</a><a class="ic tt" href="${H.tt}" rel="nofollow noopener" target="_blank" title="TikTok @moda.suite" aria-label="TikTok">${ttSvg}</a>
<a class="ic gst" href="/musteri.html?tip=otel" title="Otel Misafiri Girişi">${bedSvg}<span class="t">${lang === 'tr' ? 'Misafir Girişi' : 'Guest Login'}</span></a>
<a class="ic gl" href="/galeri/" title="${esc(N.galeri)}">${imgSvg}<span class="t">${esc(N.galeri)}</span></a>
<a class="ic go" href="${book}">${esc(N.cta)} ↗</a><i class="pr" id="pr"></i></div></header>`;
  const pages = lang === 'tr'
    ? [['/odalar/', 'Odalar & Süitler'], ['/galeri/', 'Galeri'], ['/hakkimizda/', 'Hakkımızda'], ['/kadikoy-otel/', 'Kadıköy Otel'], ['/moda-otel/', 'Moda Otel'], ['/kadikoy-jakuzili-otel/', 'Kadıköy Jakuzili Süit'], ['/kadikoy-gunluk-kiralik-daire/', 'Kadıköy Günlük Kiralık Daire'], ['/kadikoy-pansiyon/', 'Kadıköy Pansiyon'], ['/kadikoy-semtleri-ve-ulasim/', 'Kadıköy Konum & Semtler']]
    : [['/en/', 'Moda Suite Hotel'], ['/odalar/', 'Suites & Rooms'], ['/galeri/', 'Photo Gallery'], ['/musteri.html', 'Arka Bahçe & Menu']];
  const legal = [['/kvkk-aydinlatma-metni.html', lang === 'tr' ? 'KVKK Aydınlatma Metni' : F.legalPrivacy], ['/?yasal=terms', F.legalTerms], ['/?yasal=refund', F.legalRefund], ['/?yasal=cookies', 'Çerez Politikası'], ['/?yasal=corporate', 'Kurumsal & E-Fatura']];
  const cp = F.copyright.split('. ');
  const footer = `<footer><div class="glass"><img class="bn" src="/assets/logo-banner.png?v=2" alt="" aria-hidden="true" loading="lazy"><div class="sh"></div>
<div class="fg"><div><div class="em"><img src="/assets/glass-emblem-logo.jpg" alt="Moda Suite Kadıköy İstanbul" width="76" height="76" loading="lazy"><div><h3>MODA SUITE</h3><p style="color:#fcd34d">${esc(F.subtitle)}</p><p>${esc(F.subtext)}</p><p style="font-size:10.5px">KDV (%10) ve %1 Konaklama Vergisi dahildir.</p></div></div>
<p style="margin:12px 0 0;font-size:12px;color:#e7e5e4"><strong style="color:#fcd34d">${esc(F.addressLabel)}</strong> Caferağa Mah., Rıza Paşa Sok. No:33, Moda / Kadıköy, İstanbul</p>
<a class="mp" href="${H.maps}" rel="nofollow noopener" target="_blank">📍 ${esc(F.mapsBtn)}</a>
<div class="bdg">${F.badges.map((b) => `<span>${esc(b)}</span>`).join('')}</div></div>
<div><h4>${esc(F.exploreTitle)}</h4><div class="lk"><a href="/odalar/">${esc(F.exploreLinks.suites)} <span>›</span></a><a class="am" href="${book}">${esc(F.exploreLinks.reserve)} <span>›</span></a><a class="gr" href="/musteri.html">${esc(F.exploreLinks.bahce)} <span>›</span></a><a href="/#rota">${esc(F.exploreLinks.rota)} <span>›</span></a><a href="${H.maps}" rel="nofollow noopener" target="_blank">${esc(F.exploreLinks.maps)} <span>↗</span></a><a href="https://www.airbnb.com.tr/users/show/1779634924903614075" rel="nofollow noopener" target="_blank">${esc(F.exploreLinks.airbnb)} <span>↗</span></a></div></div>
<div><h4>${esc(F.contactTitle)}</h4><div class="ct"><a href="${H.phoneHref}">☎ ${H.phone} (${esc(T.guideSection.resLine)})</a><a href="https://wa.me/${H.wa}" rel="nofollow">💬 ${H.waPretty} (${esc(T.guideSection.waLine)})</a><a href="mailto:${H.mail}">✉ ${H.mail}</a><a href="mailto:iletisim@modasuitehotel.com">✉ iletisim@modasuitehotel.com</a><span><a href="${H.ig}" rel="nofollow noopener" target="_blank" style="color:#f9a8d4">Instagram @modasuitehotel</a> · <a href="${H.fb}" rel="nofollow noopener" target="_blank" style="color:#93c5fd">Facebook @modasuitehotel</a> · <a href="${H.tt}" rel="nofollow noopener" target="_blank" style="color:#a5f3fc">TikTok @moda.suite</a></span></div>
<div class="bar2">${esc(F.hoursBar)}</div><a class="waw" href="${wa(waText)}" rel="nofollow">💬 ${esc(F.waWrite)}</a></div></div>
<nav class="pg" aria-label="Sayfalar">${pages.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join(' • ')}</nav>
<div class="lg"><div>${legal.map(([h, t]) => `<a href="${h}">${esc(t)}</a>`).join(' • ')}</div>
<a href="https://tourist.com/p/148246" target="_blank" rel="noopener" style="display:block;width:fit-content;margin:12px auto"><img src="https://partners.tourist.com/badge/148246.svg?variant=featured&amp;theme=dark&amp;msg=offers&amp;lang=${['tr', 'de'].includes(lang) ? lang : 'en'}&amp;v=2" alt="Moda Suite Hotel — Tourist.com" width="209" height="60" loading="lazy"></a>
<p class="lic">T.C. Kültür ve Turizm Bakanlığı Turizm İşletmesi Belge No: <strong>27443</strong> (T-1: 028569) • Kadıköy Bld. Ruhsat No: <strong>2026/12</strong> • Tesis: Moda Pansiyon (Pansiyon, 9 Oda / 18 Yatak) • Gulex Turizm Otelcilik Ltd. Şti. (Kadıköy V.D. • VKN: 4111098671) • Caferağa Mah. Rızapaşa Sk. No:33 İç Kapı No:1 Kadıköy/İstanbul</p>
<p class="cp">© ${new Date().getFullYear()} ${esc(cp[0])}</p>${cp.length > 1 ? `<p style="margin:2px 0 0">${esc(cp.slice(1).join('. '))}</p>` : ''}</div></div></footer>`;
  const dock = `<aside class="dock" id="dock" aria-label="Bölümler"><div class="st"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36z"/></svg><span id="dm">0m</span>/ 850m <span style="color:#a8a29e">•</span> <span id="dt"></span></div><div class="ch" id="dch"></div></aside><div class="ny" id="ny" hidden>🎄 <span></span> ✨</div>`;
  const floats = `<div class="float"><a class="ph" href="${H.phoneHref}" aria-label="Hemen Ara ${H.phone}">${phSvg}<span class="t">${esc(T.guideSection.resLine)} • ${H.phone}</span></a><a class="wa" href="${wa(waText)}" rel="nofollow" aria-label="${esc(T.guideSection.waLine)}">${waSvg}<span class="t">${esc(T.guideSection.waLine)}</span></a></div>`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Moda Suite">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canon}">
${alt}
<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1'}">
<meta name="geo.region" content="TR-34"><meta name="geo.placename" content="Caferağa, Moda, Kadıköy, İstanbul"><meta name="geo.position" content="${H.lat};${H.lng}"><meta name="ICBM" content="${H.lat}, ${H.lng}">
<meta property="og:type" content="website"><meta property="og:locale" content="${{ tr: 'tr_TR', en: 'en_US', ru: 'ru_RU', de: 'de_DE' }[lang] || 'tr_TR'}"><meta property="og:site_name" content="${esc(H.name)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canon}"><meta property="og:logo" content="${SITE}/assets/glass-emblem-logo.jpg"><meta property="og:image" content="${resolvedOg}"><meta property="og:image:secure_url" content="${resolvedOg}"><meta property="og:image:type" content="${ogMime}"><meta property="og:image:alt" content="${esc(title)}">${extraLogoOg}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${resolvedOg}"><meta name="twitter:image:alt" content="${esc(title)}">
<link rel="manifest" href="/manifest.webmanifest?v=6"><link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=5">
<meta name="theme-color" content="#0b1324">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">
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
            if (sessionStorage.getItem('ms_src')) src = sessionStorage.getItem('ms_src');
            else if (/google\\./i.test(r)) src = 'Google';
            else if (r && r.indexOf('modasuitehotel.com') < 0) src = new URL(r).hostname.replace(/^www\\./, '');
            sessionStorage.setItem('ms_src', src);
            // Reklamdan gelen misafirin WhatsApp mesajına kaynak kodu (src/lib/leadSource.js ile aynı)
            var ref = { 'Instagram Reklam': 'IGR', 'Facebook Reklam': 'FBR', 'Google Reklam': 'GR', Instagram: 'IG', Facebook: 'FB', Google: 'G' }[src];
            if (ref && h.indexOf('https://wa.me/') === 0 && h.indexOf('Ref%3A') < 0) {
              var u = new URL(h), t = u.searchParams.get('text') || 'Merhaba, Moda Suite Hotel hakkında bilgi almak istiyorum.';
              a.setAttribute('href', u.origin + u.pathname + '?text=' + encodeURIComponent(t + '\\n(Ref: ' + ref + ')'));
            }
          } catch (x) {}
          var cons = ''; try { cons = localStorage.getItem('modasuite_cookie_consent_v1') || ''; } catch (x) {}
          try {
            fetch('https://panel.modasuitehotel.com/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
              body: JSON.stringify({ event: 'site_click', lang: document.documentElement.lang || 'tr', consent: cons || 'pending', source: src,
                meta: { type: /^tel:/i.test(h) ? 'phone' : 'whatsapp', label: (a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60), path: location.pathname } }) }).catch(function () {});
          } catch (x) {}
        }
      }, true);
      (function () { try { var q = new URLSearchParams(location.search); var s = (q.get('utm_source') || '').toLowerCase(), p = /^(cpc|ppc|paid|ads?|paid[_-]?social|cpm)$/i.test(q.get('utm_medium') || ''), m = /^ig$|instagram/.test(s) ? 'Instagram' : /^(fb|msg|an|meta)$|facebook/.test(s) ? 'Facebook' : ''; if (q.has('gclid') || q.has('gbraid') || q.has('wbraid') || (p && !m)) m = 'Google Reklam'; else if (p) m += ' Reklam'; if (m && (/Reklam$/.test(m) || !sessionStorage.getItem('ms_src'))) { sessionStorage.setItem('ms_src', m); sessionStorage.setItem('ms_cmp', (q.get('utm_campaign') || '').slice(0, 40)); } } catch (x) {} })();</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=AW-18606224749"></script>
<style>${CSS.replace(/\s*\n\s*/g, '')}</style>
${lds}
</head>
<body>
<div class="bgimg" aria-hidden="true"></div><div class="bgfade" aria-hidden="true"></div>
${header}
<section class="hero"><div class="glass">${heroImg ? `<img src="${img(heroImg)}" alt="${esc(h1)}" fetchpriority="high">` : ''}<div class="in">
${crumbs.length ? `<p class="crumb"><a href="/">Moda Suite</a> › ${crumbs.map(([p, n]) => `<a href="${p}">${esc(n)}</a> › `).join('')}${esc(h1)}</p>` : ''}
${badge ? `<span class="pill">${esc(badge)}</span>` : ''}
<h1>${h1Html(h1)}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${heroExtra}
<div class="cta"><a class="btn gold" href="${book}">${bookLbl}</a><a class="btn wa" href="${wa(waText)}" rel="nofollow">${waLbl} ${H.waPretty}</a><a class="btn line" href="${H.phoneHref}">☎ ${H.phone}</a></div>
</div></div></section>
<main class="wrap">${boxify(body)}</main>
${footer}
${floats}
${dock}
<div class="lb" id="lb" role="dialog" aria-label="Fotoğraf"><img alt=""></div>
<script>(function(){var lb=document.getElementById('lb'),im=lb.querySelector('img');document.addEventListener('click',function(e){var t=e.target;if(t.closest&&t.closest('.gal')&&t.tagName==='IMG'&&!t.closest('a')){im.src=t.currentSrc||t.src;im.alt=t.alt;lb.classList.add('on');}else if(t===lb||t===im){lb.classList.remove('on');}});document.addEventListener('keydown',function(e){if(e.key==='Escape')lb.classList.remove('on');});var hd=document.querySelector('header.top'),ly=0,pr=document.getElementById('pr'),dk=document.getElementById('dock'),dm=document.getElementById('dm'),dch=document.getElementById('dch'),ft=document.querySelector('footer');
var L=document.documentElement.lang,secs=[].slice.call(document.querySelectorAll('main section.box')).slice(0,6),links=[];
secs.forEach(function(sc,i){var e=sc.querySelector('.eyebrow'),h=sc.querySelector('h2'),t=((e&&e.textContent)||(h&&h.textContent)||'').trim()||({tr:'Genel bakış',ru:'Обзор',de:'Überblick'}[L]||'Overview');if(t.length>24)t=t.slice(0,23)+'…';if(!sc.id)sc.id='b'+(i+1);var a=document.createElement('a');a.href='#'+sc.id;a.innerHTML='<i></i>';a.appendChild(document.createTextNode('0'+(i+1)+' • '+t));dch.appendChild(a);links.push(a);});
if(!links.length)dk.remove();
function tick(){var d=new Date(),o={timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'};var h=+d.toLocaleString('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',hour12:false});document.getElementById('dt').textContent=(h>=7&&h<19?'☀ ':'☾ ')+d.toLocaleTimeString('tr-TR',o);}
if(links.length){tick();setInterval(tick,30000);}
function onS(){var y=scrollY,H=document.documentElement.scrollHeight-innerHeight,p=H>0?Math.min(1,y/H):0;hd.classList.toggle('hide',y>ly&&y>220);ly=y;pr.style.transform='scaleX('+p+')';if(!links.length)return;dm.textContent=Math.round(p*850)+'m';var act=0;secs.forEach(function(sc,i){if(sc.getBoundingClientRect().top<innerHeight*.45)act=i;});links.forEach(function(a,i){a.className=i===act?'on':i<act?'ps':'';});dk.classList.toggle('off',ft.getBoundingClientRect().top<innerHeight-40);}
addEventListener('scroll',onS,{passive:true});onS();
var n=new Date(),dd=Math.ceil((new Date(n.getFullYear()+1,0,1)-n)/864e5);if(n.getMonth()===11&&dd>0){var ny=document.getElementById('ny');ny.querySelector('span').textContent=L==='tr'?'Yılbaşına '+dd+' gün kaldı':L==='ru'?'До Нового года '+dd+' дн.':L==='de'?'Noch '+dd+' Tage bis Neujahr':dd+' days until New Year';ny.hidden=false;}})();</script>
</body></html>`;
}

const roomCard = (s, lang = 'tr', nameOverride) => `<article class="card"><a href="${roomUrl(s)}"><img src="${img(s.cover)}" alt="${esc(s.name)} — Moda Suite Kadıköy" loading="lazy" width="600" height="450"></a><div class="b">
<h3><a href="${roomUrl(s)}">${esc(nameOverride || s.name)}</a></h3>
<p class="m">${esc(s.area)} · ${esc(LANG_CAP[lang](s))}</p>
${fromPriceTxt(s) && lang === 'tr' ? `<p style="margin:0"><span class="m">${fromPriceTxt(s)}</span></p>` : ''}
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
<li>⭐ Google ${H.rating} · ${H.reviews} yorum</li>
<li>🕛 Giriş ${H.checkIn} · Çıkış ${H.checkOut}</li><li>☕ Kahvaltı ${H.breakfast} (Arka Bahçe)</li>
<li>📶 Fiber Wi-Fi · Smart TV · Klima</li><li>💬 7/24 WhatsApp destek</li></ul>`;

const faqBlock = (items) => ({
  html: `<h2>Sık sorulan sorular</h2>${items.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${a}</p></details>`).join('')}`,
  ld: { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })) },
});

const BASE_FAQ = [
  ['Moda Suite Hotel nerede?', `${H.street}, ${H.district} adresindeyiz — Moda’nın kalbinde, Bahariye ve Kadife Sokak’a birkaç dakika, Kadıköy iskelesine yürüme mesafesinde.`],
  ['Giriş ve çıkış saatleri nedir?', `Giriş ${H.checkIn}, çıkış ${H.checkOut}. Erken giriş / geç çıkış müsaitliğe göre WhatsApp’tan ayarlanır.`],
  ['Kahvaltı var mı?', `Evet. Otelin içindeki Arka Bahçe’de her gün ${H.breakfast} arası kahvaltı servisi vardır; kişi başı 400₺, istenirse odaya da getirilir. Oda fiyatına dahil değildir.`],
  ['Doğrudan rezervasyon nasıl yapılır?', `Sitemizden tarih seçerek ya da WhatsApp (${H.waPretty}) / telefon (${H.phone}) üzerinden doğrudan rezervasyon yapabilirsiniz. Doğrudan rezervasyonda platform komisyonu yoktur.`],
  ['Otopark var mı?', 'Otelin kendi otoparkı yok. Hemen bitişikte 7/24 açık, güvenlikli özel bir otopark var; ücreti otoparka ödenir.'],
  ['Evcil hayvan kabul ediyor musunuz?', 'Evet, evcil hayvanınızla konaklayabilirsiniz. Rezervasyon sırasında haber vermeniz yeterli.'],
  ['Mutfaklı oda / daire var mı?', 'Evet. Oda 5, 6, 7 ve 8 mutfaklı 1+1 ve 2+1 süitlerdir; günlük ve uzun süreli konaklamaya uygundur.'],
];

const pages = [];
const add = (p, html) => pages.push([p, html]);

// ---------- Odalar listesi ----------
{
  const body = `<h2>Tüm süitler</h2><p>Moda Suite’te ${SUITES_DATA.length} süit var: bahçeye açılan odalar, mutfaklı 1+1 ve 2+1 daireler, üst kat deluxe oda ve jakuzili teraslı süit. Fiyatlar tarihe göre değişir; güncel fiyat ve müsaitlik için oda sayfasından rezervasyona geçebilirsiniz.</p>
<div class="grid">${SUITES_DATA.map((s) => roomCard(s)).join('')}</div>${facts()}`;
  add('/odalar/', layout({ path: '/odalar/', title: 'Odalar & Süitler | Moda Suite Hotel Kadıköy', desc: `Kadıköy Moda’da ${SUITES_DATA.length} butik süit: bahçeli oda, mutfaklı 1+1 ve 2+1 daire, jakuzili teras süit. Doğrudan rezervasyon.`, h1: 'Odalar & Süitler', crumbs: [], heroImg: SUITES_DATA[8].gallery[0] || SUITES_DATA[8].cover, lead: 'Ailenize, iş seyahatinize ya da kaçamağınıza uygun süiti seçin.', body, ld: [hotelLd()] }));
}

// ---------- Her oda ----------
for (const s of SUITES_DATA) {
  const others = SUITES_DATA.filter((x) => x.id !== s.id).slice(0, 3);
  const pics = [s.cover, ...s.gallery];
  const body = `<!--raw--><div class="two">
<section class="glass box"><p class="eyebrow">Oda ${esc(s.roomNum)} hakkında</p><h2>${esc(s.tagline)}</h2><p>${esc(s.spatialNote)}</p>
<ul class="chips"><li>📐 <b>${esc(s.area)}</b></li><li>👥 ${esc(s.capacity)}</li><li>🛏 ${esc(s.beds)}</li></ul>
${fromPriceTxt(s) ? `<p class="m" style="margin-top:16px;font-weight:600">${fromPriceTxt(s)}</p>` : ''}
<div class="cta"><a class="btn gold" href="${bookUrl(s)}">Bu odayı rezerve et</a><a class="btn wa" href="${wa(`Merhaba, ${s.name} için müsaitlik sormak istiyorum.`)}" rel="nofollow">WhatsApp’tan sor</a></div></section>
<section class="glass box"><p class="eyebrow">Odada neler var</p><h2>Olanaklar</h2><ul class="feat">${s.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section>
</div>
<section class="glass box"><p class="eyebrow">${pics.length} fotoğraf</p><h2>Odayı yakından görün</h2><div class="gal bento">${pics.map((p, i) => `<img src="${img(p)}" alt="${esc(s.name)} fotoğraf ${i + 1}" loading="${i < 3 ? 'eager' : 'lazy'}" width="460" height="345"${i === pics.length - 1 ? bentoSpan(pics.length) : ''}>`).join('')}</div></section>
<section class="glass box"><p class="eyebrow">Moda, Kadıköy</p><h2>Konum ve yakın yerler</h2>${nearbyTable()}</section>
<section class="glass box"><p class="eyebrow">Moda Suite</p><h2>Diğer süitler</h2><div class="grid">${others.map((o) => roomCard(o)).join('')}</div></section>`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'HotelRoom', name: s.name, description: s.spatialNote,
    image: pics.slice(0, 4).map((p) => SITE + img(p)), floorSize: { '@type': 'QuantitativeValue', value: parseInt(s.area), unitCode: 'MTK' },
    occupancy: { '@type': 'QuantitativeValue', maxValue: Number(capNum(s)) }, bed: s.beds, containedInPlace: { '@id': `${SITE}/#hotel` },
  };
  const ogRoomImg = pics.find((p) => /\.(jpe?g|png)$/i.test(p)) || '/og-preview.jpg';
  add(roomUrl(s), layout({ path: roomUrl(s), title: `${s.name} | Kadıköy Moda Suite Hotel`, desc: `${s.name}: ${s.tagline}. ${s.area}, ${s.capacity}. ${fromPriceTxt(s) ? fromPriceTxt(s) + '. ' : ''}Kadıköy Moda, Caferağa — doğrudan rezervasyon.`, h1: s.name, crumbs: [['/odalar/', 'Odalar']], heroImg: s.cover, ogImg: ogRoomImg, lead: esc(s.tagline), badge: s.badge, book: bookUrl(s), body, ld: [ld, hotelLd()] }));
}

// ---------- Konu sayfaları (TR) ----------
const byIds = (...n) => n.map((x) => SUITES_DATA.find((s) => s.roomNum === String(x))).filter(Boolean);
const TOPICS = [
  {
    path: '/kadikoy-otel/', kw: 'Kadıköy otel',
    title: `Kadıköy Otel — Moda’da Butik Süitler | Moda Suite Hotel`,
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
    h1: 'Moda’da Otel: Semtin Kalbinde Butik Süitler', hero: 'assets/69258.jpg',
    lead: 'Tarihi Moda sokaklarında, tramvay hattının yanında, sahile birkaç dakika.',
    intro: `<p>Moda; Kadıköy’ün sahil kenarındaki, kafeleri, sahafları, dondurmacıları ve gün batımıyla bilinen semti. Moda Suite Hotel, tarihi bir binada, Moda’nın en canlı sokaklarına yürüme mesafesinde. Moda Parkı ve sahil yürüyüş yolu, Moda Caddesi’ndeki kafeler, Kadife Sokak’taki barlar ve Süreyya Operası’ndaki gösteriler kapınızın önünde.</p>
<p>Odalarımız standart otel odasından büyük: çoğu ayrı salonlu, bir kısmı mutfaklı. Uzun konaklamalar ve aileler için idealdir.</p>`,
    rooms: SUITES_DATA,
    faq: [['Moda’da otel fiyatları ne kadar?', `Fiyatlar tarihe, kişi sayısına ve odaya göre değişir. Güncel fiyat ve müsaitlik için WhatsApp’tan yazın veya sitemizden rezervasyon talebi oluşturun.`], ...BASE_FAQ],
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
  const body = `<p class="eyebrow">MODA SUITE HOTEL &amp; ARKA BAHÇE • KADIKÖY</p>
<h2>Moda’nın Kalbinde Butik Konaklama &amp; Avlu Yaşamı</h2>
<p>Moda Suite Hotel &amp; Arka Bahçe, Kadıköy Moda’da (Caferağa Mah., Rıza Paşa Sok. No:33) tarihi bir binada hizmet veren bağımsız butik bir konaklama tesisidir. Resmi olarak <strong>Moda Pansiyon</strong> adıyla, T.C. Kültür ve Turizm Bakanlığı <strong>Turizm İşletmesi Belgesi (27443)</strong> ve Kadıköy Belediyesi Ruhsatı (<strong>2026/12</strong>) ile faaliyet gösterir; işletmeci <strong>Gulex Turizm Otelcilik Ltd. Şti.</strong>’dir.</p>
<p>Standart otel odaları yerine her biri farklı karakterde tasarlanmış <strong>${SUITES_DATA.length} butik süitimiz</strong> (özel Türk hamamlı bahçe süit, mutfaklı 1+1 ve 2+1 aile süitleri, jakuzili çatı teras süiti), otelimizin avlusundaki <strong>Arka Bahçe</strong> kafe-restoranımız ve <strong>7/24 resepsiyonumuzla</strong> misafirlerimize ev konforunda bir İstanbul deneyimi sunuyoruz.</p>
<ul class="feat">
<li>Turizm İşletmesi Belgeli &amp; 1774 KBS uyumlu güvenli tesis</li>
<li>Nostaljik Moda Tramvayı kapıda, Vapur İskelesi &amp; Metro 4–6 dk</li>
<li>1 Gbps Fiber Wi-Fi, 4K Smart TV ve sessiz iklimlendirme</li>
<li>Arka Bahçe’de her gün 09:30–11:30 kahvaltı, 09:30–02:00 kafe &amp; oda servisi</li>
<li>Evcil hayvan dostu (Pet-Friendly) &amp; bitişikte ücretli özel otopark</li>
<li>Doğrudan rezervasyonda aracı komisyonsuz en iyi fiyat garantisi</li>
</ul>
${facts()}${fq.html}`;
  add('/hakkimizda/', layout({ path: '/hakkimizda/', title: 'Hakkımızda — Moda Suite Hotel & Arka Bahçe, Kadıköy', desc: 'Moda Suite Hotel & Arka Bahçe: Kadıköy Moda’da tarihi binada butik süitler, Arka Bahçe kafe-restoran, 7/24 resepsiyon. Turizm İşletmesi Belgeli Moda Pansiyon.', h1: 'Hakkımızda', heroImg: 'assets/69258.jpg', lead: 'Kadıköy Moda’da tarihi dokuyu modern süit konforuyla buluşturan butik otel ve Arka Bahçe yaşam alanı.', crumbs: [], body, ld: [hotelLd(), fq.ld] }));
}

// ---------- Yabancı dil sayfaları ----------
const ROOM_NAMES = {
  en: { 2: 'Garden Suite with Private Turkish Hammam', 3: 'Moda Boutique Room', 4: 'Street-View Boutique Room', 5: '1-Bedroom Deluxe Suite with Kitchen', 6: '2-Bedroom Family Suite with Kitchen', 7: '1-Bedroom View Suite with Kitchen', 8: '1-Bedroom Corner Deluxe Suite', 9: 'Top-Floor Deluxe Room (King Bed)', 10: '2-Bedroom Rooftop Suite with Terrace & Jacuzzi' },
  ru: { 2: 'Люкс с садом и турецким хамамом', 3: 'Бутик-номер Moda', 4: 'Бутик-номер с видом на улицу', 5: 'Люкс с 1 спальней и кухней', 6: 'Семейный люкс с 2 спальнями и кухней', 7: 'Люкс с 1 спальней, кухней и видом', 8: 'Угловой люкс-делюкс с 1 спальней', 9: 'Делюкс на верхнем этаже (King)', 10: 'Пентхаус: 2 спальни, терраса и джакузи' },
  de: { 2: 'Garten-Suite mit privatem Hamam', 3: 'Moda Boutique-Zimmer', 4: 'Boutique-Zimmer mit Straßenblick', 5: 'Suite mit 1 Schlafzimmer & Küche', 6: 'Familien-Suite mit 2 Schlafzimmern & Küche', 7: 'Aussichts-Suite mit 1 Schlafzimmer & Küche', 8: 'Eck-Deluxe-Suite mit 1 Schlafzimmer', 9: 'Deluxe-Zimmer im obersten Stock (King)', 10: 'Dach-Suite mit 2 Schlafzimmern, Terrasse & Whirlpool' },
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

// ---------- Dedicated English SEO Landing Pages (International Guests) ----------
{
  const enRoomsBody = `<p>Explore all <strong>${SUITES_DATA.length} private boutique suites</strong> at Moda Suite Hotel &amp; Arka Bahçe in Moda, Kadıköy. Every suite includes 1 Gbps Fiber Wi-Fi, silent AC, 4K Smart TV, and daily breakfast option at our courtyard café <em>Arka Bahçe</em>.</p>
<div class="grid">${SUITES_DATA.map((s) => roomCard(s, 'en', ROOM_NAMES.en[s.roomNum])).join('')}</div>
<h2>Direct Booking Advantages</h2>
<ul class="feat">
<li>Best direct rate — zero OTA commission</li>
<li>Exact suite selection guaranteed</li>
<li>Pet-friendly accommodation in Kadıköy</li>
<li>24/7 English WhatsApp &amp; reception support</li>
</ul>`;
  add('/en/rooms/', layout({
    path: '/en/rooms/', lang: 'en',
    title: 'Rooms & Boutique Suites in Kadıköy, Moda | Moda Suite Hotel Istanbul',
    desc: 'Browse all 9 boutique suites in Kadıköy Moda, Istanbul: Garden Suite with Turkish Hammam, 1+1 & 2+1 kitchen apartments, and Rooftop Jacuzzi Suite. Book direct.',
    h1: 'Rooms & Suites — Kadıköy, Moda',
    lead: 'Spacious 1+1, 2+1 and rooftop Jacuzzi suites steps away from the Moda seaside and Kadıköy ferry pier.',
    heroImg: 'assets/hotel/10-numara/teras.jpg',
    crumbs: [['/en/', 'English']],
    body: enRoomsBody,
    ld: [{ ...hotelLd(), description: '9 boutique suites in Kadıköy Moda, Istanbul.' }],
    alternates: [['en', '/en/rooms/'], ['tr', '/odalar/'], ['x-default', '/odalar/']],
  }));

  const enKadikoyFq = faqBlock([
    ['How do I reach the Old City (Sultanahmet / Karaköy) from Kadıköy?', 'Walk 12–15 minutes to the Kadıköy Ferry Pier or take the Nostalgic Tram / M4 Metro; the ferry crosses to Karaköy or Eminönü in about 20 minutes.'],
    ['How far is Sabiha Gökçen Airport (SAW)?', 'About 35–50 minutes by taxi or airport shuttle, or direct via M4 Metro from Kadıköy station.'],
    ['Is breakfast included?', 'Breakfast is served daily 09:30–11:30 in our courtyard café Arka Bahçe and can be added to any direct booking.'],
  ]);
  enKadikoyFq.html = enKadikoyFq.html.replace('Sık sorulan sorular', 'Frequently Asked Questions');
  add('/en/kadikoy-hotel/', layout({
    path: '/en/kadikoy-hotel/', lang: 'en',
    title: 'Hotel in Kadıköy, Istanbul (Asian Side) | Moda Suite Hotel & Arka Bahçe',
    desc: 'Stay in Moda, the cultural and seaside heart of Kadıköy on Istanbul’s Asian side. Boutique suites, courtyard café, 20-min ferry to Old City. Book direct.',
    h1: 'Hotel in Kadıköy — Moda, Istanbul',
    lead: 'Experience Istanbul like a local in Moda: quiet historic street, Nostalgic Tram at the door, and 20-minute ferry access to the European side.',
    heroImg: 'assets/hotel/10-numara/teras.jpg',
    crumbs: [['/en/', 'English']],
    body: `<h2>Why Stay in Kadıköy Moda?</h2>
<p>Moda is Istanbul’s most walkable, café-filled seaside neighbourhood on the Asian side. At <strong>Moda Suite Hotel</strong> (${esc(H.street)}), you are 3–5 minutes on foot from Bahariye Avenue, Kadife Street, and the Moda waterfront, and a short walk from the Kadıköy ferry pier and M4 metro.</p>
<div class="grid">${SUITES_DATA.slice(0, 6).map((s) => roomCard(s, 'en', ROOM_NAMES.en[s.roomNum])).join('')}</div>
${enKadikoyFq.html}`,
    ld: [{ ...hotelLd(), description: 'Boutique hotel in Kadıköy Moda, Istanbul Asian side.' }, enKadikoyFq.ld],
    alternates: [['en', '/en/kadikoy-hotel/'], ['tr', '/kadikoy-otel/'], ['x-default', '/kadikoy-otel/']],
  }));

  const s10 = SUITES_DATA.find((x) => x.roomNum === 10);
  if (s10) {
    add('/en/jacuzzi-suite-istanbul/', layout({
      path: '/en/jacuzzi-suite-istanbul/', lang: 'en',
      title: 'Rooftop Terrace & Jacuzzi Suite in Kadıköy, Istanbul | Moda Suite Hotel',
      desc: 'Private 2-bedroom rooftop penthouse suite with Jacuzzi and panoramic terrace in Moda, Kadıköy, Istanbul. Sleeps up to 6. Book direct.',
      h1: 'Rooftop Terrace & Jacuzzi Suite — Suite 10',
      lead: `${s10.area} • ${ROOM_NAMES.en[10]} • Private Jacuzzi, panoramic terrace, 2 bedrooms and living room.`,
      heroImg: s10.cover,
      crumbs: [['/en/', 'English'], ['/en/rooms/', 'Rooms']],
      book: bookUrl(s10),
      body: `<h2>Private Jacuzzi &amp; Terrace in Moda, Kadıköy</h2>
<p>Suite 10 is our signature ${s10.area} top-floor apartment featuring a private Jacuzzi bathroom, spacious terrace, two separate bedrooms, and full kitchen/living amenities — ideal for couples, small groups, and special occasions in Istanbul.</p>
<div class="gal">${[s10.cover, ...(s10.gallery || [])].filter((v, i, a) => v && a.indexOf(v) === i).map((p, i) => `<img src="${img(p)}" alt="Rooftop Jacuzzi Suite Kadıköy Istanbul — ${i + 1}" loading="${i < 4 ? 'eager' : 'lazy'}" width="460" height="345">`).join('')}</div>`,
      ld: [{ ...hotelLd(), description: 'Rooftop Terrace & Jacuzzi Suite in Kadıköy, Istanbul.' }],
      alternates: [['en', '/en/jacuzzi-suite-istanbul/'], ['tr', '/kadikoy-jakuzili-otel/'], ['x-default', '/kadikoy-jakuzili-otel/']],
    }));
  }

  const kitchenSuites = SUITES_DATA.filter((x) => [5, 6, 7, 8].includes(x.roomNum));
  add('/en/apartments-with-kitchen/', layout({
    path: '/en/apartments-with-kitchen/', lang: 'en',
    title: 'Serviced Apartments with Kitchen in Kadıköy, Istanbul | Moda Suite Hotel',
    desc: '1-bedroom and 2-bedroom serviced apartments with fully equipped kitchens in Moda, Kadıköy. Ideal for families, remote workers & long stays in Istanbul.',
    h1: '1+1 & 2+1 Apartments with Kitchen — Kadıköy',
    lead: 'Fully equipped kitchens, separate living rooms, 1 Gbps Fiber Wi-Fi and 24/7 hotel reception for short or extended stays.',
    heroImg: 'assets/hotel/6-numara/oturma-odasi3.jpg',
    crumbs: [['/en/', 'English'], ['/en/rooms/', 'Rooms']],
    body: `<h2>Spacious Kitchen Suites for Families &amp; Extended Stays</h2>
<p>Enjoy the space of a private Kadıköy apartment combined with 24/7 hotel reception, housekeeping, and Arka Bahçe café service.</p>
<div class="grid">${kitchenSuites.map((s) => roomCard(s, 'en', ROOM_NAMES.en[s.roomNum])).join('')}</div>`,
    ld: [{ ...hotelLd(), description: 'Serviced apartments with kitchen in Kadıköy, Istanbul.' }],
    alternates: [['en', '/en/apartments-with-kitchen/'], ['tr', '/kadikoy-gunluk-kiralik-daire/'], ['x-default', '/kadikoy-gunluk-kiralik-daire/']],
  }));
}

// ---------- Dedicated Russian SEO Landing Pages ----------
{
  const ruRoomsBody = `<p>Все <strong>${SUITES_DATA.length} бутик-люксов</strong> отеля Moda Suite Hotel &amp; Arka Bahçe в районе Мода, Кадыкёй. В каждом номере: оптоволоконный Wi-Fi 1 Гбит/с, тихий кондиционер, Smart TV 4K и завтрак в нашем дворике-кафе <em>Arka Bahçe</em>.</p>
<div class="grid">${SUITES_DATA.map((s) => roomCard(s, 'ru', ROOM_NAMES.ru[s.roomNum])).join('')}</div>
<h2>Преимущества прямого бронирования</h2>
<ul class="feat">
<li>Лучшая цена напрямую — без комиссии агрегаторов</li>
<li>Гарантированный выбор конкретного номера</li>
<li>Можно с питомцами (Pet-Friendly)</li>
<li>Поддержка 24/7 в WhatsApp на русском языке</li>
</ul>`;
  add('/ru/rooms/', layout({
    path: '/ru/rooms/', lang: 'ru',
    title: 'Номера и бутик-люксы в Кадыкёе, Мода | Moda Suite Hotel Стамбул',
    desc: 'Все 9 номеров-люкс в Кадыкёе (Мода, Стамбул): люкс с хамамом, апартаменты 1+1 и 2+1 с кухней, пентхаус с террасой и джакузи. Бронирование напрямую.',
    h1: 'Номера и люксы — Кадыкёй, Мода',
    lead: 'Просторные люксы 1+1, 2+1 и пентхаус с джакузи рядом с набережной Мода и паромом в центр Стамбула.',
    heroImg: 'assets/hotel/10-numara/teras.jpg',
    crumbs: [['/ru/', 'Русский']],
    body: ruRoomsBody,
    ld: [{ ...hotelLd(), description: '9 бутик-люксов в районе Мода, Кадыкёй, Стамбул.' }],
    alternates: [['ru', '/ru/rooms/'], ['en', '/en/rooms/'], ['tr', '/odalar/'], ['x-default', '/odalar/']],
  }));

  add('/ru/kadikoy-hotel/', layout({
    path: '/ru/kadikoy-hotel/', lang: 'ru',
    title: 'Отель в Кадыкёе, Стамбул (азиатская сторона) | Moda Suite Hotel',
    desc: 'Бутик-отель в районе Мода, Кадыкёй на азиатской стороне Стамбула: паром до Каракёй и Эминёню за 20 минут, кафе Arka Bahçe, люксы с кухней и джакузи.',
    h1: 'Отель в Кадыкёе — Мода, Стамбул',
    lead: 'Откройте настоящий Стамбул в самом уютном районе азиатской стороны: море, кофейни, трамвай у входа и 20 минут на пароме до Султанахмета.',
    heroImg: 'assets/hotel/10-numara/teras.jpg',
    crumbs: [['/ru/', 'Русский']],
    body: `<h2>Почему гости выбирают Мода и Кадыкёй?</h2>
<p><strong>Moda Suite Hotel</strong> (${esc(H.street)}) расположен в тихом историческом центре района Мода — в 3–5 минутах пешком от проспекта Бахарие, набережной и в 12 минутах от паромного причала Кадыкёй и метро M4.</p>
<div class="grid">${SUITES_DATA.slice(0, 6).map((s) => roomCard(s, 'ru', ROOM_NAMES.ru[s.roomNum])).join('')}</div>`,
    ld: [{ ...hotelLd(), description: 'Бутик-отель в районе Мода, Кадыкёй, Стамбул.' }],
    alternates: [['ru', '/ru/kadikoy-hotel/'], ['en', '/en/kadikoy-hotel/'], ['tr', '/kadikoy-otel/'], ['x-default', '/kadikoy-otel/']],
  }));

  const s10 = SUITES_DATA.find((x) => x.roomNum === 10);
  if (s10) {
    add('/ru/jacuzzi-suite/', layout({
      path: '/ru/jacuzzi-suite/', lang: 'ru',
      title: 'Люкс с террасой и джакузи в Стамбуле (Кадыкёй) | Moda Suite Hotel',
      desc: 'Двухкомнатный пентхаус с частным джакузи и панорамной террасой в районе Мода, Кадыкёй. До 6 гостей. Прямое бронирование.',
      h1: 'Люкс с террасой и джакузи — Номер 10',
      lead: `${s10.area} • ${ROOM_NAMES.ru[10]} • Частное джакузи, панорамная терраса, 2 спальни и гостиная.`,
      heroImg: s10.cover,
      crumbs: [['/ru/', 'Русский'], ['/ru/rooms/', 'Номера']],
      book: bookUrl(s10),
      body: `<h2>Частное джакузи и терраса в районе Мода</h2>
<p>Номер 10 — наш флагманский пентхаус площадью ${s10.area} с ванной-джакузи, просторной террасой, двумя спальнями и кухней — идеально для романтического отдыха, семьи или компании в Стамбуле.</p>
<div class="gal">${[s10.cover, ...(s10.gallery || [])].filter((v, i, a) => v && a.indexOf(v) === i).map((p, i) => `<img src="${img(p)}" alt="Люкс с джакузи Кадыкёй Стамбул — ${i + 1}" loading="${i < 4 ? 'eager' : 'lazy'}" width="460" height="345">`).join('')}</div>`,
      ld: [{ ...hotelLd(), description: 'Люкс с террасой и джакузи в Кадыкёе, Стамбул.' }],
      alternates: [['ru', '/ru/jacuzzi-suite/'], ['en', '/en/jacuzzi-suite-istanbul/'], ['tr', '/kadikoy-jakuzili-otel/'], ['x-default', '/kadikoy-jakuzili-otel/']],
    }));
  }

  const kitchenSuitesRu = SUITES_DATA.filter((x) => [5, 6, 7, 8].includes(x.roomNum));
  add('/ru/apartments/', layout({
    path: '/ru/apartments/', lang: 'ru',
    title: 'Апартаменты с кухней в Кадыкёе, Стамбул | Moda Suite Hotel',
    desc: 'Апартаменты 1+1 и 2+1 с полностью оборудованной кухней в районе Мода, Кадыкёй. Удобно для семей и длительного проживания в Стамбуле.',
    h1: 'Апартаменты 1+1 и 2+1 с кухней — Кадыкёй',
    lead: 'Полноценная кухня, отдельная гостиная, Wi-Fi 1 Гбит/с и круглосуточный ресепшн для короткого и длительного проживания.',
    heroImg: 'assets/hotel/6-numara/oturma-odasi3.jpg',
    crumbs: [['/ru/', 'Русский'], ['/ru/rooms/', 'Номера']],
    body: `<h2>Просторные люксы с кухней для семьи и работы</h2>
<p>Сочетание домашнего уюта апартаментов в Кадыкёе и сервиса бутик-отеля с кафе <em>Arka Bahçe</em>.</p>
<div class="grid">${kitchenSuitesRu.map((s) => roomCard(s, 'ru', ROOM_NAMES.ru[s.roomNum])).join('')}</div>`,
    ld: [{ ...hotelLd(), description: 'Апартаменты с кухней в Кадыкёе, Стамбул.' }],
    alternates: [['ru', '/ru/apartments/'], ['en', '/en/apartments-with-kitchen/'], ['tr', '/kadikoy-gunluk-kiralik-daire/'], ['x-default', '/kadikoy-gunluk-kiralik-daire/']],
  }));
}

// ---------- Ana sayfa: yapay zeka ve arama botları için okunabilir metin ----------
// ChatGPT, Claude ve Perplexity botları JavaScript çalıştırmaz; React yüklenmeden ana sayfa onlara boş görünüyordu.
// Metin, ziyaretçinin gördüğü bilgilerin aynısıdır ve React açılınca yerini gerçek sayfaya bırakır.
{
  const file = join(DIST, 'index.html');
  const page = readFileSync(file, 'utf8');
  const root = '<div id="root">';
  if (!page.includes(root)) throw new Error('index.html içinde #root bulunamadı');
  const links = [['/odalar/', 'Tüm odalar'], ['/kadikoy-otel/', 'Kadıköy otel'], ['/moda-otel/', 'Moda otel'], ['/kadikoy-jakuzili-otel/', 'Jakuzili süit'], ['/kadikoy-gunluk-kiralik-daire/', 'Mutfaklı günlük daire'], ['/kadikoy-semtleri-ve-ulasim/', 'Semtler ve ulaşım'], ['/galeri/', 'Galeri'], ['/hakkimizda/', 'Hakkımızda'], ['/en/', 'English'], ['/ru/', 'Русский'], ['/de/', 'Deutsch']];
  const text = `<main id="ms-static" style="max-width:860px;margin:0 auto;padding:32px 20px;line-height:1.6">
<h1>Kadıköy Moda’da butik otel: Moda Suite Hotel &amp; Arka Bahçe</h1>
<p>Moda Suite Hotel, İstanbul Kadıköy’de, Moda semtinde (${esc(H.street)}, ${H.postal}) ${SUITES_DATA.length} süitle hizmet veren bağımsız bir butik oteldir. Süreyya Operası ve Bahariye Caddesi 3–5 dakika, Moda sahili 7–8 dakika, Kadıköy vapur iskelesi 12–15 dakika yürüme mesafesindedir. Çiftler için butik odalar, aileler için mutfaklı 1+1 ve 2+1 süitler, özel günler için jakuzili teras süit bulunur. Giriş ${H.checkIn}, çıkış ${H.checkOut}; resepsiyon ve WhatsApp hattı 7/24 açıktır. Google’da ${H.reviews} yorumda ${H.rating} puanı vardır.</p>
<p>Rezervasyon: <a href="${H.phoneHref}">${H.phone}</a> · WhatsApp <a href="https://wa.me/${H.wa}">${H.waPretty}</a> · <a href="mailto:${H.mail}">${H.mail}</a></p>
<h2>Odalar ve süitler</h2><ul>${SUITES_DATA.map((s) => `<li><a href="${roomUrl(s)}">${esc(s.name)}</a>: ${esc(s.area)}, ${esc(s.capacity)}, ${esc(s.beds)}. ${esc(s.tagline)}.</li>`).join('')}</ul>
<h2>Arka Bahçe kafe</h2><p>Otelin içindeki Arka Bahçe her gün 09:30–02:00 arası açıktır. Kahvaltı ${H.breakfast} arasında, kişi başı 400₺’dir; odaya da servis edilir.</p>
<h2>Konum ve ulaşım</h2><ul>${NEARBY.map(([a, b]) => `<li>${esc(a)}: ${esc(b)}</li>`).join('')}</ul>
<h2>Sık sorulan sorular</h2>${BASE_FAQ.map(([q, a]) => `<h3>${esc(q)}</h3><p>${a}</p>`).join('')}
<nav aria-label="Sayfalar">${links.map(([u, n]) => `<a href="${u}">${n}</a>`).join(' · ')}</nav>
</main><noscript><style>#ms-boot{display:none!important}</style></noscript>`;
  if (!page.includes('id="ms-static"')) writeFileSync(file, page.replace(root, `${root}\n${text}`));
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
</head><body style="background:#0c1427;color:#f5f5f4;font-family:system-ui;text-align:center;padding:80px 20px"><p>Sayfa taşındı. <a style="color:#e9b949" href="/">Ana sayfaya git</a></p></body></html>`);

// Site haritası + Görsel Site Haritası (Google Görseller & zengin önizleme): ana sayfa + tüm yeni sayfalar + KVKK
function walkAssets(dir, prefix = 'assets') {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = `${prefix}/${name}`;
    if (statSync(full).isDirectory()) out.push(...walkAssets(full, rel));
    else if (/\.(jpg|jpeg|png|webp)$/i.test(name)) out.push(rel);
  }
  return out;
}
const allAssetImgs = walkAssets(join(ROOT, 'public', 'assets'));
const imgTag = (p, title, caption) =>
  `    <image:image><image:loc>${SITE}${img(p)}</image:loc><image:title>${esc(title)}</image:title><image:caption>${esc(caption || title)}</image:caption></image:image>`;

const pageImgsFor = (u) => {
  if (u === '/') {
    const brandImgs = [
      ['og-preview.jpg', 'Moda Suite Hotel & Arka Bahçe — Kadıköy İstanbul Logo', 'Kadıköy Moda butik otel ve Arka Bahçe kafe-restoran resmi logosu'],
      ['assets/main-logo.jpg', 'Moda Suite Hotel Kadıköy Logo', 'Moda Suite Hotel resmi amblemi'],
      ['assets/glass-emblem-logo.jpg', 'Moda Suite Hotel Cam Amblem Logo', 'Moda Suite Hotel Kadıköy cam amblem logosu'],
      ['assets/Banner.png', 'Moda Suite Hotel & Arka Bahçe Banner', 'Kadıköy Moda butik süitler ve Arka Bahçe banner görseli'],
      ['assets/logo-banner.png', 'Moda Suite Hotel Kadıköy Banner', 'Moda Suite Hotel Kadıköy kurumsal banner'],
      ['assets/brand-logo-wide.jpg', 'Moda Suite Hotel Geniş Logo', 'Moda Suite Hotel geniş marka görseli'],
      ['assets/brand-logo-square.jpg', 'Moda Suite Hotel Kare Logo', 'Moda Suite Hotel kare marka logosu'],
      ['assets/69258.jpg', 'Kadıköy Moda Suite Hotel Dış Görünüm & Atmosfer', 'Moda Suite Hotel Kadıköy Caferağa tarihi sokak görünümü'],
      ['assets/street-sunset-wide.webp', 'Kadıköy Moda Gün Batımı ve Tramvay Sokağı', 'Moda Suite Hotel önünden Kadıköy Moda gün batımı'],
      ['assets/street-sunset-tall.webp', 'Moda Suite Hotel Akşam Görünümü', 'Moda Suite Hotel Kadıköy akşam atmosferi'],
      ['assets/manzara1.webp', 'Kadıköy Moda Manzara 1', 'Kadıköy Moda Suite çevresi ve deniz manzarası'],
      ['assets/manzara2.webp', 'Kadıköy Moda Manzara 2', 'Kadıköy Moda Suite teras ve çevre manzarası'],
    ];
    return brandImgs.filter(([p]) => existsSync(join(ROOT, 'public', p)));
  }
  if (u.startsWith('/odalar/oda-')) {
    const s = SUITES_DATA.find((x) => roomUrl(x) === u);
    if (!s) return [];
    const list = [...new Set([s.cover, ...(s.gallery || [])].filter(Boolean))];
    return list.map((p, i) => [p, `${s.name} — Fotoğraf ${i + 1}`, `${s.name} (${s.area}, ${s.capacity}) — Kadıköy Moda Suite Hotel`]);
  }
  if (u === '/odalar/') {
    return SUITES_DATA.map((s) => [s.cover, `${s.name} — Moda Suite Hotel Kadıköy`, `${s.name} (${s.area})${fromPriceTxt(s) ? ' — ' + fromPriceTxt(s) : ''}`]);
  }
  if (u === '/galeri/') {
    return allAssetImgs
      .filter((p) => !/^assets\/(kbs\.png|logo-|brand-|main-logo|glass-emblem|Banner)/i.test(p))
      .map((p) => [p, `Moda Suite Hotel & Arka Bahçe Kadıköy — ${p.split('/').pop().replace(/\.[^.]+$/, '')}`, 'Kadıköy Moda Suite Hotel süitler, Arka Bahçe ve tesis fotoğrafları']);
  }
  return [];
};

const urls = ['/', ...pages.map(([p]) => p), '/kvkk-aydinlatma-metni.html'];
const prio = (u) => (u === '/' ? '1.0' : /^\/(kadikoy-otel|moda-otel|odalar|en|ru|de|en\/rooms|en\/kadikoy-hotel|ru\/rooms|ru\/kadikoy-hotel)\/$/.test(u) ? '0.9' : u.startsWith('/odalar/') || u.startsWith('/en/') || u.startsWith('/ru/') ? '0.8' : '0.6');
writeFileSync(join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => {
  const imgs = pageImgsFor(u);
  const imgsXml = imgs.length ? '\n' + imgs.map(([p, t, c]) => imgTag(p, t, c)).join('\n') + '\n  ' : '';
  return `  <url><loc>${SITE}${u}</loc><lastmod>${TODAY}</lastmod><priority>${prio(u)}</priority>${imgsXml}</url>`;
}).join('\n')}
</urlset>
`);

const imgEntries = [
  ['/', pageImgsFor('/')],
  ['/galeri/', pageImgsFor('/galeri/')],
  ...SUITES_DATA.map((s) => [roomUrl(s), pageImgsFor(roomUrl(s))]),
];
writeFileSync(join(DIST, 'image-sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${imgEntries.map(([u, imgs]) => `  <url>
    <loc>${SITE}${u}</loc>
${imgs.map(([p, t, c]) => imgTag(p, t, c)).join('\n')}
  </url>`).join('\n')}
</urlset>
`);
const totalImgTags = imgEntries.reduce((a, [, imgs]) => a + imgs.length, 0);
console.log(`SEO: ${pages.length} sayfa + 404 + sitemap (${urls.length} adres) + image-sitemap (${totalImgTags} görsel) yazıldı.`);
