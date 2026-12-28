import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Pause, Play } from 'lucide-react';
import { NewYearCanvas, isNewYearSeason, pickLang, prefersReducedMotion } from './NewYearKit';
import { IS_LITE, stageGate } from '../utils/perfGate';

// Yılbaşı hikâyesi: ekran sabit kalır, sayfa kaydıkça kar maymunu 6'yı götürüp 7'yi getirir.
// Akıcılık kuralı: kaydırma olayı DİNLENMEZ, kare başına iş yapılmaz. Hangi sahnede olduğumuzu IntersectionObserver
// söyler; geçiş yalnız opacity/transform ile (ekran kartında) yapılır. Resimler bölüme yaklaşınca iner.
// Bölümün kendi zemini yoktur: kenarları saydam resimler ve ışık katmanları sitenin arka planının üstünde erir.

const FRAMES = 9;
const STEP = 38; // her sahnenin kaydırma payı (svh)

const TEXT = {
  tr: {
    aria: 'Yılbaşı hikâyesi', skip: 'Hikâyeyi geç', rooms: 'Tüm odalar',
    lines: ['2026’ya el sallıyoruz.', 'Güzel bir yıldı, vedalaşmak biraz zor.', 'Ama 6’nın gitme vakti geldi.', 'Biraz daha çek, az kaldı.', 'Peki bu boşluk kimin?', '7 yerine geçiyor.', 'Hoş geldin 2027!', 'Küçük bir mola hak etti.', 'Yeni yılın ilk günlerini Kadıköy’de, sıcacık bir odada geçirin.'],
    cta: (d) => `${d} için boş odaları gör`, ctaPlain: 'Boş odaları gör',
    events: 'Yeni yıla nerede girmek istersiniz?', free: (d) => `İlk boş gece: ${d}`, busy: 'Önümüzdeki 30 gün dolu', garden: 'Arka Bahçe’yi gez', pause: 'Kaymayı durdur', play: 'Kaydır',
    cards: ['Şömineli salon, Oda 2', 'Jakuzili teras süiti, Oda 10', 'Deluxe süit, Oda 5', 'Huzurlu geceler, Oda 7', 'Arka Bahçe'],
  },
  en: {
    aria: 'New Year story', skip: 'Skip the story', rooms: 'All rooms',
    lines: ['Waving goodbye to 2026.', 'It was a good year. Parting is a little hard.', 'But it is time for the 6 to go.', 'One more pull, almost there.', 'So who does this gap belong to?', 'The 7 takes its place.', 'Welcome, 2027!', 'Somebody has earned a short nap.', 'Spend the first days of the year in Kadıköy, in a warm room.'],
    cta: (d) => `See free rooms for ${d}`, ctaPlain: 'See free rooms',
    events: 'Where would you like to start the year?', free: (d) => `First free night: ${d}`, busy: 'Booked for the next 30 days', garden: 'See the Garden', pause: 'Pause', play: 'Play',
    cards: ['Fireplace lounge, Room 2', 'Terrace suite with jacuzzi, Room 10', 'Deluxe suite, Room 5', 'Quiet nights, Room 7', 'The Back Garden'],
  },
  ru: {
    aria: 'Новогодняя история', skip: 'Пропустить', rooms: 'Все номера',
    lines: ['Машем рукой 2026 году.', 'Хороший был год, прощаться немного грустно.', 'Но шестёрке пора уходить.', 'Ещё чуть-чуть, почти готово.', 'А чьё это место?', 'Семёрка встаёт на своё место.', 'Здравствуй, 2027!', 'Кто-то заслужил короткий отдых.', 'Встретьте первые дни года в Кадыкёе, в тёплом номере.'],
    cta: (d) => `Свободные номера на ${d}`, ctaPlain: 'Свободные номера',
    events: 'Где вы хотите начать год?', free: (d) => `Первая свободная ночь: ${d}`, busy: 'Ближайшие 30 дней заняты', garden: 'Посмотреть сад', pause: 'Остановить', play: 'Запустить',
    cards: ['Гостиная с камином, номер 2', 'Люкс с террасой и джакузи, номер 10', 'Делюкс, номер 5', 'Спокойные ночи, номер 7', 'Сад Арка Бахче'],
  },
  de: {
    aria: 'Neujahrsgeschichte', skip: 'Überspringen', rooms: 'Alle Zimmer',
    lines: ['Wir winken 2026 zum Abschied.', 'Es war ein gutes Jahr, der Abschied fällt schwer.', 'Aber die 6 muss jetzt gehen.', 'Noch ein Ruck, gleich geschafft.', 'Wem gehört diese Lücke?', 'Die 7 nimmt ihren Platz ein.', 'Willkommen, 2027!', 'Da hat sich jemand eine Pause verdient.', 'Verbringen Sie die ersten Tage des Jahres in Kadıköy, in einem warmen Zimmer.'],
    cta: (d) => `Freie Zimmer für ${d}`, ctaPlain: 'Freie Zimmer ansehen',
    events: 'Wo möchten Sie ins neue Jahr starten?', free: (d) => `Erste freie Nacht: ${d}`, busy: 'In den nächsten 30 Tagen belegt', garden: 'Garten ansehen', pause: 'Anhalten', play: 'Abspielen',
    cards: ['Kaminsalon, Zimmer 2', 'Terrassensuite mit Whirlpool, Zimmer 10', 'Deluxe-Suite, Zimmer 5', 'Ruhige Nächte, Zimmer 7', 'Der Garten'],
  },
};

