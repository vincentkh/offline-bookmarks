/* Favoris — service worker : l'appli et les icônes des sites restent disponibles hors ligne.
 * Fichiers de l'appli : servis depuis le cache, mis à jour en arrière-plan (visible au rechargement suivant).
 * Icônes des sites : mises en cache seulement quand la page confirme qu'elles s'affichent.
 * Rappels des événements : montrés à la demande de l'appli, ou quand le dépôt de synchro envoie une
 * notification vide (« push ») le matin d'un rappel, appli fermée. */

const VERSION = '23';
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
  if (type === 'remind') { event.waitUntil(remind(false)); return; }
  if (type === 'version') { event.ports[0]?.postMessage({ version: VERSION }); return; }
  if (type === 'test-notification') {
    event.waitUntil(self.registration.showNotification('Favoris', { body: 'Les notifications s’affichent bien sur cet appareil.', tag: 'favoris-essai', icon: ICON }));
    return;
  }
  if (type !== 'cache-icon' || typeof url !== 'string' || !/^https?:/.test(url)) return;
  event.waitUntil(
    caches.open(ICONS).then(async (cache) => {
      if (await cache.match(url)) return;
      const res = await fetch(url, { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
      await cache.put(url, res);
    }).catch(() => {}),
  );
});

/* ---------- Rappels des événements ----------
 * L'appli range dans IndexedDB (base « favoris », clé « reminders ») ses événements à venir, le dépôt
 * de synchro et l'adresse de l'API ; sous « sync-secrets », la clé d'accès GitHub et la clé de
 * chiffrement. Réveillé par un « push » appli fermée, le service worker relit aussi le fichier
 * synchronisé : un événement ajouté sur un autre appareil est rappelé même si l'appli n'a pas été
 * rouverte ici depuis. « notified » : les rappels déjà montrés (une fois chacun). */

const ICON = 'icons/icon-192.png';
const DAY_MS = 24 * 60 * 60 * 1000;

function kv(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('favoris', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

const pad2 = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayOf(d); };
const longDay = (s) => parseDay(s).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const b64 = (s) => Uint8Array.from(atob(String(s).replace(/\s+/g, '')), (c) => c.charCodeAt(0));

/** Les événements à venir des pages synchronisées, d'après le fichier sur GitHub (au mieux). */
async function syncedEvents(repo, api) {
  const secrets = await kv('readonly', (s) => s.get('sync-secrets'));
  if (!repo || !secrets?.token || !secrets?.key) return [];
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${secrets.token}` };
  const get = async (path) => {
    const res = await fetch(`${api}/repos/${repo}${path}`, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return res.json();
  };
  const file = await get('/contents/favoris-sync.json');
  const content = file.content || (file.size > 0 ? (await get(`/git/blobs/${file.sha}`)).content : '');
  const envelope = JSON.parse(new TextDecoder().decode(b64(content)));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(envelope.iv) }, secrets.key, b64(envelope.data));
  const doc = JSON.parse(new TextDecoder().decode(plain));
  return (doc.pages || []).flatMap((p) => p.columns.flat())
    .flatMap((c) => (c.kind === 'events' && Array.isArray(c.events) ? c.events : []))
    .filter((e) => !e.archivedAt && typeof e.date === 'string');
}

/** Montre les rappels dus aujourd'hui. `all` (réveil par un push) : tous, même déjà montrés, et un
 * message s'il n'y en a aucun (un push doit toujours afficher quelque chose). */
async function remind(all) {
  const data = (await kv('readonly', (s) => s.get('reminders')).catch(() => null)) || {};
  const events = new Map((data.events || []).map((e) => [e.id, e]));
  if (all) {
    try {
      for (const e of await syncedEvents(data.repo, data.api || 'https://api.github.com')) if (!events.has(e.id)) events.set(e.id, e);
    } catch { /* hors ligne, ou synchro à reconnecter : la copie locale suffit */ }
  }
  const today = dayOf(new Date());
  const tomorrow = addDays(today, 1);
  const due = [];
  for (const ev of events.values()) {
    const what = ev.text || 'événement';
    const body = ev.end ? `Du ${longDay(ev.date)} au ${longDay(ev.end)}` : longDay(ev.date).replace(/^./, (c) => c.toUpperCase());
    if (ev.date === tomorrow) due.push({ key: `${ev.id}:veille:${ev.date}`, title: `Demain : ${what}`, body });
    else if (ev.date === today) due.push({ key: `${ev.id}:jour:${ev.date}`, title: `Aujourd’hui : ${what}`, body });
  }
  const seen = (await kv('readonly', (s) => s.get('notified')).catch(() => null)) || {};
  const show = all ? due : due.filter((r) => !seen[r.key]);
  for (const r of show) {
    await self.registration.showNotification(r.title, { body: r.body, tag: r.key, icon: ICON, data: { url: self.registration.scope } });
  }
  if (all && !due.length) {
    await self.registration.showNotification('Favoris', { body: 'Rappels actifs sur cet appareil : rien de prévu aujourd’hui ni demain.', tag: 'favoris-rappels', icon: ICON });
  }
  if (!due.length) return;
  const now = Date.now();
  for (const r of due) seen[r.key] = now;
  for (const [k, t] of Object.entries(seen)) if (now - t > 30 * DAY_MS) delete seen[k];
  await kv('readwrite', (s) => s.put(seen, 'notified')).catch(() => {});
}

// Chaque réveil est noté, avec son erreur éventuelle : l'appli l'affiche dans Rappels…, pour savoir
// si les envois de la tâche GitHub arrivent bien jusqu'ici.
self.addEventListener('push', (event) => {
  const note = (error) => kv('readwrite', (s) => s.put({ at: Date.now(), ...(error ? { error } : {}) }, 'lastPush')).catch(() => {});
  event.waitUntil(note().then(() => remind(true)).catch((err) => note(String(err?.message || err))));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const app = list.find((c) => c.url.startsWith(self.registration.scope));
      return app ? app.focus() : self.clients.openWindow(self.registration.scope);
    }),
  );
});
