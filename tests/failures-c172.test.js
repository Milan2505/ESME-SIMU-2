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
import { PistonPropeller } from '../js/Propulsion.js';
import { CESSNA_172 } from '../js/Cessna172.js';
import { makeAircraft, airborne, attitude, KT } from './helpers/flight.js';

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
        s.flapsPowered, s.flapJammedSide, s.vacuum, JSON.stringify(s.warnings),
        // (étape 1b : moteur, dépression, huile)
        s.running, s.roughness, s.singleMagneto, s.suctionInHg, s.oilPsi, s.oilTempF, s.oilPressure, s.carbIce.ice, s.magnetos];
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

// --- Étape 1b : dépression, moteur (magnétos, panne totale, partielle), huile ---------------------------------------

// Systems couplé au moteur et à l'hélice (Propulsion.js, comme le modèle de vol) au pas de 1/120 s, avion à l'arrêt :
// rend le régime d'équilibre (moyenne de la dernière seconde, ratés compris) après `seconds` s à la manette donnée.
// (météo hors de l'abaque du givrage, 30 °C et point de rosée -15 °C : pas de glace au carburateur qui fausse la mesure)
function settleRpm(systems, throttle, seconds = 10) {
    systems.setWeather(30, -15);
    const engine = new PistonPropeller(CESSNA_172);
    engine.reset(systems.running);
    engine.rpm = systems.running ? systems.rpm : 0;
    let sum = 0, n = 0;
    for (let i = 0; i < Math.round(seconds * 120); i++) {
        systems.failures?.tick(1 / 120, { heightFt: 0, iasKt: 0, onGround: true });
        systems.update(1 / 120, throttle, 0, systems.running ? engine.rpm : null);
        engine.update(1 / 120, { throttle, health: systems.power });
        if (i >= (seconds - 1) * 120) { sum += engine.rpm; n++; }
    }
    return sum / n;
}

test('dépression : jauge SUCTION dans l\'arc vert (4,5 à 5,4 inHg) sans panne, 0 en panne, voyants VAC, moteur qui tourne ; remise en état', () => {
    const { systems, failures } = plane();
    systems.setWeather(30, -15);   // (hors de l'abaque du givrage : puissance pleine)
    run(systems, 5);
    assert.ok(systems.vacuum);
    assert.ok(systems.suctionInHg >= 4.5 && systems.suctionInHg <= 5.4, `${systems.suctionInHg} inHg (POH fig. 2-3 p. 2-6, OCR)`);
    assert.equal(systems.warnings.vacL, false);
    failures.trigger('vacuum');
    run(systems, 1);
    assert.equal(systems.vacuum, false);
    assert.equal(systems.suctionInHg, 0);
    assert.ok(systems.warnings.vacL && systems.warnings.vacR);
    assert.ok(systems.running && systems.power === 1, 'le moteur n\'en souffre pas');
    failures.repair('vacuum');
    run(systems, 1);
    assert.ok(systems.vacuum && systems.suctionInHg > 4.5);
});

test('magnéto en panne : clé sur BOTH, chute de régime dans ]0 ; 125] tr/min à ~1 700 tr/min (POH p. 4-7, OCR) et rugosité ; clé sur la magnéto en panne : arrêt ; sur l\'autre : rien', () => {
    for (const side of ['gauche', 'droite']) {
        const { systems, failures } = plane();
        const both = settleRpm(systems, 0.55);
        assert.ok(both > 1600 && both < 1800, `essai moteur : ${both.toFixed(0)} tr/min`);
        failures.trigger('magneto', { side });
        const failed = settleRpm(systems, 0.55);
        assert.ok(both - failed > 0 && both - failed <= 125, `${side} : chute ${(both - failed).toFixed(0)} tr/min`);
        assert.ok(systems.running);
        assert.ok(systems.roughness > 0, 'rugosité (POH p. 3-16 : « roughness or misfiring »)');
        // clé sur la magnéto qui marche : comme à l'essai d'une seule magnéto, sans panne (rien de plus)
        const good = side === 'gauche' ? 1 : 2, dead = side === 'gauche' ? 2 : 1;   // (MAGNETOS : 1 R, 2 L)
        systems.magnetos = good;
        const single = settleRpm(systems, 0.55);
        assert.ok(systems.running && Math.abs(single - failed) < 5, `clé sur la bonne magnéto : ${single.toFixed(0)} tr/min`);
        // clé sur la magnéto en panne : plus d'allumage, le moteur s'arrête
        systems.magnetos = dead;
        run(systems, 0.2, 0.55);
        assert.equal(systems.running, false);
        assert.equal(systems.stopReason, 'magneto');
        // en vol, hélice en moulinet : clé remise sur BOTH, le moteur repart sans démarreur
        systems.magnetos = 3;
        run(systems, 0.2, 0.55);
        assert.equal(systems.running, true, 'il repart, hélice entraînée par le vent');
        // remise en état : plus de chute ni de rugosité
        failures.repair('magneto');
        assert.equal(systems.singleMagneto, false);
        assert.equal(systems.roughness, 0);
    }
});

