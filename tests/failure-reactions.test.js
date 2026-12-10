// Réactions du pilote aux pannes (lot 11, étape 3a ; js/FailureReactions.js) : une entrée GESTURES par panne du
// catalogue des trois appareils (geste ou null explicite) ; chaque geste non nul relevé sur l'état des vrais systèmes
// (Systems, JetSystems, R44Systems, lus par observe) et des commandes du modèle de vol, à l'instant où il est fait, avec
// son délai depuis le début de la panne ; geste nul : rien de suivi (« aucun geste attendu »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogFor, Failures } from '../js/Failures.js';
import { GESTURES, NO_GESTURE, gestureFor, observe, FailureReactions } from '../js/FailureReactions.js';
import { Systems } from '../js/Systems.js';
import { JetSystems } from '../js/JetSystems.js';
import { R44Systems } from '../js/R44Systems.js';
import { Avionics } from '../js/Avionics.js';
import { makeAircraft, airborne, KT } from './helpers/flight.js';

const AIRCRAFT = ['c172', 'f15', 'r44'];
const DT = 1 / 120;

test('GESTURES : une entrée par panne du catalogue de chaque appareil, geste ou null explicite, rien de plus', () => {
    for (const aircraft of AIRCRAFT) {
        const ids = catalogFor(aircraft).map((e) => e.id);
        assert.deepEqual(Object.keys(GESTURES[aircraft]).sort(), [...ids].sort(), aircraft);
        for (const id of ids) {
            const g = gestureFor(aircraft, id);
            assert.notEqual(g, undefined, `${aircraft} ${id}`);
            if (g === null) continue;
            assert.equal(typeof g.gesture, 'string');
            assert.ok(g.label.fr && g.label.en, `${aircraft} ${id} : libellé`);
            assert.match(g.source, /p\. \d|non relu/, `${aircraft} ${id} : source`);
            assert.equal(typeof g.detect, 'function');
        }
    }
    assert.equal(gestureFor('c172', 'inconnue'), undefined);
    assert.ok(NO_GESTURE.fr && NO_GESTURE.en);
    // Gestes nuls du plan (docs/lot-11-pannes.md, étape 3)
    const none = { c172: ['battery', 'vacuum', 'transponder', 'instrument'], f15: ['generator', 'hydraulic'], r44: ['hydraulic', 'oilPressure'] };
    for (const aircraft of AIRCRAFT) {
        const nulls = Object.entries(GESTURES[aircraft]).filter(([, g]) => g === null).map(([id]) => id);
        assert.deepEqual(nulls.sort(), none[aircraft].sort(), aircraft);
    }
});

// Banc : appareil, état des vrais objets (systèmes, modèle de vol, avionique), panne qui commence à t0, relevés pas à pas
function bench(aircraft) {
    const systems = aircraft === 'f15' ? new JetSystems() : aircraft === 'r44' ? new R44Systems() : new Systems();
    const fixture = aircraft === 'c172' ? airborne(makeAircraft({ seed: 2 }), { altitude: 1500, speed: 90 * KT, throttle: 0.6 }) : null;
    const model = fixture?.model ?? { throttle: 0.6, controls: { roll: 0 } };
    const avionics = new Avionics();
    const reactions = new FailureReactions({ aircraft });
    let t = 0, iasKt = 90;
    const read = () => observe(aircraft, { systems, model, avionics, iasKt });
    return {
        systems, model, avionics, reactions,
        set ias(v) { iasKt = v; },
        get t() { return t; },
        start(id, params = {}) { assert.equal(reactions.start(id, t, params), true, id); },
        // Avance de seconds s ; rend les gestes relevés
        run(seconds, each) {
            const out = [];
            for (let i = 0, n = Math.round(seconds / DT); i < n; i++) {
                t += DT;
                each?.();
                out.push(...reactions.update(t, read()));
            }
            return out;
        },
    };
}
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

// Geste fait à l'instant at (s après le début) : relevé une fois, à ce pas, délai juste ; rien avant
function expectGesture(b, id, at, act, { params = {}, before } = {}) {
    b.run(1);   // (le début de la panne n'est pas t = 0)
    const t0 = b.t;
    b.start(id, params);
    const early = b.run(at, before);
    assert.deepEqual(early, [], `${id} : rien avant le geste`);
    act();
    const done = b.run(DT);
    assert.equal(done.length, 1, `${id} : geste relevé`);
    assert.equal(done[0].id, id);
    assert.equal(done[0].already, false);
    near(done[0].delay, at + DT, 1e-6);
    near(done[0].t, t0 + at + DT, 1e-6);
    assert.deepEqual(b.run(1), [], `${id} : relevé une seule fois`);
    assert.deepEqual(b.reactions.pending, []);
    return done[0];
}

