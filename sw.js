// Service worker: aplikacija in zadnje cene delujejo tudi brez povezave.
const V = 'dizel-v4';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon-64.png', 'logo-bk.png', 'vendor/leaflet.js', 'vendor/leaflet.css'];

self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'dizel-data' && k !== 'dizel-tiles').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim(name, max) { const c = await caches.open(name), ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); }

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'raw.githubusercontent.com') {            // cene: najprej omrežje, sicer zadnja shranjena
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open('dizel-data').then(c => c.put(u.href, cp)); } return r; })
      .catch(() => caches.match(u.href, {cacheName: 'dizel-data'}).then(r => r || Response.error())));
  } else if (u.hostname.endsWith('tile.openstreetmap.org')) {  // ploščice: iz predpomnilnika, če so
    e.respondWith(caches.match(e.request, {cacheName: 'dizel-tiles'}).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok || r.type === 'opaque') { const cp = r.clone(); caches.open('dizel-tiles').then(c => c.put(e.request, cp)).then(() => trim('dizel-tiles', 400)); }
      return r;
    })));
  } else if (u.origin === location.origin) {                  // aplikacija: iz predpomnilnika, v ozadju osveži
    e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(hit => {
      const net = fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window'}).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./')));
});