// Intl biçimleyici kurmak pahalı: dil başına bir kez kurulur, sonuç saklanır
const labels = new Map();
const formats = {};
export const nightLabel = (iso, lang) => {
  const code = pickLang(lang);
  const key = `${code}|${iso}`;
  if (!labels.has(key)) {
    formats[code] = formats[code] || new Intl.DateTimeFormat({ tr: 'tr-TR', en: 'en-GB', ru: 'ru-RU', de: 'de-DE' }[code], { day: 'numeric', month: 'long', timeZone: 'UTC' });
    labels.set(key, formats[code].format(new Date(`${iso}T12:00:00Z`)));
  }
  return labels.get(key);
};

// Yükselen ışık zerreleri (telefonda yok, akıcılığı düşürüyor): yeri ve hızı sabit, yalnız transform/opacity oynar
const EMBERS = Array.from({ length: IS_LITE ? 0 : 10 }, (_, i) => ({
  left: `${(i * 37 + 9) % 100}%`, '--d': `${7 + (i * 5) % 6}s`, '--w': `${-(i * 1.7) % 9}s`, '--x': `${((i * 29) % 90) - 45}px`, '--s': 0.6 + ((i * 7) % 5) / 5,
}));

const canPin = () => typeof window !== 'undefined' && typeof IntersectionObserver !== 'undefined' && !prefersReducedMotion()
  && window.CSS?.supports?.('overflow-x', 'clip') && window.CSS.supports('height', '1svh') && window.innerHeight >= 520;

