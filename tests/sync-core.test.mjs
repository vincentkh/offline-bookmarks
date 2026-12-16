// Tests du cœur de synchro (fusion, chiffrement, client GitHub), sans navigateur.
// Lancer depuis le dossier de l'appli : node tests/sync-core.test.mjs   (Node 20 ou plus)
import assert from 'node:assert/strict';
import {
  mergeDocs, canonical, seal, unseal, newKdf, keyFromPassphrase, WrongKeyError, parseRepo, githubClient, GitHubError,
  cleanWallpaper, newestWallpaper, sealBytes, unsealBytes, contentId, wallpaperFile,
} from '../sync-core.js';

const link = (id, url, title = id) => ({ id, url, title });
const card = (id, links, title = id) => ({ id, title, view: 'list', iconSize: 18, textSize: 14, collapsed: false, links });
const page = (id, columns, name = id) => ({ id, name, columnCount: columns.length, columns });
const clone = (x) => structuredClone(x);
const titles = (doc) => doc.pages.map((p) => `${p.name}:` + p.columns.map((col) => col.map((c) => `${c.title}[${c.links.map((l) => l.title).join(',')}]`).join(' ')).join(' | '));

const base = {
  pages: [page('P1', [[card('C1', [link('L1', 'https://a'), link('L2', 'https://b')])], [card('C2', [link('L3', 'https://c')])]], 'Perso')],
  detached: {},
};

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('local seul modifié : la fusion rend le local', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.push(link('L4', 'https://d'));
  assert.equal(canonical(mergeDocs(base, local, clone(base), true)), canonical(local));
});

test('ajouts des deux côtés : on garde les deux', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.push(link('L4', 'https://d', 'local'));
  const remote = clone(base); remote.pages[0].columns[1][0].links.push(link('L5', 'https://e', 'remote'));
  assert.deepEqual(titles(mergeDocs(base, local, remote, false)), ['Perso:C1[L1,L2,local] | C2[L3,remote]']);
});

test('suppression d’un côté, rien de l’autre : supprimé', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.splice(0, 1);
  assert.deepEqual(titles(mergeDocs(base, local, clone(base), false)), ['Perso:C1[L2] | C2[L3]']);
});

test('suppression d’un côté, insertion au-dessus de l’autre : reste supprimé', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.splice(1, 1);
  const remote = clone(base); remote.pages[0].columns[0][0].links.unshift(link('L0', 'https://z'));
  assert.deepEqual(titles(mergeDocs(base, local, remote, false)), ['Perso:C1[L0,L1] | C2[L3]']);
});

test('supprimé d’un côté, renommé de l’autre : gardé', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.splice(0, 1);
  const remote = clone(base); remote.pages[0].columns[0][0].links[0].title = 'renommé';
  assert.deepEqual(titles(mergeDocs(base, local, remote, true)), ['Perso:C1[renommé,L2] | C2[L3]']);
});

test('même champ modifié des deux côtés : le plus récent gagne', () => {
  const local = clone(base); local.pages[0].columns[0][0].links[0].title = 'local';
  const remote = clone(base); remote.pages[0].columns[0][0].links[0].title = 'remote';
  assert.equal(mergeDocs(base, local, remote, true).pages[0].columns[0][0].links[0].title, 'local');
  assert.equal(mergeDocs(base, local, remote, false).pages[0].columns[0][0].links[0].title, 'remote');
});

test('champs différents modifiés de chaque côté : les deux repris', () => {
  const local = clone(base); local.pages[0].columns[0][0].links[0].title = 'nouveau titre';
  const remote = clone(base); remote.pages[0].columns[0][0].links[0].url = 'https://nouvelle';
  const l = mergeDocs(base, local, remote, false).pages[0].columns[0][0].links[0];
  assert.deepEqual([l.title, l.url], ['nouveau titre', 'https://nouvelle']);
});

