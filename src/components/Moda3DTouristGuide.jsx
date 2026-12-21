import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { motion } from 'framer-motion';
import { Compass, MapPin, Navigation, Footprints, Train, Ship, Coffee, Sparkles } from 'lucide-react';

const STOPS = [
  {
    id: 'hotel',
    walkMin: 0,
    pos: [0, 0, 0],
    color: 0xfbbf24,
    badgeTr: 'Başlangıç Noktası',
    badgeEn: 'Starting Point',
    titleTr: 'Kadıköy Moda Suite Hotel & Arka Bahçe',
    titleEn: 'Kadıköy Moda Suite Hotel & Arka Bahçe',
    descTr: 'Caferağa Mah., Rıza Paşa Sok. No:33 — Moda’nın kalbindeki sessiz ve lüks üssünüz.',
    descEn: 'Caferağa, Rıza Paşa St. No:33 — Your peaceful luxury base in the heart of Moda.',
    accent: 'from-amber-400/25 via-amber-500/10 to-transparent border-amber-400/50',
    icon: Sparkles,
    mapUrl: 'https://maps.app.goo.gl/u4JCWSmk3KDNT2WeA',
  },
  {
    id: 'bahariye',
    walkMin: 3,
    pos: [2.8, 0, -2.4],
    color: 0xfb7185,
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
    pos: [-3.8, 0, 3.2],
    color: 0x34d399,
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
    pos: [-5.4, 0, -3.5],
    color: 0x38bdf8,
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
    pos: [5.0, 0, -5.0],
    color: 0x818cf8,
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

function ModaThreeCanvas({ activeIdx }) {
  const mountRef = useRef(null);
  const targetIdxRef = useRef(activeIdx);
  targetIdxRef.current = activeIdx;

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return undefined;
    const width = el.clientWidth || 720;
    const height = 340;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070d1a);
    scene.fog = new THREE.FogExp2(0x070d1a, 0.042);

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    camera.position.set(0, 6.5, 9.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.7));
    const dirLight = new THREE.DirectionalLight(0xfde68a, 1.4);
    dirLight.position.set(8, 14, 6);
    scene.add(dirLight);

    // Grid / Kadikoy urban ground
    const grid = new THREE.GridHelper(28, 28, 0x1e3a5f, 0x111c33);
    scene.add(grid);

    // Marmara Sea animated water strip on the left/front
    const seaGeo = new THREE.PlaneGeometry(14, 28, 20, 20);
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x0c4a6e, roughness: 0.25, metalness: 0.6, transparent: true, opacity: 0.78 });
    const sea = new THREE.Mesh(seaGeo, seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(-10.5, -0.05, 0);
    scene.add(sea);

    // Glowing walking route curves from hotel to each stop
    const origin = new THREE.Vector3(0, 0.08, 0);
    const beacons = [];
    STOPS.forEach((st, idx) => {
      const p = new THREE.Vector3(st.pos[0], 0, st.pos[2]);
      const h = idx === 0 ? 1.8 : 1.05;
      const bldg = new THREE.Mesh(
        new THREE.BoxGeometry(idx === 0 ? 1.15 : 0.75, h, idx === 0 ? 1.15 : 0.75),
        new THREE.MeshStandardMaterial({ color: st.color, emissive: st.color, emissiveIntensity: idx === 0 ? 0.45 : 0.22, roughness: 0.3, metalness: 0.5 })
      );
      bldg.position.set(p.x, h / 2, p.z);
      scene.add(bldg);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 0.9, 32),
        new THREE.MeshBasicMaterial({ color: st.color, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, 0.04, p.z);
      scene.add(ring);
      beacons.push({ bldg, ring, basePos: p });

      if (idx > 0) {
        const mid = origin.clone().lerp(p, 0.5);
        mid.y = 0.35;
        const curve = new THREE.QuadraticBezierCurve3(origin, mid, new THREE.Vector3(p.x, 0.08, p.z));
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 24, 0.05, 8, false),
          new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: 0.7 })
        );
        scene.add(tube);
      }
    });

    // Moving 3D ferry on Marmara Sea
    const ferry = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.35, 1.3),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x38bdf8, emissiveIntensity: 0.35 })
    );
    scene.add(ferry);

    let rafId = 0;
    const lookTarget = new THREE.Vector3(0, 0.6, 0);
    const desiredCam = new THREE.Vector3(0, 5.2, 6.8);
    const desiredLook = new THREE.Vector3(0, 0.6, 0);

    const animate = (t) => {
      rafId = requestAnimationFrame(animate);
      const sec = t * 0.001;
      const activeStop = STOPS[targetIdxRef.current] || STOPS[0];
      desiredLook.set(activeStop.pos[0], 0.7, activeStop.pos[2]);
      desiredCam.set(activeStop.pos[0] + Math.sin(sec * 0.35) * 1.4, 4.4, activeStop.pos[2] + 5.6);

      camera.position.lerp(desiredCam, 0.055);
      lookTarget.lerp(desiredLook, 0.07);
      camera.lookAt(lookTarget);

      beacons.forEach((b, i) => {
        const isSel = i === targetIdxRef.current;
        const pulse = 1 + Math.sin(sec * 3.2 + i) * (isSel ? 0.18 : 0.06);
        b.ring.scale.set(pulse, pulse, 1);
        b.bldg.material.emissiveIntensity = isSel ? 0.65 : 0.22;
      });

      ferry.position.set(-7.5 + Math.sin(sec * 0.4) * 0.4, 0.22, ((sec * 1.1) % 18) - 9);
      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(animate);

    const onResize = () => {
      if (!el) return;
      const w = el.clientWidth || 720;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, []);

  return <div ref={mountRef} className="w-full h-[340px] rounded-2xl overflow-hidden border border-amber-400/30 shadow-2xl" />;
}