export default function NewYearStory({ lang, offerNight, onOffer }) {
  const l = TEXT[pickLang(lang)];
  const [pin] = useState(canPin);
  const [near, setNear] = useState(false);
  const [active, setActive] = useState(pin ? 0 : FRAMES - 1);
  const [burst, setBurst] = useState(false);
  const [inView, setInView] = useState(false);
  const burstDone = useRef(false);
  const root = useRef(null);
  const stage = useRef(null);
  const season = isNewYearSeason();

  useEffect(() => {
    if (!season || !root.current || typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const load = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); load.disconnect(); } }, { rootMargin: '120% 0px' });
    load.observe(root.current);
    if (!pin) return () => load.disconnect();
    // Ekranın ortasından geçen basamak = görünen sahne
    const steps = new IntersectionObserver((list) => {
      const hit = list.filter((e) => e.isIntersecting).pop();
      if (hit) setActive(Number(hit.target.dataset.step));
    }, { rootMargin: '-50% 0px -50% 0px' });
    root.current.querySelectorAll('[data-step]').forEach((el) => steps.observe(el));
    // Sahne ekranı tamamen kaplayınca arkadaki 3D sahne çizilmez
    const cover = new IntersectionObserver(([e]) => { stageGate.covered = e.intersectionRatio >= 0.985; setInView(e.intersectionRatio > 0.3); }, { threshold: [0, 0.3, 0.985, 1] });
    cover.observe(stage.current);
    return () => { load.disconnect(); steps.disconnect(); cover.disconnect(); stageGate.covered = false; };
  }, [pin, season]);

  useEffect(() => {
    if (pin && active === 6 && !burstDone.current) { burstDone.current = true; setBurst(true); }
  }, [active, pin]);

  if (!season) return null;
  const last = active === FRAMES - 1;
  const skip = () => {
    const end = root.current.getBoundingClientRect().bottom + window.scrollY;
    window.scrollTo({ top: end, behavior: 'auto' });
  };
  return (
    <section ref={root} aria-label={l.aria} className="nys relative z-20" style={pin ? { height: `${100 + STEP * FRAMES}svh` } : undefined}>
      {pin && Array.from({ length: FRAMES }, (_, i) => (
        <i key={i} data-step={i} aria-hidden="true" className="pointer-events-none absolute left-0 w-px" style={{ top: i === 0 ? 0 : `${50 + STEP * i}svh`, height: i === 0 ? `${50 + STEP}svh` : i === FRAMES - 1 ? `${STEP + 50}svh` : `${STEP}svh` }} />
      ))}
      <div ref={stage} className={`nys-stage ${pin ? 'nys-pin' : ''} ${inView ? 'is-in' : ''}`}>
        <div className="nys-scene">
        {near && (
          <div className="nys-amb" aria-hidden="true">
            <img src="assets/yilbasi/hikaye/isik-eski.webp" alt="" style={{ opacity: active < 5 ? 0.62 : 0 }} />
            <img src="assets/yilbasi/hikaye/isik-yeni.webp" alt="" style={{ opacity: active < 5 ? 0 : 0.78 }} />
            <b className={active < 3 ? 'is-on' : 'is-gone'}>2026</b>
            <b className={active < 5 ? '' : 'is-on'}>2027</b>
            {pin && EMBERS.map((s, i) => <i key={i} style={s} />)}
            {pin && active === 6 && <u />}
          </div>
        )}
        <div className="nys-text">
          <p key={active} className="nys-line font-serif" aria-hidden={pin ? 'true' : undefined}>{l.lines[active]}</p>
          {/* Ekran okuyucu hikâyeyi tek seferde duyar */}
          {pin && <p className="sr-only">{l.lines.join(' ')}</p>}
          <div className={`nys-cta ${last ? 'is-on' : ''}`} inert={last ? undefined : ''}>
            <button type="button" onClick={onOffer} className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-amber-400 px-5 text-sm font-bold text-stone-950 hover:bg-amber-300">
              {offerNight ? l.cta(nightLabel(offerNight, lang)) : l.ctaPlain} <ArrowUpRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="nys-film" aria-hidden="true">
          {near && Array.from({ length: FRAMES }, (_, i) => (pin || i === FRAMES - 1) && (
            <img key={i} src={`assets/yilbasi/hikaye/${i + 1}${IS_LITE ? '-m' : ''}.webp`} alt="" decoding="async" width={IS_LITE ? 600 : 870} height={IS_LITE ? 800 : 1160}
              className={`nys-frame ${i === active ? 'is-on' : ''}`} />
          ))}
        </div>
        {pin && (
          <div className="nys-foot">
            <span className="nys-bar"><b style={{ transform: `scaleX(${(active + 1) / FRAMES})` }} /></span>
            {!last && <button type="button" onClick={skip} className="min-h-[44px] px-2 text-xs text-stone-300 underline underline-offset-4 hover:text-white">{l.skip}</button>}
          </div>
        )}
        {burst && <NewYearCanvas mode="burst" duration={2600} onEnd={() => setBurst(false)} className="pointer-events-none absolute inset-0 h-full w-full" />}
        </div>
      </div>
    </section>
  );
}

const CARDS = [
  { img: 26, room: '2' }, { img: 25, room: '10' }, { img: 24, room: '5' }, { img: 22, room: '7' }, { img: 27, room: null },
];

