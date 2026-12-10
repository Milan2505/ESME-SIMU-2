// Pannes du Cessna 172P (lot 11, étape 1a : électricité et radios), avec Systems, Avionics et Failures réels, au pas
// (comme tests/primer.test.js) : alternateur (voyant VOLTS, ampèremètre en décharge, tension 28 -> 24 V, autonomie de la
// batterie dans les ordres de grandeur de l'AFH p. 18-13 et de l'IFH p. 11-6, procédure du POH p. 3-9 sans effet tant
// que la panne dure), batterie, COM 1 / COM 2 (partie COM seule) et transpondeur (Avionics.powered). Réseau à 28 V
// (POH p. 7-24, OCR ManualsLib, scan non relu) : changement annoncé du lot 11, exigé ici. Sans panne : sorties des
// systèmes identiques au bit près à celles d'un Systems sans module de pannes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Systems } from '../js/Systems.js';
import { Avionics } from '../js/Avionics.js';
import { Failures } from '../js/Failures.js';

const STEP = 0.1;
// Avion prêt à voler, moteur en marche, avec un module de pannes branché comme dans simulator.js (systemsTick)
function plane() {
    const systems = new Systems();
    const failures = new Failures({ aircraft: 'c172' });
    systems.failures = failures;
    return { systems, failures };
}
// Avance de `seconds` s ; throttle 0,5 : ~1 700 tr/min (formule des systèmes, sans modèle de vol), alternateur excité
function run(systems, seconds, throttle = 0.5, failures = systems.failures) {
    for (let t = 0; t < seconds - 1e-9; t += STEP) {
        failures?.tick(STEP, { heightFt: 3000, iasKt: 100, onGround: false });
        systems.update(STEP, throttle, 50);
    }
}
// Temps (s) jusqu'à la batterie vide (réseau éteint), au plus `limit` s
function timeToDark(systems, limit = 4 * 3600) {
    let t = 0;
    while (systems.busPowered && t < limit) {
        systems.failures?.tick(STEP, { heightFt: 3000, iasKt: 100, onGround: false });
        systems.update(STEP, 0.5, 50);
        t += STEP;
    }
    return t;
}
const allOn = (systems) => Object.assign(systems.switches, { land: true, taxi: true, pitotHeat: true, nav: true, strobe: true,
    beacon: true, avionics: true, avionics2: true });
// Délestage (POH p. 3-9 : « Nonessential Radio and Electrical Equipment -- OFF » ; AFH p. 18-14) : une NAV/COM et le
// transpondeur (barre avionique 1) gardés, feux, phares, réchauffe Pitot et barre avionique 2 coupés
const shed = (systems) => Object.assign(systems.switches, { land: false, taxi: false, pitotHeat: false, nav: false, strobe: false,
    beacon: false, avionics: true, avionics2: false });

test('réseau à 28 V (changement annoncé, POH p. 7-24) : ~28 V alternateur en charge, 24 V batterie seule pleine, vers 20 V vide', () => {
    const { systems } = plane();
    run(systems, 5);
    assert.ok(systems.alternatorOn);
    assert.ok(systems.volts >= 28 && systems.volts <= 29, `en charge : ${systems.volts} V`);
    // moteur arrêté, MASTER sur ON : batterie seule
    systems.magnetos = 0;
    run(systems, 10, 0);
    assert.equal(systems.running, false);
    assert.equal(systems.alternatorOn, false);
    systems.battery = 1;
    assert.equal(systems.volts, 24);
    systems.battery = 0.5;
    assert.ok(systems.volts > 20 && systems.volts < 24, `batterie à moitié : ${systems.volts} V`);
    systems.battery = 0.001;
    assert.ok(Math.abs(systems.volts - 20) < 0.01, `batterie presque vide : ${systems.volts} V`);
    systems.switches.masterBat = false;
    assert.equal(systems.volts, 0, 'MASTER coupé');
});

