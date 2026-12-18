/* Favoris — des cartes de liens, hors ligne, sans dépendance.
 * Les données restent sur l'appareil (localStorage). Export / import en fichier pour les sauvegardes.
 * Synchronisation facultative, page par page, chiffrée, via un dépôt GitHub privé (sync-core.js). */

import {
  canonical, cleanPage, cleanWallpaper, contentId, fromB64, githubClient, keyFromPassphrase, mergeDocs, newestWallpaper, newKdf,
  parseRepo, seal, sealBytes, toB64, unseal, unsealBytes, WrongKeyError,
} from './sync-core.js';

const APP_VERSION = '23'; // le même que VERSION dans sw.js (vérifié par npm test)
const KEY = 'favoris:data';
const ICON_KEY = 'favoris:icons';
const LIMITS = { icon: [12, 96], text: [10, 24], cols: [1, 6] };
const WIDTH_LIMITS = [0.25, 4]; // largeur relative d'une colonne
const ARCHIVE_DAYS = [1, 3650]; // archivage automatique : liens ajoutés depuis plus de N jours
const MAX_OPEN = 50; // « Ouvrir tous les liens » d'une carte : au plus 50 onglets d'un coup
const COL_MIN_PX = 150; // largeur minimale d'une colonne élargie ou rétrécie à la main
const LONG_PRESS_MS = 280;
const TOUCH_TOLERANCE = 10;
const MOUSE_TOLERANCE = 5;
const SCROLL_EDGE = 64;
const TAB_HOVER_MS = 450;

const I = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  sliders: '<svg viewBox="0 0 24 24"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  page: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/></svg>',
  columns: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/></svg>',
  card: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
  theme: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 20V9M7 14l5-5 5 5M5 4h14"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  cloud: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 9.6 4.2 4.2 0 0 0 7 18z"/></svg>',
  archive: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19.5 8.5a2.12 2.12 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l3 3"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2zM10 21h4"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/></svg>',
};

/* ---------- Outils ---------- */

const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const clamp = (v, [min, max], fallback) =>
  v === null || v === '' || !Number.isFinite(+v) ? fallback : Math.min(max, Math.max(min, Math.round(+v)));
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const pad2 = (n) => String(n).padStart(2, '0');
/** Jour local au format AAAA-MM-JJ (les dates des événements). */
const dayOf = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayOf(d); };
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
const validDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dayOf(parseDay(s)) === s;
/** Empreinte courte d'un texte (FNV-1a, 32 bits). */
function hashText(text) {
  let x = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${x.toString(36)}`;
}
const b64url = (bytes) => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, String(val));
      else if (k === 'html') el.innerHTML = v; // uniquement pour les icônes SVG ci-dessus
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat(Infinity)) {
    if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
const displayTitle = (link) => link.title || hostOf(link.url) || link.url;
const safeHref = (url) => (/^\s*(javascript|data|vbscript):/i.test(url) ? '#' : url);

function normalizeUrl(input) {
  const s = String(input || '').trim();
  if (!s || /\s/.test(s)) return '';
  let candidate = s;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^(mailto|tel|file|about|data|javascript):/i.test(s)) {
    if (!/^(localhost|[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)+|\[[0-9a-f:]+\])(:\d+)?([/?#]|$)/iu.test(s)) return '';
    candidate = 'https://' + s;
  }
  try { new URL(candidate); return candidate; } catch { return ''; }
}

/* ---------- Données ---------- */

function newLink(url, title = '', icon = '', addedAt = Date.now()) {
  const link = { id: uid(), url, title, addedAt };
  if (icon) link.icon = icon;
  return link;
}

function newCard(title, template) {
  return {
    id: uid(),
    title,
    view: template?.view ?? 'list',
    iconSize: template?.iconSize ?? 18,
    textSize: template?.textSize ?? 14,
    collapsed: false,
    links: [],
  };
}

function newPage(name, columnCount = 3) {
  const n = clamp(columnCount, LIMITS.cols, 3);
  return { id: uid(), name, columnCount: n, columns: Array.from({ length: n }, () => []) };
}

function defaultState() {
  const perso = newPage('Perso', 3);
  const pro = newPage('Pro', 3);
  const start = newCard('Pour commencer');
  start.links.push(
    newLink('https://fr.wikipedia.org/', 'Wikipédia'),
    newLink('https://www.openstreetmap.org/', 'OpenStreetMap'),
    newLink('https://github.com/', 'GitHub'),
  );
  perso.columns[0].push(start);
  pro.columns[0].push(newCard('Outils'));
  return { app: 'favoris', version: 1, settings: { theme: 'auto' }, activePage: perso.id, pages: [perso, pro] };
}

const validTime = (t) => Number.isFinite(t) && t > 0;

function normLink(l) {
  if (!l || typeof l.url !== 'string' || !l.url.trim()) return null;
  const link = { id: l.id, url: l.url.trim(), title: typeof l.title === 'string' ? l.title : '' };
  if (typeof l.icon === 'string' && l.icon.trim()) link.icon = l.icon.trim();
  if (validTime(l.addedAt)) link.addedAt = l.addedAt; // date d'ajout (ms), pour l'archivage automatique
  if (validTime(l.archivedAt)) link.archivedAt = l.archivedAt;
  return link;
}

function normEvent(e) {
  if (!e || !validDay(e.date)) return null;
  const ev = { id: e.id, date: e.date, text: typeof e.text === 'string' ? e.text.slice(0, 300) : '' };
  if (validDay(e.end) && e.end > e.date) ev.end = e.end;
  if (validTime(e.archivedAt)) ev.archivedAt = e.archivedAt;
  return ev;
}

function normCard(c) {
  return {
    id: c.id,
    title: typeof c.title === 'string' ? c.title : 'Sans titre',
    view: c.view === 'grid' ? 'grid' : 'list',
    iconSize: clamp(c.iconSize, LIMITS.icon, 18),
    textSize: clamp(c.textSize, LIMITS.text, 14),
    collapsed: !!c.collapsed,
    links: (Array.isArray(c.links) ? c.links : []).map(normLink).filter(Boolean),
    ...(c.archiveAfter ? { archiveAfter: clamp(c.archiveAfter, ARCHIVE_DAYS, 30) } : {}),
    ...(Array.isArray(c.archived) && c.archived.length ? { archived: c.archived.map(normLink).filter(Boolean) } : {}),
    ...(c.kind === 'events' ? { kind: 'events', events: (Array.isArray(c.events) ? c.events : []).map(normEvent).filter(Boolean) } : {}),
  };
}

/** Largeurs relatives des colonnes d'une page ; null = toutes égales. */
function normWidths(widths, count) {
  if (!Array.isArray(widths) || widths.length !== count) return null;
  const w = widths.map((x) => Math.round(Math.min(WIDTH_LIMITS[1], Math.max(WIDTH_LIMITS[0], Number(x) || 1)) * 100) / 100);
  return w.every((x) => x === w[0]) ? null : w;
}

/** Valide et répare des données (stockage ou fichier importé). */
function normalize(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pages)) {
    throw new Error('ce fichier n’est pas une sauvegarde de Favoris');
  }
  const pages = raw.pages.filter((p) => p && typeof p === 'object').map((p) => {
    const columnCount = clamp(p.columnCount ?? (Array.isArray(p.columns) ? p.columns.length : 3), LIMITS.cols, 3);
    const columns = Array.from({ length: columnCount }, () => []);
    (Array.isArray(p.columns) ? p.columns : []).forEach((col, i) => {
      if (!Array.isArray(col)) return;
      for (const c of col) if (c && typeof c === 'object') columns[Math.min(i, columnCount - 1)].push(normCard(c));
    });
    const page = { id: p.id, name: typeof p.name === 'string' && p.name.trim() ? p.name : 'Page', columnCount, columns };
    const widths = normWidths(p.widths, columnCount);
    if (widths) page.widths = widths;
    if (p.sync === true) page.sync = true;
    return page;
  });
  if (!pages.length) pages.push(newPage('Perso'));
  const seen = new Set();
  const fixId = (o) => {
    if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) o.id = uid();
    seen.add(o.id);
  };
  for (const p of pages) {
    fixId(p);
    for (const c of p.columns.flat()) { fixId(c); c.links.forEach(fixId); c.archived?.forEach(fixId); c.events?.forEach(fixId); }
  }
  const theme = ['auto', 'light', 'dark'].includes(raw.settings?.theme) ? raw.settings.theme : 'auto';
  const activePage = pages.some((p) => p.id === raw.activePage) ? raw.activePage : pages[0].id;
  const settings = { theme };
  if (raw.settings?.iconService === true) settings.iconService = true;
  return { app: 'favoris', version: 1, settings, activePage, pages };
}

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      return normalize(JSON.parse(raw));
    } catch (err) {
      // On garde une copie des données illisibles plutôt que de les écraser.
      localStorage.setItem(`${KEY}:illisible-${Date.now()}`, raw);
      console.warn('Favoris : données illisibles, copie conservée', err);
    }
  }
  return defaultState();
}

let persistAsked = false;
let applyingRemote = false; // vrai pendant qu'on applique des changements venus de la synchro
let saveTimer = 0;

function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (err) {
    toast(`Enregistrement impossible : ${err.message}`);
  }
  if (!applyingRemote) localChanged();
  mirrorReminders().catch(() => {}); // copie des événements pour le service worker (rappels)
  if (!persistAsked) {
    persistAsked = true;
    navigator.storage?.persist?.().catch(() => {});
  }
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

function flushSave() {
  if (saveTimer) save();
}

let state = load();
let editing = false;
const editingCards = new Set(); // cartes passées seules en mode édition (crayon de la carte)
const cardEditing = (cardId) => editing || editingCards.has(cardId);

/* Une longue carte n'affiche que ses SHOW_LINKS premiers liens ; « Afficher les N autres liens »
 * montre le reste, jusqu'au rechargement de la page (rien n'est enregistré). */
const SHOW_LINKS = 30;
const expandedCards = new Set();
const shownLinks = (card) => (card.links.length > SHOW_LINKS && !expandedCards.has(card.id) ? card.links.slice(0, SHOW_LINKS) : card.links);

const currentPage = () => state.pages.find((p) => p.id === state.activePage) ?? state.pages[0];
const findPage = (id) => state.pages.find((p) => p.id === id);

function findCard(cardId) {
  for (const page of state.pages) {
    for (const [ci, col] of page.columns.entries()) {
      const index = col.findIndex((c) => c.id === cardId);
      if (index >= 0) return { page, col, ci, index, card: col[index] };
    }
  }
  return null;
}

function findLink(linkId) {
  for (const page of state.pages) {
    for (const card of page.columns.flat()) {
      const index = card.links.findIndex((l) => l.id === linkId);
      if (index >= 0) return { page, card, index, link: card.links[index] };
    }
  }
  return null;
}

const columnWeight = (col) => col.reduce((n, c) => n + 2
  + (c.collapsed ? 0 : Math.min(c.links.length + (c.events?.filter((e) => !e.archivedAt).length ?? 0), SHOW_LINKS + 1)), 0);
const lightestColumn = (page) => page.columns.reduce((a, b) => (columnWeight(b) < columnWeight(a) ? b : a));

function setColumnCount(page, n) {
  n = clamp(n, LIMITS.cols, page.columnCount);
  if (n === page.columnCount) return;
  delete page.widths; // nouveau nombre de colonnes : largeurs égales
  if (n > page.columnCount) {
    while (page.columns.length < n) page.columns.push([]);
  } else {
    const extra = page.columns.splice(n).flat();
    for (const card of extra) lightestColumn(page).push(card);
  }
  page.columnCount = n;
}

function withUndo(message, mutate) {
  const before = JSON.stringify(state);
  mutate();
  save();
  render();
  toast(message, { label: 'Annuler', fn: () => { state = JSON.parse(before); save(); render(); } });
}

/* ---------- Icônes des sites ---------- */

let iconMap = (() => {
  try { return JSON.parse(localStorage.getItem(ICON_KEY)) || {}; } catch { return {}; }
})();
let iconSaveTimer = 0;
const iconsSentToWorker = new Set();

function rememberIcon(host, src) {
  if (iconMap[host] === src) return;
  iconMap[host] = src;
  clearTimeout(iconSaveTimer);
  iconSaveTimer = setTimeout(() => {
    try { localStorage.setItem(ICON_KEY, JSON.stringify(iconMap)); } catch { /* cache facultatif */ }
  }, 500);
}

/* Icônes manquantes via DuckDuckGo (réglage facultatif) : le service ne reçoit que le nom de
 * domaine, jamais l'adresse complète, et jamais celui d'une adresse interne. Pour un site qu'il ne
 * connaît pas, il renvoie une image grise de 48 × 48 px (avec un statut 404 que la page ne peut pas
 * lire) : à cette taille, on la traite comme une absence d'icône. */
const DDG_ICONS = 'https://icons.duckduckgo.com/ip3/';
const ddgIcon = (hostname) => `${DDG_ICONS}${hostname}.ico`;
const isDdgIcon = (src) => src.startsWith(DDG_ICONS);
const iconMisses = new Set(); // adresses d'icônes en échec depuis l'ouverture de l'appli

function isPublicHost(hostname) {
  if (!hostname.includes('.') || /^[\d.]+$/.test(hostname) || hostname.includes(':')) return false;
  return !/\.(local|localhost|localdomain|internal|intranet|lan|corp|home|home\.arpa|test|example|invalid)$/i.test(hostname);
}

function iconCandidates(link) {
  const list = [];
  const add = (src) => { if (src && !list.includes(src) && !iconMisses.has(src)) list.push(src); };
  if (link.icon) add(link.icon);
  let u;
  try { u = new URL(link.url); } catch { return list; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return list;
  const useDdg = state.settings.iconService && isPublicHost(u.hostname);
  const known = iconMap[u.host];
  if (known && (useDdg || !isDdgIcon(known))) add(known);
  add(`${u.origin}/apple-touch-icon.png`);
  add(`${u.origin}/favicon.ico`);
  if (useDdg) add(ddgIcon(u.hostname));
  return list;
}

function letterIcon(link) {
  const name = displayTitle(link);
  const ch = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
  const seed = hostOf(link.url) || name;
  let hash = 7;
  for (const c of seed) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  return h('span', { class: 'ico letter', style: { '--hue': hash % 360 }, 'aria-hidden': 'true' }, ch);
}

function iconFor(link) {
  const candidates = iconCandidates(link);
  if (!candidates.length) return letterIcon(link);
  let host = '';
  try { host = new URL(link.url).host; } catch { /* pas d'hôte */ }
  const img = h('img', { class: 'ico', alt: '', draggable: 'false', decoding: 'async', referrerpolicy: 'no-referrer' });
  let i = 0;
  const next = () => {
    iconMisses.add(candidates[i]);
    i += 1;
    if (i < candidates.length) img.src = candidates[i];
    else img.replaceWith(letterIcon(link));
  };
  img.addEventListener('error', next);
  img.addEventListener('load', () => {
    if (img.naturalWidth < 2) { next(); return; }
    if (isDdgIcon(candidates[i]) && img.naturalWidth === 48 && img.naturalHeight === 48) { next(); return; } // « inconnu » de DuckDuckGo
    const src = candidates[i];
    if (host && src !== link.icon) rememberIcon(host, src);
    const worker = navigator.serviceWorker?.controller;
    if (worker && !iconsSentToWorker.has(src)) {
      iconsSentToWorker.add(src);
      worker.postMessage({ type: 'cache-icon', url: src });
    }
  });
  img.src = candidates[0];
  return img;
}

/* ---------- Affichage ---------- */

const board = $('#board');
const tabsEl = $('#tabs');
const topbar = $('#topbar');

function render() {
  document.documentElement.dataset.theme = state.settings.theme;
  updateThemeColor();
  document.body.classList.toggle('editing', editing);
  $('#editBtn').setAttribute('aria-pressed', String(editing));
  renderTabs();
  renderBoard();
}

function updateThemeColor() {
  const t = state.settings.theme;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const dark = t === 'dark' || (t === 'auto' && meta.media.includes('dark'));
    meta.content = dark ? '#121418' : '#eef1f5';
  }
}

function renderTabs() {
  const tabs = state.pages.map((p) =>
    h('button', { type: 'button', class: 'tab' + (p.id === state.activePage ? ' active' : ''), 'data-page': p.id },
      p.name,
      p.sync && syncReady() ? h('span', { class: 'tab-sync', title: 'Page synchronisée', html: I.cloud }) : null));
  tabs.push(h('button', { type: 'button', class: 'tab tab-add', title: 'Nouvelle page', 'aria-label': 'Nouvelle page', html: I.plus }));
  tabsEl.replaceChildren(...tabs);
  tabsEl.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderBoard() {
  const page = currentPage();
  // Largeur minimale d'une colonne : plus la page a de colonnes, plus elles peuvent être étroites
  // (comme sur start.me), pour que 6 colonnes tiennent côte à côte sur un écran de portable.
  const colMin = page.columnCount >= 5 ? 180 : page.columnCount === 4 ? 220 : 260;
  const columns = h('div', { class: 'columns', style: { '--cols': page.columnCount, '--col-min': `${colMin}px` } },
    page.columns.map((col, ci) =>
      h('div', { class: 'column' + (col.length ? '' : ' empty'), 'data-col': ci },
        col.map(renderCard),
        h('button', { type: 'button', class: 'add-card', 'data-col': ci }, h('span', { class: 'i', html: I.plus }), 'Nouvelle carte'))));
  const empty = page.columns.every((c) => !c.length)
    ? h('div', { class: 'empty-page' },
        h('p', null, 'Cette page est vide.'),
        h('button', { type: 'button', class: 'btn primary', 'data-action': 'new-card' }, 'Créer une carte'))
    : null;
  board.replaceChildren(...[empty, columns].filter(Boolean));
  fitColumns();
  if (drag) board.querySelector(`[data-id="${drag.id}"]`)?.classList.add('drag-source');
  if (renaming) {
    const input = board.querySelector('.rename-input');
    if (!input) renaming = null;
    else if (document.activeElement === document.body) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
}

function renderCard(card) {
  if (card.kind === 'events') return renderEventsCard(card);
  const alone = !editing && editingCards.has(card.id);
  return h('section', {
    class: 'card' + (card.collapsed ? ' collapsed' : '') + (alone ? ' card-editing' : ''),
    'data-id': card.id,
    style: { '--icon': `${card.iconSize}px`, '--text-size': `${card.textSize}px` },
  },
    h('header', { class: 'card-head' },
      h('button', { type: 'button', class: 'icon-btn chev', title: card.collapsed ? 'Déplier' : 'Replier', 'aria-expanded': String(!card.collapsed), html: I.chevron }),
      h('h2', { class: 'card-title' }, card.title || 'Sans titre'),
      card.collapsed ? h('span', { class: 'count' }, card.links.length) : null,
      h('span', { class: 'card-actions' },
        h('button', { type: 'button', class: 'icon-btn card-add', title: 'Ajouter un lien à cette carte', 'aria-label': 'Ajouter un lien à cette carte', html: I.plus }),
        editing ? null : h('button', {
          type: 'button',
          class: 'icon-btn card-edit',
          title: alone ? 'Terminer la modification de cette carte' : 'Modifier les liens de cette carte',
          'aria-label': alone ? 'Terminer la modification de cette carte' : 'Modifier les liens de cette carte',
          'aria-pressed': String(alone),
          html: I.pencil,
        }),
        h('button', { type: 'button', class: 'icon-btn card-menu', title: 'Options de la carte', 'aria-label': 'Options de la carte', html: I.dots }))),
    card.collapsed ? null : h('div', { class: 'links ' + card.view }, shownLinks(card).map(renderLink)),
    card.collapsed ? null : moreButton(card),
    card.collapsed ? null : h('button', { type: 'button', class: 'add-link' }, h('span', { class: 'i', html: I.plus }), 'Ajouter un lien'));
}

/** « Afficher les N autres liens » / « Masquer les N derniers liens », à la fin d'une carte de plus
 * de SHOW_LINKS liens. */
function moreButton(card) {
  const hidden = card.links.length - SHOW_LINKS;
  if (hidden <= 0) return null;
  const open = expandedCards.has(card.id);
  const label = open
    ? (hidden === 1 ? 'Masquer le dernier lien' : `Masquer les ${hidden} derniers liens`)
    : (hidden === 1 ? 'Afficher 1 autre lien' : `Afficher les ${hidden} autres liens`);
  return h('button', { type: 'button', class: 'more-links' + (open ? ' open' : ''), 'aria-expanded': String(open) },
    h('span', { class: 'i', html: I.chevron }), label);
}

function toggleMore(card) {
  if (expandedCards.has(card.id)) expandedCards.delete(card.id);
  else expandedCards.add(card.id);
  renderBoard();
  // Après « Masquer… », la carte a raccourci : on garde son bouton à l'écran.
  board.querySelector(`.card[data-id="${card.id}"] .more-links`)?.scrollIntoView({ block: 'nearest' });
}

/** Si un lien est caché au-delà des SHOW_LINKS premiers de sa carte, affiche toute la carte. */
function reveal(linkId) {
  const f = findLink(linkId);
  if (!f || f.index < SHOW_LINKS || expandedCards.has(f.card.id)) return false;
  expandedCards.add(f.card.id);
  return true;
}

function renderLink(link) {
  if (renaming?.id === link.id) return renameRow(link);
  return h('a', {
    class: 'link',
    href: safeHref(link.url),
    target: '_blank',
    rel: 'noopener noreferrer',
    draggable: 'false',
    'data-id': link.id,
    title: [link.title, link.url, addedLabel(link)].filter(Boolean).join('\n'),
  }, iconFor(link), h('span', { class: 'label' }, displayTitle(link)),
  h('span', { class: 'link-edit', title: 'Modifier le titre', 'aria-hidden': 'true', html: I.pencil }));
}

/* Modifier le titre d'un lien sans passer en mode édition : le crayon au survol (PC), un appui long
 * relâché sans bouger (téléphone) ou F2 changent le titre en champ, dans la carte. Entrée ou un clic
 * ailleurs enregistre, Échap annule ; « ⋯ » ouvre la fiche complète (adresse, icône, carte). */
let renaming = null; // { id, value, input } : le lien dont le titre est en cours de modification

function renameRow(link) {
  const input = h('input', {
    type: 'text', class: 'rename-input', value: renaming.value, placeholder: hostOf(link.url) || link.url,
    'aria-label': 'Titre du lien', autocomplete: 'off', enterkeyhint: 'done',
  });
  renaming.input = input; // un nouveau rendu remplace le champ : l'ancien ne compte plus
  input.addEventListener('input', () => { if (renaming?.input === input) renaming.value = input.value; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finishRename(true, true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishRename(false, true); }
  });
  // Changer de fenêtre n'enregistre pas : le champ retrouve le focus au retour.
  input.addEventListener('blur', () => { if (renaming?.input === input && document.hasFocus()) finishRename(true); });
  const more = h('button', { type: 'button', class: 'icon-btn rename-more', title: 'Adresse, icône, carte…', 'aria-label': 'Modifier l’adresse, l’icône et la carte', html: I.dots });
  more.addEventListener('mousedown', (e) => e.preventDefault()); // garde le focus dans le champ
  more.addEventListener('click', () => {
    const id = renaming?.id;
    finishRename(true);
    if (id) linkDialog({ linkId: id });
  });
  return h('div', { class: 'link-rename', 'data-id': link.id }, iconFor(link), input, more);
}

function startRename(id) {
  if (renaming) finishRename(true);
  const f = findLink(id);
  const el = board.querySelector(`.link[data-id="${id}"]`);
  if (!f || !el) return;
  renaming = { id, value: displayTitle(f.link) };
  const row = renderLink(f.link);
  el.replaceWith(row);
  const input = row.querySelector('input');
  input.focus({ preventScroll: true });
  input.select();
}

/** Termine la modification du titre : l'enregistre si `keep`, et remet le lien à sa place. */
function finishRename(keep, refocus = false) {
  const r = renaming;
  if (!r) return;
  renaming = null;
  const f = findLink(r.id);
  if (f && keep) {
    const v = r.value.trim();
    const next = !f.link.title && v === displayTitle(f.link) ? '' : v; // vide : le nom du site
    if (next !== (f.link.title ?? '')) { f.link.title = next; save(); }
  }
  const row = board.querySelector('.link-rename');
  const a = f ? renderLink(f.link) : null;
  if (row) { if (a) row.replaceWith(a); else row.remove(); }
  if (refocus && a?.isConnected) a.focus({ preventScroll: true });
}

/** Vrai si ce clic termine une sélection du titre du lien (appuyer, glisser, relâcher) : le lien ne
 * s'ouvre pas. Un clic sans glisser l'ouvre, même sur un titre déjà sélectionné. */
function endsSelection(linkEl) {
  const from = selecting;
  selecting = null;
  return from?.link === linkEl && from.moved && !getSelection().isCollapsed;
}

function flash(id) {
  if (reveal(id)) renderBoard(); // un lien ajouté à la fin d'une longue carte : on l'affiche
  const el = board.querySelector(`[data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1400);
}