/** Kırmızı yılbaşı kartları: kendiliğinden kayar, parmakla sürüklenir. firstFree(oda) → 'YYYY-AA-GG' | '' */
export function NewYearEvents({ lang, firstFree, onRoom, onGarden }) {
  const l = TEXT[pickLang(lang)];
  const ref = useRef(null);
  const row = useRef(null);
  const track = useRef(null);
  const [on, setOn] = useState(false);
  const [paused, setPaused] = useState(false);
  const [glide] = useState(() => typeof window !== 'undefined' && !prefersReducedMotion() && typeof IntersectionObserver !== 'undefined');
  const [sets] = useState(() => (glide ? Math.ceil((typeof window === 'undefined' ? 0 : window.innerWidth) / 1100) + 1 : 1));
  const dragged = useRef(false);
  const season = isNewYearSeason();
  const nights = useMemo(() => (season ? CARDS.map((c) => (c.room ? firstFree(c.room) : '')) : []), [firstFree, season]);

  // Kayma: tek transform; ekranda değilken, üzerindeyken, odaktayken veya durdurulunca çalışmaz.
  useEffect(() => {
    const box = row.current;
    const el = track.current;
    if (!season || !ref.current) { setOn(true); return undefined; }
    if (typeof IntersectionObserver === 'undefined') { setOn(true); return undefined; }
    let x = 0, v = 0, last = 0, raf = 0, seen = false, hold = false, drag = null, period = 1;
    const measure = () => { period = Math.max(1, el.children[CARDS.length]?.offsetLeft - el.children[0].offsetLeft || 1); };
    const draw = () => { x = ((x % period) + period) % period; el.style.transform = `translate3d(${-x}px,0,0)`; };
    const tick = (now) => {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
      last = now;
      v *= Math.exp(-3.2 * dt); // sürüklemeden kalan hız yavaşça söner
      if (!drag) { x += (v + (hold || paused ? 0 : 30)) * dt; draw(); }
      raf = !drag && (Math.abs(v) > 2 || !(hold || paused)) ? requestAnimationFrame(tick) : 0;
    };
    const run = () => { if (glide && seen && !document.hidden && !raf) { last = 0; raf = requestAnimationFrame(tick); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (seen) { setOn(true); run(); } else stop();
    }, { rootMargin: '0px 0px -12% 0px' });
    io.observe(ref.current);
    if (!glide) return () => io.disconnect();
    measure();
    const down = (e) => { if (e.button) return; drag = { id: e.pointerId, from: e.clientX, x, px: e.clientX, pt: e.timeStamp }; dragged.current = false; v = 0; };
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.from;
      if (!dragged.current && Math.abs(dx) < 7) return;
      if (!dragged.current) { dragged.current = true; box.setPointerCapture?.(drag.id); }
      const dt = Math.max(1, e.timeStamp - drag.pt);
      v = 0.7 * v + 0.3 * (-(e.clientX - drag.px) / dt) * 1000;
      drag.px = e.clientX; drag.pt = e.timeStamp;
      x = drag.x - dx; draw();
    };
    const up = () => { if (!drag) return; drag = null; v = Math.max(-1600, Math.min(1600, v)); run(); };
    const enter = (e) => { if (e.pointerType === 'mouse') hold = true; };
    const leave = (e) => { if (e.pointerType === 'mouse') { hold = false; run(); } };
    const focus = (e) => { // klavyeyle gelinen kart görünür kalsın
      if (!e.target.matches?.(':focus-visible')) return;
      hold = true; v = 0; box.scrollLeft = 0; x = e.target.closest('li').offsetLeft - 16; draw();
    };
    const blur = () => { hold = false; run(); };
    const click = (e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false; } };
    const on2 = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['pointerenter', enter], ['pointerleave', leave], ['focusin', focus], ['focusout', blur]];
    on2.forEach(([n, f]) => box.addEventListener(n, f));
    box.addEventListener('click', click, true);
    window.addEventListener('resize', measure);
    document.addEventListener('visibilitychange', run);
    return () => {
      io.disconnect(); stop();
      on2.forEach(([n, f]) => box.removeEventListener(n, f));
      box.removeEventListener('click', click, true);
      window.removeEventListener('resize', measure);
      document.removeEventListener('visibilitychange', run);
    };
  }, [season, glide, paused]);

  if (!season) return null;
  return (
    <section ref={ref} aria-labelledby="ny-events" className={`nye relative z-20 py-8 sm:py-12 ${on ? 'is-on' : ''}`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 sm:px-8">
        <h2 id="ny-events" className="font-serif text-2xl font-bold text-white sm:text-3xl">{l.events}</h2>
        {glide && (
          <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? l.play : l.pause} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/20 bg-white/10 text-white hover:bg-white/20">
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        )}
      </div>
      <div ref={row} className={`mt-5 ${glide ? 'nye-glide' : 'nye-scroll'}`}>
        <ul ref={track} className="nye-row">
          {Array.from({ length: sets }, (_, k) => CARDS.map((c, i) => (
            <li key={`${k}-${c.img}`} className="nye-card" style={{ '--i': Math.min(i + k * CARDS.length, 7) }} aria-hidden={k ? 'true' : undefined}>
              <button type="button" tabIndex={k ? -1 : undefined} onClick={() => (c.room ? onRoom(c.room, nights[i]) : onGarden())} className="group block w-full rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300">
                <img src={`assets/yilbasi/afis/${c.img}.webp`} alt="" loading="lazy" decoding="async" draggable="false" width="540" height="720" className="aspect-[3/4] w-full rounded-2xl object-cover" />
                <span className="mt-2.5 block text-sm font-bold text-white">{l.cards[i]}</span>
                <span className="mt-0.5 block text-xs text-amber-200 underline-offset-4 group-hover:underline">{c.room ? (nights[i] ? l.free(nightLabel(nights[i], lang)) : l.busy) : l.garden}</span>
              </button>
            </li>
          )))}
        </ul>
      </div>
    </section>
  );
}
