import React, { useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Compass, MapPin, Navigation, Footprints, Train, Ship, Coffee, Sparkles } from 'lucide-react';

const STOPS = [
  {
    id: 'hotel',
    walkMin: 0,
    badgeTr: 'Başlangıç Noktası',
    badgeEn: 'Starting Point',
    titleTr: 'Kadıköy Moda Suit Hotel & Arka Bahçe',
    titleEn: 'Kadıköy Moda Suit Hotel & Arka Bahçe',
    descTr: 'Caferağa Mah., Rıza Paşa Sok. No:33 — Moda’nın kalbindeki sessiz ve lüks üssünüz.',
    descEn: 'Caferağa, Rıza Paşa St. No:33 — Your peaceful luxury base in the heart of Moda.',
    accent: 'from-amber-400/25 via-amber-500/10 to-transparent border-amber-400/50',
    icon: Sparkles,
    mapUrl: 'https://maps.app.goo.gl/u4JCWSmk3KDNT2WeA',
  },
  {
    id: 'bahariye',
    walkMin: 3,
    badgeTr: '3 dk Yürüme',
    badgeEn: '3 min Walk',
    titleTr: 'Bahariye Caddesi & Nostaljik Tramvay',
    titleEn: 'Bahariye Street & Nostalgic Tram',
    descTr: 'Tarihi Süreyya Operası, butik mağazalar, sanat galerileri ve ikonik T3 Moda tramvayı.',
    descEn: 'Historic Süreyya Opera House, boutique shops, galleries & the iconic T3 Moda tram.',
    accent: 'from-rose-400/20 via-rose-500/10 to-transparent border-rose-400/40',
    icon: Coffee,
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Bahariye+Caddesi+Kadikoy',
  },
  {
    id: 'moda-sahil',
    walkMin: 6,
    badgeTr: '6 dk Yürüme',
    badgeEn: '6 min Walk',
    titleTr: 'Moda Sahili & Tarihi Çay Bahçesi',
    titleEn: 'Moda Coastline & Seaside Tea Garden',
    descTr: 'Marmara Denizi ve Tarihi Yarımada gün batımı manzarası eşliğinde sahil yürüyüşü.',
    descEn: 'Scenic seaside promenade with sunset views overlooking the Old City & Marmara Sea.',
    accent: 'from-emerald-400/25 via-emerald-500/10 to-transparent border-emerald-400/45',
    icon: Footprints,
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Moda+Sahil+Parki+Kadikoy',
  },
  {
    id: 'vapur',
    walkMin: 7,
    badgeTr: '7 dk Yürüme',
    badgeEn: '7 min Walk',
    titleTr: 'Kadıköy Vapur İskelesi (Karaköy / Beşiktaş / Eminönü)',
    titleEn: 'Kadıköy Ferry Pier (Karaköy / Beşiktaş / Old City)',
    descTr: '20 dakikada Boğaz havasıyla Avrupa Yakası’na ve Tarihi Yarımada’ya keyifli geçiş.',
    descEn: '20-minute scenic ferry ride across the Bosphorus to Karaköy, Beşiktaş & Sultanahmet.',
    accent: 'from-sky-400/25 via-sky-500/10 to-transparent border-sky-400/45',
    icon: Ship,
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Kadikoy+Vapur+Iskelesi',
  },
  {
    id: 'marmaray',
    walkMin: 8,
    badgeTr: '8 dk Yürüme',
    badgeEn: '8 min Walk',
    titleTr: 'Metro (M4) & Marmaray Ayrılık Çeşmesi',
    titleEn: 'Metro (M4) & Marmaray Rail Connection',
    descTr: 'Sabiha Gökçen Havalimanı (M4), Taksim ve Sirkeci/Sultanahmet’e hızlı raylı ulaşım.',
    descEn: 'Direct rail access to Sabiha Gökçen Airport (M4), Taksim & Sultanahmet.',
    accent: 'from-indigo-400/25 via-indigo-500/10 to-transparent border-indigo-400/45',
    icon: Train,
    mapUrl: 'https://www.google.com/maps/search/?api=1&query=Kadikoy+Metro+Istasyonu',
  },
];