/* ---------- Notification ---------- */

let toastTimer = 0;
/** Message en bas de l'écran ; `action` : un bouton ou une liste de boutons { label, fn }.
 * `sticky` : il reste affiché jusqu'à ce qu'on choisisse (ou qu'un autre message le remplace). */
function toast(message, action, { sticky = false } = {}) {
  const el = $('#toast');
  const actions = [action].flat().filter(Boolean);
  el.replaceChildren(h('span', null, message),
    ...actions.map((a) => h('button', { type: 'button', class: 'toast-btn', onclick: () => { el.hidden = true; a.fn(); } }, a.label)));
  el.hidden = false;
  el.dataset.kind = sticky ? 'sticky' : '';
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => { el.hidden = true; }, actions.length ? 6500 : 3500);
}

/* ---------- Menus ---------- */

let menuEl = null;

function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}

function openMenu(anchor, items) {
  if (menuEl?._anchor === anchor) { closeMenu(); return; }
  closeMenu();
  menuEl = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map((it) =>
    it === '-'
      ? h('hr')
      : it.note
      ? h('p', { class: 'menu-note' }, ...[it.note].flat().flatMap((line, i) => (i ? [h('br'), line] : [line])))
      : h('button', {
          type: 'button',
          role: 'menuitem',
          class: 'menu-item' + (it.danger ? ' danger' : ''),
          onclick: () => { closeMenu(); it.fn(); },
        }, h('span', { class: 'i', html: it.icon ?? '' }), h('span', null, it.label), it.hint ? h('span', { class: 'hint' }, it.hint) : null)));
  menuEl._anchor = anchor;
  document.body.append(menuEl);
  const r = anchor.getBoundingClientRect();
  const m = menuEl.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.right - m.width, innerWidth - m.width - 8));
  let top = r.bottom + 4;
  if (top + m.height > innerHeight - 8) top = Math.max(8, r.top - m.height - 4);
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;
}

document.addEventListener('pointerdown', (e) => {
  if (menuEl && !menuEl.contains(e.target) && !menuEl._anchor.contains(e.target)) closeMenu();
}, true);
window.addEventListener('resize', closeMenu);
window.addEventListener('scroll', closeMenu, { passive: true });

function openCardMenu(anchor, card) {
  if (card.kind === 'events') { openEventsCardMenu(anchor, card); return; }
  const total = webUrls(card).length;
  const openLabel = total === 1 ? 'Ouvrir le lien' : total > MAX_OPEN ? `Ouvrir les ${MAX_OPEN} premiers liens` : `Ouvrir les ${total} liens`;
  openMenu(anchor, [
    total && { label: openLabel, icon: I.external, hint: total > MAX_OPEN ? `sur ${total}` : '', fn: () => openLinks(webUrls(card).slice(0, MAX_OPEN), total) },
    { label: 'Paramètres…', icon: I.sliders, fn: () => cardSettings(card) },
    (card.archiveAfter || card.archived?.length) && {
      label: `Liens archivés (${card.archived?.length ?? 0})…`,
      icon: I.archive,
      hint: card.archiveAfter ? `après ${card.archiveAfter} j` : '',
      fn: () => archiveDialog(card),
    },
    '-',
    { label: 'Supprimer la carte…', icon: I.trash, danger: true, fn: () => confirmDeleteCard(card) },
  ]);
}

const webUrls = (card) => card.links.map((l) => l.url).filter((u) => /^https?:\/\//i.test(u));

/** Ouvre des liens dans de nouveaux onglets, dans le même geste de l'utilisateur.
 * Les navigateurs n'autorisent qu'un onglet par clic, sauf si le site a le droit d'ouvrir des pop-ups :
 * on s'arrête au premier refus et on explique comment l'autoriser. */
function openLinks(urls, total = urls.length) {
  let opened = 0;
  for (const url of urls) {
    const tab = window.open(url, '_blank');
    if (!tab) break;
    tab.opener = null; // la page ouverte ne peut pas agir sur Favoris
    opened++;
  }
  const rest = urls.slice(opened);
  if (!rest.length) {
    const capped = total > urls.length ? ` (limite de ${MAX_OPEN} sur ${total})` : '';
    toast(`${plural(opened, 'lien')} ouvert${opened > 1 ? 's' : ''}${capped}`);
    return true;
  }
  openDialog({
    title: 'Le navigateur a bloqué les onglets',
    body: [
      h('p', null, `${opened} ouvert${opened > 1 ? 's' : ''} sur ${urls.length}. Ton navigateur n’accepte qu’un onglet par clic, sauf si tu autorises les fenêtres pop-up pour ce site :`),
      h('ul', { class: 'help-list' },
        h('li', null, 'Chrome, Edge : l’icône de fenêtre bloquée à droite de la barre d’adresse → « Toujours autoriser ».'),
        h('li', null, 'Firefox : « Préférences » dans le bandeau jaune → « Autoriser les popups ».'),
        h('li', null, 'Android : Paramètres de Chrome → Paramètres des sites → Pop-ups et redirections.')),
      h('p', { class: 'field-hint' }, 'Puis reprends : les liens déjà ouverts ne seront pas rouverts.'),
    ],
    actions: [
      { label: 'Fermer' },
      // Tout ouvert : la fenêtre se ferme ; encore bloqué : une nouvelle explication la remplace.
      { label: `Ouvrir les ${rest.length} restants`, kind: 'primary', fn: () => openLinks(rest, rest.length) },
    ],
  });
  return false;
}

const THEME_LABEL = { auto: 'automatique', light: 'clair', dark: 'sombre' };

function openMainMenu(anchor) {
  openMenu(anchor, [
    { label: 'Nouvelle carte', icon: I.card, fn: () => cardDialog() },
    { label: 'Nouvelle page', icon: I.page, fn: () => pageDialog() },
    { label: 'Page : nom et colonnes…', icon: I.columns, fn: () => pageDialog(currentPage()) },
    { label: `Supprimer la page « ${currentPage().name} »…`, icon: I.trash, danger: true, fn: () => confirmDeletePage(currentPage()) },
    '-',
    { label: `Thème ${THEME_LABEL[state.settings.theme]}`, icon: I.theme, hint: 'changer', fn: cycleTheme },
    { label: 'Fond d’écran…', icon: I.image, fn: wallpaperDialog },
    { label: 'Icônes manquantes…', icon: I.globe, hint: state.settings.iconService ? 'DuckDuckGo' : 'sites seuls', fn: iconServiceDialog },
    { label: 'Doublons…', icon: I.copy, hint: duplicatesHint(), fn: duplicatesDialog },
    { label: 'Liens d’ajout pour Claude…', icon: I.link, hint: 'événement, backlog', fn: addLinksDialog },
    { label: 'Synchronisation…', icon: I.cloud, hint: syncHint(), fn: syncDialog },
    '-',
    { label: 'Exporter une sauvegarde', icon: I.download, hint: '.json', fn: exportJson },
    { label: 'Exporter pour un navigateur', icon: I.download, hint: '.html', fn: exportHtml },
    { label: 'Importer un fichier…', icon: I.upload, hint: 'json, start.me', fn: () => $('#fileInput').click() },
    '-',
    updateReady && { label: 'Nouvelle version prête : recharger', icon: I.download, fn: () => location.reload() },
    { note: [`Favoris, version ${APP_VERSION}`, deployedAt ? `mise en ligne le ${deployDate(deployedAt)}` : ''].filter(Boolean) },
  ]);
}

function iconServiceDialog() {
  const on = !!state.settings.iconService;
  openDialog({
    title: 'Icônes manquantes',
    body: [
      h('p', null, 'Quand un site ne donne pas son icône (page de connexion, icône rangée ailleurs…), l’appli peut la demander au service d’icônes de DuckDuckGo.'),
      h('p', null, 'DuckDuckGo voit alors le nom de domaine de ces liens (par exemple cloud.mongodb.com), jamais l’adresse complète. Les adresses internes (sans point, adresses IP, .local, .lan…) ne lui sont jamais envoyées.'),
      h('p', { class: 'field-hint' }, 'Réglage de cet appareil. Les icônes trouvées restent sur l’appareil et s’affichent aussi hors ligne.'),
      h('p', null, h('strong', null, on ? 'Actuellement : activé.' : 'Actuellement : désactivé (icônes demandées aux sites seulement).')),
    ],
    actions: [
      { label: 'Annuler' },
      {
        label: on ? 'Désactiver' : 'Activer',
        kind: 'primary',
        fn: () => {
          if (on) delete state.settings.iconService;
          else state.settings.iconService = true;
          iconMisses.clear(); // nouvel essai pour les liens sans icône
          save();
          render();
          toast(on ? 'Icônes : sites seulement' : 'Icônes manquantes : recherche via DuckDuckGo');
        },
      },
    ],
  });
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  state.settings.theme = order[(order.indexOf(state.settings.theme) + 1) % order.length];
  save();
  render();
  toast(`Thème ${THEME_LABEL[state.settings.theme]}`);
}

/* ---------- Fenêtres ---------- */

const dlg = $('#dlg');

function openDialog({ title, body, actions = [], sheet = false, onClose, syncSafe = false }) {
  closeMenu();
  const submit = actions.find((a) => a.submit);
  const form = h('form', { class: 'dlg-form', novalidate: true },
    h('div', { class: 'dlg-head' },
      h('h3', null, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fermer', html: I.x, onclick: () => dlg.close() })),
    h('div', { class: 'dlg-body' }, body),
    actions.length
      ? h('div', { class: 'dlg-actions' }, actions.map((a) =>
          h('button', {
            type: a.submit ? 'submit' : 'button',
            class: 'btn ' + (a.kind ?? ''),
            onclick: a.submit ? null : () => { if (a.fn?.() !== false) dlg.close(); },
          }, a.label)))
      : null);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (submit?.fn?.() !== false) dlg.close();
  });
  if (dlg.open) {
    // Une fenêtre en remplace une autre (ex. une confirmation) : la première se ferme pour de bon.
    const previous = dlg.onclose;
    dlg.onclose = null;
    dlg.close();
    previous?.();
  }
  dlg.className = sheet ? 'sheet' : '';
  dlg.syncSafe = syncSafe; // sinon la synchro attend la fermeture pour ne pas écraser une saisie
  dlg.replaceChildren(form);
  dlg.onclose = () => {
    if (dlg.open) return; // « close » de la fenêtre remplacée, arrivé après l'ouverture de celle-ci
    dlg.onclose = null;
    onClose?.();
  };
  dlg.showModal();
}

/** Fenêtre « Supprimer … ? » : rien n'est supprimé sans confirmation.
 * Rend false pour que la fenêtre appelante ne se referme pas par-dessus. */
function confirmDelete({ title, lines, label, onConfirm }) {
  openDialog({
    title,
    body: [
      ...lines.filter(Boolean).map((text) => h('p', null, text)),
      h('p', { class: 'field-hint' }, 'Tu pourras encore annuler juste après, depuis la notification.'),
    ],
    actions: [
      { label: 'Annuler' },
      { label, kind: 'danger', fn: onConfirm },
    ],
  });
  return false;
}

/** Phrase d'avertissement si l'élément est sur une page synchronisée. */
function syncedNote(page, what) {
  return page?.sync && syncReady() ? `${what} sur une page synchronisée : la suppression vaudra aussi sur tes autres appareils.` : '';
}

dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

function field(label, control, hint) {
  const isInput = control.matches?.('input, select, textarea');
  return h(isInput ? 'label' : 'div', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    control,
    hint ? h('span', { class: 'field-hint' }, hint) : null);
}

function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'seg', role: 'group' });
  for (const [v, label] of options) {
    wrap.append(h('button', {
      type: 'button',
      class: v === value ? 'on' : '',
      'aria-pressed': String(v === value),
      onclick: (e) => {
        for (const b of wrap.children) {
          b.classList.toggle('on', b === e.currentTarget);
          b.setAttribute('aria-pressed', String(b === e.currentTarget));
        }
        onChange(v);
      },
    }, label));
  }
  return wrap;
}

function range([min, max], step, value, onInput) {
  const out = h('output', null, `${value} px`);
  const input = h('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => {
    out.textContent = `${input.value} px`;
    onInput(+input.value);
  });
  return h('div', { class: 'range' }, input, out);
}

function cardSelect(selectedId) {
  const select = h('select');
  for (const p of state.pages) {
    const cards = p.columns.flat().filter(isLinkCard);
    if (!cards.length) continue;
    select.append(h('optgroup', { label: p.name },
      cards.map((c) => h('option', { value: c.id, selected: c.id === selectedId }, c.title || 'Sans titre'))));
  }
  return select;
}

const NEW_CARD = '+nouvelle'; // valeur de l'option « Nouvelle carte » de la liste des cartes

/** Fiche d'un lien. `newCardTitle` : propose (et choisit) une nouvelle carte de ce nom, créée à
 * l'enregistrement sur la page affichée (lien d'ajout vers une carte qui n'existe pas encore). */
function linkDialog({ linkId, cardId, url = '', title = '', note = '', newCardTitle = '', onSaved, onDone } = {}) {
  let added = false; // pour `onDone` : fiche fermée après un enregistrement, ou sans
  const found = linkId ? findLink(linkId) : null;
  const link = found?.link;
  if (!link && !newCardTitle && !state.pages.some((p) => p.columns.flat().some(isLinkCard))) {
    const c = newCard('Divers');
    currentPage().columns[0].push(c);
    save();
    render();
    cardId = c.id;
  }
  if (cardId && !isLinkCard(findCard(cardId)?.card)) cardId = undefined;
  const defaultCard = found?.card.id ?? cardId
    ?? (currentPage().columns.flat().find(isLinkCard) ?? state.pages.flatMap((p) => p.columns.flat()).find(isLinkCard))?.id;

  const urlIn = h('input', { type: 'text', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'exemple.fr ou https://…', value: link?.url ?? url, autofocus: !link && !url });
  const urlErr = h('span', { class: 'field-error', hidden: true }, 'Adresse invalide.');
  const dupNote = h('span', { class: 'dup-note', hidden: true });
  const checkDuplicate = () => {
    const text = duplicateNote(linksWithUrl(normalizeUrl(urlIn.value), link?.id));
    dupNote.textContent = text;
    dupNote.hidden = !text;
  };
  const titleIn = h('input', { type: 'text', placeholder: 'Facultatif : le nom du site par défaut', value: link?.title ?? title });
  const iconIn = h('input', { type: 'text', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…/logo.png', value: link?.icon ?? '' });
  const cardIn = cardSelect(defaultCard);
  if (newCardTitle) {
    cardIn.prepend(h('option', { value: NEW_CARD }, `Nouvelle carte « ${newCardTitle} » (page ${currentPage().name})`));
    cardIn.value = NEW_CARD;
  }
  urlIn.addEventListener('input', () => { urlIn.classList.remove('invalid'); urlErr.hidden = true; checkDuplicate(); });

  const urlField = field('Adresse', urlIn);
  urlField.append(urlErr, dupNote);
  checkDuplicate();

  openDialog({
    title: link ? 'Modifier le lien' : 'Ajouter un lien',
    body: [
      note ? h('p', { class: 'dlg-note' }, note) : null,
      urlField,
      field('Titre', titleIn),
      field('Carte', cardIn),
      h('details', { open: !!link?.icon },
        h('summary', null, 'Icône personnalisée'),
        field('Adresse de l’image', iconIn, 'Laisser vide pour utiliser l’icône du site.')),
      link ? h('p', { class: 'dlg-meta' }, addedLabel(link)) : null,
    ],
    actions: [
      link && { label: 'Supprimer…', kind: 'danger', fn: () => confirmDeleteLink(link) },
      { label: 'Annuler' },
      {
        label: link ? 'Enregistrer' : 'Ajouter',
        kind: 'primary',
        submit: true,
        fn: () => {
          const u = normalizeUrl(urlIn.value);
          if (!u) {
            urlIn.classList.add('invalid');
            urlErr.hidden = false;
            urlIn.focus();
            return false;
          }
          if (cardIn.value === NEW_CARD) {
            const page = currentPage();
            const card = newCard(newCardTitle, page.columns.flat().find(isLinkCard));
            lightestColumn(page).push(card);
            cardIn.append(h('option', { value: card.id }));
            cardIn.value = card.id; // un second envoi ne recrée pas la carte
          }
          const target = findCard(cardIn.value);
          if (!target) return false;
          const icon = iconIn.value.trim();
          let saved = link;
          if (link) {
            link.url = u;
            link.title = titleIn.value.trim();
            if (icon) link.icon = icon; else delete link.icon;
            if (found.card.id !== target.card.id) {
              found.card.links.splice(found.index, 1);
              target.card.links.unshift(link); // en haut de sa nouvelle carte
            }
          } else {
            saved = newLink(u, titleIn.value.trim(), icon);
            target.card.links.unshift(saved); // les nouveaux liens arrivent en haut de la carte
          }
          target.card.collapsed = false;
          save();
          render();
          onSaved?.(target.card);
          if (target.page.id !== state.activePage) toast(`Enregistré dans « ${target.card.title} » (page ${target.page.name})`);
          else flash(saved.id);
          added = true;
          return true;
        },
      },
    ].filter(Boolean),
    onClose: () => onDone?.(added),
  });
}

function cardDialog({ col } = {}) {
  let kind = 'links';
  const titleIn = h('input', { type: 'text', placeholder: 'Ex. : Banque, Outils, Actualités…', autofocus: true });
  const hint = h('span', { class: 'field-hint', hidden: true },
    'Des dates à ne pas oublier (astreinte, mise en production…), avec un rappel la veille et le jour même.');
  const type = segmented([['links', 'Liens'], ['events', 'Événements']], kind, (v) => {
    kind = v;
    hint.hidden = v !== 'events';
    titleIn.placeholder = v === 'events' ? 'Ex. : Astreintes, MEP, Rendez-vous…' : 'Ex. : Banque, Outils, Actualités…';
  });
  openDialog({
    title: 'Nouvelle carte',
    body: [field('Type', h('div', { class: 'dlg-part' }, type, hint)), field('Titre', titleIn)],
    actions: [
      { label: 'Annuler' },
      {
        label: 'Créer',
        kind: 'primary',
        submit: true,
        fn: () => {
          const page = currentPage();
          const events = kind === 'events';
          const card = newCard(titleIn.value.trim() || (events ? 'Événements' : 'Nouvelle carte'), page.columns.flat().find(isLinkCard));
          if (events) Object.assign(card, { kind: 'events', events: [] });
          (col != null ? page.columns[col] : lightestColumn(page)).push(card);
          save();
          render();
          flash(card.id);
          if (events) {
            toast('Carte d’événements créée : + pour ajouter une date.',
              notificationsOn() ? undefined : { label: 'Rappels…', fn: remindersDialog });
          }
        },
      },
    ],
  });
}

function cardSettings(card) {
  const found = findCard(card.id);
  if (!found) return;
  const cardEl = () => board.querySelector(`.card[data-id="${card.id}"]`);
  const patch = () => {
    const el = cardEl();
    if (el) {
      el.style.setProperty('--icon', `${card.iconSize}px`);
      el.style.setProperty('--text-size', `${card.textSize}px`);
      const links = el.querySelector('.links');
      links?.classList.toggle('grid', card.view === 'grid');
      links?.classList.toggle('list', card.view === 'list');
      el.querySelector('.card-title').textContent = card.title || 'Sans titre';
    }
    saveSoon();
  };

  const titleIn = h('input', { type: 'text', value: card.title });
  titleIn.addEventListener('input', () => { card.title = titleIn.value; patch(); });
  const applyBtn = h('button', { type: 'button', class: 'btn' }, 'Appliquer ces réglages à toute la page');
  applyBtn.addEventListener('click', () => {
    for (const c of found.page.columns.flat()) Object.assign(c, { view: card.view, iconSize: card.iconSize, textSize: card.textSize });
    save();
    renderBoard();
    cardEl()?.classList.add('is-editing');
    applyBtn.textContent = 'Appliqué à toutes les cartes de la page ✓';
  });

  // Archivage automatique des liens de cette carte, au-delà de N jours après leur ajout.
  const archiveOn = h('input', { type: 'checkbox', checked: !!card.archiveAfter });
  const daysIn = h('input', { type: 'number', class: 'days', min: ARCHIVE_DAYS[0], max: ARCHIVE_DAYS[1], step: 1, inputmode: 'numeric', value: card.archiveAfter ?? 30, disabled: !card.archiveAfter, 'aria-label': 'Nombre de jours' });
  const setArchive = () => {
    daysIn.disabled = !archiveOn.checked;
    if (archiveOn.checked) card.archiveAfter = clamp(daysIn.value, ARCHIVE_DAYS, 30);
    else delete card.archiveAfter;
    saveSoon();
  };
  archiveOn.addEventListener('change', setArchive);
  daysIn.addEventListener('input', () => { if (daysIn.value) setArchive(); });
  daysIn.addEventListener('change', () => { daysIn.value = clamp(daysIn.value, ARCHIVE_DAYS, 30); setArchive(); });
  const archiveField = field('Archivage automatique',
    h('div', { class: 'archive-row' },
      h('label', { class: 'check' }, archiveOn, 'Archiver les liens ajoutés depuis plus de'), daysIn, h('span', null, 'jours')),
    'Ils quittent la carte mais restent consultables : bouton ⋯ → Liens archivés. Un lien sans date d’ajout compte à partir d’aujourd’hui.');

  const events = card.kind === 'events';
  openDialog({
    title: 'Paramètres de la carte',
    sheet: true,
    body: [
      field('Titre', titleIn),
      events ? null : field('Affichage', segmented([['list', 'Liste'], ['grid', 'Grille']], card.view, (v) => { card.view = v; patch(); })),
      events ? null : field('Taille des icônes', range(LIMITS.icon, 2, card.iconSize, (v) => { card.iconSize = v; patch(); })),
      field('Taille du texte', range(LIMITS.text, 1, card.textSize, (v) => { card.textSize = v; patch(); })),
      events ? null : applyBtn,
      events
        ? field('Rappels', h('button', { type: 'button', class: 'btn', onclick: () => remindersDialog() }, 'Notifications…'),
          'La veille et le jour même de chaque événement. Le lendemain de son dernier jour, il passe dans « Événements passés » (bouton ⋯ de la carte).')
        : archiveField,
    ],
    actions: [
      { label: 'Supprimer la carte…', kind: 'danger', fn: () => confirmDeleteCard(card) },
      { label: 'OK', kind: 'primary', submit: true },
    ],
    onClose: () => {
      if (!card.title.trim()) card.title = 'Sans titre';
      save();
      render();
      autoArchive();
    },
  });
  const el = cardEl();
  el?.classList.add('is-editing');
  el?.scrollIntoView({ block: 'nearest' });
}

function pageDialog(page) {
  const nameIn = h('input', { type: 'text', value: page?.name ?? '', placeholder: 'Ex. : Perso, Pro, Projets…', autofocus: !page });
  let cols = page?.columnCount ?? 3;
  const body = [
    field('Nom', nameIn),
    field('Colonnes', segmented([1, 2, 3, 4, 5, 6].map((n) => [n, String(n)]), cols, (v) => { cols = v; }),
      'Sur un écran étroit, les colonnes passent les unes sous les autres.'),
  ];
  if (page) {
    const equal = h('button', { type: 'button', class: 'btn', hidden: !page.widths }, 'Largeurs égales');
    equal.addEventListener('click', () => { setWidths(page.id, null); equal.hidden = true; });
    body.push(field('Largeur des colonnes', equal,
      'Sur grand écran, en mode édition (crayon), fais glisser les poignées entre les colonnes.'));
  }
  const syncIn = h('input', { type: 'checkbox', checked: !!page?.sync });
  if (syncReady()) {
    body.push(h('label', { class: 'check' }, syncIn, 'Synchroniser cette page avec mes autres appareils'));
  }
  if (page && state.pages.length > 1) {
    body.push(field('Position', h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => movePage(page, -1) }, '← Vers la gauche'),
      h('button', { type: 'button', class: 'btn', onclick: () => movePage(page, 1) }, 'Vers la droite →'))));
  }
  openDialog({
    title: page ? 'Modifier la page' : 'Nouvelle page',
    body,
    actions: [
      page && { label: 'Supprimer la page…', kind: 'danger', fn: () => confirmDeletePage(page) },
      { label: 'Annuler' },
      {
        label: page ? 'Enregistrer' : 'Créer',
        kind: 'primary',
        submit: true,
        fn: () => {
          const name = nameIn.value.trim() || 'Page';
          let target = page;
          if (page) {
            page.name = name;
            setColumnCount(page, cols);
          } else {
            target = newPage(name, cols);
            state.pages.push(target);
            state.activePage = target.id;
          }
          if (syncReady()) setPageSync(target, syncIn.checked);
          save();
          render();
        },
      },
    ].filter(Boolean),
  });
}