test('sans panne : systèmes identiques au bit près avec et sans module de pannes', () => {
    const bare = new Systems();
    const { systems, failures } = plane();
    const read = (s) => [s.volts, s.amps, s.ammeterNeedle, s.battery, s.rpm, s.power, s.alternatorOn, s.busPowered,
        s.flapsPowered, s.vacuum, JSON.stringify(s.warnings)];
    const steps = [[30, 0.5], [20, 1], [10, 0.1]];
    for (const [seconds, throttle] of steps) {
        run(bare, seconds, throttle, null);
        run(systems, seconds, throttle, failures);
        assert.deepEqual(read(systems), read(bare));
    }
    const av1 = new Avionics(), av2 = new Avionics();
    assert.deepEqual(av2.powered(systems), av1.powered(bare));
});

test('alternateur : voyant VOLTS, ampèremètre en décharge, tension qui tombe de 28 à 24 V puis baisse ; remise en état', () => {
    const { systems, failures } = plane();
    run(systems, 5);
    const charging = systems.ammeterNeedle;
    assert.ok(systems.amps >= 0 && charging >= 0.5, 'avant la panne : charge');
    assert.equal(systems.warnings.volts, false);
    failures.trigger('alternator');
    run(systems, 1);
    assert.equal(systems.alternatorOn, false);
    assert.equal(systems.warnings.volts, true, 'voyant LOW VOLTAGE (POH p. 3-18, OCR)');
    assert.ok(systems.amps < 0, `ampèremètre en décharge : ${systems.amps} A`);
    assert.ok(systems.ammeterNeedle < 0.5);
    assert.ok(systems.volts <= 24 && systems.volts > 23.5, `batterie seule : ${systems.volts} V`);
    const before = systems.battery;
    run(systems, 300);
    assert.ok(systems.battery < before, 'la batterie se vide');
    assert.ok(systems.volts < 24 - 0.1, `tension qui baisse : ${systems.volts} V`);
    assert.ok(systems.busPowered, 'encore alimenté après 5 min');
    failures.repair('alternator');
    run(systems, 1);
    assert.ok(systems.alternatorOn);
    assert.equal(systems.warnings.volts, false);
    assert.ok(systems.volts >= 28, `remise en état : ${systems.volts} V`);
    assert.ok(systems.amps > 0, 'la batterie se recharge');
});

test('alternateur en panne : autonomie de 10 à 15 min tout allumé (AFH p. 18-13), de 30 à 45 min délesté (IFH p. 11-6)', () => {
    let { systems, failures } = plane();
    allOn(systems);
    failures.trigger('alternator');
    const full = timeToDark(systems) / 60;
    assert.ok(full >= 10 && full <= 15, `tout allumé : ${full.toFixed(1)} min`);
    ({ systems, failures } = plane());
    shed(systems);
    failures.trigger('alternator');
    const light = timeToDark(systems) / 60;
    assert.ok(light >= 30 && light <= 45, `délesté : ${light.toFixed(1)} min`);
    // plus on charge, plus vite elle se vide
    assert.ok(systems.loadAmps === 0 && light > full);
});

test('alternateur en panne : la procédure du POH p. 3-9 (AVIONICS OFF, disjoncteur, MASTER OFF puis ON) ne la répare pas', () => {
    const { systems, failures } = plane();
    run(systems, 5);
    failures.trigger('alternator');
    run(systems, 2);
    systems.switches.avionics = systems.switches.avionics2 = false;   // 1. Avionics Power Switch -- OFF
    assert.ok(systems.breakers.altFld && systems.breakers.altFeed);   // 2. Alternator Circuit Breaker -- CHECK IN
    systems.switches.masterBat = systems.switches.masterAlt = false;   // 3. Master Switch -- OFF (both sides)
    run(systems, 2);
    assert.equal(systems.busPowered, false);
    assert.ok(systems.running, 'le moteur tourne sur ses magnétos');
    systems.switches.masterBat = systems.switches.masterAlt = true;   // 4. Master Switch -- ON
    run(systems, 2);
    assert.equal(systems.warnings.volts, true, '5. Low-Voltage Light -- CHECK OFF : toujours allumé');
    assert.equal(systems.alternatorOn, false);
    systems.switches.avionics = true;   // 6. Avionics Power Switch -- ON
    run(systems, 1);
    assert.ok(systems.avionicsPowered);
    assert.ok(systems.amps < 0);
});

