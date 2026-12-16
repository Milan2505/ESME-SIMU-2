// Pannes programmables du F-15C (lot 11, étape 2 ; js/Failures.js, js/JetSystems.js, js/F15Warnings.js, facteur
// controlAuthority de js/FlightModel.js). Le manuel du F-15 (T.O. 1F-15A-1) n'est pas public : effets et chiffres non
// relus, sauf la NASA (entrées d'air en position haute de secours sans pression hydraulique, TM-4590 p. 4 du PDF, relu ;
// pilotage aux moteurs sans gouvernes, TM-4320 p. 3-4, relu : non modélisé, d'où le plancher d'autorité de 0,1).
// - Sans panne : vol au banc (FlightModel + JetSystems) identique au bit près à celui d'avant l'étape 2, module de
//   pannes branché et controlAuthority écrit à chaque pas comme simulator.js (empreinte relevée sur le commit 562e44d).
// - Réacteur : extinction (événement stop), poussée de l'autre seul (moitié à régime égal), voyants (génératrice, OIL
//   PRESS, voix « LEFT ENGINE OUT »), rallumage au JFS refusé pendant la panne, permis une fois remise en état ou avec
//   params.relight.
// - Génératrice : getter et voyant du côté, l'autre tient le réseau, MASTER CAUTION.
// - Hydraulique : circuits, voyant HYD et MASTER CAUTION, autorité 1 / 0,6 / 0,1, entrées d'air en secours sans pression.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAircraft, airborne, run, attitude, KT } from './helpers/flight.js';
import { jetFingerprint } from './helpers/aircraft-fingerprint.js';
import { F15 } from '../js/F15.js';
import { JetSystems } from '../js/JetSystems.js';
import { Failures, catalogFor } from '../js/Failures.js';
import { inletSchedule } from '../js/F15Model.js';
import { empreinteSysteme } from './helpers/empreintes-systeme.js';

// (AudioUnlock.js écoute la page à son chargement : écouteurs factices, comme tests/f15-warnings.test.js)
const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { F15Warnings } = await import('../js/F15Warnings.js');

const DT = 1 / 120;
// Empreinte du vol au banc du F-15 sans panne, relevée sur le commit 562e44d (avant l'étape 2), Node 26. Si le modèle de
// vol ou JetSystems change volontairement plus tard, la relever de nouveau sur le commit d'avant ce changement :
// node -e "import('./tests/helpers/aircraft-fingerprint.js').then((m) => console.log(m.jetFingerprint().digest))"
// (Linux : relevée par la CI, voir tests/helpers/empreintes-systeme.js)
const BEFORE = empreinteSysteme({
    win32: '327102143c0d572640f1b546bec7db63aa7f1b71c3c73d98092a75c21bf0dd7a',
    linux: '49f06e24c512f0fc5e535da2ab6bbf61967c495f4ad3ce461eef93ae91911cca',
});

function jet() {
    const sys = new JetSystems();
    const failures = new Failures({ aircraft: 'f15' });
    sys.failures = failures;
    const events = [];
    for (const type of ['stop', 'start', 'startfail']) sys.addEventListener(type, (e) => events.push({ type, detail: e.detail }));
    return { sys, failures, events };
}
// Systèmes au pas (vol à 150 m/s), comme systemsTick : pannes puis systèmes
function step({ sys, failures }, seconds, throttle = 0.6) {
    for (let t = 0; t < seconds; t += DT) {
        failures.tick(DT, null);
        sys.update(DT, throttle, 150);
    }
}
// État donné aux alarmes (F15Warnings.update) : en vol, 3 000 m, sans dégâts
function warnState(sys) {
    return {
        powered: sys.busPowered, airborne: true, crashed: false, position: { x: 0, y: 3000, z: 0 }, velocity: { x: 0, y: 0, z: -150 },
        ground: () => 0, wheelHeight: 0, speed: 150, g: 1, mass: 15000, mach: 0.5, gear: 0, speedbrake: 0, canopy: 0,
        fuelKg: sys.fuelKg, engines: sys.engines, systemWarnings: sys.warnings, jfsLow: false,
        damage: { fire: [0, 0], engines: [100, 100], tail: 0, wings: [0, 0], structure: 100 },
    };
}