test('lien déplacé d’un côté, carte renommée de l’autre', () => {
  const local = clone(base); const moved = local.pages[0].columns[0][0].links.shift(); local.pages[0].columns[1][0].links.push(moved);
  const remote = clone(base); remote.pages[0].columns[0][0].title = 'Outils';
  assert.deepEqual(titles(mergeDocs(base, local, remote, false)), ['Perso:Outils[L2] | C2[L3,L1]']);
});

test('carte supprimée d’un côté, lien ajouté dedans de l’autre : la carte revient', () => {
  const local = clone(base); local.pages[0].columns[1] = [];
  const remote = clone(base); remote.pages[0].columns[1][0].links.push(link('L9', 'https://new'));
  assert.deepEqual(titles(mergeDocs(base, local, remote, true)), ['Perso:C1[L1,L2] | C2[L9]']);
});

test('page retirée de la synchro : disparaît du document, reste listée comme détachée', () => {
  assert.deepEqual(mergeDocs(base, { pages: [], detached: { P1: 123 } }, clone(base), true), { pages: [], detached: { P1: 123 } });
});

test('page détachée puis re-cochée : de nouveau synchronisée', () => {
  const b = { pages: [], detached: { P1: 1 } };
  const m = mergeDocs(b, { pages: [clone(base.pages[0])], detached: {} }, clone(b), true);
  assert.deepEqual(Object.keys(m.detached), []);
  assert.equal(m.pages.length, 1);
});

test('premier envoi (pas de base) : union', () => {
  const local = { pages: [page('A', [[card('CA', [link('LA', 'https://a')])]])], detached: {} };
  const remote = { pages: [page('B', [[card('CB', [link('LB', 'https://b')])]])], detached: {} };
  assert.deepEqual(mergeDocs(null, local, remote, true).pages.map((p) => p.id).sort(), ['A', 'B']);
});

test('colonnes réduites d’un côté, carte ajoutée en colonne 2 de l’autre', () => {
  const local = clone(base); local.pages[0].columnCount = 1; local.pages[0].columns = [[...local.pages[0].columns[0], ...local.pages[0].columns[1]]];
  const remote = clone(base); remote.pages[0].columns[1].push(card('C3', [link('L7', 'https://x')]));
  const m = mergeDocs(base, local, remote, false);
  assert.equal(m.pages[0].columnCount, 1);
  assert.deepEqual(m.pages[0].columns[0].map((c) => c.id).sort(), ['C1', 'C2', 'C3']);
});

test('largeurs de colonnes : reprises si cohérentes, ignorées sinon', () => {
  const local = clone(base); local.pages[0].widths = [2, 1];
  const remote = clone(base); remote.pages[0].columns[0][0].title = 'renommée';
  const m = mergeDocs(base, local, remote, false);
  assert.deepEqual(m.pages[0].widths, [2, 1]);
  assert.equal(m.pages[0].columns[0][0].title, 'renommée');
  const remote2 = clone(base); remote2.pages[0].columnCount = 1; remote2.pages[0].columns = [[...remote2.pages[0].columns[0], ...remote2.pages[0].columns[1]]];
  const m2 = mergeDocs(base, local, remote2, false);
  assert.equal(m2.pages[0].columnCount, 1);
  assert.equal(m2.pages[0].widths, undefined);
});

test('archivage : lien archivé d’un côté, renommé de l’autre ; réglage de la carte repris', () => {
  const b = clone(base); b.pages[0].columns[0][0].links.forEach((l, i) => { l.addedAt = 1000 + i; });
  const local = clone(b);
  const c = local.pages[0].columns[0][0];
  c.archiveAfter = 30;
  c.archived = [{ ...c.links.shift(), archivedAt: 5000 }];
  const remote = clone(b); remote.pages[0].columns[0][0].links[0].title = 'renommé';
  const mc = mergeDocs(b, local, remote, false).pages[0].columns[0][0];
  assert.equal(mc.archiveAfter, 30);
  assert.deepEqual(mc.links.map((l) => l.id), ['L2']);
  assert.deepEqual(mc.archived.map((l) => [l.id, l.title, l.archivedAt, l.addedAt]), [['L1', 'renommé', 5000, 1000]]);
});

