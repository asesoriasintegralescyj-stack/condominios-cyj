/* Service worker mínimo para PWA OT Móvil (scope /movil) */
const CACHE = 'ot-movil-v3';
const SHELL = ['/movil', '/manifest-movil.webmanifest', '/logo.png'];
const NAV_TIMEOUT_MS = 8000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // No usar addAll: si un recurso falla, la instalación completa se rechaza.
      // Agregamos uno a uno y solo respuestas OK.
      .then((cache) => Promise.allSettled(SHELL.map((url) =>
        fetch(url, { cache: 'reload' })
          .then((res) => (res && res.ok ? cache.put(url, res) : null))
          .catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Nunca cachear llamadas API (la sincronización debe ir al servidor)
  if (url.pathname.startsWith('/api/')) return;

  // Navegación: red primero (con timeout), respaldo en caché
  if (req.mode === 'navigate') {
    event.respondWith(new Promise((resolve) => {
      let settled = false;
      const fromCache = () => caches.match('/movil').then((cached) => {
        if (cached && !settled) { settled = true; resolve(cached); }
      });
      const timer = setTimeout(fromCache, NAV_TIMEOUT_MS);
      fetch(req)
        .then((res) => {
          clearTimeout(timer);
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/movil', copy)).catch(() => {});
          }
          if (!settled) { settled = true; resolve(res); }
        })
        .catch(() => { clearTimeout(timer); fromCache(); });
    }));
    return;
  }

  // Estáticos: caché primero; solo guardar respuestas OK
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