/* ---------- Actions ---------- */

function toggleCollapse(card) {
  card.collapsed = !card.collapsed;
  expandedCards.delete(card.id); // pliée puis dépliée : la carte repart à ses SHOW_LINKS premiers liens
  save();
  render();
}

function deleteLink(link) {
  withUndo(`Lien « ${displayTitle(link)} » supprimé`, () => {
    const f = findLink(link.id);
    if (f) f.card.links.splice(f.index, 1);
  });
}

function deleteCard(card) {
  withUndo(`Carte « ${card.title || 'Sans titre'} » supprimée`, () => {
    const f = findCard(card.id);
    if (f) f.col.splice(f.index, 1);
  });
}

function confirmDeleteLink(link) {
  const f = findLink(link.id);
  if (!f) return false;
  return confirmDelete({
    title: `Supprimer le lien « ${displayTitle(link)} » ?`,
    lines: [`Carte « ${f.card.title || 'Sans titre'} » : ${link.url}`, syncedNote(f.page, 'Il est')],
    label: 'Supprimer le lien',
    onConfirm: () => deleteLink(link),
  });
}

function confirmDeleteCard(card) {
  const f = findCard(card.id);
  if (!f) return false;
  const n = card.links.length;
  const archived = card.archived?.length ?? 0;
  const coming = card.events?.filter((e) => !e.archivedAt).length ?? 0;
  const past = (card.events?.length ?? 0) - coming;
  const content = card.kind === 'events'
    ? (coming || past ? `Elle contient ${plural(coming, 'événement')} à venir${past ? `, plus ${past} passé${past > 1 ? 's' : ''}` : ''}.` : 'Elle est vide.')
    : n || archived
    ? `Elle contient ${plural(n, 'lien')}${archived ? `, plus ${archived} lien${archived > 1 ? 's' : ''} archivé${archived > 1 ? 's' : ''}` : ''}.`
    : 'Elle est vide.';
  return confirmDelete({
    title: `Supprimer la carte « ${card.title || 'Sans titre'} » ?`,
    lines: [content, syncedNote(f.page, 'Elle est')],
    label: 'Supprimer la carte',
    onConfirm: () => deleteCard(card),
  });
}

function deletePage(page) {
  withUndo(`Page « ${page.name} » supprimée`, () => {
    state.pages = state.pages.filter((p) => p.id !== page.id);
    if (!state.pages.length) state.pages.push(newPage('Page')); // il reste toujours une page, vide au besoin
    if (!state.pages.some((p) => p.id === state.activePage)) state.activePage = state.pages[0].id;
  });
}

/** Demande confirmation avant de supprimer une page ; renvoie false pour que la fenêtre appelante reste ouverte. */
function confirmDeletePage(page) {
  const cards = page.columns.flat();
  const links = cards.reduce((n, c) => n + c.links.length, 0);
  return confirmDelete({
    title: `Supprimer la page « ${page.name} » ?`,
    lines: [
      cards.length ? `Elle contient ${plural(cards.length, 'carte')} et ${plural(links, 'lien')}.` : 'Elle est vide.',
      page.sync && syncReady() ? 'Elle est synchronisée : elle sera aussi supprimée de tes autres appareils.' : '',
      state.pages.length === 1 ? 'C’est ta dernière page : une page vide la remplacera.' : '',
    ],
    label: 'Supprimer la page',
    onConfirm: () => deletePage(page),
  });
}

function movePage(page, dir) {
  const i = state.pages.indexOf(page);
  const j = i + dir;
  if (j < 0 || j >= state.pages.length) return;
  [state.pages[i], state.pages[j]] = [state.pages[j], state.pages[i]];
  save();
  renderTabs();
}

function setActivePage(id) {
  if (!findPage(id) || id === state.activePage) return;
  state.activePage = id;
  save();
  render();
  window.scrollTo(0, 0);
}

function moveLink(linkId, cardId, index) {
  const src = findLink(linkId);
  const dst = findCard(cardId)?.card;
  if (!src || !dst) return false;
  src.card.links.splice(src.index, 1);
  dst.links.splice(Math.min(index, dst.links.length), 0, src.link);
  return true;
}

function moveCard(cardId, page, ci, index) {
  const src = findCard(cardId);
  const col = page.columns[ci];
  if (!src || !col) return false;
  src.col.splice(src.index, 1);
  col.splice(Math.min(index, col.length), 0, src.card);
  return true;
}

/* ---------- Événements du tableau ---------- */

board.addEventListener('click', (e) => {
  const t = e.target;
  const cardEl = t.closest('.card');
  const card = cardEl ? findCard(cardEl.dataset.id)?.card : null;
  if (t.closest('[data-action="new-card"]')) { cardDialog(); return; }
  if (t.closest('.add-card')) { cardDialog({ col: +t.closest('.add-card').dataset.col }); return; }
  if (!card) return;
  if (t.closest('.chev')) { toggleCollapse(card); return; }
  if (t.closest('.card-edit')) { toggleCardEdit(card); return; }
  if (t.closest('.card-add')) { addToCard(card); return; }
  if (t.closest('.card-menu')) { openCardMenu(t.closest('.card-menu'), card); return; }
  if (t.closest('.more-links')) { toggleMore(card); return; }
  if (t.closest('.add-link')) { addToCard(card); return; }
  if (t.closest('.event')) { eventDialog({ eventId: t.closest('.event').dataset.id }); return; }
  if (t.closest('.link-edit')) { e.preventDefault(); startRename(t.closest('.link').dataset.id); return; }
  const linkEl = t.closest('.link');
  if (linkEl) {
    if (cardEditing(card.id)) { e.preventDefault(); linkDialog({ linkId: linkEl.dataset.id }); }
    else if (linkEl.getAttribute('href') === '#' || endsSelection(linkEl)) e.preventDefault();
    return;
  }
  if (t.closest('.card-title, .count')) {
    // Mode édition : réglages de la carte ; sinon le titre plie / déplie la carte, comme la flèche.
    if (cardEditing(card.id)) cardSettings(card);
    else toggleCollapse(card);
  }
});

tabsEl.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  if (tab.classList.contains('tab-add')) { pageDialog(); return; }
  if (tab.dataset.page === state.activePage && editing) { pageDialog(currentPage()); return; }
  setActivePage(tab.dataset.page);
});

tabsEl.addEventListener('dblclick', (e) => {
  const tab = e.target.closest('.tab[data-page]');
  if (tab) pageDialog(findPage(tab.dataset.page));
});

function setEditing(on) {
  editing = on;
  editingCards.clear();
  render();
}

function toggleCardEdit(card) {
  if (editingCards.has(card.id)) editingCards.delete(card.id);
  else {
    editingCards.add(card.id);
    if (card.collapsed) { card.collapsed = false; save(); } // on ne modifie pas une carte repliée
  }
  renderBoard();
}

$('#editBtn').addEventListener('click', () => setEditing(!editing));
$('#editDone').addEventListener('click', () => setEditing(false));
$('#menuBtn').addEventListener('click', (e) => openMainMenu(e.currentTarget));

/* ---------- Glisser-déposer (souris et tactile) ---------- */

let pending = null; // appui en cours, pas encore un déplacement
let drag = null; // déplacement en cours
let suppressClickUntil = 0;
let selecting = null; // sur PC, appui sur le titre d'un lien : sélection du texte, pas un déplacement
let selfDrag = false; // un texte sélectionné de la page est en train d'être glissé

/* Sur PC, le titre d'un lien se sélectionne (appuyer et glisser) : on déplace le lien par son
 * icône ou par l'espace libre à côté du titre. En mode édition, on l'attrape n'importe où. */
const fineMouse = matchMedia('(hover: hover) and (pointer: fine)');
function startsSelection(e, linkEl) {
  if (!linkEl || e.pointerType !== 'mouse' || !fineMouse.matches || !e.target.closest('.label')) return false;
  return !cardEditing(linkEl.closest('.card')?.dataset.id);
}

function blockTouchScroll(e) {
  if (drag) e.preventDefault();
}
document.addEventListener('touchmove', blockTouchScroll, { passive: false });

document.addEventListener('pointerdown', (e) => {
  if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  cancelPending();
  if (e.target.closest('button, input, select, textarea, dialog, .menu, .link-edit')) return;
  const linkEl = e.target.closest('#board .link');
  selecting = null;
  selfDrag = false;
  if (startsSelection(e, linkEl)) { selecting = { link: linkEl, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false }; return; }
  const headEl = linkEl ? null : e.target.closest('#board .card-head');
  const el = linkEl ?? headEl?.closest('.card');
  if (!el) return;
  pending = {
    kind: linkEl ? 'link' : 'card',
    el,
    id: el.dataset.id,
    pointerId: e.pointerId,
    touch: e.pointerType !== 'mouse',
    x0: e.clientX,
    y0: e.clientY,
    x: e.clientX,
    y: e.clientY,
    timer: 0,
  };
  if (pending.touch) {
    // Les événements tactiles restent dirigés vers l'élément touché, même s'il quitte le DOM.
    el.addEventListener('touchmove', blockTouchScroll, { passive: false });
    pending.timer = setTimeout(() => { if (pending) startDrag(); }, LONG_PRESS_MS);
  }
});

window.addEventListener('pointermove', (e) => {
  if (selecting?.pointerId === e.pointerId && Math.hypot(e.clientX - selecting.x0, e.clientY - selecting.y0) > MOUSE_TOLERANCE) selecting.moved = true;
  const p = drag ?? pending;
  if (!p || e.pointerId !== p.pointerId) return;
  p.x = e.clientX;
  p.y = e.clientY;
  if (!drag) {
    const dist = Math.hypot(p.x - p.x0, p.y - p.y0);
    if (p.touch) { if (dist > TOUCH_TOLERANCE) cancelPending(); }
    else if (dist > MOUSE_TOLERANCE) startDrag();
    return;
  }
  e.preventDefault();
  if (Math.hypot(p.x - p.x0, p.y - p.y0) > TOUCH_TOLERANCE) drag.moved = true;
  moveGhost();
  updateTarget();
}, { passive: false });

window.addEventListener('pointerup', (e) => {
  if (drag && e.pointerId === drag.pointerId) drop();
  else if (pending && e.pointerId === pending.pointerId) cancelPending();
});

window.addEventListener('pointercancel', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag();
  else if (pending && e.pointerId === pending.pointerId) cancelPending();
});

document.addEventListener('contextmenu', (e) => {
  if (drag || pending?.touch) e.preventDefault();
});

window.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) {
    e.preventDefault();
    e.stopPropagation();
    suppressClickUntil = 0;
  }
}, true);

function cancelPending() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.el.removeEventListener('touchmove', blockTouchScroll);
  pending = null;
}

function startDrag() {
  const p = pending;
  pending = null;
  clearTimeout(p.timer);
  closeMenu();
  finishRename(true); // un titre en cours de modification (téléphone : pas de clic qui l'aurait fermé)
  getSelection()?.removeAllRanges();
  const r = p.el.getBoundingClientRect();
  let ghost;
  if (p.kind === 'link') {
    const cardEl = p.el.closest('.card');
    const view = cardEl.querySelector('.links')?.classList.contains('grid') ? 'grid' : 'list';
    ghost = h('div', { class: 'drag-ghost', style: { '--icon': cardEl.style.getPropertyValue('--icon'), '--text-size': cardEl.style.getPropertyValue('--text-size') } },
      h('div', { class: 'links ' + view }, p.el.cloneNode(true)));
  } else {
    ghost = h('div', { class: 'drag-ghost ghost-card' }, p.el.cloneNode(true));
  }
  ghost.style.width = `${r.width}px`;
  document.body.append(ghost);

  const ph = h('div', { class: 'placeholder ' + (p.kind === 'link' ? 'ph-link' : 'ph-card') });
  ph.style.height = `${p.kind === 'card' ? Math.min(r.height, 140) : r.height}px`;
  p.el.before(ph);
  p.el.classList.add('drag-source');

  drag = { ...p, ghost, ph, h0: r.height, dx: p.x - r.left, dy: p.y - r.top, overTab: null, tabTimer: 0, into: null, raf: 0 };
  document.body.classList.add('dragging', `dragging-${p.kind}`);
  if (p.touch) navigator.vibrate?.(12);
  moveGhost();
  drag.raf = requestAnimationFrame(autoScroll);
}

function moveGhost() {
  drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px) rotate(1.2deg)`;
}

function nextReal(node) {
  let s = node.nextElementSibling;
  while (s?.classList.contains('drag-source')) s = s.nextElementSibling;
  return s;
}

function placeholderAt(container, ref) {
  const { ph } = drag;
  if (ph.parentNode === container && nextReal(ph) === (ref ?? null)) return;
  if (drag.kind === 'link' && ph.parentNode !== container) {
    const sample = [...container.children].find((c) => c.classList.contains('link') && !c.classList.contains('drag-source'));
    ph.style.height = `${sample ? sample.getBoundingClientRect().height : drag.h0}px`;
  }
  container.insertBefore(ph, ref ?? null);
}

function setDropInto(cardEl) {
  if (drag.into === cardEl) return;
  drag.into?.classList.remove('drop-into');
  drag.into = cardEl;
  cardEl?.classList.add('drop-into');
}

function updateTarget() {
  if (!drag) return;
  const { x, y } = drag;
  const under = document.elementFromPoint(x, y);

  // Survoler un onglet ouvre sa page ; y lâcher l'élément l'y envoie.
  const tab = under?.closest('.tab[data-page]');
  const tabId = tab && tab.dataset.page !== state.activePage ? tab.dataset.page : null;
  if (tabId !== drag.overTab) {
    clearTimeout(drag.tabTimer);
    tabsEl.querySelector('.drop-hover')?.classList.remove('drop-hover');
    drag.overTab = tabId;
    if (tabId) {
      tab.classList.add('drop-hover');
      drag.tabTimer = setTimeout(() => switchPageWhileDragging(tabId), TAB_HOVER_MS);
    }
  }
  if (!under) return;

  if (drag.kind === 'link') {
    const cardEl = under.closest('#board .card');
    if (!cardEl) return;
    if (cardEl.dataset.kind === 'events') { drag.ph.remove(); setDropInto(null); return; } // pas de lien parmi les événements
    const list = cardEl.querySelector('.links');
    if (!list) { // carte repliée : on ajoute à la fin
      drag.ph.remove();
      setDropInto(cardEl);
      return;
    }
    setDropInto(null);
    const grid = list.classList.contains('grid');
    let ref = null;
    for (const item of list.children) {
      if (!item.classList.contains('link') || item.classList.contains('drag-source')) continue;
      const r = item.getBoundingClientRect();
      const before = grid ? y < r.top || (y <= r.bottom && x < r.left + r.width / 2) : y < r.top + r.height / 2;
      if (before) { ref = item; break; }
    }
    placeholderAt(list, ref);
  } else {
    const col = under.closest('#board .column') ?? columnNear(x, y);
    if (!col) return;
    let ref = null;
    for (const item of col.children) {
      if (!item.classList.contains('card') || item.classList.contains('drag-source')) continue;
      const r = item.getBoundingClientRect();
      if (y < r.top + r.height / 2) { ref = item; break; }
    }
    placeholderAt(col, ref ?? col.querySelector(':scope > .add-card'));
  }
}

/** Sous les cartes d'une colonne, il n'y a pas d'élément : on prend la colonne au-dessus du pointeur. */
function columnNear(x, y) {
  let best = null;
  let bestDist = Infinity;
  let bestTop = -Infinity;
  for (const col of board.querySelectorAll('.column')) {
    const r = col.getBoundingClientRect();
    if (!r.width || r.top > y) continue;
    const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (dist < bestDist || (dist === bestDist && r.top > bestTop)) {
      best = col;
      bestDist = dist;
      bestTop = r.top;
    }
  }
  return best;
}

function switchPageWhileDragging(id) {
  if (!drag) return;
  state.activePage = id;
  drag.ph.remove();
  setDropInto(null);
  drag.overTab = null;
  renderTabs();
  renderBoard();
  window.scrollTo(0, 0);
  updateTarget();
}

function autoScroll() {
  if (!drag) return;
  const top = topbar.getBoundingClientRect().bottom;
  let dy = 0;
  if (drag.y < top + SCROLL_EDGE && drag.y > top) dy = -Math.min(18, Math.ceil((top + SCROLL_EDGE - drag.y) / 4));
  else if (drag.y > innerHeight - SCROLL_EDGE) dy = Math.min(18, Math.ceil((drag.y - (innerHeight - SCROLL_EDGE)) / 4));
  if (dy) {
    const before = scrollY;
    window.scrollBy(0, dy);
    if (scrollY !== before) updateTarget();
  }
  drag.raf = requestAnimationFrame(autoScroll);
}

function countBefore(parent, node, cls) {
  let n = 0;
  for (const c of parent.children) {
    if (c === node) break;
    if (c.classList.contains(cls) && !c.classList.contains('drag-source')) n += 1;
  }
  return n;
}

function drop() {
  const d = drag;
  // Téléphone : appui long sur un lien, relâché sans bouger → modifier son titre.
  if (d.kind === 'link' && d.touch && !d.moved && !d.overTab) { endDrag(); startRename(d.id); return; }
  let toast_ = '';
  if (d.overTab) {
    // Lâché sur un onglet : à la fin de la page visée.
    const page = findPage(d.overTab);
    if (d.kind === 'link') {
      const target = page.columns.flat().find(isLinkCard);
      if (target && moveLink(d.id, target.id, 0)) toast_ = `Lien déplacé dans « ${target.title} » (page ${page.name})`;
      else if (!target) toast_ = `La page ${page.name} n’a pas encore de carte`;
    } else if (moveCard(d.id, page, page.columns.indexOf(lightestColumn(page)), Infinity)) {
      toast_ = `Carte déplacée sur la page ${page.name}`;
    }
  } else if (d.kind === 'link') {
    if (d.into) moveLink(d.id, d.into.dataset.id, 0); // carte repliée : en haut, comme un nouveau lien
    else if (d.ph.isConnected) {
      const list = d.ph.parentNode;
      moveLink(d.id, list.closest('.card').dataset.id, countBefore(list, d.ph, 'link'));
      reveal(d.id); // lâché après le dernier lien affiché d'une longue carte : il reste visible
    }
  } else if (d.ph.isConnected) {
    const col = d.ph.parentNode;
    moveCard(d.id, currentPage(), +col.dataset.col, countBefore(col, d.ph, 'card'));
  }
  endDrag();
  if (toast_) toast(toast_);
}

function endDrag() {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.raf);
  clearTimeout(d.tabTimer);
  d.ghost.remove();
  d.ph.remove();
  d.into?.classList.remove('drop-into');
  d.el.removeEventListener('touchmove', blockTouchScroll);
  tabsEl.querySelector('.drop-hover')?.classList.remove('drop-hover');
  document.body.classList.remove('dragging', 'dragging-link', 'dragging-card');
  suppressClickUntil = Date.now() + 400;
  save();
  render();
}

/* ---------- Glisser une adresse depuis le navigateur, ou un fichier à importer ---------- */

function droppedLink(dt) {
  const moz = dt.getData('text/x-moz-url');
  if (moz) {
    const [url, title = ''] = moz.split(/\r?\n/);
    return { url, title };
  }
  const uri = dt.getData('text/uri-list').split(/\r?\n/).find((l) => l && !l.startsWith('#')) ?? '';
  let title = '';
  const html = dt.getData('text/html');
  if (html) {
    const a = new DOMParser().parseFromString(html, 'text/html').querySelector('a[href]');
    if (a) {
      title = a.textContent.trim();
      if (!uri) return { url: a.getAttribute('href'), title };
    }
  }
  return { url: uri || dt.getData('text/plain').trim(), title };
}

let externalTarget = null;
function setExternalTarget(cardEl) {
  if (externalTarget === cardEl) return;
  externalTarget?.classList.remove('drop-into');
  externalTarget = cardEl;
  cardEl?.classList.add('drop-into');
}

board.addEventListener('dragstart', () => { selfDrag = true; });
document.addEventListener('dragend', () => { selfDrag = false; }, true);

document.addEventListener('dragover', (e) => {
  if (selfDrag) return; // texte sélectionné dans la page : on peut le glisser vers une autre appli, pas sur une carte
  const types = [...(e.dataTransfer?.types ?? [])];
  if (types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; return; }
  const cardEl = e.target.closest?.('#board .card:not([data-kind="events"])') ?? null;
  setExternalTarget(cardEl);
  if (cardEl && types.some((t) => t === 'text/uri-list' || t === 'text/x-moz-url' || t === 'text/plain')) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
});

document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) setExternalTarget(null);
});

document.addEventListener('drop', (e) => {
  if (selfDrag) { selfDrag = false; return; }
  const cardEl = externalTarget;
  setExternalTarget(null);
  const file = e.dataTransfer?.files?.[0];
  if (file) { e.preventDefault(); importFile(file); return; }
  if (!cardEl) return;
  e.preventDefault();
  const { url, title } = droppedLink(e.dataTransfer);
  const u = normalizeUrl(url);
  const card = findCard(cardEl.dataset.id)?.card;
  if (!u || !card) { toast('Ce n’est pas une adresse de site.'); return; }
  const link = newLink(u, title);
  card.links.unshift(link);
  card.collapsed = false;
  save();
  render();
  flash(link.id);
  const note = duplicateNote(linksWithUrl(u, link.id));
  if (note) {
    toast(note, {
      label: 'Annuler',
      fn: () => {
        const f = findLink(link.id);
        if (!f) return;
        f.card.links.splice(f.index, 1);
        save();
        render();
      },
    });
  }
});

/* ---------- Recherche ---------- */

const searchIn = $('#search');
const results = $('#results');
let hits = [];
let activeResult = 0;

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function runSearch() {
  const q = fold(searchIn.value.trim());
  if (!q) { results.hidden = true; hits = []; return; }
  const terms = q.split(/\s+/);
  hits = [];
  for (const page of state.pages) {
    for (const card of page.columns.flat()) {
      for (const link of [...card.links, ...(card.archived ?? [])]) {
        const title = fold(displayTitle(link));
        const hay = `${title} ${fold(link.url)} ${fold(card.title)}`;
        if (terms.every((t) => hay.includes(t))) {
          const archived = !!link.archivedAt;
          const score = (title.startsWith(q) ? 3 : title.includes(q) ? 2 : 1) - (archived ? 0.5 : 0);
          hits.push({ page, card, link, score, archived });
        }
      }
    }
  }
  hits.sort((a, b) => b.score - a.score);
  hits = hits.slice(0, 50);
  activeResult = 0;
  results.replaceChildren(...(hits.length
    ? hits.map((r, i) => h('a', {
        class: 'result' + (i === 0 ? ' active' : ''),
        href: safeHref(r.link.url),
        target: '_blank',
        rel: 'noopener noreferrer',
      },
        iconFor(r.link),
        h('span', { class: 'r-main' },
          h('span', { class: 'r-title' }, displayTitle(r.link)),
          h('span', { class: 'r-sub' }, `${r.page.name} › ${r.card.title}${r.archived ? ' (archives)' : ''} · ${hostOf(r.link.url)}`))))
    : [h('div', { class: 'r-empty' }, 'Aucun résultat')]));
  results.hidden = false;
}

function setActiveResult(i) {
  const items = results.querySelectorAll('.result');
  if (!items.length) return;
  activeResult = (i + items.length) % items.length;
  items.forEach((el, j) => el.classList.toggle('active', j === activeResult));
  items[activeResult].scrollIntoView({ block: 'nearest' });
}

function closeSearch() {
  searchIn.value = '';
  results.hidden = true;
  hits = [];
  searchIn.blur();
  topbar.classList.remove('searching');
}

searchIn.addEventListener('input', runSearch);
searchIn.addEventListener('focus', () => { if (searchIn.value) runSearch(); });
searchIn.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); setActiveResult(activeResult + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveResult(activeResult - 1); }
  else if (e.key === 'Enter') {
    const r = hits[activeResult];
    if (r) { window.open(safeHref(r.link.url), '_blank', 'noopener,noreferrer'); closeSearch(); }
  } else if (e.key === 'Escape') closeSearch();
});
searchIn.addEventListener('blur', () => {
  setTimeout(() => {
    if (document.activeElement === searchIn) return;
    results.hidden = true;
    if (!searchIn.value) topbar.classList.remove('searching');
  }, 150);
});
results.addEventListener('mousedown', (e) => e.preventDefault()); // garde le focus dans le champ
results.addEventListener('click', (e) => { if (e.target.closest('.result')) setTimeout(closeSearch, 0); });
$('#searchBtn').addEventListener('click', () => {
  topbar.classList.add('searching');
  searchIn.focus();
});

/* ---------- Clavier ---------- */

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (drag) { endDrag(); return; }
    closeMenu();
    if (editingCards.size && !dlg.open) { editingCards.clear(); renderBoard(); }
  }
  if (dlg.open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.key === '/') { e.preventDefault(); topbar.classList.add('searching'); searchIn.focus(); }
  else if (e.key === 'e' || e.key === 'E') setEditing(!editing);
  else if (e.key === 'F2' && e.target.closest?.('#board .link')) { e.preventDefault(); startRename(e.target.closest('.link').dataset.id); }
});

/* ---------- Export ---------- */

const today = () => new Date().toISOString().slice(0, 10);

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function exportJson() {
  download(`favoris-${today()}.json`, JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2), 'application/json');
  backupDone();
}

/* Rappel de sauvegarde : les pages qui n'existent que sur cet appareil (non synchronisées) ne sont
 * protégées que par un export. Si elles ont changé depuis le dernier export et qu'il date de plus de
 * BACKUP_DAYS jours (ou n'a jamais été fait), un message le rappelle, au plus une fois par jour ;
 * « Plus tard » le repousse d'une semaine. Rien pour les pages d'exemple jamais modifiées. */
const BACKUP_KEY = 'favoris:backup'; // { at, sig, snooze, shownAt } : dernier export, empreinte des pages locales
const BACKUP_DAYS = 14;

function localOnlyPages() {
  return state.pages.filter((p) => !(p.sync && syncMeta?.repo) && !isUntouchedExample(p)
    && p.columns.flat().some((c) => c.links.length || c.archived?.length || c.events?.length));
}

/** Empreinte des pages locales (plier une carte ne compte pas comme un changement). */
function pagesSig(pages) {
  return hashText(JSON.stringify(pages.map((p) => ({ ...p, sync: undefined, columns: p.columns.map((col) => col.map((c) => ({ ...c, collapsed: undefined }))) }))));
}

function backupDone() {
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: Date.now(), sig: pagesSig(localOnlyPages()) }));
  if ($('#toast').dataset.kind === 'backup') $('#toast').hidden = true;
}

function backupCheck() {
  if (dlg.open || drag || (!$('#toast').hidden && $('#toast').dataset.kind)) return; // un autre message attend une réponse
  const pages = localOnlyPages();
  if (!pages.length) return;
  const b = readJson(BACKUP_KEY, {});
  const now = Date.now();
  if (b.sig === pagesSig(pages)) return; // rien de changé depuis le dernier export
  // Jamais exporté : on compte depuis le plus ancien lien de ces pages.
  const oldest = Math.min(now, ...pages.flatMap((p) => p.columns.flat().flatMap((c) => c.links.map((l) => l.addedAt || now))));
  const since = b.at || oldest;
  if (now - since < BACKUP_DAYS * DAY_MS || now < (b.snooze ?? 0) || now - (b.shownAt ?? 0) < 20 * 60 * 60 * 1000) return;
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...b, shownAt: now }));
  const names = pages.map((p) => `« ${p.name} »`);
  const who = !syncMeta?.repo ? 'Tes favoris n’existent'
    : pages.length === 1 ? `La page ${names[0]} n’existe`
    : pages.length <= 3 ? `Les pages ${names.slice(0, -1).join(', ')} et ${names.at(-1)} n’existent`
    : `${pages.length} pages n’existent`;
  const days = Math.floor((now - since) / DAY_MS);
  toast(`${who} que sur cet appareil. ${b.at ? `Dernière sauvegarde il y a ${plural(days, 'jour')}.` : 'Aucune sauvegarde pour l’instant.'}`, [
    { label: 'Exporter', fn: exportJson },
    { label: 'Plus tard', fn: () => localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...readJson(BACKUP_KEY, {}), snooze: Date.now() + 7 * DAY_MS })) },
  ], { sticky: true });
  $('#toast').dataset.kind = 'backup';
}

function exportHtml() {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];
  for (const page of state.pages) {
    lines.push(`  <DT><H3>${esc(page.name)}</H3>`, '  <DL><p>');
    for (const card of page.columns.flat().filter(isLinkCard)) {
      lines.push(`    <DT><H3>${esc(card.title)}</H3>`, '    <DL><p>');
      for (const link of card.links) {
        const added = link.addedAt ? ` ADD_DATE="${Math.floor(link.addedAt / 1000)}"` : '';
        lines.push(`      <DT><A HREF="${esc(link.url)}"${added}>${esc(displayTitle(link))}</A>`);
      }
      lines.push('    </DL><p>');
    }
    lines.push('  </DL><p>');
  }
  lines.push('</DL><p>', '');
  download(`favoris-${today()}.html`, lines.join('\n'), 'text/html');
}

/* ---------- Import ---------- */

$('#fileInput').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) importFile(file);
});

async function importFile(file) {
  try {
    const text = await file.text();
    if (/^\s*[{[]/.test(text)) importBackup(JSON.parse(text));
    else if (/<dl|<a\s/i.test(text)) importBookmarks(text);
    else throw new Error('format non reconnu (attendu : .json de Favoris ou .html de favoris)');
  } catch (err) {
    toast(`Import impossible : ${err.message}`);
  }
}

function summary(pages) {
  const cards = pages.flatMap((p) => p.columns.flat());
  const links = cards.reduce((n, c) => n + c.links.length, 0);
  return `${plural(pages.length, 'page')}, ${plural(cards.length, 'carte')} et ${plural(links, 'lien')}`;
}

function freshIds(page) {
  page.id = uid();
  delete page.sync;
  for (const card of page.columns.flat()) {
    card.id = uid();
    for (const item of [...card.links, ...(card.archived ?? []), ...(card.events ?? [])]) item.id = uid();
  }
  return page;
}

function uniqueName(name) {
  const taken = new Set(state.pages.map((p) => p.name));
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} (${n})`)) n += 1;
  return `${name} (${n})`;
}