test('F-15 sans panne : vol au banc identique au bit près à celui d\'avant l\'étape 2 (pannes branchées, autorité écrite)', () => {
    const plain = jetFingerprint();
    assert.equal(plain.digest, BEFORE, 'empreinte du vol d\'avant l\'étape 2');
    assert.equal(jetFingerprint({ touch: true }).digest, BEFORE, 'module de pannes branché, controlAuthority = 1 à chaque pas');
    assert.ok(plain.liftoff && !plain.crashed, JSON.stringify(plain));
    // Sans panne : pression hydraulique et génératrices comme avant le lot 11, autorité 1
    const sys = new JetSystems();
    assert.equal(sys.hydraulicPressure, sys.engines.some((e) => e.running && e.n2 > 40));
    assert.deepEqual(sys.hydraulics, { pc1: true, pc2: true, utility: true });
    assert.equal(sys.controlAuthority, 1);
    assert.equal(sys.warnings.hydraulic, false);
    sys.coldAndDark();
    assert.equal(sys.hydraulicPressure, false, 'réacteurs arrêtés : plus de pression (comme avant)');
    assert.equal(sys.controlAuthority, 1, 'sans panne, autorité intacte même réacteurs arrêtés (comportement d\'avant gardé)');
});

test('catalogue du F-15 : réacteur, génératrice, hydraulique ; pannes du Cessna refusées', () => {
    assert.deepEqual(catalogFor('f15').map((e) => e.id), ['jetEngine', 'generator', 'hydraulic']);
    for (const e of catalogFor('f15')) assert.match(e.source, /non relu/, `${e.id} : marqué non relu`);
    const f = new Failures({ aircraft: 'f15' });
    assert.equal(f.trigger('alternator'), false);
    assert.equal(f.trigger('jetEngine'), true);
    assert.deepEqual(f.params('jetEngine'), { side: 'gauche', relight: false });
});

test('réacteur gauche : extinction, poussée moitié à régime égal, voyants et voix, rallumage refusé puis permis à la remise en état', () => {
    const normal = jet(), failed = jet();
    step(normal, 2);
    step(failed, 2);
    failed.failures.trigger('jetEngine', { side: 'gauche' });
    step(normal, 15, 0.7);
    step(failed, 15, 0.7);
    const { sys, failures, events } = failed;
    assert.equal(sys.engines[0].running, false, 'réacteur gauche éteint');
    assert.equal(sys.engines[1].running, true, 'le droit tourne');
    assert.deepEqual(events.filter((e) => e.type === 'stop').map((e) => e.detail), [{ side: 0, reason: 'panne' }]);
    assert.ok(Math.abs(sys.engines[1].n2 - normal.sys.engines[1].n2) < 1e-9, 'même régime du réacteur restant');
    const ratio = sys.thrust / normal.sys.thrust;
    assert.ok(Math.abs(ratio - 0.5) < 0.01, `poussée ${ratio.toFixed(3)} de la normale`);
    // Voyants : génératrice gauche, OIL PRESS ; voix « Left engine out » ; l'autre génératrice tient le réseau
    assert.equal(sys.warnings.genL, true);
    assert.equal(sys.warnings.genR, false);
    assert.equal(sys.generatorOn, true);
    const w = new F15Warnings();
    w.update(0.5, warnState(sys));
    assert.equal(w.alarms.genL, true, 'L GEN OUT');
    assert.equal(w.alarms.oilPress, true, 'OIL PRESS');
    assert.equal(w.alarms.masterCaution, true);
    assert.ok(w._active.has('engineL'), 'voix « Left engine out »');
    // Rallumage au JFS refusé tant que la panne dure (un seul message)
    sys.pullJfs();
    step(failed, 10, 0);
    assert.equal(sys.jfsReady, true);
    sys.crankEngine(0);
    step(failed, 20, 0);
    assert.equal(sys.engines[0].running, false, 'pas d\'allumage pendant la panne');
    assert.equal(events.filter((e) => e.type === 'startfail').length, 1, 'un message');
    // Remise en état : le lancement en cours allume le réacteur
    failures.repair('jetEngine');
    step(failed, 10, 0);
    assert.equal(sys.engines[0].running, true, 'rallumé au JFS après la remise en état');
    assert.equal(events.filter((e) => e.type === 'start').length, 1);
});

test('réacteur droit avec rallumage permis (params.relight) : éteint une fois, rallumé au JFS pendant la panne', () => {
    const { sys, failures, events } = jet();
    failures.trigger('jetEngine', { side: 'droite', relight: true });
    step({ sys, failures }, 5, 0);
    assert.equal(sys.engines[1].running, false);
    assert.equal(sys.engines[0].running, true);
    sys.pullJfs();
    step({ sys, failures }, 10, 0);
    sys.crankEngine(1);
    step({ sys, failures }, 20, 0);
    assert.equal(sys.engines[1].running, true, 'rallumé, panne toujours active');
    assert.equal(failures.failed('jetEngine'), true);
    assert.equal(events.filter((e) => e.type === 'stop').length, 1, 'pas de nouvelle extinction tant que la panne dure');
});