test('archivage : restauré d’un côté (nouvelle date), rien de l’autre', () => {
  const b = clone(base); const cb = b.pages[0].columns[0][0];
  cb.archived = [{ ...cb.links.shift(), addedAt: 1, archivedAt: 2 }];
  const local = clone(b); const cl = local.pages[0].columns[0][0];
  const [l] = cl.archived.splice(0, 1); delete l.archivedAt; l.addedAt = 9; cl.links.push(l); delete cl.archived;
  const mc = mergeDocs(b, local, clone(b), false).pages[0].columns[0][0];
  assert.deepEqual(mc.links.map((x) => [x.id, x.addedAt, x.archivedAt]), [['L2', undefined, undefined], ['L1', 9, undefined]]);
  assert.equal(mc.archived, undefined);
});

test('liens ajoutés en haut de la même carte des deux côtés : les deux gardés, en haut', () => {
  const local = clone(base); local.pages[0].columns[0][0].links.unshift(link('L4', 'https://d', 'local'));
  const remote = clone(base); remote.pages[0].columns[0][0].links.unshift(link('L5', 'https://e', 'remote'));
  assert.deepEqual(titles(mergeDocs(base, local, remote, false)), ['Perso:C1[local,remote,L1,L2] | C2[L3]']);
});

test('lien ajouté en haut d’un côté, autre lien supprimé de l’autre : rien de perdu', () => {
  const b = clone(base); b.pages[0].columns[0][0].links.push(link('L6', 'https://f'), link('L7', 'https://g'));
  const local = clone(b); local.pages[0].columns[0][0].links.unshift(link('L0', 'https://z', 'nouveau'));
  const remote = clone(b); remote.pages[0].columns[0][0].links.splice(1, 1); // L2
  for (const preferLocal of [true, false]) {
    const ids = mergeDocs(b, local, remote, preferLocal).pages[0].columns[0][0].links.map((l) => l.id);
    assert.equal(ids[0], 'L0');
    assert.deepEqual([...ids].sort(), ['L0', 'L1', 'L6', 'L7']);
  }
});

test('fond d’écran : le plus récent l’emporte, d’un côté comme de l’autre', () => {
  const local = { ...clone(base), wallpaper: { type: 'color', color: '#112233', changedAt: 5 } };
  const remote = { ...clone(base), wallpaper: { type: 'file', id: 'a'.repeat(32), changedAt: 9 } };
  assert.deepEqual(mergeDocs(base, local, remote, true).wallpaper, remote.wallpaper);
  assert.deepEqual(mergeDocs(base, remote, local, false).wallpaper, remote.wallpaper);
});

test('fond d’écran absent d’un côté (ancienne version, ou appareil qui ne le synchronise pas) : rien d’effacé', () => {
  const local = { ...clone(base), wallpaper: { type: 'url', url: 'https://img/x.jpg', changedAt: 3 } };
  assert.deepEqual(mergeDocs(base, local, clone(base), false).wallpaper, local.wallpaper);
  assert.deepEqual(mergeDocs(base, clone(base), local, true).wallpaper, local.wallpaper);
  assert.equal('wallpaper' in mergeDocs(base, clone(base), clone(base), true), false);
});

test('fond d’écran : valeurs illisibles écartées, canonical en tient compte', () => {
  assert.equal(cleanWallpaper({ type: 'color', color: 'red' }), null);
  assert.equal(cleanWallpaper({ type: 'url', url: 'javascript:alert(1)' }), null);
  assert.equal(cleanWallpaper({ type: 'file', id: '../x' }), null);
  assert.deepEqual(cleanWallpaper({ type: 'none', changedAt: 7, extra: 1 }), { type: 'none', changedAt: 7 });
  assert.deepEqual(newestWallpaper(null, { type: 'none', changedAt: 2 }), { type: 'none', changedAt: 2 });
  const w = { ...clone(base), wallpaper: { type: 'none', changedAt: 2 } };
  assert.notEqual(canonical(w), canonical(base));
  assert.equal(canonical({ ...clone(base), wallpaper: null }), canonical(base));
});