function addPages(pages) {
  for (const p of pages) {
    p.name = uniqueName(p.name);
    state.pages.push(freshIds(p));
  }
  state.activePage = pages[0].id;
}

function importBackup(raw) {
  const incoming = normalize(raw);
  openDialog({
    title: 'Importer une sauvegarde',
    body: h('p', null, `Ce fichier contient ${summary(incoming.pages)}.`),
    actions: [
      { label: 'Annuler' },
      { label: 'Ajouter à mes pages', kind: 'primary', fn: () => withUndo('Pages importées', () => addPages(incoming.pages)) },
      {
        label: 'Tout remplacer…',
        kind: 'danger',
        fn: () => confirmDelete({
          title: 'Remplacer toutes tes pages ?',
          lines: [
            `Tes pages actuelles (${summary(state.pages)}) seront supprimées et remplacées par celles du fichier.`,
            state.pages.some((p) => p.sync) && syncReady() ? 'Tes pages synchronisées absentes du fichier seront aussi supprimées de tes autres appareils.' : '',
          ],
          label: 'Tout remplacer',
          onConfirm: () => withUndo('Données remplacées par la sauvegarde', () => { state = incoming; }),
        }),
      },
    ],
  });
}

function parseBookmarkTree(text) {
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const top = doc.querySelector('dl');
  if (!top) throw new Error('aucun favori trouvé dans ce fichier');
  const walk = (dl, title) => {
    const node = { title, links: [], folders: [] };
    const visit = (el) => {
      for (const child of el.children) {
        if (child.tagName === 'P') { visit(child); continue; }
        if (child.tagName !== 'DT') continue;
        const heading = child.querySelector(':scope > h3');
        const a = child.querySelector(':scope > a[href]');
        if (heading) {
          let sub = child.querySelector(':scope > dl');
          if (!sub) {
            let n = child.nextElementSibling;
            while (n && (n.tagName === 'P' || n.tagName === 'DD')) n = n.nextElementSibling;
            if (n?.tagName === 'DL') sub = n;
          }
          const name = heading.textContent.trim() || 'Sans titre';
          const folder = sub ? walk(sub, name) : { title: name, links: [], folders: [] };
          // start.me indique le nombre de colonnes de chaque page : <H3 PAGE="true" COLUMNS="6">
          const cols = parseInt(heading.getAttribute('columns'), 10);
          if (cols > 0) folder.columns = cols;
          node.folders.push(folder);
        } else if (a) {
          const added = Number(a.getAttribute('add_date')) * 1000; // ADD_DATE : secondes depuis 1970
          node.links.push({ url: a.getAttribute('href').trim(), title: a.textContent.trim(), addedAt: validTime(added) ? added : undefined });
        }
      }
    };
    visit(dl);
    return node;
  };
  return walk(top, '');
}

const treeDepth = (n) => (n.folders.length ? 1 + Math.max(...n.folders.map(treeDepth)) : 0);
const IMPORTABLE = /^(https?|ftp|file|mailto):/i;

function cardFromLinks(title, links) {
  const card = newCard(title);
  for (const l of links) if (IMPORTABLE.test(l.url)) card.links.push(newLink(l.url, l.title, '', l.addedAt ?? Date.now()));
  return card.links.length ? card : null;
}

/** Un dossier devient une carte ; ses sous-dossiers deviennent des cartes « Dossier › Sous-dossier ». */
function folderToCards(folder, prefix = '') {
  const name = prefix ? `${prefix} › ${folder.title}` : folder.title;
  const cards = [];
  const own = cardFromLinks(name, folder.links);
  if (own) cards.push(own);
  for (const sub of folder.folders) cards.push(...folderToCards(sub, name));
  return cards;
}

function pageFromCards(name, cards, columns = 3) {
  const page = newPage(name, columns);
  page.columns = splitIntoColumns(cards, page.columnCount);
  return page;
}

// start.me exporte les widgets colonne par colonne, de haut en bas, sans dire où chaque colonne
// s'arrête. On coupe donc la liste en tranches consécutives, une par colonne, en choisissant les
// coupures qui donnent les hauteurs les plus égales possible (somme des carrés minimale).
function splitIntoColumns(cards, count) {
  const columns = Array.from({ length: count }, () => []);
  const n = cards.length;
  const k = Math.min(count, n);
  if (!k) return columns;
  const prefix = [0];
  for (const c of cards) prefix.push(prefix.at(-1) + 2 + c.links.length); // même mesure que columnWeight
  const cost = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
  const cut = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
  cost[0][0] = 0;
  for (let j = 1; j <= k; j++) {
    for (let i = j; i <= n; i++) {
      for (let p = j - 1; p < i; p++) {
        const height = prefix[i] - prefix[p];
        const c = cost[j - 1][p] + height * height;
        if (c < cost[j][i]) { cost[j][i] = c; cut[j][i] = p; }
      }
    }
  }
  for (let j = k, i = n; j > 0; j--) {
    const p = cut[j][i];
    columns[j - 1] = cards.slice(p, i);
    i = p;
  }
  return columns;
}

function importBookmarks(text) {
  let root = parseBookmarkTree(text);
  // Descend dans les dossiers « enveloppe » (ex. un seul dossier racine).
  while (!root.links.length && root.folders.length === 1 && treeDepth(root) > 2) root = root.folders[0];

  const pages = [];
  if (treeDepth(root) >= 2) {
    // Dossiers de premier niveau = pages, leurs sous-dossiers = cartes (structure d'un export start.me).
    for (const folder of root.folders) {
      const cards = [];
      const own = cardFromLinks(folder.title, folder.links);
      if (own) cards.push(own);
      for (const sub of folder.folders) cards.push(...folderToCards(sub));
      if (cards.length) pages.push(pageFromCards(folder.title, cards, folder.columns));
    }
    const loose = cardFromLinks('Divers', root.links);
    if (loose) pages.push(pageFromCards('Import', [loose]));
  } else {
    const cards = root.folders.flatMap((f) => folderToCards(f));
    const loose = cardFromLinks('Divers', root.links);
    if (loose) cards.unshift(loose);
    if (cards.length) pages.push(pageFromCards('Import', cards));
  }
  if (!pages.length) throw new Error('aucun lien trouvé dans ce fichier');

  // Les pages d'exemple jamais modifiées (Perso, Pro) peuvent partir avec l'import.
  const examples = state.pages.filter(isUntouchedExample);
  const dropExamples = h('input', { type: 'checkbox', checked: examples.length > 0 });
  openDialog({
    title: 'Importer des favoris',
    body: [
      h('p', null, `Ce fichier contient ${summary(pages)}.`),
      h('p', { class: 'field-hint' }, 'Ils seront ajoutés comme nouvelles pages, sans toucher à vos pages actuelles.'),
      examples.length
        ? h('label', { class: 'check' }, dropExamples, `Retirer les pages d’exemple (${examples.map((p) => p.name).join(', ')})`)
        : null,
    ],
    actions: [
      { label: 'Annuler' },
      {
        label: 'Importer',
        kind: 'primary',
        fn: () => withUndo(`Import terminé : ${summary(pages)}`, () => {
          if (examples.length && dropExamples.checked) state.pages = state.pages.filter((p) => !examples.includes(p));
          addPages(pages);
        }),
      },
    ],
  });
}

function isUntouchedExample(page) {
  const sig = (p) => JSON.stringify([p.name, p.columns.flat().map((c) => [c.title, c.links.map((l) => l.url)])]);
  return defaultState().pages.some((d) => sig(d) === sig(page));
}

/* ---------- Largeur des colonnes ----------
 * Sur un écran assez large, une page peut avoir des colonnes de largeurs différentes
 * (page.widths : largeurs relatives). En mode édition, une poignée entre deux colonnes se fait
 * glisser, ou se règle au clavier (flèches gauche / droite) ; double-clic : largeurs égales. */

let colResizing = false;

const pageWidths = (page) => page.widths ?? Array(page.columnCount).fill(1);
const widthsTemplate = (widths) => widths.map((w) => `minmax(0, ${w}fr)`).join(' ');
const sumOf = (list) => list.reduce((a, b) => a + b, 0);

function columnsGeometry(el, n) {
  const gap = parseFloat(getComputedStyle(el).columnGap) || 16;
  return { gap, inner: el.clientWidth - gap * (n - 1) };
}

/** Applique les largeurs si toutes les colonnes tiennent côte à côte ; sinon, colonnes égales qui passent à la ligne. */
function fitColumns() {
  const el = board.querySelector('.columns');
  if (!el) return;
  const page = currentPage();
  const n = page.columnCount;
  const widths = pageWidths(page);
  const { inner } = columnsGeometry(el, n);
  // Marge sous le minimum du glisser : une barre de défilement ou un arrondi ne fait pas tout basculer.
  const min = page.widths ? COL_MIN_PX * 0.8 : parseFloat(el.style.getPropertyValue('--col-min')) || 260;
  const fits = n > 1 && !matchMedia('(max-width: 640px)').matches && (Math.min(...widths) / sumOf(widths)) * inner >= min;
  const custom = fits && (!!page.widths || editing);
  el.classList.toggle('custom', custom);
  el.style.setProperty('--widths', widthsTemplate(widths));
  el.querySelectorAll('.col-resize').forEach((handle) => handle.remove());
  if (!custom || !editing) return;
  for (let i = 0; i < n - 1; i++) {
    el.append(h('div', {
      class: 'col-resize',
      role: 'separator',
      tabindex: 0,
      'aria-orientation': 'vertical',
      'aria-label': `Largeur des colonnes ${i + 1} et ${i + 2}`,
      title: 'Glisser pour changer la largeur · double-clic : largeurs égales',
      'data-i': i,
    }));
  }
  positionHandles(el);
}

function positionHandles(el) {
  const cols = el.querySelectorAll(':scope > .column');
  const { gap } = columnsGeometry(el, cols.length);
  for (const handle of el.querySelectorAll('.col-resize')) {
    const col = cols[+handle.dataset.i];
    handle.style.left = `${col.offsetLeft + col.offsetWidth + gap / 2}px`;
  }
}

function setWidths(pageId, widths) {
  const page = findPage(pageId);
  if (!page) return;
  const w = normWidths(widths, page.columnCount);
  if (w) page.widths = w;
  else delete page.widths;
  save();
  fitColumns();
}

/** Déplace la frontière entre les colonnes i et i+1 de `delta` (en largeur relative), sans passer sous le minimum. */
function shiftBoundary(widths, i, delta, minFr, start = widths) {
  const [a, b] = [start[i], start[i + 1]];
  const d = Math.max(minFr - a, Math.min(b - minFr, delta));
  widths[i] = a + d;
  widths[i + 1] = b - d;
}

board.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.col-resize');
  if (!handle) return;
  e.preventDefault();
  e.stopPropagation(); // pas de glisser-déposer de carte
  const el = handle.parentElement;
  const page = currentPage();
  const i = +handle.dataset.i;
  const start = [...pageWidths(page)];
  const widths = [...start];
  const { inner } = columnsGeometry(el, widths.length);
  const sum = sumOf(widths);
  const minFr = (COL_MIN_PX / inner) * sum;
  const x0 = e.clientX;
  colResizing = true;
  try { handle.setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ }
  handle.classList.add('active');
  document.body.classList.add('resizing-cols');
  const move = (ev) => {
    shiftBoundary(widths, i, ((ev.clientX - x0) / inner) * sum, minFr, start);
    el.style.setProperty('--widths', widthsTemplate(widths));
    positionHandles(el);
  };
  const end = () => {
    handle.removeEventListener('pointermove', move);
    colResizing = false;
    document.body.classList.remove('resizing-cols');
    if (widths.some((w, k) => w !== start[k])) setWidths(page.id, widths);
    else handle.classList.remove('active');
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end, { once: true });
  handle.addEventListener('pointercancel', end, { once: true });
});

board.addEventListener('dblclick', (e) => {
  if (e.target.closest('.col-resize')) setWidths(currentPage().id, null);
});

board.addEventListener('keydown', (e) => {
  const handle = e.target.closest?.('.col-resize');
  if (!handle || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  const el = handle.parentElement;
  const page = currentPage();
  const i = +handle.dataset.i;
  const widths = [...pageWidths(page)];
  const sum = sumOf(widths);
  const minFr = (COL_MIN_PX / columnsGeometry(el, widths.length).inner) * sum;
  shiftBoundary(widths, i, (e.key === 'ArrowLeft' ? -1 : 1) * sum * 0.02, minFr);
  setWidths(page.id, widths);
  board.querySelector(`.col-resize[data-i="${i}"]`)?.focus();
});

let fitTimer = 0;
new ResizeObserver(() => {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => { if (!colResizing) fitColumns(); }, 60);
}).observe(board);

/* ---------- Fond d'écran ----------
 * Hors des sauvegardes : aucun, une couleur, ou une image. Avec la synchro, le dernier choix est
 * repris par les autres appareils (sauf si l'un d'eux décoche « Fond d'écran »).
 * Une image de l'appareil est réduite puis rangée dans le cache du navigateur (localStorage est
 * trop petit), avec son identifiant (empreinte de son contenu) ; une image venant d'une adresse web
 * est mise en cache par le service worker, comme les icônes, pour rester visible hors ligne.
 * wallpaper = { type, color | url | id, changedAt } ; changedAt départage les appareils. */

const WALL_KEY = 'favoris:wallpaper';
const WALL_CACHE = 'favoris-wallpaper';
const WALL_FILE = new URL('wallpaper-image', location.href).href;
const WALL_MAX_SIDE = 2560;

function loadWallpaper() {
  try { return JSON.parse(localStorage.getItem(WALL_KEY)) || { type: 'none' }; } catch { return { type: 'none' }; }
}

let wallpaper = loadWallpaper();
let wallObjectUrl = '';
const wallEl = h('div', { class: 'wallpaper', 'aria-hidden': 'true' });
document.body.prepend(wallEl);

const wallCache = () => (globalThis.caches ? caches.open(WALL_CACHE) : Promise.reject(new Error('stockage indisponible')));
const cssUrl = (u) => `url("${String(u).replace(/["\\\n]/g, (c) => `\\${c === '\n' ? 'a ' : c}`)}")`;

async function wallpaperImageUrl() {
  if (wallpaper.type === 'url') return wallpaper.url;
  if (wallpaper.type !== 'file') return '';
  if (wallObjectUrl) return wallObjectUrl;
  const res = await wallCache().then((c) => c.match(WALL_FILE)).catch(() => null);
  if (!res) return '';
  wallObjectUrl = URL.createObjectURL(await res.blob());
  return wallObjectUrl;
}

function forgetWallpaperFile() {
  if (wallObjectUrl) URL.revokeObjectURL(wallObjectUrl);
  wallObjectUrl = '';
}

async function applyWallpaper() {
  const type = wallpaper.type;
  const image = await wallpaperImageUrl();
  if (type !== wallpaper.type) return; // un autre choix est arrivé entre-temps
  const color = type === 'color' ? wallpaper.color : '';
  wallEl.style.background = color || (image ? `#000 center / cover no-repeat ${cssUrl(image)}` : '');
  document.body.classList.toggle('has-wallpaper', !!(color || image));
}

/** Choix fait sur cet appareil (daté, et envoyé aux autres) ; `remote` : choix reçu par la synchro. */
function setWallpaper(next, { remote = false } = {}) {
  wallpaper = remote ? next : { ...next, changedAt: Date.now() };
  localStorage.setItem(WALL_KEY, JSON.stringify(wallpaper));
  if (!remote && syncMeta?.wallpaper !== false) localChanged();
  return applyWallpaper();
}

/** Range une image (JPEG) dans le cache, avec son identifiant. */
async function putWallpaperImage(bytes, id) {
  const cache = await wallCache();
  await cache.put(WALL_FILE, new Response(new Blob([bytes], { type: 'image/jpeg' }), {
    headers: { 'Content-Type': 'image/jpeg', 'X-Favoris-Id': id },
  }));
  forgetWallpaperFile();
}

/** L'image rangée sur cet appareil, { id, bytes }, ou null. */
async function wallpaperImage() {
  const res = await wallCache().then((c) => c.match(WALL_FILE)).catch(() => null);
  if (!res) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bytes, id: res.headers.get('X-Favoris-Id') || await contentId(bytes) };
}

/** Réduit l'image choisie, la range dans le cache et rend son identifiant. */
async function storeWallpaperFile(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('format d’image non reconnu'); });
  const scale = Math.min(1, WALL_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = h('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image illisible'))), 'image/jpeg', 0.85));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const id = await contentId(bytes);
  await putWallpaperImage(bytes, id);
  return id;
}

