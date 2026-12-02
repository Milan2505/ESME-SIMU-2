// Bibliothèques servies par le site (chargement robuste, 02/12/2026 ; avant, depuis le CDN jsdelivr) : l'import map
// d'index.html et ses préchargements visent lib/<nom>@<version>/, aux versions de package.json, et chaque fichier de
// lib/ est identique à celui de node_modules (tools/vendor.mjs). Plus aucun module du jeu chargé depuis un CDN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));

test('import map : three et mqtt servis par le site, aux versions de package.json', () => {
    const json = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)?.[1];
    assert.ok(json, 'import map introuvable');
    const { imports } = JSON.parse(json);
    assert.equal(imports.three, `./lib/three@${pkg.devDependencies.three}/build/three.module.js`);
    assert.equal(imports['three/addons/'], `./lib/three@${pkg.devDependencies.three}/examples/jsm/`);
    assert.equal(imports.mqtt, `./lib/mqtt@${pkg.devDependencies.mqtt}/dist/mqtt.esm.js`);
});

test('préchargements (modulepreload) : fichiers de lib/ présents, aucun CDN', () => {
    const preloads = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(preloads.length > 5);
    for (const href of preloads) {
        assert.ok(!/^https?:/.test(href), `préchargement hors du site : ${href}`);
        if (href.startsWith('./lib/')) assert.ok(existsSync(new URL(href, root)), `absent : ${href}`);
    }
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/(three|mqtt)@/);
});

test('lib/ identique à node_modules (tools/vendor.mjs --verifier)', () => {
    execFileSync(process.execPath, [fileURLToPath(new URL('tools/vendor.mjs', root)), '--verifier'], { stdio: 'pipe' });
});
