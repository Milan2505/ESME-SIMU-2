// Service worker (sw.js) hors navigateur : cache et réseau factices (audit du 01/12/2026)
// - rangement dans le cache en échec (quota dépassé) : la bibliothèque du CDN est servie quand même ;
// - fichier de asset/ rangé par une version précédente du jeu : revérifié auprès du serveur avant d'être servi ; rangé par
//   cette version : servi depuis le cache ;
// - module du jeu à empreinte (US-173, js/*.js?h=…) : empreinte du contenu vérifiée avant d'être rangé et servi ; servi
//   ensuite depuis le cache sans le serveur ; empreinte fausse (mise en ligne en cours, index.html périmé) : ni rangé ni
//   servi, nouvel essai hors du cache du navigateur, puis 503 ; nouveaux essais du chargement robuste (503, coupure) gardés ;
//   ancienne version du module retirée du cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const SOURCE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function worker({ version, network, putFails = false }) {
    const delays = [];
    const stores = new Map();
    const listeners = {};
    const fetched = [];
    const caches = {
        open: async (name) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name);
            return {
                match: async (request) => store.get(request.url)?.clone(),
                keys: async () => [...store.keys()].map((url) => new Request(url)),
                delete: async (request) => store.delete(request.url),
                put: async (request, response) => {
                    if (putFails) throw new DOMException('Quota dépassé', 'QuotaExceededError');
                    store.set(request.url, response);
                },
            };
        },
    };
    const fetch = async (request, init = {}) => {
        const url = typeof request === 'string' ? request : request.url;
        fetched.push({ url, cache: init.cache ?? null });
        const answer = network(url);
        if (answer instanceof Error) throw answer;
        return typeof answer === 'string' ? new Response(answer, { status: 200 }) : new Response(answer.body ?? '', { status: answer.status });
    };
    // (délais des nouveaux essais relevés, attente ramenée à zéro)
    const fastTimeout = (fn, ms) => { delays.push(ms); return setTimeout(fn, 0); };
    const self = { location: { href: `https://site.test/sw.js?v=${version}`, origin: 'https://site.test' },
        addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() {}, clients: { claim: async () => {} } };
    vm.runInNewContext(SOURCE, { self, caches, fetch, Headers, Response, Request, URL, DOMException, crypto: globalThis.crypto, setTimeout: fastTimeout });
    const get = async (url) => {
        let response;
        const pending = [];
        listeners.fetch({ request: new Request(url), respondWith: (p) => { response = p; }, waitUntil: (p) => pending.push(p) });
        const text = await (await response).text();
        await Promise.all(pending);
        return text;
    };
    const getFull = async (url) => {
        let response;
        const pending = [];
        listeners.fetch({ request: new Request(url), respondWith: (p) => { response = p; }, waitUntil: (p) => pending.push(p) });
        const r = await response;
        const text = await r.text();
        await Promise.all(pending);
        return { status: r.status, text };
    };
    return { get, getFull, fetched, stores, delays };
}

test('cache plein : la bibliothèque du CDN est servie quand même', async () => {
    const sw = worker({ version: '517', network: () => 'three.js', putFails: true });
    assert.equal(await sw.get('https://cdn.jsdelivr.net/npm/three@0.174.0/build/three.module.js'), 'three.js');
});

const h10 = (text) => createHash('sha1').update(text).digest('hex').slice(0, 10);

test('module à empreinte : vérifié puis rangé, servi ensuite sans le serveur ; ancienne version retirée du cache', async () => {
    const v1 = 'export const A = 1;', v2 = 'export const A = 2;';
    let content = v1;
    const sw = worker({ version: '1', network: () => content });
    const url1 = `https://site.test/js/Graphics.js?h=${h10(v1)}`;
    assert.equal(await sw.get(url1), v1);
    content = 'réseau changé';
    assert.equal(await sw.get(url1), v1, 'servi depuis le cache, empreinte vérifiée à l\'arrivée');
    assert.equal(sw.fetched.filter((f) => f.url === url1).length, 1, 'aucune nouvelle demande au serveur');
    content = v2;
    const url2 = `https://site.test/js/Graphics.js?h=${h10(v2)}`;
    assert.equal(await sw.get(url2), v2);
    assert.deepEqual([...sw.stores.get('esme-modules-v1').keys()], [url2], 'ancienne version retirée');
    // (simulator.js aussi)
    content = v1;
    assert.equal(await sw.get(`https://site.test/simulator.js?h=${h10(v1)}`), v1);
});

