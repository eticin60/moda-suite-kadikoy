import React, { useEffect, useRef, useState } from 'react';
import { TreePine, Sparkles } from 'lucide-react';

// --- YILBAŞI TAKIMI: tarih kapısı, girlant, süsler, ayraç, geri sayım, havai fişek tuvali ---
// Tüm süsler pointer-events-none + aria-hidden; yalnızca transform/opacity animasyonu.

const IST_OFFSET = 3 * 3600 * 1000; // Türkiye sabit UTC+3

// İstanbul saatiyle yıl / ay / gün
export const istanbulParts = () => {
  const d = new Date(Date.now() + IST_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};

// Sezon: 1 Aralık – 6 Ocak (İstanbul). Tüm yılbaşı süsleri ve açılış ekranı buna bağlı.
export const isNewYearSeason = () => {
  const { m, d } = istanbulParts();
  return m === 12 || (m === 1 && d <= 6);
};

// Hedef yıl (Aralık'ta bir sonraki yıl, Ocak'ta içinde bulunulan yıl)
export const newYearTargetYear = () => {
  const { y, m } = istanbulParts();
  return m === 12 ? y + 1 : y;
};

// Yılbaşı gece yarısı (İstanbul 00:00) epoch ms
// Deneme: ?sayac=70 → sayfa açıldıktan 70 sn sonra yılbaşı gibi davranır (yalnız o pencerede)
const TEST_MS = (() => {
  const s = typeof window === 'undefined' ? 0 : Number(new URLSearchParams(window.location.search).get('sayac'));
  return s > 0 && s <= 3700 ? Date.now() + s * 1000 : 0;
})();
export const newYearTargetMs = () => TEST_MS || Date.UTC(newYearTargetYear(), 0, 1, 0, 0, 0) - IST_OFFSET;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Dört dilde metinler (bilinmeyen dil -> İngilizce)
export const pickLang = (lang) => (['tr', 'en', 'ru', 'de'].includes(lang) ? lang : 'en');

// Sarkan tel + ampul konumları (viewBox yüksekliği = eleman yüksekliği, ölçek 1:1)
const buildWire = (segments, sag) => {
  const bulbs = [];
  let d = 'M0 2';
  for (let s = 0; s < segments; s++) {
    const x0 = (s / segments) * 1100;
    const x1 = ((s + 1) / segments) * 1100;
    d += ` Q ${(x0 + x1) / 2} ${2 + sag * 2} ${x1} 2`;
    [0.28, 0.72].forEach((tt, k) => {
      const y = 2 * ((1 - tt) * (1 - tt) + tt * tt) + (2 + sag * 2) * 2 * tt * (1 - tt);
      bulbs.push({ left: ((s + tt) / segments) * 100, top: y, i: s * 2 + k });
    });
  }
  return { d, bulbs };
};

export const NY_WARM = ['#fff1c2', '#fbbf24', '#fb923c', '#fde68a', '#fecaca', '#f59e0b'];

// ---------------------------------------------------------------------------
// Havai fişek / kar tuvali (tek canvas). mode: 'splash' (kar + havai fişek) | 'burst' (kısa havai fişek) | 'finale' (gece yarısı, uzun)
// ---------------------------------------------------------------------------
const SPARK_COLORS = ['#fbbf24', '#fde68a', '#fff7e0', '#fda4af', '#bae6fd', '#fcd34d'];

export const NewYearCanvas = ({ mode = 'burst', duration = 3000, onEnd, className = '' }) => {
  const ref = useRef(null);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const small = window.innerWidth < 640;
    const dpr = small ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0;
    let h = 0;
    const fit = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener('resize', fit);

    const big = mode === 'finale';
    const perBurst = big ? (small ? 38 : 72) : small ? 22 : 40;
    const sparks = [];
    const rockets = [];
    const flakes = [];
    if (mode === 'splash') {
      const n = small ? 34 : 60;
      for (let i = 0; i < n; i++) {
        flakes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 0.7 + Math.random() * 1.7,
          vy: 0.35 + Math.random() * 0.8,
          ph: Math.random() * 6.28,
          a: 0.25 + Math.random() * 0.45,
        });
      }
    }

    // Fırlatma zamanları (ms, simülasyon saati)
    const schedule =
      mode === 'splash' ? [850, 1350, 1800, 2300]
        : mode === 'finale' ? Array.from({ length: Math.floor(duration / 420) }, (_, i) => i * 420 + (i % 3) * 90)
          : [0, 380, 820, 1300, 1900];
    let nextShot = 0;

    const launch = () => {
      const x = w * (0.14 + Math.random() * 0.72);
      rockets.push({
        x,
        y: h + 8,
        vy: -(6 + Math.random() * 2),
        ty: h * (big ? 0.1 + Math.random() * 0.45 : 0.16 + Math.random() * 0.24),
        color: SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)],
      });
    };

    const explode = (x, y, color) => {
      for (let i = 0; i < perBurst; i++) {
        const a = (i / perBurst) * Math.PI * 2 + Math.random() * 0.2;
        const sp = (1.1 + Math.random() * 2.6) * (big ? 1.7 : 1);
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          decay: 0.011 + Math.random() * 0.009,
          r: (1 + Math.random() * 1.1) * (big ? 1.5 : 1),
          color: Math.random() < 0.65 ? color : SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)],
        });
      }
    };

    let simMs = 0;
    let last = 0;
    let rafId = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      endRef.current?.();
    };

    const tick = (now) => {
      if (document.hidden) {
        rafId = 0; // sekme gizliyken döngü durur
        return;
      }
      const dt = Math.min(2.2, last ? (now - last) / 16.67 : 1);
      last = now;
      simMs += dt * 16.67;

      while (nextShot < schedule.length && simMs >= schedule[nextShot]) {
        launch();
        nextShot += 1;
      }

      ctx.clearRect(0, 0, w, h);

      // yumuşak kar (yalnız açılış ekranı)
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.vy * dt;
        f.x += Math.sin(simMs / 700 + f.ph) * 0.3 * dt;
        if (f.y > h + 4) {
          f.y = -4;
          f.x = Math.random() * w;
        }
        ctx.globalAlpha = f.a;
        ctx.fillStyle = '#eaf6ff';
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.2832);
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'lighter';

      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.y += r.vy * dt;
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y);
        ctx.lineTo(r.x, r.y + 9);
        ctx.stroke();
        if (r.y <= r.ty) {
          explode(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      const fr = Math.pow(0.985, dt);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.vx *= fr;
        s.vy = s.vy * fr + 0.028 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= s.decay * dt;
        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.min(1, s.life * 1.2);
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.r;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x - s.vx * 2.2, s.y - s.vy * 2.2);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      if (mode !== 'splash' && simMs > duration && !sparks.length && !rockets.length) {
        finish();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const onVis = () => {
      if (!document.hidden && !rafId && !finished) {
        last = 0;
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    rafId = requestAnimationFrame(tick);

    // Güvenlik: burst modu en geç duration + 4 sn sonra kapanır
    const safety = mode !== 'splash' ? setTimeout(finish, duration + 4000) : 0;

    return () => {
      finished = true;
      cancelAnimationFrame(rafId);
      clearTimeout(safety);
      window.removeEventListener('resize', fit);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [mode, duration]);

  return <canvas ref={ref} aria-hidden="true" className={`pointer-events-none ${className}`} />;
};

// ---------------------------------------------------------------------------
// Sıcak ışık girlandı + sarkan top/yıldız süsleri
// ---------------------------------------------------------------------------
const GARLAND = buildWire(11, 11);

const HangBauble = ({ kind }) => {
  if (kind === 'star') {
    return (
      <svg width="14" height="26" viewBox="0 0 14 26">
        <line x1="7" y1="0" x2="7" y2="11" stroke="rgba(251,191,36,0.7)" strokeWidth="0.8" />
        <path d="M7 10.5l1.9 4 4.3.5-3.2 2.9.9 4.3L7 20l-3.9 2.2.9-4.3L.8 15l4.3-.5z" fill="#fcd34d" stroke="#b45309" strokeWidth="0.4" />
      </svg>
    );
  }
  const fill = kind === 'red' ? '#b91c1c' : '#d4a017';
  const hi = kind === 'red' ? '#fca5a5' : '#fff3c4';
  return (
    <svg width="14" height="26" viewBox="0 0 14 26">
      <line x1="7" y1="0" x2="7" y2="12" stroke="rgba(251,191,36,0.7)" strokeWidth="0.8" />
      <rect x="5.4" y="11" width="3.2" height="2.2" rx="0.6" fill="#f59e0b" />
      <circle cx="7" cy="18.2" r="5.2" fill={fill} stroke="rgba(0,0,0,0.25)" strokeWidth="0.5" />
      <circle cx="5.2" cy="16.4" r="1.4" fill={hi} opacity="0.75" />
    </svg>
  );
};

const HANGERS = [
  { seg: 0, kind: 'star', dur: 5.2 },
  { seg: 1, kind: 'red', dur: 4.4 },
  { seg: 9, kind: 'gold', dur: 4.9 },
  { seg: 10, kind: 'star', dur: 5.6 },
];

export const NewYearGarland = () => {
  const [on] = useState(() => isNewYearSeason());
  const garlandRef = useRef(null);

  // Kaydırdıkça girlant yumuşakça kaybolur, en üste dönünce geri gelir
  useEffect(() => {
    const el = garlandRef.current;
    if (!el) return undefined;
    let ticking = false;
    const apply = () => {
      ticking = false;
      const p = Math.min(1, (window.scrollY || 0) / 140);
      el.style.opacity = String(1 - p);
      el.style.transform = `translateY(${-14 * p}px)`;
      el.style.display = p >= 1 ? 'none' : ''; // görünmezken ampuller katman tutmasın
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [on]);

  if (!on) return null;
  return (
    <div ref={garlandRef} className="fixed top-0 left-0 right-0 h-[26px] z-[45] pointer-events-none" aria-hidden="true">
      <svg viewBox="0 0 1100 26" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        <path d={GARLAND.d} fill="none" stroke="rgba(41,30,16,0.8)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      {[0, 1, 2].map((g) => (
        <div key={g} className="ny-lights" style={{ animationDelay: `${g * 0.8}s` }}>
          {GARLAND.bulbs.filter((b) => b.i % 3 === g).map((b) => (
            <span key={b.i} className="winter-bulb" style={{ left: `${b.left}%`, top: `${b.top}px`, '--bulb': NY_WARM[b.i % NY_WARM.length] }} />
          ))}
        </div>
      ))}
      {HANGERS.map((hg) => (
        <span
          key={hg.seg}
          className="ny-hang"
          style={{ left: `${((hg.seg + 0.5) / 11) * 100}%`, top: '13px', animationDuration: `${hg.dur}s` }}
        >
          <HangBauble kind={hg.kind} />
        </span>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Çam dalı + kurdele köşe süsü (hero kartı için)
// ---------------------------------------------------------------------------
const pineNeedles = (() => {
  // sapın boyunca iki yana kısa iğne yaprakları
  const x0 = 4;
  const y0 = 6;
  const x1 = 100;
  const y1 = 66;
  const ang = Math.atan2(y1 - y0, x1 - x0);
  let dark = '';
  let light = '';
  for (let k = 1; k <= 13; k++) {
    const t = k / 13;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    const len = 17 * (1 - t * 0.45);
    [-1, 1].forEach((sgn) => {
      const a = ang + sgn * 0.95;
      const dx = Math.cos(a) * len;
      const dy = Math.sin(a) * len;
      dark += `M${px.toFixed(1)} ${py.toFixed(1)}l${dx.toFixed(1)} ${dy.toFixed(1)}`;
      if (k % 2 === 0) {
        const a2 = ang + sgn * 0.55;
        light += `M${px.toFixed(1)} ${py.toFixed(1)}l${(Math.cos(a2) * len * 0.75).toFixed(1)} ${(Math.sin(a2) * len * 0.75).toFixed(1)}`;
      }
    });
  }
  return { dark, light };
})();

export const NewYearHeroOrnaments = () => {
  const [on] = useState(() => isNewYearSeason());
  if (!on) return null;
  const corner = (
    <svg viewBox="0 0 110 80" className="w-full h-full" fill="none">
      <path d="M4 6 Q 56 14 100 66" stroke="#4a3520" strokeWidth="2.2" strokeLinecap="round" />
      <path d={pineNeedles.dark} stroke="#256b4a" strokeWidth="2.3" strokeLinecap="round" />
      <path d={pineNeedles.light} stroke="#4ea677" strokeWidth="1.5" strokeLinecap="round" opacity="0.8" />
      <circle cx="46" cy="30" r="3.4" fill="#b91c1c" />
      <circle cx="64" cy="43" r="3" fill="#b91c1c" />
      <circle cx="82" cy="56" r="2.6" fill="#d4a017" />
      <ellipse cx="55" cy="38" rx="3.6" ry="5.2" fill="#8a5a2b" transform="rotate(-35 55 38)" />
      <g transform="translate(18 14)">
        <path d="M0 0C-12-9-16 8 0 0Z" fill="#b91c1c" stroke="#fbbf24" strokeWidth="0.8" />
        <path d="M0 0C12-9 16 8 0 0Z" fill="#b91c1c" stroke="#fbbf24" strokeWidth="0.8" />
        <path d="M-1 2L-8 20L-3 17L0 23Z" fill="#991b1b" />
        <path d="M1 2L8 19L3 17L0 23Z" fill="#991b1b" />
        <circle cx="0" cy="0" r="2.6" fill="#dc2626" stroke="#fbbf24" strokeWidth="0.7" />
      </g>
    </svg>
  );
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none select-none absolute top-0 left-0 w-[88px] h-[64px] sm:w-[122px] sm:h-[88px] opacity-90">
        {corner}
      </div>
      <div aria-hidden="true" className="pointer-events-none select-none absolute top-0 right-0 w-[88px] h-[64px] sm:w-[122px] sm:h-[88px] opacity-90 -scale-x-100">
        {corner}
      </div>
    </>
  );
};

// Başlık kartları için küçük çam dalı + yıldız
export const NewYearSprig = ({ className = 'absolute top-0 left-5 w-16 h-5' }) => {
  const [on] = useState(() => isNewYearSeason());
  if (!on) return null;
  let needles = '';
  for (let k = 0; k < 11; k++) {
    const x = 6 + k * 6.4;
    const up = k % 2 === 0 ? -1 : 1;
    needles += `M${x.toFixed(1)} 12l${(3.4).toFixed(1)} ${(up * 6.5).toFixed(1)}M${x.toFixed(1)} 12l${(-1.2).toFixed(1)} ${(-up * 6).toFixed(1)}`;
  }
  return (
    <svg aria-hidden="true" viewBox="0 0 80 24" className={`pointer-events-none select-none ${className}`} fill="none">
      <path d="M2 12H76" stroke="#4a3520" strokeWidth="1.4" strokeLinecap="round" />
      <path d={needles} stroke="#256b4a" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="30" cy="12" r="2" fill="#b91c1c" />
      <circle cx="52" cy="12" r="1.8" fill="#d4a017" />
      <path d="M72 2.2l1.4 3 3.2.4-2.4 2.1.7 3.2-2.9-1.7-2.9 1.7.7-3.2-2.4-2.1 3.2-.4z" fill="#fcd34d" />
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Oda kartı peri ışıkları (ince tel + sıcak minik ampuller)
// ---------------------------------------------------------------------------
const CARD_WIRE = buildWire(5, 4);

export const NewYearCardLights = () => {
  const [on] = useState(() => isNewYearSeason());
  if (!on) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute top-0 left-0 right-0 h-[14px] z-10 overflow-hidden">
      <svg viewBox="0 0 1100 14" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        <path d={CARD_WIRE.d} fill="none" stroke="rgba(15,23,42,0.7)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      {[0, 1].map((g) => (
        <div key={g} className="ny-lights" style={{ animationDelay: `${g * 1.3}s` }}>
          {CARD_WIRE.bulbs.filter((b) => b.i % 2 === g).map((b) => (
            <span key={b.i} className="ny-fairy" style={{ left: `${b.left}%`, top: `${b.top}px`, '--bulb': NY_WARM[(b.i + 1) % 4] }} />
          ))}
        </div>
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Bölümler arası altın ayraç (yıldızlı)
// ---------------------------------------------------------------------------
export const NewYearDivider = () => {
  const [on] = useState(() => isNewYearSeason());
  if (!on) return null;
  const star = (s, o = 1) => (
    <svg viewBox="0 0 20 20" width={s} height={s} fill="#fcd34d" opacity={o}>
      <path d="M10 1l2.4 5.6 6 .6-4.5 4 1.3 6L10 14.2 4.8 17.2l1.3-6-4.5-4 6-.6z" />
    </svg>
  );
  return (
    <div aria-hidden="true" className="relative z-20 pointer-events-none select-none flex items-center justify-center gap-3 px-8 max-w-xl mx-auto h-6">
      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-amber-300/45 to-amber-300/10" />
      <span className="flex items-center gap-2">
        {star(8, 0.6)}
        {star(13)}
        {star(8, 0.6)}
      </span>
      <span className="h-px flex-1 bg-gradient-to-l from-transparent via-amber-300/45 to-amber-300/10" />
    </div>
  );
};

// ---------------------------------------------------------------------------
// Geri sayım + gece yarısı "Mutlu Yıllar" durumu + kısa havai fişek
// ---------------------------------------------------------------------------
const countText = (lang, rem) => {
  const L = pickLang(lang);
  const day = 86400000;
  if (rem > day) {
    const d = Math.ceil(rem / day);
    if (L === 'tr') return `Yılbaşına ${d} gün kaldı`;
    if (L === 'ru') return `До Нового года ${d} дн.`;
    if (L === 'de') return `Noch ${d} ${d === 1 ? 'Tag' : 'Tage'} bis Neujahr`;
    return `${d} ${d === 1 ? 'day' : 'days'} until New Year`;
  }
  const hh = Math.floor(rem / 3600000);
  const mm = Math.floor((rem % 3600000) / 60000);
  const ss = Math.floor((rem % 60000) / 1000);
  const clock = rem >= 3600000 ? `${hh}|${mm}` : `${mm}|${ss}`;
  const [a, b] = clock.split('|');
  const big = rem >= 3600000;
  if (L === 'tr') return big ? `Yılbaşına ${a} sa ${b} dk kaldı` : `Yılbaşına ${a} dk ${b} sn kaldı`;
  if (L === 'ru') return big ? `До Нового года ${a} ч ${b} мин` : `До Нового года ${a} мин ${b} с`;
  if (L === 'de') return big ? `Noch ${a} Std ${b} Min bis Neujahr` : `Noch ${a} Min ${b} Sek bis Neujahr`;
  return big ? `${a}h ${b}m until New Year` : `${a}m ${b}s until New Year`;
};

export const happyText = (lang, year) => {
  const L = pickLang(lang);
  if (L === 'tr') return `Mutlu Yıllar ${year}`;
  if (L === 'ru') return `С Новым ${year} годом`;
  if (L === 'de') return `Frohes neues Jahr ${year}`;
  return `Happy New Year ${year}`;
};

export const countdownState = () => {
  if (!isNewYearSeason()) return { mode: 'off' };
  const rem = newYearTargetMs() - Date.now();
  if (rem > 0) return { mode: 'count', rem };
  return TEST_MS || istanbulParts().d <= 2 ? { mode: 'happy', rem: 0 } : { mode: 'off', rem: 0 };
};

export const NewYearCountdown = ({ lang }) => {
  const [, setTick] = useState(0);
  const [burst, setBurst] = useState(false);
  const st = countdownState();
  const prevMode = useRef(st.mode);
  const mounted = useRef(false);

  // Kendi kendini zamanlayan sayaç: son saatte saniyelik, aksi halde 30 sn; gece yarısına tam denk gelir
  useEffect(() => {
    let timer = 0;
    const loop = () => {
      const s = countdownState();
      setTick((n) => n + 1);
      if (s.mode === 'off') return;
      let delay = 30000;
      if (s.mode === 'count') delay = s.rem <= 3600000 ? 1000 : Math.min(30000, s.rem + 50);
      else delay = 60000;
      if (s.mode === 'count') delay = Math.max(250, Math.min(delay, s.rem + 50));
      timer = setTimeout(loop, delay);
    };
    timer = setTimeout(loop, 1000);
    return () => clearTimeout(timer);
  }, []);

  // Ocak'ta ilk açılış (oturumda bir kez) -> kısa havai fişek. Gece yarısının kendisi: NewYearFinale.jsx
  useEffect(() => {
    if (prefersReducedMotion()) {
      prevMode.current = st.mode;
      mounted.current = true;
      return undefined;
    }
    let t = 0;
    if (!mounted.current) {
      mounted.current = true;
      if (st.mode === 'happy') {
        let seen = false;
        try {
          seen = sessionStorage.getItem('ms_ny_burst') === '1';
          sessionStorage.setItem('ms_ny_burst', '1');
        } catch {
          seen = false;
        }
        if (!seen) t = setTimeout(() => setBurst(true), 3400); // açılış ekranı bittikten sonra
      }
    }
    prevMode.current = st.mode;
    return () => clearTimeout(t);
  }, [st.mode]);

  if (st.mode === 'off') return burst ? <NewYearCanvas mode="burst" duration={2800} onEnd={() => setBurst(false)} className="fixed inset-0 w-full h-full z-[41]" /> : null;

  const happy = st.mode === 'happy';
  const text = happy ? happyText(lang, newYearTargetYear()) : countText(lang, st.rem);
  return (
    <>
      {burst && <NewYearCanvas mode="burst" duration={2800} onEnd={() => setBurst(false)} className="fixed inset-0 w-full h-full z-[41]" />}
      <div className="fixed left-3 bottom-3 sm:left-5 sm:bottom-5 z-40 pointer-events-none">
        <div className="winter-countdown flex items-center gap-2 px-3.5 py-2 rounded-full text-[11px] sm:text-xs font-semibold text-sky-50 liquid-glass-pill">
          <TreePine className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
          <span>{text}</span>
          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
        </div>
      </div>
    </>
  );
};
