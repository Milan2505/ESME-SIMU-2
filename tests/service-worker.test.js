// Service worker (sw.js) hors navigateur : cache et réseau factices (audit du 01/12/2026)
// - rangement dans le cache en échec (quota dépassé) : la bibliothèque du CDN est servie quand même ;
// - fichier de asset/ rangé par une version précédente du jeu : revérifié auprès du serveur avant d'être servi ; rangé par
//   cette version : servi depuis le cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function worker({ version, network, putFails = false }) {
    const stores = new Map();
    const listeners = {};
    const fetched = [];
    const caches = {
        open: async (name) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name);
            return {
                match: async (request) => store.get(request.url)?.clone(),
                put: async (request, response) => {
                    if (putFails) throw new DOMException('Quota dépassé', 'QuotaExceededError');
                    store.set(request.url, response);
                },
            };
        },
    };
    const fetch = async (request) => {
        const url = typeof request === 'string' ? request : request.url;
        fetched.push(url);
        return new Response(network(url), { status: 200 });
    };
    const self = { location: { href: `https://site.test/sw.js?v=${version}`, origin: 'https://site.test' },
        addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() {}, clients: { claim: async () => {} } };
    vm.runInNewContext(SOURCE, { self, caches, fetch, Headers, Response, Request, URL, DOMException });
    const get = async (url) => {
        let response;
        const pending = [];
        listeners.fetch({ request: new Request(url), respondWith: (p) => { response = p; }, waitUntil: (p) => pending.push(p) });
        const text = await (await response).text();
        await Promise.all(pending);
        return text;
    };
    return { get, fetched, stores };
}

test('cache plein : la bibliothèque du CDN est servie quand même', async () => {
    const sw = worker({ version: '517', network: () => 'three.js', putFails: true });
    assert.equal(await sw.get('https://cdn.jsdelivr.net/npm/three@0.174.0/build/three.module.js'), 'three.js');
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
