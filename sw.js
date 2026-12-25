// Offline support: network first, fall back to the saved copy.
const C = 'embervale-v64';
const FILES = ['./', 'index.html', 'js/game.js', 'js/data60.js', 'js/data_c6.js', 'js/data_c7.js', 'js/data_enc.js', 'js/data_promo2.js', 'js/colosseum.js', 'js/mechai.js', 'js/companions.js', 'js/legends.js', 'js/raid.js', 'js/ui.js', 'js/icons.js', 'js/data.js', 'js/items.js', 'js/models.js', 'js/hero_face.js', 'js/monsters.js', 'js/world.js', 'js/net.js', 'js/auth.js', 'js/mapui.js', 'js/style.js', 'js/sway.js', 'js/face_shader.js', 'js/assets.js', 'js/diag.js', 'diag.html', 'gallery.html', 'admin.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== C).map((x) => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  const cacheable = u.origin === location.origin || u.hostname === 'cdn.jsdelivr.net';
  if (!cacheable) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
