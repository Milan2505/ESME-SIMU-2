// Fenêtre Pannes (lot 11, étape 3a ; js/FailuresWindow.js), parties pures : déclencheur construit d'après les champs
// (accepté par Failures.arm, valeur fausse refusée), états affichés, libellés bilingues de chaque groupe et de chaque
// paramètre du catalogue des trois appareils (aucun identifiant brut montré au joueur). La fenêtre elle-même (DOM) est
// vérifiée dans la vraie page par les tests de bout en bout (étape 3c).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTrigger, formatDuration, describeArmed, paramName, paramValue, KINDS } from '../js/FailuresWindow.js';
import { Failures, catalogFor } from '../js/Failures.js';

test('déclencheur d\'après les champs de la fenêtre, accepté par Failures.arm ; valeur fausse refusée', () => {
    assert.deepEqual(buildTrigger('now', ''), { kind: 'now' });
    assert.deepEqual(buildTrigger('delay', '90'), { kind: 'delay', seconds: 90 });
    assert.deepEqual(buildTrigger('altitude', '500', 'below'), { kind: 'altitude', feet: 500, direction: 'below' });
    assert.deepEqual(buildTrigger('speed', '60', 'above'), { kind: 'speed', knots: 60, direction: 'above' });
    assert.deepEqual(buildTrigger('random', '2,5'), { kind: 'random', meanMinutes: 2.5 });   // (virgule décimale)
    for (const bad of ['', ' ', 'abc', '-5', 'NaN', 'Infinity']) assert.equal(buildTrigger('delay', bad), null, `« ${bad} »`);
    assert.equal(buildTrigger('inconnu', '5'), null);
    const failures = new Failures({ aircraft: 'c172', random: () => 0.5 });
    for (const kind of Object.keys(KINDS)) {
        assert.equal(failures.arm('pitot', buildTrigger(kind, '10', 'above')), true, kind);
        failures.repairAll();
    }
});

test('états affichés : durées, panne armée selon son déclencheur (français et anglais)', () => {
    assert.equal(formatDuration(0), '0 s');
    assert.equal(formatDuration(45.9), '45 s');
    assert.equal(formatDuration(125), '2 min 05 s');
    assert.equal(formatDuration(3720), '1 h 02 min');
    assert.equal(formatDuration(-3), '0 s');
    const failures = new Failures({ aircraft: 'c172', random: () => 0.5 });
    failures.arm('alternator', { kind: 'delay', seconds: 90 });
    failures.arm('vacuum', { kind: 'altitude', feet: 500, direction: 'above' });
    failures.arm('pitot', { kind: 'speed', knots: 60.5, direction: 'below' });
    failures.arm('static', { kind: 'random', meanMinutes: 5 });
    for (let i = 0; i < 120 * 30; i++) failures.tick(1 / 120, { heightFt: 0, iasKt: 0, onGround: true });
    const by = Object.fromEntries(failures.armed.map((a) => [a.id, a]));
    assert.equal(describeArmed(by.alternator, failures.time, 'fr'), 'armée : dans 1 min 00 s');
    assert.equal(describeArmed(by.alternator, failures.time, 'en'), 'armed : in 1 min 00 s');
    assert.equal(describeArmed(by.vacuum, failures.time, 'fr'), 'armée : en passant au-dessus de 500 ft');
    assert.equal(describeArmed(by.pitot, failures.time, 'fr'), 'armée : en ralentissant sous 60,5 kt');
    assert.equal(describeArmed(by.pitot, failures.time, 'en'), 'armed : slowing through 60.5 kt');
    // (aléatoire : l'instant tiré n'est pas montré)
    assert.equal(describeArmed(by.static, failures.time, 'fr'), 'armée : aléatoire, moyenne 5 min');
});

test('libellés bilingues de chaque paramètre du catalogue des trois appareils ; volet figé : gauche / droit', () => {
    for (const aircraft of ['c172', 'f15', 'r44']) {
        for (const entry of catalogFor(aircraft)) {
            assert.ok(entry.label.fr && entry.label.en, entry.id);
            for (const [name, values] of Object.entries(entry.params ?? {})) {
                for (const lang of ['fr', 'en']) {
                    assert.notEqual(paramName(entry.id, name, lang), name, `${aircraft} ${entry.id} ${name} ${lang}`);
                    // (en anglais, jamais l'identifiant français ; en français, gauche / droite sont déjà les mots)
                    for (const v of values) {
                        const shown = paramValue(entry.id, name, v, lang);
                        assert.ok(shown, `${aircraft} ${entry.id} ${v} ${lang}`);
                        if (lang === 'en' || !['gauche', 'droite'].includes(v)) assert.notEqual(shown, String(v), `${aircraft} ${entry.id} ${v} ${lang}`);
                    }
                }
            }
        }
    }
    assert.equal(paramName('flapsSplit', 'side', 'fr'), 'Volet figé');
    assert.equal(paramValue('flapsSplit', 'side', 'gauche', 'fr'), 'gauche');
    assert.equal(paramValue('flapsSplit', 'side', 'droite', 'fr'), 'droit');
    assert.equal(paramValue('magneto', 'side', 'droite', 'fr'), 'droite');
    assert.equal(paramValue('jetEngine', 'relight', false, 'en'), 'after repair');
});