test('Cessna : chaque geste relevé sur l\'état des systèmes et des commandes, à l\'instant où il est fait', () => {
    // Alternateur (POH p. 3-9) : AVIONICS sur OFF (les deux interrupteurs du jeu)
    let b = bench('c172');
    expectGesture(b, 'alternator', 4, () => { b.systems.switches.avionics2 = false; }, { before: () => { b.systems.switches.avionics = false; } });
    // … ou MASTER coupé (les deux côtés) puis remis : relevé au retour sur ON
    b = bench('c172');
    b.start('alternator');
    b.systems.switches.masterAlt = b.systems.switches.masterBat = false;
    assert.deepEqual(b.run(2), []);
    b.systems.switches.masterBat = true;
    assert.deepEqual(b.run(1), []);
    b.systems.switches.masterAlt = true;
    assert.equal(b.run(DT)[0]?.gesture, 'avionicsOff');
    // Magnéto (p. 3-16) : clé quittée de BOTH
    b = bench('c172');
    expectGesture(b, 'magneto', 3, () => b.systems.turnMagnetos(-1), { params: { side: 'gauche' } });
    // Moteur (p. 3-4) : 65 KIAS ±5 (vitesse vraie)
    b = bench('c172');
    expectGesture(b, 'engine', 10, () => { b.ias = 69; }, { before: () => { b.ias = 75; } });
    // Perte partielle : mixture touchée (ou réchauffe, ou clé)
    b = bench('c172');
    expectGesture(b, 'enginePartial', 2.5, () => b.systems.setMixture(0.9), { params: { level: 'legere' } });
    b = bench('c172');
    expectGesture(b, 'enginePartial', 2.5, () => { b.systems.switches.carbHeat = true; });
    // Huile : gaz réduits d'au moins 10 % de la course
    b = bench('c172');
    expectGesture(b, 'oilPressure', 5, () => { b.model.throttle = 0.4; }, { before: () => { b.model.throttle = 0.55; } });
    // Givrage, Pitot, statique : réchauffe carburateur, réchauffe Pitot, prise de secours
    for (const [id, sw] of [['carbIce', 'carbHeat'], ['pitot', 'pitotHeat'], ['static', 'altStatic']]) {
        b = bench('c172');
        expectGesture(b, id, 7, () => { b.systems.switches[sw] = true; });
    }
    // COM : micro sur l'autre radio (boîte audio)
    b = bench('c172');
    expectGesture(b, 'com1', 6, () => b.avionics.use('audio:mic', 1));   // (sélecteur MIC de la boîte audio, comme la cabine)
    b = bench('c172');
    b.avionics.audio.mic = 'com2';
    expectGesture(b, 'com2', 6, () => { b.avionics.audio.mic = 'com1'; });
});

test('Cessna, volets : levier ramené sur les volets bloqués ; volets dissymétriques contrés ou rentrés (modèle de vol réel)', () => {
    // Volets bloqués rentrés : levier sorti d'un cran (les volets ne suivent pas), puis ramené à 0
    let b = bench('c172');
    b.model.flapsPowered = false;
    const stepModel = () => b.model.step(DT);
    b.run(1);
    b.start('flapsJam');
    b.model.setFlapLevel(1);
    assert.deepEqual(b.run(3, stepModel), []);
    near(b.model.flaps, 0);
    b.model.setFlapLevel(0);
    const jam = b.run(DT, stepModel);
    assert.equal(jam[0]?.gesture, 'flapLeverMatched');
    near(jam[0].delay, 3 + DT);
    // Volets dissymétriques (volet gauche figé rentré, le droit suit le levier) : ailerons contrés vers l'aile qui a le plus
    // de volet (droite : roulis + = à gauche, donc contrer = roulis négatif)
    b = bench('c172');
    b.model.flapJammedSide = 0;
    b.run(1);
    b.start('flapsSplit', { side: 'gauche' });
    b.model.setFlapLevel(2);
    assert.deepEqual(b.run(4, stepModel), []);
    assert.ok(b.model.flapsSide[1] > b.model.flapsSide[0] + 0.3, `volets ${b.model.flapsSide}`);
    b.model.controls.roll = 0.5;   // (ailerons du mauvais côté : pas un geste)
    assert.deepEqual(b.run(0.5, stepModel), []);
    b.model.controls.roll = -0.2;  // (pas assez)
    assert.deepEqual(b.run(0.5, stepModel), []);
    b.model.controls.roll = -0.4;
    const split = b.run(DT, stepModel);
    assert.equal(split[0]?.gesture, 'splitCountered');
    near(split[0].delay, 5 + DT);
    // … ou levier ramené d'un cran vers 0
    b = bench('c172');
    b.model.flapJammedSide = 1;
    b.start('flapsSplit', { side: 'droite' });
    b.model.setFlapLevel(2);
    assert.deepEqual(b.run(4, stepModel), []);
    b.model.setFlapLevel(1);
    assert.equal(b.run(DT, stepModel)[0]?.gesture, 'splitCountered');
});

