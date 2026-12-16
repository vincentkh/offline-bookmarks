/* Favoris — cœur de la synchronisation : chiffrement, échanges avec GitHub, fusion.
 *
 * Les pages synchronisées sont rangées, chiffrées, dans un seul fichier d'un dépôt GitHub privé.
 * Une image de fond d'écran choisie sur un appareil va, chiffrée elle aussi, dans un fichier à part
 * nommé d'après son contenu (favoris-wallpaper-<id>.json) : elle n'est envoyée qu'une fois.
 * Le fichier ne contient qu'une enveloppe : paramètres de dérivation de clé, vecteur d'initialisation
 * et données chiffrées (AES-GCM, clé tirée du mot de passe de synchro par PBKDF2-SHA-256).
 * Rien ici ne touche à la page : ce module peut être testé seul (Node 20+ ou navigateur). */

export const SYNC_FILE = 'favoris-sync.json';
export const PUSH_FILE = 'favoris-push.json'; // rappels des événements : en clair, sans aucune description
export const wallpaperFile = (id) => `favoris-wallpaper-${id}.json`;
const KDF_ITERATIONS = 600000;
const enc = new TextEncoder();
const dec = new TextDecoder();

/* ---------- Base64 ---------- */

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s) {
  return Uint8Array.from(atob(String(s).replace(/\s+/g, '')), (c) => c.charCodeAt(0));
}

/* ---------- Chiffrement ---------- */

export function newKdf() {
  return { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: toB64(crypto.getRandomValues(new Uint8Array(16))) };
}

/** Clé AES-GCM non exportable tirée du mot de passe et des paramètres du fichier. */
export async function keyFromPassphrase(passphrase, kdf) {
  if (kdf?.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || !(kdf.iterations >= 100000)) {
    throw new Error('fichier de synchro d’un format inconnu');
  }
  const material = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(kdf.salt), iterations: kdf.iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function seal(key, kdf, payload) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload))));
  return { app: 'favoris-sync', v: 1, kdf, iv: toB64(iv), data: toB64(data) };
}

/** Déchiffre une enveloppe ; lève WrongKeyError si le mot de passe ne correspond pas. */
export async function unseal(key, envelope) {
  return JSON.parse(dec.decode(await openEnvelope(key, envelope)));
}

/** Même enveloppe pour des octets bruts (l'image du fond d'écran), sans passer par du JSON. */
export async function sealBytes(key, kdf, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { app: 'favoris-sync', v: 1, kind: 'bytes', kdf, iv: toB64(iv), data: toB64(data) };
}

export async function unsealBytes(key, envelope) {
  return new Uint8Array(await openEnvelope(key, envelope));
}

async function openEnvelope(key, envelope) {
  if (envelope?.app !== 'favoris-sync' || envelope.v !== 1) throw new Error('fichier de synchro d’un format inconnu');
  try {
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, key, fromB64(envelope.data));
  } catch {
    throw new WrongKeyError();
  }
}

/** Identifiant d'une image : début de l'empreinte SHA-256 de son contenu (même image, même nom). */
export async function contentId(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class WrongKeyError extends Error {
  constructor() { super('mot de passe de synchro incorrect'); this.name = 'WrongKeyError'; }
}

/* ---------- GitHub ---------- */

/** « owner/nom », depuis « owner/nom » ou une adresse github.com ; '' si illisible. */
export function parseRepo(input) {
  const m = String(input || '').trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/);
  return m ? `${m[1]}/${m[2]}` : '';
}

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.name = 'GitHubError'; this.status = status; }
}

const githubMessage = (status) => ({
  401: 'clé d’accès refusée par GitHub (invalide ou expirée)',
  403: 'GitHub refuse l’accès (droits de la clé, ou trop de requêtes)',
  404: 'dépôt introuvable, ou la clé d’accès n’y a pas accès',
}[status] ?? `GitHub a répondu ${status}`);

