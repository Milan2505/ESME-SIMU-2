// US-009 : test de fumée en ligne. Workflow .github/workflows/fumee.yml (déclencheurs, droits, sans secret), lancement à
// part (npm run test:fumee, hors de test:e2e), attente bornée de la version publiée (tools/fumee-attente.mjs), fichiers
// principaux et version attendue (tests/e2e/fumee-commun.js). Le test de fumée lui-même : tests/e2e/fumee.spec.js ; sa
// preuve sur un site cassé : tests/e2e/fumee-site-casse.spec.js (dans test:e2e).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { attendreVersion } from '../tools/fumee-attente.mjs';
import { fichierPrincipal, versionAttendue } from './e2e/fumee-commun.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const FICHIER = new URL('../.github/workflows/fumee.yml', import.meta.url);
const texte = () => readFileSync(FICHIER, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('US-009 : le workflow fumee.yml existe', () => {
    assert.ok(existsSync(FICHIER));
});

test('US-009 : lancé après chaque publication (workflow_run terminé) et à la main', () => {
    const t = texte();
    assert.match(t, /^on:\s*\n\s+workflow_run:\s*\n\s+workflows: \[([^\]]+)\]\s*\n\s+types: \[completed\]\s*\n\s+workflow_dispatch:/m);
    const noms = t.match(/workflows: \[([^\]]+)\]/)[1].split(',').map((n) => n.trim());
    // (noms relevés le 16/12/2026 dans l'API du dépôt : workflow dynamique de Pages et publication.yml)
    assert.ok(noms.includes('pages-build-deployment'), noms.join(', '));
    assert.ok(noms.includes('Publication'), noms.join(', '));
    assert.match(lire('.github/workflows/publication.yml'), /^name: Publication$/m, 'nom de publication.yml');
    assert.doesNotMatch(t, /^\s+(push|pull_request|pull_request_target|schedule):/m);
    // seulement après une publication réussie (ou à la main)
    assert.match(t, /if: github\.event_name == 'workflow_dispatch' \|\| github\.event\.workflow_run\.conclusion == 'success'/);
});

test('US-009 : vérifie le commit publié, attend sa version, puis npm run test:fumee sous Chromium', () => {
    const t = texte();
    assert.match(t, /ref: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/);
    const attente = t.indexOf('run: node tools/fumee-attente.mjs');
    const navigateur = t.indexOf('run: npx playwright install --with-deps chromium');
    const fumee = t.indexOf('run: npm run test:fumee');
    assert.ok(attente > 0 && navigateur > attente && fumee > navigateur, 'attente, Chromium, fumée dans cet ordre');
    assert.match(t, /timeout-minutes: \d+/);
    assert.doesNotMatch(t, /continue-on-error|\|\| true/, 'un échec reste rouge');
});

test('US-009 : lecture seule, sans secret, sans identifiants gardés, rien publié', () => {
    const t = texte();
    assert.doesNotMatch(t, /secrets\./);
    assert.match(t, /^permissions:\s*\n\s+contents: read\s*\n/m);
    assert.doesNotMatch(t, /:\s*write\b/);
    assert.match(t, /persist-credentials: false/);
    assert.equal(t.match(/uses: actions\/checkout@/g).length, t.match(/persist-credentials: false/g).length);
    assert.doesNotMatch(t, /deploy-pages|upload-pages-artifact|git push|npm publish/);
});

test('US-009 : npm run test:fumee à part, hors de test:e2e (donc de check:full)', () => {
    const pkg = JSON.parse(lire('package.json'));
    assert.equal(pkg.scripts['test:fumee'], 'playwright test -c playwright.fumee.config.js');
    const fumee = lire('playwright.fumee.config.js');
    assert.match(fumee, /testMatch: \['\*\*\/fumee\.spec\.js'\]/);
    const base = lire('playwright.config.js');
    for (const liste of base.match(/testIgnore: \[[^\]]*\]/g)) assert.match(liste, /'\*\*\/fumee\.spec\.js'/, liste);
    assert.doesNotMatch(base, /fumee-site-casse/, 'preuve sur site cassé : dans test:e2e');
});

test('US-009 : attente de la version publiée bornée', async () => {
    const dormir = async () => {};
    const suite = (valeurs) => { let i = 0; return async () => valeurs[Math.min(i++, valeurs.length - 1)]; };
    const log = () => {};
    assert.deepEqual(await attendreVersion({ attendue: 920, lire: suite([918, null, 920]), dormir, log }), { etat: 'egale', en_ligne: 920, essais: 3 });
    assert.deepEqual(await attendreVersion({ attendue: 920, lire: suite([921]), dormir, log }), { etat: 'plus-recente', en_ligne: 921, essais: 1 });
    let pauses = 0;
    const r = await attendreVersion({ attendue: 920, lire: suite([918]), essais: 5, dormir: async () => { pauses++; }, log });
    assert.deepEqual(r, { etat: 'absente', en_ligne: 918, essais: 5 });
    assert.equal(pauses, 4);
    const erreur = await attendreVersion({ attendue: 920, lire: () => Promise.reject(new Error('réseau')), essais: 2, dormir, log });
    assert.equal(erreur.etat, 'absente');
});

test('US-009 : version attendue lue dans js/Version.js, libellé du menu', () => {
    assert.deepEqual(versionAttendue("export const VERSION = 916;\nexport const VERSION_DATE = '2026-12-16';\n"),
        { numero: 916, libelle: 'Version 0.916 (16/12/2026)' });
    assert.equal(versionAttendue().numero, Number(lire('js/Version.js').match(/VERSION = (\d+)/)[1]));
    assert.throws(() => versionAttendue('rien'));
});

test('US-009 : fichiers principaux du site (page, modules, styles, lib, manifeste), même origine seulement', () => {
    const site = 'https://milan2505.github.io/ESME-SIMU-2/';
    for (const f of ['', 'index.html', 'simulator.js', 'js/Version.js', 'js/sim/MainMenu.js', 'css/04-fenetres.css?essai=1',
        'lib/three@0.174.0/build/three.module.js', 'manifest.webmanifest', 'sw.js?v=916'])
        assert.equal(fichierPrincipal(site + f, site), true, f);
    for (const f of ['asset/sons/moteur.ogg', 'data/provence/sol/0.bin', 'ESME_LOGO_BASELINE_QUADRI_2021.png'])
        assert.equal(fichierPrincipal(site + f, site), false, f);
    assert.equal(fichierPrincipal('https://cdn.jsdelivr.net/npm/three@0.174.0/build/three.module.js', site), false);
    assert.equal(fichierPrincipal('https://milan2505.github.io/autre/index.html', site), false);
    assert.equal(fichierPrincipal('http://localhost:8765/js/Net.js', 'http://localhost:8765/'), true);
});
