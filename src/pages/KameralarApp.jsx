import React, { useEffect, useState } from 'react';
import {
  Camera,
  Maximize2,
  Minimize2,
  RefreshCw,
  Grid2x2,
  Grid3x3,
  Square,
  ChevronLeft,
  ChevronRight,
  Download,
  Wifi,
  ArrowLeft,
  Zap,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const DEFAULT_BRIDGE = 'https://cam.modasuitehotel.com';

const FALLBACK_CAMERAS = [
  { id: 1, channel_num: 1, name: 'Kamera 1 — Ana Giriş & Sokak', location: 'Rıza Paşa Sok.' },
  { id: 2, channel_num: 2, name: 'Kamera 2 — Resepsiyon & Lobi', location: 'Resepsiyon' },
  { id: 3, channel_num: 3, name: 'Kamera 3 — Arka Bahçe Avlu', location: 'Arka Bahçe' },
  { id: 4, channel_num: 4, name: 'Kamera 4 — Koridor & Merdiven', location: 'Kat Holü' },
  { id: 5, channel_num: 5, name: 'Kamera 5 — 1. Kat Koridor', location: '1. Kat' },
  { id: 6, channel_num: 6, name: 'Kamera 6 — 2. Kat Koridor', location: '2. Kat' },
  { id: 7, channel_num: 7, name: 'Kamera 7 — Çatı / Teras', location: '3. Kat / Çatı' },
  { id: 8, channel_num: 8, name: 'Kamera 8 — Arka Giriş / Bahçe', location: 'Arka Bahçe' },
];

export default function KameralarApp() {
  const [cameras, setCameras] = useState(FALLBACK_CAMERAS);
  const [bridgeBase, setBridgeBase] = useState(() => localStorage.getItem('ms_cam_bridge') || DEFAULT_BRIDGE);
  const [gridMode, setGridMode] = useState('4x2'); // '1x1' | '2x2' | '4x2'
  const [streamMode, setStreamMode] = useState('live'); // 'live' | 'snapshot'
  const [nonce, setNonce] = useState(0);
  const [snapTick, setSnapTick] = useState(0);
  const [focusedCam, setFocusedCam] = useState(null);
  const [onlineStatus, setOnlineStatus] = useState('checking'); // 'checking' | 'online' | 'offline'

  const cleanBase = bridgeBase.trim().replace(/\/$/, '') || DEFAULT_BRIDGE;

  useEffect(() => {
    supabase
      .from('cameras')
      .select('id,channel_num,name,location,active')
      .eq('active', true)
      .order('channel_num', { ascending: true })
      .then(({ data }) => {
        if (Array.isArray(data) && data.length > 0) setCameras(data);
      });
  }, []);

  const checkHealth = async () => {
    setOnlineStatus('checking');
    try {
      await fetch(`${cleanBase}/api/streams`, { mode: 'no-cors' });
      setOnlineStatus('online');
    } catch {
      setOnlineStatus('offline');
    }
  };

  useEffect(() => {
    void checkHealth();
  }, [cleanBase, nonce]);

  useEffect(() => {
    if (streamMode !== 'snapshot') return undefined;
    const t = setInterval(() => setSnapTick((v) => v + 1), 1500);
    return () => clearInterval(t);
  }, [streamMode]);

  useEffect(() => {
    const onKey = (e) => {
      if (!focusedCam) return;
      const idx = cameras.findIndex((c) => c.channel_num === focusedCam.channel_num);
      if (e.key === 'Escape') setFocusedCam(null);
      else if (e.key === 'ArrowRight' && idx >= 0) setFocusedCam(cameras[(idx + 1) % cameras.length]);
      else if (e.key === 'ArrowLeft' && idx >= 0) setFocusedCam(cameras[(idx - 1 + cameras.length) % cameras.length]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusedCam, cameras]);

  const getStreamUrl = (ch) => `${cleanBase}/stream.html?src=cam${ch}&mode=webrtc,mse,hls`;
  const getSnapshotUrl = (ch) => `${cleanBase}/api/frame.jpeg?src=cam${ch}&t=${snapTick}_${nonce}`;

  const downloadSnapshot = (cam) => {
    const a = document.createElement('a');
    a.href = `${cleanBase}/api/frame.jpeg?src=cam${cam.channel_num}&t=${Date.now()}`;
    a.download = `modasuite-cam${cam.channel_num}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`;
    a.target = '_blank';
    a.click();
  };

  const gridClass =
    gridMode === '1x1'
      ? 'grid-cols-1 max-w-4xl mx-auto'
      : gridMode === '2x2'
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className="min-h-screen bg-[#070b14] text-stone-100 pb-8">
      {/* STICKY GLASS HEADER */}
      <header className="sticky top-0 z-40 bg-[#0b1222]/90 backdrop-blur-xl border-b border-white/10 px-3 sm:px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="./yonetim.html"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200"
              title="Yönetim PMS'ye Dön"
            >
              <ArrowLeft className="w-4 h-4" />
            </a>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-300">
                <Camera className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-serif text-base sm:text-lg font-bold text-white">Moda Suite Canlı Kameralar</h1>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                      onlineStatus === 'online'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : onlineStatus === 'offline'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${onlineStatus === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                    {onlineStatus === 'online' ? 'CANLI' : onlineStatus === 'offline' ? 'BAĞLANTI YOK' : 'KONTROL'}
                  </span>
                </div>
                <div className="text-[10px] text-gray-400 font-mono truncate max-w-[260px] sm:max-w-none">{cleanBase} • {cameras.length} Kanal</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {/* Layout Switcher */}
            <div className="flex items-center bg-black/50 border border-white/10 rounded-xl p-0.5">
              {[
                { id: '1x1', label: '1x1', icon: Square },
                { id: '2x2', label: '2x2', icon: Grid2x2 },
                { id: '4x2', label: '8’li', icon: Grid3x3 },
              ].map((g) => {
                const Icon = g.icon;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGridMode(g.id)}
                    className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 transition ${
                      gridMode === g.id ? 'bg-amber-400 text-slate-950' : 'text-gray-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{g.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Stream Mode */}
            <button
              type="button"
              onClick={() => setStreamMode((m) => (m === 'live' ? 'snapshot' : 'live'))}
              className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 ${
                streamMode === 'live'
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
              }`}
              title="Zayıf internette Düşük Veri moduna geçin"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{streamMode === 'live' ? 'Akıcı Video' : 'Düşük Veri (Hızlı)'}</span>
            </button>

            {/* Quick Local vs Remote toggle */}
            <button
              type="button"
              onClick={() => {
                const next = cleanBase === DEFAULT_BRIDGE ? 'http://127.0.0.1:1984' : DEFAULT_BRIDGE;
                setBridgeBase(next);
                localStorage.setItem('ms_cam_bridge', next);
                setNonce((n) => n + 1);
              }}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-gray-200 font-semibold flex items-center gap-1"
            >
              <Wifi className="w-3.5 h-3.5 text-sky-300" />
              <span>{cleanBase === DEFAULT_BRIDGE ? 'Uzak Ağ' : 'Yerel Ağ'}</span>
            </button>

            <button
              type="button"
              onClick={() => setNonce((n) => n + 1)}
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Yenile
            </button>
          </div>
        </div>
      </header>

      {/* CAMERA GRID */}
      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-4">
        <div className={`grid ${gridClass} gap-3`}>
          {cameras.map((cam) => (
            <div
              key={`${cam.id}-${cam.channel_num}`}
              className="group rounded-2xl overflow-hidden bg-[#0e172b] border border-white/10 hover:border-amber-400/50 transition shadow-xl"
            >
              <div className="px-3 py-2 bg-black/40 border-b border-white/10 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">{cam.name}</div>
                  <div className="text-[10px] text-gray-400 truncate">{cam.location || `Kanal ${cam.channel_num}`}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadSnapshot(cam)}
                    title="Anlık Fotoğraf İndir"
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-200"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFocusedCam(cam)}
                    title="Tam Ekran Büyüt"
                    className="p-1.5 rounded-lg bg-amber-400/20 hover:bg-amber-400 text-amber-300 hover:text-slate-950 transition"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="relative aspect-video bg-black flex items-center justify-center">
                {streamMode === 'live' ? (
                  <iframe
                    key={`${cam.channel_num}-${nonce}-${cleanBase}`}
                    title={cam.name}
                    src={getStreamUrl(cam.channel_num)}
                    className="w-full h-full border-0"
                    allow="autoplay; fullscreen"
                  />
                ) : (
                  <img
                    src={getSnapshotUrl(cam.channel_num)}
                    alt={cam.name}
                    onClick={() => setFocusedCam(cam)}
                    className="w-full h-full object-cover cursor-pointer"
                  />
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400 px-1">
          <span className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Sabit Tünel: {cleanBase} • Xiongmai NVR (192.168.1.31:34567)</span>
          <span>İpucu: Bu sayfayı telefonda &quot;Ana Ekrana Ekle&quot; diyerek uygulama gibi kullanabilirsiniz.</span>
        </div>
      </main>

      {/* FULLSCREEN FOCUS MODAL */}
      {focusedCam && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3 bg-[#0b1222]">
            <div>
              <div className="font-bold text-white text-sm sm:text-base">{focusedCam.name}</div>
              <div className="text-[11px] text-amber-300">Kanal {focusedCam.channel_num} • {focusedCam.location}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const idx = cameras.findIndex((c) => c.channel_num === focusedCam.channel_num);
                  setFocusedCam(cameras[(idx - 1 + cameras.length) % cameras.length]);
                }}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const idx = cameras.findIndex((c) => c.channel_num === focusedCam.channel_num);
                  setFocusedCam(cameras[(idx + 1) % cameras.length]);
                }}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => downloadSnapshot(focusedCam)}
                className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Fotoğraf
              </button>
              <button
                type="button"
                onClick={() => setFocusedCam(null)}
                className="p-2 rounded-xl bg-rose-500/80 hover:bg-rose-500 text-white"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black flex items-center justify-center p-2">
            <iframe
              key={`fs-${focusedCam.channel_num}-${nonce}-${cleanBase}`}
              title={focusedCam.name}
              src={getStreamUrl(focusedCam.channel_num)}
              className="w-full h-full border-0 rounded-xl"
              allow="autoplay; fullscreen"
            />
          </div>
        </div>
      )}
    </div>
  );
}
