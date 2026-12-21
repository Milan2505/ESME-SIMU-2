// Modules du jeu à l'adresse marquée de l'empreinte de leur contenu (US-173, 21/12/2026) : carte d'import d'index.html
// (« ./js/X.js » -> « ./js/X.js?h=<sha1-10> », chaque module de js/ et simulator.js) et préchargements (modulepreload) à
// la même adresse, version de la page (<meta name="esme-version">) égale à js/Version.js, le tout écrit par
// tools/asset-hashes.mjs (lancé par tools/version.sh). Ce test casse si un module a changé sans que les empreintes soient
// refaites : sur le site publié, le service worker refuserait ce module (empreinte fausse) et le jeu ne démarrerait plus.
// Aussi : un module inchangé garde son adresse ; conflits de rebase des seules lignes générées résolus (train de fusion).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const { moduleHashes, withModuleHashes, resolveGeneratedConflicts, gameVersion } = await import('../tools/asset-hashes.mjs');
const sha10 = (path) => createHash('sha1').update(readFileSync(new URL(path, root))).digest('hex').slice(0, 10);
const importMap = (text) => JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(text)[1]).imports;
const AIDE = 'lancer sh tools/version.sh (ou node tools/asset-hashes.mjs)';

test('carte d\'import : chaque module de js/ et simulator.js à l\'adresse de l\'empreinte de son contenu publié', () => {
    const imports = importMap(html);
    const modules = Object.entries(imports).filter(([key]) => /^\.\/(js\/.+|simulator)\.js$/.test(key));
    const expected = moduleHashes();
    assert.ok(Object.keys(expected).length > 150, `modules trouvés : ${Object.keys(expected).length}`);
    assert.ok(expected['simulator.js'] && expected['js/Graphics.js'] && expected['js/sim/WorldLoading.js'] && expected['js/Version.js']);
    assert.deepEqual(modules.map(([key]) => key.slice(2)).sort(), Object.keys(expected).sort(), `modules de la carte d'import : ${AIDE}`);
    for (const [key, target] of modules) {
        const path = key.slice(2);
        assert.equal(target, `${key}?h=${sha10(path)}`, `${path} : ${AIDE}`);
    }
    // (bibliothèques gardées)
    assert.ok(imports.three && imports['three/addons/'] && imports.mqtt);
});

test('préchargements des modules : même adresse que la carte d\'import (sinon le module part deux fois)', () => {
    const imports = importMap(html);
    const preloads = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]).filter((h) => /^(\.\/)?(js\/|simulator\.js)/.test(h));
    assert.ok(preloads.length > 50, `préchargements des modules : ${preloads.length}`);
    for (const href of preloads) {
        const path = href.replace(/^\.\//, '').split('?')[0];
        assert.equal(new URL(href, 'https://site.test/').href, new URL(imports[`./${path}`], 'https://site.test/').href, `${path} : ${AIDE}`);
    }
});

test('module d\'entrée (<script type="module" src>) à l\'adresse de la carte d\'import (la carte ne réécrit pas un src)', () => {
    const imports = importMap(html);
    const src = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
    assert.equal(src, imports['./simulator.js'].slice(2), AIDE);
});

test('version de la page égale à js/Version.js (filet du mélange de versions, js/VersionMix.js)', () => {
    const page = Number(/<meta name="esme-version" content="(\d+)">/.exec(html)?.[1]);
    assert.equal(page, gameVersion(), AIDE);
});

test('tools/asset-hashes.mjs --verifier : AssetHashes.js et index.html à jour', () => {
    execFileSync(process.execPath, [fileURLToPath(new URL('tools/asset-hashes.mjs', root)), '--verifier'], { stdio: 'pipe' });
});

const PAGE = [
    '<meta name="esme-version" content="7">',
    '\t<script type="importmap">',
    '\t\t{',
    '\t\t  "imports": {',
    '\t\t\t  "three": "./lib/three@1/three.js",',
    '\t\t\t  "./js/A.js": "./js/A.js?h=aaaaaaaaaa",',
    '\t\t\t  "./js/B.js": "./js/B.js?h=bbbbbbbbbb"',
    '\t\t    }',
    '\t\t}',
    '\t</script>',
    '\t<link rel="modulepreload" href="./lib/three@1/three.js">',
    '\t<link rel="modulepreload" href="js/A.js?h=aaaaaaaaaa">',
    '\t<link rel="modulepreload" href="simulator.js">',
    '\t<script type="module" src="simulator.js" onerror="x()"></script>',
].join('\n');

