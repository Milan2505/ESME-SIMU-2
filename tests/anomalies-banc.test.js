// Banc des anomalies des tests de bout en bout (tests/helpers/anomalies.js, US-135, relectures du 15/12/2026) : toute la
// session jugée, gels du banc chargé laissés de côté, jamais dans npm run test:anomalies (gel : true).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertsOf, loadedBench } from './helpers/anomalies.js';

const entry = (type, gravite, t, derniere = t) => ({ type, gravite, t, derniere, valeurs: {} });

test('banc chargé : SwiftShader (ESME_E2E_GPU=0) ou plus d\'un simulateur ; carte graphique et un seul simulateur : non', () => {
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '0' }, workers: 1 }), true);
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '1' }, workers: 3 }), true);
    assert.equal(loadedBench({ env: { ESME_E2E_GPU: '1' }, workers: 1 }), false);
    assert.equal(loadedBench({ env: {}, workers: 1 }), false);
});

test('alertes de toute la session, avant la mise en vol comprise ; informations jamais ; seuls les gels laissés de côté sur demande', () => {
    const entries = [
        entry('gel', 'alerte', 50),                 // hangar (vrai gel sur poste libre : alerte, décision de Milan)
        entry('gel', 'alerte', 60, 105),            // départ, répété en vol
        entry('image-longue', 'info', 110),
        entry('pas-manques', 'alerte', 120),
        entry('gel', 'grave', 130),
        entry('fichier-echec', 'alerte', 90),       // avant la mise en vol : jugé comme sur main
    ];
    assert.deepEqual(alertsOf(entries).map((e) => [e.type, e.t]),
        [['gel', 50], ['gel', 60], ['pas-manques', 120], ['gel', 130], ['fichier-echec', 90]]);
    assert.deepEqual(alertsOf(entries, { gel: false }).map((e) => e.type), ['pas-manques', 'fichier-echec'],
        'banc chargé : seuls les gels écartés, les autres types d\'avant la mise en vol restent jugés');
});

// US-155 : « cadence-basse » (moyenne sous 30 i/s plus de 10 s en vol) : un banc chargé (SwiftShader, ~10 i/s, ou trois
// simulateurs à la fois) la fait de lui-même ; laissée de côté comme le gel, toujours jugée par npm run test:anomalies
test('US-155 : banc chargé : cadence-basse laissée de côté comme le gel ; jugée sinon (test:anomalies)', () => {
    const entries = [
        entry('cadence-basse', 'grave', 40),
        entry('cadence-basse', 'info', 30),
        entry('gel', 'alerte', 50),
        entry('pas-manques', 'alerte', 120),
    ];
    assert.deepEqual(alertsOf(entries).map((e) => [e.type, e.gravite]), [['cadence-basse', 'grave'], ['gel', 'alerte'], ['pas-manques', 'alerte']]);
    assert.deepEqual(alertsOf(entries, { gel: false }).map((e) => e.type), ['pas-manques']);
});