// Cartes d'événements.
const ev = (id, date, text = id, extra = {}) => ({ id, date, text, ...extra });
const evCard = (id, events, title = id) => ({ ...card(id, [], title), kind: 'events', events });
const evBase = {
  pages: [page('P1', [[card('C1', [link('L1', 'https://a')])], [evCard('E', [ev('e1', '2026-12-19', 'MEP'), ev('e2', '2026-12-22', 'Astreinte', { end: '2026-12-29' })])]], 'Perso')],
  detached: {},
};
// L'ordre des événements dans la carte ne compte pas : l'appli les affiche par date.
const evs = (doc) => doc.pages[0].columns[1][0].events.map((e) => `${e.text}@${e.date}${e.end ? `→${e.end}` : ''}${e.archivedAt ? '(passé)' : ''}`)
  .sort((a, b) => a.split('@')[1].localeCompare(b.split('@')[1]));
/** Ce qu'écrit la version 19 : ni `kind` ni `events` (cleanCard d'alors). */
const asV19 = (doc) => {
  const d = clone(doc);
  for (const p of d.pages) for (const c of p.columns.flat()) { delete c.kind; delete c.events; }
  return d;
};

test('événements : ajout, modification et suppression de chaque côté', () => {
  const local = clone(evBase); local.pages[0].columns[1][0].events.push(ev('e3', '2027-01-05', 'Réunion'));
  local.pages[0].columns[1][0].events[0].text = 'MEP v4.2';
  const remote = clone(evBase); remote.pages[0].columns[1][0].events.splice(1, 1);
  remote.pages[0].columns[1][0].events.push(ev('e4', '2027-01-10', 'Congés'));
  const merged = mergeDocs(evBase, local, remote, false);
  assert.deepEqual(evs(merged), ['MEP v4.2@2026-12-19', 'Réunion@2027-01-05', 'Congés@2027-01-10']);
  assert.equal(merged.pages[0].columns[1][0].kind, 'events');
});

test('événements : passé d’un côté, renommé de l’autre ; dates de fin reprises', () => {
  const local = clone(evBase); local.pages[0].columns[1][0].events[0].archivedAt = 5;
  const remote = clone(evBase); remote.pages[0].columns[1][0].events[0].text = 'MEP finale';
  remote.pages[0].columns[1][0].events[1].end = '2026-12-30';
  assert.deepEqual(evs(mergeDocs(evBase, local, remote, true)), ['MEP finale@2026-12-19(passé)', 'Astreinte@2026-12-22→2026-12-30']);
});

test('événements : une version 19 qui réécrit le fichier ne les efface pas', () => {
  // L'appareil en version 19 ajoute un lien et réécrit le document, sans les événements.
  const remote = asV19(evBase); remote.pages[0].columns[0][0].links.push(link('L9', 'https://v19'));
  const local = clone(evBase); local.pages[0].columns[1][0].events.push(ev('e3', '2027-01-05', 'Réunion'));
  const merged = mergeDocs(evBase, local, remote, false);
  assert.deepEqual(evs(merged), ['MEP@2026-12-19', 'Astreinte@2026-12-22→2026-12-29', 'Réunion@2027-01-05']);
  assert.deepEqual(merged.pages[0].columns[0][0].links.map((l) => l.id), ['L1', 'L9']);
  assert.equal(merged.pages[0].columns[1][0].kind, 'events');
  assert.notEqual(canonical(merged), canonical(remote), 'le document doit être réécrit avec ses événements');
  // Côté version 19 elle-même : sa fusion à elle ignore `events`… et la nôtre les retrouve ensuite.
  const again = mergeDocs(merged, clone(merged), asV19(merged), false);
  assert.deepEqual(evs(again), evs(merged));
});