export default function Moda3DTouristGuide() {
  const [lang, setLang] = useState('tr');
  const [activeIdx, setActiveIdx] = useState(0);

  return (
    <section className="rounded-3xl bg-gradient-to-b from-[#0f1b33]/95 via-[#0b1324]/95 to-[#090f1d]/95 border border-amber-400/35 p-5 sm:p-7 space-y-5 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-amber-300 font-bold flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5" /> {lang === 'en' ? 'Interactive 3D WebGL Neighborhood Fly-Through' : 'Gerçek 3D WebGL Moda & Kadıköy Keşif Haritası'}
          </div>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-white mt-1">
            {lang === 'en' ? 'Explore Kadıköy & Moda in 3D' : 'Moda & Kadıköy 3 Boyutlu Keşif Rotası'}
          </h2>
          <p className="text-xs text-gray-300 mt-0.5">
            {lang === 'en'
              ? 'Select any landmark below to fly the 3D camera directly there and open walking directions.'
              : 'Aşağıdaki duraklardan birine dokunun, 3 boyutlu kamera sizi doğrudan o noktaya uçursun.'}
          </p>
        </div>
        <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/15 text-[11px] font-bold">
          <button type="button" onClick={() => setLang('tr')} className={`px-3 py-1 rounded-lg ${lang === 'tr' ? 'bg-amber-400 text-slate-950' : 'text-gray-300'}`}>🇹🇷 TR</button>
          <button type="button" onClick={() => setLang('en')} className={`px-3 py-1 rounded-lg ${lang === 'en' ? 'bg-amber-400 text-slate-950' : 'text-gray-300'}`}>🇬🇧 EN</button>
        </div>
      </div>

      <ModaThreeCanvas activeIdx={activeIdx} />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {STOPS.map((stop, idx) => {
          const Icon = stop.icon;
          const isSel = idx === activeIdx;
          return (
            <motion.div
              key={stop.id}
              whileHover={{ scale: 1.02, y: -2 }}
              onClick={() => setActiveIdx(idx)}
              className={`cursor-pointer rounded-2xl bg-gradient-to-br ${stop.accent} border p-4 space-y-2 transition-all ${
                isSel ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-500/20' : 'opacity-85 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold uppercase">
                  {lang === 'en' ? stop.badgeEn : stop.badgeTr}
                </span>
                <Icon className="w-4 h-4 text-amber-300" />
              </div>
              <h3 className="font-serif text-sm font-bold text-white">
                {lang === 'en' ? stop.titleEn : stop.titleTr}
              </h3>
              <p className="text-[11px] text-gray-300 leading-relaxed">
                {lang === 'en' ? stop.descEn : stop.descTr}
              </p>
              <div className="pt-1 flex items-center justify-between">
                <span className="text-[10px] text-amber-200 font-semibold">
                  {isSel ? (lang === 'en' ? '● 3D Camera Focused' : '● 3D Kamera Odaklı') : (lang === 'en' ? 'Tap to Fly 3D' : '3D Odaklan')}
                </span>
                <a
                  href={stop.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-amber-400 hover:text-slate-950 text-white text-[10px] font-bold flex items-center gap-1"
                >
                  <Navigation className="w-3 h-3" /> {lang === 'en' ? 'Maps' : 'Yol Tarifi'}
                </a>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] text-gray-400 pt-2 border-t border-white/10">
        <span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-amber-400" /> Caferağa Mah., Rıza Paşa Sok. No:33, Kadıköy</span>
        <span>{lang === 'en' ? 'All within 3–8 min walk' : 'Tümü 3–8 dk yürüme mesafesinde'}</span>
      </div>
    </section>
  );
}