function wallpaperDialog() {
  const mode = wallpaper.type === 'file' || wallpaper.type === 'url' ? 'image' : wallpaper.type;
  const preview = h('div', { class: 'wallpaper-preview' });
  const showPreview = async () => {
    const image = await wallpaperImageUrl();
    preview.style.backgroundImage = image ? cssUrl(image) : '';
  };

  const colorIn = h('input', { type: 'color', value: wallpaper.color || '#2b3a55' });
  colorIn.addEventListener('input', () => setWallpaper({ type: 'color', color: colorIn.value }));

  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const pickBtn = h('button', { type: 'button', class: 'btn' }, 'Choisir une image sur l’appareil…');
  pickBtn.addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const file = fileIn.files[0];
    fileIn.value = '';
    if (!file) return;
    pickBtn.disabled = true;
    pickBtn.textContent = 'Préparation de l’image…';
    try {
      const id = await storeWallpaperFile(file);
      urlIn.value = '';
      await setWallpaper({ type: 'file', id });
      await showPreview();
    } catch (err) {
      toast(`Image impossible à utiliser : ${err.message}`);
    } finally {
      pickBtn.disabled = false;
      pickBtn.textContent = 'Choisir une image sur l’appareil…';
    }
  });

  const urlIn = h('input', { type: 'text', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…/image.jpg', value: wallpaper.type === 'url' ? wallpaper.url : '' });
  const urlErr = h('span', { class: 'field-error', hidden: true }, 'Adresse invalide.');
  urlIn.addEventListener('input', () => { urlIn.classList.remove('invalid'); urlErr.hidden = true; });
  urlIn.addEventListener('change', async () => {
    if (!urlIn.value.trim()) return;
    const u = normalizeUrl(urlIn.value);
    if (!/^https?:/i.test(u)) { urlIn.classList.add('invalid'); urlErr.hidden = false; return; }
    urlIn.value = u;
    await setWallpaper({ type: 'url', url: u });
    navigator.serviceWorker?.controller?.postMessage({ type: 'cache-icon', url: u });
    await showPreview();
  });
  const urlField = field('Ou l’adresse web d’une image', urlIn);
  urlField.append(urlErr);

  const colorPart = h('div', { class: 'dlg-part', hidden: mode !== 'color' }, field('Couleur', colorIn));
  const imagePart = h('div', { class: 'dlg-part', hidden: mode !== 'image' }, preview, pickBtn, fileIn, urlField);
  const shared = syncReady() && syncMeta.wallpaper !== false;

  const choose = async (v) => {
    colorPart.hidden = v !== 'color';
    imagePart.hidden = v !== 'image';
    if (v === 'none') await setWallpaper({ type: 'none' });
    else if (v === 'color') await setWallpaper({ type: 'color', color: colorIn.value });
    else {
      // Reprend l'image déjà choisie, s'il y en a une.
      const image = urlIn.value ? null : await wallpaperImage().catch(() => null);
      if (urlIn.value) await setWallpaper({ type: 'url', url: urlIn.value });
      else if (image) await setWallpaper({ type: 'file', id: image.id });
      await showPreview();
    }
  };

  openDialog({
    title: 'Fond d’écran',
    sheet: true,
    syncSafe: true,
    body: [
      field('Fond', segmented([['none', 'Aucun'], ['color', 'Couleur'], ['image', 'Image']], mode, choose)),
      colorPart,
      imagePart,
      h('p', { class: 'field-hint' }, shared
        ? 'Synchronisé : tes autres appareils prendront ce fond (réglable dans menu ⋮ → Synchronisation…). Il n’est pas inclus dans les sauvegardes.'
        : 'Ce fond reste sur cet appareil ; il n’est pas inclus dans les sauvegardes.'),
    ],
    actions: [{ label: 'OK', kind: 'primary', submit: true }],
  });
  if (mode === 'image') showPreview();
}

/* ---------- Synchronisation ----------
 * Facultative, page par page. Dans localStorage : le dépôt, les paramètres de la clé et le dernier
 * état commun (pour la fusion). Dans IndexedDB : la clé d'accès GitHub et la clé de chiffrement,
 * non exportable. Le mot de passe de synchro n'est jamais enregistré. */

const SYNC_META_KEY = 'favoris:sync';
const SYNC_BASE_KEY = 'favoris:sync-base';
const CHANGED_AT_KEY = 'favoris:changed-at';
const SYNC_INTERVAL = 5 * 60 * 1000;
// Réservé aux tests en local : un faux GitHub servi par la même origine. Ignoré en ligne.
const GITHUB_API = (['localhost', '127.0.0.1'].includes(location.hostname) && localStorage.getItem('favoris:sync-api')) || 'https://api.github.com';

const readJson = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
let syncMeta = readJson(SYNC_META_KEY, null); // { repo, kdf, detached, lastAt, error, wallpaper, wallSent, wallFailed }
let syncSecrets = null; // { token, key }, chargés depuis IndexedDB
let syncBusy = null;
let syncTimer = 0;
let syncTimerLocalOnly = true;
let syncAgain = false;
let syncLoopStarted = false;
let refreshSyncDialog = null;
let localChangedAt = Number(localStorage.getItem(CHANGED_AT_KEY)) || 0;

const syncReady = () => !!(syncMeta?.repo && syncSecrets);
const saveSyncMeta = () => { if (syncMeta) localStorage.setItem(SYNC_META_KEY, JSON.stringify(syncMeta)); };
const dialogHoldsData = () => dlg.open && !dlg.syncSafe;
const userBusy = () => !!drag || colResizing || dialogHoldsData(); // une modification est en cours

function idb(mode, fn) {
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
const secretsGet = () => idb('readonly', (store) => store.get('sync-secrets'));
const secretsSet = (value) => idb('readwrite', (store) => store.put(value, 'sync-secrets'));
const secretsDelete = () => idb('readwrite', (store) => store.delete('sync-secrets'));

function localChanged() {
  localChangedAt = Date.now();
  localStorage.setItem(CHANGED_AT_KEY, String(localChangedAt));
  scheduleSync(3000, true);
}

function scheduleSync(delay, localOnly = false) {
  if (!syncReady()) return;
  syncTimerLocalOnly = syncTimer ? syncTimerLocalOnly && localOnly : localOnly;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = 0;
    syncNow({ localOnly: syncTimerLocalOnly });
  }, delay);
}

function setPageSync(page, on) {
  syncMeta.detached ??= {};
  if (on) {
    page.sync = true;
    delete syncMeta.detached[page.id];
  } else if (page.sync) {
    delete page.sync;
    syncMeta.detached[page.id] = Date.now(); // les autres appareils gardent leur copie
  }
  saveSyncMeta();
}

/** Les pages synchronisées de cet appareil ; `adopt` : pages locales déjà présentes sur GitHub. */
function localSyncDoc(adopt = new Set(), wall = null) {
  const detached = syncMeta.detached ?? {};
  const doc = {
    pages: state.pages.filter((p) => p.sync || (adopt.has(p.id) && !(p.id in detached))).map(cleanPage),
    detached: { ...detached },
  };
  if (wall) doc.wallpaper = wall;
  return doc;
}

const WALL_SYNC_MAX = 10 * 1024 * 1024; // une image plus lourde reste sur l'appareil
const wallTime = (w) => w?.changedAt ?? w?.at ?? 0;
const sameWallpaper = (a, b) => JSON.stringify(cleanWallpaper(a)) === JSON.stringify(cleanWallpaper(b));

/** Le fond d'écran de cet appareil, tel qu'il part dans la synchro ; null s'il n'y participe pas. */
async function wallpaperForSync() {
  if (syncMeta.wallpaper === false) return null;
  if (wallpaper.type === 'file' && !wallpaper.id) {
    // Image choisie avant la synchro du fond d'écran : on calcule son identifiant une fois.
    const image = await wallpaperImage().catch(() => null);
    if (!image) return null;
    wallpaper = { ...wallpaper, id: image.id };
    localStorage.setItem(WALL_KEY, JSON.stringify(wallpaper));
  }
  const w = cleanWallpaper({ ...wallpaper, changedAt: wallTime(wallpaper) });
  return w && !(w.type === 'none' && !w.changedAt) ? w : null; // jamais choisi : rien à dire
}

/** Envoie l'image de cet appareil, ou reçoit le fond choisi ailleurs ; rend le document à écrire. */
async function exchangeWallpaper(client, merged, mine, theirs) {
  const w = merged.wallpaper;
  if (!w || syncMeta.wallpaper === false) return merged;
  if (mine && sameWallpaper(w, mine)) {
    // Le fond de cet appareil l'emporte : son image doit être sur GitHub avant le document qui la cite.
    const onGitHub = theirs?.type === 'file' && theirs.id === w.id;
    if (w.type !== 'file' || onGitHub || syncMeta.wallSent === w.id) return merged;
    let problem = syncMeta.wallFailed === w.id ? 'déjà refusé' : '';
    if (!problem) {
      const image = await wallpaperImage().catch(() => null);
      if (!image || image.id !== w.id) problem = 'image introuvable sur cet appareil';
      else if (image.bytes.length > WALL_SYNC_MAX) problem = 'image trop lourde (plus de 10 Mo)';
      else {
        try {
          await client.writeWallpaper(w.id, await sealBytes(syncSecrets.key, syncMeta.kdf, image.bytes));
          syncMeta.wallSent = w.id;
          saveSyncMeta();
          return merged;
        } catch (err) {
          if (err.status === 0) throw err; // réseau : toute la synchro réessaiera
          problem = err.message;
        }
      }
      syncMeta.wallFailed = w.id;
      saveSyncMeta();
      toast(`Fond d’écran non synchronisé : ${problem}`);
    }
    // Les autres appareils gardent le fond qu'ils ont.
    const doc = { ...merged };
    if (theirs) doc.wallpaper = theirs; else delete doc.wallpaper;
    return doc;
  }
  // Un autre appareil a choisi plus récemment : on prend son fond.
  if (wallTime(w) <= wallTime(wallpaper)) return merged;
  if (w.type === 'file') {
    const here = await wallpaperImage().catch(() => null);
    if (here?.id !== w.id) {
      const file = await client.readWallpaper(w.id);
      if (!file) return merged; // pas encore envoyée : on réessaiera
      const bytes = await unsealBytes(syncSecrets.key, file.envelope);
      if (await contentId(bytes) !== w.id) return merged;
      await putWallpaperImage(bytes, w.id);
    }
    syncMeta.wallSent = w.id; // elle est sur GitHub
    saveSyncMeta();
  }
  if (w.type === 'url') navigator.serviceWorker?.controller?.postMessage({ type: 'cache-icon', url: w.url });
  await setWallpaper({ ...w }, { remote: true });
  return merged;
}

function applyMerged(merged) {
  const incoming = new Set(merged.pages.map((p) => p.id));
  const queue = [...merged.pages];
  const result = [];
  for (const p of state.pages) {
    if (!p.sync && !incoming.has(p.id)) { result.push(p); continue; } // page restée locale
    if (p.id in merged.detached) { delete p.sync; result.push(p); continue; } // retirée de la synchro : on garde la copie
    // Emplacement d'une page synchronisée : on y met la suivante dans l'ordre commun.
    const next = queue.shift();
    if (next) result.push({ ...structuredClone(next), sync: true });
  }
  for (const next of queue) result.push({ ...structuredClone(next), sync: true });
  // Une page locale ne doit pas réutiliser l'identifiant d'une carte ou d'un lien synchronisé.
  const items = (c) => [...c.links, ...(c.archived ?? []), ...(c.events ?? [])];
  const syncedIds = new Set(merged.pages.flatMap((p) => p.columns.flat().flatMap((c) => [c.id, ...items(c).map((l) => l.id)])));
  for (const p of result) {
    if (p.sync) continue;
    for (const c of p.columns.flat()) {
      if (syncedIds.has(c.id)) c.id = uid();
      for (const l of items(c)) if (syncedIds.has(l.id)) l.id = uid();
    }
  }
  applyingRemote = true;
  try {
    state = normalize({ ...state, pages: result.length ? result : [newPage('Perso')] });
    save();
  } finally {
    applyingRemote = false;
  }
  render();
}

const syncClient = () => githubClient({ token: syncSecrets.token, repo: syncMeta.repo, api: GITHUB_API });

/** Le genre d'appareil, noté dans chaque version enregistrée sur GitHub. */
function deviceName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'téléphone' : 'tablette';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  return 'PC';
}

async function runSync(localOnly) {
  const client = syncClient();
  for (let attempt = 0; attempt < 4; attempt++) {
    const base = readJson(SYNC_BASE_KEY, null); // { sha, doc } : dernier état commun
    const myWall = await wallpaperForSync();
    if (localOnly && base) {
      const known = myWall ? base.doc : { ...base.doc, wallpaper: null }; // fond non synchronisé ici : ignoré
      if (canonical(localSyncDoc(undefined, myWall)) === canonical(known)) return false; // rien à envoyer
    }
    const remote = await client.read();
    if (remote && remote.envelope?.kdf?.salt !== syncMeta.kdf.salt) {
      throw new Error('le mot de passe de synchro a été changé depuis un autre appareil : reconnecte celui-ci');
    }
    const remoteDoc = remote ? await unseal(syncSecrets.key, remote.envelope) : null;
    if (userBusy()) { scheduleSync(4000); return false; } // une modification est en cours : plus tard
    const local = localSyncDoc(new Set(remoteDoc?.pages.map((p) => p.id)), myWall);
    let merged = local;
    if (remoteDoc && !(base && remote.sha === base.sha)) {
      merged = mergeDocs(base?.doc ?? null, local, remoteDoc, localChangedAt > (remoteDoc.updatedAt ?? 0));
    } else if (remoteDoc) {
      // Fichier inchangé depuis la dernière synchro : les pages locales font foi, le fond le plus récent aussi.
      const wall = newestWallpaper(myWall, remoteDoc.wallpaper);
      if (wall) merged = { ...local, wallpaper: wall };
    }
    const pagesOf = (doc) => canonical({ pages: doc.pages, detached: doc.detached });
    if (syncMeta.firstPull && merged.pages.length) {
      // Appareil qui rejoint une synchro existante : ses pages d'exemple jamais modifiées s'effacent.
      state.pages = state.pages.filter((p) => p.sync || !isUntouchedExample(p));
      delete syncMeta.firstPull;
      applyMerged(merged);
    } else if (pagesOf(merged) !== pagesOf(local)) {
      applyMerged(merged);
    }
    merged = await exchangeWallpaper(client, merged, myWall, remoteDoc?.wallpaper ?? null);
    syncMeta.detached = merged.detached;
    saveSyncMeta();
    let sha = remote?.sha ?? null;
    if (!remoteDoc || canonical(merged) !== canonical(remoteDoc)) {
      const envelope = await seal(syncSecrets.key, syncMeta.kdf, { ...merged, updatedAt: Date.now() });
      try {
        sha = await client.write(envelope, sha, `Favoris : synchronisation (${deviceName()})`);
      } catch (err) {
        if (err.status === 409) continue; // modifié entre-temps par un autre appareil : on refusionne
        throw err;
      }
      // L'image de l'ancien fond n'est plus citée : on la retire du dépôt (au mieux).
      const old = cleanWallpaper(remoteDoc?.wallpaper);
      if (old?.type === 'file' && old.id !== cleanWallpaper(merged.wallpaper)?.id) await client.deleteWallpaper(old.id).catch(() => {});
    }
    localStorage.setItem(SYNC_BASE_KEY, JSON.stringify({ sha, doc: merged }));
    return true;
  }
  throw new Error('le fichier change trop vite sur GitHub, nouvel essai plus tard');
}

function setSyncState(patch) {
  if (!syncMeta) return;
  const before = syncMeta.error;
  Object.assign(syncMeta, patch);
  saveSyncMeta();
  if (patch.error && patch.error !== before && !patch.offline) toast(`Synchronisation : ${patch.error}`);
  refreshSyncDialog?.();
}

async function syncNow({ localOnly = false, manual = false } = {}) {
  if (!syncReady()) return;
  if (syncBusy) { syncAgain = true; return syncBusy; }
  if (!navigator.onLine) {
    setSyncState({ error: 'hors ligne, la synchro reprendra au retour du réseau', offline: true });
    return;
  }
  if (userBusy()) { scheduleSync(4000, localOnly); return; }
  syncBusy = runSync(localOnly)
    .then(async (ran) => {
      setSyncState(ran ? { lastAt: Date.now(), error: '', offline: false } : { error: '', offline: false });
      await updatePush().catch((err) => console.warn('Favoris : rappels non mis à jour', err));
    })
    .catch((err) => {
      const message = err instanceof WrongKeyError ? 'mot de passe de synchro incorrect : reconnecte cet appareil' : err.message;
      const repeated = syncMeta?.error === message; // déjà signalé : on ne le redit que sur demande
      setSyncState({ error: message, offline: false });
      if (manual && repeated) toast(`Synchronisation impossible : ${message}`);
    })
    .finally(() => {
      syncBusy = null;
      refreshSyncDialog?.();
      if (syncAgain) { syncAgain = false; scheduleSync(1000); }
    });
  refreshSyncDialog?.();
  return syncBusy;
}

function startSyncLoop() {
  if (syncLoopStarted) return;
  syncLoopStarted = true;
  setInterval(() => { if (!document.hidden) syncNow(); }, SYNC_INTERVAL);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncNow();
    else if (syncTimer) { clearTimeout(syncTimer); syncTimer = 0; syncNow({ localOnly: true }); } // avant de quitter
  });
  window.addEventListener('online', () => syncNow());
}

async function startSync() {
  if (!syncMeta?.repo) return;
  syncSecrets = await secretsGet().catch(() => null);
  if (!syncSecrets?.token || !syncSecrets?.key) {
    syncSecrets = null;
    setSyncState({ error: 'cet appareil doit être reconnecté (menu ⋮ → Synchronisation…)' });
    return;
  }
  renderTabs();
  startSyncLoop();
  await refreshPushSubscription().catch((err) => console.warn('Favoris : abonnement aux rappels', err));
  syncNow();
}

async function connectSync(repo, token, passphrase, confirmation) {
  const client = githubClient({ token, repo, api: GITHUB_API });
  const info = await client.checkRepo();
  if (!info.private) throw new Error('ce dépôt est public : utilise un dépôt privé');
  if (!info.canWrite) throw new Error('ce compte ne peut pas écrire dans ce dépôt');
  const remote = await client.read();
  let kdf;
  let key;
  if (remote) {
    kdf = remote.envelope.kdf;
    key = await keyFromPassphrase(passphrase, kdf);
    await unseal(key, remote.envelope); // lève WrongKeyError si le mot de passe ne correspond pas
  } else {
    if (confirmation === null) return { needConfirm: true };
    if (confirmation !== passphrase) throw new Error('les deux mots de passe ne sont pas identiques');
    kdf = newKdf();
    key = await keyFromPassphrase(passphrase, kdf);
  }
  await secretsSet({ token, key });
  syncSecrets = { token, key };
  syncMeta = { repo, kdf, detached: {}, lastAt: 0, error: '', ...(remote ? { firstPull: true } : {}) };
  saveSyncMeta();
  localStorage.removeItem(SYNC_BASE_KEY);
  return { needConfirm: false, existing: !!remote };
}

async function disconnectSync() {
  clearTimeout(syncTimer);
  syncTimer = 0;
  await secretsDelete().catch(() => {});
  syncSecrets = null;
  syncMeta = null;
  localStorage.removeItem(SYNC_META_KEY);
  localStorage.removeItem(SYNC_BASE_KEY);
  for (const p of state.pages) delete p.sync;
  save();
  render();
}

const clock = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function syncHint() {
  if (!syncMeta?.repo) return 'désactivée';
  if (!syncSecrets) return 'à reconnecter';
  if (syncMeta.error) return syncMeta.offline ? 'hors ligne' : 'erreur';
  return syncMeta.lastAt ? `à jour ${clock(syncMeta.lastAt)}` : 'en attente';
}

function syncStatusText() {
  if (syncBusy) return 'Synchronisation en cours…';
  if (syncMeta?.error) return `⚠ ${syncMeta.error[0].toUpperCase()}${syncMeta.error.slice(1)}.`;
  if (syncMeta?.lastAt) return `Dernière synchronisation à ${clock(syncMeta.lastAt)}.`;
  return 'Pas encore synchronisé.';
}

function syncDialog() {
  if (!syncReady()) { syncSetupDialog(); return; }
  const status = h('p', { class: 'sync-status' });
  const list = h('div', { class: 'sync-pages' });
  const paint = () => {
    status.textContent = syncStatusText();
    status.classList.toggle('error', !!syncMeta?.error);
    list.replaceChildren(...state.pages.map((p) => {
      const box = h('input', { type: 'checkbox', checked: !!p.sync });
      box.addEventListener('change', () => {
        const page = findPage(p.id);
        if (!page) return;
        setPageSync(page, box.checked);
        save();
        renderTabs();
      });
      return h('label', { class: 'check' }, box, p.name);
    }));
  };
  paint();
  refreshSyncDialog = paint;
  const wallBox = h('input', { type: 'checkbox', checked: syncMeta.wallpaper !== false });
  wallBox.addEventListener('change', () => {
    syncMeta.wallpaper = wallBox.checked;
    delete syncMeta.wallFailed;
    saveSyncMeta();
    if (wallBox.checked) scheduleSync(500);
  });
  openDialog({
    title: 'Synchronisation',
    sheet: true,
    syncSafe: true,
    body: [
      status,
      field('Pages synchronisées', list, 'Les pages non cochées restent uniquement sur cet appareil.'),
      field('Fond d’écran', h('label', { class: 'check' }, wallBox, 'Le même sur mes appareils'),
        'Le dernier fond choisi est repris partout. Une image de l’appareil est chiffrée et envoyée une seule fois. Décoche pour garder un fond propre à cet appareil.'),
      field('Versions précédentes', h('button', { type: 'button', class: 'btn', onclick: () => historyDialog() }, 'Voir les versions précédentes…'),
        'Pour retrouver un lien, une carte ou une page supprimés, ou revenir à un état antérieur.'),
      h('p', { class: 'field-hint' }, `Dépôt ${syncMeta.repo} · contenu chiffré avec ton mot de passe de synchro.`),
    ],
    actions: [
      { label: 'Déconnecter cet appareil', kind: 'danger', fn: () => { disconnectSync().then(() => toast('Synchronisation désactivée sur cet appareil. Tes pages restent ici.')); } },
      { label: 'Synchroniser', fn: () => { syncNow({ manual: true }); return false; } },
      { label: 'OK', kind: 'primary', submit: true },
    ],
    onClose: () => { refreshSyncDialog = null; },
  });
}

function syncSetupDialog() {
  const input = (attrs) => h('input', { autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs });
  const repoIn = input({ type: 'text', placeholder: 'compte/depot-prive', value: syncMeta?.repo ?? '' });
  const tokenIn = input({ type: 'password', placeholder: 'github_pat_…' });
  const passIn = input({ type: 'password', autocomplete: 'new-password', placeholder: 'Une phrase de plusieurs mots' });
  const confirmIn = input({ type: 'password', autocomplete: 'new-password' });
  const confirmField = field('Confirme le mot de passe de synchro', confirmIn,
    'Premier appareil : ce mot de passe chiffre tes pages. Sans lui, personne ne peut les relire, toi compris.');
  confirmField.hidden = true;
  const message = h('p', { class: 'field-error', hidden: true });
  const say = (text) => { message.textContent = text; message.hidden = false; };
  let busy = false;

  openDialog({
    title: 'Activer la synchronisation',
    sheet: true,
    syncSafe: true,
    body: [
      h('p', { class: 'field-hint' }, 'Les pages que tu choisiras sont chiffrées sur cet appareil, puis rangées dans un dépôt GitHub privé. La clé d’accès et le mot de passe ne quittent pas tes appareils.'),
      field('Dépôt GitHub privé', repoIn, 'Sous la forme compte/nom-du-dépôt.'),
      field('Clé d’accès GitHub', tokenIn, 'Fine-grained token limité à ce dépôt, avec le droit « Contents : Read and write ».'),
      field('Mot de passe de synchro', passIn, 'Le même sur tous tes appareils. Il n’est enregistré nulle part.'),
      confirmField,
      message,
    ],
    actions: [
      { label: 'Annuler' },
      {
        label: 'Connecter',
        kind: 'primary',
        submit: true,
        fn: () => {
          if (busy) return false;
          const repo = parseRepo(repoIn.value);
          const token = tokenIn.value.trim();
          if (!repo) { say('Indique le dépôt sous la forme compte/nom-du-dépôt.'); return false; }
          if (!token) { say('Colle la clé d’accès GitHub.'); return false; }
          if (passIn.value.length < 8) { say('Le mot de passe de synchro doit faire au moins 8 caractères.'); return false; }
          busy = true;
          message.hidden = true;
          const button = dlg.querySelector('button[type=submit]');
          button.disabled = true;
          button.textContent = 'Connexion…';
          connectSync(repo, token, passIn.value, confirmField.hidden ? null : confirmIn.value)
            .then((r) => {
              if (r.needConfirm) {
                confirmField.hidden = false;
                confirmIn.focus();
                say('Ce dépôt est encore vide : confirme le mot de passe pour démarrer.');
                return;
              }
              dlg.close();
              startSyncLoop();
              renderTabs();
              toast(r.existing ? 'Synchronisation activée : récupération de tes pages…' : 'Synchronisation activée : coche les pages à synchroniser.');
              syncNow({ manual: true }).then(() => syncDialog());
            })
            .catch((err) => say(err instanceof WrongKeyError ? 'Mot de passe de synchro incorrect pour ce dépôt.' : `Connexion impossible : ${err.message}.`))
            .finally(() => {
              busy = false;
              button.disabled = false;
              button.textContent = 'Connecter';
            });
          return false;
        },
      },
    ],
  });
}