test('module à l\'empreinte fausse : ni rangé ni servi, nouveaux essais hors du cache du navigateur, puis 503', async () => {
    const neuf = 'export const B = "neuf";';
    const sw = worker({ version: '1', network: () => 'export const B = "ancien";' });
    const url = `https://site.test/js/sim/WorldLoading.js?h=${h10(neuf)}`;
    const r = await sw.getFull(url);
    assert.equal(r.status, 503);
    assert.doesNotMatch(r.text, /ancien/, 'ancienne version jamais servie');
    assert.equal(sw.stores.get('esme-modules-v1')?.size ?? 0, 0, 'rien rangé');
    const essais = sw.fetched.filter((f) => f.url === url);
    assert.equal(essais.length, 6);
    assert.deepEqual(essais.map((f) => f.cache), ['default', 'reload', 'reload', 'reload', 'reload', 'reload'], 'cache du navigateur contourné après le premier essai');
    // (30 s par chargement de la page, 132 s avec les 3 relances du démarrage raté : couvre la tâche « deploy » de GitHub
    // Pages, 103 s au plus sur 25 publications, tools/mesure-fenetre-mise-en-ligne.mjs)
    assert.deepEqual(sw.delays.slice(0, 5), [1000, 3000, 6000, 10000, 10000]);
    assert.ok(4 * sw.delays.slice(0, 5).reduce((a, b) => a + b, 0) + 3 * 4000 >= 103_000, 'fenêtre de mise en ligne la plus longue relevée couverte');
});

test('module à empreinte : version neuve propagée pendant les essais (fenêtre de la mise en ligne) servie et rangée', async () => {
    const neuf = 'export const C = "neuf";';
    let n = 0;
    const sw = worker({ version: '1', network: () => (++n < 3 ? 'export const C = "ancien";' : neuf) });
    const url = `https://site.test/js/C.js?h=${h10(neuf)}`;
    assert.equal(await sw.get(url), neuf);
    assert.equal(sw.stores.get('esme-modules-v1').size, 1);
});

test('module à empreinte : nouveaux essais du chargement robuste gardés (503 puis coupure, puis réponse)', async () => {
    const texte = 'export const D = 4;';
    let n = 0;
    const sw = worker({ version: '1', network: () => (++n === 1 ? { status: 503 } : n === 2 ? new TypeError('coupure') : texte) });
    assert.equal(await sw.get(`https://site.test/js/D.js?h=${h10(texte)}`), texte);
    assert.equal(n, 3);
    assert.deepEqual(sw.delays.slice(0, 2), [500, 1500], 'délais de robust (02/12/2026)');
});

test('module à empreinte introuvable (404) : servi tel quel, rien rangé ; module sans empreinte : toujours au réseau', async () => {
    const sw = worker({ version: '1', network: (url) => (url.includes('?h=') ? { status: 404 } : 'plain') });
    assert.equal((await sw.getFull('https://site.test/js/E.js?h=0123456789')).status, 404);
    assert.equal(sw.stores.get('esme-modules-v1')?.size ?? 0, 0);
    assert.equal(await sw.get('https://site.test/js/Version.js'), 'plain');
    assert.equal(await sw.get('https://site.test/js/Version.js'), 'plain');
    assert.equal(sw.fetched.filter((f) => f.url === 'https://site.test/js/Version.js').length, 2, 'revérifié à chaque demande (MainMenu.checkVersion)');
});

test('asset/ : copie d\'une version précédente revérifiée d\'abord, copie de cette version servie du cache', async () => {
    let content = 'ancien modèle';
    const old = worker({ version: '516', network: () => content });
    assert.equal(await old.get('https://site.test/asset/f15/f15.glb'), 'ancien modèle');
    // Mise à jour du jeu (version 517) et du modèle ; même cache du navigateur
    content = 'nouveau modèle';
    const updated = worker({ version: '517', network: () => content });
    updated.stores.set('esme-assets-v1', old.stores.get('esme-assets-v1'));
    assert.equal(await updated.get('https://site.test/asset/f15/f15.glb'), 'nouveau modèle', 'pas l\'ancienne copie');
    // Ensuite : servi depuis le cache (le serveur n'est plus attendu), même si le réseau répond autre chose
    content = 'réseau';
    assert.equal(await updated.get('https://site.test/asset/f15/f15.glb'), 'nouveau modèle');
});