test('F-15 et R44 : gestes relevés sur JetSystems et R44Systems', () => {
    // F-15, réacteur droit éteint : ENG MASTER droit sur OFF (le gauche ne compte pas)
    let b = bench('f15');
    expectGesture(b, 'jetEngine', 4, () => b.systems.toggle('masterR'), { params: { side: 'droite' } });
    b = bench('f15');
    b.start('jetEngine', { side: 'gauche' });
    b.systems.toggle('masterR');
    assert.deepEqual(b.run(1), [], 'ENG MASTER de l\'autre côté : pas le geste');
    b.systems.engines[0].cranking = true;   // (rallumage lancé du côté éteint)
    assert.equal(b.run(DT)[0]?.gesture, 'deadEngineSecured');
    // R44 : collectif baissé (p. 3-2), GOV OFF (p. 3-7), disjoncteur CLUTCH tiré (p. 3-9), ALT coupé puis remis (p. 3-10)
    b = bench('r44');
    b.systems.collective = 0.6;
    expectGesture(b, 'engine', 1.5, () => { b.systems.collective = 0.4; }, { before: () => { b.systems.collective = 0.55; } });
    b = bench('r44');
    expectGesture(b, 'governor', 3, () => b.systems.toggle('governor'));
    b = bench('r44');
    expectGesture(b, 'clutch', 9, () => { b.systems.clutchBreaker = false; });
    b = bench('r44');
    expectGesture(b, 'alternator', 2, () => { b.systems.switches.alternator = true; }, { before: () => { b.systems.switches.alternator = false; } });
});

test('geste déjà en place au début de la panne : relevé au premier relevé, already = true', () => {
    const b = bench('c172');
    b.systems.switches.pitotHeat = true;
    b.start('pitot');
    const [r] = b.run(DT);
    assert.equal(r.gesture, 'pitotHeat');
    assert.equal(r.already, true);
    near(r.delay, DT);
});

test('aucun geste attendu (null) : rien de suivi ; panne remise en état avant le geste : plus rien relevé', () => {
    const reactions = new FailureReactions({ aircraft: 'c172' });
    for (const id of ['battery', 'vacuum', 'transponder', 'instrument']) assert.equal(reactions.start(id, 0), false, id);
    assert.equal(reactions.start('jetEngine', 0), false);   // (panne d'un autre appareil)
    assert.deepEqual(reactions.pending, []);
    const b = bench('c172');
    b.start('carbIce');
    b.run(2);
    b.reactions.stop('carbIce');
    b.systems.switches.carbHeat = true;
    assert.deepEqual(b.run(1), []);
    assert.deepEqual(b.reactions.records, []);
});

test('branché sur les événements du module des pannes (Failures.onEvent) : début suivi, remise en état arrêtée', () => {
    const failures = new Failures({ aircraft: 'c172' });
    const systems = new Systems();
    const reactions = new FailureReactions({ aircraft: 'c172' });
    failures.onEvent((event) => reactions.handle(event));
    const truth = { heightFt: 2000, iasKt: 90, onGround: false };
    failures.arm('pitot', { kind: 'delay', seconds: 10 });
    failures.arm('static', { kind: 'delay', seconds: 12 });
    let recorded = [];
    for (let i = 0; i < 120 * 20; i++) {
        failures.tick(DT, truth);
        if (failures.time >= 13 && failures.failed('static')) failures.repair('static');
        if (failures.time >= 16) systems.switches.pitotHeat = systems.switches.altStatic = true;
        recorded.push(...reactions.update(failures.time, observe('c172', { systems, iasKt: 90 })));
    }
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].id, 'pitot');
    near(recorded[0].delay, 6, 2 * DT);
    reactions.reset('r44');
    assert.deepEqual(reactions.records, []);
    assert.equal(reactions.aircraft, 'r44');
});