test('moteur (panne totale) : arrêt au pas suivant, démarreur sans effet, clé revenue sur BOTH ; remise en état : il repart', () => {
    const { systems, failures } = plane();
    run(systems, 5);
    let stops = 0;
    systems.addEventListener('stop', () => stops++);
    failures.trigger('engine');
    run(systems, 0.1);
    assert.equal(systems.running, false);
    assert.equal(systems.stopReason, 'panne');
    assert.equal(stops, 1);
    assert.equal(systems.power, 0);
    for (let i = 0; i < 3; i++) {
        systems.turnMagnetos(1);
        run(systems, 2, 0.1);
        assert.equal(systems.running, false, 'démarreur sans effet');
        assert.equal(systems.cranking, false);
        assert.equal(systems.magnetoPosition, 'BOTH');
    }
    failures.repair('engine');
    for (let i = 0; i < 4 && !systems.running; i++) { systems.turnMagnetos(1); run(systems, 1.7, 0.1); }
    assert.equal(systems.running, true, 'redémarrage possible');
});

test('moteur (perte partielle) : régime d\'équilibre plus bas, palier fort plus bas que léger, ratés (rugosité > 0) ; remise en état', () => {
    const { systems, failures } = plane();
    const full = settleRpm(systems, 1);
    failures.trigger('enginePartial', { level: 'legere' });
    const light = settleRpm(systems, 1);
    assert.ok(Math.abs(systems.roughness - 0.3) < 1e-12);
    failures.repair('enginePartial');
    failures.trigger('enginePartial', { level: 'forte' });
    const heavy = settleRpm(systems, 1);
    assert.ok(Math.abs(systems.roughness - 0.6) < 1e-12);
    assert.ok(full - light > 100 && light - heavy > 100, `plein gaz à l'arrêt : ${[full, light, heavy].map((r) => r.toFixed(0)).join(' > ')} tr/min`);
    assert.ok(systems.running);
    failures.repair('enginePartial');
    assert.equal(systems.roughness, 0);
    assert.ok(Math.abs(settleRpm(systems, 1) - full) < 1);
});

test('pression d\'huile : arc vert (60-90 psi) en croisière sans panne, chute à 0, voyant OIL PRESS, température qui monte, moteur serré après le délai (plus court à forte puissance) ; remise en état', () => {
    const { systems } = plane();
    for (const rpm of [2100, 2300, 2450]) {
        for (let i = 0; i < 300; i++) systems.update(1 / 120, 0.7, 50, rpm);
        assert.ok(systems.oilPsi >= 60 && systems.oilPsi <= 90, `${rpm} tr/min : ${systems.oilPsi.toFixed(1)} psi (POH fig. 2-3 p. 2-6, OCR)`);
    }
    for (let i = 0; i < 600; i++) systems.update(1 / 120, 0, 50, 700);
    assert.ok(systems.oilPsi > 25, `ralenti : ${systems.oilPsi.toFixed(1)} psi, au-dessus du trait rouge de 25 psi`);
    assert.equal(systems.warnings.oilPress, false);
    assert.equal(systems.oilTempF, 172.8);
    // Délai de serrage selon la puissance (non relu) : plein gaz, ralenti
    const seize = (throttle) => {
        const p = plane();
        p.failures.trigger('oilPressure');
        let t = 0, warned = null, hot = null;
        while (p.systems.running && t < 2000) {
            p.failures.tick(0.1, null);
            p.systems.update(0.1, throttle, 50, 2300);
            t += 0.1;
            if (warned === null && p.systems.warnings.oilPress) warned = t;
            if (hot === null && p.systems.oilTempF > 245) hot = t;
        }
        return { t, warned, hot, systems: p.systems, failures: p.failures };
    };
    const full = seize(1), idle = seize(0);
    assert.ok(full.warned !== null && full.warned < 5, `voyant OIL PRESS après ${full.warned} s`);
    assert.ok(full.hot !== null && full.hot < full.t, 'température d\'huile au-delà du trait rouge (245 °F) avant le serrage');
    assert.ok(full.t > 120 && full.t < 300, `plein gaz : serré après ${full.t.toFixed(0)} s`);
    assert.ok(idle.t > 2 * full.t && idle.t < 1200, `ralenti : serré après ${idle.t.toFixed(0)} s`);
    const s = full.systems;
    assert.equal(s.running, false);
    assert.equal(s.stopReason, 'huile');
    assert.equal(s.oilPsi, 0);
    // serré : l'hélice ne tourne plus, même dans le vent ; démarreur sans effet
    for (let i = 0; i < 100; i++) { full.failures.tick(0.1, null); s.update(0.1, 0.5, 50, null); }
    assert.ok(s.rpm < 1, `hélice arrêtée : ${s.rpm.toFixed(1)} tr/min`);
    s.turnMagnetos(1);
    for (let i = 0; i < 30; i++) { full.failures.tick(0.1, null); s.update(0.1, 0.1, 0, null); }
    assert.equal(s.running, false);
    // remise en état : huile et moteur neufs, il repart
    full.failures.repair('oilPressure');
    for (let i = 0; i < 4 && !s.running; i++) { s.turnMagnetos(1); for (let k = 0; k < 17; k++) s.update(0.1, 0.1, 0, null); }
    assert.equal(s.running, true);
    assert.equal(s.oilPressure, 1);
    assert.equal(s.oilTempF, 172.8);
});