test('événements : carte vide d’événements gardée telle quelle, même relue sans `events`', () => {
  const empty = { pages: [page('P1', [[evCard('E', [])]], 'Perso')], detached: {} };
  const merged = mergeDocs(empty, clone(empty), asV19(empty), false);
  assert.equal(merged.pages[0].columns[0][0].kind, 'events');
  assert.deepEqual(merged.pages[0].columns[0][0].events, []);
});

test('événements : carte supprimée d’un côté, événement ajouté de l’autre : la carte revient, avec lui', () => {
  const local = clone(evBase); local.pages[0].columns[1].splice(0, 1);
  const remote = clone(evBase); remote.pages[0].columns[1][0].events.push(ev('e3', '2027-01-05', 'Réunion'));
  const merged = mergeDocs(evBase, local, remote, true);
  assert.equal(merged.pages[0].columns[1][0].kind, 'events');
  assert.deepEqual(evs(merged), ['Réunion@2027-01-05']); // comme pour les liens : le reste part avec la carte
});

test('événements : tous supprimés d’un côté (liste vide), rien de l’autre : supprimés', () => {
  const local = clone(evBase); local.pages[0].columns[1][0].events = [];
  assert.deepEqual(mergeDocs(evBase, local, clone(evBase), false).pages[0].columns[1][0].events, []);
});

test('canonical ignore l’ordre des clés de detached', () => {
  assert.equal(canonical({ pages: [], detached: { b: 1, a: 2 } }), canonical({ pages: [], detached: { a: 2, b: 1 } }));
});

test('parseRepo', () => {
  assert.equal(parseRepo('compte/depot-prive'), 'compte/depot-prive');
  assert.equal(parseRepo(' https://github.com/compte/depot-prive.git '), 'compte/depot-prive');
  assert.equal(parseRepo('pas un dépôt'), '');
});

const kdf = newKdf();
const key = await keyFromPassphrase('cheval correct', kdf);
const env = await seal(key, kdf, base);
assert.equal(JSON.stringify(env).includes('https://a'), false, 'le contenu doit être illisible');
assert.deepEqual(await unseal(key, env), base);
await assert.rejects(unseal(await keyFromPassphrase('mauvais', kdf), env), WrongKeyError);
console.log('ok - chiffrement : aller-retour, contenu illisible, mauvais mot de passe refusé'); n++;

let stored = null;
let sha = 0;
const fakeFetch = async (url, opts) => {
  const path = new URL(url).pathname;
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (opts.headers.Authorization !== 'Bearer t') return reply(401, {});
  if (path === '/repos/o/r') return reply(200, { private: true, permissions: { push: true } });
  if (path === '/repos/o/r/contents/favoris-sync.json') {
    if (opts.method === 'GET') return stored ? reply(200, { sha: String(sha), size: 10, content: stored }) : reply(404, {});
    const body = JSON.parse(opts.body);
    if (stored && body.sha !== String(sha)) return reply(409, {});
    stored = body.content;
    sha++;
    return reply(200, { content: { sha: String(sha) } });
  }
  return reply(404, {});
};
const gh = githubClient({ token: 't', repo: 'o/r', api: 'https://fake', fetchImpl: fakeFetch });
assert.equal(await gh.read(), null);
const s1 = await gh.write(env, null);
const back = await gh.read();
assert.equal(back.sha, s1);
assert.deepEqual(back.envelope, env);
await assert.rejects(gh.write(env, 'ancien'), (e) => e instanceof GitHubError && e.status === 409);
await assert.rejects(githubClient({ token: 'x', repo: 'o/r', api: 'https://fake', fetchImpl: fakeFetch }).read(), (e) => e.status === 401);
await assert.rejects(githubClient({ token: 't', repo: 'o/absent', api: 'https://fake', fetchImpl: fakeFetch }).read(), (e) => e.status === 404);
console.log('ok - client GitHub : fichier absent, écriture, lecture, conflit, clé refusée, dépôt absent'); n++;

