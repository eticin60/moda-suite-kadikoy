// Kadıköy Moda Suite — go2rtc Güvenlik Kapısı (Port 1985 -> 1984)
// CAM_ACCESS_KEY olmadan cam.modasuitehotel.com adresine giren herkese 403 verir.
import http from 'http';
import net from 'net';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRecorder } from './cam-recorder.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadCamKey() {
  if (process.env.CAM_ACCESS_KEY) return process.env.CAM_ACCESS_KEY.trim();
  const envPath = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return '';
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*CAM_ACCESS_KEY\s*=\s*(.+)$/);
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return '';
}

const CAM_KEY = loadCamKey();
if (!CAM_KEY) {
  console.error('❌ .env.local içinde CAM_ACCESS_KEY bulunamadı!');
  process.exit(1);
}

const COOKIE_NAME = 'ms_cam_auth';
const recorder = createRecorder(ROOT);
const ALLOWED_ORIGINS = new Set(['https://www.modasuitehotel.com', 'https://modasuitehotel.com', 'https://moda-suite-kadikoy.vercel.app', 'http://localhost:5173']);

function corsHeaders(req) {
  const o = String(req.headers.origin || '');
  return ALLOWED_ORIGINS.has(o) ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length', Vary: 'Origin' } : {};
}

// Geri sarma kayıtları: /rec/status, /rec/list?cam=N&day=YYYYMMDD, /rec/file/N/YYYYMMDD-HHMMSS.mp4
function handleRec(req, res) {
  const u = new URL(req.url || '/', 'http://127.0.0.1:1985');
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, OPTIONS' }); res.end(); return; }
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
  if (u.pathname === '/rec/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(recorder.status()));
    return;
  }
  if (u.pathname === '/rec/list') {
    const ch = Number(u.searchParams.get('cam'));
    const day = String(u.searchParams.get('day') || '').replace(/\D/g, '').slice(0, 8);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, items: ch ? recorder.list(ch, day) : [] }));
    return;
  }
  const m = u.pathname.match(/^\/rec\/file\/(\d{1,2})\/(\d{8}-\d{6}\.mp4)$/);
  if (m) { recorder.serveFile(req, res, Number(m[1]), m[2]); return; }
  res.writeHead(404); res.end();
}

function isAuthorized(req) {
  const urlObj = new URL(req.url || '/', 'http://127.0.0.1:1985');
  const qKey = urlObj.searchParams.get('k') || '';
  if (qKey === CAM_KEY) return { ok: true, setCookie: true };
  const cookieHeader = String(req.headers.cookie || '');
  const hasCookie = cookieHeader.split(';').some((p) => p.trim() === `${COOKIE_NAME}=${CAM_KEY}`);
  return { ok: hasCookie, setCookie: false };
}

process.on('uncaughtException', (err) => {
  console.error('Proxy hata (devam ediyor):', err?.message || err);
});

const server = http.createServer((req, res) => {
  req.on('error', () => {});
  res.on('error', () => {});

  const isRec = String(req.url || '').startsWith('/rec/');
  if (isRec && req.method === 'OPTIONS') { handleRec(req, res); return; }
  const auth = isAuthorized(req);
  if (!auth.ok) {
    if (isRec) { res.writeHead(403, corsHeaders(req)); res.end(); return; }
    res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><body style="margin:0;background:#091020;color:#fca5a5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;"><div><h2>🔒 Kadıköy Moda Suite — Yetkisiz Erişim</h2><p style="color:#cbd5e1;">Kameraları izlemek için <b>kameralar.html</b> üzerinden Yönetici veya Yazılım ID ile giriş yapın.</p></div></body>');
    return;
  }

  if (isRec) { handleRec(req, res); return; }

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: 1984,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: '127.0.0.1:1984' },
    },
    (proxyRes) => {
      const headers = { ...proxyRes.headers };
      if (auth.setCookie) {
        const cookieVal = `${COOKIE_NAME}=${CAM_KEY}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=43200`;
        headers['set-cookie'] = headers['set-cookie']
          ? [...(Array.isArray(headers['set-cookie']) ? headers['set-cookie'] : [headers['set-cookie']]), cookieVal]
          : [cookieVal];
      }
      res.writeHead(proxyRes.statusCode || 200, headers);
      proxyRes.pipe(res, { end: true });
    }
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    if (!res.writableEnded) res.end('go2rtc baglantisi bekleniyor...');
  });
  req.pipe(proxyReq, { end: true });
});

server.on('clientError', (_err, socket) => {
  if (socket && !socket.destroyed) socket.destroy();
});

// WebSocket (MSE / WebRTC) upgrade koruması
server.on('upgrade', (req, socket, head) => {
  let upstream = null;
  socket.on('error', () => {
    if (upstream && !upstream.destroyed) upstream.destroy();
  });
  socket.on('close', () => {
    if (upstream && !upstream.destroyed) upstream.destroy();
  });

  const auth = isAuthorized(req);
  if (!auth.ok) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  upstream = net.connect(1984, '127.0.0.1', () => {
    const reqHeaders = Object.entries(req.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n');
    upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${reqHeaders}\r\n\r\n`);
    if (head && head.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on('error', () => {
    if (!socket.destroyed) socket.destroy();
  });
  upstream.on('close', () => {
    if (!socket.destroyed) socket.destroy();
  });
});

server.listen(1985, '127.0.0.1', () => {
  console.log('🔒 Kamera Güvenlik Kapısı aktif: 127.0.0.1:1985 -> go2rtc (1984)');
  recorder.start();
});
