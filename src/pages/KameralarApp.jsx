import React, { useEffect, useMemo, useState } from 'react';
import { openInApp } from '../lib/appShell';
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
  Bell,
  BellRing,
  Volume2,
  VolumeX,
  Moon,
} from 'lucide-react';
import { supabase } from '../lib/supabaseClient';

const DEFAULT_BRIDGE = 'https://cam.modasuitehotel.com';
const CAM_TOKEN_API = 'https://panel.modasuitehotel.com/api/cam-token';
const PUSH_API = 'https://panel.modasuitehotel.com/api/push-notify';

const ROLE_OPTIONS = [
  { id: 'developer', label: '💻 Yazılımcı' },
  { id: 'patron', label: '👑 Patron' },
  { id: 'reception', label: '🛎️ Resepsiyon' },
  { id: 'technical', label: '🔧 Teknik' },
  { id: 'housekeeping', label: '🧹 Kat Hiz.' },
];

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

  // --- GECE BEKÇİSİ: İNSAN TESPİTİ & ROL BAZLI ALARM (localStorage KALICI) ---
  const [guardOpen, setGuardOpen] = useState(() => localStorage.getItem('ms_guard_open') === '1');
  const [guardActive, setGuardActive] = useState(() => localStorage.getItem('ms_guard_active') === '1');
  const [guardStatus, setGuardStatus] = useState('Beklemede');
  const [guardCams, setGuardCams] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ms_guard_cams_v2') || 'null');
      return Array.isArray(saved) ? saved : [1, 2, 3, 4, 5, 6, 7, 8];
    } catch { return [1, 2, 3, 4, 5, 6, 7, 8]; }
  });
  const [guardMinScore, setGuardMinScore] = useState(() => {
    const v = Number(localStorage.getItem('ms_guard_score') || '0.35');
    return v >= 0.2 && v <= 0.8 ? v : 0.35;
  });
  const [guardRoles, setGuardRoles] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('ms_guard_roles') || 'null');
      return Array.isArray(saved) && saved.length ? saved : ['developer'];
    } catch { return ['developer']; }
  });
  const [sirenEnabled, setSirenEnabled] = useState(() => localStorage.getItem('ms_guard_siren') !== '0');
  const [sirenRinging, setSirenRinging] = useState(false);
  const [lastDetection, setLastDetection] = useState(null);
  const guardModelRef = React.useRef(null);
  const sirenTimerRef = React.useRef(null);
  const wakeLockRef = React.useRef(null);
  const lastPushAtRef = React.useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem('ms_guard_open', guardOpen ? '1' : '0');
      localStorage.setItem('ms_guard_active', guardActive ? '1' : '0');
      localStorage.setItem('ms_guard_cams_v2', JSON.stringify(guardCams));
      localStorage.setItem('ms_guard_score', String(guardMinScore));
      localStorage.setItem('ms_guard_roles', JSON.stringify(guardRoles));
      localStorage.setItem('ms_guard_siren', sirenEnabled ? '1' : '0');
    } catch {}
  }, [guardOpen, guardActive, guardCams, guardMinScore, guardRoles, sirenEnabled]);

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
      // no-cors modunda Cloudflare'in "tünel kapalı" sayfası da başarılı sayılır; uzak köprüde gerçek cevabı oku.
      const remote = cleanBase.startsWith('https://');
      const r = await fetch(`${cleanBase}/api/streams${camKey ? `?k=${encodeURIComponent(camKey)}` : ''}`, { mode: remote ? 'cors' : 'no-cors' });
      setOnlineStatus(!remote || r.ok ? 'online' : r.status === 403 && !camKey ? 'checking' : 'offline');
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
  // Tünelden (otel dışından) WebRTC doğrudan bağlantı kuramayıp siyah kalabiliyor; dışarıda yalnız tünelden akan yöntemler.
  const streamModes = /^https?:\/\/(localhost|127\.|192\.168\.|10\.)/i.test(cleanBase) ? 'webrtc,mse,hls' : 'mse,hls,mjpeg';
  const getStreamUrl = (ch) => `${cleanBase}/stream.html?src=cam${ch}&mode=${streamModes}${kSuffix}`;
  const getSnapshotUrl = (ch) => `${cleanBase}/api/frame.jpeg?src=cam${ch}&t=${snapTick}_${nonce}${kSuffix}`;

  const downloadSnapshot = (cam) => {
    const a = document.createElement('a');
    a.href = `${cleanBase}/api/frame.jpeg?src=cam${cam.channel_num}&t=${Date.now()}${kSuffix}`;
    a.download = `modasuite-cam${cam.channel_num}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`;
    a.target = '_blank';
    a.click();
  };

  const stopSiren = () => {
    if (sirenTimerRef.current) {
      clearInterval(sirenTimerRef.current);
      sirenTimerRef.current = null;
    }
    setSirenRinging(false);
  };

  // Tarayıcılar sesi ancak bir dokunuştan sonra açar: tek ses bağlamı, ilk dokunuşta kilidi açılır.
  const audioCtxRef = React.useRef(null);
  const getAudioCtx = () => {
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
    }
    return audioCtxRef.current;
  };
  useEffect(() => {
    const unlock = () => { const c = getAudioCtx(); if (c?.state === 'suspended') c.resume().catch(() => {}); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);

  const triggerSiren = () => {
    if (!sirenEnabled) return;
    setSirenRinging(true);
    const playTone = () => {
      try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + 0.35);
        gain.gain.setValueAtTime(0.28, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.46);
      } catch {}
    };
    playTone();
    if (!sirenTimerRef.current) {
      sirenTimerRef.current = setInterval(playTone, 650);
    }
  };

  // Seçilen kameralar + hassasiyet otel PC'sindeki 7/24 bekçiye de gider (WhatsApp fotoğraflı alarm onu dinler).
  const [guardSync, setGuardSync] = useState('');
  useEffect(() => {
    if (!isAuthorized) return undefined;
    const t = setTimeout(async () => {
      try {
        const headers = { 'Content-Type': 'application/json' };
        if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        const r = await fetch(PUSH_API, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'guard_settings',
            staff_code: staffSession?.staff_code || staffForm.code,
            pin_code: sessionStorage.getItem('ms_staff_pin') || staffForm.pin || '',
            cams: guardActive ? guardCams : [],
            score: guardMinScore,
            active: guardActive,
          }),
        });
        setGuardSync(r.ok ? 'PC bekçisine kaydedildi' : 'PC bekçisine kaydedilemedi (yetki)');
      } catch {
        setGuardSync('PC bekçisine kaydedilemedi (bağlantı)');
      }
    }, 800);
    return () => clearTimeout(t);
  }, [guardCams.join(','), guardMinScore, guardActive, isAuthorized]);

  const sendGuardPush = async (camName, score) => {
    const now = Date.now();
    if (now - lastPushAtRef.current < 30000) return;
    lastPushAtRef.current = now;
    if (!guardRoles.length) return;
    try {
      const savedPin = sessionStorage.getItem('ms_staff_pin') || staffForm.pin || '';
      const headers = { 'Content-Type': 'application/json' };
      if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
      await fetch(PUSH_API, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'send',
          staff_code: staffSession?.staff_code || staffForm.code,
          pin_code: savedPin,
          targetRoles: guardRoles,
          title: `🚨 İnsan Tespiti — ${camName}`,
          body: `Güven: %${Math.round(score * 100)} • Saat: ${new Date().toLocaleTimeString('tr-TR')}`,
          url: '/kameralar.html',
          tag: `cam-guard-${Date.now()}`,
        }),
      });
    } catch {}
  };

  useEffect(() => {
    if (!guardActive) {
      stopSiren();
      if (wakeLockRef.current) {
        wakeLockRef.current.release?.().catch(() => {});
        wakeLockRef.current = null;
      }
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        if (navigator.wakeLock?.request) {
          wakeLockRef.current = await navigator.wakeLock.request('screen').catch(() => null);
        }
        if (!guardModelRef.current) {
          setGuardStatus('Yüksek doğruluklu yapay zekâ modeli yükleniyor...');
          await import('@tensorflow/tfjs');
          const coco = await import('@tensorflow-models/coco-ssd');
          guardModelRef.current = await coco.load({ base: 'mobilenet_v2' });
        }
        if (cancelled) return;
        setGuardStatus(`Aktif (${guardCams.length} kamera paralel taranıyor • Eşik %${Math.round(guardMinScore * 100)})`);
        while (!cancelled) {
          const results = await Promise.all(
            guardCams.map(async (ch) => {
              const camObj = cameras.find((c) => c.channel_num === ch);
              const camName = camObj?.name || `Kamera ${ch}`;
              const snapUrl = `${cleanBase}/api/frame.jpeg?src=cam${ch}&t=${Date.now()}${kSuffix}`;
              try {
                const img = await new Promise((resolve, reject) => {
                  const el = new Image();
                  el.crossOrigin = 'anonymous';
                  el.onload = () => resolve(el);
                  el.onerror = reject;
                  el.src = snapUrl;
                });
                if (cancelled) return null;
                const preds = await guardModelRef.current.detect(img, 10, guardMinScore);
                const people = preds.filter((p) => p.class === 'person' && p.score >= guardMinScore);
                if (people.length > 0) {
                  const best = people.sort((a, b) => b.score - a.score)[0];
                  return { ch, camName, score: best.score, snapUrl };
                }
              } catch {
                return { ch, failed: true };
              }
              return null;
            })
          );
          if (cancelled) break;
          const failedCams = results.filter((r) => r?.failed).map((r) => r.ch);
          setGuardStatus(
            failedCams.length === guardCams.length
              ? `Hata: kamera karesi alınamıyor (köprüde ffmpeg yok / HTTP 500). Kameralar: ${failedCams.join(', ')}`
              : failedCams.length
              ? `Aktif • ${guardCams.length - failedCams.length}/${guardCams.length} kamera taranıyor (kare alınamayan: ${failedCams.join(', ')})`
              : `Aktif (${guardCams.length} kamera paralel taranıyor • Eşik %${Math.round(guardMinScore * 100)})`
          );
          const hit = results.filter((r) => r && !r.failed).sort((a, b) => b.score - a.score)[0];
          if (hit) {
            setLastDetection({
              cam: hit.ch,
              camName: hit.camName,
              score: hit.score,
              time: new Date().toLocaleTimeString('tr-TR'),
              img: hit.snapUrl,
            });
            triggerSiren();
            void sendGuardPush(hit.camName, hit.score);
          }
          // Her kare go2rtc'de ffmpeg çalıştırır; 8 kamera için 3 sn aralık otel PC'sini yormaz.
          await new Promise((r) => setTimeout(r, 3000));
        }
      } catch (err) {
        if (!cancelled) setGuardStatus(`Hata: ${err?.message || 'Model yüklenemedi'}`);
      }
    })();
    return () => {
      cancelled = true;
      stopSiren();
    };
  }, [guardActive, guardCams.join(','), guardRoles.join(','), guardMinScore, cleanBase, camKey]);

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
            <img src="./assets/glass-emblem-logo.jpg" alt="Kadıköy Moda Suite" className="w-12 h-12 rounded-full border-2 border-amber-400/70 object-cover" />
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
            <a href="./yonetim.html" onClick={(e) => openInApp(e, './yonetim.html', 'Yönetim')} className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-gray-100 text-xs font-bold flex items-center gap-1.5 transition">
              <ArrowLeft className="w-4 h-4 text-amber-300" />
              <span className="hidden sm:inline">PMS</span>
            </a>
            <img src="./assets/glass-emblem-logo.jpg" alt="Moda Suite" className="w-10 h-10 rounded-full object-cover border-2 border-amber-400/70 shadow-lg shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-base sm:text-xl font-bold text-white">Kadıköy Moda Suite • Kameralar</h1>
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

            <button type="button" onClick={() => setGuardOpen((v) => !v)} className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 transition ${guardActive ? 'bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse' : 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/30'}`}>
              <Moon className="w-3.5 h-3.5" />
              <span>{guardActive ? 'Bekçi Aktif' : 'Gece Bekçisi'}</span>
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
        {onlineStatus === 'offline' && (
          <div role="alert" className="rounded-2xl bg-rose-500/20 border border-rose-400/50 p-3.5 text-sm text-rose-100">
            <strong>Otel bilgisayarındaki kamera köprüsüne ulaşılamıyor.</strong> Bilgisayar açık ve internete bağlı mı bakın. Açıksa kamera köprüsünü yeniden başlatın, sonra Yenile’ye basın.
          </div>
        )}
        {(guardOpen || guardActive || sirenRinging) && (
          <div className={`rounded-3xl border p-4 sm:p-5 space-y-3 shadow-2xl ${sirenRinging ? 'bg-rose-950/85 border-rose-400 animate-pulse' : 'bg-[#101c38]/90 border-indigo-400/35'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                  <BellRing className="w-4 h-4" />
                  <span>🌙 Gece Bekçisi — Yapay Zekâ İnsan Tespiti &amp; Rol Bazlı Alarm</span>
                </div>
                <div className="text-[11px] text-stone-300 mt-0.5">Durum: <strong className="text-white">{guardStatus}</strong> • Ekran uyanık tutulur (WakeLock)</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {sirenRinging && (
                  <button type="button" onClick={stopSiren} className="px-3.5 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-extrabold text-xs shadow">
                    🔕 Alarmı Sustur
                  </button>
                )}
                <button type="button" onClick={() => setSirenEnabled((v) => !v)} className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs font-bold flex items-center gap-1">
                  {sirenEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-300" /> : <VolumeX className="w-3.5 h-3.5 text-stone-400" />}
                  <span>{sirenEnabled ? 'Siren Açık' : 'Sessiz'}</span>
                </button>
                <button type="button" onClick={() => setGuardMinScore((s) => (s === 0.35 ? 0.25 : s === 0.25 ? 0.5 : 0.35))} className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs font-bold text-amber-200">
                  🎚️ Hassasiyet: %{Math.round(guardMinScore * 100)}
                </button>
                {guardSync && <span className="text-[11px] text-stone-400">{guardSync}</span>}
                <button type="button" onClick={() => { triggerSiren(); void sendGuardPush('Test Kamerası', 0.99); }} className="px-3 py-1.5 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 text-xs font-bold">
                  🧪 Test Alarm
                </button>
                <button type="button" onClick={() => setGuardActive((v) => !v)} className={`px-4 py-1.5 rounded-xl font-extrabold text-xs ${guardActive ? 'bg-rose-500 text-white' : 'bg-emerald-500 text-slate-950'}`}>
                  {guardActive ? '⏹️ Durdur' : '▶️ Nöbeti Başlat'}
                </button>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-black/25 border border-white/10 p-3 space-y-2">
                <div className="font-bold text-stone-200">🎯 Bildirim Gidecek Departman / Roller</div>
                <div className="flex flex-wrap gap-1.5">
                  {ROLE_OPTIONS.map((r) => {
                    const active = guardRoles.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setGuardRoles((prev) => active ? prev.filter((x) => x !== r.id) : [...prev, r.id])}
                        className={`px-2.5 py-1 rounded-lg border font-bold transition ${active ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 text-stone-400'}`}
                      >
                        {active ? '✓ ' : ''}{r.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl bg-black/25 border border-white/10 p-3 space-y-2">
                <div className="font-bold text-stone-200">📹 Taranacak Kameralar</div>
                <div className="flex flex-wrap gap-1.5">
                  {cameras.map((c) => {
                    const active = guardCams.includes(c.channel_num);
                    return (
                      <button
                        key={c.channel_num}
                        type="button"
                        onClick={() => setGuardCams((prev) => active ? prev.filter((x) => x !== c.channel_num) : [...prev, c.channel_num])}
                        className={`px-2.5 py-1 rounded-lg border font-bold transition ${active ? 'bg-amber-400/25 border-amber-400 text-amber-200' : 'bg-white/5 border-white/10 text-stone-400'}`}
                      >
                        Cam {c.channel_num}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {lastDetection && (
              <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 p-3 flex flex-wrap items-center gap-3">
                <img src={lastDetection.img} alt={lastDetection.camName} className="w-28 h-16 rounded-xl object-cover border border-rose-400/50" />
                <div className="text-xs">
                  <div className="font-extrabold text-rose-200">🚨 Son İnsan Tespiti: {lastDetection.camName}</div>
                  <div className="text-stone-200">Saat: {lastDetection.time} • Güven: %{Math.round(lastDetection.score * 100)}</div>
                </div>
              </div>
            )}
          </div>
        )}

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
              <button type="button" onClick={() => downloadSnapshot(focusedCam)} className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1"><Download className="w-3.5 h-3.5" /> Fotoğraf</button>
              <button type="button" onClick={() => setFocusedCam(null)} className="p-2 rounded-xl bg-rose-500/85 hover:bg-rose-500 text-white"><Minimize2 className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="flex-1 bg-black flex items-center justify-center p-2">
            <iframe key={`fs-${focusedCam.channel_num}-${nonce}-${cleanBase}-${kSuffix}`} title={focusedCam.name} src={getStreamUrl(focusedCam.channel_num)} className="w-full h-full border-0 rounded-2xl" allow="autoplay; fullscreen" />
          </div>
        </div>
      )}

    </div>
  );
}