// Image du fond d'écran : chiffrement d'octets, identifiant, fichiers à part sur GitHub.
const image = crypto.getRandomValues(new Uint8Array(65536));
const picture = new Uint8Array(1_500_000); for (let i = 0; i < picture.length; i += 65536) picture.set(image.subarray(0, Math.min(65536, picture.length - i)), i);
const imgEnv = await sealBytes(key, kdf, picture);
assert.equal(imgEnv.kind, 'bytes');
assert.deepEqual(await unsealBytes(key, imgEnv), picture);
await assert.rejects(unsealBytes(await keyFromPassphrase('mauvais', kdf), imgEnv), WrongKeyError);
const imgId = await contentId(picture);
assert.match(imgId, /^[0-9a-f]{32}$/);
assert.equal(await contentId(picture.slice()), imgId);
assert.notEqual(await contentId(image), imgId);
console.log('ok - image : chiffrement d’octets, mauvais mot de passe refusé, identifiant stable'); n++;

// Faux GitHub à plusieurs fichiers : contenu inline jusqu'à 1 Mo, au-delà via l'API des blobs ;
// PUT sans sha sur un fichier existant → 422 ; fichier de plus de 4 Mo refusé (422, non créé).
const files = new Map();
let nextSha = 100;
const multiFetch = async (url, opts) => {
  const path = new URL(url).pathname;
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (path === '/repos/o/r') return reply(200, { private: true, permissions: { push: true } });
  if (path === '/repos/o/r/contents/') return reply(200, [...files].map(([name, f]) => ({ name, sha: f.sha })));
  const blob = path.match(/^\/repos\/o\/r\/git\/blobs\/(.+)$/);
  if (blob) { const f = [...files.values()].find((x) => x.sha === blob[1]); return f ? reply(200, { content: f.content }) : reply(404, {}); }
  const m = path.match(/^\/repos\/o\/r\/contents\/(.+)$/);
  if (!m) return reply(404, {});
  const name = decodeURIComponent(m[1]);
  const f = files.get(name);
  if (opts.method === 'GET') return f ? reply(200, { sha: f.sha, size: f.content.length, content: f.content.length > 1_000_000 ? '' : f.content }) : reply(404, {});
  const body = JSON.parse(opts.body);
  if (opts.method === 'DELETE') { if (!f || body.sha !== f.sha) return reply(409, {}); files.delete(name); return reply(200, {}); }
  if (f && body.sha !== f.sha) return reply(422, { message: 'sha wasn’t supplied' });
  if (body.content.length > 4_000_000) return reply(422, { message: 'too large' });
  files.set(name, { sha: String(nextSha++), content: body.content });
  return reply(201, { content: { sha: files.get(name).sha } });
};
const gm = githubClient({ token: 't', repo: 'o/r', api: 'https://fake', fetchImpl: multiFetch });
assert.equal(await gm.readWallpaper(imgId), null);
await gm.writeWallpaper(imgId, imgEnv);
assert.ok(files.get(wallpaperFile(imgId)).content.length > 1_000_000, 'le test doit passer par l’API des blobs');
assert.deepEqual(await unsealBytes(key, (await gm.readWallpaper(imgId)).envelope), picture);
await gm.writeWallpaper(imgId, imgEnv); // déjà là : même image, pas d'erreur
const huge = await sealBytes(key, kdf, new Uint8Array(3_500_000));
await assert.rejects(gm.writeWallpaper('b'.repeat(32), huge), (e) => e.status === 422);
await gm.write(env, null); // le fichier principal n'est pas touché par la suite
await gm.deleteWallpaper(imgId);
assert.equal(await gm.readWallpaper(imgId), null);
await gm.deleteWallpaper(imgId); // déjà supprimé : sans erreur
assert.deepEqual([...files.keys()], ['favoris-sync.json']);
console.log('ok - client GitHub : image envoyée une fois, lue au-delà d’1 Mo, refus signalé, ancienne image supprimée'); n++;

