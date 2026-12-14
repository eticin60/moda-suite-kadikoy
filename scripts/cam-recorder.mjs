// Kamera kayıt (geri sarma) modülü — cam-auth-proxy.mjs içinden çalışır.
// go2rtc'nin RTSP çıkışından (127.0.0.1:8554/camN) her kamerayı 5 dakikalık MP4 parçalarına yazar,
// REC_RETENTION_HOURS (varsayılan 48) saatten eski parçaları siler, disk %92 dolarsa en eskileri siler.
// Kamera uygulaması /rec/list ve /rec/file uçlarıyla bu parçaları listeler ve oynatır.
import fs from 'fs';
import path from 'path';
import { spawn, spawnSync } from 'child_process';

const SEGMENT_SEC = 300;

function readEnvLocal(root, key) {
  if (process.env[key]) return String(process.env[key]).trim();
  const p = path.join(root, '.env.local');
  if (!fs.existsSync(p)) return '';
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`));
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

function findFfmpeg(root) {
  const local = [path.join(root, 'scripts', 'ffmpeg.exe'), path.join(root, 'scripts', 'ffmpeg', 'bin', 'ffmpeg.exe')];
  for (const p of local) if (fs.existsSync(p)) return p;
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' });
  const first = (r.stdout || '').split(/\r?\n/).find(Boolean);
  return first ? first.trim() : '';
}

export function createRecorder(root) {
  const enabled = readEnvLocal(root, 'REC_ENABLED') !== '0';
  const recDir = readEnvLocal(root, 'REC_DIR') || path.join(root, 'recordings');
  const retentionH = Math.max(1, Number(readEnvLocal(root, 'REC_RETENTION_HOURS') || 48));
  const channels = (readEnvLocal(root, 'REC_CHANNELS') || '1,2,3,4,5,6,7,8')
    .split(',').map((s) => Number(s.trim())).filter((n) => n >= 1 && n <= 32);
  const ffmpeg = enabled ? findFfmpeg(root) : '';
  const procs = new Map();

  const camDir = (ch) => path.join(recDir, `cam${ch}`);

  function startCam(ch) {
    fs.mkdirSync(camDir(ch), { recursive: true });
    const args = [
      '-hide_banner', '-loglevel', 'error',
      '-rtsp_transport', 'tcp', '-i', `rtsp://127.0.0.1:8554/cam${ch}`,
      '-map', '0:v:0', '-c', 'copy',
      '-f', 'segment', '-segment_time', String(SEGMENT_SEC), '-segment_atclocktime', '1',
      '-reset_timestamps', '1', '-strftime', '1',
      '-segment_format_options', 'movflags=+faststart',
      path.join(camDir(ch), '%Y%m%d-%H%M%S.mp4'),
    ];
    const p = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    p.stderr.on('data', () => {});
    p.on('exit', () => {
      procs.delete(ch);
      setTimeout(() => startCam(ch), 15000); // go2rtc/NVR kopunca 15 sn sonra yeniden dene
    });
    procs.set(ch, p);
  }

  function cleanup() {
    const cutoff = Date.now() - retentionH * 3600 * 1000;
    let all = [];
    for (const ch of channels) {
      const d = camDir(ch);
      if (!fs.existsSync(d)) continue;
      for (const f of fs.readdirSync(d)) {
        if (!f.endsWith('.mp4')) continue;
        const full = path.join(d, f);
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs < cutoff) fs.unlinkSync(full);
          else all.push({ full, t: st.mtimeMs });
        } catch {}
      }
    }
    try {
      const s = fs.statfsSync ? fs.statfsSync(recDir) : null;
      if (s) {
        let usedPct = 1 - s.bavail / s.blocks;
        all.sort((a, b) => a.t - b.t);
        while (usedPct > 0.92 && all.length > channels.length * 2) {
          const x = all.shift();
          try { const sz = fs.statSync(x.full).size; fs.unlinkSync(x.full); usedPct -= sz / (s.blocks * s.bsize); } catch {}
        }
      }
    } catch {}
  }

  function start() {
    if (!enabled) { console.log('⏸  Kamera kaydı kapalı (REC_ENABLED=0).'); return; }
    if (!ffmpeg) { console.log('⚠️  ffmpeg bulunamadı: geri sarma kaydı başlatılmadı. (winget install Gyan.FFmpeg)'); return; }
    fs.mkdirSync(recDir, { recursive: true });
    setTimeout(() => channels.forEach(startCam), 8000); // go2rtc açılsın
    cleanup();
    setInterval(cleanup, 10 * 60 * 1000);
    console.log(`⏺  Kamera kaydı: ${channels.length} kanal, ${retentionH} saat saklama → ${recDir}`);
  }

  // Parça adı: YYYYMMDD-HHMMSS.mp4 (yerel saat)
  function list(ch, day) {
    const d = camDir(ch);
    if (!fs.existsSync(d)) return [];
    const now = Date.now();
    return fs.readdirSync(d)
      .filter((f) => /^\d{8}-\d{6}\.mp4$/.test(f) && (!day || f.startsWith(day)))
      .sort()
      .map((f) => {
        let size = 0; let mtime = 0;
        try { const st = fs.statSync(path.join(d, f)); size = st.size; mtime = st.mtimeMs; } catch {}
        // Son 20 sn içinde yazılan parça hâlâ kaydediliyor: oynatılamaz
        return { name: f, size, recording: now - mtime < 20000 };
      })
      .filter((x) => x.size > 50 * 1024);
  }

  function serveFile(req, res, ch, name) {
    if (!/^\d{8}-\d{6}\.mp4$/.test(name)) { res.writeHead(400); res.end(); return; }
    const full = path.join(camDir(ch), name);
    if (!fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(full).size;
    const range = String(req.headers.range || '').match(/bytes=(\d*)-(\d*)/);
    const base = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=600' };
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
      res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(full, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { ...base, 'Content-Length': size });
      fs.createReadStream(full).pipe(res);
    }
  }

  return {
    start,
    status: () => ({ enabled, ffmpeg: Boolean(ffmpeg), recording: procs.size, channels, retentionHours: retentionH }),
    list,
    serveFile,
  };
}
