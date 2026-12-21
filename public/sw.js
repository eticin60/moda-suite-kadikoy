const CACHE_NAME = 'moda-suite-v7';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

// Arka planda / sayfa kapalıyken gelen Web Push bildirimleri (Yönetici & Yazılımcı)
self.addEventListener('push', (event) => {
  let data = { title: 'Moda Suite PMS', body: 'Yeni otel hareketi var.', url: '/yonetim.html', tag: 'modasuite-push' };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    try { data.body = event.data.text(); } catch {}
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/app-icon-192.png?v=7',
      badge: '/badge-96.png?v=5',
      tag: data.tag || `ms-${Date.now()}`,
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: data.url || '/yonetim.html' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/yonetim.html';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes('yonetim') && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    })
  );
});
