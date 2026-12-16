// US-007 : intégration continue. Le workflow .github/workflows/check.yml lance npm ci puis npm run check à chaque push
// (toutes branches) et sur pull_request, sans secret, en lecture seule, sans rien publier.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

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
