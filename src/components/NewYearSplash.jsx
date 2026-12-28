import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NewYearCanvas, NY_WARM, newYearTargetMs, newYearTargetYear, pickLang, prefersReducedMotion } from './NewYearKit';

// --- YILBAŞI AÇILIŞ EKRANI: gece mavisi + altın, ışık dizisi, 2027, havai fişek (en fazla 3 sn) ---
// Sezon dışında App.jsx klasik açılış ekranına döner; bu bileşen sezon kontrolünü App'e bırakır.

const MAIN = { tr: 'Mutlu Yıllar', en: 'Happy New Year', ru: 'С Новым годом', de: 'Frohes neues Jahr' };
const PRE = {
  tr: (y) => `${y}'ye merhaba`,
  en: (y) => `Hello ${y}`,
  ru: (y) => `Здравствуй, ${y}`,
  de: (y) => `Hallo ${y}`,
};
const POST = {
  tr: (y) => `Hoş geldin ${y}`,
  en: (y) => `Welcome ${y}`,
  ru: (y) => `Добро пожаловать в ${y}`,
  de: (y) => `Willkommen ${y}`,
};

// Üst tel + 18 ampul (SVG yolu + konumlar bir kez hesaplanır)
const BULB_COUNT = 9; // segment sayısı -> 18 ampul
const WIRE = (() => {
  const sag = 9;
  const bulbs = [];
  let d = 'M0 2';
  for (let s = 0; s < BULB_COUNT; s++) {
    const x0 = (s / BULB_COUNT) * 1100;
    const x1 = ((s + 1) / BULB_COUNT) * 1100;
    d += ` Q ${(x0 + x1) / 2} ${2 + sag * 2} ${x1} 2`;
    [0.28, 0.72].forEach((tt, k) => {
      const y = 2 * ((1 - tt) * (1 - tt) + tt * tt) + (2 + sag * 2) * 2 * tt * (1 - tt);
      bulbs.push({ left: ((s + tt) / BULB_COUNT) * 100, top: y, i: s * 2 + k });
    });
  }
  return { d, bulbs };
})();

const STARS = [
  [8, 14], [19, 6], [31, 18], [44, 9], [57, 15], [68, 7], [79, 17], [91, 10],
  [12, 34], [26, 41], [74, 38], [88, 44], [6, 58], [93, 62],
];

const NewYearSplash = ({ lang = 'tr', onDone, durationMs = 3000 }) => {
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const dur = reduced ? 1500 : durationMs;
  const year = newYearTargetYear();
  const L = pickLang(lang);
  const midnightPassed = Date.now() >= newYearTargetMs();
  const sub = (midnightPassed ? POST : PRE)[L](year);
  const [closing, setClosing] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const t = setTimeout(() => doneRef.current?.(), dur);
    const t2 = setTimeout(() => setClosing(true), Math.max(0, dur - 350));
    const onKey = (e) => {
      if (e.key === 'Escape') doneRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
      window.removeEventListener('keydown', onKey);
    };
  }, [dur]);

  const still = reduced ? ' ny-still' : '';

  return (
    <div
      role="dialog"
      aria-label="Moda Suite Hotel"
      onClick={() => doneRef.current?.()}
      className={`fixed inset-0 z-[200] flex items-center justify-center p-6 cursor-pointer select-none overflow-hidden ny-splash${still}${closing ? ' ny-splash-out' : ''}`}
      style={{ '--ny-dur': `${dur}ms` }}
    >
      {/* Gece gökyüzü */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_55%,rgba(251,191,36,0.16),transparent_70%),linear-gradient(180deg,#0a1226_0%,#101c3a_55%,#0b1428_100%)]" />
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
        {STARS.map(([x, y], i) => (
          <span key={i} className="ny-star" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${(i * 0.31) % 2.2}s` }} />
        ))}
      </div>

      {/* Kar + havai fişek tek canvas (hareket azaltma açıksa çizilmez) */}
      {!reduced && <NewYearCanvas mode="splash" className="absolute inset-0 w-full h-full" />}

      {/* Sırayla yanan ışık dizisi */}
      <div aria-hidden="true" className="absolute top-0 left-0 right-0 h-[40px] pointer-events-none">
        <svg viewBox="0 0 1100 40" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <path d={WIRE.d} fill="none" stroke="rgba(120,90,40,0.55)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
        </svg>
        {WIRE.bulbs.map((b) => (
          <span
            key={b.i}
            className="ny-splash-bulb"
            style={{ left: `${b.left}%`, top: `${b.top}px`, '--bulb': NY_WARM[b.i % NY_WARM.length], '--d': `${b.i * 55}ms` }}
          />
        ))}
      </div>

      <div className="relative z-10 flex flex-col items-center gap-2.5 text-center">
        <img
          src="assets/yilbasi/logo-yilbasi.webp"
          alt="Moda Suite Hotel"
          width="480"
          height="480"
          className="w-40 h-40 sm:w-44 sm:h-44 rounded-[28px] object-cover border-2 border-amber-400/70 shadow-[0_10px_34px_rgba(245,158,11,0.32)]"
        />
        <div className="font-serif text-xl sm:text-2xl font-bold tracking-[0.22em] text-white">MODA SUITE HOTEL</div>

        <div className="ny-year-wrap mt-1">
          <svg viewBox="0 0 300 100" className="w-[210px] sm:w-[270px] h-auto" aria-hidden="true">
            <defs>
              <linearGradient id="nyGold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fde9a0" />
                <stop offset="0.55" stopColor="#fbbf24" />
                <stop offset="1" stopColor="#b9770e" />
              </linearGradient>
              <linearGradient id="nySweepG" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#fff" stopOpacity="0" />
                <stop offset="0.5" stopColor="#fff" stopOpacity="0.95" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
              <clipPath id="nyYearClip">
                <text x="150" y="80" textAnchor="middle" fontSize="92" fontWeight="700" fontFamily="'Cormorant Garamond', Georgia, serif">
                  {year}
                </text>
              </clipPath>
            </defs>
            <text x="150" y="80" textAnchor="middle" fontSize="92" fontWeight="700" fontFamily="'Cormorant Garamond', Georgia, serif" fill="url(#nyGold)">
              {year}
            </text>
            {!reduced && (
              <g clipPath="url(#nyYearClip)">
                <rect className="ny-sweep" x="-70" y="0" width="60" height="100" fill="url(#nySweepG)" />
              </g>
            )}
          </svg>
        </div>

        <div className="ny-greet font-serif text-2xl sm:text-3xl font-semibold text-amber-100 tracking-wide">{MAIN[L]}</div>
        <div className="ny-sub text-[11px] sm:text-xs tracking-[0.2em] uppercase text-amber-300/90">{sub}</div>

        <div className="w-40 h-1 rounded-full bg-white/15 overflow-hidden mt-2">
          <div className="ny-progress h-full w-full rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400" />
        </div>
      </div>
    </div>
  );
};

export default NewYearSplash;
