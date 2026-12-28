import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { NewYearCanvas, countdownState, happyText, newYearTargetYear, pickLang, prefersReducedMotion } from './NewYearKit';

// 31 Aralık gecesi: son 1 saatte sayaç kartı, son 60 saniyede tam ekran saydam geri sayım, 00.00'da havai fişek.
// Arka plan karartılmaz, site hep görünür; katman tıklamaları engellemez. Deneme: siteyi ?sayac=70 ile açın.
const HOUR = 3600000;
const T = {
  tr: { left: (y) => `${y} yılına kalan`, close: 'Sayacı kapat' },
  en: { left: (y) => `Until ${y}`, close: 'Close countdown' },
  ru: { left: (y) => `До ${y} года`, close: 'Закрыть отсчёт' },
  de: { left: (y) => `Bis ${y}`, close: 'Countdown schließen' },
};
const two = (n) => String(n).padStart(2, '0');

export default function NewYearFinale({ lang, blocked, onMidnight }) {
  const t = T[pickLang(lang)];
  const [now, setNow] = useState(countdownState);
  const [closedCard, setClosedCard] = useState(false);
  const [closedFull, setClosedFull] = useState(false);
  const [party, setParty] = useState('off'); // off | on | out
  const prev = useRef(now.mode);
  const midnight = useRef(onMidnight);
  midnight.current = onMidnight;
  const calm = prefersReducedMotion();

  useEffect(() => {
    let timer = 0;
    const loop = () => {
      const s = countdownState();
      setNow(s);
      if (s.mode !== 'count') return;
      timer = setTimeout(loop, s.rem > HOUR ? Math.min(60000, s.rem - HOUR + 20) : (s.rem % 1000) + 15);
    };
    loop();
    const wake = () => { if (!document.hidden) { clearTimeout(timer); loop(); } };
    document.addEventListener('visibilitychange', wake);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, []);

  useEffect(() => {
    if (prev.current === 'count' && now.mode === 'happy') { setParty('on'); midnight.current?.(); }
    prev.current = now.mode;
  }, [now.mode]);
  useEffect(() => {
    if (party === 'off') return undefined;
    const id = setTimeout(() => setParty(party === 'on' ? 'out' : 'off'), party === 'on' ? 13000 : 1600);
    return () => clearTimeout(id);
  }, [party]);

  const year = newYearTargetYear();
  if (party !== 'off') {
    return (
      <div className={`nyf ${party === 'out' ? 'is-out' : ''}`}>
        {!calm && <NewYearCanvas mode="finale" duration={12500} className="absolute inset-0 h-full w-full" />}
        {!blocked && !closedFull && <><p className="nyf-num nyf-year" aria-hidden="true">{year}</p><p className="nyf-sub" role="status">{happyText(lang, year)}</p></>}
      </div>
    );
  }
  if (now.mode !== 'count' || now.rem > HOUR || blocked) return null;
  const sec = Math.ceil(now.rem / 1000);
  if (sec <= 60 && !closedFull) {
    return (
      <div className={`nyf ${sec <= 10 ? 'is-last' : ''}`}>
        {!calm && <i key={`r${sec}`} className="nyf-ring" aria-hidden="true" />}
        <p className="nyf-sub nyf-top">{t.left(year)}</p>
        <p key={sec} className="nyf-num" role="timer" aria-live="off">{sec}</p>
        <button type="button" onClick={() => setClosedFull(true)} aria-label={t.close} className="nyf-x"><X className="h-5 w-5" /></button>
      </div>
    );
  }
  if (closedCard || sec <= 60) return null;
  return (
    <div className="nyf-card" role="timer" aria-live="off" aria-label={t.left(year)}>
      <span className="text-[12px] font-semibold text-amber-100">{t.left(year)}</span>
      <span className="font-serif text-[40px] font-bold leading-none tabular-nums text-white sm:text-[52px]">{two(Math.floor(sec / 60))}:{two(sec % 60)}</span>
      <button type="button" onClick={() => setClosedCard(true)} aria-label={t.close} className="absolute right-0 top-0 grid h-11 w-11 place-items-center text-stone-200 hover:text-white"><X className="h-4 w-4" /></button>
    </div>
  );
}
