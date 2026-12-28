import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { getBookingSource, getCookieConsent, setCookieConsent, trackSiteEvent } from './utils/siteAnalytics';
import { withRef } from './lib/leadSource';
import {
  motion,
  useScroll,
  useVelocity,
  useTransform,
  useSpring,
  useMotionValue,
  useMotionTemplate,
  AnimatePresence,
} from 'framer-motion';
import {
  Compass,
  Train,
  Ship,
  Car,
  Sparkles,
  Calendar,
  Users,
  CheckCircle2,
  ArrowUpRight,
  MapPin,
  Clock,
  BedDouble,
  Utensils,
  Moon,
  Volume2,
  VolumeX,
  X,
  ShieldCheck,
  Navigation,
  ChevronRight,
  Star,
  Coffee,
  Maximize2,
  Award,
  Quote,
  Upload,
  Image as ImageIcon,
  Move3d,
  Sun,
  Phone,
  MessageCircle,
  ExternalLink,
  Instagram,
  Mail,
  LayoutDashboard,
  Globe,
  Download,
  Smartphone,
  Share2,
  Search,
} from 'lucide-react';
import {
  loadSyncedBookings,
  getSuiteAvailability,
  isRoomAvailable,
  addDays,
  createWebReservation,
  refreshPublicOccupiedDates,
} from './utils/bookingSync';
import { LANGUAGES, TRANSLATIONS } from './i18n/translations';
import { SUITES_DATA } from './data/suites.js';
import { HOLIDAY_RATE, holidayLabel, isHolidayNight, isWeekendNight } from './utils/pricing';
import PaymentPanel from './components/PaymentPanel';
import ReservationStatusPanel from './components/ReservationStatusPanel';
import { IS_LITE, scrollState, stageGate } from './utils/perfGate';
import NewYearSplash from './components/NewYearSplash';
import InstagramTablet from './components/InstagramTablet';
import NewYearStory, { NewYearEvents, nightLabel } from './components/NewYearStory';
import BookingGuide, { FikretNudge } from './components/BookingGuide';
import {
  isNewYearSeason,
  NewYearGarland,
  NewYearCountdown,
  NewYearDivider,
  NewYearHeroOrnaments,
  NewYearSprig,
  NewYearCardLights,
} from './components/NewYearKit';

/**
 * MODA SUITE & ARKA BAHÇE — KADIKÖY, İSTANBUL
 * 3D WebGL Spatial Scrollytelling & Framer Motion Architecture
 * Tüm görseller modasuitehotel.com ve yerel varlıklardan alınmış gerçek tesis fotoğraflarıdır.
 */

const HOTEL_INFO = {
  name: 'MODA SUITE',
  subtitle: 'Boutique Suites & Arka Bahçe',
  address: 'Caferağa Mah., Rıza Paşa Sok. No:33, Moda / Kadıköy, İstanbul',
  phoneDisplay: '+90 544 715 82 00',
  phoneHref: 'tel:+905447158200',
  whatsappDisplay: '+90 535 020 90 63',
  whatsappNumber: '905350209063',
  email: 'rezervasyon@modasuitehotel.com',
  contactEmail: 'iletisim@modasuitehotel.com',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Kad%C4%B1k%C3%B6y+Moda+Suite+Cafera%C4%9Fa+R%C4%B1za+Pa%C5%9Fa+Sok+33+Moda+Kad%C4%B1k%C3%B6y',
  googleProfileUrl: 'https://share.google/1x5O0dVjI0omEJDDd',
  airbnbUrl: 'https://www.airbnb.com.tr/users/show/1779634924903614075',
  instagramUrl: 'https://www.instagram.com/modasuitehotel/',
  facebookUrl: 'https://www.facebook.com/modasuitehotel/',
  tiktokUrl: 'https://www.tiktok.com/@moda.suite',
  websiteUrl: 'https://www.modasuitehotel.com/',
};

// --- GERÇEK TESİS & SÜİT MEDYA HAVUZU ---
const INITIAL_MEDIA = {
  heroSunset: {
    local: 'assets/69443.jpg',
    fallback: 'assets/hotel/photo_02.jpg',
    label: '01. Giriş — Moda Suite & Nostaljik Tramvay',
  },
  streetTall: {
    local: 'assets/manzara2.webp',
    fallback: 'assets/hotel/photo_02.jpg',
    label: '02. Moda Sokakları & Nostaljik Tramvay',
  },
  tramDay: {
    local: 'assets/hotel/photo_02.jpg',
    fallback: 'assets/manzara1.webp',
    label: '02B. Rıza Paşa Sokak — Tramvay & Bitişik Otopark',
  },
  suite1plus1: {
    local: 'assets/hotel/6-numara/yatak-odasi1.avif',
    fallback: 'assets/hotel/6-numara/oturma-odasi3.jpg',
    label: '03A. 1+1 Çift Yataklı Deluxe Süit (Oda 5-8)',
  },
  suiteAttic: {
    local: 'assets/hotel/10-numara/1.yatak-odasi.jpg',
    fallback: 'assets/hotel/10-numara/teras.jpg',
    label: '03B. Teras & Jakuzili Çatı Süit (Oda 9-10)',
  },
  suiteGarden: {
    local: 'assets/hotel/2-numara/yatak-odasi.avif',
    fallback: 'assets/hotel/2-numara/genel-bakis.jpg',
    label: '03C. Bahçe & Dış Oturmalı Süit (Oda 2-4)',
  },
  arkaBahce: {
    local: 'assets/hotel/arka-bahce/arka-bahce1 (1).webp',
    fallback: 'assets/hotel/arka-bahce/arka-bahce1 (2).webp',
    label: '04. Arka Bahçe & Açık Hava Terası',
  },
};

// --- WEB AUDIO API: KADIKÖY TRAMVAY ÇANI & MARMARA ESİNTİSİ ---
class KadikoyAmbienceEngine {
  constructor() {
    this.ctx = null;
    this.isPlaying = false;
    this.noiseNode = null;
    this.bellInterval = null;
    this.masterGain = null;
  }

  start() {
    if (this.isPlaying) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.06, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);

      const bufferSize = 2 * this.ctx.sampleRate;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.036;
        b6 = white * 0.115926;
      }

      this.noiseNode = this.ctx.createBufferSource();
      this.noiseNode.buffer = noiseBuffer;
      this.noiseNode.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(240, this.ctx.currentTime);

      this.noiseNode.connect(filter);
      filter.connect(this.masterGain);
      this.noiseNode.start();

      const ringTramBell = () => {
        if (!this.ctx || !this.isPlaying) return;
        const now = this.ctx.currentTime;
        [1046.5, 1318.5].forEach((freq, idx) => {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.15);
          gain.gain.setValueAtTime(0.001, now + idx * 0.15);
          gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.15 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.15 + 1.5);
          osc.connect(gain);
          gain.connect(this.masterGain);
          osc.start(now + idx * 0.15);
          osc.stop(now + idx * 0.15 + 1.6);
        });
      };

      setTimeout(ringTramBell, 450);
      this.bellInterval = setInterval(ringTramBell, 14500);
      this.isPlaying = true;
    } catch (e) {
      console.warn('AudioContext başlatılamadı:', e);
    }
  }

  stop() {
    this.isPlaying = false;
    if (this.bellInterval) clearInterval(this.bellInterval);
    if (this.noiseNode) {
      try {
        this.noiseNode.stop();
      } catch (_) {}
    }
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch (_) {}
    }
    this.ctx = null;
  }
}

// --- AKILLI GÖRSEL BİLEŞENİ ---
const SmartPhoto = ({ mediaItem, customSrc, directSrc, alt, className = '', style = {} }) => {
  const initial = directSrc || customSrc || mediaItem?.local || '';
  const [src, setSrc] = useState(initial);
  const [triedFallback, setTriedFallback] = useState(false);

  useEffect(() => {
    setTriedFallback(false);
    setSrc(directSrc || customSrc || mediaItem?.local || '');
  }, [directSrc, customSrc, mediaItem?.local]);

  const handleError = () => {
    if (!triedFallback && mediaItem?.fallback) {
      setTriedFallback(true);
      setSrc(mediaItem.fallback);
    }
  };

  return (
    <img
      src={src}
      alt={alt}
      onError={handleError}
      className={className}
      style={style}
      loading="lazy"
      decoding="async"
    />
  );
};

// --- THREE.JS GERÇEK 3D WEBGL UZAYSAL FOTOĞRAF PORTALLARI & Z-EKSENİ KAMERA UÇUŞU ---
const SpatialWebGLWorld = ({ scrollProgress, mediaMap, customImages }) => {
  const mountRef = useRef(null);
  const meshesRef = useRef({});
  const threeReadyRef = useRef(false);

  const createFramedPhotoTexture = (imgElement, accentHex = '#fbbf24', badgeText = '') => {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 512;
    const ctx = canvas.getContext('2d', { willReadFrequently: false });

    ctx.fillStyle = '#0d1528';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pad = 12;
    const r = 28;
    const w = canvas.width - pad * 2;
    const h = canvas.height - pad * 2;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.lineTo(pad + w - r, pad);
    ctx.quadraticCurveTo(pad + w, pad, pad + w, pad + r);
    ctx.lineTo(pad + w, pad + h - r);
    ctx.quadraticCurveTo(pad + w, pad + h, pad + w - r, pad + h);
    ctx.lineTo(pad + r, pad + h);
    ctx.quadraticCurveTo(pad, pad + h, pad, pad + h - r);
    ctx.lineTo(pad, pad + r);
    ctx.quadraticCurveTo(pad, pad, pad + r, pad);
    ctx.closePath();
    ctx.clip();

    if (imgElement && imgElement.width > 0) {
      const imgRatio = imgElement.width / imgElement.height;
      const boxRatio = w / h;
      let drawW = w;
      let drawH = h;
      let offsetX = pad;
      let offsetY = pad;
      if (imgRatio > boxRatio) {
        drawW = h * imgRatio;
        offsetX = pad - (drawW - w) / 2;
      } else {
        drawH = w / imgRatio;
        offsetY = pad - (drawH - h) / 2;
      }
      ctx.drawImage(imgElement, offsetX, offsetY, drawW, drawH);
    }

    const grad = ctx.createLinearGradient(0, canvas.height * 0.5, 0, canvas.height);
    grad.addColorStop(0, 'rgba(11, 18, 34, 0)');
    grad.addColorStop(1, 'rgba(11, 18, 34, 0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(pad, pad, w, h);

    if (badgeText) {
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(badgeText.toUpperCase(), pad + 24, canvas.height - 32);
    }
    ctx.restore();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(pad, pad, w, h, r);
    } else {
      ctx.rect(pad, pad, w, h);
    }
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const loadTextureOntoMesh = (mesh, mediaKey, accentHex, badgeText) => {
    if (!mesh) return;
    const item = mediaMap[mediaKey];
    const primaryUrl = customImages[mediaKey] || item.local;
    const fallbackUrl = item.fallback;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (mesh.material.map) mesh.material.map.dispose();
      mesh.material.map = createFramedPhotoTexture(img, accentHex, badgeText);
      mesh.material.needsUpdate = true;
    };
    img.onerror = () => {
      if (primaryUrl !== fallbackUrl) {
        const fbImg = new Image();
        fbImg.crossOrigin = 'anonymous';
        fbImg.onload = () => {
          if (mesh.material.map) mesh.material.map.dispose();
          mesh.material.map = createFramedPhotoTexture(fbImg, accentHex, badgeText);
          mesh.material.needsUpdate = true;
        };
        fbImg.src = fallbackUrl;
      }
    };
    img.src = primaryUrl;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const isMobile = width < 768;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x121d36, 0.0042);

    const camera = new THREE.PerspectiveCamera(isMobile ? 64 : 55, width / height, 0.1, 240);
    camera.position.set(0, 0, 26);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isMobile ? 1 : Math.min(window.devicePixelRatio, 1.35));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // 1. Uzaysal Altın & Zümrüt Işık Tozları
    const particleCount = isMobile ? 180 : 420;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(particleCount * 3);
    const pCol = new Float32Array(particleCount * 3);

    const cGold = new THREE.Color('#fbbf24');
    const cAmber = new THREE.Color('#f97316');
    const cEmerald = new THREE.Color('#10b981');

    for (let i = 0; i < particleCount; i++) {
      pPos[i * 3] = (Math.random() - 0.5) * 75;
      pPos[i * 3 + 1] = (Math.random() - 0.5) * 50;
      pPos[i * 3 + 2] = 20 - Math.random() * 165;

      const r = Math.random();
      const chosen = r < 0.55 ? cGold : r < 0.82 ? cAmber : cEmerald;
      pCol[i * 3] = chosen.r;
      pCol[i * 3 + 1] = chosen.g;
      pCol[i * 3 + 2] = chosen.b;
    }

    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));

    const pMat = new THREE.PointsMaterial({
      size: isMobile ? 0.34 : 0.28,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
    });

    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    // 2. KAVİSLİ 3D FOTOĞRAF PORTALLARI
    const createCurvedPortal = (w, h, curveDepth = 1.05) => {
      const geo = new THREE.PlaneGeometry(w, h, 24, 16);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const normX = x / (w / 2);
        pos.setZ(i, Math.pow(normX, 2) * curveDepth);
      }
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      });
      return new THREE.Mesh(geo, mat);
    };

    const xSpread = isMobile ? 0.52 : 1;
    const scaleFactor = isMobile ? 0.78 : 1;

    const portalConfigs = [
      {
        key: 'tramDay',
        w: 14.0 * scaleFactor,
        h: 9.5 * scaleFactor,
        pos: [-8.4 * xSpread, 0.6, -12],
        rotY: 0.22,
        accent: '#fbbf24',
        badge: 'RIZA PAŞA SOK. NO:33 • MODA TRAMVAYI',
      },
      {
        key: 'streetTall',
        directUrl: 'assets/manzara2.webp',
        w: 13.5 * scaleFactor,
        h: 9.2 * scaleFactor,
        pos: [8.4 * xSpread, -0.4, -28],
        rotY: -0.22,
        accent: '#f97316',
        badge: 'KADIKÖY GÜN BATIMI & SAHİL YOLU',
      },
      {
        key: 'seaView',
        directUrl: 'assets/manzara1.webp',
        w: 14.5 * scaleFactor,
        h: 9.8 * scaleFactor,
        pos: [-7.8 * xSpread, 0.5, -44],
        rotY: 0.2,
        accent: '#38bdf8',
        badge: 'KADIKÖY MANZARASI & MARMARA ESİNTİSİ',
      },
      {
        key: 'suite1plus1',
        directUrl: 'assets/hotel/6-numara/oturma-odasi3.jpg',
        w: 15.5 * scaleFactor,
        h: 10.4 * scaleFactor,
        pos: [8.0 * xSpread, 0.3, -62],
        rotY: -0.2,
        accent: '#fbbf24',
        badge: 'ODA 6 • 2+1 GENİŞ SÜİT',
      },
      {
        key: 'suiteAttic',
        directUrl: 'assets/hotel/10-numara/teras.jpg',
        w: 14.8 * scaleFactor,
        h: 10.0 * scaleFactor,
        pos: [-7.6 * xSpread, 0.2, -78],
        rotY: 0.2,
        accent: '#f97316',
        badge: 'ODA 10 • TERAS & JAKUZİLİ ÇATI SÜİT',
      },
      {
        key: 'suiteGarden',
        directUrl: 'assets/hotel/2-numara/dis-oturma-yeri.jpeg',
        w: 14.2 * scaleFactor,
        h: 9.6 * scaleFactor,
        pos: [7.8 * xSpread, -0.2, -94],
        rotY: -0.18,
        accent: '#34d399',
        badge: 'ODA 2 • BAHÇE & DIŞ OTURMALI SÜİT',
      },
      {
        key: 'arkaBahce',
        w: 16.5 * scaleFactor,
        h: 11.0 * scaleFactor,
        pos: [-6.5 * xSpread, 0.2, -110],
        rotY: 0.16,
        accent: '#10b981',
        badge: 'ARKA BAHÇE • KAFE & RESTORAN',
      },
    ];

    portalConfigs.forEach((cfg) => {
      const mesh = createCurvedPortal(cfg.w, cfg.h, 1.05);
      mesh.position.set(...cfg.pos);
      mesh.rotation.y = cfg.rotY;
      mesh.userData = { basePos: [...cfg.pos], baseRotY: cfg.rotY };
      scene.add(mesh);
      meshesRef.current[cfg.key] = mesh;
      if (cfg.directUrl) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (mesh.material.map) mesh.material.map.dispose();
          mesh.material.map = createFramedPhotoTexture(img, cfg.accent, cfg.badge);
          mesh.material.needsUpdate = true;
        };
        img.src = cfg.directUrl;
      } else {
        loadTextureOntoMesh(mesh, cfg.key, cfg.accent, cfg.badge);
      }
    });

    threeReadyRef.current = true;

    let mouseX = 0;
    let mouseY = 0;

    const handleMouseMove = (e) => {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.fov = w < 768 ? 64 : 55;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let animationFrameId;

    let lastFrame = 0;
    const animate = (now = 0) => {
      animationFrameId = requestAnimationFrame(animate);
      // Sekme arka plandayken çizme; telefonda 30 fps yeterli
      if (document.hidden || stageGate.covered || (isMobile && now - lastFrame < 32)) return;
      lastFrame = now;
      const t = clock.getElapsedTime();
      const p = scrollProgress.get();

      const targetZ = 26 - p * 124;
      camera.position.z += (targetZ - camera.position.z) * 0.08;

      const targetX = mouseX * 3.5;
      const targetY = -mouseY * 2.2;
      camera.position.x += (targetX - camera.position.x) * 0.05;
      camera.position.y += (targetY - camera.position.y) * 0.05;
      camera.lookAt(mouseX * 1.3, -mouseY * 0.9, camera.position.z - 22);

      const heroFade = Math.max(0, Math.min(1, (p - 0.09) / 0.08));

      Object.values(meshesRef.current).forEach((mesh, idx) => {
        if (!mesh) return;
        const [, by, bz] = mesh.userData.basePos;
        mesh.position.y = by + Math.sin(t * 0.9 + idx * 1.4) * 0.26;
        mesh.rotation.y = mesh.userData.baseRotY + Math.cos(t * 0.6 + idx) * 0.035;

        const dist = Math.abs(camera.position.z - bz);
        const visibility = Math.max(0.18, Math.min(0.98, 1 - (dist - 18) / 42));
        mesh.material.opacity = visibility * heroFade;
      });

      particles.rotation.z = t * 0.025;
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('resize', handleResize);
      renderer.dispose();
    };
  }, [scrollProgress]);

  useEffect(() => {
    if (!threeReadyRef.current) return;
    const meta = {
      streetTall: { accent: '#fbbf24', badge: 'MODA SOKAKLARI • NOSTALJİK TRAMVAY' },
      tramDay: { accent: '#38bdf8', badge: 'RIZA PAŞA SOK. NO:33 • BİTİŞİK OTOPARK' },
      suite1plus1: { accent: '#fbbf24', badge: '1+1 SÜİT • GENİŞ YAŞAM ALANI' },
      suiteAttic: { accent: '#f97316', badge: 'MODA ÇATI & TERAS SÜİT' },
      arkaBahce: { accent: '#10b981', badge: 'ARKA BAHÇE • MODA AVLUSU' },
    };
    Object.keys(customImages).forEach((key) => {
      if (meshesRef.current[key] && meta[key]) {
        loadTextureOntoMesh(meshesRef.current[key], key, meta[key].accent, meta[key].badge);
      }
    });
  }, [customImages]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 pointer-events-none z-10"
      aria-hidden="true"
    />
  );
};

// --- 3D İNTERAKTİF PERSPEKTİF CAM KART ---
const TiltGlassCard = ({ children, className = '', accent = 'rgba(251,191,36,0.22)' }) => {
  const cardRef = useRef(null);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const sheenX = useMotionValue(50);
  const sheenY = useMotionValue(50);

  const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [6, -6]), {
    stiffness: 240,
    damping: 22,
  });
  const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-6, 6]), {
    stiffness: 240,
    damping: 22,
  });

  const handleMouseMove = (e) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width - 0.5;
    const yPct = (e.clientY - rect.top) / rect.height - 0.5;
    mouseX.set(xPct);
    mouseY.set(yPct);
    sheenX.set(((e.clientX - rect.left) / rect.width) * 100);
    sheenY.set(((e.clientY - rect.top) / rect.height) * 100);
  };

  const handleMouseLeave = () => {
    mouseX.set(0);
    mouseY.set(0);
    sheenX.set(50);
    sheenY.set(50);
  };

  const sheen = useMotionTemplate`radial-gradient(circle at ${sheenX}% ${sheenY}%, ${accent}, transparent 65%)`;

  return (
    <div style={{ perspective: 1300 }} className="relative w-full h-full">
      <canvas
        data-snow-cap
        aria-hidden="true"
        className="pointer-events-none absolute -top-[15px] left-0 right-0 w-full h-[38px] z-30"
      />
      <motion.div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{ rotateX, rotateY, transformStyle: 'preserve-3d' }}
        className={`relative liquid-glass-card transition-shadow duration-300 ${className}`}
      >
        <div className="winter-frost-corners" aria-hidden="true" />
        <motion.div
          className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 hover:opacity-100 transition-opacity duration-300 z-20"
          style={{ background: sheen }}
        />
        <div style={{ transform: 'translateZ(14px)' }} className="relative z-10 h-full">
          {children}
        </div>
      </motion.div>
    </div>
  );
};

// Dokunmatik ekranda fare yok: aynı görünüm, eğilme ve ek 3D katmanlar olmadan.
const FlatGlassCard = ({ children, className = '' }) => (
  <div className="relative w-full h-full">
    <canvas
      data-snow-cap
      aria-hidden="true"
      className="pointer-events-none absolute -top-[15px] left-0 right-0 w-full h-[38px] z-30"
    />
    <div className={`relative liquid-glass-card ${className}`}>
      <div className="winter-frost-corners" aria-hidden="true" />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  </div>
);
const SpatialGlassCard = IS_LITE ? FlatGlassCard : TiltGlassCard;

// --- KIŞ SAHNESİ: GERÇEKÇİ KAR YAĞIŞI, KUTULARIN ÜSTÜNDE BİRİKEN & ERİYEN KAR ---
const WinterSnowCanvas = () => {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    // Telefonlarda hafif mod: 1x çözünürlük, daha az tane, 30 fps
    const lite = window.innerWidth < 900 || window.matchMedia?.('(pointer: coarse)').matches;
    const dpr = lite ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    let rafId = 0;
    let lastDraw = 0;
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

    const STEP = 4; // kar yığını çözünürlüğü (px)
    const MAX_PILE = 11;
    const piles = new Map(); // element -> { cols: Float32Array }
    let boxes = [];
    const radiusCache = new WeakMap();

    const refreshBoxes = () => {
      const els = document.querySelectorAll('.liquid-glass-card');
      const next = [];
      els.forEach((el) => {
        if (el.closest('header') || el.closest('nav')) return;
        const rect = el.getBoundingClientRect();
        if (rect.width < 150 || rect.height < 60) return;
        if (rect.bottom < -40 || rect.top > h + 40) return;
        const capCanvas = el.parentElement?.querySelector('canvas[data-snow-cap]') || null;
        let radius = radiusCache.get(el);
        if (radius === undefined) {
          radius = Math.min(28, Math.max(8, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20));
          radiusCache.set(el, radius);
        }
        const n = Math.ceil(rect.width / STEP) + 1;
        let pile = piles.get(el);
        if (!pile || pile.cols.length !== n) {
          const cols = new Float32Array(n);
          if (pile) cols.set(pile.cols.subarray(0, Math.min(n, pile.cols.length)));
          pile = { cols, hadSnow: false };
          piles.set(el, pile);
        }
        if (capCanvas) {
          const cw = Math.round(rect.width);
          const ch = 38;
          if (capCanvas.width !== cw || capCanvas.height !== ch) {
            capCanvas.width = cw;
            capCanvas.height = ch;
          }
        }
        next.push({ el, capCanvas, radius, pile, left: rect.left, top: rect.top, docTop: rect.top + scrollState.y, height: rect.height, width: rect.width });
      });
      boxes = next;
    };
    refreshBoxes();

    // Kaydırma sürerken kart ölçülmez; durunca bir kez, uzun kaydırmada en çok 400 ms'de bir.
    let measured = 0;
    const onResize = () => {
      fit();
      refreshBoxes();
    };
    window.addEventListener('resize', onResize);

    const count = lite ? Math.min(70, Math.max(40, Math.floor((w * h) / 9000))) : Math.min(150, Math.max(90, Math.floor((w * h) / 9000)));
    const mkFlake = (randomY) => {
      const layer = Math.random();
      const depth = layer < 0.45 ? 0 : layer < 0.82 ? 1 : 2;
      return {
        x: Math.random() * w,
        y: randomY ? Math.random() * h : -10 - Math.random() * 60,
        r: depth === 2 ? 2.2 + Math.random() * 1.8 : depth === 1 ? 1.3 + Math.random() * 1.1 : 0.7 + Math.random() * 0.8,
        vy: depth === 2 ? 1.5 + Math.random() * 0.9 : depth === 1 ? 0.85 + Math.random() * 0.55 : 0.45 + Math.random() * 0.35,
        sway: 0.5 + Math.random() * 1.2,
        phase: Math.random() * Math.PI * 2,
        alpha: depth === 2 ? 0.88 : depth === 1 ? 0.65 : 0.4,
        depth,
      };
    };
    const flakes = Array.from({ length: count }, () => mkFlake(true));
    const puffs = [];
    const drops = [];
    let frame = 0;
    let t = 0;
    let wind = 0;
    let windTarget = 0;

    const addSnow = (box, localX, amount) => {
      const cols = box.pile.cols;
      const c = Math.round(localX / STEP);
      for (let k = -5; k <= 5; k++) {
        const i = c + k;
        if (i < 0 || i >= cols.length) continue;
        cols[i] = Math.min(MAX_PILE, cols[i] + amount * Math.exp(-(k * k) / 5));
      }
    };

    const tick = (now = 0) => {
      if (document.hidden || (lite && now - lastDraw < 32)) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastDraw = now;
      t += lite ? 0.032 : 0.016;
      frame += 1;
      if (now - measured > (now - scrollState.at < 200 ? 400 : 900)) {
        measured = now;
        refreshBoxes();
      }
      if (frame % 240 === 0) windTarget = (Math.random() - 0.5) * 1.4;
      wind += (windTarget - wind) * 0.01;

      const sy = scrollState.y;
      for (let b = 0; b < boxes.length; b++) boxes[b].top = boxes[b].docTop - sy;

      ctx.clearRect(0, 0, w, h);

      // 1) Yağan kar taneleri
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        const prevY = f.y;
        const k = lite ? 2 : 1;
        f.y += f.vy * k;
        f.x += (Math.sin(t * f.sway + f.phase) * 0.55 + wind * (0.5 + f.depth * 0.35)) * k;

        if (f.depth > 0) {
          for (let b = 0; b < boxes.length; b++) {
            const box = boxes[b];
            const lx = f.x - box.left;
            if (lx < 10 || lx > box.width - 10) continue;
            const ci = Math.min(box.pile.cols.length - 1, Math.max(0, Math.round(lx / STEP)));
            const landY = box.top - box.pile.cols[ci];
            if (prevY < landY && f.y >= landY) {
              addSnow(box, lx, f.r * 1.5);
              for (let s = 0; s < 2; s++) {
                puffs.push({
                  x: f.x,
                  y: landY - 1,
                  vx: (Math.random() - 0.5) * 1.6,
                  vy: -(0.5 + Math.random() * 1.1),
                  r: 0.7 + Math.random() * 0.8,
                  life: 1,
                });
              }
              f.y = h + 50; // yeniden doğsun
              break;
            }
          }
        }

        if (f.y > h + 8) {
          const nf = mkFlake(false);
          f.x = nf.x;
          f.y = nf.y;
        }
        if (f.x > w + 10) f.x = -10;
        if (f.x < -10) f.x = w + 10;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(236, 248, 255, ${f.alpha})`;
        ctx.fill();
        if (f.depth === 2) {
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 2.2, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(186, 230, 253, 0.10)';
          ctx.fill();
        }
      }

      // 2) Kutuların üstünde biriken, yayılan ve eriyen kar (her karede anlık koordinat — kaydırmada sıfır gecikme)
      for (let b = 0; b < boxes.length; b++) {
        const box = boxes[b];
        if (box.top + box.height < -20 || box.top > h + 20) continue;
        const cols = box.pile.cols;
        const n = cols.length;
        let maxH = 0;

        // kar yığını yerçekimiyle yana doğru yumuşar
        for (let i = 1; i < n - 1; i++) {
          const d1 = cols[i] - cols[i - 1];
          const d2 = cols[i] - cols[i + 1];
          if (d1 > 1.1) { const m = (d1 - 1.1) * 0.12; cols[i] -= m; cols[i - 1] += m; }
          if (d2 > 1.1) { const m = (d2 - 1.1) * 0.12; cols[i] -= m; cols[i + 1] += m; }
        }

        for (let i = 0; i < n; i++) {
          if (cols[i] > 0) {
            // erime: ince katman hızlı, kalın katman yavaş erir
            cols[i] = Math.max(0, cols[i] - (0.0014 + cols[i] * 0.00045));
            if (cols[i] > maxH) maxH = cols[i];
          }
        }

        // erirken kutunun kenarından su damlası
        if (maxH > 3 && frame % 70 === 0 && Math.random() < 0.55) {
          const ci = Math.floor(Math.random() * n);
          if (cols[ci] > 2) {
            drops.push({ x: box.left + ci * STEP, y: box.top + 2, vy: 0.2, life: 1, r: 1.1 });
          }
        }

        const capCtx = box.capCanvas?.getContext('2d');
        if (!capCtx) continue;

        if (maxH < 0.25) {
          if (box.pile.hadSnow) {
            capCtx.clearRect(0, 0, box.capCanvas.width, box.capCanvas.height);
            box.pile.hadSnow = false;
          }
          continue;
        }
        box.pile.hadSnow = true;
        capCtx.clearRect(0, 0, box.capCanvas.width, box.capCanvas.height);

        const R = box.radius || 20;
        const BASE = 16;
        const inset = Math.max(12, R * 0.85);
        const usableW = Math.max(20, box.width - inset * 2);
        const edgeTaper = (x) => {
          if (x <= inset || x >= box.width - inset) return 0;
          const d = Math.min(x - inset, box.width - inset - x);
          const s = Math.min(1, d / 26);
          return s * s * (3 - 2 * s);
        };

        capCtx.beginPath();
        capCtx.moveTo(inset, BASE + 1);
        for (let i = 0; i < n; i++) {
          const x = Math.min(box.width, i * STEP);
          if (x < inset || x > box.width - inset) continue;
          const yTop = BASE - cols[i] * edgeTaper(x);
          capCtx.lineTo(x, yTop);
        }
        capCtx.lineTo(box.width - inset, BASE + 1);
        capCtx.closePath();

        const grad = capCtx.createLinearGradient(0, BASE - maxH, 0, BASE + 2);
        grad.addColorStop(0, 'rgba(255,255,255,0.98)');
        grad.addColorStop(0.65, 'rgba(232,246,255,0.92)');
        grad.addColorStop(1, 'rgba(186,222,245,0.72)');
        capCtx.fillStyle = grad;
        capCtx.fill();

        capCtx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          const x = Math.min(box.width, i * STEP);
          if (x < inset || x > box.width - inset) continue;
          const hVal = cols[i] * edgeTaper(x);
          if (hVal < 0.2 && !started) continue;
          const yTop = BASE - hVal;
          if (!started) {
            capCtx.moveTo(x, yTop);
            started = true;
          } else {
            capCtx.lineTo(x, yTop);
          }
        }
        if (started) {
          capCtx.strokeStyle = 'rgba(255,255,255,0.95)';
          capCtx.lineWidth = 1;
          capCtx.stroke();
        }

        // kar kristali pırıltıları
        if (frame % 6 === 0 && usableW > 20) {
          const si = Math.floor(Math.random() * n);
          const sx = Math.min(box.width, si * STEP);
          if (sx > inset && sx < box.width - inset && cols[si] > 2.2) {
            const capY = BASE - cols[si] * edgeTaper(sx) - 1;
            puffs.push({ x: box.left + sx, y: box.top + (capY - BASE), vx: 0, vy: 0, r: 1.1, life: 0.9, twinkle: true });
          }
        }
      }

      // 3) Çarpma toz bulutu & pırıltılar
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.twinkle ? 0 : 0.07;
        p.life -= p.twinkle ? 0.06 : 0.045;
        if (p.life <= 0) {
          puffs.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (p.twinkle ? 1 + (1 - p.life) * 1.6 : 1), 0, Math.PI * 2);
        ctx.fillStyle = p.twinkle ? `rgba(255,255,255,${p.life})` : `rgba(224, 242, 254, ${p.life * 0.8})`;
        ctx.fill();
      }

      // 4) Eriyen kardan damlayan su
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.vy += 0.11;
        d.y += d.vy;
        d.life -= 0.018;
        if (d.life <= 0 || d.y > h + 20) {
          drops.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.r * 0.8, d.r * 1.5, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(190, 228, 255, ${d.life * 0.7})`;
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-30"
    />
  );
};