test('batterie : à zéro, réseau tenu par l\'alternateur seul, plus de démarrage ; remise en état : charge d\'avant', () => {
    const { systems, failures } = plane();
    run(systems, 5);
    systems.battery = 0.8;
    failures.trigger('battery');
    run(systems, 2);
    assert.equal(systems.battery, 0);
    assert.ok(systems.alternatorOn && systems.busPowered, 'l\'alternateur tient le réseau');
    assert.ok(systems.volts >= 28);
    assert.equal(systems.amps, 0, 'aucun courant de batterie');
    run(systems, 60);
    assert.equal(systems.battery, 0, 'plus de recharge');
    // ralenti : l'alternateur ne débite plus, le réseau tombe ; le moteur tourne sur ses magnétos
    run(systems, 5, 0);
    assert.ok(systems.running);
    assert.equal(systems.busPowered, false);
    // moteur arrêté : démarreur sans effet
    systems.magnetos = 0;
    run(systems, 5, 0);
    assert.equal(systems.running, false);
    systems.magnetos = 3;
    let failure = null;
    systems.addEventListener('startfail', (e) => { failure = e.detail; });
    systems.turnMagnetos(1);
    run(systems, 2, 0.1);
    assert.equal(systems.running, false);
    assert.match(failure ?? '', /Batterie à plat/);
    failures.repair('battery');
    run(systems, 0.1, 0.1);
    // (charge d'avant la panne, moins ce que le réseau a pris pendant ce pas de 0,1 s sur batterie seule)
    assert.ok(systems.battery <= 0.8 && systems.battery > 0.8 - 1e-3, `charge rendue : ${systems.battery}`);
    systems.turnMagnetos(1);
    run(systems, 2, 0.1);
    assert.ok(systems.running, 'redémarrage possible');
});

test('COM 1 en panne : partie COM coupée, NAV 1 (VOR, ILS, KAP 140 en NAV) gardée ; micro sur COM 2 : contact rétabli (IFH p. 11-8)', () => {
    const { systems, failures } = plane();
    const avionics = new Avionics();
    run(systems, 1);
    let p = avionics.powered(systems);
    assert.ok(p.com1 && p.com2 && p.navcom1 && p.navcom2 && p.xpdr, 'sans panne : tout alimenté');
    assert.equal(p.com1, p.navcom1);
    failures.trigger('com1');
    p = avionics.powered(systems);
    assert.equal(p.com1, false);
    assert.equal(p.navcom1, true, 'récepteur NAV 1 gardé');
    assert.equal(p.com2, true);
    // (simulator.js, syncRadios : la radio parle au contrôle par la COM choisie au micro)
    assert.equal(avionics.audio.mic, 'com1');
    assert.equal(p[avionics.audio.mic], false, 'COM 1 au micro : radio muette');
    avionics.use('audio:mic', 1);
    assert.equal(avionics.audio.mic, 'com2');
    assert.equal(avionics.powered(systems)[avionics.audio.mic], true, 'COM 2 au micro : contact rétabli');
    failures.repair('com1');
    assert.equal(avionics.powered(systems).com1, true);
});

test('COM 2 en panne : partie COM 2 coupée, NAV 2 gardée, COM 1 intacte', () => {
    const { systems, failures } = plane();
    const avionics = new Avionics();
    failures.trigger('com2');
    const p = avionics.powered(systems);
    assert.equal(p.com2, false);
    assert.equal(p.navcom2, true);
    assert.equal(p.com1, true);
});

test('transpondeur en panne : plus alimenté (lampe REPLY éteinte), le reste de l\'avionique intact ; remise en état', () => {
    const { systems, failures } = plane();
    const avionics = new Avionics();
    assert.equal(avionics.powered(systems).xpdr, true);
    failures.trigger('transponder');
    const p = avionics.powered(systems);
    assert.equal(p.xpdr, false);
    assert.ok(p.com1 && p.navcom1 && p.autopilot);
    failures.repair('transponder');
    assert.equal(avionics.powered(systems).xpdr, true);
});