/* ---------- Versions précédentes de la synchro ----------
 * Chaque synchro qui change quelque chose est un commit du fichier sur GitHub : l'historique du dépôt
 * garde donc toutes les versions des pages synchronisées. On en relit une, on la compare à l'état
 * actuel, et on remet ce qui a disparu depuis (un élément, ou tout). Les éléments remis gardent leur
 * identifiant : pour la fusion, ce sont des ajouts de cet appareil, repris par les autres. */

const versionLabel = (t) => {
  const d = new Date(t);
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} à ${clock(t)}`;
};
const versionDevice = (message) => message.match(/\(([^)]+)\)\s*$/)?.[1] ?? '';

let historyCache = null; // { repo, entries, page, done } : liste déjà chargée, pour « Retour »

/** `back` : retour depuis une version, la liste déjà chargée est reprise telle quelle. */
function historyDialog(back = false) {
  if (!syncReady()) return;
  if (!back || historyCache?.repo !== syncMeta.repo) historyCache = { repo: syncMeta.repo, entries: [], page: 0, done: false };
  const cache = historyCache;
  const status = h('p', { class: 'field-hint' });
  const list = h('div', { class: 'version-list' });
  const more = h('button', { type: 'button', class: 'btn', hidden: true }, 'Versions plus anciennes');
  const paint = () => {
    list.replaceChildren(...cache.entries.map((v, i) => h('button', { type: 'button', class: 'version-item', onclick: () => versionDialog(v, i === 0) },
      h('span', { class: 'version-date' }, versionLabel(v.date)),
      h('span', { class: 'version-meta' }, [i === 0 ? 'actuelle' : '', versionDevice(v.message)].filter(Boolean).join(' · ')))));
    more.hidden = cache.done;
  };
  const load = async () => {
    more.disabled = true;
    status.textContent = 'Chargement…';
    try {
      const next = await syncClient().history(cache.page + 1);
      cache.page += 1;
      cache.entries.push(...next);
      if (next.length < 30) cache.done = true;
      status.textContent = cache.entries.length ? 'Choisis une version pour voir ce qui a disparu depuis, et le remettre.' : 'Aucune version sur GitHub pour l’instant.';
    } catch (err) {
      status.textContent = `Impossible de lire l’historique : ${err.message}.`;
    }
    more.disabled = false;
    paint();
  };
  more.addEventListener('click', load);
  openDialog({
    title: 'Versions précédentes',
    sheet: true,
    syncSafe: true,
    body: [
      h('p', { class: 'field-hint' }, 'Chaque synchro qui change quelque chose enregistre une version de tes pages synchronisées. Les pages non synchronisées n’ont pas d’historique.'),
      status,
      list,
      more,
    ],
    actions: [{ label: 'Fermer', kind: 'primary', submit: true }],
  });
  if (cache.entries.length) { status.textContent = 'Choisis une version pour voir ce qui a disparu depuis, et le remettre.'; paint(); }
  else load();
}

/** Tous les identifiants présents sur cet appareil (pages, cartes, liens, événements). */
function presentIds() {
  const ids = new Set();
  for (const p of state.pages) {
    ids.add(p.id);
    for (const c of p.columns.flat()) {
      ids.add(c.id);
      for (const x of [...c.links, ...(c.archived ?? []), ...(c.events ?? [])]) ids.add(x.id);
    }
  }
  return ids;
}

/** Une copie de la carte, sans ce qui existe déjà ailleurs sur l'appareil. */
function cardWithout(card, ids) {
  const c = structuredClone(card);
  c.links = c.links.filter((l) => !ids.has(l.id));
  if (c.archived) c.archived = c.archived.filter((l) => !ids.has(l.id));
  if (c.events) c.events = c.events.filter((e) => !ids.has(e.id));
  return c;
}

/** Ce qui, dans une ancienne version, a disparu depuis : pages, cartes, puis liens et événements. */
function missingSince(doc) {
  const ids = presentIds();
  const out = [];
  doc.pages.forEach((page, order) => {
    if (!ids.has(page.id)) { out.push({ kind: 'page', page, order }); return; }
    page.columns.forEach((col, ci) => col.forEach((card, pos) => {
      if (!ids.has(card.id)) { out.push({ kind: 'card', page, card, ci, pos }); return; }
      card.links.forEach((link, at) => { if (!ids.has(link.id)) out.push({ kind: 'link', page, card, link, at, archived: false }); });
      (card.archived ?? []).forEach((link, at) => { if (!ids.has(link.id)) out.push({ kind: 'link', page, card, link, at, archived: true }); });
      (card.events ?? []).forEach((ev, at) => { if (!ids.has(ev.id)) out.push({ kind: 'event', page, card, ev, at }); });
    }));
  });
  return out;
}

/** Remet un élément disparu, à sa place d'alors autant que possible. */
function restoreMissing(m) {
  const ids = presentIds();
  if (m.kind === 'page') {
    const page = structuredClone(m.page);
    page.columns = page.columns.map((col) => col.filter((c) => !ids.has(c.id)).map((c) => cardWithout(c, ids)));
    page.sync = true;
    state.pages.splice(Math.min(m.order, state.pages.length), 0, page);
    if (syncMeta?.detached) { delete syncMeta.detached[page.id]; saveSyncMeta(); }
  } else if (m.kind === 'card') {
    const page = findPage(m.page.id);
    if (!page) return false;
    const col = page.columns[Math.min(m.ci, page.columnCount - 1)];
    col.splice(Math.min(m.pos, col.length), 0, cardWithout(m.card, ids));
  } else {
    const card = findCard(m.card.id)?.card;
    if (!card) return false;
    const item = structuredClone(m.kind === 'event' ? m.ev : m.link);
    const into = m.kind === 'event' ? (card.events ??= []) : m.archived ? (card.archived ??= []) : card.links;
    into.splice(Math.min(m.at, into.length), 0, item);
  }
  state = normalize(state);
  save();
  render();
  return true;
}

function missingLabel(m) {
  const where = (page, card) => `${card ? `« ${card.title || 'Sans titre'} », ` : ''}page ${page.name}`;
  if (m.kind === 'page') return [`Page « ${m.page.name} »`, summary([m.page])];
  if (m.kind === 'card') {
    const n = m.card.links.length + (m.card.events?.length ?? 0);
    return [`Carte « ${m.card.title || 'Sans titre'} »`, `${where(m.page)} · ${plural(n, m.card.events ? 'élément' : 'lien')}`];
  }
  if (m.kind === 'event') return [`${eventDateLabel(m.ev)} : ${m.ev.text || 'Sans description'}`, where(m.page, m.card)];
  return [displayTitle(m.link), `${where(m.page, m.card)}${m.archived ? ' (archives)' : ''}`];
}

/** Remplace les pages synchronisées par celles d'une ancienne version (les pages locales ne bougent pas). */
function replaceSyncedPages(pages) {
  const localIds = new Set(state.pages.filter((p) => !p.sync).map((p) => p.id));
  const queue = pages.filter((p) => !localIds.has(p.id)).map((p) => ({ ...structuredClone(p), sync: true }));
  for (const p of queue) if (syncMeta?.detached) delete syncMeta.detached[p.id];
  saveSyncMeta();
  const result = [];
  for (const p of state.pages) {
    if (!p.sync) result.push(p);
    else if (queue.length) result.push(queue.shift());
  }
  result.push(...queue);
  state = normalize({ ...state, pages: result.length ? result : [newPage('Perso')] });
}

/** Ce qui a été ajouté aux pages synchronisées depuis une version (et disparaîtrait en y revenant). */
function addedSince(doc) {
  const old = new Set();
  for (const p of doc.pages) {
    old.add(p.id);
    for (const c of p.columns.flat()) {
      old.add(c.id);
      for (const x of [...c.links, ...(c.archived ?? []), ...(c.events ?? [])]) old.add(x.id);
    }
  }
  let pages = 0; let cards = 0; let items = 0;
  for (const p of state.pages.filter((x) => x.sync)) {
    if (!old.has(p.id)) pages++;
    for (const c of p.columns.flat()) {
      if (!old.has(c.id)) cards++;
      for (const x of [...c.links, ...(c.archived ?? []), ...(c.events ?? [])]) if (!old.has(x.id)) items++;
    }
  }
  return [pages && plural(pages, 'page'), cards && plural(cards, 'carte'), items && plural(items, 'élément')].filter(Boolean);
}

async function versionDialog(version, isCurrent) {
  const status = h('p', { class: 'field-hint' }, 'Lecture de cette version…');
  const list = h('div', { class: 'version-missing' });
  const revert = h('button', { type: 'button', class: 'btn', hidden: true }, 'Revenir entièrement à cette version…');
  const label = versionLabel(version.date);
  openDialog({
    title: `Version du ${label}`,
    sheet: true,
    syncSafe: true,
    body: [status, list, revert],
    actions: [
      { label: 'Retour', fn: () => { historyDialog(true); return false; } },
      { label: 'Fermer', kind: 'primary', submit: true },
    ],
  });
  const shown = dlg.querySelector('form');
  let doc;
  try {
    const file = await syncClient().readAt(version.sha);
    if (!file) throw new Error('fichier absent de cette version');
    if (file.envelope?.kdf?.salt !== syncMeta.kdf.salt) throw new Error('elle a été chiffrée avec un autre mot de passe de synchro');
    const pages = (await unseal(syncSecrets.key, file.envelope)).pages ?? [];
    // Version écrite par une appli qui ne connaissait pas les événements : ses cartes d'événements
    // n'ont pas de liste, ce qui veut dire « pas d'information » : on garde celle d'aujourd'hui.
    const known = new Map(state.pages.flatMap((p) => p.columns.flat()).filter(isEventsCard).map((c) => [c.id, c]));
    for (const c of pages.flatMap((p) => (p.columns ?? []).flat())) {
      if (c && !Array.isArray(c.events) && known.has(c.id)) Object.assign(c, { kind: 'events', events: structuredClone(known.get(c.id).events) });
    }
    doc = pages.length ? normalize({ pages }) : { pages: [] };
  } catch (err) {
    if (dlg.querySelector('form') === shown) status.textContent = `Cette version ne peut pas être lue : ${err instanceof WrongKeyError ? 'mot de passe de synchro différent' : err.message}.`;
    return;
  }
  if (dlg.querySelector('form') !== shown) return; // fenêtre fermée ou remplacée entre-temps

  const paint = () => {
    const missing = missingSince(doc);
    status.textContent = `À cette date : ${summary(doc.pages)}. ${missing.length
      ? `${plural(missing.length, 'élément')} ${missing.length > 1 ? 'ont' : 'a'} disparu depuis :`
      : 'Rien n’a disparu depuis.'}`;
    const MAX = 100;
    list.replaceChildren(...missing.slice(0, MAX).map((m) => {
      const [main, sub] = missingLabel(m);
      return h('div', { class: 'version-row' },
        m.kind === 'link' ? iconFor(m.link) : null,
        h('span', { class: 'version-text' }, h('span', { class: 'version-main' }, main), h('span', { class: 'version-sub' }, sub)),
        h('button', {
          type: 'button', class: 'btn small',
          onclick: () => {
            if (restoreMissing(m)) toast(`${main} : remis`);
            else toast('Sa carte n’existe plus : remets d’abord la carte.');
            paint();
          },
        }, 'Remettre'));
    }), ...(missing.length > MAX ? [h('p', { class: 'field-hint' }, `… et ${missing.length - MAX} autres : « Revenir entièrement » les remet tous.`)] : []));
    revert.hidden = isCurrent && !missing.length;
  };
  paint();

  revert.addEventListener('click', () => {
    const added = addedSince(doc);
    confirmDelete({
      title: `Revenir à la version du ${label} ?`,
      lines: [
        'Tes pages synchronisées reprendront leur état de ce moment-là, sur tous tes appareils. Tes pages non synchronisées ne changent pas.',
        added.length ? `Ajouté depuis, et donc supprimé : ${added.join(', ')}.` : '',
      ],
      label: 'Revenir à cette version',
      onConfirm: () => withUndo(`Version du ${label} rétablie`, () => replaceSyncedPages(doc.pages)),
    });
  });
}

/* ---------- Archivage automatique ----------
 * Une carte peut archiver d'elle-même ses liens ajoutés depuis plus de `card.archiveAfter` jours.
 * Les liens archivés passent dans `card.archived` : hors de la carte, mais consultables,
 * restaurables, retrouvés par la recherche, sauvegardés et synchronisés. */

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDate = (t) => (t ? new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
/** Date d'ajout d'un lien, affichée au survol et dans sa fiche. */
const addedLabel = (link) => (link.addedAt ? `Ajouté le ${shortDate(link.addedAt)}` : 'Date d’ajout inconnue');

function autoArchive() {
  if (userBusy()) { setTimeout(autoArchive, 5000); return; } // une modification est en cours : plus tard
  const now = Date.now();
  const today = dayOf();
  const moved = [];
  let stamped = false;
  let pastEvents = false;
  for (const page of state.pages) {
    for (const card of page.columns.flat()) {
      // Événements : rangés dans « Événements passés » le lendemain de leur dernier jour.
      for (const ev of card.events ?? []) if (!ev.archivedAt && lastDay(ev) < today) { ev.archivedAt = now; pastEvents = true; }
      if (!card.archiveAfter) continue;
      const limit = now - card.archiveAfter * DAY_MS;
      const keep = [];
      for (const link of card.links) {
        if (!link.addedAt) { link.addedAt = now; stamped = true; } // date inconnue : on compte à partir d'aujourd'hui
        if (link.addedAt < limit) (card.archived ??= []).push({ ...link, archivedAt: now });
        else keep.push(link);
      }
      if (keep.length < card.links.length) {
        moved.push({ card, count: card.links.length - keep.length });
        card.links = keep;
      }
    }
  }
  if (!moved.length && !stamped && !pastEvents) return;
  save();
  if (!moved.length) { if (pastEvents) render(); return; }
  render();
  const total = moved.reduce((n, m) => n + m.count, 0);
  const where = moved.length === 1 ? ` dans « ${moved[0].card.title} »` : '';
  toast(`${plural(total, 'lien')} archivé${total > 1 ? 's' : ''}${where}`,
    moved.length === 1 ? { label: 'Voir', fn: () => archiveDialog(moved[0].card) } : undefined);
}

function restoreArchived(card, linkId) {
  const i = card.archived?.findIndex((l) => l.id === linkId) ?? -1;
  if (i < 0) return;
  const [link] = card.archived.splice(i, 1);
  delete link.archivedAt;
  link.addedAt = Date.now(); // sinon il repartirait aussitôt aux archives
  card.links.unshift(link); // en haut, comme un lien qu'on vient d'ajouter
  if (!card.archived.length) delete card.archived;
  save();
  render();
}

function archiveDialog(card) {
  const list = h('div', { class: 'archive-list' });
  const undoRow = h('p', { class: 'archive-undo', hidden: true });
  const clearBtn = h('button', { type: 'button', class: 'btn danger' }, 'Tout supprimer');
  let removed = null; // dernière suppression, pour « Annuler »
  const current = () => findCard(card.id)?.card ?? card;

  const paint = () => {
    const c = current();
    const items = [...(c.archived ?? [])].sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || (b.addedAt ?? 0) - (a.addedAt ?? 0));
    clearBtn.hidden = !items.length;
    list.replaceChildren(...(items.length ? items.map((l) => h('div', { class: 'archive-item' },
      h('a', { class: 'archive-link', href: safeHref(l.url), target: '_blank', rel: 'noopener noreferrer', title: l.url },
        iconFor(l), h('span', { class: 'label' }, displayTitle(l))),
      h('span', { class: 'archive-date', title: `Ajouté le ${shortDate(l.addedAt)}, archivé le ${shortDate(l.archivedAt)}` }, shortDate(l.addedAt)),
      h('button', { type: 'button', class: 'btn small', onclick: () => { restoreArchived(c, l.id); paint(); } }, 'Restaurer'),
      h('button', {
        'data-archived': l.id,
        type: 'button', class: 'icon-btn', title: 'Supprimer définitivement', 'aria-label': `Supprimer définitivement « ${displayTitle(l)} »`, html: I.trash,
        onclick: (e) => {
          const btn = e.currentTarget;
          if (btn.dataset.confirm !== '1') {
            // Premier clic : la corbeille devient « Confirmer » ; rien n'est supprimé sans ce second clic.
            paint();
            const again = list.querySelector(`[data-archived="${l.id}"]`);
            if (!again) return;
            again.dataset.confirm = '1';
            again.className = 'btn small danger';
            again.textContent = 'Confirmer';
            again.title = 'Supprimer définitivement ce lien';
            again.focus();
            return;
          }
          const i = c.archived.findIndex((x) => x.id === l.id);
          removed = { card: c, links: c.archived.splice(i, 1), at: i };
          if (!c.archived.length) delete c.archived;
          save();
          undoRow.replaceChildren(`« ${displayTitle(l)} » supprimé. `, h('button', { type: 'button', class: 'linkish', onclick: undo }, 'Annuler'));
          undoRow.hidden = false;
          paint();
        },
      })))
      : [h('p', { class: 'field-hint' }, 'Aucun lien archivé pour l’instant.')]));
  };
  const undo = () => {
    if (!removed) return;
    (removed.card.archived ??= []).splice(removed.at, 0, ...removed.links);
    removed = null;
    undoRow.hidden = true;
    save();
    paint();
  };
  clearBtn.addEventListener('click', () => {
    const c = current();
    if (clearBtn.dataset.confirm !== '1') {
      clearBtn.dataset.confirm = '1';
      const count = c.archived?.length ?? 0;
      clearBtn.textContent = count === 1 ? 'Confirmer : supprimer le lien' : `Confirmer : supprimer les ${count} liens`;
      return;
    }
    removed = { card: c, links: c.archived ?? [], at: 0 };
    delete c.archived;
    save();
    undoRow.replaceChildren(`${plural(removed.links.length, 'lien')} supprimé${removed.links.length > 1 ? 's' : ''}. `, h('button', { type: 'button', class: 'linkish', onclick: undo }, 'Annuler'));
    undoRow.hidden = false;
    clearBtn.dataset.confirm = '';
    clearBtn.textContent = 'Tout supprimer';
    paint();
  });
  paint();

  openDialog({
    title: `Archives de « ${card.title || 'Sans titre'} »`,
    sheet: true,
    body: [
      h('p', { class: 'field-hint' }, card.archiveAfter
        ? `Archivage automatique : liens ajoutés depuis plus de ${plural(card.archiveAfter, 'jour')}. Date affichée : date d’ajout.`
        : 'Archivage automatique désactivé pour cette carte (à activer dans ⋯ → Paramètres…).'),
      undoRow,
      list,
      clearBtn,
    ],
    actions: [{ label: 'Fermer', kind: 'primary', submit: true }],
  });
}

/* ---------- Doublons ----------
 * Deux adresses désignent le même lien à http/https, « www. », majuscules et « / » final près.
 * La fiche d'un lien prévient pendant la saisie, une adresse glissée depuis le navigateur aussi,
 * et menu ⋮ → Doublons… liste les adresses enregistrées plusieurs fois. */

const urlKey = (u) => String(u || '').trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '').toLowerCase();

/** Chaque lien, actif ou archivé, avec sa carte et sa page. */
function* allLinks() {
  for (const page of state.pages) {
    for (const card of page.columns.flat()) {
      for (const link of card.links) yield { page, card, link, archived: false };
      for (const link of card.archived ?? []) yield { page, card, link, archived: true };
    }
  }
}

/** Les exemplaires déjà enregistrés d'une adresse, sauf le lien `exceptId`. */
function linksWithUrl(url, exceptId) {
  const k = urlKey(url);
  return k ? [...allLinks()].filter((f) => f.link.id !== exceptId && urlKey(f.link.url) === k) : [];
}

const placeOf = ({ page, card, archived }) =>
  `${archived ? 'les archives de ' : ''}« ${card.title || 'Sans titre'} » (page ${page.name})`;

/** « Déjà dans « Outils » (page Pro). », ou '' si l'adresse n'est enregistrée nulle part. */
function duplicateNote(found) {
  if (!found.length) return '';
  const more = found.length - 1;
  return `Déjà dans ${placeOf(found[0])}${more ? `, et à ${more === 1 ? '1 autre endroit' : `${more} autres endroits`}` : ''}.`;
}

function duplicateGroups() {
  const groups = new Map();
  for (const f of allLinks()) {
    const k = urlKey(f.link.url);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

function duplicatesHint() {
  const n = duplicateGroups().length;
  return n ? plural(n, 'adresse') : 'aucun';
}

/** Affiche un lien dans sa carte, ou ouvre les archives de la carte s'il y est rangé. */
function showLink({ page, card, link, archived }) {
  dlg.close();
  if (archived) { archiveDialog(card); return; }
  if (state.activePage !== page.id) setActivePage(page.id);
  if (card.collapsed) { card.collapsed = false; save(); render(); }
  flash(link.id);
}

function duplicatesDialog() {
  const list = h('div', { class: 'dup-list' });
  const undoRow = h('p', { class: 'archive-undo', hidden: true });
  let removed = null; // dernière suppression, pour « Annuler »

  const remove = (f) => {
    const from = f.archived ? f.card.archived : f.card.links;
    const at = from?.findIndex((l) => l.id === f.link.id) ?? -1;
    if (at < 0) return;
    from.splice(at, 1);
    if (f.archived && !from.length) delete f.card.archived;
    removed = { ...f, at };
    save();
    render();
    undoRow.replaceChildren(`« ${displayTitle(f.link)} » supprimé de ${placeOf(f)}. `,
      h('button', { type: 'button', class: 'linkish', onclick: undo }, 'Annuler'));
    undoRow.hidden = false;
    paint();
  };
  const undo = () => {
    const r = removed;
    if (!r) return;
    removed = null;
    undoRow.hidden = true;
    const card = findCard(r.card.id)?.card;
    if (card) {
      const into = r.archived ? (card.archived ??= []) : card.links;
      into.splice(Math.min(r.at, into.length), 0, r.link);
      save();
      render();
    }
    paint();
  };

  const paint = () => {
    const groups = duplicateGroups();
    list.replaceChildren(...(groups.length ? groups.map((group) => h('div', { class: 'dup-group' },
      h('div', { class: 'dup-head' }, iconFor(group[0].link),
        h('span', { class: 'dup-title' }, displayTitle(group[0].link)),
        h('span', { class: 'dup-url', title: group[0].link.url }, group[0].link.url.replace(/^https?:\/\/(www\.)?/i, ''))),
      group.map((f) => h('div', { class: 'dup-item' },
        h('span', { class: 'dup-where' }, `${f.page.name} › ${f.card.title || 'Sans titre'}${f.archived ? ' (archives)' : ''}`),
        h('span', { class: 'archive-date', title: addedLabel(f.link) }, shortDate(f.link.addedAt)),
        h('button', { type: 'button', class: 'btn small', onclick: () => showLink(f) }, 'Voir'),
        h('button', {
          type: 'button', class: 'icon-btn', 'data-dup': f.link.id, title: 'Supprimer cet exemplaire',
          'aria-label': `Supprimer l’exemplaire de ${placeOf(f)}`, html: I.trash,
          onclick: (e) => {
            if (e.currentTarget.dataset.confirm === '1') { remove(f); return; }
            // Premier clic : la corbeille devient « Confirmer » ; rien n'est supprimé sans ce second clic.
            paint();
            const again = list.querySelector(`[data-dup="${f.link.id}"]`);
            if (!again) return;
            again.dataset.confirm = '1';
            again.className = 'btn small danger';
            again.textContent = 'Confirmer';
            again.title = `Supprimer cet exemplaire de ${placeOf(f)}`;
            again.focus();
          },
        })))))
      : [h('p', { class: 'field-hint' }, 'Aucun doublon : chaque adresse n’est enregistrée qu’une fois.')]));
  };
  paint();

  const synced = syncReady() && state.pages.some((p) => p.sync);
  openDialog({
    title: 'Doublons',
    sheet: true,
    body: [
      h('p', { class: 'field-hint' }, 'Les adresses enregistrées plusieurs fois, liens archivés compris. « Voir » montre le lien dans sa carte.'),
      synced ? h('p', { class: 'field-hint' }, 'Supprimer un exemplaire d’une page synchronisée le supprime aussi sur tes autres appareils.') : null,
      undoRow,
      list,
    ],
    actions: [{ label: 'Fermer', kind: 'primary', submit: true }],
  });
}

/* ---------- Événements ----------
 * Une carte d'événements (`kind: 'events'`) liste des dates à ne pas oublier (astreinte, mise en
 * production…) : une date, une date de fin facultative, une description. Elle les montre par date,
 * avec « Demain », « Aujourd'hui » ou « En cours », prévient la veille et le jour même (voir Rappels),
 * et range chaque événement dans « Événements passés » le lendemain de son dernier jour. */

const isLinkCard = (c) => !!c && c.kind !== 'events';
const isEventsCard = (c) => c?.kind === 'events';
const lastDay = (ev) => ev.end || ev.date;
const byDate = (a, b) => a.date.localeCompare(b.date) || lastDay(a).localeCompare(lastDay(b)) || a.text.localeCompare(b.text);
const upcomingEvents = (card) => (card.events ?? []).filter((e) => !e.archivedAt).sort(byDate);
const addToCard = (card) => (card.kind === 'events' ? eventDialog({ cardId: card.id }) : linkDialog({ cardId: card.id }));

function findEvent(id) {
  for (const page of state.pages) {
    for (const card of page.columns.flat()) {
      const index = card.events?.findIndex((e) => e.id === id) ?? -1;
      if (index >= 0) return { page, card, index, ev: card.events[index] };
    }
  }
  return null;
}

/** « ven. 19 déc. », ou « 22 → 29 déc. » pour plusieurs jours (l'année si ce n'est pas celle-ci). */
function eventDateLabel(ev) {
  const year = new Date().getFullYear();
  const opts = (x, more = {}) => ({ day: 'numeric', month: 'short', ...(x.getFullYear() !== year ? { year: 'numeric' } : {}), ...more });
  const d = parseDay(ev.date);
  if (!ev.end) return d.toLocaleDateString('fr-FR', opts(d, { weekday: 'short' }));
  const e = parseDay(ev.end);
  const sameMonth = d.getMonth() === e.getMonth() && d.getFullYear() === e.getFullYear();
  return `${sameMonth ? d.getDate() : d.toLocaleDateString('fr-FR', opts(d))} → ${e.toLocaleDateString('fr-FR', opts(e))}`;
}

function eventStatus(ev, today = dayOf()) {
  if (ev.date === today) return { label: 'Aujourd’hui', cls: 'today' };
  if (ev.date < today && today <= lastDay(ev)) return { label: 'En cours', cls: 'today' };
  const n = daysBetween(today, ev.date);
  if (n === 1) return { label: 'Demain', cls: 'soon' };
  if (n > 1 && n <= 7) return { label: `Dans ${n} j`, cls: 'later' };
  return null;
}

function renderEvent(ev, today) {
  const st = eventStatus(ev, today);
  const text = ev.text || 'Sans description';
  return h('button', { type: 'button', class: 'event' + (st ? ` ${st.cls}` : ''), 'data-id': ev.id, title: `${eventDateLabel(ev)} : ${text}\nModifier l’événement` },
    h('span', { class: 'ev-date' }, eventDateLabel(ev)),
    h('span', { class: 'ev-text' }, text),
    st ? h('span', { class: 'ev-badge' }, st.label) : null);
}

function renderEventsCard(card) {
  const today = dayOf();
  const upcoming = upcomingEvents(card);
  const first = upcoming[0] && eventStatus(upcoming[0], today);
  return h('section', {
    class: 'card card-events' + (card.collapsed ? ' collapsed' : ''),
    'data-id': card.id,
    'data-kind': 'events',
    style: { '--icon': `${card.iconSize}px`, '--text-size': `${card.textSize}px` },
  },
    h('header', { class: 'card-head' },
      h('button', { type: 'button', class: 'icon-btn chev', title: card.collapsed ? 'Déplier' : 'Replier', 'aria-expanded': String(!card.collapsed), html: I.chevron }),
      h('h2', { class: 'card-title' }, card.title || 'Sans titre'),
      card.collapsed ? h('span', { class: 'count' + (first ? ` ev-${first.cls}` : ''), title: first ? `${first.label} : ${upcoming[0].text}` : '' }, upcoming.length) : null,
      h('span', { class: 'card-actions' },
        h('button', { type: 'button', class: 'icon-btn card-add', title: 'Ajouter un événement', 'aria-label': 'Ajouter un événement', html: I.plus }),
        h('button', { type: 'button', class: 'icon-btn card-menu', title: 'Options de la carte', 'aria-label': 'Options de la carte', html: I.dots }))),
    card.collapsed ? null : h('div', { class: 'events' },
      upcoming.length ? upcoming.map((ev) => renderEvent(ev, today)) : h('p', { class: 'events-empty' }, 'Aucun événement à venir.')),
    // Des liens arrivés là par une ancienne version de l'appli : on les montre plutôt que les cacher.
    card.collapsed || !card.links.length ? null : h('div', { class: 'links list' }, card.links.map(renderLink)),
    card.collapsed ? null : h('button', { type: 'button', class: 'add-link' }, h('span', { class: 'i', html: I.plus }), 'Ajouter un événement'));
}

function openEventsCardMenu(anchor, card) {
  const past = card.events.filter((e) => e.archivedAt).length;
  openMenu(anchor, [
    { label: 'Ajouter un événement', icon: I.plus, fn: () => eventDialog({ cardId: card.id }) },
    { label: 'Paramètres…', icon: I.sliders, fn: () => cardSettings(card) },
    { label: 'Rappels…', icon: I.bell, hint: remindersHint(), fn: remindersDialog },
    { label: 'Liens d’ajout…', icon: I.link, hint: 'pour Claude', fn: addLinksDialog },
    { label: `Événements passés (${past})…`, icon: I.archive, fn: () => pastEventsDialog(card) },
    '-',
    { label: 'Supprimer la carte…', icon: I.trash, danger: true, fn: () => confirmDeleteCard(card) },
  ]);
}

const EVENT_CARD_KEY = 'favoris:event-card'; // dernière carte d'événements utilisée

/** Fiche d'un événement. `prefill` { text, date, end } : valeurs proposées (lien d'ajout) ; `note` : un
 * message en tête. Sans carte d'événements, une carte « Événements » est créée à l'enregistrement. */
function eventDialog({ eventId, cardId, prefill = {}, note = '', onDone } = {}) {
  let added = false; // pour `onDone` : fiche fermée après un enregistrement, ou sans
  const found = eventId ? findEvent(eventId) : null;
  const ev = found?.ev;
  const cards = state.pages.flatMap((p) => p.columns.flat().filter(isEventsCard).map((c) => ({ page: p, card: c })));
  if (eventId && !ev) return;
  const lastUsed = localStorage.getItem(EVENT_CARD_KEY);
  const defaultCard = found?.card.id ?? [cardId, lastUsed].find((id) => isEventsCard(findCard(id)?.card)) ?? cards[0]?.card.id;
  const textIn = h('input', { type: 'text', value: ev?.text ?? prefill.text ?? '', placeholder: 'Ex. : Astreinte, MEP v4.2, rendez-vous…', autofocus: !ev, maxlength: 300 });
  const dateIn = h('input', { type: 'date', value: ev?.date ?? prefill.date ?? '' });
  const endIn = h('input', { type: 'date', value: ev?.end ?? prefill.end ?? '', min: ev?.date ?? prefill.date ?? '' });
  const err = h('p', { class: 'field-error', hidden: true });
  dateIn.addEventListener('change', () => { endIn.min = dateIn.value; err.hidden = true; });
  endIn.addEventListener('change', () => { err.hidden = true; });
  const cardIn = cards.length > 1
    ? h('select', null, cards.map(({ page, card }) => h('option', { value: card.id, selected: card.id === defaultCard }, `${card.title || 'Sans titre'} (page ${page.name})`)))
    : null;
  const say = (text, input) => { err.textContent = text; err.hidden = false; input.focus(); return false; };

  openDialog({
    title: ev ? 'Modifier l’événement' : 'Nouvel événement',
    body: [
      note ? h('p', { class: 'dlg-note' }, note) : null,
      field('Description', textIn),
      h('div', { class: 'row-2' }, field('Date', dateIn), field('Jusqu’au', endIn)),
      h('p', { class: 'field-hint' }, '« Jusqu’au » est facultatif : le dernier jour d’une astreinte, de congés… Rappel la veille et le jour même.'),
      err,
      cardIn ? field('Carte', cardIn) : null,
      cards.length ? null : h('p', { class: 'field-hint' }, `Une carte « Événements » sera créée sur la page ${currentPage().name}.`),
      ev?.archivedAt ? h('p', { class: 'dlg-note' }, 'Événement passé : avec une date à venir, il revient dans la carte.') : null,
    ],
    actions: [
      ev && { label: 'Supprimer…', kind: 'danger', fn: () => confirmDeleteEvent(ev) },
      { label: 'Annuler' },
      {
        label: ev ? 'Enregistrer' : 'Ajouter',
        kind: 'primary',
        submit: true,
        fn: () => {
          const date = dateIn.value;
          let end = endIn.value;
          if (!validDay(date)) return say('Indique la date.', dateIn);
          if (end && !validDay(end)) return say('Date de fin invalide.', endIn);
          if (end && end < date) return say('Le dernier jour doit venir après le premier.', endIn);
          if (end === date) end = '';
          let target = findCard(cardIn?.value ?? defaultCard)?.card;
          if (!target && !cards.length) {
            target = Object.assign(newCard('Événements', currentPage().columns.flat().find(isLinkCard)), { kind: 'events', events: [] });
            lightestColumn(currentPage()).push(target);
          }
          if (!isEventsCard(target)) return false;
          localStorage.setItem(EVENT_CARD_KEY, target.id);
          const text = textIn.value.trim().slice(0, 300);
          let saved = ev;
          if (ev) {
            Object.assign(ev, { date, text });
            if (end) ev.end = end; else delete ev.end;
            if (found.card.id !== target.id) {
              found.card.events.splice(found.index, 1);
              target.events.push(ev);
            }
          } else {
            saved = { id: uid(), date, text, ...(end ? { end } : {}) };
            target.events.push(saved);
          }
          const past = lastDay(saved) < dayOf();
          if (past) saved.archivedAt ??= Date.now();
          else delete saved.archivedAt;
          target.collapsed = false;
          remindersSeen(saved); // un rappel déjà dû : on vient justement de le saisir
          save();
          render();
          if (past) toast(`Date passée : rangé dans les événements passés de « ${target.title || 'Sans titre'} »`);
          else flash(saved.id);
          added = true;
          return true;
        },
      },
    ].filter(Boolean),
    onClose: () => onDone?.(added),
  });
}

function confirmDeleteEvent(ev) {
  const f = findEvent(ev.id);
  if (!f) return false;
  const name = ev.text || eventDateLabel(ev);
  return confirmDelete({
    title: `Supprimer l’événement « ${name} » ?`,
    lines: [`${eventDateLabel(ev)}, carte « ${f.card.title || 'Sans titre'} ».`, syncedNote(f.page, 'Il est')],
    label: 'Supprimer l’événement',
    onConfirm: () => withUndo(`Événement « ${name} » supprimé`, () => {
      const g = findEvent(ev.id);
      if (g) g.card.events.splice(g.index, 1);
    }),
  });
}

/* Lien d'ajout : ./?evenement=MEP%20v4.2&date=2026-12-20&fin=2026-12-27&carte=Astreintes ouvre la fiche
 * « Nouvel événement » déjà remplie. Un assistant (Claude…) peut ainsi proposer un événement par un
 * lien : rien n'est ajouté sans « Ajouter ». `fin` et `carte` sont facultatifs ; dates AAAA-MM-JJ
 * (ou JJ/MM/AAAA). */

const appBase = () => new URL('./', location.href).href;

function linkDay(s) {
  const t = String(s ?? '').trim();
  if (validDay(t)) return t;
  const m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const d = m ? `${m[3]}-${pad2(m[2])}-${pad2(m[1])}` : '';
  return validDay(d) ? d : '';
}

function handleEventLink() {
  const params = new URLSearchParams(location.search);
  if (!params.has('evenement') && !params.has('date')) return;
  history.replaceState(null, '', location.pathname + location.hash); // un rechargement ne la rouvre pas
  const text = (params.get('evenement') ?? '').trim().slice(0, 300);
  const rawDate = (params.get('date') ?? '').trim();
  const date = linkDay(rawDate);
  const end = linkDay(params.get('fin'));
  const cards = state.pages.flatMap((p) => p.columns.flat().filter(isEventsCard));
  const wanted = fold((params.get('carte') ?? '').trim());
  const card = wanted ? cards.find((c) => fold(c.title || '') === wanted) : null;
  const notes = ['Événement proposé par un lien : vérifie-le, puis « Ajouter ».'];
  if (rawDate && !date) notes.push(`Date illisible dans le lien : « ${rawDate} ».`);
  if (wanted && !card && cards.length) notes.push(`Pas de carte « ${params.get('carte')} » : choisis-en une.`);
  const same = date && cards.flatMap((c) => c.events.map((e) => ({ c, e }))).find(({ e }) => e.date === date && fold(e.text) === fold(text));
  if (same) notes.push(`Il existe déjà dans « ${same.c.title || 'Sans titre'} »${same.e.archivedAt ? ' (événements passés)' : ''}.`);
  eventDialog({ cardId: card?.id, prefill: { text, date, end }, note: notes.join(' '), onDone: closeLinkTab });
}

/* Lien d'ajout d'un ticket au backlog : ./?backlog=<adresse du ticket>&titre=<description> ouvre la
 * fiche « Ajouter un lien » remplie, dans la carte « Backlog » (ou `&carte=` : une autre carte de
 * liens). Claude rédige la description d'après le ticket. Sans cette carte, elle est créée sur la page
 * affichée au moment d'« Ajouter ». */
function handleBacklogLink() {
  const params = new URLSearchParams(location.search);
  if (!params.has('backlog')) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const raw = (params.get('backlog') ?? '').trim();
  const url = normalizeUrl(raw);
  const title = (params.get('titre') ?? '').trim().slice(0, 200);
  const name = (params.get('carte') ?? '').trim().slice(0, 80) || 'Backlog';
  const card = state.pages.flatMap((p) => p.columns.flat()).filter(isLinkCard).find((c) => fold(c.title || '') === fold(name));
  const notes = ['Ticket proposé par un lien : vérifie-le, puis « Ajouter ».'];
  if (raw && !url) notes.push(`Adresse illisible dans le lien : « ${raw.slice(0, 120)} ».`);
  linkDialog({ url: url || raw, title, cardId: card?.id, note: notes.join(' '), newCardTitle: card ? '' : name, onDone: closeLinkTab });
}

/* Un lien d'ajout cliqué dans une autre appli (l'appli Claude…) s'ouvre dans un nouvel onglet du
 * navigateur, pas dans l'appli installée. Une fois la fiche fermée, cet onglet se ferme tout seul :
 * l'appli installée, déjà ouverte, a les mêmes données et montre déjà l'ajout. Jamais dans l'appli
 * installée. C'est le navigateur qui décide : il ne laisse fermer qu'un onglet tout neuf (une seule
 * page dans son historique) ; sinon, l'onglet reste ouvert, avec le message. */
function closeLinkTab(added) {
  if (matchMedia('(display-mode: standalone)').matches) return;
  toast(added ? 'Ajouté dans Favoris ✓ : cet onglet se ferme…' : 'Rien n’a été ajouté : cet onglet se ferme…');
  setTimeout(() => {
    window.close();
    setTimeout(() => toast(added ? 'Ajouté dans Favoris ✓ : tu peux fermer cet onglet.' : 'Rien n’a été ajouté : tu peux fermer cet onglet.'), 400);
  }, added ? 1300 : 700);
}

/** Aide des liens d'ajout (événement, ticket du backlog), avec les consignes à donner à Claude. */
function addLinksDialog() {
  const base = appBase();
  const example = `${base}?evenement=${encodeURIComponent('MEP v4.2')}&date=${addDays(dayOf(), 7)}`;
  const range = `${base}?evenement=${encodeURIComponent('Astreinte')}&date=${addDays(dayOf(), 14)}&fin=${addDays(dayOf(), 20)}`;
  const ticket = `${base}?backlog=${encodeURIComponent('https://tickets.example/PROJ-123')}&titre=${encodeURIComponent('PROJ-123 · Export CSV en erreur')}`;
  const brief = [
    'Liens d’ajout pour mon appli Favoris : tu me donnes un lien cliquable, je vérifie la fiche qui s’ouvre, puis je l’ajoute.',
    `1. Événement (astreinte, MEP, rendez-vous…) : ${base}?evenement=DESCRIPTION&date=AAAA-MM-JJ`
      + ' ; ajoute &fin=AAAA-MM-JJ pour plusieurs jours (dernier jour inclus), et &carte=TITRE seulement si je nomme une carte. Sans année, prends la prochaine date à venir.',
    `2. Ticket pour mon backlog, seulement quand je dis que c’est pour le backlog : ${base}?backlog=ADRESSE_DU_TICKET&titre=DESCRIPTION`
      + ', où DESCRIPTION est un titre court que tu rédiges d’après le contenu du ticket (l’essentiel en quelques mots, comme un titre de session, précédé de sa référence si elle existe) ; &carte=TITRE seulement si je nomme une autre carte que Backlog.',
    'Encode chaque valeur, adresse du ticket comprise (%20 pour un espace, %3A%2F%2F pour « :// »…). Un lien par événement ou par ticket.',
  ].join('\n');
  openDialog({
    title: 'Liens d’ajout pour Claude',
    sheet: true,
    body: [
      h('p', null, 'Ces liens ouvrent une fiche déjà remplie : il reste à vérifier, puis « Ajouter ». Rien n’est ajouté sans toi.'),
      h('h4', { class: 'dlg-sub' }, 'Un événement'),
      h('a', { class: 'link-example', href: example }, example),
      h('ul', { class: 'help-list' },
        h('li', null, h('strong', null, 'evenement'), ' : la description.'),
        h('li', null, h('strong', null, 'date'), ' : le jour, AAAA-MM-JJ (ou JJ/MM/AAAA).'),
        h('li', null, h('strong', null, 'fin'), ' (facultatif) : le dernier jour, pour une astreinte ou des congés.'),
        h('li', null, h('strong', null, 'carte'), ' (facultatif) : le titre de la carte d’événements.')),
      h('a', { class: 'link-example', href: range }, range),
      h('h4', { class: 'dlg-sub' }, 'Un ticket dans le backlog'),
      h('a', { class: 'link-example', href: ticket }, ticket),
      h('ul', { class: 'help-list' },
        h('li', null, h('strong', null, 'backlog'), ' : l’adresse du ticket.'),
        h('li', null, h('strong', null, 'titre'), ' : la description, rédigée par Claude d’après le ticket.'),
        h('li', null, h('strong', null, 'carte'), ' (facultatif) : une autre carte que « Backlog ». Sans cette carte, elle est créée à l’ajout.')),
      h('p', { class: 'field-hint' }, 'Pour que Claude te prépare ces liens, colle-lui ces consignes (ou mets-les dans ses instructions) :'),
      h('p', { class: 'link-example brief' }, brief),
    ],
    actions: [
      { label: 'Copier les consignes', fn: () => { navigator.clipboard.writeText(brief).then(() => toast('Consignes copiées'), () => toast('Copie impossible')); return false; } },
      { label: 'Fermer', kind: 'primary', submit: true },
    ],
  });
}

/** Corbeille en deux temps : le premier clic la change en « Confirmer », le second appelle `onConfirm`. */
function twoStepTrash(label, onConfirm) {
  const btn = h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, html: I.trash });
  btn.addEventListener('click', () => {
    if (btn.dataset.confirm === '1') { onConfirm(); return; }
    btn.dataset.confirm = '1';
    btn.className = 'btn small danger';
    btn.textContent = 'Confirmer';
    btn.focus();
  });
  return btn;
}

function pastEventsDialog(card) {
  const list = h('div', { class: 'archive-list' });
  const undoRow = h('p', { class: 'archive-undo', hidden: true });
  const clear = h('div');
  let removed = null; // dernière suppression, pour « Annuler »
  const current = () => findCard(card.id)?.card ?? card;
  const pastOf = (c) => c.events.filter((e) => e.archivedAt).sort((a, b) => -byDate(a, b));

  const remove = (evs) => {
    const c = current();
    removed = { card: c, items: evs.map((ev) => ({ ev, at: c.events.indexOf(ev) })) };
    c.events = c.events.filter((e) => !evs.includes(e));
    save();
    render();
    const what = evs.length === 1 ? `« ${evs[0].text || eventDateLabel(evs[0])} » supprimé` : `${plural(evs.length, 'événement')} supprimés`;
    undoRow.replaceChildren(`${what}. `, h('button', { type: 'button', class: 'linkish', onclick: undo }, 'Annuler'));
    undoRow.hidden = false;
    paint();
  };
  const undo = () => {
    if (!removed) return;
    const c = findCard(removed.card.id)?.card;
    if (c) for (const { ev, at } of removed.items) c.events.splice(Math.min(at, c.events.length), 0, ev);
    removed = null;
    undoRow.hidden = true;
    save();
    render();
    paint();
  };
  const paint = () => {
    const items = pastOf(current());
    list.replaceChildren(...(items.length ? items.map((ev) => h('div', { class: 'archive-item' },
      h('span', { class: 'ev-past' }, h('span', { class: 'ev-date' }, eventDateLabel(ev)), h('span', { class: 'ev-text' }, ev.text || 'Sans description')),
      h('button', { type: 'button', class: 'btn small', onclick: () => eventDialog({ eventId: ev.id }) }, 'Modifier'),
      twoStepTrash(`Supprimer « ${ev.text || eventDateLabel(ev)} »`, () => remove([ev]))))
      : [h('p', { class: 'field-hint' }, 'Aucun événement passé pour l’instant.')]));
    const all = twoStepTrash('Supprimer tous les événements passés', () => remove(pastOf(current())));
    all.className = 'btn danger';
    all.textContent = 'Tout supprimer';
    clear.replaceChildren(...(items.length ? [all] : []));
  };
  paint();

  openDialog({
    title: `Événements passés de « ${card.title || 'Sans titre'} »`,
    sheet: true,
    body: [
      h('p', { class: 'field-hint' }, 'Un événement arrive ici le lendemain de son dernier jour. « Modifier » permet de lui donner une nouvelle date.'),
      undoRow,
      list,
      clear,
    ],
    actions: [{ label: 'Fermer', kind: 'primary', submit: true }],
  });
}

/* ---------- Rappels des événements ----------
 * La veille et le jour même d'un événement, une notification (« Demain : … », « Aujourd'hui : … »).
 * - Favoris ouvert ou rouvert : l'appli demande au service worker de montrer les rappels dus, une
 *   fois chacun ; sans notifications autorisées, un message dans l'appli.
 * - Favoris fermé : une tâche planifiée GitHub Actions du dépôt de synchro envoie chaque matin une
 *   notification vide (« push ») aux appareils qui ont un rappel ce jour-là. Le service worker se
 *   réveille, relit les événements (sa copie locale, et le fichier synchronisé) et montre les
 *   rappels. Le dépôt ne reçoit que les jours concernés (favoris-push.json, en clair), jamais les
 *   descriptions ; la clé privée qui signe ces envois y est aussi, elle ne permet que d'envoyer ces
 *   notifications vides. */

const REMINDED_KEY = 'favoris:reminded'; // rappels déjà montrés dans l'appli, faute de notifications
const DEVICE_KEY = 'favoris:device';
const WORKFLOW_PATH = '.github/workflows/favoris-rappels.yml';
const SCRIPT_PATH = 'favoris-rappels.mjs';
const PUSH_SUBJECT = location.protocol === 'https:' ? new URL('./', location.href).href : 'mailto:favoris@example.invalid';

const notificationsOn = () => 'Notification' in window && Notification.permission === 'granted';
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window;
const allUpcomingEvents = () => state.pages.flatMap((p) => p.columns.flat().filter(isEventsCard).flatMap(upcomingEvents));
const recent = (map) => Object.fromEntries(Object.entries(map).filter(([, t]) => Date.now() - t < 30 * DAY_MS));

function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) { id = uid(); localStorage.setItem(DEVICE_KEY, id); }
  return id;
}

/** Les rappels dus aujourd'hui : la veille et le jour même du premier jour de chaque événement. */
function dueReminders(events, today = dayOf()) {
  const tomorrow = addDays(today, 1);
  const out = [];
  for (const ev of events) {
    const what = ev.text || 'événement';
    if (ev.date === tomorrow) out.push({ key: `${ev.id}:veille:${ev.date}`, title: `Demain : ${what}` });
    else if (ev.date === today) out.push({ key: `${ev.id}:jour:${ev.date}`, title: `Aujourd’hui : ${what}` });
  }
  return out;
}

/** Les jours où cet appareil a un rappel (`days`), dont ceux des pages synchronisées (`shared`). */
function reminderDays() {
  const days = new Set();
  const shared = new Set();
  for (const page of state.pages) {
    for (const ev of page.columns.flat().filter(isEventsCard).flatMap(upcomingEvents)) {
      for (const d of [addDays(ev.date, -1), ev.date]) {
        days.add(d);
        if (page.sync) shared.add(d);
      }
    }
  }
  const list = (set) => [...set].sort().slice(0, 60);
  return { days: list(days), shared: list(shared) };
}

/* Copie des événements à venir pour le service worker (qui n'a pas accès au localStorage), avec de
 * quoi relire le fichier synchronisé s'il est réveillé appli fermée. */
let mirrored = '';
async function mirrorReminders() {
  const events = allUpcomingEvents().map(({ id, date, end, text }) => ({ id, date, end: end ?? '', text }));
  const data = { events, repo: syncMeta?.repo ?? '', api: GITHUB_API };
  const json = JSON.stringify(data);
  if (json === mirrored) return;
  await idb('readwrite', (store) => store.put(data, 'reminders'));
  mirrored = json;
}

/** Ce qui est déjà dû pour cet événement ne sera pas rappelé : on vient de le saisir. */
function remindersSeen(ev) {
  const keys = dueReminders([ev]).map((r) => r.key);
  if (!keys.length) return;
  const done = readJson(REMINDED_KEY, {});
  for (const k of keys) done[k] = Date.now();
  localStorage.setItem(REMINDED_KEY, JSON.stringify(recent(done)));
  idb('readwrite', (store) => {
    const req = store.get('notified');
    req.onsuccess = () => {
      const seen = req.result ?? {};
      for (const k of keys) seen[k] = Date.now();
      store.put(recent(seen), 'notified');
    };
    return req;
  }).catch(() => {});
}

let reminderDay = dayOf();
async function checkReminders() {
  if (dayOf() !== reminderDay) { reminderDay = dayOf(); if (!userBusy()) render(); } // minuit passé : « Demain » devient « Aujourd'hui »
  await mirrorReminders().catch(() => {});
  const due = dueReminders(allUpcomingEvents());
  if (!due.length) return;
  if (notificationsOn()) {
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
    if (reg?.active) { reg.active.postMessage({ type: 'remind' }); return; }
  }
  // Sans notifications : un message dans l'appli, une fois par rappel.
  const done = readJson(REMINDED_KEY, {});
  const fresh = due.filter((r) => !done[r.key]);
  if (!fresh.length) return;
  for (const r of fresh) done[r.key] = Date.now();
  localStorage.setItem(REMINDED_KEY, JSON.stringify(recent(done)));
  toast(fresh.map((r) => r.title).join(' · '), { label: 'OK', fn: () => {} }, { sticky: true });
  $('#toast').dataset.kind = 'reminder';
}

function remindersHint() {
  if (syncMeta?.push?.endpoint) return 'appli fermée';
  return notificationsOn() ? 'appli ouverte' : 'désactivés';
}

/* La tâche planifiée du dépôt de synchro, à ajouter une fois (la clé d'accès de l'appli n'a pas le
 * droit d'écrire les fichiers de .github/workflows), et le script qu'elle lance, que l'appli écrit et
 * met à jour elle-même. Deux horaires, une heure d'écart : un seul tombe à 7 h 45 heure locale,
 * en hiver comme en été. */
const WORKFLOW_YAML = `# Rappels des événements de Favoris : chaque matin vers 7 h 45 (heure de tes appareils), une
# notification aux appareils qui ont un événement le lendemain ou le jour même.
# Le script favoris-rappels.mjs est écrit et tenu à jour par l'appli Favoris.
name: Rappels Favoris
on:
  schedule:
    - cron: '45 5 * * *'
    - cron: '45 6 * * *'
  workflow_dispatch:
permissions:
  contents: read
jobs:
  rappels:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
      - run: node favoris-rappels.mjs
        env:
          SCHEDULE: \${{ github.event.schedule }}
`;

const REMINDER_SCRIPT = String.raw`// Favoris : rappels des événements, lancé par la tâche planifiée « Rappels Favoris » de ce dépôt
// (.github/workflows/favoris-rappels.yml). Écrit et tenu à jour par l'appli Favoris : ne pas le
// modifier ici. Il envoie une notification vide aux appareils qui ont un rappel aujourd'hui ; chaque
// appareil montre lui-même ses rappels, d'après ses événements (jamais envoyés ici en clair).
import { readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';

const HOUR = 7; // heure locale de l'envoi prévu (7 h 45 : voir les horaires de la tâche)
const push = JSON.parse(readFileSync(new URL('./favoris-push.json', import.meta.url), 'utf8'));
const key = createPrivateKey({ key: push.vapid.privateKey, format: 'jwk' });
const b64url = (data) => Buffer.from(data).toString('base64url');

/** En-tête VAPID (RFC 8292) : un jeton signé avec la clé privée des rappels. */
function vapid(endpoint) {
  const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: push.vapid.subject }));
  const sig = sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + body + '.' + b64url(sig) + ', k=' + push.vapid.publicKey;
}

