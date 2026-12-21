// Kadıköy Moda Suite — go2rtc Güvenlik Kapısı (Port 1985 -> 1984)
// CAM_ACCESS_KEY olmadan cam.modasuitehotel.com adresine giren herkese 403 verir.
import http from 'http';
import net from 'net';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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

  const origin = String(req.headers.origin || '');
  const allowOrigin = /^https:\/\/([a-z0-9-]+\.)?modasuitehotel\.com$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
    ? origin
    : 'https://www.modasuitehotel.com';
  const corsHeaders = {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

  const auth = isAuthorized(req);
  if (!auth.ok) {
    res.writeHead(403, { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><body style="margin:0;background:#091020;color:#fca5a5;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center;"><div><h2>🔒 Moda Suite — Yetkisiz Erişim</h2><p style="color:#cbd5e1;">Kameraları izlemek için <b>kameralar.html</b> üzerinden Yönetici veya Yazılım ID ile giriş yapın.</p></div></body>');
    return;
  }

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: 1984,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: '127.0.0.1:1984' },
    },
    (proxyRes) => {
      // go2rtc kendi CORS başlığını (*) da gönderiyor; iki ayrı Access-Control-Allow-Origin olunca tarayıcı
      // kareyi reddediyor (Gece Bekçisi "kare alınamıyor"). go2rtc'ninkileri atıp yalnız bizimkileri gönder.
      const upstream = Object.fromEntries(Object.entries(proxyRes.headers).filter(([k]) => !/^access-control-/i.test(k)));
      const headers = { ...upstream, ...corsHeaders };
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
});
