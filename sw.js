/* Favoris — service worker : l'appli et les icônes des sites restent disponibles hors ligne.
 * Fichiers de l'appli : servis depuis le cache, mis à jour en arrière-plan (visible au rechargement suivant).
 * Icônes des sites : mises en cache seulement quand la page confirme qu'elles s'affichent. */

const VERSION = '12';
const SHELL = `favoris-shell-${VERSION}`;
const ICONS = 'favoris-icons';
const FILES = [
  './',
  './index.html',
  './app.js',
  './sync-core.js',
  './styles.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];
const SHELL_URLS = new Set(FILES.map((f) => new URL(f, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('favoris-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    // Seulement les fichiers de l'appli : toute autre requête (données, API…) va au réseau, sans cache.
    if (req.mode === 'navigate' || SHELL_URLS.has(url.origin + url.pathname)) event.respondWith(fromShell(event, req));
    return;
  }
  if (req.destination === 'image') {
    event.respondWith(
      caches.open(ICONS)
        .then((cache) => cache.match(req.url))
        .then((hit) => hit || fetch(req)),
    );
  }
});

async function fromShell(event, req) {
  const cache = await caches.open(SHELL);
  const key = req.mode === 'navigate' ? './index.html' : req;
  const cached = await cache.match(key, { ignoreSearch: true });
  const update = fetch(req, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    });
  if (cached) {
    event.waitUntil(update.catch(() => {}));
    return cached;
  }
  return update;
}

self.addEventListener('message', (event) => {
  const { type, url } = event.data || {};
  if (type !== 'cache-icon' || typeof url !== 'string' || !/^https?:/.test(url)) return;
  event.waitUntil(
    caches.open(ICONS).then(async (cache) => {
      if (await cache.match(url)) return;
      const res = await fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      await cache.put(url, res);
    }).catch(() => {}),
  );
});