test('génératrice droite : getter et voyant du côté, la gauche tient le réseau, MASTER CAUTION ; remise en état', () => {
    const { sys, failures } = jet();
    step({ sys, failures }, 1);
    failures.trigger('generator', { side: 'droite' });
    step({ sys, failures }, 1);
    assert.equal(sys.warnings.genR, true);
    assert.equal(sys.warnings.genL, false);
    assert.equal(sys.generatorOn, true, 'la gauche débite');
    assert.equal(sys.volts, 28);
    assert.equal(sys.engines[1].running, true, 'réacteur intact');
    const w = new F15Warnings();
    w.update(0.5, warnState(sys));
    assert.equal(w.alarms.genR, true, 'R GEN OUT');
    assert.equal(w.alarms.genL, false);
    assert.equal(w.alarms.masterCaution, true);
    // Les deux génératrices perdues (gauche coupée à l'interrupteur) : batterie seule
    sys.toggle('genL');
    assert.equal(sys.generatorOn, false);
    assert.ok(sys.volts < 28 && sys.busPowered, 'batterie seule');
    sys.toggle('genL');
    failures.repair('generator');
    assert.equal(sys.warnings.genR, false);
});

test('hydraulique : circuits, voyant HYD et MASTER CAUTION, autorité 1 / 0,6 / 0,1, entrées d\'air en secours sans pression', () => {
    const cases = [
        { circuit: 'pc1', expect: { pc1: false, pc2: true, utility: true }, authority: 1, pressure: true },
        { circuit: 'pc2', expect: { pc1: true, pc2: false, utility: true }, authority: 1, pressure: true },
        { circuit: 'utility', expect: { pc1: true, pc2: true, utility: false }, authority: 1, pressure: true },
        { circuit: 'all', expect: { pc1: false, pc2: false, utility: false }, authority: 0.1, pressure: false },
    ];
    for (const c of cases) {
        const { sys, failures } = jet();
        step({ sys, failures }, 1);
        failures.trigger('hydraulic', { circuit: c.circuit });
        assert.deepEqual(sys.hydraulics, c.expect, c.circuit);
        assert.equal(sys.controlAuthority, c.authority, c.circuit);
        assert.equal(sys.hydraulicPressure, c.pressure, c.circuit);
        assert.equal(sys.warnings.hydraulic, true, c.circuit);
        const w = new F15Warnings();
        w.update(0.5, warnState(sys));
        assert.equal(w.alarms.hydraulic, true, `${c.circuit} : HYD`);
        assert.equal(w.alarms.masterCaution, true, `${c.circuit} : MASTER CAUTION`);
        assert.ok(w._active.has('hydraulic'), `${c.circuit} : voix « Hydraulic »`);
        failures.repair('hydraulic');
        assert.equal(sys.controlAuthority, 1);
        assert.equal(sys.warnings.hydraulic, false);
    }
    // UTILITY seul : PC-2 en panne et réacteur gauche éteint (pompe de PC-1 perdue avec lui)
    const { sys, failures } = jet();
    failures.trigger('hydraulic', { circuit: 'pc2' });
    failures.trigger('jetEngine', { side: 'gauche' });
    step({ sys, failures }, 10);
    assert.deepEqual(sys.hydraulics, { pc1: false, pc2: false, utility: true });
    assert.equal(sys.controlAuthority, 0.6);
    // Entrées d'air (F15Model.inletSchedule, non modifié) : sans pression, butée haute en vol (0°), comme le dit la NASA
    const flight = { mach: 0.7, alphaDeg: 5, onGround: false, airspeed: 200 };
    const none = jet();
    none.failures.trigger('hydraulic', { circuit: 'all' });
    assert.equal(inletSchedule({ ...flight, hydraulics: none.sys.hydraulicPressure }).inlet, 0, 'sans pression : position haute de secours');
    assert.ok(inletSchedule({ ...flight, hydraulics: sys.hydraulicPressure }).inlet > 0, 'UTILITY : commande normale');
});

test('autorité des gouvernes (FlightModel.controlAuthority) : 0,1 -> roulis presque perdu ; 1 -> rien de changé', () => {
    const roll = (authority) => {
        const f = airborne(makeAircraft({ aircraft: F15, seed: 2 }), { altitude: 3000, speed: 300 * KT, throttle: 0.7 });
        f.model.jetThrust = 90000;
        f.model.controlAuthority = authority;
        run(f, 2, { pilot: () => { f.model.controls.roll = 0.5; } });
        return Math.abs(attitude(f).bank);
    };
    const full = roll(1), utility = roll(0.6), none = roll(0.1);
    assert.ok(full > 0.3, `inclinaison prise en 2 s, autorité 1 : ${(full * 57.3).toFixed(1)}°`);
    assert.ok(utility < full && utility > none, `0,6 : ${(utility * 57.3).toFixed(1)}°`);
    assert.ok(none < full * 0.25, `0,1 : ${(none * 57.3).toFixed(1)}° contre ${(full * 57.3).toFixed(1)}°`);
});
