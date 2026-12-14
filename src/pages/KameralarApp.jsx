import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  LayoutPanelTop,
  Sparkles,
  Eye,
  Lock,
  LogOut,
  History,
  Rewind,
  FastForward,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const DEFAULT_BRIDGE = 'https://cam.modasuitehotel.com';
const CAM_TOKEN_API = 'https://moda-suite-kadikoy.vercel.app/api/cam-token';

const FALLBACK_CAMERAS = [
  { id: 1, channel_num: 1, name: 'Kamera 1 — Ana Giriş & Sokak', location: 'Dış Cephe / Rıza Paşa Sok.', zone: 'dis' },
  { id: 2, channel_num: 2, name: 'Kamera 2 — Resepsiyon & Lobi', location: 'Resepsiyon Masası', zone: 'ortak' },
  { id: 3, channel_num: 3, name: 'Kamera 3 — Arka Bahçe Avlu', location: 'Arka Bahçe Kafe & Avlu', zone: 'ortak' },
  { id: 4, channel_num: 4, name: 'Kamera 4 — Koridor & Merdiven', location: 'Giriş & Merdiven Holü', zone: 'kat' },
  { id: 5, channel_num: 5, name: 'Kamera 5 — 1. Kat Koridor', location: '1. Kat', zone: 'kat' },
  { id: 6, channel_num: 6, name: 'Kamera 6 — 2. Kat Koridor', location: '2. Kat', zone: 'kat' },
  { id: 7, channel_num: 7, name: 'Kamera 7 — Çatı / Teras', location: '3. Kat / Çatı', zone: 'dis' },
  { id: 8, channel_num: 8, name: 'Kamera 8 — Arka Giriş / Bahçe', location: 'Arka Bahçe Çıkış', zone: 'ortak' },
];