// --- İKİ PARMAK YAKINLAŞTIRMA (PINCH-TO-ZOOM) + MASAÜSTÜ TEKERLEK YAKINLAŞTIRMA ---
const usePinchZoom = (zoom, setZoom, min = 1, max = 3) => {
  const pinchRef = useRef({ dist: null, startZoom: 1 });
  const getDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  return {
    onTouchStart: (e) => {
      if (e.touches && e.touches.length === 2) {
        pinchRef.current = { dist: getDist(e.touches[0], e.touches[1]), startZoom: zoom };
      }
    },
    onTouchMove: (e) => {
      if (e.touches && e.touches.length === 2 && pinchRef.current.dist) {
        e.preventDefault();
        const ratio = getDist(e.touches[0], e.touches[1]) / pinchRef.current.dist;
        const next = Math.max(min, Math.min(max, Number((pinchRef.current.startZoom * ratio).toFixed(2))));
        setZoom(next);
      }
    },
    onTouchEnd: (e) => {
      if (!e.touches || e.touches.length < 2) {
        pinchRef.current.dist = null;
      }
    },
    onWheel: (e) => {
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      setZoom((z) => Math.max(min, Math.min(max, Number((z + delta).toFixed(2)))));
    },
  };
};

// --- 360° TARZI SÜRÜKLE-BAK + ÇOKLU FOTOĞRAF ODA İNCELEYİCİSİ ---
const Panoramic3DRoomViewer = ({ mediaItem, customSrc, gallery = [], suiteName, dragHint = 'Sürükleyerek İnceleyin' }) => {
  const allPhotos = customSrc ? [customSrc, ...gallery] : [mediaItem.local, ...gallery];
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [zoom, setZoom] = useState(1.16);
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fsZoom, setFsZoom] = useState(1);
  const fsPinchProps = usePinchZoom(fsZoom, setFsZoom, 1, 3);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  useEffect(() => {
    setPanX(0);
    setPanY(0);
    setFsZoom(1);
  }, [activePhotoIdx]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
      else if (e.key === 'ArrowRight') setActivePhotoIdx((p) => (p + 1) % allPhotos.length);
      else if (e.key === 'ArrowLeft') setActivePhotoIdx((p) => (p - 1 + allPhotos.length) % allPhotos.length);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, allPhotos.length]);

  const hasDraggedRef = useRef(false);

  const handlePointerDown = (e) => {
    setIsDragging(true);
    hasDraggedRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX, panY };
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      hasDraggedRef.current = true;
    }
    setPanX(Math.max(-95, Math.min(95, dragStartRef.current.panX + dx * 0.35)));
    setPanY(Math.max(-45, Math.min(45, dragStartRef.current.panY + dy * 0.25)));
  };

  const handlePointerUp = () => setIsDragging(false);

  return (
    <div className="space-y-3">
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClick={(e) => {
          if (e.target.closest('button') || hasDraggedRef.current) return;
          setIsDragging(false);
          setIsFullscreen(true);
        }}
        className="relative h-44 sm:h-56 w-full rounded-2xl overflow-hidden border border-amber-400/35 bg-[#121c33] cursor-grab active:cursor-grabbing select-none touch-none"
        style={{ perspective: 1200 }}
      >
        <motion.div
          animate={{
            x: panX,
            y: panY,
            scale: zoom,
            rotateY: -panX * 0.08,
            rotateX: panY * 0.08,
          }}
          transition={{ type: 'spring', stiffness: 180, damping: 24 }}
          className="w-full h-full will-change-transform"
        >
          <SmartPhoto
            directSrc={allPhotos[activePhotoIdx]}
            mediaItem={mediaItem}
            alt={`${suiteName} - Fotoğraf ${activePhotoIdx + 1}`}
            className="w-full h-full object-cover pointer-events-none"
          />
        </motion.div>

        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#090d18]/65 via-transparent to-black/25" />

        <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
          <span className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-amber-400/35 text-[11px] font-medium text-amber-300 flex items-center gap-1.5">
            <Move3d className="w-3.5 h-3.5" />
            <span>{dragHint}</span>
          </span>
          <div className="pointer-events-auto flex items-center gap-1.5">
            <div className="flex items-center gap-1 bg-black/55 backdrop-blur-md border border-white/20 rounded-full px-2 py-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1.05, Number((z - 0.15).toFixed(2))))}
                className="text-xs text-stone-200 hover:text-white px-1.5"
              >
                -
              </button>
              <span className="text-[10px] font-mono text-amber-300">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}
                className="text-xs text-stone-200 hover:text-white px-1.5"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsDragging(false);
                setIsFullscreen(true);
              }}
              className="px-2.5 py-1 rounded-full bg-amber-400/90 hover:bg-amber-300 text-stone-950 font-bold text-[11px] flex items-center gap-1 shadow-md transition"
              title="Tam Boyut & Kaydırarak Gez"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Tam Boyut</span>
            </button>
          </div>
        </div>
      </div>

      {/* Oda içi çoklu fotoğraf küçük resim şeridi */}
      {allPhotos.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {allPhotos.map((src, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setActivePhotoIdx(idx)}
              className={`relative w-20 h-14 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                activePhotoIdx === idx
                  ? 'border-amber-400 scale-105 shadow-lg shadow-amber-400/20'
                  : 'border-white/15 opacity-70 hover:opacity-100'
              }`}
            >
              <img src={src} alt="" className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Tam Boyut Büyütülebilir & Kaydırılabilir Galeri Lightbox (Liquid Glass + Body Portal) */}
      {typeof document !== 'undefined' &&
        isFullscreen &&
        createPortal(
          <div
            onWheel={(e) => {
              const delta = e.deltaY < 0 ? 0.2 : -0.2;
              setFsZoom((z) => Math.max(1, Math.min(2.5, Number((z + delta).toFixed(2)))));
            }}
            className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6"
            onClick={(e) => {
              e.stopPropagation();
              setIsFullscreen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full h-full max-w-6xl rounded-3xl overflow-hidden bg-[#0c1324]/85 backdrop-blur-md border border-amber-400/35 shadow-2xl flex flex-col justify-between p-3 sm:p-6"
            >
              <img
                src="assets/69258.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.28] saturate-115"
              />
                <div
                  className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 text-white pb-2.5 border-b border-white/15"
                >
                  <div className="min-w-0 flex-1">
                    <span className="block text-[11px] font-mono text-amber-300 leading-snug">
                      {activePhotoIdx + 1} / {allPhotos.length} • Kaydır &amp; Çift Tık Yakınlaştır
                    </span>
                    <h4 className="font-serif text-sm sm:text-lg font-bold leading-snug">{suiteName}</h4>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1 bg-white/10 border border-white/20 rounded-full px-2.5 py-1">
                      <button
                        type="button"
                        onClick={() => setFsZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                        className="text-sm px-1.5 hover:text-amber-300"
                      >
                        -
                      </button>
                      <span className="text-xs font-mono text-amber-300">{Math.round(fsZoom * 100)}%</span>
                      <button
                        type="button"
                        onClick={() => setFsZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                        className="text-sm px-1.5 hover:text-amber-300"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsFullscreen(false);
                      }}
                      className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center"
                      aria-label="Kapat"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div
                  className="relative flex-1 flex items-center justify-center overflow-hidden my-2 sm:my-3 touch-none"
                  onClick={(e) => e.stopPropagation()}
                  {...fsPinchProps}
                >
                  {allPhotos.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setActivePhotoIdx((p) => (p - 1 + allPhotos.length) % allPhotos.length)
                      }
                      className="absolute left-1 sm:left-4 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-amber-400 hover:text-stone-950 border border-white/25 flex items-center justify-center transition"
                      aria-label="Önceki"
                    >
                      <ChevronRight className="w-5 h-5 rotate-180" />
                    </button>
                  )}

                  <motion.img
                    key={allPhotos[activePhotoIdx]}
                    src={allPhotos[activePhotoIdx]}
                    alt={`${suiteName} - ${activePhotoIdx + 1}`}
                    onDoubleClick={() => setFsZoom((z) => (z > 1 ? 1 : 2))}
                    drag={fsZoom === 1 ? 'x' : true}
                    dragConstraints={fsZoom === 1 ? { left: 0, right: 0 } : { left: -240, right: 240, top: -180, bottom: 180 }}
                    dragElastic={0.25}
                    onDragEnd={(_, info) => {
                      if (fsZoom === 1 && allPhotos.length > 1) {
                        if (info.offset.x < -55) {
                          setActivePhotoIdx((p) => (p + 1) % allPhotos.length);
                        } else if (info.offset.x > 55) {
                          setActivePhotoIdx((p) => (p - 1 + allPhotos.length) % allPhotos.length);
                        }
                      }
                    }}
                    animate={{ scale: fsZoom, ...(fsZoom <= 1 ? { x: 0, y: 0 } : {}) }}
                    transition={{ type: 'spring', stiffness: 220, damping: 24 }}
                    style={{ transformOrigin: 'center center' }}
                    className="max-h-[72vh] max-w-[92vw] object-contain rounded-2xl shadow-2xl cursor-grab active:cursor-grabbing select-none"
                  />

                  {allPhotos.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setActivePhotoIdx((p) => (p + 1) % allPhotos.length)}
                      className="absolute right-1 sm:right-4 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-amber-400 hover:text-stone-950 border border-white/25 flex items-center justify-center transition"
                      aria-label="Sonraki"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {allPhotos.length > 1 && (
                  <div
                    className="relative z-10 flex items-center justify-center gap-2 overflow-x-auto pb-1"
                  >
                    {allPhotos.map((src, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        className={`relative w-16 h-12 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                          activePhotoIdx === idx
                            ? 'border-amber-400 scale-105'
                            : 'border-white/20 opacity-55 hover:opacity-100'
                        }`}
                      >
                        <img src={src} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

// --- ANA SAYFA SÜİT KARTI SAĞA/SOLA KAYDIRMALI FOTOĞRAF GALERİSİ ---
const SuiteCardPhotoSlider = ({ cover, gallery = [], alt }) => {
  const photos = Array.from(new Set([cover, ...gallery].filter(Boolean)));
  const [idx, setIdx] = useState(0);
  const [dragX, setDragX] = useState(0);
  const dragStartRef = useRef(null);
  const didSwipeRef = useRef(false);

  const prev = (e) => {
    e.stopPropagation();
    setIdx((p) => (p - 1 + photos.length) % photos.length);
  };
  const next = (e) => {
    e.stopPropagation();
    setIdx((p) => (p + 1) % photos.length);
  };

  const finishSwipe = (dx, e) => {
    dragStartRef.current = null;
    setDragX(0);
    if (photos.length > 1 && Math.abs(dx) > 24) {
      didSwipeRef.current = true;
      e?.stopPropagation?.();
      if (dx < 0) setIdx((p) => (p + 1) % photos.length);
      else setIdx((p) => (p - 1 + photos.length) % photos.length);
      setTimeout(() => { didSwipeRef.current = false; }, 180);
    }
  };

  return (
    <div
      className="relative w-full h-full touch-pan-y select-none cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        if (e.target.closest('button') || photos.length <= 1) return;
        dragStartRef.current = { x: e.clientX, y: e.clientY };
        didSwipeRef.current = false;
        try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch {}
      }}
      onPointerMove={(e) => {
        if (!dragStartRef.current) return;
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          didSwipeRef.current = true;
          setDragX(Math.max(-70, Math.min(70, dx * 0.6)));
        }
      }}
      onPointerUp={(e) => {
        if (!dragStartRef.current) return;
        const dx = e.clientX - dragStartRef.current.x;
        try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch {}
        finishSwipe(dx, e);
      }}
      onPointerCancel={(e) => {
        if (!dragStartRef.current) return;
        const dx = e.clientX - dragStartRef.current.x;
        finishSwipe(dx, e);
      }}
      onTouchStart={(e) => {
        if (e.target.closest('button') || photos.length <= 1 || !e.touches?.[0]) return;
        dragStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        didSwipeRef.current = false;
      }}
      onTouchMove={(e) => {
        if (!dragStartRef.current || !e.touches?.[0]) return;
        const dx = e.touches[0].clientX - dragStartRef.current.x;
        const dy = e.touches[0].clientY - dragStartRef.current.y;
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
          didSwipeRef.current = true;
          setDragX(Math.max(-70, Math.min(70, dx * 0.6)));
        }
      }}
      onTouchEnd={(e) => {
        if (!dragStartRef.current) return;
        const endX = e.changedTouches?.[0]?.clientX ?? dragStartRef.current.x;
        const dx = endX - dragStartRef.current.x;
        finishSwipe(dx, e);
      }}
      onClickCapture={(e) => {
        if (didSwipeRef.current) {
          e.stopPropagation();
          e.preventDefault();
          didSwipeRef.current = false;
        }
      }}
    >
      <div
        className="w-full h-full pointer-events-none transition-transform duration-150 ease-out"
        style={dragX ? { transform: `translateX(${dragX}px)` } : undefined}
      >
        <SmartPhoto
          mediaItem={{ local: photos[idx], fallback: cover }}
          directSrc={photos[idx]}
          alt={`${alt} (${idx + 1}/${photos.length})`}
          className="w-full h-full object-cover object-center transition-all duration-500 group-hover:scale-105 select-none"
        />
      </div>
      {photos.length > 1 && (
        <>
          <button
            type="button"
            onClick={prev}
            aria-label="Önceki oda fotoğrafı"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/55 hover:bg-amber-400 hover:text-stone-950 text-white border border-white/25 backdrop-blur-md flex items-center justify-center transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronRight className="w-4 h-4 rotate-180" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Sonraki oda fotoğrafı"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/55 hover:bg-amber-400 hover:text-stone-950 text-white border border-white/25 backdrop-blur-md flex items-center justify-center transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div
            className="absolute bottom-3 left-3 z-10 flex items-center gap-1 px-2 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15"
            onClick={(e) => e.stopPropagation()}
          >
            {photos.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Fotoğraf ${i + 1}`}
                onClick={() => setIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === idx ? 'w-4 bg-amber-400' : 'w-1.5 bg-white/45 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

// --- ÖZEL ŞEFFAF CAM SELECT & TAKVİM BİLEŞENLERİ (OTOMATİK YÖN + EKRANA KAYDIRMA) ---
const useSmartPopover = (open, triggerRef, panelRef, preferredDropUp = false) => {
  const [openUp, setOpenUp] = useState(preferredDropUp);
  useEffect(() => {
    if (!open) return;
    if (triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenUp(preferredDropUp ? spaceAbove > 260 || spaceAbove > spaceBelow : spaceBelow < 280 && spaceAbove > spaceBelow);
    }
    const id = setTimeout(() => {
      panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 70);
    return () => clearTimeout(id);
  }, [open, preferredDropUp, triggerRef, panelRef]);
  return openUp;
};

// Global misafir telefon girişi: en çok görülen ülke/alan kodları önce, "Diğer" ile serbest giriş de mümkün.
const COUNTRY_CODES = [
  { value: '90', label: '🇹🇷 +90 Türkiye' },
  { value: '49', label: '🇩🇪 +49 Almanya' },
  { value: '44', label: '🇬🇧 +44 Birleşik Krallık' },
  { value: '31', label: '🇳🇱 +31 Hollanda' },
  { value: '33', label: '🇫🇷 +33 Fransa' },
  { value: '7', label: '🇷🇺 +7 Rusya' },
  { value: '380', label: '🇺🇦 +380 Ukrayna' },
  { value: '994', label: '🇦🇿 +994 Azerbaycan' },
  { value: '995', label: '🇬🇪 +995 Gürcistan' },
  { value: '98', label: '🇮🇷 +98 İran' },
  { value: '966', label: '🇸🇦 +966 Suudi Arabistan' },
  { value: '971', label: '🇦🇪 +971 BAE' },
  { value: '974', label: '🇶🇦 +974 Katar' },
  { value: '965', label: '🇰🇼 +965 Kuveyt' },
  { value: '359', label: '🇧🇬 +359 Bulgaristan' },
  { value: '30', label: '🇬🇷 +30 Yunanistan' },
  { value: '39', label: '🇮🇹 +39 İtalya' },
  { value: '34', label: '🇪🇸 +34 İspanya' },
  { value: '1', label: '🇺🇸 +1 ABD / Kanada' },
  { value: '48', label: '🇵🇱 +48 Polonya' },
  { value: '972', label: '🇮🇱 +972 İsrail' },
  { value: '20', label: '🇪🇬 +20 Mısır' },
  { value: '212', label: '🇲🇦 +212 Fas' },
  { value: 'other', label: '🌍 Diğer (tam numarayı yazın)' },
];

const GlassSelect = ({ value, onChange, options, className = '' }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelRef = useRef(null);
  const openUp = useSmartPopover(open, ref, panelRef, false);

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const current = options.find((o) => String(o.value) === String(value)) || options[0];

  return (
    <div ref={ref} className={`relative min-w-0 w-full ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full rounded-xl bg-white/[0.08] hover:bg-white/[0.12] backdrop-blur-md border border-white/20 focus:border-amber-400 px-3.5 py-2.5 text-left text-xs sm:text-sm text-white flex items-center justify-between gap-2 transition"
      >
        <span className="min-w-0 flex-1">
          <span className={current?.sublabel ? 'block font-semibold text-white leading-snug' : 'block truncate'}>
            {current?.label}
          </span>
          {current?.sublabel && (
            <span className="block text-[11px] text-amber-200/90 leading-snug mt-0.5">
              {current.sublabel}
            </span>
          )}
        </span>
        <ChevronRight
          className={`w-4 h-4 text-amber-300 shrink-0 transition-transform duration-200 ${
            open ? '-rotate-90' : 'rotate-90'
          }`}
        />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: openUp ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUp ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className={`absolute left-0 right-0 ${openUp ? 'bottom-full mb-1.5' : 'mt-1.5'} z-50 rounded-2xl overflow-hidden bg-[#0f1a33]/85 backdrop-blur-2xl border border-amber-400/40 shadow-[0_20px_50px_rgba(0,0,0,0.65)] p-1.5 max-h-56 overflow-y-auto`}
            style={{
              backgroundImage: 'linear-gradient(rgba(12, 20, 39, 0.82), rgba(12, 20, 39, 0.88)), url(assets/69258.jpg)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {options.map((opt) => {
              const active = String(opt.value) === String(value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs sm:text-sm transition flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-amber-400/20 text-amber-300 font-semibold border border-amber-400/35'
                      : 'text-stone-200 hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className={opt.sublabel ? 'block font-medium leading-snug' : 'block truncate'}>
                      {opt.label}
                    </span>
                    {opt.sublabel && (
                      <span className="block text-[11px] text-stone-300/90 leading-snug mt-0.5">
                        {opt.sublabel}
                      </span>
                    )}
                  </span>
                  {active && <CheckCircle2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const GlassDatePicker = ({ value, onChange, lang = 'tr', className = '', placeholder = '', allowYearSelect = false, dropUp = false, min = '', max = '', rangeStart = '', label = '', alignRight = false }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const panelRef = useRef(null);
  const openUp = useSmartPopover(open, ref, panelRef, dropUp);
  const parsed = value ? new Date(`${value}T12:00:00`) : new Date(allowYearSelect ? '1995-01-01T12:00:00' : Date.now());
  const [viewYear, setViewYear] = useState(parsed.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed.getMonth());
  // Takvim her zaman seçili tarihin ayında açılır (giriş değişince çıkış takvimi eski ayda kalmasın)
  const toggle = () => {
    if (!open) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
    setOpen(!open);
  };

  useEffect(() => {
    const close = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const localeMap = { tr: 'tr-TR', en: 'en-US', ru: 'ru-RU', de: 'de-DE' };
  const locale = localeMap[lang] || 'tr-TR';

  const monthTitle = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
    new Date(viewYear, viewMonth, 1)
  );
  const displayDate = value
    ? new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(parsed)
    : (placeholder || new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(parsed));

  const todayIso = (() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  })();
  const minIso = min > todayIso ? min : todayIso;
  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const offset = (firstDay + 6) % 7; // Monday first
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const weekDays =
    lang === 'en'
      ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
      : lang === 'ru'
      ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
      : lang === 'de'
      ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
      : ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'];

  const selectDay = (day) => {
    const m = String(viewMonth + 1).padStart(2, '0');
    const d = String(day).padStart(2, '0');
    onChange(`${viewYear}-${m}-${d}`);
    setOpen(false);
  };

  return (
    <div ref={ref} className={`relative min-w-0 w-full ${className}`}>
      <button
        type="button"
        onClick={toggle}
        aria-label={label ? `${label}: ${displayDate}` : undefined}
        className="w-full rounded-xl bg-white/[0.08] hover:bg-white/[0.12] backdrop-blur-md border border-white/20 focus:border-amber-400 px-3.5 py-2.5 text-left text-xs sm:text-sm text-white flex items-center justify-between gap-2 transition"
      >
        <span className="min-w-0">
          {label && <span className="block text-[10px] leading-tight text-stone-400">{label}</span>}
          <span className={value ? 'text-white' : 'text-stone-400'}>{displayDate}</span>
        </span>
        <Calendar className="w-4 h-4 text-amber-300 shrink-0" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: openUp ? 6 : -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: openUp ? 4 : -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className={`absolute ${label ? `w-72 ${alignRight ? 'right-0 sm:right-auto sm:left-0' : 'left-0'}` : 'left-0 right-0 sm:right-auto'} ${openUp ? 'bottom-full mb-1.5' : 'mt-1.5'} z-50 sm:w-72 max-w-[calc(100vw-2rem)] rounded-2xl overflow-hidden bg-[#0f1a33]/85 backdrop-blur-2xl border border-amber-400/40 shadow-[0_24px_60px_rgba(0,0,0,0.75)] p-3 sm:p-3.5`}
            style={{
              backgroundImage: 'linear-gradient(rgba(12, 20, 39, 0.84), rgba(12, 20, 39, 0.9)), url(assets/69258.jpg)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 0) {
                    setViewMonth(11);
                    setViewYear((y) => y - 1);
                  } else setViewMonth((m) => m - 1);
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-amber-400/25 flex items-center justify-center text-white"
              >
                <ChevronRight className="w-4 h-4 rotate-180" />
              </button>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-amber-300 capitalize">{monthTitle}</span>
                {allowYearSelect && (
                  <div className="flex items-center gap-0.5 bg-white/10 rounded-md px-1 py-0.5 text-[10px] text-stone-200">
                    <button type="button" onClick={() => setViewYear((y) => Math.max(1920, y - 1))} className="px-1 hover:text-amber-300">-</button>
                    <button type="button" onClick={() => setViewYear((y) => Math.min(new Date().getFullYear(), y + 1))} className="px-1 hover:text-amber-300">+</button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (viewMonth === 11) {
                    setViewMonth(0);
                    setViewYear((y) => y + 1);
                  } else setViewMonth((m) => m + 1);
                }}
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-amber-400/25 flex items-center justify-center text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-stone-400 font-semibold mb-1.5">
              {weekDays.map((wd) => (
                <span key={wd}>{wd}</span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {Array.from({ length: offset }).map((_, i) => (
                <span key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                const m = String(viewMonth + 1).padStart(2, '0');
                const d = String(day).padStart(2, '0');
                const iso = `${viewYear}-${m}-${d}`;
                const isSelected = iso === value;
                // Rezervasyon tarihlerinde (doğum tarihi hariç) geçmiş günler seçilemez
                const isPast = !allowYearSelect && (iso < minIso || Boolean(max && iso > max));
                const inRange = Boolean(rangeStart && value) && iso >= rangeStart && iso < value;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={isPast}
                    aria-disabled={isPast}
                    onClick={() => !isPast && selectDay(day)}
                    className={`h-8 rounded-lg text-xs font-medium transition ${
                      isPast && !inRange
                        ? 'text-stone-600 line-through cursor-not-allowed opacity-40'
                        : isSelected
                        ? 'bg-amber-400 text-stone-950 font-bold shadow-md'
                        : inRange
                        ? 'bg-amber-400/25 text-amber-100'
                        : 'text-stone-200 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// --- VERİ SETLERİ ---
const KADIKOY_STOPS = [
  {
    id: 'tramvay',
    time: 'Kapı Önü',
    distance: '5 Metre',
    title: 'Moda Nostaljik Tramvay',
    subtitle: 'Rıza Paşa Sokak — Kapıdan Çıktığınız An',
    desc: 'T3 Kadıköy-Moda nostaljik tramvay hattı tam otelimizin önünden geçer. Bahariye ve Kadıköy çarşısına zahmetsizce süzülün.',
    icon: Train,
    tag: 'TAM KAPI ÖNÜNDE',
    coords: '40.9850° N, 29.0218° E',
  },
  {
    id: 'vapur',
    time: '4–6 Dakika',
    distance: '480 Metre',
    title: 'Kadıköy Rıhtım & Vapur İskelesi',
    subtitle: 'Karaköy, Eminönü, Beşiktaş & Rıhtım Meydanı',
    desc: 'Kadıköy Rıhtım ve Boğaz esintisi eşliğinde Tarihi Yarımada’ya ve Avrupa yakasına trafiksiz, keyifli deniz yolculuğu.',
    icon: Ship,
    tag: 'RIHTIM & DENİZ',
    coords: '40.9904° N, 29.0227° E',
  },
  {
    id: 'metro',
    time: '5 Dakika',
    distance: '420 Metre',
    title: 'M4 Kadıköy Metro & Marmaray',
    subtitle: 'Sabiha Gökçen & Ayrılık Çeşmesi Hattı',
    desc: 'Havalimanından direkt metro ile Kadıköy merkezine ulaşın, kısa bir Moda yürüyüşüyle süitinize yerleşin.',
    icon: Navigation,
    tag: 'RAYLI SİSTEM',
    coords: '40.9901° N, 29.0241° E',
  },
  {
    id: 'otopark',
    time: 'Bitişik Parsel',
    distance: '5 Metre',
    title: 'Bitişik Özel Ücretli Otopark',
    subtitle: 'Otelin Hemen Yanında (Oto Yıkama & Park)',
    desc: 'Tesisimiz bünyesinde otopark yoktur; ancak hemen otelimizin bitişiğinde güvenli özel ücretli otopark & oto yıkama imkanı mevcuttur.',
    icon: Car,
    tag: 'ARAÇ PARKI',
    coords: 'Rıza Paşa Sok. No:33 Yanı',
  },
];


// Yılbaşı dönemi kuralı tek yerde: src/utils/pricing.js (28 Ara – 3 Oca her gece +%25)
const calculateStayPricing = (suite, checkInStr, nightsCount) => {
  let total = 0;
  let weekendNights = 0;
  let weekdayNights = 0;
  let holidayNights = 0;
  for (let i = 0; i < nightsCount; i++) {
    const isWknd = isWeekendNight(checkInStr, i);
    const baseNight = isWknd ? (suite.weekendPrice || suite.price) : suite.price;
    const isHoliday = isHolidayNight(checkInStr, i);
    if (isHoliday) holidayNights += 1;
    total += isHoliday ? Math.round(baseNight * HOLIDAY_RATE) : baseNight;
    if (isWknd) weekendNights += 1;
    else weekdayNights += 1;
  }
  const avgRate = Math.round(total / Math.max(1, nightsCount));
  return { total, avgRate, weekendNights, weekdayNights, holidayNights, hasNyeNight: holidayNights > 0 };
};

const GUEST_REVIEWS = [
  {
    platform: 'Google (350+ Yorum)',
    rating: '4.0 / 5 ★',
    author: 'Doğrulanmış Google Konuğu',
    date: 'Konum & Ulaşım',
    comment:
      'Moda sahiline, kafelere, nostaljik tramvaya ve Kadıköy Rıhtım vapur iskelesine yürüme mesafesinde harika bir konum. Personel çok ilgili ve valizler konusunda yardımcı.',
  },
  {
    platform: 'Airbnb Süper Ev Sahibi',
    rating: 'Doğrulanmış Konaklama',
    author: 'Kadıköy Misafirleri',
    date: '1+1 & Teras Süitler',
    comment:
      'Üst katlardaki teras ve Moda sokak manzaralı odalar çok keyifli. 1+1 daire düzeni aile ve arkadaş grupları için büyük rahatlık sağlıyor.',
  },
  {
    platform: 'Hotels.com & Expedia',
    rating: '7.2 / 10',
    author: 'İstanbul Ziyaretçileri',
    date: 'Merkezi Konum',
    comment:
      'Kadıköy çarşısının ve Moda’nın kalbinde. Vapur iskelesine ve metroya birkaç dakikada yürümek ulaşımı inanılmaz kolaylaştırıyor.',
  },
  {
    platform: 'Obilet / Otelz',
    rating: '7.3 / 10',
    author: 'Doğrulanmış Konuk',
    date: 'Merkez & Arka Bahçe',
    comment:
      'Tarihi Moda dokusunda merkezi bir tesis. Hemen bitişiğinde ücretli otopark olması ve Arka Bahçe avlusu büyük avantaj.',
  },
  {
    platform: 'Trip.com',
    rating: '6.7 – 8.0 / 10',
    author: 'Şehir Gezginleri',
    date: 'Bölge Atmosferi',
    comment:
      'Kafeler sokağına ve tramvay hattına sıfır konum. Kadıköy’ü ve İstanbul’u gezmek isteyenler için başlangıç noktası olarak çok ideal.',
  },
  {
    platform: 'TripAdvisor',
    rating: '4.0 / 5 ★',
    author: 'Gezgin Değerlendirmesi',
    date: 'Kadıköy / Moda',
    comment:
      'Moda’nın en keyifli sokaklarından birinde, ulaşımı kolay, temiz ve ferah süitler. Arka Bahçe kafesi ve 7/24 ilgili ekibiyle öne çıkıyor.',
  },
  {
    platform: 'Google İşletme',
    rating: '4.0 / 5 ★',
    author: 'Butik Konaklama',
    date: '7/24 Resepsiyon',
    comment:
      '7/24 ulaşılabilir ekip, hızlı WhatsApp iletişimi ve bitişik otopark imkanı sayesinde Kadıköy’de pratik ve samimi bir konaklama.',
  },
];

const ARKA_BAHCE_GALLERY = [
  'assets/hotel/arka-bahce/arka-bahce1 (1).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (2).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (3).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (4).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (5).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (6).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (7).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (8).webp',
  'assets/hotel/arka-bahce/arka-bahce1 (9).webp',
];

const ARKA_BAHCE_HIGHLIGHTS = [
  {
    title: 'Sabah Kahvaltısı & Bahçe Esintisi',
    time: '09:30 – 11:30',
    desc: 'Moda’nın gürültüsünden izole, yeşillikler içinde her gün 09:30 – 11:30 arası serpme/tabak kahvaltılar (ücretli) ve taze kavrulmuş nitelikli kahveler.',
  },
  {
    title: 'Restoran Lezzetleri, Taş Fırın & İçecekler',
    time: '09:30 – 02:00',
    desc: 'Ege & dünya mutfağından ana yemekler, taş fırın pideler, el yapımı tatlılar, sıcak-soğuk kahveler ve günün tüm saatlerinde tesis içi servis kapsamında sunulan seçkin içecek çeşitleriyle bağımsız bir kafe-restoran deneyimi.',
  },
  {
    title: 'Otel Misafiri Olmadan da Herkese Açık',
    time: 'Gün Boyu Açık Avlu',
    desc: 'Konaklama şartı olmadan kahve molası, öğle/akşam yemeği veya gece buluşmaları için Arka Bahçe’ye davetlisiniz; otel konuklarına ise öncelikli masa sağlanır.',
  },
];

// İstanbul gününe göre bugün ve gün ekleme (YYYY-AA-GG)
const istToday = () => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
const plusDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export default function App() {
  const containerRef = useRef(null);
  const ambienceRef = useRef(null);

  const { scrollY, scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  const scrollVelocity = useVelocity(scrollY);
  const rawBgBoost = useTransform(
    scrollVelocity,
    [-3400, -1100, 0, 1100, 3400],
    [0.88, 0.46, 0.4, 0.46, 0.88]
  );
  const bgBoostOpacity = useSpring(rawBgBoost, {
    stiffness: 150,
    damping: 26,
    mass: 0.4,
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80,
    damping: 26,
    restDelta: 0.0005,
  });

  const heroScale = useTransform(smoothProgress, [0, 0.22], [1.04, 1.28]);
  const heroRotateY = useTransform(smoothProgress, [0, 0.22], [0, 12]);
  const heroPanX = useTransform(smoothProgress, [0, 0.22], ['0%', '-5%']);
  const heroOpacity = useTransform(smoothProgress, [0, 0.18, 0.25], [1, 0.88, 0]);
  const heroTextY = useTransform(smoothProgress, [0, 0.18], [0, -100]);
  const heroTextZ = useTransform(smoothProgress, [0, 0.18], [0, 110]);

  const streetParallaxY = useTransform(smoothProgress, [0.16, 0.44], [60, -60]);
  const nightGlowOpacity = useTransform(smoothProgress, [0.76, 0.94], [0, 1]);
  const worldBgScale = useTransform(smoothProgress, [0, 0.25, 0.55, 0.85, 1], [1.04, 1.16, 1.32, 1.48, 1.62]);
  const worldBgY = useTransform(smoothProgress, [0, 1], ['0%', '-10%']);
  const worldBgX = useTransform(smoothProgress, [0, 0.45, 0.8, 1], ['0%', '2.5%', '-2.5%', '1%']);
  const worldBgRotate = useTransform(smoothProgress, [0, 0.5, 1], [0, 1.2, -0.9]);

  const [showSplash, setShowSplash] = useState(true);
  // Sezon içindeyse (1 Aralık – 6 Ocak, İstanbul) yılbaşı açılışı, değilse klasik açılış
  const [nySplash] = useState(() => isNewYearSeason());
  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 3000);
    return () => clearTimeout(timer);
  }, []);

  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem('modasuite_lang');
      return saved && TRANSLATIONS[saved] ? saved : 'tr';
    } catch {
      return 'tr';
    }
  });
  const t = TRANSLATIONS[lang] || TRANSLATIONS.tr;

  const changeLang = (code) => {
    setLang(code);
    try {
      localStorage.setItem('modasuite_lang', code);
    } catch {
      // ignore storage errors
    }
  };

  const [customImages, setCustomImages] = useState({});
  const [photoManagerOpen, setPhotoManagerOpen] = useState(false);
  const [galleryLightboxIdx, setGalleryLightboxIdx] = useState(null);
  const [galleryLightboxZoom, setGalleryLightboxZoom] = useState(1);
  const galleryPinchProps = usePinchZoom(galleryLightboxZoom, setGalleryLightboxZoom, 1, 3);

  const [activeChapter, setActiveChapter] = useState(0);
  const [scrollMeters, setScrollMeters] = useState(0);
  const [selectedStop, setSelectedStop] = useState(KADIKOY_STOPS[0]);
  const [inspectSuite, setInspectSuite] = useState(null);
  const [shareCopiedId, setShareCopiedId] = useState(null);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [bookingSuite, setBookingSuite] = useState(SUITES_DATA[0]);
  const [nights, setNights] = useState(1);
  const MAX_NIGHTS = 30;
  // Çıkış tarihi seçilir, gece sayısı kendiliğinden hesaplanır
  const pickCheckOut = (iso) => {
    const n = Math.round((new Date(`${iso}T12:00:00Z`) - new Date(`${checkInDate}T12:00:00Z`)) / 86400000);
    setNights(Math.max(1, Math.min(MAX_NIGHTS, n)));
  };
  const [guests, setGuests] = useState(2);

  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const q = (p.get('oda') || p.get('suite') || '').trim().toLowerCase();
      if (!q) return;
      const num = q.replace(/^oda[-_]?/i, '');
      const matched = SUITES_DATA.find((s) => String(s.roomNum) === num || String(s.id).toLowerCase() === q);
      if (matched) setInspectSuite(matched);
    } catch {}
  }, []);

  // ?odeme veya ?odeme=WEB-20261231-R4-123 → Havale/EFT ödeme & dekont penceresi (WhatsApp'tan gönderilen link)
  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      // ?rez=1&oda=4&giris=2026-12-31&gece=2&kisi=2 → panelden üretilen link: rezervasyon penceresi seçimler dolu açılır
      if (p.has('rez')) {
        const suite = SUITES_DATA.find((s) => String(s.roomNum) === String(p.get('oda') || ''));
        const giris = String(p.get('giris') || '');
        const gece = Math.max(1, Math.min(30, parseInt(p.get('gece') || '1', 10) || 1));
        const kisi = Math.max(1, Math.min(8, parseInt(p.get('kisi') || '2', 10) || 2));
        if (/^\d{4}-\d{2}-\d{2}$/.test(giris)) setCheckInDate(giris);
        setNights(gece);
        setGuests(kisi);
        if (suite) setBookingSuite(suite);
        setBookingConfirmed(false);
        setBookingModalOpen(true);
        return;
      }
      // ?durum veya ?durum=WEB-20270202-R6-325 → rezervasyon durumu sorgu penceresi (kod+telefon ile)
      if (p.has('durum')) {
        setStatusPrefillCode(String(p.get('durum') || '').trim().toUpperCase().slice(0, 40));
        setStatusModalOpen(true);
        return;
      }
      if (!p.has('odeme')) return;
      setPaymentPrefillCode(String(p.get('odeme') || '').trim().toUpperCase().slice(0, 40));
      const tutar = Number(String(p.get('tutar') || '').replace(/[^\d]/g, ''));
      if (tutar > 0) setPaymentPrefillTotal(tutar);
      setPaymentModalOpen(true);
    } catch {}
  }, []);

  const getSuiteShareUrl = (suite) => `https://www.modasuitehotel.com/?oda=${encodeURIComponent(suite.roomNum)}`;
  const handleShareSuite = async (suite, mode = 'copy') => {
    const shareUrl = getSuiteShareUrl(suite);
    const sName = t.suites[suite.id]?.name || suite.name;
    const shareText = `✨ *${sName}* (${suite.area} • ${t.suites[suite.id]?.capacity || ''})\nKadıköy Moda Suite Hotel\n👉 ${shareUrl}`;
    if (mode === 'whatsapp') {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      if (navigator.share) {
        await navigator.share({ title: sName, text: `Kadıköy Moda Suite — ${sName}`, url: shareUrl });
        return;
      }
    } catch {}
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopiedId(suite.id);
      setTimeout(() => setShareCopiedId((prev) => (prev === suite.id ? null : prev)), 2500);
    } catch {}
  };
  const [checkInDate, setCheckInDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [includeArkaBahce, setIncludeArkaBahce] = useState(true);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestCountryCode, setGuestCountryCode] = useState('90'); // varsayılan Türkiye; global misafirler için değiştirilebilir
  const [guestPhoneLocal, setGuestPhoneLocal] = useState(''); // ülke kodu olmadan, misafirin yazdığı yerel numara
  const [guestIdType, setGuestIdType] = useState('TC_KIMLIK');
  const [guestIdNumber, setGuestIdNumber] = useState('');
  const [guestBirthDate, setGuestBirthDate] = useState('');
  const [guestGender, setGuestGender] = useState('belirtilmedi');
  const [guestNationality, setGuestNationality] = useState('');
  const [guestCheckInTime, setGuestCheckInTime] = useState('12:00');
  const [guestNote, setGuestNote] = useState('');
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [couponInfo, setCouponInfo] = useState(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [bookingConfirmed, setBookingConfirmed] = useState(false);
  const [confirmedRoomNum, setConfirmedRoomNum] = useState('');
  const [confirmedBookingInfo, setConfirmedBookingInfo] = useState({ code: '', total: 0 });
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPrefillCode, setPaymentPrefillCode] = useState('');
  const [paymentPrefillTotal, setPaymentPrefillTotal] = useState(0);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusPrefillCode, setStatusPrefillCode] = useState('');
  const [legalModal, setLegalModal] = useState(null); // 'privacy' | 'terms' | 'refund' | null

  useEffect(() => {
    const anyModalOpen = Boolean(inspectSuite || photoManagerOpen || bookingModalOpen || legalModal);
    if (!anyModalOpen) return undefined;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [inspectSuite, photoManagerOpen, bookingModalOpen, legalModal]);
  const [roomFilter, setRoomFilter] = useState('all');
  const [arkaBahceIndex, setArkaBahceIndex] = useState(0);
  const [syncedBookings, setSyncedBookings] = useState(() => loadSyncedBookings());
  const [roomHkStatus, setRoomHkStatus] = useState({});

  useEffect(() => {
    const sbUrl = import.meta.env.VITE_SUPABASE_URL;
    const sbKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!sbUrl || !sbKey) return;
    // Temizlik durumu dakikada bir yenilenir: oda temizlenince sitede "Hazırlanıyor" kendiliğinden "Müsait"e döner
    const loadHk = () => fetch(`${sbUrl}/rest/v1/rooms?select=room_number,housekeeping_status`, {
      headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
    })
      .then((r) => r.json())
      .then((rows) => {
        if (!Array.isArray(rows)) return;
        const map = {};
        rows.forEach((rm) => {
          if (rm?.room_number) map[String(rm.room_number)] = rm.housekeeping_status || 'clean';
        });
        setRoomHkStatus(map);
      })
      .catch(() => {});
    loadHk();
    const iv = setInterval(loadHk, 60000);
    const onFocus = () => loadHk();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); window.removeEventListener('focus', onFocus); };
  }, []);
  const [audioActive, setAudioActive] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY || 0;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY || 0;
        const delta = y - lastY;
        if (y <= 80) {
          setHeaderHidden(false);
        } else if (delta > 6) {
          setHeaderHidden(true);
        } else if (delta < -4) {
          setHeaderHidden(false);
        }
        lastY = y;
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true;
    setIsStandalone(Boolean(standalone));
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const res = await installPromptEvent.userChoice.catch(() => null);
      if (res?.outcome === 'accepted') {
        setInstallPromptEvent(null);
      }
      return;
    }
    setInstallModalOpen(true);
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setArkaBahceIndex((prev) => (prev + 1) % ARKA_BAHCE_GALLERY.length);
    }, 3800);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const syncHandler = () => setSyncedBookings(loadSyncedBookings());
    window.addEventListener('storage', syncHandler);
    window.addEventListener('modasuite:sync', syncHandler);
    return () => {
      window.removeEventListener('storage', syncHandler);
      window.removeEventListener('modasuite:sync', syncHandler);
    };
  }, []);

  const selectedAvailability = getSuiteAvailability(
    bookingSuite.id,
    checkInDate,
    nights,
    syncedBookings,
    bookingSuite.roomNum
  );

  useEffect(() => {
    // Metre ve bölüm göstergesi yalnız geniş ekrandaki alt menüde var; telefonda tüm sayfayı boşuna yeniden çizdirmesin
    if (window.innerWidth < 1024) return undefined;
    const unsubscribe = smoothProgress.on('change', (v) => {
      const nextMeters = Math.round((v * 850) / 20) * 20;
      setScrollMeters((prev) => (prev === nextMeters ? prev : nextMeters));
      const nextChapter =
        v < 0.2 ? 0 : v < 0.42 ? 1 : v < 0.68 ? 2 : v < 0.84 ? 3 : 4;
      setActiveChapter((prev) => (prev === nextChapter ? prev : nextChapter));
    });
    return () => unsubscribe();
  }, [smoothProgress]);

  const toggleAudio = () => {
    if (!ambienceRef.current) {
      ambienceRef.current = new KadikoyAmbienceEngine();
    }
    if (audioActive) {
      ambienceRef.current.stop();
      setAudioActive(false);
    } else {
      ambienceRef.current.start();
      setAudioActive(true);
    }
  };

  useEffect(() => {
    return () => {
      if (ambienceRef.current) ambienceRef.current.stop();
    };
  }, []);

  const handleImageUpload = (mediaKey, file) => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setCustomImages((prev) => ({
      ...prev,
      [mediaKey]: objectUrl,
    }));
  };

  const chaptersMeta = [
    {
      id: 'hero',
      label: t.chapters[0],
      time: '17:45',
      borderClass: 'border-amber-400/30',
      glowBg: 'rgba(251, 191, 36, 0.10)',
      pillBg: 'from-amber-300/90 via-amber-400/90 to-orange-400/90',
      progressGrad: 'from-amber-300 via-orange-400 to-amber-500',
      dotClass: 'bg-amber-400 ring-amber-400/30',
      textAccent: 'text-amber-300',
    },
    {
      id: 'rota',
      label: t.chapters[1],
      time: '19:15',
      borderClass: 'border-sky-400/30',
      glowBg: 'rgba(56, 189, 248, 0.10)',
      pillBg: 'from-sky-300/90 via-cyan-300/90 to-amber-300/90',
      progressGrad: 'from-sky-400 via-cyan-300 to-amber-300',
      dotClass: 'bg-sky-400 ring-sky-400/30',
      textAccent: 'text-sky-300',
    },
    {
      id: 'suitler',
      label: t.chapters[2],
      time: '20:30',
      borderClass: 'border-orange-400/30',
      glowBg: 'rgba(249, 115, 22, 0.10)',
      pillBg: 'from-amber-300/90 via-orange-400/90 to-amber-400/90',
      progressGrad: 'from-amber-400 via-orange-500 to-rose-400',
      dotClass: 'bg-orange-400 ring-orange-400/30',
      textAccent: 'text-orange-300',
    },
    {
      id: 'yorumlar',
      label: t.chapters[3],
      time: '21:45',
      borderClass: 'border-yellow-300/30',
      glowBg: 'rgba(253, 224, 71, 0.09)',
      pillBg: 'from-yellow-200/90 via-amber-300/90 to-amber-400/90',
      progressGrad: 'from-yellow-300 via-amber-300 to-emerald-300',
      dotClass: 'bg-yellow-300 ring-yellow-300/30',
      textAccent: 'text-yellow-200',
    },
    {
      id: 'arkabahce',
      label: t.chapters[4],
      time: '22:30',
      borderClass: 'border-emerald-400/35',
      glowBg: 'rgba(16, 185, 129, 0.12)',
      pillBg: 'from-emerald-300/90 via-teal-300/90 to-emerald-400/90',
      progressGrad: 'from-emerald-400 via-teal-300 to-amber-300',
      dotClass: 'bg-emerald-400 ring-emerald-400/30',
      textAccent: 'text-emerald-300',
    },
  ];
  const activeTheme = chaptersMeta[activeChapter] || chaptersMeta[0];

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  // Oda sayfalarındaki menü/altbilgi bağlantıları: /#suitler → bölüme kaydır, /?yasal=terms → yasal metni aç
  useEffect(() => {
    try {
      const yasal = new URLSearchParams(window.location.search).get('yasal');
      if (['privacy', 'terms', 'refund', 'cookies', 'corporate'].includes(yasal)) setLegalModal(yasal);
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!/^[a-z0-9-]+$/i.test(id)) return;
      let tries = 0;
      const t = setInterval(() => {
        const el = document.getElementById(id);
        if (el || ++tries > 20) {
          clearInterval(t);
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        }
      }, 250);
      return () => clearInterval(t);
    } catch {}
  }, []);

  const [bookingError, setBookingError] = useState('');
  const [cookieConsent, setCookieConsentState] = useState(() => getCookieConsent());

  useEffect(() => {
    trackSiteEvent('page_view', { path: window.location.pathname, title: document.title.slice(0, 60) }, lang);
    const firedDepths = new Set();
    let depthTimer = 0;
    const measureDepth = () => {
      depthTimer = 0;
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      if (docH <= 200) return;
      const pct = Math.round((window.scrollY / docH) * 100);
      for (const mark of [50, 85]) {
        if (pct >= mark && !firedDepths.has(mark)) {
          firedDepths.add(mark);
          trackSiteEvent('scroll_depth', { depth: mark, path: window.location.pathname }, lang);
        }
      }
    };
    // Sayfa yüksekliğini okumak pahalı: kaydırma sırasında en çok 600 ms'de bir
    const onScrollDepth = () => { if (!depthTimer) depthTimer = setTimeout(measureDepth, 600); };
    window.addEventListener('scroll', onScrollDepth, { passive: true });
    return () => { clearTimeout(depthTimer); window.removeEventListener('scroll', onScrollDepth); };
  }, []);

  useEffect(() => {
    const onDocClick = (e) => {
      const el = e.target?.closest?.('a, button');
      if (!el) return;
      const href = el.getAttribute('href') || '';
      const rawText = (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!href && !rawText) return;
      if (href.includes('wa.me')) {
        // Reklamdan gelen misafirin WhatsApp mesajına kısa kaynak kodu eklenir: (Ref: IGR)
        if (el.tagName === 'A') el.setAttribute('href', withRef(href, getBookingSource().source));
        trackSiteEvent('site_click', { type: 'whatsapp', label: rawText || 'WhatsApp', href: href.slice(0, 80) }, lang);
      } else if (href.startsWith('tel:')) {
        trackSiteEvent('site_click', { type: 'phone', label: rawText || 'Telefon', href }, lang);
      } else if (href.includes('musteri.html')) {
        trackSiteEvent('site_click', { type: href.includes('tip=otel') ? 'otel_giris' : 'arka_bahce', label: rawText || 'Misafir Portalı', href }, lang);
      } else if (href.includes('google.com/maps') || href.includes('instagram.com') || href.includes('tiktok.com')) {
        trackSiteEvent('site_click', { type: 'external', label: rawText || 'Dış Link', href: href.slice(0, 80) }, lang);
      } else if (el.tagName === 'BUTTON' && rawText && /rezervasyon|incele|galeri|oda|bahçe|wifi|harita|rota|ara|whatsapp/i.test(rawText)) {
        trackSiteEvent('site_click', { type: 'button', label: rawText }, lang);
      }
    };
    document.addEventListener('click', onDocClick, { passive: true });
    return () => document.removeEventListener('click', onDocClick);
  }, [lang]);

  // Bir odanın önümüzdeki 30 gündeki ilk boş gecesi ('' = yok)
  const firstFreeNight = useCallback((roomNum) => {
    const start = istToday();
    for (let i = 0; i < 30; i += 1) {
      const d = plusDays(start, i);
      if (isRoomAvailable(roomNum, d, 1, syncedBookings).isAvailable) return d;
    }
    return '';
  }, [syncedBookings]);
  // Yılbaşı düğmeleri dolu geceye göndermesin: 31 Aralık boşsa o gece, değilse en yakın boş gece
  const newYearNight = useMemo(() => {
    const nye = '2026-12-31';
    if (istToday() <= nye && SUITES_DATA.some((x) => isRoomAvailable(x.roomNum, nye, 1, syncedBookings).isAvailable)) return nye;
    return SUITES_DATA.map((x) => firstFreeNight(x.roomNum)).filter(Boolean).sort()[0] || '';
  }, [syncedBookings, firstFreeNight]);
  const openBookingAt = (suite, night) => {
    if (night) { setCheckInDate(night); setNights(1); }
    setBookingSuite(suite || SUITES_DATA.find((x) => night && isRoomAvailable(x.roomNum, night, 1, syncedBookings).isAvailable) || SUITES_DATA[0]);
    setBookingConfirmed(false);
    setBookingModalOpen(true);
  };

  const openBookingFor = (suite) => {
    setBookingError('');
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // Seçili tarih geçmişte kaldıysa bugüne al; yılbaşı tarihleri artık sıfırlanmaz (fiyat tüm girişlerde aynı kuralla hesaplanır)
    const targetDate = !checkInDate || checkInDate < todayStr ? todayStr : checkInDate;
    if (targetDate !== checkInDate) setCheckInDate(targetDate);
    const chosen = suite || SUITES_DATA.find(
      (s) => isRoomAvailable(s.roomNum, targetDate, nights, syncedBookings).isAvailable
    ) || SUITES_DATA[0];
    setBookingSuite(chosen);
    setBookingConfirmed(false);
    setBookingModalOpen(true);
    trackSiteEvent('booking_modal_open', { suiteId: chosen.id, roomNum: chosen.roomNum, checkInDate: targetDate, nights, guests }, lang);
  };

  const checkOutDate = addDays(checkInDate, nights);
  const stayPricing = calculateStayPricing(bookingSuite, checkInDate, nights);
  const activeDiscountPct = couponInfo?.valid ? Number(couponInfo.discountPct || 0) : 0;
  const discountedTotal = activeDiscountPct > 0 ? Math.round(stayPricing.total * (1 - activeDiscountPct / 100)) : stayPricing.total;
  const discountedAvgRate = activeDiscountPct > 0 ? Math.round(discountedTotal / Math.max(1, nights)) : stayPricing.avgRate;

  const verifyBookingCoupon = async (rawCode = couponCodeInput) => {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) { setCouponInfo(null); return; }
    const phoneDigits = String(guestPhone || '').replace(/\D/g, '');
    if (phoneDigits.length < 10) {
      setCouponInfo({ valid: false, msg: '🔒 Kupon doğrulamak için önce Telefon Numaranızı girin (kuponlar kişiye/numaraya özeldir).' });
      return;
    }
    setCouponBusy(true);
    try {
      const r = await fetch(`https://panel.modasuitehotel.com/api/coupon?code=${encodeURIComponent(code)}&phone=${encodeURIComponent(phoneDigits)}`);
      const d = await r.json();
      if (!r.ok || !d.ok) {
        setCouponInfo({ valid: false, msg: d?.error || 'Kupon bulunamadı veya bu telefon numarasına ait değil.' });
        return;
      }
      if (d.status !== 'active') {
        setCouponInfo({ valid: false, msg: d.status === 'redeemed' ? 'Bu kupon daha önce kullanılmış.' : 'Bu kuponun süresi dolmuş.' });
        return;
      }
      const pct = Number(d.coupon?.discount_pct || (d.coupon?.did_google_review ? 5 : 0));
      setCouponInfo({
        valid: true,
        code,
        discountPct: pct,
        rewardTitle: d.coupon?.reward_title || '',
        msg: pct > 0 ? `✅ ${code} aktif! %${pct} direkt indirim uygulandı.` : `✅ ${code} doğrulandı: ${d.coupon?.reward_title || 'İkram aktif'}`,
      });
    } catch {
      setCouponInfo({ valid: false, msg: 'Kupon kontrol edilemedi, lütfen tekrar deneyin.' });
    } finally {
      setCouponBusy(false);
    }
  };

  const bookingBusyRef = useRef(false);
  const saveBookingRecord = async () => {
    setBookingError('');
    if (bookingBusyRef.current) return null;
    if (!isRoomAvailable(bookingSuite.roomNum, checkInDate, nights, syncedBookings).isAvailable) {
      setBookingError(lang === 'tr' ? 'Seçili oda bu tarihlerde dolu. Lütfen yukarıdan müsait bir oda seçin.' : 'This room is booked for these dates. Please choose an available room above.');
      trackSiteEvent('booking_error', { reason: 'room_unavailable', roomNum: bookingSuite.roomNum }, lang);
      return null;
    }
    if (String(guestName || '').trim().length < 2) {
      setBookingError(lang === 'tr' ? 'Lütfen Ad Soyad alanını eksiksiz girin.' : 'Please enter your full name.');
      trackSiteEvent('booking_error', { reason: 'missing_name' }, lang);
      return null;
    }
    if (String(guestPhone || '').replace(/\D/g, '').length < 10) {
      setBookingError(lang === 'tr' ? 'Lütfen geçerli bir telefon numarası girin (en az 10 hane).' : 'Please enter a valid phone number (at least 10 digits).');
      trackSiteEvent('booking_error', { reason: 'invalid_phone' }, lang);
      return null;
    }
    const extraParts = [
      guestCheckInTime && guestCheckInTime !== '12:00' ? `Giriş: ${guestCheckInTime}` : '',
      guestIdNumber.trim() ? `${guestIdType}: ${guestIdNumber.trim()}` : '',
      couponInfo?.valid ? `VIP Kupon: ${couponInfo.code}${activeDiscountPct > 0 ? ` (-%${activeDiscountPct})` : ''}` : '',
      guestNote.trim() ? `Not: ${guestNote.trim()}` : '',
    ].filter(Boolean);
    const { booking, updatedBookings, syncPromise } = createWebReservation({
      suiteId: bookingSuite.id,
      roomNum: bookingSuite.roomNum,
      suiteName: `${bookingSuite.name}${extraParts.length ? ` (${extraParts.join(' • ')})` : ''}`,
      checkIn: checkInDate,
      nights,
      guests,
      guestName,
      guestPhone,
      rate: discountedAvgRate,
      total: discountedTotal,
      includeArkaBahce,
    });
    // Misafire "alındı" demeden ÖNCE sunucunun kaydı gerçekten aldığını bekle (önceden sunucu reddetse de onay gösteriliyordu)
    bookingBusyRef.current = true;
    let res;
    try {
      res = await Promise.race([
        syncPromise || Promise.resolve({ ok: true }),
        new Promise((r) => setTimeout(() => r({ ok: false, error: 'timeout' }), 15000)),
      ]);
    } finally {
      bookingBusyRef.current = false;
    }
    if (!res || !res.ok) {
      refreshPublicOccupiedDates();
      setBookingError(/overlap|no_overlap|exclusion|dolu/i.test(String(res?.error || ''))
        ? (lang === 'tr' ? 'Bu tarihlerde oda az önce doldu. Lütfen başka bir tarih/oda seçin veya WhatsApp ile bize yazın.' : 'This room was just booked for these dates. Please choose another date/room or message us on WhatsApp.')
        : /numara|yoğun|telefon/i.test(String(res?.error || ''))
        ? (lang === 'tr' ? String(res.error) : 'Too many booking attempts. Please message us on WhatsApp.')
        : (lang === 'tr' ? 'Rezervasyon şu an kaydedilemedi. Lütfen tekrar deneyin veya aşağıdaki WhatsApp butonuyla bize yazın.' : 'The booking could not be saved right now. Please try again or message us on WhatsApp.'));
      trackSiteEvent('booking_error', { reason: 'server_reject' }, lang);
      return null;
    }
    // Kupon yalnızca rezervasyon gerçekten kaydedildikten sonra kullanılmış sayılır
    if (couponInfo?.valid && couponInfo.code) {
      fetch('https://panel.modasuitehotel.com/api/coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'redeem', code: couponInfo.code, phone: guestPhone, staff_name: 'Web Rezervasyon Oto' }),
      }).catch(() => {});
    }
    setSyncedBookings(updatedBookings);
    setConfirmedRoomNum(booking.room);
    setConfirmedBookingInfo({ code: res.reservationCode || '', total: Number(res.total || booking.rate || 0) });
    setBookingConfirmed(true);
    trackSiteEvent('booking_submit', { roomNum: booking.room, checkInDate, nights, guests, rate: booking.rate }, lang);
    return booking;
  };

  const handleBookingSubmit = (e) => {
    e.preventDefault();
    saveBookingRecord();
  };

  const whatsappBookingHref = (() => {
    const fmtD = (iso) => {
      const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
    };
    const coIso = (() => {
      try {
        const d = new Date(`${checkInDate}T12:00:00`);
        d.setDate(d.getDate() + Math.max(1, Number(nights || 1)));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      } catch {
        return '';
      }
    })();
    const lines = [
      'Merhaba Moda Suite, web sitesi üzerinden rezervasyon talebim:',
      `• Oda: ${bookingSuite.name}`,
      `• Tarih: ${fmtD(checkInDate)} (${guestCheckInTime} giriş) → ${fmtD(coIso)} (11:00 çıkış) • ${nights} gece / ${guests} kişi`,
      `• Toplam Tutar: ₺${Number(discountedTotal || 0).toLocaleString('tr-TR')} (KDV ve Konaklama Vergisi dahil)${couponInfo?.valid ? ` • VIP Kupon: ${couponInfo.code}${activeDiscountPct > 0 ? ` (-%${activeDiscountPct})` : ''}` : ''}`,
      includeArkaBahce ? '• Arka Bahçe: Öncelikli masa ayrılması rica edilir' : '',
      confirmedBookingInfo?.code ? `• Rez. Kodu: ${confirmedBookingInfo.code}` : '',
      guestName.trim() ? `• Ad Soyad: ${guestName.trim()}` : '',
      guestPhone.trim() ? `• Telefon: ${guestPhone.trim()}` : '',
      // Kimlik no ve doğum tarihi WhatsApp'a yazılmaz (KVKK); yalnız rezervasyon kaydında durur.
      guestNationality.trim() ? `• Uyruk: ${guestNationality.trim()}` : '',
      guestNote.trim() ? `• Not: ${guestNote.trim()}` : '',
    ].filter(Boolean);
    return `https://wa.me/${HOTEL_INFO.whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
  })();

  return (
    <div
      ref={containerRef}
      className="relative min-h-screen bg-[#0c1427] text-stone-100 selection:bg-amber-400 selection:text-stone-950 page-clip font-sans"
    >
      {/* 3D SİNEMATİK MARVEL GEÇİŞLİ TÜM SİTE ARKA PLANI (assets/69258.jpg) */}
      <div className="fixed inset-[-8%] pointer-events-none z-0 overflow-hidden">
        <motion.img
          src="assets/69258.jpg"
          alt=""
          aria-hidden="true"
          style={{
            ...(IS_LITE ? { scale: 1.16, opacity: 0.4 } : { scale: worldBgScale, y: worldBgY, x: worldBgX, rotate: worldBgRotate, opacity: bgBoostOpacity }),
          }}
          className={`w-full h-full object-cover object-center ${IS_LITE ? '' : 'will-change-transform saturate-115 contrast-105'}`}
        />
      </div>
      <div className="fixed inset-0 pointer-events-none z-0 bg-gradient-to-b from-[#0b1324]/45 via-[#0e172e]/35 to-[#080e1c]/65" />

      {/* Gece & Arka Bahçe Geçişinde Ortaya Çıkan Zümrüt & Altın Işık Halesi */}
      <motion.div
        style={{ opacity: nightGlowOpacity }}
        className="fixed inset-0 pointer-events-none z-0 bg-[radial-gradient(circle_at_75%_30%,rgba(16,185,129,0.18),transparent_55%),radial-gradient(circle_at_20%_80%,rgba(245,158,11,0.14),transparent_50%)]"
      />

      {/* Kış: Buzlu Pencere Vinyeti + Gerçekçi Kar Yağışı + Yılbaşı Işıkları */}
      {/* Kar ve buz yalnız Aralık–Şubat */}
      {[11, 0, 1].includes(new Date().getMonth()) && (
        <>
          <div className="fixed inset-0 pointer-events-none z-[29] winter-vignette" aria-hidden="true" />
          <WinterSnowCanvas />
        </>
      )}
      <NewYearGarland />
      <NewYearCountdown lang={lang} />

      {/* 3 Saniyelik Liquid Glass Açılış Animasyonu */}
      {showSplash && nySplash && <NewYearSplash lang={lang} onDone={() => setShowSplash(false)} />}
      {showSplash && !nySplash && (
        <div
          onClick={() => setShowSplash(false)}
          className="fixed inset-0 z-[200] flex items-center justify-center p-6 cursor-pointer select-none"
          style={{ background: "#12192b url('assets/69258.jpg') center/cover no-repeat" }}
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(245,158,11,0.18),transparent_55%)] bg-[#0a1020]/50 backdrop-blur-xl" />
          <div className="relative z-10 flex flex-col items-center gap-3.5 px-8 py-7 rounded-[28px] bg-white/[0.11] border border-amber-400/45 shadow-[0_24px_60px_rgba(0,0,0,0.48)] backdrop-blur-2xl text-center">
            <img
              src="assets/glass-emblem-logo.jpg"
              alt="Moda Suite Hotel"
              className="w-24 h-24 rounded-full object-cover border-2 border-amber-400/70 shadow-[0_10px_28px_rgba(245,158,11,0.3)]"
            />
            <div className="font-serif text-2xl font-bold tracking-[0.22em] text-white">MODA SUITE</div>
            <div className="text-[11px] tracking-[0.18em] uppercase text-amber-300">Boutique Suites &amp; Arka Bahçe</div>
            <div className="w-40 h-1 rounded-full bg-white/15 overflow-hidden mt-1">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400"
                style={{ animation: 'modaSplashProgress 3s linear forwards' }}
              />
            </div>
          </div>
        </div>
      )}

      {/* --- APPLE DYNAMIC ISLAND TARZI ÇİFT KATMANLI ŞEFFAF LIQUID GLASS ÜST BAR --- */}
      <header
        className={`fixed top-0 left-0 right-0 z-40 px-3 sm:px-6 safe-top pointer-events-none flex flex-col items-center gap-1.5 transition-all duration-300 ease-out ${
          headerHidden ? 'opacity-0 -translate-y-8' : 'opacity-100 translate-y-0'
        }`}
      >
        {/* Üst Dynamic Island: Ortalanmış Büyük Logo & Marka */}
        <button
          onClick={() => scrollToSection('hero')}
          className={`${headerHidden ? 'pointer-events-none' : 'pointer-events-auto'} group flex items-center gap-3 px-5 py-2 rounded-full liquid-glass bg-white/[0.1] hover:bg-white/[0.16] border border-amber-400/45 shadow-[0_12px_35px_rgba(0,0,0,0.32)] transition-all`}
        >
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden border-2 border-amber-400/70 shadow-md shadow-amber-500/25 shrink-0">
            <img
              src="assets/glass-emblem-logo.jpg"
              alt="Moda Suite Kadıköy İstanbul Logo"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
            />
          </div>
          <div className="flex flex-col items-center text-center leading-tight whitespace-nowrap">
            <span className="font-serif tracking-[0.18em] text-sm sm:text-base font-bold text-white">
              {HOTEL_INFO.name}
            </span>
            <span className="text-[10px] sm:text-[11px] text-amber-200/95 font-medium tracking-wider mt-0.5">
              {HOTEL_INFO.subtitle}
            </span>
          </div>
        </button>

        {/* Alt Dynamic Island: Ortalanmış Menü, Dil & Hızlı Aksiyonlar */}
        <div
          style={{
            background: `linear-gradient(135deg, ${activeTheme.glowBg} 0%, rgba(13, 21, 40, 0.55) 55%, rgba(255, 255, 255, 0.04) 100%)`,
          }}
          className={`relative overflow-hidden rounded-full liquid-glass ${activeTheme.borderClass} transition-all duration-700 px-2.5 sm:px-4 py-1.5 flex items-center justify-center gap-1.5 sm:gap-2.5 ${headerHidden ? 'pointer-events-none' : 'pointer-events-auto'} shadow-[0_12px_36px_rgba(0,0,0,0.4)] max-w-full`}
        >
          {/* Alt Kenar Canlı Scroll İlerleme Işık Çizgisi */}
          <motion.div
            style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
            className={`absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r ${activeTheme.progressGrad} opacity-80 pointer-events-none`}
          />

          {/* Masaüstü Adaptif Liquid Glass Tab Menüsü */}
          <nav className="hidden lg:flex items-center gap-0.5 liquid-glass-pill p-0.5 rounded-full shrink-0">
            {[
              { id: 'hero', label: 'Moda Suite' },
              { id: 'rota', label: t.nav.rota },
              { id: 'suitler', label: t.nav.suitler },
              { id: 'yorumlar', label: t.nav.yorumlar },
              { id: 'arkabahce', label: t.nav.arkaBahce },
            ].map((ch, idx) => {
              const isActive = activeChapter === idx;
              return (
                <button
                  key={ch.id}
                  onClick={() => scrollToSection(ch.id)}
                  className={`relative px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors duration-300 ${
                    isActive
                      ? 'text-stone-950 font-semibold'
                      : 'text-stone-200/85 hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeTabGlass"
                      transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                      className={`absolute inset-0 rounded-full bg-gradient-to-r ${activeTheme.pillBg} shadow-[0_4px_18px_rgba(255,255,255,0.18)]`}
                    />
                  )}
                  <span className="relative z-10">{ch.label}</span>
                </button>
              );
            })}
            <a
              href="/hakkimizda/"
              className="px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap text-stone-200/85 hover:text-white transition-colors duration-300"
            >
              {lang === 'en' ? 'About' : lang === 'ru' ? 'О нас' : lang === 'de' ? 'Über uns' : 'Hakkımızda'}
            </a>
          </nav>

          {/* Sağ Aksiyonlar (Tek Satır Kompakt + Dil Seçici) */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div
              className="flex items-center rounded-full bg-white/[0.06] border border-white/15 p-0.5"
              role="group"
              aria-label="Language"
            >
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => changeLang(l.code)}
                  title={l.name}
                  className={`px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] font-bold transition-all ${
                    lang === l.code
                      ? 'bg-amber-400 text-stone-950 shadow-sm'
                      : 'text-stone-300 hover:text-white'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <a
              href={HOTEL_INFO.instagramUrl}
              target="_blank"
              rel="noreferrer"
              title="Instagram @modasuitehotel"
              className="hidden sm:flex items-center justify-center w-7 h-7 rounded-full bg-white/[0.06] hover:bg-pink-500/20 border border-white/15 hover:border-pink-400/40 text-pink-300 transition-all shrink-0"
            >
              <Instagram className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </a>
            <a
              href={HOTEL_INFO.facebookUrl}
              target="_blank"
              rel="noreferrer"
              title="Facebook @modasuitehotel"
              aria-label="Facebook @modasuitehotel"
              className="hidden sm:flex lg:hidden xl:flex items-center justify-center w-7 h-7 rounded-full bg-white/[0.06] hover:bg-blue-500/20 border border-white/15 hover:border-blue-400/40 text-blue-300 transition-all shrink-0"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true">
                <path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.4l.6-3H13v-1.5c0-.28.22-.5.5-.5z" />
              </svg>
            </a>
            <a
              href={HOTEL_INFO.tiktokUrl}
              target="_blank"
              rel="noreferrer"
              title="TikTok @moda.suite"
              className="hidden sm:flex lg:hidden xl:flex items-center justify-center w-7 h-7 rounded-full bg-white/[0.06] hover:bg-cyan-500/20 border border-white/15 hover:border-cyan-400/40 text-cyan-200 transition-all shrink-0"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true">
                <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
              </svg>
            </a>
            <a
              href="musteri.html?tip=otel"
              title="Otel Misafiri Girişi (T.C. Kimlik / Pasaport)"
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-300/35 text-sky-200 text-[11px] font-semibold whitespace-nowrap transition-all"
            >
              <span>🏨</span>
              <span className="hidden sm:inline">Misafir Girişi</span>
            </a>

            <button
              type="button"
              onClick={() => { setStatusPrefillCode(''); setStatusModalOpen(true); }}
              title={lang === 'tr' ? 'Rezervasyonumu sorgula' : 'Check my booking'}
              aria-label={lang === 'tr' ? 'Rezervasyonumu sorgula' : 'Check my booking'}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-300/35 text-emerald-200 text-[11px] font-semibold whitespace-nowrap transition-all"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">{lang === 'tr' ? 'Rezervasyon Sorgula' : 'My booking'}</span>
            </button>

            <button
              onClick={() => setPhotoManagerOpen(true)}
              title={t.galleryModal.title}
              className="flex max-[359px]:hidden items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-amber-400/30 text-amber-300 text-[11px] font-medium whitespace-nowrap transition-all"
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t.nav.galeri}</span>
            </button>

            <button
              onClick={toggleAudio}
              title={audioActive ? t.nav.ambiyansOn : t.nav.ambiyansOff}
              className={`hidden sm:flex items-center justify-center w-7 h-7 rounded-full border transition-all ${
                audioActive
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  : 'bg-white/[0.06] border-white/15 text-stone-200 hover:bg-white/10'
              }`}
            >
              {audioActive ? (
                <Volume2 className="w-3.5 h-3.5 animate-pulse shrink-0" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>

            <button
              onClick={() => openBookingFor(null)}
              className="px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-semibold text-[11px] whitespace-nowrap shadow-lg shadow-amber-500/25 hover:brightness-110 active:scale-95 transition-all flex items-center gap-1"
            >
              <span>{t.nav.cta}</span>
              <ArrowUpRight className="hidden sm:block w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>
      </header>

      {/* --- ALT ORTA ŞIK LIQUID GLASS ROTA & BÖLÜM DOCK'U (FOOTER'DA OTOMATİK GİZLENİR) --- */}
      <aside
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-30 hidden lg:flex items-center transition-all duration-500 ${
          scrollMeters >= 790
            ? 'opacity-0 translate-y-6 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div
          style={{
            background: `linear-gradient(90deg, ${activeTheme.glowBg} 0%, rgba(16, 25, 46, 0.72) 50%, ${activeTheme.glowBg} 100%)`,
          }}
          className={`rounded-full liquid-glass ${activeTheme.borderClass} transition-all duration-700 px-3.5 py-2 flex items-center gap-2 shadow-[0_14px_40px_rgba(0,0,0,0.45)]`}
        >
          <div className={`flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider ${activeTheme.textAccent} pr-2.5 border-r border-white/15 shrink-0`}>
            <Compass className="w-3.5 h-3.5" />
            <span>{scrollMeters}m / 850m</span>
            <span className="text-stone-400">•</span>
            <span className="flex items-center gap-1">
              {activeChapter >= 4 ? (
                <Moon className="w-3 h-3 text-emerald-400" />
              ) : (
                <Sun className="w-3 h-3 text-amber-400" />
              )}
              {chaptersMeta[activeChapter]?.time}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {chaptersMeta.map((item, idx) => {
              const isActive = activeChapter === idx;
              const isPassed = activeChapter > idx;
              return (
                <button
                  key={item.id}
                  onClick={() => scrollToSection(item.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] transition-all whitespace-nowrap ${
                    isActive
                      ? 'bg-amber-400/20 text-white font-semibold border border-amber-400/40 shadow-sm'
                      : isPassed
                      ? 'text-stone-200 hover:bg-white/10'
                      : 'text-stone-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full transition-all ${
                      isActive
                        ? 'bg-amber-400 scale-110'
                        : isPassed
                        ? 'bg-emerald-400'
                        : 'bg-white/25'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      <main>
      {/* =====================================================================
          BÖLÜM 1: HERO — KADIKÖY GÜN BATIMI & 3D DOLLY ZOOM
      ===================================================================== */}
      <section id="hero" className="relative h-[122vh] w-full">
        <div
          className="relative min-h-screen w-full overflow-hidden flex items-start justify-center pt-36 sm:pt-36 lg:pt-36 pb-8"
          style={{ perspective: 1400 }}
        >
          <motion.div
            style={{
              ...(IS_LITE ? { scale: 1.04 } : { scale: heroScale, rotateY: heroRotateY, x: heroPanX, opacity: heroOpacity }),
              WebkitMaskImage: 'linear-gradient(to bottom, black 50%, rgba(0,0,0,0.5) 78%, transparent 100%)',
              maskImage: 'linear-gradient(to bottom, black 50%, rgba(0,0,0,0.5) 78%, transparent 100%)',
            }}
            className="absolute inset-0 w-[108%] -left-[4%] h-full will-change-transform"
          >
            <SmartPhoto
              mediaItem={INITIAL_MEDIA.heroSunset}
              customSrc={customImages.heroSunset}
              alt="Kadıköy Moda Suite ve Nostaljik Tramvay"
              className="w-full h-full object-cover object-center brightness-105 contrast-105 saturate-110"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[#0b1324]/25 via-transparent to-transparent" />
          </motion.div>

          <motion.div
            style={IS_LITE ? undefined : { y: heroTextY, z: heroTextZ }}
            className="relative z-20 max-w-4xl mx-auto px-4 sm:px-8 text-center"
          >
            <div className="relative overflow-hidden rounded-3xl bg-[#091122]/22 backdrop-blur-sm border border-amber-300/35 px-5 py-5 sm:px-9 sm:py-6 shadow-[0_18px_50px_rgba(0,0,0,0.38)]">
              {/* Hafif transparan yılbaşı köşe süslemeleri & ışıkları (sıfır kasma) */}
              <NewYearHeroOrnaments />
              <div aria-hidden="true" className="pointer-events-none select-none absolute top-0 left-12 right-12 flex justify-around opacity-55">
                {['bg-amber-300', 'bg-rose-400', 'bg-emerald-400', 'bg-amber-300', 'bg-rose-400', 'bg-emerald-400', 'bg-amber-300', 'bg-rose-400'].map((c, i) => (
                  <span key={i} style={{ animationDelay: `${i * 220}ms` }} className={`w-1.5 h-1.5 rounded-full ${c} animate-pulse will-change-opacity`} />
                ))}
              </div>
            <motion.img
              src="assets/logo-badge.png"
              alt="Moda Suite Kadıköy & Boğaz Arması"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.7 }}
              className="w-32 h-32 sm:w-40 sm:h-40 md:w-52 md:h-52 mx-auto mb-1 object-contain drop-shadow-[0_12px_36px_rgba(251,191,36,0.5)]"
            />
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/[0.1] backdrop-blur-md border border-amber-400/40 text-amber-300 text-[11px] sm:text-sm tracking-[0.18em] uppercase mb-2 shadow-xl"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>{t.hero.badge}</span>
            </motion.div>

            {/* Yılbaşı gecesi satış düğmesi: 31 Aralık 2026 bitince kendiliğinden kalkar */}
            {Date.now() < Date.parse('2027-01-01T00:00:00+03:00') && (
            <div className="mb-3 flex justify-center">
              <button
                type="button"
                onClick={() => openBookingAt(null, newYearNight)}
                className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gradient-to-r from-rose-600/35 via-amber-500/25 to-emerald-600/35 hover:brightness-115 border border-amber-300/55 text-amber-100 text-xs font-bold shadow-lg transition active:scale-95"
              >
                <span>🎄</span>
                <span>{newYearNight === '2026-12-31' || !newYearNight ? (lang === 'tr' ? '🎅 Yılbaşı Gecesi Özel • 31 Aralık Süitlerini Gör' : '🎅 New Year’s Eve • See rooms for 31 December') : (lang === 'tr' ? `🎅 Yılbaşı haftası • ${nightLabel(newYearNight, lang)} için boş odalar` : `🎅 New Year week • Free rooms for ${nightLabel(newYearNight, lang)}`)}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-300" />
              </button>
            </div>
            )}

            {/* Rezervasyonu olan misafir ilk ekranda görsün */}
            <div className="mb-3 flex justify-center">
              <button
                type="button"
                onClick={() => { setStatusPrefillCode(''); setStatusModalOpen(true); }}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-full bg-emerald-600/70 hover:bg-emerald-500/80 border border-emerald-200/70 text-white text-sm font-bold shadow-lg transition active:scale-95"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span>{lang === 'tr' ? 'Rezervasyonumu Sorgula' : lang === 'de' ? 'Meine Buchung prüfen' : lang === 'ru' ? 'Проверить бронь' : 'Check my booking'}</span>
              </button>
            </div>

            <motion.h1
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.95, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
              className="font-serif text-3xl sm:text-5xl md:text-6xl font-bold tracking-tight text-white leading-[1.06] drop-shadow-[0_6px_24px_rgba(0,0,0,0.95)]"
            >
              {t.hero.title1}
              <span className="block bg-gradient-to-r from-amber-300 via-orange-300 to-amber-200 bg-clip-text text-transparent mt-1 drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)]">
                {t.hero.title2}
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.95, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl mx-auto mt-3.5 text-stone-100 text-sm sm:text-base font-normal leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
            >
              {t.hero.subtitleBefore}{' '}
              <strong className="text-amber-300 font-semibold">{t.hero.subtitleHighlight1}</strong>{' '}
              {t.hero.subtitleMid}{' '}
              <strong className="text-emerald-300 font-semibold">{t.hero.subtitleHighlight2}</strong>
              {t.hero.subtitleAfter}
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.9, delay: 0.38 }}
              className="mt-5 flex flex-wrap items-center justify-center gap-3 sm:gap-4"
            >
              <button
                onClick={() => scrollToSection('suitler')}
                className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-semibold text-sm sm:text-base shadow-[0_14px_35px_rgba(245,158,11,0.35)] hover:scale-[1.03] transition-transform flex items-center gap-2"
              >
                <span>{t.hero.ctaPrimary}</span>
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => scrollToSection('rota')}
                className="px-6 py-3.5 rounded-2xl bg-white/[0.12] hover:bg-white/[0.2] backdrop-blur-xl border border-white/25 text-white font-medium text-sm sm:text-base transition-all flex items-center gap-2"
              >
                <MapPin className="w-4 h-4 text-amber-400" />
                <span>{t.hero.ctaSecondary}</span>
              </button>
            </motion.div>

            <motion.div
              animate={{ y: [0, 8, 0] }}
              transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
              className="mt-5 flex flex-col items-center gap-1.5 text-[11px] text-stone-300 tracking-widest uppercase"
            >
              <span>{t.hero.scrollHint}</span>
              <div className="w-5 h-8 rounded-full border border-white/35 flex justify-center pt-1.5">
                <div className="w-1 h-2 rounded-full bg-amber-400" />
              </div>
            </motion.div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* =====================================================================
          3D MİMARİ GEÇİŞ KÖPRÜSÜ — HERO İLE KADIKÖY ROTASI ARASI
      ===================================================================== */}
      <section className="relative z-20 mt-4 sm:mt-6 px-4 sm:px-8 pb-6">
        <div className="max-w-7xl mx-auto">
          <div
            className="rounded-3xl bg-gradient-to-br from-white/[0.11] via-[#1b2b4d]/45 to-white/[0.04] backdrop-blur-xl border border-white/20 p-5 sm:p-7 shadow-[0_24px_70px_rgba(0,0,0,0.45)]"
            style={{ perspective: 1400 }}
          >
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              {[
                {
                  img: 'assets/manzara1.webp',
                  tag: 'KADIKÖY & MODA',
                  title: t.hero.ctaSecondary,
                  target: 'rota',
                  tilt: 'lg:[transform:rotateY(6deg)]',
                  accent: 'border-sky-400/35',
                },
                {
                  img: 'assets/69258.jpg',
                  tag: 'MODA • NOSTALJİK TRAMVAY',
                  title: t.rota.stops.tramvay.title,
                  target: 'rota',
                  tilt: 'lg:[transform:rotateY(2deg)]',
                  accent: 'border-amber-400/40',
                },
                {
                  img: 'assets/logo-banner.png?v=2',
                  isLogo: true,
                  tag: 'MODA SUITE HOTEL',
                  title: t.suitesSection.filters.all,
                  target: 'suitler',
                  tilt: 'lg:[transform:rotateY(-2deg)]',
                  accent: 'border-orange-400/35',
                },
                {
                  img: 'assets/hotel/arka-bahce/arka-bahce1 (1).webp',
                  tag: '09:30 – 02:00',
                  title: 'Arka Bahçe',
                  target: 'arkabahce',
                  tilt: 'lg:[transform:rotateY(-6deg)]',
                  accent: 'border-emerald-400/40',
                },
              ].map((card, i) => (
                <motion.button
                  key={i}
                  type="button"
                  onClick={() => scrollToSection(card.target)}
                  whileHover={{ y: -6, scale: 1.03, rotateY: 0 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                  className={`group relative h-36 sm:h-44 rounded-2xl overflow-hidden border ${card.accent} ${card.tilt} transition-transform duration-500 text-left shadow-xl ${
                    card.isLogo ? 'bg-[#10192e]/65 backdrop-blur-md' : ''
                  }`}
                >
                  <img
                    src={card.img}
                    alt={card.title}
                    loading="lazy"
                    decoding="async"
                    className={
                      card.isLogo
                        ? 'w-full h-full object-contain px-1 pt-1 pb-6 opacity-95 group-hover:scale-[1.03] transition-transform duration-700 drop-shadow-[0_6px_18px_rgba(251,191,36,0.35)]'
                        : 'w-full h-full object-cover group-hover:scale-110 transition-transform duration-700'
                    }
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#091122]/85 via-[#091122]/20 to-transparent" />
                  <div className="absolute bottom-3 left-3 right-3">
                    <span className="text-[9px] sm:text-[10px] font-bold tracking-widest uppercase text-amber-300 block">
                      {card.tag}
                    </span>
                    <span className="text-xs sm:text-sm font-serif font-semibold text-white leading-snug">
                      {card.title}
                    </span>
                  </div>
                </motion.button>
              ))}
            </div>

            <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center justify-center gap-2 sm:gap-3 text-[11px] sm:text-xs text-stone-200">
              <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">
                ★ Google 4.0/5 • TripAdvisor • Airbnb
              </span>
              <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">
                {t.footer.badges[1]}
              </span>
              <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">
                {t.footer.badges[3]}
              </span>
              <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
                {t.footer.hoursBar}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BÖLÜM 2: İSTANBUL & KADIKÖY ŞEHİR YOLCULUĞU
      ===================================================================== */}
      <NewYearDivider />
      <NewYearEvents
        lang={lang}
        firstFree={firstFreeNight}
        onRoom={(room, night) => openBookingAt(SUITES_DATA.find((x) => String(x.roomNum) === room), night)}
        onGarden={() => document.getElementById('arkabahce')?.scrollIntoView({ behavior: 'smooth' })}
      />
      <section id="rota" className="relative pt-10 pb-8 sm:pt-14 sm:pb-10 px-4 sm:px-8 z-20">
        <div className="max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <div className="lg:col-span-5 flex">
              <SpatialGlassCard className="w-full h-full rounded-3xl overflow-hidden border border-white/20 bg-[#141f38]/35 backdrop-blur-lg shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
                {/* Telefon/tablet: yazı kutusu fotoğrafın ALTINDA (resmi kapatmasın). lg ve üstü: fotoğrafın üzerinde. */}
                <div className="relative h-full lg:min-h-[600px] w-full overflow-hidden flex flex-col lg:block">
                <div className="relative h-[340px] sm:h-[440px] shrink-0 overflow-hidden lg:absolute lg:inset-0 lg:h-auto">
                  <motion.div style={IS_LITE ? undefined : { y: streetParallaxY }} className="w-full h-[calc(100%+136px)] -mt-[68px] lg:h-[120%] lg:-mt-[10%]">
                    <SmartPhoto
                      mediaItem={INITIAL_MEDIA.tramDay}
                      directSrc={
                        selectedStop.id === 'tramvay'
                          ? 'assets/hotel/photo_02.jpg'
                          : selectedStop.id === 'otopark'
                          ? 'assets/69443.jpg'
                          : selectedStop.id === 'vapur'
                          ? 'assets/manzara1.webp'
                          : 'assets/hotel/10-numara/manzara.jpg'
                      }
                      alt="Moda Sokakları, Nostaljik Tramvay ve Moda Suite Önü"
                      className="w-full h-full object-cover object-center brightness-105 contrast-105"
                    />
                  </motion.div>
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0d1528]/35 via-transparent to-transparent" />

                  <div className="absolute top-5 left-5 right-5 flex items-center justify-between gap-2">
                    <span className="px-3 py-1.5 rounded-full bg-black/45 backdrop-blur-md border border-white/20 text-[11px] text-amber-300 font-medium flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0" /> <span className="whitespace-nowrap">Rıza Paşa Sok. No:33</span>
                    </span>
                    <span className="hidden sm:inline-block px-3 py-1.5 rounded-full bg-amber-400/20 backdrop-blur-md border border-amber-400/35 text-[10px] text-amber-200 font-mono">
                      {selectedStop.coords}
                    </span>
                  </div>
                </div>

                  <div className="relative flex-1 m-3 lg:m-0 lg:absolute lg:bottom-4 lg:left-4 lg:right-4 rounded-2xl bg-white/[0.12] backdrop-blur-md border border-white/25 p-4 shadow-[0_8px_32px_rgba(0,0,0,0.25)]">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                        {t.rota.stops[selectedStop.id]?.tag || selectedStop.tag}
                      </span>
                      <span className="text-xs text-stone-200 font-mono">
                        {t.rota.stops[selectedStop.id]?.distance || selectedStop.distance} • {t.rota.stops[selectedStop.id]?.time || selectedStop.time}
                      </span>
                    </div>
                    <h3 className="text-base sm:text-lg font-serif font-semibold text-white">
                      {t.rota.stops[selectedStop.id]?.title || selectedStop.title}
                    </h3>
                    <p className="text-xs text-stone-200 mt-1 leading-relaxed">
                      {t.rota.stops[selectedStop.id]?.desc || selectedStop.desc}
                    </p>
                    <p className="text-[10px] text-stone-400 mt-1">
                      KDV (%10) ve %1 Konaklama Vergisi dahildir.
                    </p>
                  </div>
                </div>
              </SpatialGlassCard>
            </div>

            <div className="lg:col-span-7 flex">
              <div className="w-full h-full flex flex-col justify-between rounded-3xl bg-gradient-to-br from-white/[0.1] via-[#1b2b4d]/40 to-white/[0.04] backdrop-blur-xl border border-white/25 p-6 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.3)]">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="text-xs uppercase tracking-[0.25em] text-amber-400 font-semibold">
                      {t.rota.eyebrow}
                    </span>
                    <h2 className="font-serif text-3xl sm:text-5xl font-bold text-white mt-2 leading-tight">
                      {t.rota.title1}{' '}
                      <span className="text-amber-300">{t.rota.title2}</span>
                    </h2>
                  </div>
                  <img
                    src="assets/logo-badge.png"
                    alt="Moda Suite Kadıköy & Boğaz Rozeti"
                    className="hidden sm:block w-28 h-28 md:w-36 md:h-36 lg:w-44 lg:h-44 object-contain shrink-0 drop-shadow-[0_14px_32px_rgba(251,191,36,0.4)]"
                  />
                </div>
                <p className="text-stone-300 text-sm sm:text-base mt-3 leading-relaxed">
                  {t.rota.desc}
                </p>

                <div className="grid sm:grid-cols-2 gap-4 mt-6">
                  {KADIKOY_STOPS.map((stop) => {
                    const IconComp = stop.icon;
                    const isSelected = selectedStop.id === stop.id;
                    const stopT = t.rota.stops[stop.id] || stop;
                    return (
                      <motion.button
                        key={stop.id}
                        onClick={() => setSelectedStop(stop)}
                        whileHover={{ y: -4 }}
                        whileTap={{ scale: 0.98 }}
                        className={`text-left rounded-2xl p-5 border transition-all backdrop-blur-xl ${
                          isSelected
                            ? 'bg-gradient-to-br from-amber-400/20 via-[#11172b] to-[#0b0f1c] border-amber-400/50 shadow-[0_15px_40px_rgba(245,158,11,0.15)]'
                            : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                              isSelected
                                ? 'bg-amber-400 text-stone-950'
                                : 'bg-white/5 text-amber-300 border border-white/10'
                            }`}
                          >
                            <IconComp className="w-5 h-5" />
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-white/5 text-amber-300 font-mono text-xs font-semibold">
                            {stopT.time}
                          </span>
                        </div>
                        <h3 className="text-base sm:text-lg font-semibold text-white mt-4">
                          {stopT.title}
                        </h3>
                        <p className="text-xs text-stone-400 mt-1">{stopT.subtitle}</p>
                      </motion.button>
                    );
                  })}
                </div>

                <div className="mt-5 rounded-2xl bg-amber-400/[0.08] border border-amber-400/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Car className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs sm:text-sm text-stone-200 leading-relaxed">
                      <strong className="text-amber-300">{t.rota.parkingTitle}</strong> {t.rota.parkingText1}{' '}
                      <span className="underline decoration-amber-400/60">{t.rota.parkingHighlight}</span>{' '}
                      {t.rota.parkingText2}
                    </div>
                  </div>
                  <a
                    href={HOTEL_INFO.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-amber-300 flex items-center gap-1.5 w-fit"
                  >
                    <span>{t.rota.mapBtn}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3D KEŞİF & KADIKÖY YAŞAM KÖPRÜSÜ (02 -> 03 ARASI)
      ===================================================================== */}
      <section className="relative z-20 py-6 sm:py-8 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto" style={{ perspective: 1400 }}>
          <div className="mb-4 grid sm:grid-cols-2 gap-3">
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 px-4 py-3 flex items-center gap-3 backdrop-blur-md">
              <span className="text-2xl shrink-0">🐾</span>
              <div className="text-xs">
                <div className="font-bold text-emerald-300">
                  {lang === 'tr' ? 'Evcil Hayvan Dostu Butik Süitler' : 'Pet-Friendly Boutique Suites'}
                </div>
                <div className="text-stone-300 text-[11px] leading-relaxed">
                  {lang === 'tr'
                    ? 'Patili dostlarınızla dilediğiniz gibi konaklayın; talep halinde evcil hayvan dostu taksi yönlendirmesi de sağlıyoruz.'
                    : 'Stay comfortably with your pets; pet-friendly taxi & transfer assistance available upon request.'}
                </div>
              </div>
            </div>
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 px-4 py-3 flex items-center gap-3 backdrop-blur-md">
              <span className="text-2xl shrink-0">🚕</span>
              <div className="text-xs">
                <div className="font-bold text-amber-300">
                  {lang === 'tr' ? '7/24 Taksi Çağırma & Havalimanı Transfer Desteği' : '24/7 Taxi Dispatch & Airport Transfer Support'}
                </div>
                <div className="text-stone-300 text-[11px] leading-relaxed">
                  {lang === 'tr'
                    ? 'Şehir dışından veya yurt dışından gelen misafirlerimize havalimanı ulaşımı ve kapıdan güvenilir taksi çağırma desteği sunuyoruz.'
                    : 'Reliable taxi dispatch from our doorstep and airport transfer guidance for domestic & international travelers.'}
                </div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
            {[
              {
                img: 'assets/hotel/photo_02.jpg',
                badge: 'RIZA PAŞA SOKAK NO:33',
                title: t.rota.stops.tramvay.title,
                sub: t.rota.stops.tramvay.time,
                tilt: 'lg:[transform:rotateY(5deg)]',
                action: () => scrollToSection('rota'),
              },
              {
                img: 'assets/manzara2.webp',
                badge: 'MODA • BAHARİYE • KADİFE SOKAK',
                title: t.rota.stops.vapur.title,
                sub: t.rota.stops.vapur.time,
                tilt: 'lg:[transform:rotateY(2deg)]',
                action: () => scrollToSection('rota'),
              },
              {
                img: 'assets/hotel/2-numara/yatak-odasi.avif',
                badge: 'ODA 2 – ODA 10',
                title: t.suitesSection.filters.all,
                sub: '9 süit',
                tilt: 'lg:[transform:rotateY(-2deg)]',
                action: () => scrollToSection('suitler'),
              },
              {
                img: 'assets/hotel/arka-bahce/arka-bahce1 (3).webp',
                badge: '09:30 – 02:00',
                title: t.bahceSection.title2,
                sub: t.bahceSection.overlayBadge,
                tilt: 'lg:[transform:rotateY(-5deg)]',
                action: () => scrollToSection('arkabahce'),
              },
            ].map((item, idx) => (
              <motion.button
                key={idx}
                type="button"
                onClick={item.action}
                whileHover={{ y: -6, scale: 1.03, rotateY: 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                className={`group relative h-32 sm:h-40 rounded-2xl overflow-hidden border border-white/20 bg-[#141f38]/50 backdrop-blur-md ${item.tilt} transition-transform duration-500 text-left shadow-xl`}
              >
                <img
                  src={item.img}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#091122]/85 via-[#091122]/20 to-transparent" />
                <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-[9px] font-semibold text-amber-200 backdrop-blur-md">
                  {item.sub}
                </div>
                <div className="absolute bottom-2.5 left-3 right-3">
                  <span className="text-[8.5px] sm:text-[9px] font-bold tracking-wider sm:tracking-widest uppercase text-amber-300 block leading-tight line-clamp-2">
                    {item.badge}
                  </span>
                  <span className="text-xs sm:text-sm font-serif font-semibold text-white leading-snug">
                    {item.title}
                  </span>
                </div>
              </motion.button>
            ))}
          </div>
        </div>
      </section>

      {/* =====================================================================
          BÖLÜM 3: MODA SUITE 3D SÜİT KOLEKSİYONU & GERÇEK ODA GALERİSİ
      ===================================================================== */}
      <NewYearDivider />
      <section id="suitler" className="relative pt-8 pb-16 sm:pt-10 sm:pb-24 px-4 sm:px-8 z-20">
        <div id="rezervasyon" className="absolute -top-24" />
        <div className="max-w-7xl mx-auto">
          <div className="relative rounded-3xl bg-white/[0.08] backdrop-blur-xl border border-white/25 p-6 sm:p-8 mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <NewYearSprig />
            <div>
              <span className="text-xs uppercase tracking-[0.25em] text-amber-400 font-semibold">
                {t.suitesSection.eyebrow}
              </span>
              <h2 className="font-serif text-3xl sm:text-5xl font-bold text-white mt-2">
                {t.suitesSection.title1} <span className="text-amber-300">{t.suitesSection.title2}</span>
              </h2>
            </div>
            <div className="grid grid-cols-2 gap-2.5 w-full lg:w-auto lg:shrink-0">
              {[
                { id: 'all', label: t.suitesSection.filters.all },
                { id: '1plus1', label: t.suitesSection.filters['1plus1'] },
                { id: 'terrace', label: t.suitesSection.filters.terrace },
                { id: 'garden', label: t.suitesSection.filters.garden },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoomFilter(f.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap text-center transition-all ${
                    roomFilter === f.id
                      ? 'bg-amber-400 text-stone-950 shadow-md shadow-amber-400/20'
                      : 'bg-white/5 text-stone-300 hover:bg-white/10 border border-white/10'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {SUITES_DATA.filter((s) => roomFilter === 'all' || s.category === roomFilter).map((suite, index) => {
              const roomAvail = isRoomAvailable(suite.roomNum, checkInDate, nights, syncedBookings);
              const suiteT = t.suites[suite.id] || suite;
              return (
                <motion.div
                  key={suite.id}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.08 }}
                  transition={{ duration: 0.45, delay: (index % 3) * 0.06 }}
                >
                  <SpatialGlassCard
                    className={`h-full rounded-3xl overflow-hidden border flex flex-col justify-between bg-gradient-to-br from-white/[0.14] via-[#1c2d50]/45 to-white/[0.05] backdrop-blur-lg shadow-[0_20px_60px_rgba(0,0,0,0.35)] ${
                      suite.roomNum === '6' || suite.roomNum === '10'
                        ? 'border-amber-400/60 ring-1 ring-amber-400/25'
                        : 'border-white/25'
                    }`}
                  >
                    <NewYearCardLights />
                    <div>
                      <div
                        onClick={() => setInspectSuite(suite)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setInspectSuite(suite);
                          }
                        }}
                        title={t.suitesSection.galleryPill}
                        className="relative aspect-[4/3] sm:aspect-[16/11] w-full overflow-hidden group cursor-pointer bg-white/[0.04]"
                      >
                        <SuiteCardPhotoSlider
                          cover={suite.cover}
                          gallery={suite.gallery}
                          alt={suiteT.name}
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10192e]/15 via-transparent to-transparent" />

                        <span className="pointer-events-none absolute top-4 left-4 px-3 py-1 rounded-full bg-black/60 backdrop-blur-md border border-amber-400/35 text-[10px] font-semibold tracking-wider text-amber-300">
                          {suiteT.badge}
                        </span>

                        {(() => {
                          const nowD = new Date();
                          const todayIso = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;
                          const hk = roomHkStatus[String(suite.roomNum)] || 'clean';
                          const isPreparingToday = roomAvail.isAvailable && checkInDate <= todayIso && (hk === 'dirty' || hk === 'inspecting');
                          const isMaintToday = roomAvail.isAvailable && checkInDate <= todayIso && hk === 'maintenance';
                          const badgeCls = !roomAvail.isAvailable
                            ? 'bg-rose-500/25 text-rose-200 border-rose-400/40'
                            : isMaintToday
                            ? 'bg-orange-500/25 text-orange-200 border-orange-400/40'
                            : isPreparingToday
                            ? 'bg-amber-400/20 text-amber-200 border-amber-400/45'
                            : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40';
                          const badgeTxt = !roomAvail.isAvailable
                            ? t.suitesSection.full
                            : isMaintToday
                            ? (lang === 'tr' ? '🔧 Bakımda' : '🔧 Maintenance')
                            : isPreparingToday
                            ? (lang === 'tr' ? '✨ Hazırlanıyor (Kısa Sürede Hazır)' : '✨ Preparing (Ready Soon)')
                            : t.suitesSection.available;
                          return (
                            <span className={`pointer-events-none absolute top-4 right-4 px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border ${badgeCls}`}>
                              {badgeTxt}
                            </span>
                          );
                        })()}

                        <div className="pointer-events-none absolute bottom-3 right-3 left-3 flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleShareSuite(suite, 'copy');
                            }}
                            title="Oda Linkini Paylaş"
                            className="pointer-events-auto px-2.5 py-1.5 rounded-xl bg-black/70 hover:bg-emerald-400 hover:text-stone-950 backdrop-blur-md border border-white/20 text-[11px] font-semibold text-white transition-all flex items-center gap-1"
                          >
                            <Share2 className="w-3 h-3" />
                            <span>{shareCopiedId === suite.id ? '✓ Kopyalandı' : 'Paylaş'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectSuite(suite);
                            }}
                            className="pointer-events-auto px-3 py-1.5 rounded-xl bg-black/70 hover:bg-amber-400 hover:text-stone-950 backdrop-blur-md border border-white/20 text-[11px] font-semibold text-white transition-all flex items-center gap-1"
                          >
                            <Move3d className="w-3.5 h-3.5" />
                            <span>{t.suitesSection.galleryPill} ({suite.gallery.length + 1})</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-6">
                        <div className="flex items-center gap-3 text-xs text-stone-300 mb-2">
                          <span>{suite.area}</span>
                          <span>•</span>
                          <span>{suiteT.capacity}</span>
                        </div>
                        <h3 className="font-serif text-2xl font-bold text-white">{suiteT.name}</h3>
                        <p className="text-xs text-amber-300/95 mt-1.5 flex items-center gap-1.5 font-medium">
                          <BedDouble className="w-4 h-4 shrink-0" />
                          <span>{suiteT.beds}</span>
                        </p>

                        <p className="text-sm text-stone-200 mt-3.5 leading-relaxed">
                          {suiteT.spatialNote}
                        </p>

                        <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 gap-1.5">
                          {suiteT.features.map((feat, i) => (
                            <div key={i} className="flex items-center gap-2 text-xs text-stone-200">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>{feat}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="p-6 pt-0 mt-auto">
                      <div className="flex items-end justify-between gap-2 mb-4 pt-3 border-t border-white/10">
                        <div className="space-y-1">
                          <span className="text-[11px] uppercase tracking-wider text-stone-400 block">
                            {t.suitesSection.nightlyLabel}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-white/[0.06] border border-white/15 text-xs text-white font-semibold">
                              {t.suitesSection.weekday}:{' '}
                              <strong className="text-sm text-white">
                                ₺{suite.price.toLocaleString('tr-TR')}
                              </strong>
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/35 text-xs text-amber-200 font-semibold">
                              {t.suitesSection.weekend}:{' '}
                              <strong className="text-sm text-amber-300">
                                ₺{suite.weekendPrice.toLocaleString('tr-TR')}
                              </strong>
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={() => setInspectSuite(suite)}
                          className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1 font-medium shrink-0 pb-1"
                        >
                          <Maximize2 className="w-3.5 h-3.5" /> {t.suitesSection.galleryBtn}
                        </button>
                      </div>

                      <button
                        onClick={() => openBookingFor(suite)}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-semibold text-sm shadow-lg shadow-amber-500/20 hover:brightness-110 transition-all"
                      >
                        {t.suitesSection.reserveBtn}
                      </button>
                    </div>
                  </SpatialGlassCard>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          BÖLÜM 4: ARKA BAHÇE KAFE & AVLU RESTORAN (ODALARIN HEMEN ALTINDA)
      ===================================================================== */}
      <NewYearStory lang={lang} offerNight={newYearNight} onOffer={() => openBookingAt(null, newYearNight)} />
      <section id="arkabahce" className="relative pt-2 pb-16 sm:pt-4 sm:pb-20 px-4 sm:px-8 z-20">
        <div className="max-w-7xl mx-auto">
          <div className="relative rounded-[2rem] overflow-hidden border border-emerald-400/30 bg-white/[0.06] backdrop-blur-xl shadow-[0_30px_100px_rgba(16,185,129,0.16)]">
            {/* Tam Kart Arka Plan Görseli — Soldan Sağa İpek Gibi Transparan Geçiş */}
            <div
              className="hidden lg:block absolute inset-0 pointer-events-none"
              style={{
                WebkitMaskImage:
                  'linear-gradient(to right, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.22) 38%, rgba(0,0,0,0.78) 56%, rgba(0,0,0,1) 70%)',
                maskImage:
                  'linear-gradient(to right, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.22) 38%, rgba(0,0,0,0.78) 56%, rgba(0,0,0,1) 70%)',
              }}
            >
              <AnimatePresence mode="sync">
                <motion.img
                  key={`bg-${ARKA_BAHCE_GALLERY[arkaBahceIndex]}`}
                  src={ARKA_BAHCE_GALLERY[arkaBahceIndex]}
                  alt=""
                  aria-hidden="true"
                  initial={{ opacity: 0, scale: 1.07 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
              </AnimatePresence>
            </div>
            <div className="hidden lg:block absolute inset-0 bg-gradient-to-r from-[#0e1f22]/75 via-[#0e1f22]/45 via-45% to-transparent pointer-events-none" />

            <div className="relative z-10 grid lg:grid-cols-12">
              <div className="lg:col-span-6 p-6 pb-3 sm:p-10 sm:pb-5 lg:p-12 flex flex-col justify-center">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs tracking-widest uppercase w-fit mb-5">
                  <Coffee className="w-3.5 h-3.5" />
                  <span>{t.bahceSection.eyebrow}</span>
                </div>

                <h2 className="font-serif text-3xl sm:text-5xl font-bold text-white leading-tight">
                  {t.bahceSection.title1}{' '}
                  <span className="text-emerald-400">{t.bahceSection.title2}</span>
                </h2>

                <p className="text-stone-200 text-sm sm:text-base mt-4 leading-relaxed">
                  {t.bahceSection.desc}
                </p>

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 w-full">
                  <a
                    href="musteri.html"
                    className="w-full min-w-0 px-3.5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-xs shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center text-center gap-2 leading-tight"
                  >
                    <Coffee className="w-4 h-4 shrink-0" />
                    <span>{t.bahceSection.qrBtn}</span>
                  </a>
                  <a
                    href="musteri.html?tip=otel"
                    className="w-full min-w-0 px-3.5 py-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/45 text-amber-200 font-bold text-xs transition-all flex items-center justify-center text-center gap-2 leading-tight"
                  >
                    <span className="shrink-0">🏨</span>
                    <span>Otel Misafiri Girişi</span>
                  </a>
                  <a
                    href={`https://wa.me/${HOTEL_INFO.whatsappNumber}?text=${encodeURIComponent('Merhaba, Arka Bahçe Kafe / Kahvaltı için masa ayırtmak istiyorum.')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full min-w-0 sm:col-span-2 xl:col-span-1 px-3.5 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-emerald-400/30 text-emerald-200 font-semibold text-xs transition-all flex items-center justify-center text-center gap-2 leading-tight"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>{t.bahceSection.waBtn}</span>
                  </a>
                </div>

                <div className="mt-8 space-y-4">
                  {(t.bahceSection.highlights || ARKA_BAHCE_HIGHLIGHTS).map((item, i) => (
                    <div
                      key={i}
                      className="rounded-2xl bg-white/[0.03] border border-emerald-400/15 p-4 hover:border-emerald-400/40 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mb-1.5">
                        <h3 className="text-sm sm:text-base font-semibold text-emerald-300 flex items-center gap-2 min-w-0">
                          <Utensils className="w-4 h-4 shrink-0" />
                          <span>{item.title}</span>
                        </h3>
                        <span className="text-[11px] font-mono text-emerald-200/90 bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-0.5 rounded-full shrink-0 whitespace-nowrap">{item.time}</span>
                      </div>
                      <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-6 relative min-h-[420px] sm:min-h-[480px] lg:min-h-full -mt-4 lg:mt-0 overflow-hidden flex flex-col justify-between">
                {/* Mobil / Tablet İçin İpek Gibi Dikey Transparan Geçişli Görsel */}
                <div
                  className="lg:hidden absolute inset-0 overflow-hidden will-change-transform"
                  style={{
                    WebkitMaskImage:
                      'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.28) 20%, rgba(0,0,0,0.82) 44%, rgba(0,0,0,1) 64%, rgba(0,0,0,1) 100%)',
                    maskImage:
                      'linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.28) 20%, rgba(0,0,0,0.82) 44%, rgba(0,0,0,1) 64%, rgba(0,0,0,1) 100%)',
                  }}
                >
                  <AnimatePresence mode="sync">
                    <motion.img
                      key={ARKA_BAHCE_GALLERY[arkaBahceIndex]}
                      src={ARKA_BAHCE_GALLERY[arkaBahceIndex]}
                      alt={`Moda Suite Arka Bahçe ve Açık Hava Terası — Fotoğraf ${arkaBahceIndex + 1}`}
                      initial={{ opacity: 0, scale: 1.05 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute inset-0 w-full h-full object-cover object-center will-change-transform"
                    />
                  </AnimatePresence>
                </div>
                <div className="lg:hidden absolute inset-0 bg-gradient-to-t from-[#08111e]/60 via-transparent to-transparent pointer-events-none" />

                {/* Üst Sol Sayaç & Oklar */}
                <div className="relative z-10 p-5 sm:p-6 flex items-start justify-between">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-emerald-400/35 text-xs text-emerald-200 font-medium">
                    <span>
                      {t.bahceSection.galleryCounter} • {arkaBahceIndex + 1} / {ARKA_BAHCE_GALLERY.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setArkaBahceIndex(
                          (prev) => (prev - 1 + ARKA_BAHCE_GALLERY.length) % ARKA_BAHCE_GALLERY.length
                        )
                      }
                      aria-label="Önceki Arka Bahçe fotoğrafı"
                      className="w-6 h-6 rounded-full bg-white/10 hover:bg-emerald-400/30 flex items-center justify-center transition"
                    >
                      <ChevronRight className="w-3.5 h-3.5 rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setArkaBahceIndex((prev) => (prev + 1) % ARKA_BAHCE_GALLERY.length)
                      }
                      aria-label="Sonraki Arka Bahçe fotoğrafı"
                      className="w-6 h-6 rounded-full bg-white/10 hover:bg-emerald-400/30 flex items-center justify-center transition"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Alt: Küçük Görsel Şeridi & Bilgi Kartı */}
                <div className="relative z-10 p-5 sm:p-6 space-y-3 mt-auto">
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {ARKA_BAHCE_GALLERY.map((src, idx) => (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setArkaBahceIndex(idx)}
                        className={`relative shrink-0 w-14 h-10 sm:w-16 sm:h-11 rounded-lg overflow-hidden border transition-all ${
                          arkaBahceIndex === idx
                            ? 'border-emerald-400 ring-2 ring-emerald-400/50 scale-105'
                            : 'border-white/20 opacity-65 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={src}
                          alt={`Arka Bahçe ${idx + 1}`}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </button>
                    ))}
                  </div>

                  <div className="rounded-2xl bg-black/75 backdrop-blur-xl border border-emerald-400/30 p-4 sm:p-5">
                    <div className="flex items-center gap-2 text-emerald-300 text-xs font-semibold uppercase tracking-wider mb-1">
                      <Coffee className="w-4 h-4" />
                      <span>{t.bahceSection.overlayBadge}</span>
                    </div>
                    <p className="text-xs sm:text-sm text-stone-200">
                      {t.bahceSection.overlayDesc}
                    </p>
                    <p className="text-[10px] text-stone-400 mt-1">
                      KDV (%10) ve %1 Konaklama Vergisi dahildir.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* =====================================================================
          BÖLÜM 6: KONUM, İLETİŞİM & DOĞRUDAN REZERVASYON
      ===================================================================== */}
      <NewYearDivider />
      <section id="iletisim" className="relative py-16 sm:py-24 px-4 sm:px-8 z-20 pb-20 lg:pb-24">
        <div className="max-w-7xl mx-auto">
          <div className="grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-5 rounded-3xl bg-white/[0.09] backdrop-blur-xl border border-white/25 p-7 sm:p-9 flex flex-col justify-between">
              <div>
                <span className="text-xs uppercase tracking-[0.25em] text-amber-400 font-semibold">
                  {t.guideSection.eyebrow}
                </span>
                <h3 className="font-serif text-2xl sm:text-3xl font-bold text-white mt-2">
                  {t.guideSection.title1} <span className="text-amber-300">{t.guideSection.title2}</span>
                </h3>

                <div className="mt-6 space-y-3">
                  <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                    <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-white">{t.guideSection.checkinTitle}</h4>
                      <p className="text-xs sm:text-sm text-amber-200 mt-1 font-medium">
                        {t.guideSection.checkinText}
                      </p>
                      <p className="text-[11px] text-stone-300 mt-1">
                        {t.guideSection.checkinSub}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                    <Coffee className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-white">{t.guideSection.breakfastTitle}</h4>
                      <p className="text-xs sm:text-sm text-emerald-200 mt-1 font-medium">
                        {t.guideSection.breakfastText}
                      </p>
                      <p className="text-[11px] text-stone-300 mt-1">
                        {t.guideSection.breakfastSub}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-semibold text-white">{t.guideSection.contactTitle}</h4>
                      <div className="text-xs text-stone-200 mt-2 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <a href={HOTEL_INFO.phoneHref} className="inline-flex items-center gap-1.5 text-amber-300 hover:underline">
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{t.guideSection.resLine}: {HOTEL_INFO.phoneDisplay}</span>
                          </a>
                          <a
                            href={`https://wa.me/${HOTEL_INFO.whatsappNumber}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-emerald-300 hover:underline"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{t.guideSection.waLine}: {HOTEL_INFO.whatsappDisplay}</span>
                          </a>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-300">
                          <a href={`mailto:${HOTEL_INFO.email}`} className="inline-flex items-center gap-1.5 hover:text-amber-300">
                            <Mail className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>{HOTEL_INFO.email}</span>
                          </a>
                          <a href={`mailto:${HOTEL_INFO.contactEmail}`} className="inline-flex items-center gap-1.5 hover:text-amber-300">
                            <Mail className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span>{HOTEL_INFO.contactEmail}</span>
                          </a>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                          <a
                            href={HOTEL_INFO.instagramUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-pink-300 hover:underline"
                          >
                            <Instagram className="w-3.5 h-3.5 shrink-0" />
                            <span>@modasuitehotel</span>
                          </a>
                          <a
                            href={HOTEL_INFO.facebookUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-blue-300 hover:underline"
                          >
                            <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                              <path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.4l.6-3H13v-1.5c0-.28.22-.5.5-.5z" />
                            </svg>
                            <span>Facebook</span>
                          </a>
                          <a
                            href={HOTEL_INFO.tiktokUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-cyan-300 hover:underline"
                          >
                            <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                              <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
                            </svg>
                            <span>@moda.suite</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 p-4 rounded-2xl bg-white/[0.03] border border-white/5">
                    <Car className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-white">{t.guideSection.parkingTitle}</h4>
                      <p className="text-xs sm:text-sm text-stone-300 mt-1">
                        {t.guideSection.parkingDesc}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-2.5">
                <div className="rounded-2xl overflow-hidden border border-white/15 h-44 w-full bg-black/40 shadow-inner">
                  <iframe
                    title="Moda Suite Hotel & Arka Bahçe Konum Haritası"
                    src="https://maps.google.com/maps?q=Moda%20Suite%20Hotel%20Cafera%C4%9Fa%20Mah.%20R%C4%B1za%20Pa%C5%9Fa%20Sok.%20No%3A33%20Moda%20Kad%C4%B1k%C3%B6y%20%C4%B0stanbul&t=&z=17&ie=UTF8&iwloc=&output=embed"
                    className="w-full h-full border-0"
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-300 pt-1">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{HOTEL_INFO.address}</span>
                  </span>
                  <a
                    href={HOTEL_INFO.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-amber-300 hover:underline font-semibold shrink-0"
                  >
                    {t.guideSection.directions}
                  </a>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <SpatialGlassCard className="h-full rounded-3xl bg-white/[0.09] backdrop-blur-xl border border-amber-400/40 p-7 sm:p-10 shadow-[0_24px_70px_rgba(0,0,0,0.25)]">
                <div className="flex items-center justify-between mb-6 gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#fcf7ec] to-[#ecdab7] p-1.5 border-2 border-amber-400/60 shadow-[0_10px_26px_rgba(251,191,36,0.28)] shrink-0 flex items-center justify-center">
                      <img
                        src="assets/logo-monogram.png"
                        alt="Moda Suite MS Monogram Mührü"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div>
                      <span className="text-xs text-amber-400 uppercase tracking-widest font-semibold">
                        {t.booking.eyebrow}
                      </span>
                      <h3 className="font-serif text-2xl sm:text-3xl font-bold text-white mt-0.5">
                        {t.booking.title}
                      </h3>
                    </div>
                  </div>
                  <div className="hidden sm:flex items-center gap-1 text-amber-400 shrink-0">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} className="w-4 h-4 fill-amber-400" />
                    ))}
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs text-stone-300 uppercase tracking-wider mb-2">
                      {t.booking.suiteLabel}
                    </label>
                    <div className="grid sm:grid-cols-3 gap-2.5">
                      {SUITES_DATA.map((s) => {
                        const sT = t.suites[s.id] || s;
                        return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setBookingSuite(s)}
                          className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                            bookingSuite.id === s.id
                              ? 'bg-amber-400/20 border-amber-400 text-white shadow-md shadow-amber-500/15'
                              : 'bg-white/[0.06] border-white/15 text-stone-200 hover:bg-white/[0.12]'
                          }`}
                        >
                          <img
                            src={s.cover}
                            alt={sT.name}
                            loading="lazy"
                            decoding="async"
                            className="w-11 h-11 rounded-lg object-cover border border-white/20 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold leading-snug">{sT.name}</div>
                            <div className="text-[11px] text-amber-300 mt-0.5 font-medium leading-snug">
                              {t.suitesSection.weekday} ₺{s.price.toLocaleString('tr-TR')}
                              <span className="block text-amber-200/85">
                                {t.suitesSection.weekend} ₺{s.weekendPrice.toLocaleString('tr-TR')}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                      })}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-4 pt-2">
                    <div>
                      <label className="block text-xs text-stone-300 mb-1.5 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-amber-400" /> {t.booking.checkIn}
                      </label>
                      <GlassDatePicker
                        value={checkInDate}
                        onChange={setCheckInDate}
                        lang={lang}
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-stone-300 mb-1.5 flex items-center gap-1.5">
                        <Moon className="w-3.5 h-3.5 text-amber-400" /> {t.booking.checkOut}
                        <span className="ml-auto text-amber-300 font-semibold">{nights} {t.booking.nightUnit}</span>
                      </label>
                      <GlassDatePicker
                        value={checkOutDate}
                        onChange={pickCheckOut}
                        min={addDays(checkInDate, 1)}
                        max={addDays(checkInDate, MAX_NIGHTS)}
                        rangeStart={checkInDate}
                        lang={lang}
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-stone-300 mb-1.5 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-amber-400" /> {t.booking.guests}
                      </label>
                      <GlassSelect
                        value={guests}
                        onChange={(v) => setGuests(Number(v))}
                        options={[1, 2, 3, 4, 5].map((g) => ({
                          value: g,
                          label: `${g} ${t.booking.guestUnit}`,
                        }))}
                      />
                    </div>
                  </div>

                  <label className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 cursor-pointer">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={includeArkaBahce}
                        onChange={(e) => setIncludeArkaBahce(e.target.checked)}
                        className="accent-emerald-400 w-4 h-4 rounded"
                      />
                      <span className="text-xs sm:text-sm text-emerald-200">
                        {t.booking.arkaBahceAdd}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-300 hidden sm:inline">
                      {t.booking.vipTag}
                    </span>
                  </label>

                  {stayPricing.hasNyeNight && (
                    <div className="mt-4 rounded-2xl bg-gradient-to-r from-rose-600/25 via-amber-500/20 to-emerald-600/25 border border-amber-300/55 px-4 py-3 flex items-center gap-3">
                      <span className="text-2xl leading-none shrink-0" aria-hidden="true">🎄</span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-amber-100">
                          {lang === 'tr' ? 'Yılbaşı dönemi rezervasyonu' : 'New Year period booking'}
                        </div>
                        <div className="text-[11px] text-stone-200/90 leading-snug">
                          {lang === 'tr'
                            ? `${stayPricing.holidayNights} geceniz yılbaşı dönemine denk geliyor. Fiyata ${holidayLabel(lang)} uygulandı.`
                            : `${stayPricing.holidayNights} of your nights fall in the New Year period. ${holidayLabel(lang)} applied.`}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 rounded-2xl bg-white/[0.06] border border-white/15 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs text-stone-300">
                          {nights} {t.booking.nightUnit} • {t.suites[bookingSuite.id]?.name || bookingSuite.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            selectedAvailability.isAvailable
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                              : 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                          }`}
                        >
                          {selectedAvailability.isAvailable
                            ? `✓ ${selectedAvailability.availableCount} ${t.booking.roomsAvailable}`
                            : `✕ ${t.booking.roomsFull}`}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                        <span className="text-3xl font-bold text-amber-300">
                          ₺{stayPricing.total.toLocaleString('tr-TR')}
                        </span>
                        <span className="text-xs text-stone-300">
                          {t.booking.taxesIncluded} ({stayPricing.weekdayNights} {t.suitesSection.weekday} / {stayPricing.weekendNights} {t.suitesSection.weekend})
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!selectedAvailability.isAvailable}
                      onClick={() => openBookingFor(bookingSuite)}
                      className={`px-6 py-3.5 rounded-xl font-bold text-sm shadow-lg transition-transform flex items-center justify-center gap-2 ${
                        selectedAvailability.isAvailable
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 shadow-amber-500/25 hover:scale-[1.02]'
                          : 'bg-white/10 text-stone-400 cursor-not-allowed'
                      }`}
                    >
                      <span>
                        {selectedAvailability.isAvailable
                          ? t.booking.completeBtn
                          : t.booking.chooseDatesBtn}
                      </span>
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setStatusPrefillCode(''); setStatusModalOpen(true); }}
                    className="mt-3 w-full min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-emerald-300/35 text-emerald-200 font-semibold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Search className="w-4 h-4 shrink-0" />
                    <span>{lang === 'tr' ? 'Rezervasyonunuz var mı? Durumunu sorgulayın' : 'Already booked? Check your booking'}</span>
                  </button>
                  {/* Alt Boşluğu Tam Dolduran Direkt Rezervasyon Kuralları & Hızlı Hatlar */}
                  <div className="pt-4 mt-auto border-t border-white/10 space-y-3">
                    <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-stone-200">
                        <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>{t.booking.perks[0]}</span>
                      </div>
                      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-stone-200">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{t.booking.perks[1]}</span>
                      </div>
                      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-stone-200">
                        <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>{t.booking.perks[2]}</span>
                      </div>
                      <div className="flex items-center gap-2.5 p-3 rounded-xl bg-white/[0.03] border border-white/10 text-stone-200">
                        <Car className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>{t.booking.perks[3]}</span>
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5 text-xs text-stone-300 leading-relaxed">
                      <strong className="text-amber-300">{t.booking.noteTitle}</strong> {t.booking.noteText}
                    </div>

                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <a
                        href={HOTEL_INFO.phoneHref}
                        className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-semibold text-amber-300 transition"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{t.guideSection.resLine}: {HOTEL_INFO.phoneDisplay}</span>
                      </a>
                      <a
                        href={whatsappBookingHref}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-semibold text-emerald-300 transition"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{t.guideSection.waLine}: {HOTEL_INFO.whatsappDisplay}</span>
                      </a>
                    </div>
                  </div>
                </div>
              </SpatialGlassCard>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          BÖLÜM 4: DOĞRULANMIŞ MİSAFİR DENEYİMLERİ & AIRBNB / GOOGLE VİTRİNİ
      ===================================================================== */}
      <NewYearDivider />
      <section id="yorumlar" className="relative py-24 sm:py-32 px-4 sm:px-8 z-20">
        <div className="max-w-7xl mx-auto">
          <div className="relative overflow-hidden rounded-3xl bg-white/[0.08] backdrop-blur-xl border border-white/25 p-4 sm:p-8 mb-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5 sm:gap-6">
            <NewYearSprig className="absolute top-0 right-4 w-14 h-[18px]" />
            <div className="flex items-center gap-4 sm:gap-5 min-w-0">
              <img
                src="assets/logo-crest.png"
                alt="Moda Suite Kadıköy Onaylı Arması"
                className="hidden sm:block w-20 h-20 md:w-24 md:h-24 object-contain shrink-0 drop-shadow-[0_10px_24px_rgba(251,191,36,0.35)]"
              />
              <div className="min-w-0">
                <span className="text-xs uppercase tracking-[0.25em] text-amber-400 font-semibold">
                  {t.reviewsSection.eyebrow}
                </span>
                <h2 className="font-serif text-3xl sm:text-5xl font-bold text-white mt-2">
                  {t.reviewsSection.title1} <span className="text-amber-300">{t.reviewsSection.title2}</span>
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 w-full xl:w-auto xl:max-w-[680px] xl:justify-end">
              {[
                { name: 'Google (350+)', score: '4.0 ★', url: HOTEL_INFO.googleProfileUrl },
                { name: 'TripAdvisor', score: '4.0 ★' },
                { name: 'Obilet', score: '7.3/10' },
                { name: 'Hotels.com', score: '7.2/10' },
                { name: 'Trip.com', score: '6.7–8.0' },
                { name: 'Airbnb', score: 'Süper Ev Sahibi', url: HOTEL_INFO.airbnbUrl },
                { name: 'Yandex', score: '4.5 ★' },
                { name: 'Expedia', score: '7.2/10' },
              ].map((p) =>
                p.url ? (
                  <a
                    key={p.name}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 max-w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#0d162c]/70 hover:bg-[#132040]/85 border border-white/25 text-[11px] sm:text-xs flex items-center gap-1.5 shadow-sm transition-colors"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-stone-100 font-medium">{p.name}</span>
                    <span className="font-bold text-amber-300">{p.score}</span>
                    <ExternalLink className="w-3 h-3 text-stone-300 shrink-0" />
                  </a>
                ) : (
                  <div
                    key={p.name}
                    className="min-w-0 max-w-full px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-[#0d162c]/65 border border-white/20 text-[11px] sm:text-xs flex items-center gap-1.5 shadow-sm"
                  >
                    <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="text-stone-100 font-medium">{p.name}</span>
                    <span className="font-bold text-amber-300">{p.score}</span>
                  </div>
                )
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {(t.reviewsSection.items || GUEST_REVIEWS).map((rev, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.55, delay: i * 0.07 }}
              >
                <SpatialGlassCard className="h-full rounded-3xl bg-gradient-to-br from-white/[0.1] via-[#1b2b4d]/40 to-white/[0.04] backdrop-blur-xl border border-white/20 p-6 shadow-2xl flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-semibold text-amber-300">
                        {rev.platform}
                      </span>
                      <span className="text-xs font-mono font-bold text-emerald-400">
                        {rev.rating}
                      </span>
                    </div>
                    <Quote className="w-5 h-5 text-amber-400/40 mb-2" />
                    <p className="text-sm text-stone-200 leading-relaxed">“{rev.comment}”</p>
                  </div>
                  <div className="mt-5 pt-3 border-t border-white/10 flex items-center justify-between text-xs text-stone-400">
                    <span className="font-semibold text-white">{rev.author}</span>
                    <span>{rev.date}</span>
                  </div>
                </SpatialGlassCard>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* --- INSTAGRAM EKRANI (kapıdaki neon ekranın dijitali) --- */}
      <NewYearDivider />
      <section id="instagram" className="relative z-20 py-10 sm:py-16 px-4 sm:px-8">
        <InstagramTablet lang={lang} instagramUrl={HOTEL_INFO.instagramUrl} />
      </section>

      {/* --- SIKÇA SORULAN SORULAR (GÖRÜNÜR SSS / FAQ BÖLÜMÜ) --- */}
      <NewYearDivider />
      <section id="sss" className="relative z-20 py-10 sm:py-14 px-4 sm:px-8">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-7">
            <NewYearSprig className="mx-auto mb-1 block w-16 h-5" />
            <span className="inline-block px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-[11px] font-bold tracking-wider text-amber-300 uppercase">
              {lang === 'tr' ? 'Merak Edilenler' : 'Frequently Asked Questions'}
            </span>
            <h2 className="mt-2 font-serif text-2xl sm:text-3xl font-bold text-white">
              {lang === 'tr' ? 'Sıkça Sorulan Sorular' : 'Frequently Asked Questions'}
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {(lang === 'tr'
              ? [
                  {
                    q: '🐾 Evcil hayvan kabul ediyor musunuz?',
                    a: 'Evet! Moda Suite Hotel evcil hayvan dostu bir butik oteldir. Patili dostlarınızla süitlerimizde rahatça konaklayabilirsiniz; talep halinde evcil hayvan kabul eden taksi yönlendirmesi de sağlıyoruz.',
                  },
                  {
                    q: '🚕 Havalimanı transferi ve taksi çağırma desteğiniz var mı?',
                    a: 'Evet. Şehir dışından veya yurt dışından gelen misafirlerimiz için 7/24 resepsiyondan kapıya güvenilir taksi çağırma ve Sabiha Gökçen / İstanbul Havalimanı ulaşım desteği sunuyoruz.',
                  },
                  {
                    q: '🕒 Giriş (Check-in), çıkış (Check-out) ve kahvaltı saatleri nedir?',
                    a: 'Giriş saati 12:00, çıkış saati net 11:00’dir (müsaitliğe bağlı geç çıkış opsiyonu sunulabilir). Arka Bahçe’de kahvaltı her gün 09:30 – 11:30 arasındadır.',
                  },
                  {
                    q: '🚋 Vapur, Metro, Tramvay ve Kadife Sokak’a ne kadar yakınsınız?',
                    a: 'Nostaljik Moda Tramvayı tam kapının önündedir. Bahariye ve Kadife Sokak (Barlar Sokağı) 2 dk, Moda Sahili 4 dk, Rıhtım Vapur İskelesi ve M4 Metro 4-5 dk yürüme mesafesindedir.',
                  },
                  {
                    q: '🛁 Jakuzili, teraslı veya 1+1/2+1 mutfaklı süitiniz var mı?',
                    a: 'Evet. Oda 10 özel jakuzili ve teraslı süitimizdir. Oda 2 bahçeli dış oturmalı; Oda 5, 6, 7 ve 8 ise geniş 1+1 / 2+1 süit seçeneklerimizdir.',
                  },
                  {
                    q: '🚗 Otopark ve direkt rezervasyon avantajı nedir?',
                    a: 'Otelimizin hemen bitişiğinde güvenli ücretli özel otopark bulunur. Direkt modasuitehotel.com veya WhatsApp üzerinden yapılan rezervasyonlarda aracı komisyonu ödemeden doğrudan tesis fiyatıyla konaklarsınız.',
                  },
                  {
                    q: '📶 Wi-Fi hızı uzaktan çalışma için uygun mu?',
                    a: 'Evet, tüm süitlerimizde ve Arka Bahçe’de kesintisiz 1 Gbps Fiber Wi-Fi ve Smart TV mevcuttur; uzaktan çalışanlar için sessiz ve konforludur.',
                  },
                  {
                    q: '🍽️ Oda servisi ve Arka Bahçe kafe saatleri nedir?',
                    a: 'Arka Bahçe Kafe & Restoran her gün 09:30 – 02:00 arası açıktır; QR menü üzerinden doğrudan süitinize oda servisi siparişi verebilirsiniz.',
                  },
                  {
                    q: '💳 Hangi ödeme yöntemleri ve fatura seçenekleri geçerli?',
                    a: 'Nakit (TL, EUR, USD), Kredi Kartı / POS ve Şirket IBAN ile ödeme kabul ediyoruz. Konaklamanız sonrası resmî folio / fatura dökümü düzenlenir.',
                  },
                  {
                    q: '🔐 Girişte kimlik / pasaport ve 7/24 destek nasıl işler?',
                    a: 'Yasal Emniyet KBS bildirimi için tüm misafirlerin geçerli kimlik/pasaportu gereklidir; dilerseniz gelmeden dijital Self Check-in ile hızlı giriş yapabilirsiniz. 7/24 WhatsApp (+90 535 020 90 63) hattımız aktiftir.',
                  },
                ]
              : [
                  {
                    q: '🐾 Are pets allowed at Moda Suite Hotel?',
                    a: 'Yes! We are a pet-friendly boutique hotel. You are welcome to stay comfortably with your pets, and we can also arrange pet-friendly taxis upon request.',
                  },
                  {
                    q: '🚕 Do you offer taxi dispatch and airport transfer assistance?',
                    a: 'Yes. We provide 24/7 reliable taxi dispatch right to our door and airport transfer guidance from/to Sabiha Gökçen (SAW) and Istanbul Airport (IST).',
                  },
                  {
                    q: '🕒 What are the check-in, check-out, and breakfast hours?',
                    a: 'Check-in starts at 12:00 and check-out is at 11:00 (late check-out subject to availability). Breakfast at Arka Bahçe is served daily from 09:30 to 11:30.',
                  },
                  {
                    q: '🚋 How close are you to the Ferry, Metro, and Tram?',
                    a: 'The Nostalgic Moda Tram stops right at our doorstep. Bahariye & Kadife Street are 2 min away, Moda Seaside 4 min, and Kadıköy Ferry Pier & M4 Metro 4-5 min on foot.',
                  },
                  {
                    q: '🛁 Do you have a Jacuzzi terrace suite or 1+1/2+1 suites?',
                    a: 'Yes. Room 10 is our private rooftop Jacuzzi & Terrace Suite, Room 2 offers a private garden patio, and Rooms 5, 6, 7, 8 provide spacious 1+1 & 2+1 layouts.',
                  },
                  {
                    q: '🚗 Is parking available and why book direct?',
                    a: 'Secure paid private parking is right next door. Booking directly on modasuitehotel.com or WhatsApp guarantees the best rate with zero OTA platform fees.',
                  },
                  {
                    q: '📶 Is the Wi-Fi fast enough for remote work?',
                    a: 'Yes, all suites and Arka Bahçe feature 1 Gbps Fiber Wi-Fi and Smart TVs, ideal for remote work and video calls.',
                  },
                  {
                    q: '🍽️ What are the room service and Arka Bahçe cafe hours?',
                    a: 'Arka Bahçe Cafe & Restaurant is open daily 09:30 – 02:00, with direct QR room service to your suite.',
                  },
                  {
                    q: '💳 Which payment methods are accepted?',
                    a: 'We accept Cash (TRY, EUR, USD), Credit Card / POS, and Company Bank Transfer (IBAN), with official folio/invoice available.',
                  },
                  {
                    q: '🔐 How do check-in ID requirements and 24/7 support work?',
                    a: 'Valid ID or passport is required for Turkish police (KBS) registration. You can complete fast Self Check-in online and reach us 24/7 on WhatsApp (+90 535 020 90 63).',
                  },
                ]
            ).map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl bg-white/[0.06] border border-white/15 px-4 py-3.5 backdrop-blur-md open:border-amber-400/45 transition"
              >
                <summary className="cursor-pointer list-none font-semibold text-sm text-white flex items-center justify-between gap-2">
                  <span>{item.q}</span>
                  <span className="text-amber-300 text-xs shrink-0 group-open:rotate-45 transition-transform">＋</span>
                </summary>
                <p className="mt-2.5 text-xs text-stone-300 leading-relaxed">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* --- YENİ NESİL TRANSPARAN LIQUID GLASS FOOTER (logo-banner.png ARKA PLANLI) --- */}
      <footer className="relative z-20 px-4 sm:px-8 pt-4 pb-24 lg:pb-16">
        <div className="relative max-w-7xl mx-auto rounded-3xl liquid-glass overflow-hidden border border-white/15 p-5 sm:p-7">
          {/* Transparan Kadıköy & Boğaz İllüstrasyon Arka Planı */}
          <img
            src="assets/logo-banner.png?v=2"
            alt=""
            aria-hidden="true"
            className="pointer-events-none select-none absolute right-0 bottom-0 w-full md:w-2/3 h-full object-contain object-right-bottom opacity-[0.14] mix-blend-screen"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#06080f]/80 via-[#06080f]/45 to-transparent" />

          <div className="relative z-10 grid md:grid-cols-12 gap-6 items-stretch text-center">
            {/* Sol: Marka Arması & Kurumsal Özet */}
            <div className="md:col-span-5 flex flex-col justify-between items-center space-y-3">
              <div className="space-y-2.5 flex flex-col items-center">
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
                  <img
                    src="assets/glass-emblem-logo.jpg"
                    alt="Moda Suite Kadıköy İstanbul"
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-amber-400/60 drop-shadow-[0_6px_22px_rgba(251,191,36,0.4)]"
                  />
                  <div>
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white tracking-widest">
                      {HOTEL_INFO.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-amber-300/95 font-medium">
                      {t.footer.subtitle}
                    </p>
                    <p className="text-[11px] text-stone-400 mt-0.5">
                      {t.footer.subtext}
                    </p>
                    <p className="text-[10px] text-stone-400 mt-1">
                      KDV (%10) ve %1 Konaklama Vergisi dahildir.
                    </p>
                  </div>
                </div>
                <p className="text-xs text-stone-200 leading-relaxed max-w-md">
                  <strong className="text-amber-300">{t.footer.addressLabel}</strong> {HOTEL_INFO.address}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <a
                    href={HOTEL_INFO.mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-xs font-semibold text-amber-300 shadow-md transition"
                  >
                    <MapPin className="w-3.5 h-3.5" /> {t.footer.mapsBtn}
                  </a>
                  {!isStandalone && (
                    <button
                      type="button"
                      onClick={handleInstallApp}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-semibold text-emerald-200 shadow-md transition"
                    >
                      <Download className="w-3.5 h-3.5" /> Uygulamayı Yükle (iOS / Android / PC)
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2 gap-1.5 pt-1 w-full max-w-md">
                {t.footer.badges.map((b, idx) => (
                  <span
                    key={idx}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] text-center leading-snug break-words ${
                      idx === 2
                        ? 'bg-emerald-500/10 border border-emerald-400/25 text-emerald-200'
                        : 'bg-white/[0.05] border border-white/10 text-stone-200'
                    }`}
                  >
                    {b}
                  </span>
                ))}
              </div>
            </div>

            {/* Orta: Şık & Ortalı Keşif Bağlantıları */}
            <div className="md:col-span-3 flex flex-col justify-between space-y-2.5 text-xs text-center">
              <h4 className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                {t.footer.exploreTitle}
              </h4>
              <div className="grid grid-cols-1 gap-1.5 w-full max-w-xs mx-auto flex-1">
                <a
                  href="#suitler"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.suites}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
                <a
                  href="#rezervasyon"
                  className="px-3 py-2 rounded-xl bg-amber-400/10 hover:bg-amber-400/20 border border-amber-400/30 text-amber-200 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.reserve}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
                <button
                  type="button"
                  onClick={() => { setStatusPrefillCode(''); setStatusModalOpen(true); }}
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{lang === 'tr' ? 'Rezervasyonumu sorgula' : 'Check my booking'}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </button>
                <a
                  href="musteri.html"
                  className="px-3 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/25 text-emerald-200 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.bahce}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-400" />
                </a>
                <a
                  href="#rota"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.rota}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
                <a
                  href="/hakkimizda/"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{lang === 'en' ? 'About Us' : lang === 'ru' ? 'О нас' : lang === 'de' ? 'Über uns' : 'Hakkımızda'}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
                <a
                  href={HOTEL_INFO.mapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.maps}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
                <a
                  href={HOTEL_INFO.airbnbUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-stone-200 hover:text-amber-300 transition flex items-center justify-between"
                >
                  <span>{t.footer.exploreLinks.airbnb}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
                </a>
              </div>
            </div>

            {/* Sağ: Ortalı İletişim & Sosyal */}
            <div className="md:col-span-4 flex flex-col justify-between space-y-2.5 text-xs text-center">
              <h4 className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                {t.footer.contactTitle}
              </h4>
              <div className="flex flex-col items-center gap-2 text-stone-300 flex-1 justify-between">
                <div className="flex flex-col items-center gap-1.5 w-full">
                  <a href={HOTEL_INFO.phoneHref} className="hover:text-amber-300 flex items-center justify-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-amber-400" /> {HOTEL_INFO.phoneDisplay} ({t.guideSection.resLine})
                  </a>
                  <a
                    href={`https://wa.me/${HOTEL_INFO.whatsappNumber}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-emerald-300 flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" /> {HOTEL_INFO.whatsappDisplay} ({t.guideSection.waLine})
                  </a>
                  <a href={`mailto:${HOTEL_INFO.email}`} className="hover:text-amber-300 flex items-center justify-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-amber-400" /> {HOTEL_INFO.email}
                  </a>
                  <a href={`mailto:${HOTEL_INFO.contactEmail}`} className="hover:text-amber-300 flex items-center justify-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-stone-400" /> {HOTEL_INFO.contactEmail}
                  </a>
                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-0.5">
                    <a
                      href={HOTEL_INFO.instagramUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-pink-300 flex items-center gap-1.5"
                    >
                      <Instagram className="w-3.5 h-3.5 text-pink-400" /> @modasuitehotel
                    </a>
                    <a
                      href={HOTEL_INFO.facebookUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-blue-300 flex items-center gap-1.5"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-blue-400" aria-hidden="true">
                        <path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.4l.6-3H13v-1.5c0-.28.22-.5.5-.5z" />
                      </svg>
                      <span>Facebook</span>
                    </a>
                    <a
                      href={HOTEL_INFO.tiktokUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-cyan-300 flex items-center gap-1.5"
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true">
                        <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
                      </svg>
                      <span>@moda.suite</span>
                    </a>
                  </div>
                </div>

                <div className="w-full max-w-xs mx-auto pt-1 space-y-1.5">
                  <div className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-[11px] text-stone-300">
                    {t.footer.hoursBar}
                  </div>
                  <a
                    href={`https://wa.me/${HOTEL_INFO.whatsappNumber}?text=${encodeURIComponent('Merhaba, Moda Suite hakkında bilgi ve rezervasyon almak istiyorum.')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 font-semibold flex items-center justify-center gap-2 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t.footer.waWrite}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-5 pt-4 border-t border-white/10 flex flex-col items-center justify-center gap-2 text-center text-[11px] text-stone-400">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
              <button
                type="button"
                onClick={() => setLegalModal('privacy')}
                className="hover:text-amber-300 underline-offset-4 hover:underline"
              >
                {lang === 'tr' ? 'KVKK Aydınlatma Metni' : t.footer.legalPrivacy}
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => setLegalModal('terms')}
                className="hover:text-amber-300 underline-offset-4 hover:underline"
              >
                {t.footer.legalTerms}
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => setLegalModal('refund')}
                className="hover:text-amber-300 underline-offset-4 hover:underline"
              >
                {t.footer.legalRefund}
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => setLegalModal('cookies')}
                className="hover:text-amber-300 underline-offset-4 hover:underline"
              >
                Çerez Politikası
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => setLegalModal('corporate')}
                className="hover:text-amber-300 underline-offset-4 hover:underline"
              >
                Kurumsal &amp; E-Fatura
              </button>
            </div>
            <div className="space-y-1 text-center">
              <p className="text-[11px] text-amber-200/90 leading-relaxed">
                T.C. Kültür ve Turizm Bakanlığı Turizm İşletmesi Belge No: <strong>27443</strong> (T-1: 028569) • Kadıköy Bld. Ruhsat No: <strong>2026/12</strong> • Tesis: Moda Pansiyon (Pansiyon, 9 Oda / 18 Yatak) • Gulex Turizm Otelcilik Ltd. Şti. (Kadıköy V.D. • VKN: 4111098671) • Caferağa Mah. Rızapaşa Sk. No:33 İç Kapı No:1 Kadıköy/İstanbul
              </p>
              <p className="text-stone-200 font-medium tracking-wide">
                © {new Date().getFullYear()} {t.footer.copyright.split('. ')[0]}
              </p>
              {t.footer.copyright.includes('. ') && (
                <p className="text-[11px] text-stone-400/90 leading-relaxed">
                  {t.footer.copyright.split('. ').slice(1).join('. ')}
                </p>
              )}
            </div>
          </div>
        </div>
      </footer>
      </main>

      {/* --- YÜZEN ARAMA, BİLDİRİM & WHATSAPP WEB BALONCUKLARI --- */}
      <FikretNudge lang={lang} blocked={Boolean(bookingModalOpen || inspectSuite || legalModal || paymentModalOpen)} onStart={() => openBookingFor(null)} />
      <div className={`fixed bottom-4 sm:bottom-6 right-4 sm:right-6 z-40 flex flex-col items-end gap-2 transition-all duration-300 ${headerHidden ? 'opacity-75 scale-95' : 'opacity-100 scale-100'}`}>
        
        <a
          href={HOTEL_INFO.phoneHref}
          aria-label="Hemen Ara +90 544 715 82 00"
          className="group flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-amber-400/95 hover:bg-amber-300 text-stone-950 font-bold text-xs shadow-[0_10px_30px_rgba(251,191,36,0.4)] backdrop-blur-xl border border-amber-200/50 transition-all hover:scale-105"
        >
          <Phone className="w-4 h-4 animate-pulse" />
          <span className="hidden sm:inline">Rezervasyon Hattı • {HOTEL_INFO.phoneDisplay}</span>
        </a>
        <a
          href={whatsappBookingHref}
          target="_blank"
          rel="noreferrer"
          aria-label="WhatsApp Müşteri Hattı"
          className="group flex items-center gap-2.5 px-3.5 py-3 rounded-full bg-emerald-500/90 hover:bg-emerald-400 text-stone-950 font-bold text-xs shadow-[0_12px_35px_rgba(16,185,129,0.45)] backdrop-blur-xl border border-emerald-200/40 transition-all hover:scale-105"
        >
          <MessageCircle className="w-5 h-5 fill-stone-950/15" />
          <span className="hidden sm:inline">WhatsApp Müşteri Hattı</span>
        </a>
      </div>

      {/* =====================================================================
          MODAL 4: GİZLİLİK (KVKK), KULLANIM KOŞULLARI & İADE POLİTİKASI
      ===================================================================== */}
      <AnimatePresence>
        {legalModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#091122]/35 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setLegalModal(null)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, y: 16, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-2xl w-full rounded-3xl overflow-hidden bg-white/[0.12] backdrop-blur-2xl border border-white/30 shadow-[0_24px_70px_rgba(0,0,0,0.38)] my-4"
            >
              <img
                src="assets/logo-banner.png?v=2"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute right-0 bottom-0 w-full sm:w-4/5 h-full object-contain object-right-bottom opacity-[0.16] mix-blend-screen"
              />
              <div className="relative z-10 p-6 sm:p-8 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src="assets/glass-emblem-logo.jpg"
                    alt="Moda Suite Resmi Politikalar"
                    className="hidden sm:block w-14 h-14 rounded-full object-cover border-2 border-amber-400/70 shrink-0 shadow-[0_6px_16px_rgba(251,191,36,0.3)]"
                  />
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                      MODA SUITE HOTEL &amp; ARKA BAHÇE • RESMİ POLİTİKALAR
                    </span>
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white mt-0.5">
                      {legalModal === 'privacy' && 'Gizlilik Politikası & KVKK Aydınlatma Metni'}
                      {legalModal === 'terms' && 'Kullanım Koşulları & Konaklama Kuralları'}
                      {legalModal === 'refund' && 'İptal, Değişiklik & İade Politikası'}
                      {legalModal === 'cookies' && 'Çerez (Cookie) & Yerel Depolama Politikası'}
                      {legalModal === 'corporate' && 'Kurumsal Konaklama & E-Fatura Esasları'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white shrink-0 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3.5">
                {[
                  { id: 'privacy', label: 'Gizlilik & KVKK' },
                  { id: 'terms', label: 'Kullanım Koşulları' },
                  { id: 'refund', label: 'İptal & İade' },
                  { id: 'cookies', label: 'Çerez Politikası' },
                  { id: 'corporate', label: 'Kurumsal & E-Fatura' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLegalModal(tab.id)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                      legalModal === tab.id
                        ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 shadow-md shadow-amber-500/20'
                        : 'bg-white/[0.06] border border-white/10 text-stone-200 hover:bg-white/[0.12]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div tabIndex={-1} className="text-xs sm:text-sm text-stone-200 leading-relaxed space-y-3 max-h-[52vh] overflow-y-auto overscroll-contain pr-2 rounded-2xl bg-white/[0.03] border border-white/10 p-4 sm:p-5 outline-none">
                {legalModal === 'privacy' && (
                  <ol className="list-decimal pl-4 space-y-2.5">
                    <li>
                      <strong className="text-white">Veri Sorumlusu:</strong> 6698 sayılı Kişisel Verilerin Korunması
                      Kanunu (&ldquo;KVKK&rdquo;) Madde 10 uyarınca kişisel verileriniz, veri sorumlusu sıfatıyla{' '}
                      <strong className="text-amber-300">Gulex Turizm Otelcilik Limited Şirketi</strong> (VKN:
                      4111098671 • İşletme: <em>Moda Suite Hotel &amp; Arka Bahçe</em> • Adres: Caferağa Mah., Rıza Paşa
                      Sok. No:33, Moda / Kadıköy, İstanbul) tarafından işlenmektedir.
                    </li>
                    <li>
                      <strong className="text-white">İşlenen Kişisel Veri Kategorileri:</strong> Kimlik bilgileri (ad,
                      soyad, T.C. kimlik/pasaport seri ve numarası, doğum tarihi, uyruk), iletişim bilgileri (telefon,
                      WhatsApp, e-posta, adres), konaklama/rezervasyon kayıtları, fatura ve ödeme bilgileri, ortak
                      alan güvenlik kamerası (CCTV) görüntüleri ile web sitesi işlem güvenliği kayıtları.
                    </li>
                    <li>
                      <strong className="text-white">İşleme Amaçları ve Hukuki Sebepler:</strong> Verileriniz; konaklama
                      ve kafe-restoran hizmet sözleşmesinin kurulması ve ifası (KVKK m.5/2-c), 1774 sayılı Kimlik
                      Bildirme Kanunu uyarınca Emniyet/Jandarma KBS sistemine zorunlu bildirim yapılması (KVKK m.5/2-a
                      ve ç), vergi/e-fatura yükümlülüklerinin yerine getirilmesi ve ortak alan kamera kayıtları dahil
                      tesis güvenliğinin sağlanması (KVKK m.5/2-f) amaçlarıyla işlenir.
                    </li>
                    <li>
                      <strong className="text-white">Üçüncü Kişilere Aktarım:</strong> Kişisel verileriniz pazarlama
                      amacıyla üçüncü şahıslara kesinlikle satılmaz; yalnızca yasal zorunluluk halinde yetkili kamu
                      kurumlarına (Emniyet Genel Müdürlüğü KBS, Vergi Dairesi, yargı mercileri) ve rezervasyon/ödeme
                      altyapılarına KVKK m.8 çerçevesinde aktarılır. Barındırma, e-posta ve mesajlaşma hizmetlerimizin
                      (Supabase, Vercel, GitHub, Cloudflare, Resend, Google, WhatsApp/Meta) sunucuları yurt dışında olduğundan
                      verileriniz hizmetin ifası için gerekli ölçüde KVKK m.9 kapsamında yurt dışına aktarılabilir; reklam/analitik
                      amaçlı aktarım yalnızca açık rızanızla yapılır.
                    </li>
                    <li>
                      <strong className="text-white">Yapay Zekâ Destekli İşlemler:</strong> WhatsApp mesajlarına yanıt,
                      sesli mesajı yazıya çevirme, kimlik ve dekont okuma işlemlerinde yapay zekâ destekli yardımcı
                      kullanılır; ilgili mesaj veya görsel bu amaçla yurt dışındaki sağlayıcılara (Vercel, OpenAI, Google Gemini,
                      ElevenLabs) iletilebilir. Ödeme onayı ve reddi kararını personelimiz verir. Kimliğinizi dilerseniz
                      resepsiyonda elden ibraz edebilirsiniz.
                    </li>
                    <li>
                      <strong className="text-white">Saklama Süresi ve İmha:</strong> Yasal mevzuatta öngörülen süreler
                      (vergi/ticaret mevzuatı uyarınca 5–10 yıl, KBS ve CCTV kayıtları için yasal azami süreler) boyunca
                      korunur; süre bitiminde silinir, yok edilir veya anonim hale getirilir.
                    </li>
                    <li>
                      <strong className="text-white">Çerezler (Cookie) ve Dijital Analitik:</strong> Web sitemizde
                      rezervasyon deneyimi için zorunlu yerel depolama kullanılır; reklam ve dönüşüm ölçümü çerezleri
                      yalnızca onay banner&apos;ı üzerinden açık rıza vermeniz halinde çalıştırılır.
                    </li>
                    <li>
                      <strong className="text-white">KVKK Madde 11 Haklarınız ve Başvuru:</strong> Verilerinizin
                      işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltme, silme ve itiraz haklarınız için{' '}
                      <strong className="text-amber-300">{HOTEL_INFO.contactEmail}</strong> adresine veya{' '}
                      <strong className="text-amber-300">{HOTEL_INFO.phoneDisplay}</strong> hattına başvurabilirsiniz.
                      <div className="flex flex-wrap gap-2 mt-3">
                      <a
                        href="/kvkk-aydinlatma-metni.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-semibold no-underline bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 shadow-md shadow-amber-500/20 hover:brightness-110 transition"
                      >
                        Tam Aydınlatma Metnini Ayrı Sayfada Aç ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          try { localStorage.removeItem('modasuite_cookie_consent_v1'); document.cookie = 'ms_consent=; max-age=0; path=/'; } catch {}
                          if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
                            window.gtag('consent', 'update', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
                          }
                          setCookieConsentState('');
                        }}
                        className="inline-flex items-center px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/[0.06] border border-white/10 text-stone-200 hover:bg-white/[0.12] transition"
                      >
                        Çerez Tercihlerini Değiştir
                      </button>
                      </div>
                    </li>
                  </ol>
                )}

                {legalModal === 'terms' && (
                  <ol className="list-decimal pl-4 space-y-2.5">
                    <li>
                      <strong className="text-white">Giriş, Çıkış ve Kahvaltı Saatleri:</strong> Standart giriş
                      (Check-in) saati <strong className="text-amber-300">12:00 (gündüz)</strong>, kesin çıkış
                      (Check-out) saati <strong className="text-amber-300">11:00 (gündüz)</strong>&apos;dir. Saat
                      11:00 sonrası geç çıkış (Late Check-out) talepleri yalnızca müsaitliğe bağlı olarak onaylanır
                      ve <strong className="text-white">ekstra ücrete tabidir</strong>. Arka Bahçe kahvaltı servisi
                      her gün <strong className="text-emerald-300">09:30 – 11:30</strong> arası ekstra ücretli olarak
                      sunulmaktadır.
                    </li>
                    <li>
                      <strong className="text-white">Kimlik Bildirme (KBS) ve 18 Yaş Sınırı:</strong> 1774 sayılı Kimlik Bildirme
                      Kanunu gereğince tesise girişte tüm yerli ve yabancı konukların (çocuklar dahil) geçerli resimli
                      kimlik belgesi veya pasaport ibraz etmesi ve <strong className="text-amber-300">anlık Emniyet KBS bildiriminin</strong> eksiksiz yapılması yasal zorunluluktur. <strong className="text-white">18 yaş altı konuklarda</strong> veli/vasi refakati veya noter/yazılı muvafakatnamesi zorunludur.
                    </li>
                    <li>
                      <strong className="text-white">Tesis Kuralları ve Sigara Yasağı:</strong> 4207 sayılı Kanun
                      kapsamında tüm kapalı odalarda ve ortak kapalı alanlarda tütün ve elektronik sigara kullanımı
                      kesinlikle yasaktır; ihlal halinde yasal idari yaptırım ve özel temizlik bedeli uygulanır.
                    </li>
                    <li>
                      <strong className="text-white">Hasar, Kayıp Eşya ve Güvenlik:</strong> Konaklama birimindeki
                      demirbaşlara verilen kasıtlı veya ihmalkar zararlar rayiç bedel üzerinden misafire rücu edilir.
                      Odada bırakılan değerli eşyalardan tesis sorumlu tutulamaz.
                    </li>
                    <li>
                      <strong className="text-white">Sessiz Saatler ve Ziyaretçi Politikası:</strong> Diğer
                      misafirlerin konforu için 23:00 – 08:00 arası gürültü yapılmaması esastır. Kayıtlı konuklar
                      dışında odalara kayıtsız ziyaretçi alınamaz; dışarıdan gelen misafirler yalnızca ortak Arka
                      Bahçe alanında ağırlanabilir.
                    </li>
                    <li>
                      <strong className="text-white">Otopark ve Fikri Mülkiyet:</strong> Tesis bünyesinde otopark
                      yoktur; bitişik parselde özel ücretli otopark mevcuttur. Sitedeki tüm görsel, logo ve yazılımlar
                      5846 sayılı FSEK kapsamında korunmaktadır.
                    </li>
                    <li>
                      <strong className="text-white">Uygulanacak Hukuk ve Yetkili Mahkeme:</strong> İşbu koşullardan
                      doğacak uyuşmazlıklarda Türk Hukuku uygulanır;{' '}
                      <strong className="text-white">İstanbul Anadolu Mahkemeleri ve İcra Daireleri</strong>{' '}
                      yetkilidir.
                    </li>
                  </ol>
                )}

                {legalModal === 'refund' && (
                  <ol className="list-decimal pl-4 space-y-2.5">
                    <li>
                      <strong className="text-white">Yasal Cayma Hakkı İstisnası:</strong> 6502 sayılı Tüketicinin
                      Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği&apos;nin 15/1-g maddesi gereğince,
                      belirli bir tarihte veya dönemde yapılması gereken konaklama hizmetlerinde yasal cayma hakkı
                      istisnası bulunmaktadır.
                    </li>
                    <li>
                      <strong className="text-white">İptal Koşulu ve Hizmet Bedeli Kesintisi (Ücretsiz İptal Yoktur):</strong>{' '}
                      Tesisimizde ücretsiz iptal uygulaması bulunmamaktadır. Onaylanmış rezervasyonlarda yapılan
                      iptal ve iade taleplerinde operasyonel hazırlık ve takvim blokajı sebebiyle{' '}
                      <strong className="text-amber-300">hizmet bedeli ve kesinti</strong> uygulanır; erken tarihli
                      iptallerde hizmet bedeli düşülerek kalan tutar değerlendirilir.
                    </li>
                    <li>
                      <strong className="text-white">Son Dakika İptaller ve No-Show:</strong> Giriş tarihine son
                      günlerde/saatlerde yapılan son dakika iptalleri kabul edilmez; bu durumda veya tesise giriş
                      yapılmaması (<strong className="text-white">No-Show</strong>) halinde rezervasyonun ilk gecesi
                      veya toplam konaklama bedeli üzerinden kesinti/cezai şart tahsil edilir.
                    </li>
                    <li>
                      <strong className="text-white">Erken Çıkış ve Geç Çıkış:</strong> Konaklama başladıktan sonra
                      misafir kaynaklı erken ayrılışlarda kalan günlerin iadesi yapılmaz (mücbir sebep belgelenmedikçe).
                      Saat 11:00 sonrası geç çıkışlarda ekstra ücret uygulanır.
                    </li>
                    <li>
                      <strong className="text-white">Aracı Platform Rezervasyonları:</strong> Airbnb, Expedia,
                      Hotels.com veya diğer acenteler üzerinden yapılan rezervasyonlarda ilgili platformun seçili
                      iptal/iade kuralları geçerlidir.
                    </li>
                    <li>
                      <strong className="text-white">Mücbir Sebepler ve İade Süreci:</strong> Doğal afet, resmi
                      makam kararları gibi mücbir sebeplerde tarih erteleme hakkı tanınır. Onaylanan iadeler 3–7 iş
                      günü içinde aynı ödeme yöntemine aktarılır; talepler için{' '}
                      <strong className="text-amber-300">{HOTEL_INFO.contactEmail}</strong> adresine ulaşabilirsiniz.
                    </li>
                  </ol>
                )}

                {legalModal === 'cookies' && (
                  <ol className="list-decimal pl-4 space-y-2.5">
                    <li>
                      <strong className="text-white">Çerezlerin Kullanım Amacı:</strong> Web sitemiz ve PWA
                      uygulamamız (modasuitehotel.com), rezervasyon tarih ve oda tercihlerinizin korunması, seçtiğiniz
                      dil ayarının (<strong className="text-amber-300">TR / EN / RU / DE</strong>) hatırlanması ve
                      sayfa hızının optimize edilmesi için yalnızca zorunlu/işlevsel tarayıcı depolaması kullanır.
                    </li>
                    <li>
                      <strong className="text-white">Üçüncü Taraf Reklam Çerezi Yoktur:</strong> Kişisel verilerinizi
                      izleyen veya profilleyen üçüncü taraf takip çerezleri tarayıcınıza yerleştirilmez; harita ve
                      WhatsApp bağlantıları yalnızca sizin tıklamanızla ilgili platformlara yönlenir.
                    </li>
                    <li>
                      <strong className="text-white">Tarayıcı Kontrolleri:</strong> Çerez ve yerel depolama
                      tercihlerinizi dilediğiniz zaman tarayıcı ayarlarınızdan silebilir veya kısıtlayabilirsiniz.
                    </li>
                  </ol>
                )}

                {legalModal === 'corporate' && (
                  <ol className="list-decimal pl-4 space-y-2.5">
                    <li>
                      <strong className="text-white">Kurumsal &amp; Uzun Dönem Konaklama:</strong> Şirket yöneticileri,
                      proje ekipleri, yabancı misafirler ve haftalık/aylık konaklama talepleri için{' '}
                      <strong className="text-emerald-300">1+1 ve 2+1 mutfaklı / teraslı süitlerde</strong> kurumsal
                      sözleşmeli özel fiyatlandırma sunulmaktadır.
                    </li>
                    <li>
                      <strong className="text-white">E-Fatura &amp; Kurumsal Faturalandırma:</strong> Tüm konaklama
                      ve Arka Bahçe kafe-restoran harcamaları için geçerli T.C. vergi mevzuatına uygun{' '}
                      <strong className="text-amber-300">E-Fatura / E-Arşiv Fatura</strong> düzenlenir. Vergi unvanı,
                      vergi dairesi ve vergi numarası bilgilerinin giriş öncesinde iletilmesi yeterlidir.
                    </li>
                    <li>
                      <strong className="text-white">Resmi Ruhsat &amp; Bakanlık Belge Bilgileri:</strong> İşletmemiz{' '}
                      <strong className="text-amber-300">Gulex Turizm Otelcilik Limited Şirketi</strong> (Kadıköy Vergi
                      Dairesi • VKN: <strong className="text-amber-300">4111098671</strong>) bünyesinde;{' '}
                      <strong className="text-white">T.C. Kültür ve Turizm Bakanlığı Turizm İşletmesi Belgesi</strong>{' '}
                      (Belge No: <strong className="text-amber-300">27443</strong>, Tarih: 13.08.2026, T-1 Serisi No:
                      028569) ve <strong className="text-white">Kadıköy Belediyesi İşyeri Açma ve Çalışma Ruhsatı</strong>{' '}
                      (Belge No: <strong className="text-amber-300">2026/12</strong>, Tarih: 18.06.2026 — Moda Pansiyon, 9
                      Oda / 18 Yatak) ile yasal olarak faaliyet göstermektedir.
                    </li>
                    <li>
                      <strong className="text-white">1774 Sayılı KBS Bildirimi &amp; Sözleşme:</strong> Kurumsal
                      konaklamalarda da konaklayacak her misafirin girişte geçerli kimlik/pasaport ibrazı yasal
                      zorunluluktur. Kurumsal teklif ve sözleşme talepleri için{' '}
                      <strong className="text-amber-300">{HOTEL_INFO.contactEmail}</strong> veya{' '}
                      <strong className="text-amber-300">{HOTEL_INFO.phoneDisplay}</strong> üzerinden bize
                      ulaşabilirsiniz.
                    </li>
                  </ol>
                )}
              </div>

              <div className="pt-3 border-t border-white/10 flex justify-end">
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-xs shadow-md hover:brightness-110 transition"
                >
                  Anladım, Kapat
                </button>
              </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 1: 360° SÜRÜKLE-BAK & ÇOKLU FOTOĞRAF ODA İNCELEME STÜDYOSU
      ===================================================================== */}
      {inspectSuite && (
          <div
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={() => setInspectSuite(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-3xl w-full rounded-3xl overflow-hidden bg-[#0c1324]/85 backdrop-blur-md border border-white/25 shadow-2xl"
            >
              <img
                src="assets/69258.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.22] saturate-115"
              />
              <div tabIndex={-1} className="relative z-10 max-h-[calc(100dvh-1.25rem)] sm:max-h-[90vh] overflow-y-auto overscroll-contain p-3.5 sm:p-6 space-y-3 outline-none">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[11px] uppercase tracking-widest text-amber-400 font-semibold">
                    {t.suites[inspectSuite.id]?.badge || inspectSuite.badge}
                  </span>
                  <h3 className="font-serif text-xl sm:text-3xl font-bold text-white mt-0.5 leading-snug">
                    {t.suites[inspectSuite.id]?.name || inspectSuite.name}
                  </h3>
                </div>
                <button
                  onClick={() => setInspectSuite(null)}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white hover:bg-white/20 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareSuite(inspectSuite, 'copy')}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{shareCopiedId === inspectSuite.id ? '✓ Link Kopyalandı' : 'Linki Paylaş'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareSuite(inspectSuite, 'whatsapp')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/85 hover:bg-emerald-400 text-xs font-bold text-stone-950 flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp ile Gönder</span>
                </button>
              </div>

              <Panoramic3DRoomViewer
                mediaItem={{ local: inspectSuite.cover, fallback: inspectSuite.cover }}
                customSrc={inspectSuite.cover}
                gallery={inspectSuite.gallery}
                suiteName={t.suites[inspectSuite.id]?.name || inspectSuite.name}
                dragHint={t.inspectModal.dragHint}
              />

              <p className="text-sm text-stone-300 leading-relaxed">
                {t.suites[inspectSuite.id]?.spatialNote || inspectSuite.spatialNote}
              </p>

              <div className="grid sm:grid-cols-2 gap-1.5">
                {(t.suites[inspectSuite.id]?.features || inspectSuite.features).map((feat, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 text-xs text-stone-100 bg-white/[0.06] px-2.5 py-1.5 rounded-lg border border-white/10"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{feat}</span>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <span className="text-xs text-stone-400 block">
                    {t.suitesSection.weekday} / {t.suitesSection.weekend}
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-white">
                      ₺{inspectSuite.price.toLocaleString('tr-TR')}
                    </span>
                    <span className="text-xs font-medium text-amber-300">
                      / {t.suitesSection.weekend} ₺{inspectSuite.weekendPrice.toLocaleString('tr-TR')}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => {
                    const target = inspectSuite;
                    setInspectSuite(null);
                    openBookingFor(target);
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-sm text-center"
                >
                  {t.inspectModal.reserveBtn}
                </button>
              </div>
              </div>
            </div>
          </div>
      )}

      {/* =====================================================================
          MODAL 2: MODA SUITE & ARKA BAHÇE FOTOĞRAF GALERİSİ
      ===================================================================== */}
      {photoManagerOpen && (
          <div
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
            onClick={() => setPhotoManagerOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-4xl w-full rounded-3xl overflow-hidden bg-[#0c1324]/85 backdrop-blur-md border border-amber-400/40 shadow-2xl"
            >
              <img
                src="assets/69258.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.22] saturate-115"
              />
              <div tabIndex={-1} className="relative z-10 max-h-[calc(100dvh-1.25rem)] sm:max-h-[90vh] overflow-y-auto overscroll-contain p-3.5 sm:p-7 space-y-4 sm:space-y-5 outline-none">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <img
                    src="assets/glass-emblem-logo.jpg"
                    alt="Moda Suite"
                    className="w-11 h-11 rounded-xl object-cover border border-amber-400/50 shrink-0"
                  />
                  <div>
                    <span className="text-xs uppercase tracking-widest text-amber-400 font-semibold flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5" /> {t.galleryModal.eyebrow}
                    </span>
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white mt-0.5">
                      {t.galleryModal.title}
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => setPhotoManagerOpen(false)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <h4 className="text-xs uppercase tracking-widest text-amber-300 font-semibold mb-2">
                    {{ tr: 'Kısa Videolar', en: 'Short Videos', ru: 'Короткие видео', de: 'Kurzvideos' }[lang] || 'Short Videos'}
                  </h4>
                  {/* preload="none": oynatılana kadar yalnız kapak resmi iner */}
                  <div className="grid sm:grid-cols-[1fr_auto] gap-2.5">
                    {[
                      { id: 'oda-turu', label: 'Moda Suite Hotel oda turu', cls: 'w-full aspect-video sm:h-64 sm:aspect-auto' },
                      { id: 'moda-suite-gece', label: 'Moda Suite Hotel gece cephesi', cls: 'mx-auto h-72 sm:h-64 aspect-[9/16]' },
                    ].map((v) => (
                      <video
                        key={v.id}
                        src={`assets/video/${v.id}.mp4`}
                        poster={`assets/video/${v.id}.webp`}
                        aria-label={v.label}
                        controls
                        muted
                        loop
                        playsInline
                        preload="none"
                        className={`rounded-2xl border border-white/20 bg-black/40 object-cover ${v.cls}`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs uppercase tracking-widest text-amber-300 font-semibold mb-2">
                    {t.galleryModal.suitesHeading}
                  </h4>
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    {SUITES_DATA.map((suite) => (
                      <button
                        key={suite.id}
                        type="button"
                        onClick={() => {
                          setPhotoManagerOpen(false);
                          setInspectSuite(suite);
                        }}
                        className="text-left rounded-2xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 p-2.5 transition-all flex items-center gap-3"
                      >
                        <div className="w-16 h-12 rounded-xl overflow-hidden shrink-0 border border-white/15">
                          <img
                            src={suite.cover}
                            alt={suite.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white leading-snug">{suite.name}</div>
                          <div className="text-[11px] text-amber-300 mt-0.5">
                            {suite.gallery.length + 1} Fotoğraf • İncele →
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs uppercase tracking-widest text-emerald-300 font-semibold mb-2">
                    {t.galleryModal.bahceHeading} ({ARKA_BAHCE_GALLERY.length + (isNewYearSeason() ? 7 : 6)})
                  </h4>
                  {(() => {
                    const galleryPhotos = [
                      { src: 'assets/hotel/photo_02.jpg', label: 'Moda Suite & Nostaljik Tramvay' },
                      { src: 'assets/yilbasi/cephe-gece-2027.webp', label: 'Moda Suite Hotel Gece Cephesi' },
                      { src: 'assets/yilbasi/kirmizi-kapi.webp', label: 'Kırmızı Kapı & Neon Ekran' },
                      { src: 'assets/yilbasi/gul-tabela.webp', label: 'Işıklı Tabelamız' },
                      ...(isNewYearSeason() ? [{ src: 'assets/yilbasi/mutlu-yillar-2027.webp', label: '2027 Mutlu Yıllar' }] : []),
                      { src: 'assets/manzara1.webp', label: 'Kadıköy & Marmara Manzarası' },
                      { src: 'assets/manzara2.webp', label: 'Moda Sahil & Gün Batımı' },
                      ...ARKA_BAHCE_GALLERY.map((src, idx) => ({
                        src,
                        label: `Arka Bahçe Avlu ${idx + 1}`,
                      })),
                    ];
                    return (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {galleryPhotos.map((photo, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setGalleryLightboxZoom(1);
                                setGalleryLightboxIdx(idx);
                              }}
                              className="group relative h-28 sm:h-32 rounded-xl overflow-hidden border border-white/20 bg-black/20 text-left cursor-pointer"
                            >
                              <img
                                src={photo.src}
                                alt={photo.label}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                              />
                              <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 border border-white/25 flex items-center justify-center text-white opacity-80 group-hover:opacity-100 group-hover:bg-amber-400 group-hover:text-stone-950 transition">
                                <Maximize2 className="w-3 h-3" />
                              </span>
                              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1.5">
                                <span className="text-[10px] text-stone-200 leading-tight block">{photo.label}</span>
                              </div>
                            </button>
                          ))}
                        </div>

                        {typeof document !== 'undefined' &&
                          galleryLightboxIdx !== null &&
                          createPortal(
                            <div
                              className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-sm flex items-center justify-center p-2 sm:p-6"
                              onClick={(e) => {
                                e.stopPropagation();
                                setGalleryLightboxIdx(null);
                              }}
                            >
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="relative w-full h-full max-w-6xl rounded-3xl overflow-hidden bg-[#0c1324]/85 backdrop-blur-md border border-amber-400/35 shadow-2xl flex flex-col justify-between p-3 sm:p-6"
                              >
                                <img
                                  src="assets/69258.jpg"
                                  alt=""
                                  aria-hidden="true"
                                  className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.28] saturate-115"
                                />
                              <div
                                className="relative z-10 flex items-center justify-between gap-3 text-white pb-2.5 border-b border-white/15"
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="text-[11px] font-mono text-amber-300">
                                    {galleryLightboxIdx + 1} / {galleryPhotos.length}
                                  </span>
                                  <h4 className="font-serif text-sm sm:text-lg font-bold leading-snug">
                                    {galleryPhotos[galleryLightboxIdx]?.label}
                                  </h4>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <div className="flex items-center gap-1 bg-white/10 border border-white/20 rounded-full px-2.5 sm:px-3 py-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setGalleryLightboxZoom((z) =>
                                          Math.max(1, Number((z - 0.25).toFixed(2)))
                                        )
                                      }
                                      className="text-sm px-1.5 hover:text-amber-300"
                                    >
                                      -
                                    </button>
                                    <span className="text-xs font-mono text-amber-300">
                                      {Math.round(galleryLightboxZoom * 100)}%
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setGalleryLightboxZoom((z) =>
                                          Math.min(2.5, Number((z + 0.25).toFixed(2)))
                                        )
                                      }
                                      className="text-sm px-1.5 hover:text-amber-300"
                                    >
                                      +
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setGalleryLightboxIdx(null);
                                    }}
                                    className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center"
                                    aria-label="Kapat"
                                  >
                                    <X className="w-5 h-5" />
                                  </button>
                                </div>
                              </div>

                              <div
                                className="relative flex-1 flex items-center justify-center overflow-hidden my-2 sm:my-3 touch-none"
                                onClick={(e) => e.stopPropagation()}
                                {...galleryPinchProps}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGalleryLightboxZoom(1);
                                    setGalleryLightboxIdx(
                                      (p) => (p - 1 + galleryPhotos.length) % galleryPhotos.length
                                    );
                                  }}
                                  className="absolute left-1 sm:left-4 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-amber-400 hover:text-stone-950 border border-white/25 flex items-center justify-center transition"
                                >
                                  <ChevronRight className="w-5 h-5 rotate-180" />
                                </button>

                                <motion.img
                                  key={galleryPhotos[galleryLightboxIdx]?.src}
                                  src={galleryPhotos[galleryLightboxIdx]?.src}
                                  alt={galleryPhotos[galleryLightboxIdx]?.label}
                                  onDoubleClick={() => setGalleryLightboxZoom((z) => (z > 1 ? 1 : 2))}
                                  drag={galleryLightboxZoom === 1 ? 'x' : true}
                                  dragConstraints={
                                    galleryLightboxZoom === 1
                                      ? { left: 0, right: 0 }
                                      : { left: -240, right: 240, top: -180, bottom: 180 }
                                  }
                                  dragElastic={0.25}
                                  onDragEnd={(_, info) => {
                                    if (galleryLightboxZoom === 1) {
                                      if (info.offset.x < -60) {
                                        setGalleryLightboxIdx((p) => (p + 1) % galleryPhotos.length);
                                      } else if (info.offset.x > 60) {
                                        setGalleryLightboxIdx(
                                          (p) => (p - 1 + galleryPhotos.length) % galleryPhotos.length
                                        );
                                      }
                                    }
                                  }}
                                  animate={{ scale: galleryLightboxZoom, ...(galleryLightboxZoom <= 1 ? { x: 0, y: 0 } : {}) }}
                                  transition={{ type: 'spring', stiffness: 220, damping: 24 }}
                                  style={{ transformOrigin: 'center center' }}
                                  className="max-h-[72vh] max-w-[92vw] object-contain rounded-2xl shadow-2xl cursor-grab active:cursor-grabbing select-none"
                                />

                                <button
                                  type="button"
                                  onClick={() => {
                                    setGalleryLightboxZoom(1);
                                    setGalleryLightboxIdx((p) => (p + 1) % galleryPhotos.length);
                                  }}
                                  className="absolute right-1 sm:right-4 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-amber-400 hover:text-stone-950 border border-white/25 flex items-center justify-center transition"
                                >
                                  <ChevronRight className="w-5 h-5" />
                                </button>
                              </div>
                              </div>
                            </div>,
                            document.body
                          )}
                      </>
                    );
                  })()}
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoManagerOpen(false);
                    openBookingFor(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-semibold text-xs"
                >
                  {t.galleryModal.reserveBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoManagerOpen(false)}
                  className="px-5 py-2.5 rounded-xl bg-amber-400 text-stone-950 font-bold text-xs"
                >
                  {t.galleryModal.closeBtn}
                </button>
              </div>
              </div>
            </div>
          </div>
      )}

      {/* =====================================================================
          MODAL 3: DİREKT REZERVASYON & WHATSAPP ONAY PENCERESİ
      ===================================================================== */}
      <AnimatePresence>
        {bookingModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
            onClick={() => setBookingModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.92, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, y: 16, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className={`relative max-w-lg w-full max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] flex flex-col rounded-3xl overflow-hidden bg-white/[0.12] backdrop-blur-xl shadow-2xl transition-colors duration-300 ${
                stayPricing.hasNyeNight
                  ? 'border-2 border-amber-300/75 ring-1 ring-rose-400/45'
                  : 'border border-amber-400/45'
              }`}
            >
              {stayPricing.hasNyeNight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none relative z-20 shrink-0 flex items-center justify-between px-2.5 sm:px-4 py-1.5 bg-gradient-to-r from-rose-950/90 via-emerald-950/90 to-rose-950/90 border-b border-amber-300/40"
                >
                  <div className="flex items-center gap-1 sm:gap-2">
                    {[
                      'bg-amber-300',
                      'bg-rose-400',
                      'bg-emerald-400',
                      'bg-amber-300',
                      'bg-rose-400',
                      'bg-emerald-400',
                    ].map((cls, i) => (
                      <span
                        key={i}
                        style={{ animationDelay: `${i * 180}ms` }}
                        className={`w-2 h-2 rounded-full ${cls} animate-pulse will-change-opacity`}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-bold tracking-wide text-amber-200 flex items-center gap-1 sm:gap-1.5 whitespace-nowrap">
                    <span>🎄</span>
                    <span>🎅</span>
                    <span>{lang === 'tr' ? 'Yılbaşı Dönemi' : 'New Year'}</span>
                    <span>✨</span>
                    <span>🎁</span>
                  </span>
                  <div className="flex items-center gap-1 sm:gap-2">
                    {[
                      'bg-emerald-400',
                      'bg-amber-300',
                      'bg-rose-400',
                      'bg-emerald-400',
                      'bg-amber-300',
                      'bg-rose-400',
                    ].map((cls, i) => (
                      <span
                        key={i}
                        style={{ animationDelay: `${i * 210}ms` }}
                        className={`w-2 h-2 rounded-full ${cls} animate-pulse will-change-opacity`}
                      />
                    ))}
                  </div>
                </div>
              )}
              <img
                src="assets/69258.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.24] saturate-115"
              />
              <BookingGuide
                lang={lang}
                confirmed={bookingConfirmed}
                available={selectedAvailability.isAvailable}
                freeCount={selectedAvailability.isAvailable ? 0 : SUITES_DATA.filter((s) => s.id !== bookingSuite.id && isRoomAvailable(s.roomNum, checkInDate, nights, syncedBookings).isAvailable).length}
                checkIn={checkInDate}
                checkOut={checkOutDate}
                nights={nights}
                total={discountedTotal}
                name={guestName}
                phone={guestPhone}
              />
              <div tabIndex={-1} className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain overflow-x-hidden p-3.5 sm:p-7 outline-none">
              {!bookingConfirmed ? (
                <form onSubmit={handleBookingSubmit} className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src="assets/glass-emblem-logo.jpg"
                          alt="Moda Suite"
                          className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl object-cover border-2 border-amber-400/55 shadow-md shrink-0"
                        />
                        <span className="text-[11px] sm:text-xs uppercase tracking-widest text-amber-400 font-semibold leading-snug">
                          {t.booking.eyebrow}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                            selectedAvailability.isAvailable
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                              : 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                          }`}
                        >
                          {selectedAvailability.isAvailable
                            ? `✓ Oda ${bookingSuite.roomNum} ${String(t.suitesSection.available).replace(/^[✓✕]\s*/, '')}`
                            : `✕ Oda ${bookingSuite.roomNum} ${String(t.suitesSection.full).replace(/^[✓✕]\s*/, '')}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBookingModalOpen(false)}
                          className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-stone-200 hover:text-white shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  {stayPricing.hasNyeNight && (
                    <div className="mt-3 rounded-2xl bg-gradient-to-r from-rose-600/25 via-amber-500/20 to-emerald-600/25 border border-amber-300/45 px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl leading-none shrink-0">🎄</span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-amber-200 leading-snug">
                            {lang === 'tr' ? '🎅 Mutlu Yıllar • Yılbaşı Dönemi Özel' : '🎅 Happy New Year • New Year Special'}
                          </div>
                          <div className="text-[10px] text-stone-200/90 leading-snug">
                            {lang === 'tr' ? 'Kadıköy Moda Suite ışıklar ve yılbaşı ruhuyla yeni yıla hazır ✨' : 'Moda Suite is ready to welcome the new year ✨'}
                          </div>
                        </div>
                      </div>
                      <span className="text-lg leading-none shrink-0">🎁</span>
                    </div>
                  )}
                    <div data-guide="dates" className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-3">
                      <GlassSelect
                        className="col-span-2 sm:col-span-3"
                        value={bookingSuite.id}
                        onChange={(val) => {
                          const found = SUITES_DATA.find((s) => s.id === val);
                          if (found) setBookingSuite(found);
                        }}
                        options={SUITES_DATA.map((s) => {
                          const av = isRoomAvailable(s.roomNum, checkInDate, nights, syncedBookings);
                          const sName = t.suites[s.id]?.name || s.name;
                          const avText = String(av.isAvailable ? t.suitesSection.available : t.suitesSection.full).replace(/^[✓✕]\s*/, '');
                          return {
                            value: s.id,
                            label: sName,
                            sublabel: stayPricing.hasNyeNight
                          ? `${nights} ${t.booking.nightUnit} ₺${calculateStayPricing(s, checkInDate, nights).total.toLocaleString('tr-TR')} (${lang === 'tr' ? 'yılbaşı dahil' : 'New Year incl.'}) • ${avText}`
                          : `${t.suitesSection.weekday} ₺${s.price.toLocaleString('tr-TR')} • ${t.suitesSection.weekend} ₺${s.weekendPrice.toLocaleString('tr-TR')} • ${avText}`,
                          };
                        })}
                      />
                      <GlassDatePicker
                        label={t.booking.checkIn}
                        value={checkInDate}
                        onChange={setCheckInDate}
                        lang={lang}
                      />
                      <GlassDatePicker
                        label={t.booking.checkOut}
                        alignRight
                        value={checkOutDate}
                        onChange={pickCheckOut}
                        min={addDays(checkInDate, 1)}
                        max={addDays(checkInDate, MAX_NIGHTS)}
                        rangeStart={checkInDate}
                        lang={lang}
                      />
                      <GlassSelect
                        className="col-span-2 sm:col-span-1"
                        value={guests}
                        onChange={(v) => setGuests(Number(v))}
                        options={[1, 2, 3, 4, 5].map((g) => ({
                          value: g,
                          label: `${g} ${t.booking.guestUnit}`,
                        }))}
                      />
                    </div>
                    <p className="text-xs text-stone-300 mt-2">
                      {checkInDate.split('-').reverse().join('.')} → {checkOutDate.split('-').reverse().join('.')} • {nights} {t.booking.nightUnit} • {guests} {t.booking.guestUnit} •{' '}
                      <strong className="text-amber-300">
                        ₺{stayPricing.total.toLocaleString('tr-TR')}
                      </strong>{' '}
                      <span className="text-[11px] text-stone-400">
                        ({stayPricing.weekdayNights} {t.suitesSection.weekday} / {stayPricing.weekendNights} {t.suitesSection.weekend})
                      </span>
                      {stayPricing.hasNyeNight && (
                        <span className="ml-1.5 inline-block px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-bold">
                          🎄 {lang === 'tr' ? `${stayPricing.holidayNights} gece yılbaşı dönemi` : `${stayPricing.holidayNights} New Year night(s)`}
                        </span>
                      )}
                    </p>
                    {stayPricing.hasNyeNight && (
                      <p className="text-[11px] text-rose-200/90 mt-1">
                        {lang === 'tr' ? `${holidayLabel(lang)} fiyatı uygulandı. Toplam tutara dahildir.` : `${holidayLabel(lang)} applied. Included in the total.`}
                      </p>
                    )}
                    <p className="text-[10px] text-stone-400 mt-1">
                      KDV (%10) ve %1 Konaklama Vergisi dahildir.
                    </p>
                  </div>

                  {!selectedAvailability.isAvailable && (() => {
                    const freeAlts = SUITES_DATA.filter(
                      (s) => s.id !== bookingSuite.id && isRoomAvailable(s.roomNum, checkInDate, nights, syncedBookings).isAvailable
                    );
                    return (
                      <div data-guide="alts" className="rounded-2xl bg-gradient-to-br from-rose-950/85 via-[#2a1324] to-[#1a1026] border border-rose-400/60 p-3.5 sm:p-4 space-y-2.5 shadow-xl">
                        <div className="flex items-start gap-2.5">
                          <span className="w-8 h-8 rounded-xl bg-rose-500/25 border border-rose-400/50 flex items-center justify-center text-base shrink-0">⚠️</span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-rose-200 leading-snug">
                              {bookingSuite.name} seçtiğiniz tarihlerde dolu!
                            </div>
                            <p className="text-[11px] text-rose-100/80 mt-0.5 leading-snug">
                              {checkInDate} ({nights} gece) için müsait süitlerimizden birine tek dokunuşla geçebilirsiniz:
                            </p>
                          </div>
                        </div>
                        {freeAlts.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                            {freeAlts.map((alt) => {
                              const altPrice = calculateStayPricing(alt, checkInDate, nights);
                              const altName = t.suites[alt.id]?.name || alt.name;
                              return (
                                <button
                                  key={`alt-free-${alt.id}`}
                                  type="button"
                                  onClick={() => setBookingSuite(alt)}
                                  className="min-h-[52px] text-left rounded-xl bg-white/[0.07] hover:bg-emerald-500/20 border border-white/15 hover:border-emerald-400/50 p-2.5 flex items-center gap-2.5 transition active:scale-95"
                                >
                                  <img src={alt.cover} alt={altName} className="w-11 h-11 rounded-lg object-cover shrink-0 border border-white/15" />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-bold text-white leading-snug">{altName}</div>
                                    <div className="text-[11px] text-emerald-300 font-semibold">
                                      ₺{altPrice.total.toLocaleString('tr-TR')} • Seç →
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="rounded-xl bg-black/35 border border-white/10 p-2.5 text-[11px] text-amber-200">
                            Seçtiğiniz tarihlerde tüm odalarımız dolu görünüyor. Yukarıdan tarih değiştirerek veya aşağıdan WhatsApp ile sorarak devam edebilirsiniz.
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-xs text-stone-300 mb-1">{t.booking.fullName}</label>
                    <input
                      type="text"
                      data-guide="name"
                      required
                      placeholder={t.booking.fullName}
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      className="w-full rounded-xl bg-white/5 border border-white/15 px-4 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-stone-300 mb-1">{t.booking.phone}</label>
                    <div className="flex gap-2">
                      <div className="w-[9.5rem] shrink-0">
                        <GlassSelect
                          value={guestCountryCode}
                          onChange={(v) => {
                            setGuestCountryCode(v);
                            if (v !== 'other') setGuestPhone(`${v}${guestPhoneLocal.replace(/\D/g, '')}`);
                          }}
                          options={COUNTRY_CODES}
                        />
                      </div>
                      <input
                        type="tel"
                        data-guide="phone"
                        required
                        placeholder={guestCountryCode === 'other' ? '+_ _ _ ...' : '5XX XXX XX XX'}
                        value={guestCountryCode === 'other' ? guestPhone : guestPhoneLocal}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (guestCountryCode === 'other') {
                            setGuestPhone(v);
                          } else {
                            setGuestPhoneLocal(v);
                            setGuestPhone(`${guestCountryCode}${v.replace(/\D/g, '')}`);
                          }
                        }}
                        className="flex-1 min-w-0 rounded-xl bg-white/5 border border-white/15 px-4 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.idType}</label>
                      <GlassSelect
                        value={guestIdType}
                        onChange={setGuestIdType}
                        options={[
                          { value: 'TC_KIMLIK', label: t.booking.idTypeTc },
                          { value: 'PASAPORT', label: t.booking.idTypePassport },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.idNumber}</label>
                      <input
                        type="text"
                        placeholder={t.booking.idNumberPh}
                        value={guestIdNumber}
                        onChange={(e) => setGuestIdNumber(e.target.value)}
                        className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.birthDate}</label>
                      <GlassDatePicker
                        value={guestBirthDate}
                        onChange={setGuestBirthDate}
                        lang={lang}
                        placeholder={t.booking.birthDatePh}
                        allowYearSelect
                        dropUp
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.gender}</label>
                      <GlassSelect
                        value={guestGender}
                        onChange={setGuestGender}
                        options={[
                          { value: 'belirtilmedi', label: t.booking.genderUnspecified },
                          { value: 'kadin', label: t.booking.genderFemale },
                          { value: 'erkek', label: t.booking.genderMale },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.nationality}</label>
                      <input
                        type="text"
                        placeholder={t.booking.nationalityPh}
                        value={guestNationality}
                        onChange={(e) => setGuestNationality(e.target.value)}
                        className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-300 mb-1">{t.booking.checkInTime}</label>
                      <GlassSelect
                        value={guestCheckInTime}
                        onChange={setGuestCheckInTime}
                        options={['12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00', '08:00', '09:00', '10:00'].map((hr) => ({
                          value: hr,
                          label: hr === '12:00' ? `12:00 ${t.booking.checkInTimeStd}` : hr,
                        }))}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-stone-300 mb-1">{t.booking.note}</label>
                    <input
                      type="text"
                      placeholder={t.booking.notePh}
                      value={guestNote}
                      onChange={(e) => setGuestNote(e.target.value)}
                      className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <div className="rounded-xl bg-black/30 border border-emerald-400/25 p-3 space-y-2">
                    <label className="block text-xs text-emerald-300 font-semibold">{t.booking.couponLabel}</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder={t.booking.couponPh}
                        value={couponCodeInput}
                        onChange={(e) => setCouponCodeInput(e.target.value.toUpperCase())}
                        className="flex-1 rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white font-mono uppercase focus:outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        disabled={couponBusy}
                        onClick={() => void verifyBookingCoupon()}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shrink-0"
                      >
                        {couponBusy ? 'Kontrol...' : 'Uygula'}
                      </button>
                    </div>
                    {couponInfo && (
                      <div className={`text-[11px] font-semibold ${couponInfo.valid ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {couponInfo.msg}
                        {couponInfo.valid && activeDiscountPct > 0 && (
                          <span className="ml-2 text-amber-300 font-bold">
                            Yeni Toplam: ₺{discountedTotal.toLocaleString('tr-TR')} (Eski: ₺{stayPricing.total.toLocaleString('tr-TR')})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-amber-400/10 border border-amber-400/25 p-3.5 text-xs text-stone-100 space-y-2">
                    <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" /> {t.booking.modalPerksTitle}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      {t.booking.modalPerks.map((p, idx) => (
                        <span key={idx}>{p}</span>
                      ))}
                    </div>
                    <p className="text-[11px] text-stone-200 pt-1.5 border-t border-white/15 leading-relaxed">
                      {t.guideSection.checkinText} • {t.guideSection.breakfastText}. {t.booking.noteText}
                    </p>
                    <p className="text-[11px] text-amber-200/95 pt-1 border-t border-white/10 leading-relaxed">
                      <strong>Fiyat &amp; Yasal Bilgi:</strong> Tüm oda fiyatlarına <strong>KDV (%10) ve %1 Konaklama Vergisi dahildir</strong>. 1774 sayılı Kanun gereğince girişte tüm konukların anlık Emniyet KBS bildirimi yapılır; 18 yaş altı konuklarda veli/vasi refakati veya yazılı muvafakatnamesi zorunludur.
                    </p>
                    <p className="text-[11px] text-stone-200 pt-1 border-t border-white/10 leading-relaxed">
                      🔒 <strong>KVKK:</strong> Bu formda paylaştığınız ad, telefon ve (isteğe bağlı) kimlik bilgileriniz 6698 sayılı Kanun kapsamında yalnızca rezervasyonunuzun yapılması ve yasal KBS bildirimi için işlenir.{' '}
                      <a href="/kvkk-aydinlatma-metni.html" target="_blank" rel="noopener noreferrer" className="underline text-amber-300 font-semibold">KVKK Aydınlatma Metni</a>
                      {' '}• Gönder butonuna basarak metni okuduğunuzu beyan edersiniz.
                    </p>
                    <p className="text-[11px] text-stone-200 pt-1 border-t border-white/10 leading-relaxed">
                      ⚖️ <strong>Tüketici Bilgilendirmesi:</strong> Hizmet sağlayıcı Gulex Turizm Otelcilik Ltd. Şti. (Kadıköy V.D., VKN 4111098671), Caferağa Mah. Rızapaşa Sk. No:33 İç Kapı No:1 Kadıköy/İstanbul — Moda Pansiyon, Turizm İşletmesi Belgesi 27443, {HOTEL_INFO.contactEmail}. Belirli tarihli konaklama hizmetlerinde Mesafeli Sözleşmeler Yönetmeliği m.15/1-g gereği cayma hakkı bulunmaz; iptal/iade koşulları Resmi Politikalar &gt; İptal &amp; İade bölümündedir. Şikâyetlerinizi bize veya parasal sınırlar dahilinde Tüketici Hakem Heyeti / Tüketici Mahkemesi&apos;ne iletebilirsiniz.
                    </p>
                    <p className="text-[10px] text-stone-400 mt-1">
                      KDV (%10) ve %1 Konaklama Vergisi dahildir.
                    </p>
                  </div>

                  {bookingError && (
                    <div className="rounded-xl bg-rose-500/20 border border-rose-400/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200">
                      ⚠️ {bookingError}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="submit"
                      data-guide="submit"
                      disabled={!selectedAvailability.isAvailable}
                      className={`flex-1 py-3.5 rounded-xl font-bold text-sm shadow-lg transition-all ${
                        selectedAvailability.isAvailable
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 shadow-amber-500/25 hover:brightness-110'
                          : 'bg-white/10 text-stone-400 border border-white/15 cursor-not-allowed'
                      }`}
                    >
                      {selectedAvailability.isAvailable ? t.booking.submitBtn : 'Bu Oda Dolu — Yukarıdan Boş Oda Seçin'}
                    </button>
                    {selectedAvailability.isAvailable ? (
                      <a
                        href={whatsappBookingHref}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => {
                          // WhatsApp'a yazmak isteyen engellenmez. İsim ve telefon doluysa talep ayrıca kaydedilir,
                          // boşsa sohbet oda ve tarihle açılır, bilgileri WhatsApp'ta alırız.
                          const ready = String(guestName || '').trim().length >= 2 && String(guestPhone || '').replace(/\D/g, '').length >= 10;
                          if (!bookingConfirmed && ready) {
                            saveBookingRecord();
                          }
                        }}
                        className="py-3.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>WhatsApp</span>
                      </a>
                    ) : (
                      <a
                        href={`https://wa.me/${HOTEL_INFO.whatsappNumber}?text=${encodeURIComponent(`Merhaba Moda Suite, ${checkInDate} (${nights} gece) için müsaitlik sormak istiyorum.`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="py-3.5 px-4 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Müsaitlik Sor</span>
                      </a>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => { setPaymentPrefillCode(''); setPaymentModalOpen(true); }}
                    className="w-full text-center text-xs text-amber-200 hover:text-amber-100 underline underline-offset-4 py-1"
                  >
                    {lang === 'tr' ? 'Daha önce rezervasyon yaptınız mı? Ödeme bilgileri ve dekont yükleme' : 'Already booked? Payment details and receipt upload'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setStatusPrefillCode(''); setStatusModalOpen(true); }}
                    className="w-full text-center text-xs text-amber-200 hover:text-amber-100 underline underline-offset-4 py-1"
                  >
                    {lang === 'tr' ? 'Rezervasyonumu sorgula' : 'Check my booking'}
                  </button>
                </form>
              ) : (
                <div className="py-4 space-y-4">
                  <div className="relative overflow-hidden rounded-3xl border border-amber-300/40 bg-gradient-to-br from-emerald-500/15 via-white/[0.06] to-amber-400/10 shadow-[0_18px_50px_rgba(0,0,0,0.35)]">
                    <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-amber-300/15 blur-3xl pointer-events-none" aria-hidden="true" />
                    <div className="relative px-5 pt-6 pb-4 text-center space-y-2.5">
                      <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-300/50 flex items-center justify-center mx-auto text-emerald-300 shadow-[0_0_30px_rgba(52,211,153,0.35)]">
                        <CheckCircle2 className="w-8 h-8" />
                      </div>
                      <div className="text-[11px] uppercase tracking-[0.28em] text-amber-300 font-semibold">
                        {lang === 'tr' ? 'Talebiniz alındı' : 'Request received'}
                      </div>
                      <h3 className="font-serif text-2xl font-bold text-white leading-tight">
                        {lang === 'tr' ? `Odanız ayrıldı, ${String(guestName || '').trim().split(' ')[0] || 'değerli misafirimiz'}` : `Your room is held, ${String(guestName || '').trim().split(' ')[0] || 'dear guest'}`}
                      </h3>
                    </div>
                    <div className="relative mx-4 rounded-2xl bg-[#0b1324]/70 border border-white/10 divide-y divide-white/10 text-sm">
                      <div className="px-4 py-3 flex items-start justify-between gap-3">
                        <span className="text-stone-400 text-xs">{lang === 'tr' ? 'Oda' : 'Room'}</span>
                        <span className="text-right font-semibold text-white">{t.suites[bookingSuite.id]?.name || bookingSuite.name}</span>
                      </div>
                      <div className="px-4 py-3 flex items-start justify-between gap-3">
                        <span className="text-stone-400 text-xs">{lang === 'tr' ? 'Tarih' : 'Dates'}</span>
                        <span className="text-right font-semibold text-white">
                          {String(checkInDate).split('-').reverse().join('.')} → {String(addDays(checkInDate, Number(nights || 1))).split('-').reverse().join('.')} · {nights} {t.booking.nightUnit}
                        </span>
                      </div>
                      <div className="px-4 py-3 flex items-start justify-between gap-3">
                        <span className="text-stone-400 text-xs">{lang === 'tr' ? 'Toplam' : 'Total'}</span>
                        <span className="text-right font-bold text-amber-300 text-base">₺{Number(confirmedBookingInfo.total || discountedTotal || 0).toLocaleString('tr-TR')}</span>
                      </div>
                      {confirmedBookingInfo.code && (
                        <div className="px-4 py-3 flex items-center justify-between gap-3">
                          <span className="text-stone-400 text-xs">{lang === 'tr' ? 'Rezervasyon kodu' : 'Booking code'}</span>
                          <span className="font-mono text-[13px] tracking-wider text-white bg-white/10 rounded-lg px-2.5 py-1">{confirmedBookingInfo.code}</span>
                        </div>
                      )}
                    </div>
                    <ol className="relative px-5 py-4 space-y-2.5 text-[13px] text-stone-200 leading-snug">
                      <li className="flex gap-2.5">
                        <span className="w-5 h-5 shrink-0 rounded-full bg-amber-400 text-stone-950 text-[11px] font-bold flex items-center justify-center mt-0.5">1</span>
                        <span>{lang === 'tr' ? <>WhatsApp'a gelen mesaja <strong className="text-white">EVET</strong> yazın; rezervasyonunuz onaylansın. 2 saat içinde onay gelmezse oda serbest kalır.</> : <>Reply <strong className="text-white">YES</strong> to our WhatsApp message to confirm. Without a reply within 2 hours the room is released.</>}</span>
                      </li>
                      <li className="flex gap-2.5">
                        <span className="w-5 h-5 shrink-0 rounded-full bg-amber-400 text-stone-950 text-[11px] font-bold flex items-center justify-center mt-0.5">2</span>
                        <span>{lang === 'tr' ? 'Aşağıdaki hesaba havale/EFT yapıp dekontu yükleyin; rezervasyonunuz kesinleşir.' : 'Pay by bank transfer to the account below and upload the receipt to finalise.'}</span>
                      </li>
                    </ol>
                  </div>
                  <PaymentPanel
                    reservationCode={confirmedBookingInfo.code}
                    total={confirmedBookingInfo.total || discountedTotal}
                    defaultName={guestName}
                    defaultPhone={guestPhone}
                    defaultIdNumber={guestIdNumber}
                    lang={lang}
                  />
                  {!isStandalone && (
                    <div className="rounded-2xl bg-white/[0.06] border border-amber-400/30 p-3.5 flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-amber-200">
                          {lang === 'tr' ? '📲 Moda Suite uygulamasını ana ekrana ekleyin' : '📲 Add the Moda Suite app to your home screen'}
                        </div>
                        <p className="text-[12px] text-stone-300 leading-snug mt-0.5">
                          {lang === 'tr'
                            ? 'Rezervasyonunuz, giriş bilgileri, ödeme ve Arka Bahçe menüsü tek dokunuşla elinizin altında olsun.'
                            : 'Keep your booking, check-in info, payment and the Arka Bahçe menu one tap away.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleInstallApp}
                        className="shrink-0 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-bold text-xs"
                      >
                        {lang === 'tr' ? 'Uygulamayı Yükle' : 'Install app'}
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    <a
                      href={whatsappBookingHref}
                      target="_blank"
                      rel="noreferrer"
                      className="px-5 py-2.5 rounded-xl bg-emerald-500 text-stone-950 font-bold text-sm flex items-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4" /> {lang === 'tr' ? 'WhatsApp ile yazın' : 'Message us on WhatsApp'}
                    </a>
                    <button
                      onClick={() => setBookingModalOpen(false)}
                      className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium"
                    >
                      {lang === 'tr' ? 'Kadıköy Turuna Dön' : 'Back to the site'}
                    </button>
                  </div>
                </div>
              )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* =====================================================================
          MODAL 3b: ÖDEME BİLGİLERİ & DEKONT YÜKLEME (?odeme linki / "Ödeme Bilgileri" butonu)
      ===================================================================== */}
      <AnimatePresence>
        {paymentModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
            onClick={() => setPaymentModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 14, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="payment-modal-title"
              className="relative max-w-lg w-full max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] flex flex-col rounded-3xl overflow-hidden bg-white/[0.12] backdrop-blur-xl border border-amber-400/45 shadow-[0_24px_70px_rgba(0,0,0,0.45)]"
            >
              <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img src="assets/glass-emblem-logo.jpg" alt="" className="w-10 h-10 rounded-xl object-cover border border-amber-400/55 shrink-0" />
                  <div className="min-w-0">
                    <h2 id="payment-modal-title" className="font-serif text-lg font-bold text-white leading-tight">{lang === 'tr' ? 'Ödeme bilgileri' : 'Payment details'}</h2>
                    <p className="text-[11px] text-stone-400">{lang === 'tr' ? 'Havale / EFT ve dekont yükleme' : 'Bank transfer and receipt upload'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  aria-label={lang === 'tr' ? 'Kapat' : 'Close'}
                  className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-stone-200 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
                <PaymentPanel reservationCode={paymentPrefillCode} total={paymentPrefillTotal} lang={lang} />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 3c: REZERVASYON DURUMU SORGU (?durum linki — kod + telefon ile güvenli sorgu)
      ===================================================================== */}
      <AnimatePresence>
        {statusModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
            onClick={() => setStatusModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 20, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 14, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="status-modal-title"
              className="relative max-w-lg w-full max-h-[calc(100dvh-1rem)] sm:max-h-[90vh] flex flex-col rounded-3xl overflow-hidden bg-white/[0.12] backdrop-blur-xl border border-amber-400/45 shadow-[0_24px_70px_rgba(0,0,0,0.45)]"
            >
              <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img src="assets/glass-emblem-logo.jpg" alt="" className="w-10 h-10 rounded-xl object-cover border border-amber-400/55 shrink-0" />
                  <div className="min-w-0">
                    <h2 id="status-modal-title" className="font-serif text-lg font-bold text-white leading-tight">{lang === 'tr' ? 'Rezervasyon durumu' : 'Booking status'}</h2>
                    <p className="text-[11px] text-stone-400">{lang === 'tr' ? 'Kod ve telefon numaranızla sorgulayın' : 'Check with your code and phone number'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusModalOpen(false)}
                  aria-label={lang === 'tr' ? 'Kapat' : 'Close'}
                  className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-stone-200 hover:text-white shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
                <ReservationStatusPanel
                  prefillCode={statusPrefillCode}
                  lang={lang}
                  onPay={(code, total) => { setStatusModalOpen(false); setPaymentPrefillCode(code); setPaymentPrefillTotal(total); setPaymentModalOpen(true); }}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* =====================================================================
          MODAL 4: UYGULAMAYI YÜKLE (ANDROID / iOS / MASAÜSTÜ PWA REHBERİ)
      ===================================================================== */}
      <AnimatePresence>
        {installModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xl flex items-center justify-center p-4"
            onClick={() => setInstallModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.94, y: 16, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-md w-full rounded-3xl overflow-hidden bg-white/[0.12] backdrop-blur-2xl border border-amber-400/40 p-6 shadow-2xl space-y-4"
            >
              <img
                src="assets/69258.jpg"
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-[0.22] saturate-115"
              />
              <div className="relative z-10 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full overflow-hidden shrink-0">
                    <img
                      src="app-icon-192.png"
                      alt="Moda Suite App Icon"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-amber-400 font-semibold">
                      MODA SUITE APP
                    </span>
                    <h3 className="font-serif text-xl font-bold text-white">
                      Uygulamayı Yükle
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInstallModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-stone-200 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-stone-200">
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-1">
                  <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5" /> iPhone / iPad (Safari)
                  </div>
                  <p>
                    Alt ortadaki <strong className="text-white">Paylaş (⎙)</strong> simgesine dokunun ve{' '}
                    <strong className="text-emerald-300">“Ana Ekrana Ekle”</strong> seçeneğini seçin. Tam ekran & şeffaf durum çubuğuyla açılır.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 space-y-1">
                  <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Android (Chrome) & Masaüstü (Chrome / Edge)
                  </div>
                  <p>
                    Tarayıcı menüsünden (<strong className="text-white">⋮</strong>) veya adres çubuğundaki yükleme simgesinden{' '}
                    <strong className="text-amber-300">“Uygulamayı Yükle / Ana Ekrana Ekle”</strong> butonuna tıklayın.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setInstallModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-stone-950 font-bold text-xs"
              >
                Tamam
              </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* KVKK Uyumlu Çerez & Analitik Onay Banner'ı */}
      {!cookieConsent && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-[60] rounded-2xl bg-[#0e172c]/95 backdrop-blur-xl border border-amber-400/35 p-4 shadow-2xl text-xs text-stone-200 space-y-3">
          <div className="font-semibold text-amber-300 flex items-center gap-1.5">
            <span>🍪</span> Çerezler &amp; Deneyim İyileştirme
          </div>
          <p className="text-[11px] text-stone-300 leading-relaxed">
            Zorunlu çerezler sitenin çalışması içindir. Analitik ve reklam (Google) çerezleri yalnızca onayınızla kullanılır; onayı dilediğiniz zaman geri alabilirsiniz. <a href="/kvkk-aydinlatma-metni.html" target="_blank" rel="noopener noreferrer" className="underline text-amber-300">Aydınlatma Metni</a>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                setCookieConsent('all');
                setCookieConsentState('all');
                if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
                  window.gtag('consent', 'update', {
                    ad_storage: 'granted',
                    ad_user_data: 'granted',
                    ad_personalization: 'granted',
                    analytics_storage: 'granted',
                  });
                }
                trackSiteEvent('cookie_accept_all', {}, lang);
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 font-bold"
            >
              Tüm Çerezleri Kabul Et
            </button>
            <button
              type="button"
              onClick={() => {
                setCookieConsent('essential_only');
                setCookieConsentState('essential_only');
                if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
                  window.gtag('consent', 'update', {
                    ad_storage: 'denied',
                    ad_user_data: 'denied',
                    ad_personalization: 'denied',
                    analytics_storage: 'denied',
                  });
                }
              }}
              className="flex-1 py-2 px-3 rounded-xl bg-stone-100 hover:bg-white text-stone-950 font-bold"
            >
              Sadece Zorunlu Çerezler
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
