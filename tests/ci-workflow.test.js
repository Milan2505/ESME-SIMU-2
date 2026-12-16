// US-007 : intégration continue. Le workflow .github/workflows/check.yml lance npm ci puis npm run check à chaque push
// (toutes branches) et sur pull_request, sans secret, en lecture seule, sans rien publier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FICHIER = new URL('../.github/workflows/check.yml', import.meta.url);
const texte = () => readFileSync(FICHIER, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

test('US-007 : le workflow check.yml existe', () => {
    assert.ok(existsSync(FICHIER));
});

test('US-007 : déclenché sur push (sans filtre de branche) et pull_request', () => {
    const t = texte();
    assert.match(t, /^on:\s*\n\s+push:\s*\n\s+pull_request:/m);
    assert.doesNotMatch(t, /branches(-ignore)?:/, 'aucun filtre : chantier/* et main sont couverts');
});

test('US-007 : lance npm ci puis npm run check', () => {
    const t = texte();
    const ci = t.indexOf('run: npm ci');
    const check = t.indexOf('run: npm run check');
    assert.ok(ci > 0 && check > ci, 'npm ci avant npm run check');
    assert.doesNotMatch(t, /npm run (check:full|test:e2e)|playwright install/);
});

test('US-007 : ni secret, ni droit d\'écriture, ni publication', () => {
    const t = texte();
    assert.doesNotMatch(t, /secrets\./);
    assert.match(t, /permissions:\s*\n\s+contents: read\s*\n/);
    assert.doesNotMatch(t, /:\s*write\b/);
    assert.doesNotMatch(t, /deploy-pages|upload-pages-artifact|git push|npm publish/);
});

test('US-007 : historique complet sans contenus (fetch-depth 0, filter blob:none) : les tests qui lisent un ancien commit passent', () => {
    // CI rouge sur main du 15/12 (18a3738) au 16/12 (a95cdfb) : clone superficiel, git show 716face… (US-040) introuvable
    const t = texte();
    assert.match(t, /actions\/checkout@v4\s*\n\s+with:[\s\S]*?fetch-depth: 0[\s\S]*?filter: blob:none/);
});

// Tests Node en échec lisibles sans connexion (16/12/2026) : le journal d'Actions exige une connexion, pas les annotations.
test('CI : npm run check rouge -> tests Node rejoués en TAP et relevés en annotations (tools/ci-annotations.mjs)', () => {
    const t = texte();
    const check = t.indexOf('run: npm run check');
    const etape = t.indexOf('if: failure()');
    assert.ok(etape > check, 'étape après npm run check, seulement en cas d\'échec');
    assert.match(t.slice(etape), /node --test --test-reporter=tap tests\/\*\.test\.js > tests-node\.tap/);
    assert.match(t.slice(etape), /node tools\/ci-annotations\.mjs tests-node\.tap/);
});

test('CI : sortie TAP -> une annotation ::error par test en échec, parents des sous-tests omis', async () => {
    const { annotations, echecsTap } = await import('../tools/ci-annotations.mjs');
    // (racine absolue du système ; node --test double les barres obliques inverses des chemins Windows)
    const racine = resolve('/depot');
    const loc = (...p) => join(racine, ...p).replace(/\\/g, '\\\\');
    const tap = [
        'TAP version 13',
        '# Subtest: échoue : valeur, avec virgule',
        'not ok 1 - échoue : valeur, avec virgule',
        '  ---',
        '  duration_ms: 1.5',
        `  location: '${loc('tests', 'x.test.js')}:3:1'`,
        "  failureType: 'testCodeFailure'",
        '  error: |-',
        '    somme',
        '    ',
        '    2 !== 3',
        '    ',
        "  code: 'ERR_ASSERTION'",
        '  ...',
        '# Subtest: groupe',
        '    # Subtest: sous-test rouge',
        '    not ok 1 - sous-test rouge',
        '      ---',
        "      location: '/home/runner/work/x/tests/y.test.js:4:39'",
        "      failureType: 'testCodeFailure'",
        "      error: 'l''erreur 100%'",
        '      ...',
        '    1..1',
        'not ok 2 - groupe',
        '  ---',
        "  failureType: 'subtestsFailed'",
        "  error: '1 subtest failed'",
        '  ...',
        '# Subtest: vert',
        'ok 3 - vert',
        '  ---',
        '  ...',
    ].join('\n');
    const echecs = echecsTap(tap, racine);
    assert.deepEqual(echecs.map((e) => e.nom), ['échoue : valeur, avec virgule', 'sous-test rouge']);
    assert.equal(echecs[0].message, 'somme\n\n2 !== 3');
    assert.equal(echecs[1].message, "l'erreur 100%");
    const lignes = annotations(tap, racine);
    assert.equal(lignes.length, 2);
    assert.equal(lignes[0], '::error file=tests/x.test.js,line=3,title=échoue %3A valeur%2C avec virgule::somme%0A%0A2 !== 3');
    assert.equal(lignes[1], "::error file=/home/runner/work/x/tests/y.test.js,line=4,title=sous-test rouge::l'erreur 100%25");
    assert.deepEqual(annotations('TAP version 13\nok 1 - a\n1..1\n'), [], 'tout vert : aucune annotation');
});
