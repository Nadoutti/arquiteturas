// Service worker: deixa o app instalável e abre a interface mesmo se o servidor
// demorar. Rede primeiro; a API nunca é guardada.
const CACHE = 'arquiteturas-v1';
const ASSETS = [
  '/', '/style.css', '/icon.svg', '/manifest.webmanifest', '/vendor/elkjs/elk.bundled.js',
  '/js/api.js', '/js/app.js', '/js/editor.js', '/js/help.js', '/js/home.js', '/js/import.js', '/js/keys.js',
  '/js/layout.js', '/js/line.js', '/js/mermaid.js', '/js/model.js', '/js/nav.js', '/js/render.js', '/js/store.js',
  '/js/theme.js', '/js/ui.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return res;
  }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
