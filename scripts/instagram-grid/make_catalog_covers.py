"""WhatsApp katalog kapakları — Google Haritalar (GBP) şeffaf stili, 1080x1080.
Tam fotoğraf, hafif üst/alt gölge, altın MS logo, altın etiket + italik başlık. Kutu/panel yok.
    python scripts/instagram-grid/make_catalog_covers.py [oda-no ...]
"""
import subprocess, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, 'C:/Users/cakir/Desktop/Instagram-Izgara/meta-reklam-odalar/v6-cesitler/_build')
import make_v6 as M  # oda adları + seçili kahraman fotoğraflar

HERE = Path(__file__).parent
import os
OUT = Path(os.environ.get('OUT_DIR') or 'C:/Users/cakir/Desktop/WhatsApp-Katalog/Kapaklar-seffaf'); OUT.mkdir(parents=True, exist_ok=True)
FONTS = Path('C:/Users/cakir/Desktop/Instagram-Izgara/reklam-filmi/fonts')
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
uri = lambda p: Path(p).resolve().as_uri()
LOGO = uri(HERE / 'logo/ms-logo-navy.svg')
import os
STORY = os.environ.get('FMT') == 'story'
FEED = os.environ.get('FMT') == 'feed'  # Instagram/Facebook akış 4:5
S = 1080; HH = 1920 if STORY else (1350 if FEED else 1080)
SUF = '-story' if STORY else ('-feed' if FEED else '-kapak')
CSS = f'''
@font-face{{font-family:CormI;src:url("{uri(FONTS/'CormorantGaramond-Italic[wght].ttf')}");font-weight:300 700}}
@font-face{{font-family:Jak;src:url("{uri(FONTS/'PlusJakartaSans[wght].ttf')}");font-weight:200 800}}
*{{margin:0;padding:0;box-sizing:border-box}} html,body{{width:{S}px;height:{HH}px;overflow:hidden}}
.s{{position:relative;width:{S}px;height:{HH}px;background:var(--img) var(--pos,center)/cover;filter:saturate(1.06) contrast(1.03)}}
.s:before{{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(8,14,28,.30),transparent 24%,transparent 50%,rgba(8,14,28,.84))}}
.logo{{position:absolute;right:52px;top:{150 if STORY else 46}px;width:180px;height:66px;background:linear-gradient(180deg,#fff3c4,#f3cf6a 35%,#d4a017 65%,#9a6618);
  -webkit-mask:url("{LOGO}") center/contain no-repeat;mask:url("{LOGO}") center/contain no-repeat;filter:drop-shadow(0 4px 10px rgba(0,0,0,.5))}}
.cap{{position:absolute;left:60px;right:60px;bottom:{300 if STORY else 58}px;color:#fff;text-shadow:0 3px 24px rgba(0,0,0,.55)}}
.k{{font-family:Jak;font-weight:600;font-size:20px;letter-spacing:.3em;color:#f3d58a}}
.t{{font-family:CormI;font-weight:500;font-size:80px;line-height:1;margin-top:12px}}
.d{{font-family:Jak;font-weight:500;font-size:25px;margin-top:16px;opacity:.93}}
.p{{font-family:Jak;font-weight:500;font-size:23px;margin-top:10px;color:#f3d58a}} .p b{{font-weight:700}}
.r{{width:96px;height:2px;background:linear-gradient(90deg,#f3cf6a,transparent);margin-top:22px}}
'''
only = sys.argv[1:]
for n, r in M.ROOMS.items():
    if only and n not in only:
        continue
    img, pos = r['A']
    price = '<div class="p"><b>2.500₺</b> başlayan fiyatlarla</div>' if n in M.PRICE_ROOMS and not os.environ.get('NO_PRICE') else ''
    html = (f'<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>{CSS}</style></head><body>'
            f'<div class="s" style="--img:url(\'{uri(M.prep(img))}\');--pos:{pos}"><div class="logo"></div>'
            f'<div class="cap"><div class="k">ODA {n}</div><div class="t">{r["name"].replace("&", "&amp;")}</div>'
            f'<div class="d">{r["area"]} · {r["cap"]}</div>{price}<div class="r"></div></div></div></body></html>')
    p = OUT / f'_oda-{n}.html'; p.write_text(html, encoding='utf-8'); png = OUT / f'oda-{n}.png'
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', f"--force-device-scale-factor={os.environ.get('SCALE') or 1}", '--allow-file-access-from-files',
                    '--virtual-time-budget=4000', f'--window-size={S},{HH}', f'--screenshot={png.resolve()}', p.resolve().as_uri()], check=True, capture_output=True)
    p.unlink()
    Image.open(png).convert('RGB').save(OUT / f'oda-{n}{SUF}.jpg', quality=92); png.unlink()
    print('ok', n, flush=True)