// Volets (étape 1d) : Systems et Failures réels, modèle de vol branché comme simulator.js (systemsTick : flapsPowered et
// flapJammedSide copiés dans le modèle après chaque pas des systèmes)
function flapsBench(kind) {
    const { systems, failures } = plane();
    const fixture = airborne(makeAircraft({ model: kind }), { altitude: 1500, speed: 75 * KT, throttle: 0.6 });
    const step = (seconds, pilot) => {
        for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
            pilot?.();
            fixture.model.step(1 / 60);
            failures.tick(1 / 60, { heightFt: 5000, iasKt: 75, onGround: false });
            systems.update(1 / 60, 0.6, fixture.model.airspeed, fixture.model.rpm);
            fixture.model.flapsPowered = systems.flapsPowered;
            fixture.model.flapJammedSide = systems.flapJammedSide ?? null;
        }
    };
    return { systems, failures, fixture, model: fixture.model, step };
}

test('volets bloqués (flapsJam, AFH p. 18-10/18-11) : moteur des volets plus alimenté, volets figés où ils sont ; remise en état', () => {
    for (const kind of ['simplifie', 'realiste']) {
        const { systems, failures, model, step } = flapsBench(kind);
        assert.equal(systems.flapsPowered, true);
        model.setFlapLevel(3);
        step(2);
        failures.trigger('flapsJam');
        assert.equal(systems.flapsPowered, false);
        assert.equal(systems.flapJammedSide, null, 'pas de dissymétrie');
        step(1 / 60);   // (copié dans le modèle après le pas, comme systemsTick : figés au pas suivant)
        const stuck = model.flaps;
        assert.ok(stuck > 0.4 && stuck < 0.6, `${kind} : volets en mouvement (${stuck})`);
        step(1);
        assert.equal(model.flaps, stuck);
        model.setFlapLevel(3);
        step(5);
        assert.equal(model.flaps, stuck, `${kind} : volets figés (levier à 30°)`);
        model.setFlapLevel(0);
        step(3);
        assert.equal(model.flaps, stuck, `${kind} : volets figés (levier à 0°)`);
        assert.equal(model.flapsSide, null);
        failures.repair('flapsJam');
        step(4);
        assert.equal(systems.flapsPowered, true);
        assert.equal(model.flaps, 0, `${kind} : volets rentrés après la remise en état`);
    }
});

test('volets dissymétriques (flapsSplit, AFH p. 18-11) : volet du côté choisi figé, l\'autre suit le levier, roulis vers l\'aile qui a le moins de volet ; remise en état', () => {
    for (const kind of ['simplifie', 'realiste']) {
        const { systems, failures, fixture, model, step } = flapsBench(kind);
        assert.equal(systems.flapJammedSide, null, 'sans panne');
        failures.trigger('flapsSplit', { side: 'droite' });   // volet droit figé rentré
        assert.equal(systems.flapJammedSide, 1);
        assert.equal(systems.flapsPowered, true, 'le moteur des volets marche (le volet gauche sort)');
        step(1 / 60);
        model.setFlapLevel(2);
        step(3);
        assert.deepEqual(model.flapsSide, [2 / 3, 0], `${kind} : volet gauche à 20°, droit figé rentré`);
        assert.equal(model.flaps, 1 / 3);
        assert.ok(attitude(fixture).bank * 180 / Math.PI < -5, `${kind} : roulis à droite (aile au moins de volet)`);
        failures.repair('flapsSplit');
        assert.equal(systems.flapJammedSide, null);
        model.setFlapLevel(0);
        step(4);
        assert.equal(model.flapsSide, null, `${kind} : volets rejoints, braquage commun`);
        assert.equal(model.flaps, 0);
        // côté par défaut du catalogue : le premier proposé (gauche)
        failures.trigger('flapsSplit');
        assert.equal(systems.flapJammedSide, 0);
        failures.repairAll();
    }
});