// Historique : chaque écriture du fichier principal est un commit ; on liste les versions et on
// relit le fichier tel qu'il était à l'une d'elles.
const commits = []; // du plus ancien au plus récent : { sha, date, message, content }
const histFetch = async (url, opts) => {
  const u = new URL(url);
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  if (u.pathname === '/repos/o/r/commits') {
    assert.equal(u.searchParams.get('path'), 'favoris-sync.json');
    const per = Number(u.searchParams.get('per_page'));
    const pg = Number(u.searchParams.get('page'));
    const list = [...commits].reverse().slice((pg - 1) * per, pg * per);
    return reply(200, list.map((c) => ({ sha: c.sha, commit: { message: c.message, committer: { date: c.date } } })));
  }
  if (u.pathname === '/repos/o/r/contents/favoris-sync.json') {
    if (opts.method === 'GET') {
      const ref = u.searchParams.get('ref');
      const c = ref ? commits.find((x) => x.sha === ref) : commits.at(-1);
      return c ? reply(200, { sha: `blob-${c.sha}`, size: 10, content: c.content }) : reply(404, {});
    }
    const body = JSON.parse(opts.body);
    const sha = `c${commits.length + 1}`;
    commits.push({ sha, date: new Date(Date.UTC(2026, 11, 10 + commits.length, 9)).toISOString(), message: body.message, content: body.content });
    return reply(200, { content: { sha: `blob-${sha}` } });
  }
  return reply(404, {});
};
const gh2 = githubClient({ token: 't', repo: 'o/r', api: 'https://fake', fetchImpl: histFetch });
const v1 = clone(base);
const v2 = clone(base); v2.pages[0].columns[0][0].links.splice(0, 1);
const v3 = clone(v2); v3.pages[0].name = 'Perso 3';
await gh2.write(await seal(key, kdf, v1), null);
await gh2.write(await seal(key, kdf, v2), null, 'Favoris : synchronisation (téléphone)');
await gh2.write(await seal(key, kdf, v3), null, 'Favoris : synchronisation (PC)');
const hist = await gh2.history(1, 2);
assert.deepEqual(hist.map((x) => [x.sha, x.message]), [['c3', 'Favoris : synchronisation (PC)'], ['c2', 'Favoris : synchronisation (téléphone)']]);
assert.equal(hist[0].date, Date.UTC(2026, 11, 12, 9));
assert.deepEqual((await gh2.history(2, 2)).map((x) => [x.sha, x.message]), [['c1', 'Favoris : synchronisation']]);
assert.deepEqual(await gh2.history(3, 2), []);
assert.deepEqual(await unseal(key, (await gh2.readAt('c1')).envelope), v1);
assert.deepEqual(await unseal(key, (await gh2.readAt('c2')).envelope), v2);
assert.equal(await gh2.readAt('inconnu'), null);
console.log('ok - client GitHub : versions du fichier listées page par page, fichier relu à une version donnée'); n++;

// Fichiers en clair (rappels, script de la tâche planifiée) : UTF-8 aller-retour, conflit.
files.clear();
assert.equal(await gm.readPush(), null);
const pushData = { app: 'favoris-push', v: 1, devices: { a: { name: 'téléphone', days: ['2026-12-18'] } } };
const ps1 = await gm.writePush(pushData, null);
assert.deepEqual((await gm.readPush()).data, pushData);
await assert.rejects(gm.writePush(pushData, null), (e) => e.status === 409);
await gm.writePush({ ...pushData, devices: {} }, ps1);
assert.deepEqual((await gm.readPush()).data.devices, {});
await gm.writeText('.github/workflows/rappels.yml', 'name: Rappels — été\n', null, 'essai');
assert.equal((await gm.readText('.github/workflows/rappels.yml')).text, 'name: Rappels — été\n');
assert.equal(await gm.readText('absent.txt'), null);
assert.equal((await gm.checkRepo()).defaultBranch, 'main');
console.log('ok - client GitHub : fichiers en clair en UTF-8 (rappels, script), conflit signalé'); n++;

console.log(`\n${n} tests réussis`);