test('withModuleHashes : module inchangé à la même adresse, module changé à une nouvelle, carte et préchargements identiques, idempotent', () => {
    const v1 = withModuleHashes(PAGE, { 'js/A.js': '1111111111', 'js/B.js': '2222222222', 'simulator.js': '3333333333' }, 8);
    const v2 = withModuleHashes(v1, { 'js/A.js': '1111111111', 'js/B.js': '4444444444', 'simulator.js': '3333333333' }, 9);
    const m1 = importMap(v1), m2 = importMap(v2);
    assert.equal(m1.three, './lib/three@1/three.js');
    assert.equal(m2['./js/A.js'], m1['./js/A.js'], 'module inchangé : même adresse (pas retéléchargé)');
    assert.equal(m2['./js/B.js'], './js/B.js?h=4444444444');
    assert.equal(m2['./simulator.js'], './simulator.js?h=3333333333');
    assert.match(v2, /<link rel="modulepreload" href="js\/A\.js\?h=1111111111">/);
    assert.match(v2, /<link rel="modulepreload" href="simulator\.js\?h=3333333333">/);
    assert.match(v2, /<script type="module" src="simulator\.js\?h=3333333333" onerror="x\(\)"><\/script>/);
    assert.match(v2, /<link rel="modulepreload" href="\.\/lib\/three@1\/three\.js">/, 'bibliothèques inchangées');
    assert.match(v2, /<meta name="esme-version" content="9">/);
    assert.equal(withModuleHashes(v2, { 'js/A.js': '1111111111', 'js/B.js': '4444444444', 'simulator.js': '3333333333' }, 9), v2);
    // (une entrée par ligne : un conflit de fusion ne touche que les modules changés)
    assert.equal(v2.split('\n').filter((l) => l.includes('"./js/')).length, 2);
});

test('resolveGeneratedConflicts : conflit des seules lignes générées résolu, autre conflit laissé à la main', () => {
    const conflit = [
        'avant',
        '<<<<<<< HEAD',
        '<meta name="esme-version" content="10">',
        '\t\t\t  "./js/Version.js": "./js/Version.js?h=aaaaaaaaaa",',
        '||||||| base',
        '<meta name="esme-version" content="9">',
        '=======',
        '<meta name="esme-version" content="11">',
        '\t\t\t  "./js/Version.js": "./js/Version.js?h=bbbbbbbbbb",',
        '\t\t\t  "./js/Nouveau.js": "./js/Nouveau.js?h=cccccccccc"',
        '>>>>>>> branche',
        'après',
    ].join('\n');
    const resolved = resolveGeneratedConflicts(conflit);
    assert.ok(resolved !== null);
    assert.doesNotMatch(resolved, /<<<<<<<|=======|>>>>>>>/);
    assert.match(resolved, /Nouveau\.js/, 'module ajouté par la branche gardé');
    assert.equal(resolved.split('\n').filter((l) => l.includes('Version.js')).length, 1);
    const manuel = conflit.replace('"./js/Nouveau.js": "./js/Nouveau.js?h=cccccccccc"', '<div id="autre">');
    assert.equal(resolveGeneratedConflicts(manuel), null);
    // (page résolue puis refaite : carte valide)
    const page = PAGE.replace('\t\t\t  "./js/A.js": "./js/A.js?h=aaaaaaaaaa",', ['<<<<<<< HEAD', '\t\t\t  "./js/A.js": "./js/A.js?h=aaaaaaaaaa",', '=======',
        '\t\t\t  "./js/A.js": "./js/A.js?h=dddddddddd",', '\t\t\t  "./js/C.js": "./js/C.js?h=eeeeeeeeee",', '>>>>>>> x'].join('\n'));
    const refaite = withModuleHashes(resolveGeneratedConflicts(page), { 'js/A.js': '1111111111', 'js/B.js': '2222222222', 'js/C.js': '5555555555' }, 3);
    assert.deepEqual(Object.keys(importMap(refaite)), ['three', './js/A.js', './js/B.js', './js/C.js']);
});