/** Jour (AAAA-MM-JJ) et heure locaux d'un instant, dans un fuseau horaire. */
function local(date, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { day: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour) };
}

// Heure prévue de cette exécution (GitHub en retarde parfois le départ) ; aucune : lancement à la main.
const m = (process.env.SCHEDULE || '').match(/^(\d+) (\d+) /);
const now = new Date();
const planned = m ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Number(m[2]), Number(m[1]))) : null;
const devices = Object.entries(push.devices || {});
const shared = new Set(devices.flatMap(([, d]) => d.shared || []));

let sent = 0;
for (const [id, device] of devices) {
  if (planned) {
    const t = local(planned, device.tz || 'Europe/Paris');
    if (t.hour !== HOUR || !((device.days || []).includes(t.day) || shared.has(t.day))) continue;
  }
  try {
    const res = await fetch(device.endpoint, { method: 'POST', headers: { Authorization: vapid(device.endpoint), TTL: '43200', Urgency: 'high' } });
    console.log((device.name || id) + ' : ' + res.status + (res.ok ? '' : ' ' + (await res.text()).slice(0, 200)));
    if (res.ok) sent += 1;
  } catch (err) {
    console.log((device.name || id) + ' : ' + err.message);
  }
}
console.log(planned ? sent + ' rappel(s) envoyé(s).' : sent + ' notification(s) d’essai envoyée(s).');
`;
const SCRIPT_SIG = hashText(REMINDER_SCRIPT);

async function ensureReminderScript(client) {
  const file = await client.readText(SCRIPT_PATH);
  if (file?.text !== REMINDER_SCRIPT) await client.writeText(SCRIPT_PATH, REMINDER_SCRIPT, file?.sha, 'Favoris : script des rappels');
}

async function newVapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: b64url(raw), privateKey: { kty, crv, x, y, d }, subject: PUSH_SUBJECT };
}

/** Active les rappels appli fermée sur cet appareil : clés communes, abonnement, script, entrée. */
async function enablePush() {
  if (!notificationsOn() && (await Notification.requestPermission()) !== 'granted') throw new Error('les notifications sont refusées sur cet appareil');
  const reg = await navigator.serviceWorker.ready;
  const client = syncClient();
  let file = await client.readPush();
  let data = file?.data ?? { app: 'favoris-push', v: 1, devices: {} };
  if (!data.vapid) {
    data = { ...data, vapid: await newVapidKeys() };
    try {
      await client.writePush(data, file?.sha);
    } catch (err) {
      if (err.status !== 409) throw err;
      data = (await client.readPush()).data; // un autre appareil vient de les créer : on prend les siennes
    }
  }
  let sub = await reg.pushManager.getSubscription();
  const subKey = sub?.options?.applicationServerKey;
  if (sub && (!subKey || b64url(new Uint8Array(subKey)) !== data.vapid.publicKey)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(data.vapid.publicKey) });
  syncMeta.push = { endpoint: sub.endpoint };
  saveSyncMeta();
  await mirrorReminders();
  await updatePush(true);
}

async function disablePush() {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
  await (await reg?.pushManager?.getSubscription().catch(() => null))?.unsubscribe().catch(() => {});
  if (syncReady()) {
    const client = syncClient();
    for (let attempt = 0; attempt < 4; attempt++) {
      const file = await client.readPush();
      if (!file?.data?.devices?.[deviceId()]) break;
      const devices = { ...file.data.devices };
      delete devices[deviceId()];
      try { await client.writePush({ ...file.data, devices }, file.sha); break; } catch (err) { if (err.status !== 409) throw err; }
    }
  }
  delete syncMeta.push;
  saveSyncMeta();
}

/** Après chaque synchro : tient à jour l'entrée de cet appareil (jours de rappel) et le script. */
async function updatePush(force = false) {
  const p = syncMeta?.push;
  if (!p?.endpoint || !syncReady()) return;
  const entry = { name: deviceName(), endpoint: p.endpoint, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris', ...reminderDays() };
  const sig = JSON.stringify(entry);
  if (!force && sig === p.sent && p.script === SCRIPT_SIG) return;
  const client = syncClient();
  if (force || p.script !== SCRIPT_SIG) {
    await ensureReminderScript(client);
    p.script = SCRIPT_SIG;
    saveSyncMeta();
  }
  if (!force && sig === p.sent) return;
  for (let attempt = 0; attempt < 4; attempt++) {
    const file = await client.readPush();
    if (!file?.data?.vapid) { delete syncMeta.push; saveSyncMeta(); return; } // fichier effacé : à réactiver
    const data = { ...file.data, devices: { ...file.data.devices, [deviceId()]: { ...entry, updatedAt: Date.now() } } };
    try {
      await client.writePush(data, file.sha);
      p.sent = sig;
      saveSyncMeta();
      return;
    } catch (err) {
      if (err.status !== 409) throw err;
    }
  }
}

/** Au démarrage : l'abonnement de cet appareil existe-t-il toujours (le navigateur peut le changer) ? */
async function refreshPushSubscription() {
  const p = syncMeta?.push;
  if (!p?.endpoint || !syncReady() || !pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && notificationsOn()) {
    const key = (await syncClient().readPush())?.data?.vapid?.publicKey;
    if (key) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(key) });
  }
  if (!sub) { delete syncMeta.push; saveSyncMeta(); return; } // notifications retirées : à réactiver
  if (sub.endpoint !== p.endpoint) { p.endpoint = sub.endpoint; saveSyncMeta(); scheduleSync(1000); }
}

/** La version du service worker actif ; '?' s'il ne répond pas (version 20 ou avant). */
async function swVersion(reg) {
  const sw = reg?.active;
  if (!sw) return '';
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve('?'), 1500);
    channel.port1.onmessage = (e) => { clearTimeout(timer); resolve(String(e.data?.version ?? '?')); };
    sw.postMessage({ type: 'version' }, [channel.port2]);
  });
}

/** Montre une notification d'essai et dit ce qu'il en est advenu. */
async function testNotification() {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
  const body = 'Les notifications s’affichent bien sur cet appareil.';
  if (!reg) { new Notification('Favoris', { body }); return 'Notification demandée (sans service worker).'; }
  const tag = `favoris-essai-${Date.now()}`;
  await reg.showNotification('Favoris', { body, tag, icon: 'icons/icon-192.png' });
  const listed = (await reg.getNotifications({ tag }).catch(() => [])).length > 0;
  return listed
    ? `Chrome a bien créé la notification (${clock(Date.now())}). Si tu ne la vois pas, regarde la liste des notifications du système (Ubuntu : clic sur l’horloge) : sinon, c’est le système qui ne l’affiche pas.`
    : 'Notification demandée, mais Chrome ne la garde pas : il l’a écartée (réglages de notifications de Chrome pour ce site).';
}

function remindersDialog() {
  const here = h('div', { class: 'dlg-part' });
  const away = h('div', { class: 'dlg-part' });
  const diag = h('p', { class: 'field-hint' });
  let tried = '';
  let busy = false;
  let workflow = null; // null : pas encore vérifié ; true / false
  let devices = null;
  let branch = 'main';

  const button = (label, fn, kind = '') => h('button', { type: 'button', class: `btn ${kind}`, disabled: busy, onclick: fn }, label);
  const act = async (fn) => {
    busy = true;
    paint();
    try { await fn(); } catch (err) { toast(`Rappels : ${err.message}`); }
    busy = false;
    paint();
  };
  const check = async () => {
    try {
      const client = syncClient();
      const [wf, push, info] = await Promise.all([client.readText(WORKFLOW_PATH), client.readPush(), client.checkRepo()]);
      workflow = !!wf;
      branch = info.defaultBranch;
      devices = Object.values(push?.data?.devices ?? {}).map((d) => d.name || 'appareil');
    } catch (err) {
      workflow = null;
      devices = null;
      toast(`Rappels : ${err.message}`);
    }
    paint();
  };

  const paint = () => {
    // Sur cet appareil, appli ouverte.
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    here.replaceChildren(
      h('h4', { class: 'dlg-sub' }, 'Favoris ouvert'),
      perm === 'unsupported' ? h('p', { class: 'field-hint' }, 'Ce navigateur n’affiche pas de notifications : les rappels apparaissent dans Favoris, à l’ouverture.')
      : perm === 'granted' ? h('div', { class: 'row' },
          h('p', { class: 'ok-line' }, '✓ Notifications autorisées sur cet appareil.'),
          button('Essayer', () => act(async () => {
            try { tried = await testNotification(); } catch (err) { tried = `Échec de l’essai : ${err.message}`; }
          })))
      : perm === 'denied' ? h('p', { class: 'field-error' }, 'Notifications refusées pour ce site. Pour les autoriser : l’icône à gauche de l’adresse → Notifications (PC), ou Paramètres du site dans Chrome (Android).')
      : h('div', { class: 'dlg-part' },
          h('p', { class: 'field-hint' }, 'Sans notifications, les rappels s’affichent en bas de l’écran quand tu ouvres Favoris.'),
          button('Autoriser les notifications', () => act(() => Notification.requestPermission()), 'primary')),
      ...(tried ? [h('p', { class: 'dlg-note' }, tried)] : []));

    // Appli fermée : la tâche planifiée du dépôt de synchro.
    const parts = [h('h4', { class: 'dlg-sub' }, 'Même quand Favoris est fermé')];
    if (!pushSupported()) parts.push(h('p', { class: 'field-hint' }, 'Ce navigateur ne le permet pas.'));
    else if (!syncReady()) {
      parts.push(h('p', { class: 'field-hint' }, 'Il faut d’abord activer la synchronisation (menu ⋮ → Synchronisation…) : c’est ton dépôt GitHub de synchro qui envoie les rappels.'));
    } else {
      const on = !!syncMeta.push?.endpoint;
      parts.push(on
        ? h('div', { class: 'row' }, h('p', { class: 'ok-line' }, '✓ Activé sur cet appareil.'),
            button('Désactiver ici', () => act(async () => { await disablePush(); await check(); })))
        : h('div', { class: 'dlg-part' },
            h('p', { class: 'field-hint' }, 'Chaque matin vers 7 h 45, ton dépôt de synchro prévient les appareils activés qui ont un rappel ce jour-là. GitHub ne voit que ces jours, jamais les descriptions.'),
            button('Activer sur cet appareil', () => act(async () => { await enablePush(); await check(); toast('Rappels activés sur cet appareil'); }), 'primary')));
      if (devices?.length) parts.push(h('p', { class: 'field-hint' }, `Appareils activés : ${devices.join(', ')}.`));
      if (workflow === null) parts.push(h('p', { class: 'field-hint' }, 'Vérification de la tâche de rappel dans ton dépôt…'));
      else if (workflow) {
        parts.push(h('p', { class: 'ok-line' }, '✓ Tâche de rappel installée dans ton dépôt.'),
          h('p', { class: 'field-hint' }, 'Pour essayer : sur GitHub, dans ton dépôt de synchro, onglet Actions → Rappels Favoris → Run workflow. Chaque appareil activé reçoit une notification (« rien de prévu » s’il n’a pas de rappel aujourd’hui).'));
      } else {
        const url = `https://github.com/${syncMeta.repo}/new/${encodeURIComponent(branch)}?filename=${encodeURIComponent(WORKFLOW_PATH)}&value=${encodeURIComponent(WORKFLOW_YAML)}`;
        parts.push(
          h('p', null, h('strong', null, 'Une seule fois : '), `ajoute la tâche de rappel dans ton dépôt ${syncMeta.repo} (fichier ${WORKFLOW_PATH}).`),
          h('div', { class: 'row' },
            h('a', { class: 'btn primary', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir GitHub avec le fichier prêt'),
            button('Copier le contenu', () => navigator.clipboard.writeText(WORKFLOW_YAML).then(() => toast('Contenu copié'), () => toast('Copie impossible'))),
            button('Vérifier', () => act(check))),
          h('p', { class: 'field-hint' }, 'Sur la page GitHub : bouton « Commit changes… ». Ou à la main : Add file → Create new file, ce nom de fichier, puis colle le contenu.'));
      }
    }
    parts.push(diag);
    away.replaceChildren(...parts);
  };
  // Diagnostic : version du service worker et dernier réveil par la tâche GitHub.
  const loadDiag = async () => {
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
    const [version, last] = await Promise.all([swVersion(reg), idb('readonly', (s) => s.get('lastPush')).catch(() => null)]);
    const sw = !reg ? 'aucun service worker'
      : version === APP_VERSION ? `service worker à jour (version ${version})`
      : `ancien service worker${version && version !== '?' ? ` (version ${version})` : ''} : recharge l’appli (Ctrl+Maj+R)`;
    const woke = last?.at ? `dernier réveil par GitHub le ${versionLabel(last.at)}${last.error ? ` (erreur : ${last.error})` : ''}` : 'jamais réveillé par GitHub';
    diag.textContent = `Cet appareil : ${sw} ; ${woke}.`;
  };

  openDialog({
    title: 'Rappels des événements',
    sheet: true,
    syncSafe: true,
    body: [
      h('p', { class: 'field-hint' }, 'La veille et le jour même de chaque événement : « Demain : … », puis « Aujourd’hui : … ».'),
      here,
      away,
    ],
    actions: [{ label: 'Fermer', kind: 'primary', submit: true }],
  });
  paint();
  loadDiag();
  if (syncReady() && pushSupported()) check();
}

/* ---------- Démarrage ---------- */

window.addEventListener('storage', (e) => {
  if (e.key === KEY && !drag) {
    state = load();
    render();
  }
  if (e.key === SYNC_META_KEY) syncMeta = readJson(SYNC_META_KEY, null);
  if (e.key === WALL_KEY) {
    wallpaper = loadWallpaper();
    forgetWallpaperFile();
    applyWallpaper();
  }
});

document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
window.addEventListener('pagehide', flushSave);

/* Date de mise en ligne de cette version : GitHub Pages date chaque fichier publié (en-tête
 * Last-Modified) ; on la lit sur app.js tel que le service worker l'a rangé pour cette version. */
let deployedAt = 0;
function deployDate(t) {
  const d = new Date(t);
  const day = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${day} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; // 16 déc. 2026 à 14:38
}

async function loadDeployDate() {
  const file = new URL('app.js', location.href).href;
  let res = await caches.open(`favoris-shell-${APP_VERSION}`).then((c) => c.match(file)).catch(() => null);
  if (!res && !navigator.serviceWorker?.controller) res = await fetch(file, { method: 'HEAD', cache: 'no-cache' }).catch(() => null);
  const t = Date.parse(res?.headers.get('last-modified') ?? '');
  if (Number.isFinite(t)) deployedAt = t;
}
loadDeployDate();

/* Mise à jour : le navigateur ne cherche une nouvelle version qu'au chargement de la page ; une appli
 * installée qu'on rouvre depuis l'arrière-plan ne se recharge pas. On vérifie donc aussi au retour
 * sur l'appli, et on propose de recharger dès que la nouvelle version est prête (notification, puis
 * entrée du menu ⋮, où le numéro de version est affiché). */
let updateReady = false;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname))) {
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) {
      updateReady = true;
      toast('Nouvelle version de Favoris prête', { label: 'Recharger', fn: () => location.reload() });
    }
    hadController = true;
  });
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Favoris : service worker non installé', err));
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - lastCheck < 15 * 60 * 1000) return;
    lastCheck = Date.now();
    navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
  });
}

/* ---------- Partage depuis une autre appli (share_target du manifeste, Android) ----------
 * « Partager → Favoris » ouvre ./?share_title=…&share_text=…&share_url=…
 * Selon l'appli, l'adresse arrive dans share_url ou au milieu de share_text. */

const SHARE_CARD_KEY = 'favoris:share-card';
const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/gi;

function firstUrlIn(s) {
  const m = String(s || '').match(URL_IN_TEXT);
  if (!m) return '';
  let u = m[0].replace(/[.,;:!?»”’]+$/, '');
  if (u.endsWith(')') && !u.includes('(')) u = u.slice(0, -1);
  return normalizeUrl(u);
}

function sharedLink(params) {
  const text = params.get('share_text') || '';
  let title = (params.get('share_title') || '').trim();
  const url = normalizeUrl(params.get('share_url') || '') || firstUrlIn(text) || firstUrlIn(title);
  if (!title || firstUrlIn(title)) {
    title = text.replace(URL_IN_TEXT, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:|]+|[\s\-–—:|]+$/g, '');
  }
  return { url, title: title.slice(0, 200) };
}

function handleShare() {
  const params = new URLSearchParams(location.search);
  if (![...params.keys()].some((k) => k.startsWith('share_'))) return;
  history.replaceState(null, '', location.pathname + location.hash);
  const { url, title } = sharedLink(params);
  if (!url) {
    toast('Aucune adresse web trouvée dans ce partage.');
    return;
  }
  const lastCard = localStorage.getItem(SHARE_CARD_KEY);
  linkDialog({
    url,
    title,
    cardId: lastCard && findCard(lastCard) ? lastCard : undefined,
    onSaved: (card) => localStorage.setItem(SHARE_CARD_KEY, card.id),
  });
}

render();
applyWallpaper();
handleShare();
handleEventLink();
handleBacklogLink();
startSync();
autoArchive();
setTimeout(backupCheck, 4000);
checkReminders();
setInterval(() => { if (!document.hidden) checkReminders(); }, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { autoArchive(); checkReminders(); setTimeout(backupCheck, 1500); } });
setInterval(() => { if (!document.hidden) autoArchive(); }, 60 * 60 * 1000);