export function githubClient({ token, repo, api = 'https://api.github.com', fetchImpl = globalThis.fetch.bind(globalThis) }) {
  const request = async (method, path, body) => {
    let res;
    try {
      res = await fetchImpl(`${api}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new GitHubError(0, 'GitHub injoignable (réseau)');
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new GitHubError(res.status, githubMessage(res.status));
    return json;
  };
  const contents = (name) => `/repos/${repo}/contents/${name}`;
  const filePath = contents(SYNC_FILE);
  /** null si le fichier n'existe pas, sinon { sha, envelope } (fichiers de plus d'1 Mo : via l'API des blobs). */
  const getFile = async (path) => {
    let file;
    try {
      file = await request('GET', path);
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
    let content = file?.content ?? '';
    if (!content && file?.size > 0) content = (await request('GET', `/repos/${repo}/git/blobs/${file.sha}`)).content;
    return { sha: file.sha, envelope: JSON.parse(atob(content.replace(/\s+/g, ''))) };
  };

  /** Fichier texte en clair (UTF-8) : null s'il n'existe pas, sinon { sha, text }. */
  const getText = async (path) => {
    let file;
    try {
      file = await request('GET', contents(path));
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
    let content = file?.content ?? '';
    if (!content && file?.size > 0) content = (await request('GET', `/repos/${repo}/git/blobs/${file.sha}`)).content;
    return { sha: file.sha, text: dec.decode(fromB64(content)) };
  };
  /** Écrit un fichier texte ; lève GitHubError 409 si quelqu'un l'a modifié depuis `sha`. */
  const putText = async (path, text, sha, message) => {
    try {
      const r = await request('PUT', contents(path), { message, content: toB64(enc.encode(text)), ...(sha ? { sha } : {}) });
      return r.content.sha;
    } catch (err) {
      if (err.status === 409 || err.status === 422) throw new GitHubError(409, 'conflit');
      throw err;
    }
  };

  /** L'entrée { name, sha } d'un fichier à la racine du dépôt, ou null. */
  const listed = async (name) => {
    const list = await request('GET', contents(''));
    return (Array.isArray(list) ? list.find((f) => f.name === name) : null) ?? null;
  };

  return {
    /** { private, canWrite } — 404 si le dépôt n'existe pas ou si la clé n'y a pas accès. */
    async checkRepo() {
      const r = await request('GET', `/repos/${repo}`);
      return {
        private: r?.private === true,
        canWrite: r?.permissions ? !!(r.permissions.push || r.permissions.admin) : true,
        defaultBranch: r?.default_branch || 'main',
      };
    },
    /** null si le fichier n'existe pas encore, sinon { sha, envelope }. */
    async read() {
      const file = await getFile(filePath);
      if (!file) await this.checkRepo(); // distingue « pas de fichier » de « pas de dépôt »
      return file;
    },
    /** Écrit le fichier ; lève GitHubError 409 si quelqu'un l'a modifié depuis `sha`. */
    async write(envelope, sha, message = 'Favoris : synchronisation') {
      try {
        const r = await request('PUT', filePath, {
          message,
          content: btoa(JSON.stringify(envelope)),
          ...(sha ? { sha } : {}),
        });
        return r.content.sha;
      } catch (err) {
        if (err.status === 409 || err.status === 422) throw new GitHubError(409, 'conflit');
        throw err;
      }
    },
    /** Les versions du fichier, des plus récentes aux plus anciennes, par pages de `perPage` :
     * [{ sha, date, message }] (une version = un commit qui a modifié le fichier). */
    async history(page = 1, perPage = 30) {
      const list = await request('GET', `/repos/${repo}/commits?path=${encodeURIComponent(SYNC_FILE)}&per_page=${perPage}&page=${page}`);
      return (Array.isArray(list) ? list : []).map((c) => ({
        sha: c.sha,
        date: Date.parse(c.commit?.committer?.date ?? c.commit?.author?.date ?? '') || 0,
        message: c.commit?.message ?? '',
      }));
    },
    /** Le fichier tel qu'il était à un commit : { sha, envelope }, ou null s'il n'existait pas. */
    readAt: (ref) => getFile(`${filePath}?ref=${encodeURIComponent(ref)}`),
    readText: getText,
    writeText: putText,
    /** Le fichier des rappels : null s'il n'existe pas, sinon { sha, data }. */
    async readPush() {
      const file = await getText(PUSH_FILE);
      return file && { sha: file.sha, data: JSON.parse(file.text) };
    },
    writePush: (data, sha) => putText(PUSH_FILE, `${JSON.stringify(data, null, 2)}\n`, sha, 'Favoris : rappels'),
    /** Fichier d'image de fond : nommé d'après son contenu, il n'est jamais réécrit. */
    readWallpaper: (id) => getFile(contents(wallpaperFile(id))),
    /** Envoie l'image ; un fichier déjà présent sous ce nom contient la même image : rien à faire. */
    async writeWallpaper(id, envelope) {
      try {
        await request('PUT', contents(wallpaperFile(id)), { message: 'Favoris : fond d’écran', content: btoa(JSON.stringify(envelope)) });
      } catch (err) {
        // 422 : GitHub refuse d'écraser un fichier existant sans son sha… ou refuse le fichier lui-même.
        if ((err.status !== 422 && err.status !== 409) || !(await listed(wallpaperFile(id)))) throw err;
      }
    },
    /** Supprime l'image d'un ancien fond d'écran (au mieux : une erreur est ignorée). */
    async deleteWallpaper(id) {
      const entry = await listed(wallpaperFile(id)).catch(() => null);
      if (entry) await request('DELETE', contents(entry.name), { message: 'Favoris : ancien fond d’écran', sha: entry.sha }).catch(() => {});
    },
  };
}

/* ---------- Documents synchronisés ----------
 * doc = { pages: [page…], detached: { pageId: horodatage }, wallpaper? }
 * `detached` liste les pages retirées de la synchro : chaque appareil en garde sa copie locale.
 * `wallpaper` : le dernier fond d'écran choisi, { type: none | color | url | file, color | url | id,
 * changedAt }. Absent = pas d'information (un appareil qui ne le synchronise pas, ou une version
 * plus ancienne de l'appli) : il n'efface jamais celui des autres. */

/** Fond d'écran validé et réduit à ses champs utiles ; null s'il est illisible. */
export function cleanWallpaper(w) {
  if (!w || typeof w !== 'object') return null;
  const changedAt = Number.isFinite(w.changedAt) && w.changedAt > 0 ? w.changedAt : 0;
  if (w.type === 'color' && typeof w.color === 'string' && /^#[0-9a-f]{6}$/i.test(w.color)) return { type: 'color', color: w.color, changedAt };
  if (w.type === 'url' && typeof w.url === 'string' && /^https?:\/\//i.test(w.url)) return { type: 'url', url: w.url, changedAt };
  if (w.type === 'file' && typeof w.id === 'string' && /^[0-9a-f]{32}$/.test(w.id)) return { type: 'file', id: w.id, changedAt };
  if (w.type === 'none') return { type: 'none', changedAt };
  return null;
}

/** Le plus récent des deux fonds d'écran (à égalité : le premier). */
export function newestWallpaper(a, b) {
  const x = cleanWallpaper(a);
  const y = cleanWallpaper(b);
  if (!x || !y) return x ?? y;
  return y.changedAt > x.changedAt ? y : x;
}

export function cleanLink(l) {
  const link = { id: l.id, url: l.url, title: l.title ?? '' };
  if (l.icon) link.icon = l.icon;
  if (l.addedAt) link.addedAt = l.addedAt;
  if (l.archivedAt) link.archivedAt = l.archivedAt;
  return link;
}

/* Une carte d'événements (`kind: 'events'`) garde ses événements dans `events` : { id, date, end?,
 * text, archivedAt? }, dates au format AAAA-MM-JJ. Une version de l'appli qui ne connaît pas les
 * événements les retire du document en l'écrivant : à la fusion, une carte sans `events` veut dire
 * « pas d'information » (on reprend ceux de la base), jamais « tous supprimés ». */
export function cleanEvent(e) {
  const ev = { id: e.id, date: e.date, text: e.text ?? '' };
  if (e.end) ev.end = e.end;
  if (e.archivedAt) ev.archivedAt = e.archivedAt;
  return ev;
}

export function cleanCard(c) {
  const card = { id: c.id, title: c.title, view: c.view, iconSize: c.iconSize, textSize: c.textSize, collapsed: !!c.collapsed, links: c.links.map(cleanLink) };
  if (c.archiveAfter) card.archiveAfter = c.archiveAfter;
  if (c.archived?.length) card.archived = c.archived.map(cleanLink);
  if (c.kind === 'events') {
    card.kind = 'events';
    card.events = (c.events ?? []).map(cleanEvent);
  }
  return card;
}

export function cleanPage(p) {
  const page = { id: p.id, name: p.name, columnCount: p.columnCount, columns: p.columns.map((col) => col.map(cleanCard)) };
  if (Array.isArray(p.widths) && p.widths.length === p.columnCount) page.widths = [...p.widths];
  return page;
}

/** Texte stable d'un document, pour savoir si deux documents sont identiques. */
export function canonical(doc) {
  if (!doc) return '';
  const detached = Object.entries(doc.detached ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({ pages: (doc.pages ?? []).map(cleanPage), detached, wallpaper: cleanWallpaper(doc.wallpaper) });
}

/* ---------- Fusion à trois versions ----------
 * base = dernier état connu des deux côtés, local = cet appareil, remote = le fichier sur GitHub.
 * Chaque page, carte et lien est comparé champ par champ à la base : un changement d'un seul côté
 * est repris ; un changement des deux côtés est tranché par `preferLocal` (le côté modifié le plus
 * récemment). Un élément supprimé d'un côté mais modifié de l'autre est gardé : on préfère un
 * doublon à une perte. */

const POSITION = new Set(['order', 'pos', 'col']);

function flatten(doc) {
  const P = new Map();
  const C = new Map();
  const L = new Map();
  const E = new Map();
  (doc?.pages ?? []).forEach((p, order) => {
    P.set(p.id, { order, name: p.name, columnCount: p.columnCount, widths: Array.isArray(p.widths) ? p.widths.join(' ') : '' });
    p.columns.forEach((col, ci) => col.forEach((c, pos) => {
      C.set(c.id, {
        page: p.id, col: ci, pos, title: c.title, view: c.view, iconSize: c.iconSize, textSize: c.textSize, collapsed: !!c.collapsed,
        archiveAfter: c.archiveAfter ?? 0, kind: c.kind === 'events' ? 'events' : '',
      });
      (c.events ?? []).forEach((e, epos) => E.set(e.id, {
        card: c.id, pos: epos, date: e.date, end: e.end ?? '', text: e.text ?? '', archivedAt: e.archivedAt ?? 0,
      }));
      // Liens actifs et liens archivés : même table, `archived` dit dans quelle liste ils vont.
      const link = (archived) => (l, lpos) => L.set(l.id, {
        card: c.id, pos: lpos, archived, url: l.url, title: l.title ?? '', icon: l.icon ?? '', addedAt: l.addedAt ?? 0, archivedAt: l.archivedAt ?? 0,
      });
      c.links.forEach(link(false));
      (c.archived ?? []).forEach(link(true));
    }));
  });
  return { P, C, L, E };
}

/** Copie de `doc` où une carte sans `events` (écrite par une version qui ne les connaît pas)
 * reprend la nature et les événements qu'elle avait dans la base. */
function withKnownEvents(doc, base) {
  if (!doc || !base) return doc;
  const known = new Map();
  for (const p of base.pages ?? []) for (const c of p.columns.flat()) if (Array.isArray(c.events)) known.set(c.id, c);
  if (!known.size) return doc;
  return {
    ...doc,
    pages: (doc.pages ?? []).map((p) => ({
      ...p,
      columns: p.columns.map((col) => col.map((c) => (Array.isArray(c.events) || !known.has(c.id)
        ? c
        : { ...c, kind: known.get(c.id).kind, events: known.get(c.id).events }))),
    })),
  };
}

const sameContent = (a, b) => Object.keys({ ...a, ...b }).every((k) => POSITION.has(k) || a[k] === b[k]);

function mergeMap(base, local, remote, preferLocal) {
  const out = new Map();
  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    const b = base.get(id);
    const l = local.get(id);
    const r = remote.get(id);
    if (l && r) {
      if (!b) { out.set(id, preferLocal ? l : r); continue; }
      const m = {};
      for (const k of Object.keys({ ...l, ...r })) {
        if (l[k] === r[k]) m[k] = l[k];
        else if (l[k] === b[k]) m[k] = r[k];
        else if (r[k] === b[k]) m[k] = l[k];
        else m[k] = preferLocal ? l[k] : r[k];
      }
      out.set(id, m);
    } else {
      const only = l ?? r;
      // Nouveau d'un côté, ou supprimé d'un côté mais modifié de l'autre : on le garde.
      if (!b || !sameContent(only, b)) out.set(id, only);
    }
  }
  return out;
}

const byPos = (key) => ([idA, a], [idB, b]) => a[key] - b[key] || (idA < idB ? -1 : idA > idB ? 1 : 0);

function rebuild(P, C, L, E) {
  const pages = [...P].sort(byPos('order')).map(([id, p]) => {
    const page = { id, name: p.name, columnCount: p.columnCount, columns: Array.from({ length: p.columnCount }, () => []) };
    const widths = p.widths ? p.widths.split(' ').map(Number) : [];
    if (widths.length === p.columnCount && widths.every((w) => w > 0)) page.widths = widths; // sinon : largeurs égales
    return page;
  });
  const pageById = new Map(pages.map((p) => [p.id, p]));
  const cards = new Map();
  for (const [id, c] of [...C].sort(byPos('pos'))) {
    const page = pageById.get(c.page);
    if (!page) continue;
    const card = { id, title: c.title, view: c.view, iconSize: c.iconSize, textSize: c.textSize, collapsed: c.collapsed, links: [] };
    if (c.archiveAfter) card.archiveAfter = c.archiveAfter;
    if (c.kind === 'events') Object.assign(card, { kind: 'events', events: [] });
    page.columns[Math.min(c.col, page.columnCount - 1)].push(card);
    cards.set(id, card);
  }
  for (const [id, l] of [...L].sort(byPos('pos'))) {
    const card = cards.get(l.card);
    if (!card) continue;
    const link = cleanLink({ id, url: l.url, title: l.title, icon: l.icon, addedAt: l.addedAt, archivedAt: l.archived ? l.archivedAt : 0 });
    if (l.archived) (card.archived ??= []).push(link);
    else card.links.push(link);
  }
  for (const [id, e] of [...E].sort(byPos('pos'))) {
    const card = cards.get(e.card);
    if (!card) continue;
    card.kind = 'events';
    (card.events ??= []).push(cleanEvent({ id, date: e.date, end: e.end, text: e.text, archivedAt: e.archivedAt }));
  }
  return pages;
}

const detachedMap = (doc) => new Map(Object.entries(doc?.detached ?? {}).map(([id, at]) => [id, { at }]));

export function mergeDocs(base, local, remote, preferLocal) {
  const fb = flatten(base);
  const fl = flatten(withKnownEvents(local, base));
  const fr = flatten(withKnownEvents(remote, base));
  const P = mergeMap(fb.P, fl.P, fr.P, preferLocal);
  const C = mergeMap(fb.C, fl.C, fr.C, preferLocal);
  const L = mergeMap(fb.L, fl.L, fr.L, preferLocal);
  const E = mergeMap(fb.E, fl.E, fr.E, preferLocal);
  // Une carte d'événements le reste : une nature vide vient d'une version qui ne la connaît pas.
  for (const [id, c] of C) if (!c.kind && [fl.C, fr.C, fb.C].some((m) => m.get(id)?.kind === 'events')) C.set(id, { ...c, kind: 'events' });
  const D = mergeMap(detachedMap(base), detachedMap(local), detachedMap(remote), preferLocal);

  // Un lien gardé dont la carte a disparu fait revenir la carte, et une carte gardée sa page.
  const revive = (id, ...maps) => maps.map((m) => m.get(id)).find(Boolean);
  for (const l of [...L.values(), ...E.values()]) if (!C.has(l.card)) { const c = revive(l.card, fl.C, fr.C, fb.C); if (c) C.set(l.card, c); }
  for (const c of C.values()) if (!P.has(c.page)) { const p = revive(c.page, fl.P, fr.P, fb.P); if (p) P.set(c.page, p); }
  for (const id of D.keys()) P.delete(id);

  const merged = { pages: rebuild(P, C, L, E), detached: Object.fromEntries([...D].map(([id, v]) => [id, v.at])) };
  const wallpaper = newestWallpaper(local?.wallpaper, remote?.wallpaper);
  if (wallpaper) merged.wallpaper = wallpaper;
  return merged;
}
