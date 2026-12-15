// Banc des anomalies des tests de bout en bout (tests/helpers/anomalies.js, US-135, relecture du 15/12/2026) : marque
// t0 après la mise en vol, gels du banc chargé laissés de côté, jamais dans npm run test:anomalies (gel : true).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertsSince, loadedBench } from './helpers/anomalies.js';

const entry = (type, gravite, t, derniere = t) => ({ type, gravite, t, derniere, valeurs: {} });

test('banc chargé : SwiftShader (ESME_E2E_GPU=0) ou plus d\'un simulateur ; carte graphique et un seul simulateur : non', () => {
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '0' }, workers: 1 }), true);
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '1' }, workers: 3 }), true);
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '1' }, workers: 1 }), false);
    assert.equal(loadedBench({ env: {}, workers: 1 }), false);
});

test('alertes depuis t0 : notées ou répétées après la mise en vol ; informations jamais ; gels laissés de côté sur demande', () => {
    const entries = [
        entry('gel', 'alerte', 50),                 // hangar, avant t0
        entry('gel', 'alerte', 60, 105),            // départ, répété après t0
        entry('image-longue', 'info', 110),
        entry('pas-manques', 'alerte', 120),
        entry('gel', 'grave', 130),
        entry('fichier-echec', 'alerte', 90),       // avant t0
    ];
    assert.deepEqual(alertsSince(entries, { t0: 100 }).map((e) => [e.type, e.t]), [['gel', 60], ['pas-manques', 120], ['gel', 130]]);
    assert.deepEqual(alertsSince(entries, { t0: 100, gel: false }).map((e) => e.type), ['pas-manques']);
    assert.equal(alertsSince(entries).length, 5, 'sans marque : toute la session');
});
