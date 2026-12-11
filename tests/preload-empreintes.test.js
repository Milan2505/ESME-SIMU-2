// Préchargements de fichiers du jeu dans index.html (<link rel="preload" href="asset/…">, lot 2 de l'optimisation du
// 11/12/2026) : même adresse que celle que demande js/Net.js (empreinte ?h= de js/AssetHashes.js). Sinon le navigateur
// ne reconnaît pas le préchargement et télécharge le fichier deux fois (le Cessna, 3,4 à 4 Mo, du 02/12 au 11/12/2026).
// Les href sont écrits par tools/asset-hashes.mjs (lancé par tools/version.sh) : ce test casse si une empreinte diverge
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const { ASSET_HASHES } = await import('../js/AssetHashes.js');
const { withPreloadHashes } = await import('../tools/asset-hashes.mjs');

const preloads = (text) => [...text.matchAll(/<link\b[^>]*\brel="preload"[^>]*>/g)]
    .map((m) => /\bhref="([^"]+)"/.exec(m[0])?.[1])
    .filter((href) => /^(\.\/)?(asset|data)\//.test(href ?? ''));

test('index.html : chaque préchargement de asset/ ou data/ porte l\'empreinte de js/AssetHashes.js', () => {
    const hrefs = preloads(html);
    assert.ok(hrefs.some((href) => href.startsWith('asset/c172p.glb')), 'préchargement du Cessna (ordinateur) introuvable');
    assert.ok(hrefs.some((href) => href.startsWith('asset/c172p-mobile.glb')), 'préchargement du Cessna (tactile) introuvable');
    for (const href of hrefs) {
        const [path, query = ''] = href.split('?');
        assert.ok(ASSET_HASHES[path], `fichier inconnu de js/AssetHashes.js : ${path}`);
        assert.equal(query, `h=${ASSET_HASHES[path]}`, `${path} : lancer sh tools/version.sh (empreinte de Net.js : ${ASSET_HASHES[path]})`);
    }
});

test('index.html : préchargement à la même adresse que Net.versionedUrl (fichier reconnu, pas retéléchargé)', async () => {
    const { versionedUrl } = await import('../js/Net.js');
    const base = 'https://exemple.test/esme/';
    for (const href of preloads(html)) {
        const path = href.split('?')[0];
        // (adresse demandée par C172Model : sans empreinte, réécrite par Net)
        assert.equal(new URL(href, base).href, versionedUrl(new URL(path, base).href, path));
    }
});

test('withPreloadHashes : ajoute ou remplace ?h=, ne touche ni aux modules ni aux fichiers inconnus', () => {
    const hashes = { 'asset/a.glb': '0123456789', 'data/b.csv': 'abcdef0123' };
    const before = [
        '<link rel="preload" href="asset/a.glb" as="fetch" crossorigin>',
        '<link rel="preload" href="data/b.csv?h=ffffffffff" as="fetch" crossorigin>',
        '<link rel="preload" href="asset/inconnu.glb" as="fetch">',
        '<link rel="modulepreload" href="./lib/x.js">',
        '<a href="asset/a.glb">',
    ].join('\n');
    assert.equal(withPreloadHashes(before, hashes), [
        '<link rel="preload" href="asset/a.glb?h=0123456789" as="fetch" crossorigin>',
        '<link rel="preload" href="data/b.csv?h=abcdef0123" as="fetch" crossorigin>',
        '<link rel="preload" href="asset/inconnu.glb" as="fetch">',
        '<link rel="modulepreload" href="./lib/x.js">',
        '<a href="asset/a.glb">',
    ].join('\n'));
    assert.equal(withPreloadHashes(withPreloadHashes(before, hashes), hashes), withPreloadHashes(before, hashes));
});
