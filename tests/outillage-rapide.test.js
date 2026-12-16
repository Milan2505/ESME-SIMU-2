// Outillage des essais rapides (06/12/2026) : npm run test:touches (tests e2e touchés depuis origin/main, sous le verrou
// GPU) et nombre de simulateurs réglable (ESME_E2E_WORKERS, défaut inchangé)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { e2eWorkers } from './e2e/workers.js';
import { runTestTouches, selectTests, namesOf, ignoredSpecs, SMOKE } from '../tools/test-touches.mjs';

test('ESME_E2E_WORKERS : défaut inchangé (3 au plus, quart des cœurs), valeur choisie, valeur invalide refusée', () => {
    const quiet = () => {};
    assert.equal(e2eWorkers({}, 20, quiet), 3);
    assert.equal(e2eWorkers({}, 8, quiet), 2);
    assert.equal(e2eWorkers({}, 2, quiet), 1);
    assert.equal(e2eWorkers({ ESME_E2E_WORKERS: '' }, 20, quiet), 3);
    assert.equal(e2eWorkers({ ESME_E2E_WORKERS: '6' }, 20, quiet), 6);
    assert.equal(e2eWorkers({ ESME_E2E_WORKERS: '5' }, 4, quiet), 5, 'sans la limite du quart des cœurs');
    const warnings = [];
    for (const bad of ['0', '-2', '2.5', 'abc', '17']) assert.equal(e2eWorkers({ ESME_E2E_WORKERS: bad }, 20, (t) => warnings.push(t)), 3);
    assert.equal(warnings.length, 5);
    assert.match(readFileSync(new URL('../playwright.config.js', import.meta.url), 'utf8'), /workers: e2eWorkers\(process\.env/);
});

test('test:touches : sélection (--only-changed pour les tests, specs nommant le module pour le jeu, fumée sinon)', () => {
    assert.deepEqual(namesOf('js/F15Model.js'), ['F15Model', 'F15']);
    assert.deepEqual(namesOf('js/ATC.js'), ['ATC']);
    assert.deepEqual(namesOf('simulator.js'), ['simulator']);
    assert.deepEqual(namesOf('js/sim/HudState.js'), ['HudState', 'Hud']);
    assert.deepEqual(ignoredSpecs(readFileSync(new URL('../playwright.config.js', import.meta.url), 'utf8')),
        ['initiation.spec.js', 'initiation-provence.spec.js', 'initiation-nuit.spec.js', 'chargement-robuste.spec.js', 'anomalies-vol.spec.js', 'images-vol.spec.js', 'pas-manques-mesure.spec.js', 'fumee.spec.js']);
    const specs = {
        'tests/e2e/a.spec.js': "import { x } from './commun.js'; test('F-15', () => window.__sim.aircraftType === 'f15');",
        'tests/e2e/b.spec.js': "test('tour', () => 'ATC'); // match, catch : pas ATC",
        'tests/e2e/c.spec.js': "import { y } from './sim-time.js'; test('c', () => {});",
        'tests/e2e/vol.spec.js': "test('vol', () => {});",
    };
    const helpers = { 'tests/e2e/commun.js': "import { y } from './sim-time.js';", 'tests/e2e/sim-time.js': '' };
    // Seuls des tests ou de l'outillage : --only-changed
    assert.deepEqual(selectTests({ changed: ['tests/e2e/a.spec.js', 'tools/x.mjs', 'package.json'], specs, helpers }).argv, ['--only-changed=origin/main']);
    // Module du jeu : specs qui le nomment (mot entier, casse ignorée : « f15 » oui, « match » ne vaut pas ATC)
    assert.deepEqual(selectTests({ changed: ['js/F15Model.js'], specs, helpers }).argv, ['tests/e2e/a.spec.js']);
    assert.deepEqual(selectTests({ changed: ['js/ATC.js'], specs, helpers }).argv, ['tests/e2e/b.spec.js']);
    // Personne ne le nomme : test de fumée
    const none = selectTests({ changed: ['js/Lighting.js'], specs, helpers });
    assert.deepEqual(none.argv, SMOKE);
    assert.match(none.reason, /fumée/);
    // Jeu + aide de tests/e2e/ : specs qui l'importent, de proche en proche (c directement, a par commun.js)
    assert.deepEqual(selectTests({ changed: ['js/ATC.js', 'tests/e2e/sim-time.js'], specs, helpers }).argv,
        ['tests/e2e/a.spec.js', 'tests/e2e/b.spec.js', 'tests/e2e/c.spec.js']);
});

test('test:touches : verrou GPU pris avant Playwright et rendu après, même en échec ; non obtenu : rien lancé', async () => {
    const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts;
    assert.equal(scripts['test:touches'], 'node tools/test-touches.mjs');
    const select = () => ({ argv: ['--only-changed=origin/main'], reason: 'essai' });
    for (const code of [0, 1]) {
        const events = [];
        const status = await runTestTouches({ log: () => {}, env: { X: '1' }, select, args: ['--project=chromium'],
            gpuLock: async () => { events.push('pris'); return () => events.push('rendu'); },
            run: (argv, env) => { events.push(`lancé ${argv.join(' ')} ${env.X}`); return code; } });
        assert.equal(status, code);
        assert.deepEqual(events, ['pris', 'lancé playwright test --only-changed=origin/main --project=chromium 1', 'rendu']);
    }
    // --list : aucun navigateur, pas de verrou
    let locked = false;
    assert.equal(await runTestTouches({ log: () => {}, select, args: ['--list'], gpuLock: async () => { locked = true; return () => {}; }, run: () => 0 }), 0);
    assert.equal(locked, false);
    // Lanceur qui plante : verrou rendu quand même
    const events = [];
    await assert.rejects(runTestTouches({ log: () => {}, select, gpuLock: async () => () => events.push('rendu'), run: () => { throw new Error('plantage'); } }));
    assert.deepEqual(events, ['rendu']);
    // Verrou non obtenu : rien lancé
    let launched = false;
    await assert.rejects(runTestTouches({ log: () => {}, select, gpuLock: async () => { throw new Error('attente dépassée'); }, run: () => { launched = true; return 0; } }), /attente dépassée/);
    assert.equal(launched, false);
});
