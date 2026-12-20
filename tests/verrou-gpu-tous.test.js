// Verrou de la carte graphique pour tout ce qui ouvre un navigateur (11/12/2026, Milan : « fait tout le nécessaire ») : il
// ne protégeait que check:full et test:images ; test:e2e lancé seul, test:anomalies, test:chargement, test:initiation,
// `npx playwright test` et des outils de mesure tournaient pendant le check:full d'une autre copie (lot 8 : deux check:full
// rouges, tests sensibles au temps sans rapport avec le lot).
//  - tout lancement Playwright (toutes les configurations) passe par tests/e2e/verrou-gpu-setup.js : deux lancements
//    simultanés s'attendent ; un lancement enfant du tenant (check:full -> npm run test:e2e) ne l'attend pas ;
//  - tout outil de tools/ qui ouvre un navigateur prend le verrou lui-même.
// Fichier du verrou dans un dossier temporaire jetable (ESME_VERROU_GPU_FICHIER), jamais le vrai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prendreVerrouGpu } from '../tools/verrou-gpu.mjs';

const ROOT = join(import.meta.dirname, '..');

// globalSetup déclaré par la configuration Playwright de base (lu dans le texte : importer la configuration choisirait un
// port et détecterait la carte graphique)
function baseSetup() {
    const match = readFileSync(join(ROOT, 'playwright.config.js'), 'utf8').match(/globalSetup:\s*'([^']+)'/);
    assert.ok(match, 'playwright.config.js déclare un globalSetup');
    return join(ROOT, match[1]);
}

// Processus Node qui joue le globalSetup de Playwright comme un lancement : le prend, le tient `tenirMs`, appelle la
// fonction de fin rendue ; écrit PRIS <ms> et RENDU <ms>
function lancement(fichier, tenirMs, env = {}) {
    const code = `const setup = (await import(${JSON.stringify(pathToFileURL(baseSetup()).href)})).default;
const fin = await setup({ configFile: 'essai' });
console.log('PRIS ' + Date.now());
await new Promise((r) => setTimeout(r, ${tenirMs}));
console.log('RENDU ' + Date.now());
await fin?.();
process.exit(0);`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code],
        { env: { ...process.env, ESME_VERROU_GPU: '', ...env, ESME_VERROU_GPU_FICHIER: fichier }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    return new Promise((done) => child.on('exit', (status) => {
        const at = (mot) => Number(out.match(new RegExp(`${mot} (\\d+)`))?.[1]);
        done({ status, pris: at('PRIS'), rendu: at('RENDU'), out });
    }));
}

test('deux lancements Playwright simultanés s\'attendent (globalSetup de la configuration de base)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'esme-verrou-gpu-tous-'));
    try {
        const fichier = join(dir, 'verrou.json');
        const [a, b] = await Promise.all([lancement(fichier, 1500), lancement(fichier, 1500)]);
        for (const r of [a, b]) assert.equal(r.status, 0, r.out);
        const [first, second] = a.pris <= b.pris ? [a, b] : [b, a];
        assert.ok(second.pris >= first.rendu, `le second a démarré pendant le premier : ${JSON.stringify({ first, second })}`);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// « Sans attente » jugé sans chronomètre (US-174, 20/12/2026) : l'ancienne borne (prise moins de 4 s après le lancement)
// comptait le lancement de Node et surtout l'appel PowerShell de tenantMort (heure de démarrage du tenant), de 2,6 à 3,9 s
// pendant un check:full du train, 5,3 à 8,9 s de bout en bout : rouge sans aucune attente du verrou. Ici l'enfant n'a
// droit à aucune attente (ESME_VERROU_GPU_ATTENTE=0) : s'il n'hérite pas, son premier tour écrit le message d'attente et
// échoue aussitôt, quelle que soit la vitesse du poste ; il doit donc sortir à 0, sans message d'attente ni reprise, le
// verrou toujours au parent.
test('lancement Playwright enfant du tenant (check:full -> npm run test:e2e) : verrou hérité, sans attente', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'esme-verrou-gpu-tous-'));
    const fichier = join(dir, 'verrou.json');
    const avant = process.env.ESME_VERROU_GPU;
    const rendre = await prendreVerrouGpu({ nom: 'check:full (essai)', fichier, log: () => {} });
    try {
        const debut = Date.now();
        const r = await lancement(fichier, 10, { ESME_VERROU_GPU: process.env.ESME_VERROU_GPU, ESME_VERROU_GPU_ATTENTE: '0' });
        const detail = `(prise ${r.pris - debut} ms après le lancement) :\n${r.out}`;
        assert.doesNotMatch(r.out, /attend la carte graphique/, `l'enfant a attendu le verrou ${detail}`);
        assert.doesNotMatch(r.out, /verrou mort repris/, `l'enfant a jugé le parent mort ${detail}`);
        assert.equal(r.status, 0, `l'enfant n'a pas pris le verrou sans attente ${detail}`);
        assert.ok(Number.isFinite(r.pris), `l'enfant n'a pas écrit PRIS ${detail}`);
        assert.ok(readFileSync(fichier, 'utf8').includes('check:full (essai)'), 'verrou toujours tenu par le parent');
    } finally {
        rendre();
        if (avant === undefined) delete process.env.ESME_VERROU_GPU; else process.env.ESME_VERROU_GPU = avant;
        rmSync(dir, { recursive: true, force: true });
    }
});

test('toutes les configurations Playwright héritent du globalSetup qui prend le verrou', () => {
    assert.match(baseSetup().replace(/\\/g, '/'), /tests\/e2e\/verrou-gpu-setup\.js$/);
    const configs = readdirSync(ROOT).filter((f) => /^playwright\..*config\.js$/.test(f) && f !== 'playwright.config.js');
    assert.ok(configs.length >= 4, configs.join(', '));
    for (const f of configs) {
        const text = readFileSync(join(ROOT, f), 'utf8');
        assert.match(text, /import base from '\.\/playwright\.config\.js'/, `${f} : part de la configuration de base`);
        assert.match(text, /\.\.\.base\b/, `${f} : reprend la configuration de base`);
        const own = text.match(/globalSetup:\s*'([^']+)'/);
        if (own) assert.match(own[1], /verrou-gpu-setup\.js$/, `${f} : globalSetup sans le verrou`);
    }
});

test('tout outil de tools/ qui ouvre un navigateur prend le verrou', () => {
    const tools = readdirSync(join(ROOT, 'tools')).filter((f) => f.endsWith('.mjs'));
    const fautifs = [];
    for (const f of tools) {
        const text = readFileSync(join(ROOT, 'tools', f), 'utf8');
        if (!/\.(launch|launchPersistentContext|launchServer)\(/.test(text)) continue;
        if (!/\b(verrouGpu|prendreVerrouGpu)\(/.test(text)) fautifs.push(f);
    }
    assert.deepEqual(fautifs, []);
});
