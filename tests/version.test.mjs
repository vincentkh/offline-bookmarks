// Le numéro affiché dans le menu (APP_VERSION, app.js) doit être celui du service worker (VERSION, sw.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const app = read('app.js').match(/const APP_VERSION = '(\d+)'/)?.[1];
const sw = read('sw.js').match(/const VERSION = '(\d+)'/)?.[1];
assert.ok(app && sw, 'numéros de version introuvables');
assert.equal(app, sw, `app.js (${app}) et sw.js (${sw}) n’ont pas le même numéro de version`);
console.log(`ok - version ${app} identique dans app.js et sw.js`);
