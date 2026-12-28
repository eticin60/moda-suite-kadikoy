import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { NewYearCanvas, isNewYearSeason, pickLang, prefersReducedMotion } from './NewYearKit';
import { IS_LITE, stageGate } from '../utils/perfGate';

// Yılbaşı hikâyesi: ekran sabit kalır, sayfa kaydıkça kar maymunu 6'yı götürüp 7'yi getirir.
// Akıcılık kuralı: kaydırma olayı DİNLENMEZ, kare başına iş yapılmaz. Hangi sahnede olduğumuzu IntersectionObserver
// söyler; geçiş yalnız opacity/transform ile (ekran kartında) yapılır. Resimler bölüme yaklaşınca iner.

const FRAMES = 9;
const STEP = 38; // her sahnenin kaydırma payı (svh)

const TEXT = {
  tr: {
    aria: 'Yılbaşı hikâyesi', skip: 'Hikâyeyi geç', rooms: 'Tüm odalar',
    lines: ['2026’ya el sallıyoruz.', 'Güzel bir yıldı, vedalaşmak biraz zor.', 'Ama 6’nın gitme vakti geldi.', 'Biraz daha çek, az kaldı.', 'Peki bu boşluk kimin?', '7 yerine geçiyor.', 'Hoş geldin 2027!', 'Küçük bir mola hak etti.', 'Yeni yılın ilk günlerini Kadıköy’de, sıcacık bir odada geçirin.'],
    cta: (d) => `${d} için boş odaları gör`, ctaPlain: 'Boş odaları gör',
    events: 'Yeni yıla nerede girmek istersiniz?', free: (d) => `İlk boş gece: ${d}`, busy: 'Önümüzdeki 30 gün dolu', garden: 'Arka Bahçe’yi gez',
    cards: ['Şömineli salon, Oda 2', 'Jakuzili teras süiti, Oda 10', 'Deluxe süit, Oda 5', 'Huzurlu geceler, Oda 7', 'Arka Bahçe'],
  },
  en: {
    aria: 'New Year story', skip: 'Skip the story', rooms: 'All rooms',
    lines: ['Waving goodbye to 2026.', 'It was a good year. Parting is a little hard.', 'But it is time for the 6 to go.', 'One more pull, almost there.', 'So who does this gap belong to?', 'The 7 takes its place.', 'Welcome, 2027!', 'Somebody has earned a short nap.', 'Spend the first days of the year in Kadıköy, in a warm room.'],
    cta: (d) => `See free rooms for ${d}`, ctaPlain: 'See free rooms',
    events: 'Where would you like to start the year?', free: (d) => `First free night: ${d}`, busy: 'Booked for the next 30 days', garden: 'See the Garden',
    cards: ['Fireplace lounge, Room 2', 'Terrace suite with jacuzzi, Room 10', 'Deluxe suite, Room 5', 'Quiet nights, Room 7', 'The Back Garden'],
  },
  ru: {
    aria: 'Новогодняя история', skip: 'Пропустить', rooms: 'Все номера',
    lines: ['Машем рукой 2026 году.', 'Хороший был год, прощаться немного грустно.', 'Но шестёрке пора уходить.', 'Ещё чуть-чуть, почти готово.', 'А чьё это место?', 'Семёрка встаёт на своё место.', 'Здравствуй, 2027!', 'Кто-то заслужил короткий отдых.', 'Встретьте первые дни года в Кадыкёе, в тёплом номере.'],
    cta: (d) => `Свободные номера на ${d}`, ctaPlain: 'Свободные номера',
    events: 'Где вы хотите начать год?', free: (d) => `Первая свободная ночь: ${d}`, busy: 'Ближайшие 30 дней заняты', garden: 'Посмотреть сад',
    cards: ['Гостиная с камином, номер 2', 'Люкс с террасой и джакузи, номер 10', 'Делюкс, номер 5', 'Спокойные ночи, номер 7', 'Сад Арка Бахче'],
  },
  de: {
    aria: 'Neujahrsgeschichte', skip: 'Überspringen', rooms: 'Alle Zimmer',
    lines: ['Wir winken 2026 zum Abschied.', 'Es war ein gutes Jahr, der Abschied fällt schwer.', 'Aber die 6 muss jetzt gehen.', 'Noch ein Ruck, gleich geschafft.', 'Wem gehört diese Lücke?', 'Die 7 nimmt ihren Platz ein.', 'Willkommen, 2027!', 'Da hat sich jemand eine Pause verdient.', 'Verbringen Sie die ersten Tage des Jahres in Kadıköy, in einem warmen Zimmer.'],
    cta: (d) => `Freie Zimmer für ${d}`, ctaPlain: 'Freie Zimmer ansehen',
    events: 'Wo möchten Sie ins neue Jahr starten?', free: (d) => `Erste freie Nacht: ${d}`, busy: 'In den nächsten 30 Tagen belegt', garden: 'Garten ansehen',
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

const canPin = () => typeof window !== 'undefined' && typeof IntersectionObserver !== 'undefined' && !prefersReducedMotion()
  && window.CSS?.supports?.('overflow-x', 'clip') && window.CSS.supports('height', '1svh') && window.innerHeight >= 520;

export default function NewYearStory({ lang, offerNight, onOffer }) {
  const l = TEXT[pickLang(lang)];
  const [pin] = useState(canPin);
  const [near, setNear] = useState(false);
  const [active, setActive] = useState(pin ? 0 : FRAMES - 1);
  const [burst, setBurst] = useState(false);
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
    const cover = new IntersectionObserver(([e]) => { stageGate.covered = e.intersectionRatio >= 0.985; }, { threshold: [0, 0.985, 1] });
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
      <div ref={stage} className={`nys-stage ${pin ? 'nys-pin' : ''}`}>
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
              className="nys-frame" style={{ opacity: i <= active ? 1 : 0, visibility: Math.abs(i - active) <= 2 ? 'visible' : 'hidden' }} />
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
    </section>
  );
}

const CARDS = [
  { img: 26, room: '2' }, { img: 25, room: '10' }, { img: 24, room: '5' }, { img: 22, room: '7' }, { img: 27, room: null },
];

/** Kırmızı yılbaşı kartları: ekrana girince bir kez, sırayla açılır. firstFree(oda) → 'YYYY-AA-GG' | '' */
export function NewYearEvents({ lang, firstFree, onRoom, onGarden }) {
  const l = TEXT[pickLang(lang)];
  const ref = useRef(null);
  const [on, setOn] = useState(false);
  const season = isNewYearSeason();
  const nights = useMemo(() => (season ? CARDS.map((c) => (c.room ? firstFree(c.room) : '')) : []), [firstFree, season]);
  useEffect(() => {
    if (!season || !ref.current || typeof IntersectionObserver === 'undefined') { setOn(true); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { rootMargin: '0px 0px -12% 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [season]);
  if (!season) return null;
  return (
    <section ref={ref} aria-labelledby="ny-events" className={`nye relative z-20 mx-auto max-w-7xl py-8 sm:py-12 ${on ? 'is-on' : ''}`}>
      <h2 id="ny-events" className="px-4 font-serif text-2xl font-bold text-white sm:px-8 sm:text-3xl">{l.events}</h2>
      <ul className="nye-row mt-5">
        {CARDS.map((c, i) => (
          <li key={c.img} className="nye-card" style={{ '--i': i }}>
            <button type="button" onClick={() => (c.room ? onRoom(c.room, nights[i]) : onGarden())} className="group block w-full rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300">
              <img src={`assets/yilbasi/afis/${c.img}.webp`} alt="" loading="lazy" decoding="async" width="540" height="720" className="aspect-[3/4] w-full rounded-2xl object-cover" />
              <span className="mt-2.5 block text-sm font-bold text-white">{l.cards[i]}</span>
              <span className="mt-0.5 block text-xs text-amber-200 underline-offset-4 group-hover:underline">{c.room ? (nights[i] ? l.free(nightLabel(nights[i], lang)) : l.busy) : l.garden}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