export default function KameralarApp() {
  const [session, setSession] = useState(null);
  const [staffSession, setStaffSession] = useState(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem('ms_staff_session') || 'null');
      return s && (s.role === 'patron' || s.role === 'developer') ? s : null;
    } catch { return null; }
  });
  const [authTab, setAuthTab] = useState('staff'); // 'staff' | 'email'
  const [staffForm, setStaffForm] = useState({ code: '', pin: '' });
  const [emailForm, setEmailForm] = useState({ email: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [camKey, setCamKey] = useState('');
  const [cameras, setCameras] = useState(FALLBACK_CAMERAS);
  const [bridgeBase, setBridgeBase] = useState(() => localStorage.getItem('ms_cam_bridge') || DEFAULT_BRIDGE);
  const [gridMode, setGridMode] = useState('4x2'); // Varsayılan: 8'li tüm kameralar birden
  const [streamMode, setStreamMode] = useState('live');
  const [zoneFilter, setZoneFilter] = useState('all');
  const [activeCamCh, setActiveCamCh] = useState(1);
  const [nonce, setNonce] = useState(0);
  const [snapTick, setSnapTick] = useState(0);
  const [focusedCam, setFocusedCam] = useState(null);
  const [onlineStatus, setOnlineStatus] = useState('checking');
  const [liveClock, setLiveClock] = useState(() => new Date());
  const [playbackCh, setPlaybackCh] = useState(null);

  const cleanBase = bridgeBase.trim().replace(/\/$/, '') || DEFAULT_BRIDGE;
  const isAuthorized = Boolean(session || (staffSession && (staffSession.role === 'patron' || staffSession.role === 'developer')));

  useEffect(() => {
    const t = setInterval(() => setLiveClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data?.session) setSession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, sess) => setSession(sess));
    return () => sub?.subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (!isAuthorized) return;
    const fetchToken = async () => {
      try {
        const savedPin = sessionStorage.getItem('ms_staff_pin') || staffForm.pin || '';
        const headers = { 'Content-Type': 'application/json' };
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        const r = await fetch(CAM_TOKEN_API, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            staffCode: staffSession?.staff_code || staffForm.code,
            staffPin: savedPin,
          }),
        });
        const d = await r.json().catch(() => null);
        if (r.ok && d?.ok && d?.key) setCamKey(d.key);
      } catch {}
    };
    void fetchToken();
  }, [isAuthorized, session, staffSession]);

  useEffect(() => {
    if (!isAuthorized) return;
    supabase
      .from('cameras')
      .select('id,channel_num,name,location,active')
      .eq('active', true)
      .order('channel_num', { ascending: true })
      .then(({ data }) => {
        if (Array.isArray(data) && data.length > 0) {
          setCameras(
            data.map((c) => ({
              ...c,
              zone: /giriş|sokak|çatı|teras/i.test(c.name + c.location)
                ? 'dis'
                : /bahçe|resepsiyon|lobi/i.test(c.name + c.location)
                ? 'ortak'
                : 'kat',
            }))
          );
        }
      });
  }, [isAuthorized]);

  const checkHealth = async () => {
    if (!isAuthorized) return;
    setOnlineStatus('checking');
    try {
      await fetch(`${cleanBase}/api/streams${camKey ? `?k=${encodeURIComponent(camKey)}` : ''}`, { mode: 'no-cors' });
      setOnlineStatus('online');
    } catch {
      setOnlineStatus('offline');
    }
  };

  useEffect(() => {
    void checkHealth();
  }, [cleanBase, nonce, camKey, isAuthorized]);

  useEffect(() => {
    if (streamMode !== 'snapshot') return undefined;
    const t = setInterval(() => setSnapTick((v) => v + 1), 1500);
    return () => clearInterval(t);
  }, [streamMode]);

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.rpc('staff_pin_login', {
        p_staff_code: staffForm.code,
        p_pin_code: staffForm.pin,
        p_expected_role: null,
      });
      if (error || !data) {
        setAuthError(error?.message || 'Hatalı Personel ID veya PIN.');
        return;
      }
      if (data.role !== 'patron' && data.role !== 'developer') {
        setAuthError('Bu alana yalnızca Yönetici (Patron) ve Yazılım ID’leri erişebilir.');
        return;
      }
      sessionStorage.setItem('ms_staff_pin', staffForm.pin);
      sessionStorage.setItem('ms_staff_session', JSON.stringify(data));
      setStaffSession(data);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailForm.email,
        password: emailForm.password,
      });
      if (error) {
        setAuthError(error.message);
        return;
      }
      if (data?.session) setSession(data.session);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    sessionStorage.removeItem('ms_staff_session');
    sessionStorage.removeItem('ms_staff_pin');
    setStaffSession(null);
    setCamKey('');
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
  };

  const visibleCameras = useMemo(() => {
    if (zoneFilter === 'all') return cameras;
    return cameras.filter((c) => c.zone === zoneFilter);
  }, [cameras, zoneFilter]);

  const primaryFocusCam = useMemo(
    () => visibleCameras.find((c) => c.channel_num === activeCamCh) || visibleCameras[0] || cameras[0],
    [visibleCameras, activeCamCh, cameras]
  );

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

  const kSuffix = camKey ? `&k=${encodeURIComponent(camKey)}` : '';
  const needsKey = cleanBase.includes('cam.modasuitehotel.com') && !camKey;
  const getStreamUrl = (ch) => `${cleanBase}/stream.html?src=cam${ch}&mode=webrtc,mse,hls${kSuffix}`;
  const getSnapshotUrl = (ch) => `${cleanBase}/api/frame.jpeg?src=cam${ch}&t=${snapTick}_${nonce}${kSuffix}`;

  const downloadSnapshot = (cam) => {
    const a = document.createElement('a');
    a.href = `${cleanBase}/api/frame.jpeg?src=cam${cam.channel_num}&t=${Date.now()}${kSuffix}`;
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

  // BİREBİR YÖNETİM PANELİ GİRİŞ EKRANI (YALNIZCA YÖNETİCİ & YAZILIM ID)
  if (!isAuthorized) {
    return (
      <div className="relative min-h-screen bg-[#0c1427] flex items-center justify-center p-4 overflow-hidden">
        <img src="./assets/69258.jpg" alt="" aria-hidden="true" className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-30 saturate-110" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b1326]/75 via-[#0e1a36]/85 to-[#091020]/95" />
        <div className="relative z-10 max-w-md w-full rounded-3xl pms-modal border border-amber-400/35 p-7 space-y-4 shadow-2xl">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-amber-200 bg-white/[0.06] border border-white/10 rounded-xl px-3 py-1.5">
            <span>📅 {liveClock.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</span>
            <span className="text-emerald-300 font-bold">🕒 {liveClock.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>

          <div className="flex items-center gap-3">
            <img src="./assets/main-logo.jpg" alt="Kadıköy Moda Suit" className="w-12 h-12 rounded-full border-2 border-amber-400/70 object-cover" />
            <div>
              <span className="text-[10px] uppercase tracking-widest text-amber-300 font-bold">KADIKÖY MODA SUİT • GÜVENLİK</span>
              <h1 className="font-serif text-xl font-bold text-white">👑 Canlı NVR Kamera Merkezi</h1>
            </div>
          </div>

          <p className="text-[11px] text-gray-300">Yalnızca <strong>Yönetici (Patron)</strong> ve <strong>Yazılım</strong> ID’leri ile giriş yapılabilir.</p>

          <div className="grid grid-cols-2 gap-1.5 bg-black/35 p-1 rounded-xl border border-white/10 text-xs font-bold">
            <button type="button" onClick={() => { setAuthTab('staff'); setAuthError(''); }} className={`py-2 rounded-lg transition ${authTab === 'staff' ? 'bg-amber-400 text-slate-950' : 'text-gray-300 hover:text-white'}`}>
              🔑 Yönetici / Yazılım ID
            </button>
            <button type="button" onClick={() => { setAuthTab('email'); setAuthError(''); }} className={`py-2 rounded-lg transition ${authTab === 'email' ? 'bg-amber-400 text-slate-950' : 'text-gray-300 hover:text-white'}`}>
              ✉️ E-posta Girişi
            </button>
          </div>

          {authError && <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/30 p-2.5 rounded-xl font-semibold">⚠️ {authError}</p>}

          {authTab === 'staff' ? (
            <form onSubmit={handleStaffLogin} className="space-y-3">
              <input required placeholder="Yönetici veya Yazılım ID" value={staffForm.code} onChange={(e) => setStaffForm({ ...staffForm, code: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white uppercase" />
              <input type="password" required placeholder="4 Haneli PIN" value={staffForm.pin} onChange={(e) => setStaffForm({ ...staffForm, pin: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
              <button type="submit" disabled={authBusy} className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2">
                <Lock className="w-4 h-4" /> {authBusy ? 'Kontrol Ediliyor...' : 'Kameraları Aç'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleEmailLogin} className="space-y-3">
              <input type="email" required placeholder="Yönetici E-posta" value={emailForm.email} onChange={(e) => setEmailForm({ ...emailForm, email: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
              <input type="password" required placeholder="Şifre" value={emailForm.password} onChange={(e) => setEmailForm({ ...emailForm, password: e.target.value })} className="w-full rounded-xl bg-white/[0.07] border border-white/15 px-3.5 py-2.5 text-sm text-white" />
              <button type="submit" disabled={authBusy} className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2">
                <Lock className="w-4 h-4" /> {authBusy ? 'Giriş Yapılıyor...' : 'E-posta ile Giriş Yap'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#0c1427] text-stone-100 pb-10 overflow-x-hidden">
      <img src="./assets/69258.jpg" alt="" aria-hidden="true" className="pointer-events-none select-none fixed inset-0 w-full h-full object-cover opacity-20 saturate-110" />
      <div className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#0b1326]/90 via-[#0e1a36]/85 to-[#091020]/95" />

      <header className="sticky top-0 z-40 bg-[#0e1934]/85 backdrop-blur-2xl border-b border-white/15 px-3 sm:px-6 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] shadow-2xl">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a href="./yonetim.html" className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-gray-100 text-xs font-bold flex items-center gap-1.5 transition">
              <ArrowLeft className="w-4 h-4 text-amber-300" />
              <span className="hidden sm:inline">PMS</span>
            </a>
            <img src="./assets/main-logo.jpg" alt="Moda Suit" className="w-10 h-10 rounded-full object-cover border-2 border-amber-400/70 shadow-lg shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-base sm:text-xl font-bold text-white">Kadıköy Moda Suit • Kameralar</h1>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold flex items-center gap-1 border ${onlineStatus === 'online' ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300' : onlineStatus === 'offline' ? 'bg-rose-500/20 border-rose-400/40 text-rose-300' : 'bg-amber-500/20 border-amber-400/40 text-amber-300'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${onlineStatus === 'online' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                  {onlineStatus === 'online' ? 'CANLI YAYIN' : onlineStatus === 'offline' ? 'BAĞLANTI YOK' : 'BAĞLANIYOR'}
                </span>
              </div>
              <div className="text-[10px] text-amber-200/80 font-mono">
                {liveClock.toLocaleTimeString('tr-TR')} • {staffSession?.full_name || session?.user?.email || 'Yönetici'} • {cameras.length} Kanal
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="flex items-center bg-black/40 border border-white/15 rounded-xl p-0.5">
              {[
                { id: '4x2', label: '8’li Tümü', icon: Grid3x3 },
                { id: 'focus', label: 'Odak', icon: LayoutPanelTop },
                { id: '2x2', label: '2x2', icon: Grid2x2 },
                { id: '1x1', label: '1x1', icon: Square },
              ].map((g) => {
                const Icon = g.icon;
                return (
                  <button key={g.id} type="button" onClick={() => setGridMode(g.id)} className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 transition ${gridMode === g.id ? 'bg-amber-400 text-slate-950 shadow' : 'text-gray-300 hover:text-white'}`}>
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{g.label}</span>
                  </button>
                );
              })}
            </div>

            <button type="button" onClick={() => setStreamMode((m) => (m === 'live' ? 'snapshot' : 'live'))} className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 transition ${streamMode === 'live' ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200' : 'bg-sky-500/20 border-sky-400/40 text-sky-200'}`}>
              <Zap className="w-3.5 h-3.5" />
              <span>{streamMode === 'live' ? 'Akıcı HD' : 'Düşük Veri'}</span>
            </button>

            <button type="button" onClick={() => { const next = cleanBase === DEFAULT_BRIDGE ? 'http://127.0.0.1:1984' : DEFAULT_BRIDGE; setBridgeBase(next); localStorage.setItem('ms_cam_bridge', next); setNonce((n) => n + 1); }} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-gray-100 font-semibold flex items-center gap-1">
              <Wifi className="w-3.5 h-3.5 text-sky-300" />
              <span>{cleanBase === DEFAULT_BRIDGE ? 'Uzak Ağ' : 'Yerel'}</span>
            </button>

            <button type="button" onClick={() => setPlaybackCh(activeCamCh || 1)} className="px-3 py-1.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/40 border border-sky-400/40 text-sky-100 font-bold flex items-center gap-1">
              <History className="w-3.5 h-3.5" /> Kayıtlar
            </button>

            <button type="button" onClick={() => setNonce((n) => n + 1)} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold flex items-center gap-1 shadow">
              <RefreshCw className="w-3.5 h-3.5" /> Yenile
            </button>

            <button type="button" onClick={handleLogout} title="Güvenli Çıkış" className="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/40 border border-rose-400/30 text-rose-200">
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-[1600px] mx-auto px-3 sm:px-6 pt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: `📹 Tüm Kameralar (${cameras.length})` },
              { id: 'dis', label: '🚪 Giriş & Dış Cephe' },
              { id: 'ortak', label: '🌿 Resepsiyon & Arka Bahçe' },
              { id: 'kat', label: '🪜 Kat Koridorları' },
            ].map((z) => (
              <button key={z.id} type="button" onClick={() => setZoneFilter(z.id)} className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${zoneFilter === z.id ? 'bg-amber-400 text-slate-950 border-amber-300 shadow' : 'bg-[#182a50]/75 border-white/15 text-gray-200 hover:bg-white/15'}`}>
                {z.label}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-amber-200/80 hidden md:flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" /> Güvenli Giriş Aktif • Yalnızca Yönetici &amp; Yazılım Erişimi
          </div>
        </div>

        {gridMode === 'focus' && primaryFocusCam ? (
          <div className="space-y-4">
            <div className="rounded-3xl overflow-hidden bg-gradient-to-br from-[#182a50]/90 to-[#0e1934]/95 border border-amber-400/40 shadow-2xl">
              <div className="px-4 sm:px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                  <div>
                    <div className="font-serif text-base sm:text-lg font-bold text-white">{primaryFocusCam.name}</div>
                    <div className="text-[11px] text-amber-300 font-mono">Kanal {primaryFocusCam.channel_num} • {primaryFocusCam.location}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => downloadSnapshot(primaryFocusCam)} className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Fotoğraf Çek
                  </button>
                  <button type="button" onClick={() => setFocusedCam(primaryFocusCam)} className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5">
                    <Maximize2 className="w-3.5 h-3.5" /> Tam Ekran
                  </button>
                </div>
              </div>
              <div className="aspect-video max-h-[65vh] w-full bg-black flex items-center justify-center">
                {streamMode === 'live' ? (
                  <iframe key={`focus-${primaryFocusCam.channel_num}-${nonce}-${cleanBase}-${kSuffix}`} title={primaryFocusCam.name} src={getStreamUrl(primaryFocusCam.channel_num)} className="w-full h-full border-0" allow="autoplay; fullscreen" />
                ) : (
                  <img src={getSnapshotUrl(primaryFocusCam.channel_num)} alt={primaryFocusCam.name} className="w-full h-full object-contain" />
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              {visibleCameras.map((cam) => {
                const isSel = cam.channel_num === primaryFocusCam.channel_num;
                return (
                  <button key={cam.channel_num} type="button" onClick={() => setActiveCamCh(cam.channel_num)} className={`text-left rounded-2xl p-2.5 border transition ${isSel ? 'bg-amber-400/20 border-amber-400 shadow-lg shadow-amber-500/15' : 'bg-[#182a50]/75 border-white/10 hover:border-white/30'}`}>
                    <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 font-bold">
                      <span>CH {cam.channel_num}</span>
                      <Eye className={`w-3 h-3 ${isSel ? 'text-emerald-400' : 'text-gray-400'}`} />
                    </div>
                    <div className="font-bold text-white text-[11px] mt-1 line-clamp-2">{cam.name.replace(/^Kamera \d+\s*—\s*/, '')}</div>
                    <div className="text-[10px] text-gray-400 truncate mt-0.5">{cam.location}</div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className={`grid ${gridClass} gap-3.5`}>
            {visibleCameras.map((cam) => (
              <div key={`${cam.id}-${cam.channel_num}`} className="rounded-3xl overflow-hidden bg-[#182a50]/85 backdrop-blur border border-white/15 hover:border-amber-400/60 transition shadow-2xl">
                <div className="px-4 py-2.5 bg-black/35 border-b border-white/10 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{cam.name}</div>
                    <div className="text-[10px] text-amber-300/80 truncate">{cam.location || `Kanal ${cam.channel_num}`}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => setPlaybackCh(cam.channel_num)} title="Geri Sar" aria-label="Geri sar" className="p-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/40 text-sky-200"><History className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => downloadSnapshot(cam)} title="Fotoğraf İndir" className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-200"><Download className="w-3.5 h-3.5" /></button>
                    <button type="button" onClick={() => setFocusedCam(cam)} title="Tam Ekran" className="p-1.5 rounded-xl bg-amber-400/20 hover:bg-amber-400 text-amber-300 hover:text-slate-950 transition"><Maximize2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
                <div className="relative aspect-video bg-black flex items-center justify-center">
                  {needsKey ? (
                    <span className="text-xs text-amber-300">🔐 Güvenlik anahtarı alınıyor...</span>
                  ) : streamMode === 'live' ? (
                    <iframe key={`${cam.channel_num}-${nonce}-${cleanBase}-${kSuffix}`} title={cam.name} src={getStreamUrl(cam.channel_num)} className="w-full h-full border-0" allow="autoplay; fullscreen" />
                  ) : (
                    <img src={getSnapshotUrl(cam.channel_num)} alt={cam.name} onClick={() => setFocusedCam(cam)} className="w-full h-full object-cover cursor-pointer" />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-2xl bg-[#182a50]/70 border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-300">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Şifreli Tünel: <strong className="text-amber-300">{cleanBase}</strong> • Mobil Veriden 4.5G/5G İzlenebilir
          </span>
          <span>Tarayıcı menüsünden &quot;Uygulamayı yükle&quot; ile ayrı, tam ekran kamera uygulaması olarak kurabilirsiniz.</span>
        </div>
      </main>

      {focusedCam && (
        <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <div className="px-4 py-3 border-b border-white/15 flex items-center justify-between gap-3 bg-[#0e1934]">
            <div>
              <div className="font-serif font-bold text-white text-sm sm:text-lg">{focusedCam.name}</div>
              <div className="text-[11px] text-amber-300">Kanal {focusedCam.channel_num} • {focusedCam.location}</div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { const idx = cameras.findIndex((c) => c.channel_num === focusedCam.channel_num); setFocusedCam(cameras[(idx - 1 + cameras.length) % cameras.length]); }} className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"><ChevronLeft className="w-4 h-4" /></button>
              <button type="button" onClick={() => { const idx = cameras.findIndex((c) => c.channel_num === focusedCam.channel_num); setFocusedCam(cameras[(idx + 1) % cameras.length]); }} className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"><ChevronRight className="w-4 h-4" /></button>
              <button type="button" onClick={() => { setPlaybackCh(focusedCam.channel_num); setFocusedCam(null); }} className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 font-bold text-xs flex items-center gap-1"><History className="w-3.5 h-3.5" /> Geri Sar</button>
              <button type="button" onClick={() => downloadSnapshot(focusedCam)} className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Fotoğraf</button>
              <button type="button" onClick={() => setFocusedCam(null)} className="p-2 rounded-xl bg-rose-500/85 hover:bg-rose-500 text-white"><Minimize2 className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="flex-1 bg-black flex items-center justify-center p-2">
            <iframe key={`fs-${focusedCam.channel_num}-${nonce}-${cleanBase}-${kSuffix}`} title={focusedCam.name} src={getStreamUrl(focusedCam.channel_num)} className="w-full h-full border-0 rounded-2xl" allow="autoplay; fullscreen" />
          </div>
        </div>
      )}

      {playbackCh && (
        <PlaybackPanel base={cleanBase} camKey={camKey} cameras={cameras} initialCh={playbackCh} onClose={() => setPlaybackCh(null)} />
      )}
    </div>
  );
}

const pad2 = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
const segLabel = (name) => `${name.slice(9, 11)}:${name.slice(11, 13)}`;

function PlaybackPanel({ base, camKey, cameras, initialCh, onClose }) {
  const [ch, setCh] = useState(initialCh || cameras[0]?.channel_num || 1);
  const [day, setDay] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  });
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState({ loading: true, error: '', rec: null });
  const [idx, setIdx] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [jump, setJump] = useState('');
  const videoRef = useRef(null);
  const k = camKey ? `k=${encodeURIComponent(camKey)}` : '';

  useEffect(() => {
    fetch(`${base}/rec/status?${k}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setStatus((s) => ({ ...s, rec: d })))
      .catch(() => {});
  }, [base, k]);

  useEffect(() => {
    let alive = true;
    setStatus((s) => ({ ...s, loading: true, error: '' }));
    fetch(`${base}/rec/list?cam=${ch}&day=${day.replace(/-/g, '')}&${k}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? 'old' : String(r.status)))))
      .then((d) => {
        if (!alive) return;
        const list = (d?.items || []).filter((x) => !x.recording);
        setItems(list);
        setIdx(list.length ? list.length - 1 : -1);
        setStatus((s) => ({ ...s, loading: false }));
      })
      .catch((e) => {
        if (!alive) return;
        setItems([]);
        setIdx(-1);
        setStatus((s) => ({ ...s, loading: false, error: e.message === 'old' ? 'Kayıt servisi otel bilgisayarında henüz güncellenmedi.' : 'Kayıtlara ulaşılamadı. Otel bilgisayarı ve kamera köprüsü açık mı?' }));
      });
    return () => { alive = false; };
  }, [base, ch, day, k]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, idx]);

  const cur = idx >= 0 ? items[idx] : null;
  const src = cur ? `${base}/rec/file/${ch}/${cur.name}?${k}` : '';
  const seek = (sec) => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime + sec;
    if (t < 0 && idx > 0) { setIdx(idx - 1); return; }
    if (v.duration && t > v.duration && idx < items.length - 1) { setIdx(idx + 1); return; }
    v.currentTime = Math.max(0, t);
  };
  const doJump = () => {
    const m = jump.match(/^(\d{1,2}):?(\d{2})$/);
    if (!m || !items.length) return;
    const target = `${pad2(m[1])}${m[2]}00`;
    let best = 0;
    items.forEach((it, i) => { if (it.name.slice(9) <= `${target}.mp4`) best = i; });
    setIdx(best);
    const segStart = Number(items[best].name.slice(9, 11)) * 60 + Number(items[best].name.slice(11, 13));
    const offsetSec = Math.max(0, (Number(m[1]) * 60 + Number(m[2]) - segStart) * 60);
    setTimeout(() => { if (videoRef.current) videoRef.current.currentTime = offsetSec; }, 400);
  };
  const hours = useMemo(() => {
    const g = {};
    items.forEach((it, i) => { const h = it.name.slice(9, 11); (g[h] = g[h] || []).push({ ...it, i }); });
    return Object.entries(g);
  }, [items]);

  return (
    <div className="fixed inset-0 z-50 bg-[#070c18]/97 backdrop-blur-md flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="px-3 sm:px-5 py-3 border-b border-white/15 bg-[#0e1934] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-5 h-5 text-amber-300 shrink-0" />
          <div className="min-w-0">
            <div className="font-serif font-bold text-white text-sm sm:text-lg">Kayıtlar • Geri Sar</div>
            <div className="text-[11px] text-amber-300 truncate">{cur ? `${day.split('-').reverse().join('.')} • ${segLabel(cur.name)} parçası` : 'Kamera ve gün seçin'}</div>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Kayıtları kapat" className="p-2 rounded-xl bg-rose-500/85 hover:bg-rose-500 text-white"><X className="w-4 h-4" /></button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto p-3 sm:p-5 space-y-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <select value={ch} onChange={(e) => setCh(Number(e.target.value))} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white min-w-0 max-w-full">
              {cameras.map((c) => <option key={c.channel_num} value={c.channel_num}>{c.name}</option>)}
            </select>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
            <div className="flex items-center gap-1">
              <input inputMode="numeric" placeholder="Saat (14:30)" value={jump} onChange={(e) => setJump(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') doJump(); }} className="w-28 rounded-xl bg-black/50 border border-white/15 px-3 py-2 text-white" />
              <button type="button" onClick={doJump} className="px-3 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold">Git</button>
            </div>
          </div>

          <div className="aspect-video w-full bg-black rounded-2xl overflow-hidden border border-white/10 flex items-center justify-center">
            {cur ? (
              <video
                key={src}
                ref={videoRef}
                src={src}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain"
                onEnded={() => { if (idx < items.length - 1) setIdx(idx + 1); }}
              />
            ) : (
              <div className="text-center text-xs text-gray-300 px-6">
                {status.loading ? 'Kayıtlar yükleniyor…' : status.error || (status.rec && !status.rec.ffmpeg ? 'Kayıt kapalı: otel bilgisayarına ffmpeg kurulmalı.' : 'Bu gün için kayıt yok.')}
              </div>
            )}
          </div>

          {cur && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              <button type="button" onClick={() => setIdx(Math.max(0, idx - 1))} disabled={idx <= 0} className="px-3 py-2 rounded-xl bg-white/10 text-white disabled:opacity-40 flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> Önceki 5 dk</button>
              <button type="button" onClick={() => seek(-30)} className="px-3 py-2 rounded-xl bg-white/10 text-white flex items-center gap-1"><Rewind className="w-4 h-4" /> 30 sn</button>
              <button type="button" onClick={() => seek(30)} className="px-3 py-2 rounded-xl bg-white/10 text-white flex items-center gap-1">30 sn <FastForward className="w-4 h-4" /></button>
              <button type="button" onClick={() => setIdx(Math.min(items.length - 1, idx + 1))} disabled={idx >= items.length - 1} className="px-3 py-2 rounded-xl bg-white/10 text-white disabled:opacity-40 flex items-center gap-1">Sonraki 5 dk <ChevronRight className="w-4 h-4" /></button>
              <div className="flex items-center bg-black/40 border border-white/15 rounded-xl p-0.5">
                {[1, 2, 4, 8].map((sp) => (
                  <button key={sp} type="button" onClick={() => setSpeed(sp)} className={`px-2.5 py-1.5 rounded-lg font-bold ${speed === sp ? 'bg-amber-400 text-slate-950' : 'text-gray-300'}`}>{sp}x</button>
                ))}
              </div>
            </div>
          )}

          {hours.length > 0 && (
            <div className="space-y-2">
              {hours.map(([h, segs]) => (
                <div key={h} className="flex items-start gap-2">
                  <span className="w-10 shrink-0 text-[11px] font-mono text-amber-300 pt-1.5">{h}:00</span>
                  <div className="flex flex-wrap gap-1">
                    {segs.map((sg) => (
                      <button key={sg.name} type="button" onClick={() => setIdx(sg.i)} className={`px-2 py-1 rounded-lg text-[11px] font-mono border ${sg.i === idx ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-white/[0.06] border-white/10 text-gray-200 hover:bg-white/15'}`}>
                        {segLabel(sg.name)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {status.rec && (
            <p className="text-[11px] text-gray-400">
              Kayıt: {status.rec.ffmpeg ? `${status.rec.recording}/${status.rec.channels?.length || 8} kanal kaydediliyor` : 'kapalı'} • {status.rec.retentionHours} saat saklanır • Son 5 dakika parça tamamlanınca listede görünür.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