function StopCard3D({ stop, index, lang }) {
  const cardRef = useRef(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const { scrollYProgress } = useScroll({ target: cardRef, offset: ['start end', 'end start'] });
  const zRotate = useTransform(scrollYProgress, [0, 0.5, 1], [index % 2 === 0 ? 7 : -7, 0, index % 2 === 0 ? -5 : 5]);
  const scale = useTransform(scrollYProgress, [0, 0.5, 1], [0.92, 1.02, 0.94]);
  const yShift = useTransform(scrollYProgress, [0, 0.5, 1], [28, 0, -18]);
  const Icon = stop.icon;

  const handleMove = (e) => {
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 10, ry: x * 12 });
  };

  return (
    <motion.div
      ref={cardRef}
      style={{ perspective: 1100, y: yShift, scale, rotateX: zRotate }}
      onMouseMove={handleMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      className="relative"
    >
      <div
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transformStyle: 'preserve-3d',
          transition: 'transform 160ms ease-out',
        }}
        className={`rounded-3xl bg-gradient-to-br ${stop.accent} bg-[#0e192f]/90 border p-4 sm:p-5 shadow-2xl backdrop-blur-md`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3" style={{ transform: 'translateZ(20px)' }}>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-amber-300 shrink-0 shadow-lg">
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold uppercase tracking-wider">
                  {lang === 'en' ? stop.badgeEn : stop.badgeTr}
                </span>
                <span className="text-[10px] text-gray-400 font-mono">0{index + 1}</span>
              </div>
              <h3 className="font-serif text-base sm:text-lg font-bold text-white mt-1">
                {lang === 'en' ? stop.titleEn : stop.titleTr}
              </h3>
              <p className="text-xs text-gray-300 mt-1 leading-relaxed">
                {lang === 'en' ? stop.descEn : stop.descTr}
              </p>
            </div>
          </div>
          <a
            href={stop.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-amber-400 hover:text-slate-950 border border-white/20 text-white text-[11px] font-bold flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>{lang === 'en' ? 'Route' : 'Yol Tarifi'}</span>
          </a>
        </div>
      </div>
    </motion.div>
  );
}

export default function Moda3DTouristGuide() {
  const [lang, setLang] = useState('tr');
  const containerRef = useRef(null);
  const { scrollYProgress } = useScroll({ target: containerRef, offset: ['start end', 'end start'] });
  const routeHeight = useTransform(scrollYProgress, [0.1, 0.9], ['0%', '100%']);

  return (
    <section ref={containerRef} className="rounded-3xl bg-gradient-to-b from-[#0f1b33]/95 via-[#0b1324]/95 to-[#090f1d]/95 border border-amber-400/30 p-5 sm:p-7 space-y-5 shadow-2xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-amber-300 font-bold flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" /> {lang === 'en' ? '3D Interactive Walking Guide' : '3D İnteraktif Yürüyüş Rehberi'}
          </div>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-white mt-1">
            {lang === 'en' ? 'Explore Kadıköy & Moda from Your Suite' : 'Moda & Kadıköy Mini Keşif Rotası'}
          </h2>
          <p className="text-xs text-gray-300 mt-0.5">
            {lang === 'en'
              ? 'Scroll down to travel along our real walking route — tap any stop for instant Google Maps directions.'
              : 'Aşağı kaydırdıkça otelimizden başlayan gerçek yürüyüş rotasını 3 boyutlu deneyimleyin.'}
          </p>
        </div>
        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/15 text-[11px] font-bold">
          <button type="button" onClick={() => setLang('tr')} className={`px-3 py-1 rounded-lg ${lang === 'tr' ? 'bg-amber-400 text-slate-950' : 'text-gray-300'}`}>🇹🇷 TR</button>
          <button type="button" onClick={() => setLang('en')} className={`px-3 py-1 rounded-lg ${lang === 'en' ? 'bg-amber-400 text-slate-950' : 'text-gray-300'}`}>🇬🇧 EN</button>
        </div>
      </div>

      <div className="relative pl-5 sm:pl-7 space-y-4">
        <div className="absolute left-1.5 sm:left-2.5 top-2 bottom-2 w-1 rounded-full bg-white/10 overflow-hidden">
          <motion.div style={{ height: routeHeight }} className="w-full bg-gradient-to-b from-amber-400 via-emerald-400 to-sky-400 rounded-full" />
        </div>
        {STOPS.map((stop, idx) => (
          <div key={stop.id} className="relative">
            <span className="absolute -left-[22px] sm:-left-[26px] top-6 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-[#0b1324] shadow" />
            <StopCard3D stop={stop} index={idx} lang={lang} />
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between text-[11px] text-gray-400 pt-2 border-t border-white/10">
        <span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-amber-400" /> Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy</span>
        <span>{lang === 'en' ? 'All within 3–8 min walk' : 'Tümü 3–8 dk yürüme mesafesinde'}</span>
      </div>
    </section>
  );
}
