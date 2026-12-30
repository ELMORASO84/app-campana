// La versión la cambia tools/version.mjs: al cambiar este archivo, el navegador instala la nueva.
const VERSION = '1.13.0';
const CACHE = `campana-${VERSION}`;
const FILES = [
  './',
  'manifest.json',
  'css/app.css',
  'js/app.js',
  'js/ear.js',
  'js/echo.js',
  'js/engine.js',
  'js/files.js',
  'js/follow.js',
  'js/grid.js',
  'js/judge.js',
  'js/lessons.js',
  'js/listen.js',
  'js/listen-worker.js',
  'js/live.js',
  'js/live-ear.js',
  'js/patterns.js',
  'js/perform.js',
  'js/adorno.js',
  'js/tabs.js',
  'js/phrase.js',
  'js/recorder.js',
  'js/songs.js',
  'js/synth.js',
  'js/timeline.js',
  'js/updates.js',
  'js/version.js',
  'js/video.js',
  'fonts/bowlby-one.woff2',
  'fonts/figtree.woff2',
  'audio/uno.wav',
  'audio/cinco.wav',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' evita guardar copias viejas del caché HTTP de GitHub Pages.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'ACTUALIZAR') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('campana-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // version.json siempre va a la red: es lo que dice si hay algo nuevo.
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope) || url.pathname.endsWith('/version.json')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true });
    return hit ?? fetch(request);
  })());
});
