// Circuit Pitot-statique du Cessna 172P (lot 11, étape 1c, js/PitotStatic.js et sa réchauffe dans
// js/InstrumentReadings.js) : sans panne, contournement (aucune lecture calculée : valeurs d'avant le lot 11 au bit près) ;
// Pitot bouché, entrée et purge (PHAK p. 8-10/8-11, IFH p. 5-3, relu) : l'anémomètre monte en montée, reste fixe en
// palier, baisse en descente ; statique bouchée (PHAK p. 8-11, IFH p. 5-3, relu) : altimètre figé, vario vers 0, IAS trop
// basse au-dessus de l'altitude du blocage, trop haute en dessous ; prise de secours : IAS de la table du POH fig. 5-1
// feuille 2 p. 5-9 (OCR ManualsLib, scan non relu) à 1 kt près ; pression d'impact négative : 0, jamais NaN ; givre du
// Pitot dégagé par PITOT HT, insectes jamais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PitotStatic, alternateKias, VSI_TAU } from '../js/PitotStatic.js';
import { InstrumentReadings, PITOT_DEICE_TIME } from '../js/InstrumentReadings.js';
import { Failures } from '../js/Failures.js';
import { Systems } from '../js/Systems.js';
import { tasToCas, iasFromCas, casFromIas, altimeterReading, staticPressure } from '../js/Atmosphere.js';
import { CESSNA_172 } from '../js/Cessna172.js';

const KT = 0.514444, FT = 0.3048, STEP = 1 / 120, QNH = 1013.25;
const CAL = CESSNA_172.airspeedCalibration;

// Valeurs vraies d'un pas, comme simulator.js (systemsTick) : vitesses du modèle (tasToCas, puis erreur de position)
function truthAt({ tas, altitude, flaps = 0, vs = 0, setting = QNH, deltaT = 0 }) {
    const cas = tasToCas(tas, altitude, deltaT);
    return { cas, ias: iasFromCas(cas, CAL, flaps), altitude, qnh: QNH, setting, deltaT, flaps, verticalSpeed: vs };
}
// Valeurs vraies à une IAS donnée (kt), en palier
function atKias(kias, { altitude = 900, flaps = 0 } = {}) {
    const ias = kias * KT;
    return { cas: casFromIas(ias, CAL, flaps), ias, altitude, qnh: QNH, setting: QNH, deltaT: 0, flaps, verticalSpeed: 0 };
}

// Vol à vitesse verticale constante (m/s) pendant `seconds` s ; rend les lectures de chaque seconde
function fly(ps, state, from, { seconds, vs = 0, tas = 50, flaps = 0, each } = {}) {
    let altitude = from;
    const out = [];
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
        altitude += vs * STEP;
        const t = truthAt({ tas: typeof tas === 'function' ? tas(i * STEP) : tas, altitude, flaps, vs });
        const r = ps.update(STEP, t, state);
        each?.(r, t);
        if (i % 120 === 119) out.push({ altitude, ias: r.ias, trueIas: t.ias, altimeter: r.altimeter, vs: r.verticalSpeed, t });
    }
    return { altitude, out };
}

test('sans panne ni prise de secours : contournement, aucune lecture calculée (null) ; lecteurs : valeurs d\'avant le lot 11 telles quelles (===)', () => {
    const ps = new PitotStatic();
    const readings = new InstrumentReadings();
    for (const t of [truthAt({ tas: 50, altitude: 900, vs: 1.2 }), truthAt({ tas: 0, altitude: 0 }), truthAt({ tas: 120, altitude: 3000, flaps: 1 })]) {
        const r = ps.update(STEP, t, { pitot: false, static: false, altStatic: false });
        assert.deepEqual(r, { ias: null, altimeter: null, verticalSpeed: null });
        assert.equal(ps.bypass, true);
        readings.update(STEP, { ...t, roll: 3, pitch: 2, heading: 40, rpm: 2300 });
        const altimeter = altimeterReading(t.altitude, t.qnh, t.setting, t.deltaT);
        assert.equal(readings.readIas(t.ias), t.ias);
        assert.equal(readings.readAltimeter(altimeter), altimeter);
        assert.equal(readings.readVerticalSpeed(t.verticalSpeed), t.verticalSpeed);
        assert.equal(readings.readRpm(2300), 2300);
    }
});

test('Pitot bouché (entrée et purge) : IAS qui monte en montée (calcul des pressions), fixe en palier, qui baisse en descente', () => {
    const ps = new PitotStatic(), state = { pitot: true };
    const start = truthAt({ tas: 50, altitude: 900 });
    const first = ps.update(STEP, start, state);
    assert.ok(Math.abs(first.ias - start.ias) < 1e-9, `à l'instant du blocage : lecture = IAS vraie (${first.ias / KT} kt)`);
    assert.equal(first.altimeter, null, 'altimètre et vario intacts (statique bonne)');
    assert.equal(first.verticalSpeed, null);
    // Montée de 1 000 ft à 500 ft/min, vitesse vraie constante
    const climb = fly(ps, state, 900, { seconds: 120, vs: 500 * FT / 60 });
    for (let i = 1; i < climb.out.length; i++) assert.ok(climb.out[i].ias > climb.out[i - 1].ias, `IAS qui monte en montée (${i} s)`);
    const top = climb.out[climb.out.length - 1];
    // Calcul attendu : pression totale piégée moins pression statique du moment, lue sur l'échelle de l'anémomètre (écart
    // de pression différentielle ajouté à celle de l'IAS vraie : erreur de position de la prise statique gardée)
    const P0 = staticPressure(900, QNH) + 101325 * ((1 + 0.2 * (start.cas / 340.294) ** 2) ** 3.5 - 1);
    const differential = (cas) => 101325 * ((1 + 0.2 * (cas / 340.294) ** 2) ** 3.5 - 1);
    const read = differential(top.trueIas) + (P0 - staticPressure(top.altitude, QNH)) - differential(top.t.cas);
    const expected = 340.294 * Math.sqrt(5 * ((read / 101325 + 1) ** (2 / 7) - 1));
    assert.ok(Math.abs(top.ias - expected) < 1e-6, `IAS lue ${top.ias / KT} kt, calcul ${expected / KT} kt`);
    assert.ok(top.ias - top.trueIas > 50 * KT, `après 1 000 ft : ${top.ias / KT} kt lus pour ${top.trueIas / KT} kt vrais`);
    // Palier, vitesse vraie constante : lecture fixe
    const level = fly(ps, state, climb.altitude, { seconds: 30 });
    for (const s of level.out) assert.ok(Math.abs(s.ias - level.out[0].ias) < 1e-9, 'IAS fixe en palier');
    // Palier, vitesse qui change : presque fixe (seule l'erreur de position de la prise statique bouge)
    const slower = fly(ps, state, climb.altitude, { seconds: 20, tas: (t) => 50 - t });
    assert.ok(Math.abs(slower.out[slower.out.length - 1].ias - level.out[0].ias) < 3 * KT, 'vitesse vraie de 50 à 30 m/s : lecture à 3 kt près');
    // Descente : baisse
    const descent = fly(ps, state, climb.altitude, { seconds: 60, vs: -500 * FT / 60 });
    for (let i = 1; i < descent.out.length; i++) assert.ok(descent.out[i].ias < descent.out[i - 1].ias, `IAS qui baisse en descente (${i} s)`);
    // Remise en état : lecture = valeur vraie (contournement)
    assert.equal(ps.update(STEP, start, { pitot: false }).ias, null);
});

test('prise statique bouchée : altimètre figé (il suit le calage), vario vers 0 avec son retard, IAS trop basse au-dessus du blocage, trop haute en dessous (PHAK p. 8-11)', () => {
    const ps = new PitotStatic(), state = { static: true };
    const start = truthAt({ tas: 50, altitude: 900, vs: 500 * FT / 60 });
    const frozen = altimeterReading(900, QNH, QNH);
    const first = ps.update(STEP, start, state);
    assert.equal(first.altimeter, frozen, 'altimètre à l\'altitude du blocage');
    assert.ok(Math.abs(first.verticalSpeed - start.verticalSpeed) < 0.01 * start.verticalSpeed, 'vario : pas de saut au blocage (un pas de son retard)');
    const climb = fly(ps, state, 900, { seconds: 60, vs: 500 * FT / 60 });
    for (const s of climb.out) {
        assert.equal(s.altimeter, frozen, 'altimètre figé en montée');
        assert.ok(s.ias < s.trueIas, `au-dessus du blocage : IAS trop basse (${s.ias / KT} < ${s.trueIas / KT} kt)`);
    }
    // Vario : décroît vers 0 (retard de sa capsule, VSI_TAU), presque nul après 10 constantes de temps
    assert.ok(climb.out[0].vs > 0 && climb.out[0].vs < 500 * FT / 60, 'vario qui décroît');
    assert.ok(Math.abs(climb.out[Math.ceil(10 * VSI_TAU)].vs) / FT * 60 < 1, `vario ~0 : ${climb.out[Math.ceil(10 * VSI_TAU)].vs / FT * 60} ft/min`);
    // Calage changé : l'altimètre figé bouge du calage (~27 ft par hPa à basse altitude)
    const reset = ps.update(STEP, { ...truthAt({ tas: 50, altitude: climb.altitude }), setting: QNH + 1 }, state);
    assert.ok(reset.altimeter - frozen > 20 * FT && reset.altimeter - frozen < 35 * FT, `calage +1 hPa : +${(reset.altimeter - frozen) / FT} ft`);
    // Descente sous l'altitude du blocage : IAS trop haute
    const descent = fly(ps, state, climb.altitude, { seconds: 120, vs: -500 * FT / 60 });
    const below = descent.out.filter((s) => s.altitude < 900 - 30);
    assert.ok(below.length > 10);
    for (const s of below) assert.ok(s.ias > s.trueIas, `sous le blocage : IAS trop haute (${s.ias / KT} > ${s.trueIas / KT} kt)`);
});

test('prise statique de secours (sans panne) : IAS de la table du POH fig. 5-1 feuille 2 (chauffage et aérations fermés) à 1 kt près ; altimètre un peu plus haut ; brève montée du vario à l\'ouverture', () => {
    // Points de la table (KIAS prise normale -> prise de secours, OCR ManualsLib, scan non relu)
    const POINTS = [[0, 50, 51], [0, 80, 82], [0, 100, 101], [0, 140, 141], [1 / 3, 60, 61], [1 / 3, 100, 99], [1 / 3, 110, 108],
        [1, 40, 38], [1, 80, 79], [1, 85, 83]];
    for (const [flaps, normal, alternate] of POINTS) {
        assert.equal(alternateKias(normal, flaps), alternate, `table : ${normal} -> ${alternate} KIAS, volets ${flaps}`);
        const ps = new PitotStatic();
        const r = ps.update(STEP, atKias(normal, { flaps }), { altStatic: true });
        assert.ok(Math.abs(r.ias / KT - alternate) <= 1, `${normal} KIAS volets ${flaps} : ${r.ias / KT} kt lus (POH : ${alternate})`);
    }
    assert.equal(alternateKias(0, 0), 0, 'à l\'arrêt : aucun écart');
    // Altimètre : cabine en légère dépression -> lecture un peu plus haute (IFH p. 5-3, sens)
    const ps = new PitotStatic();
    const level = atKias(90);
    const r = ps.update(STEP, level, { altStatic: true });
    const normal = altimeterReading(level.altitude, QNH, QNH);
    assert.ok(r.altimeter > normal && r.altimeter - normal < 30 * FT, `altimètre +${(r.altimeter - normal) / FT} ft`);
    // Vario : brève montée à l'ouverture, en palier, puis retour vers 0
    assert.ok(r.verticalSpeed > 0, `vario à l'ouverture : +${r.verticalSpeed / FT * 60} ft/min`);
    let last = r;
    for (let i = 0; i < 120 * 15; i++) last = ps.update(STEP, level, { altStatic: true });
    assert.ok(Math.abs(last.verticalSpeed) / FT * 60 < 1, `vario revenu à 0 : ${last.verticalSpeed / FT * 60} ft/min`);
    // Prise de secours refermée : contournement
    assert.deepEqual(ps.update(STEP, level, {}), { ias: null, altimeter: null, verticalSpeed: null });
});

test('pression d\'impact négative (Pitot bouché en descente, statique bouchée en montée) : IAS lue 0, jamais NaN ni infinie ; entrées non finies sans NaN', () => {
    const check = (r, what) => {
        for (const [k, v] of Object.entries(r)) if (v !== null) assert.ok(Number.isFinite(v), `${what} : ${k} = ${v}`);
    };
    let zero = false;
    const ps = new PitotStatic();
    ps.update(STEP, truthAt({ tas: 25, altitude: 3000 }), { pitot: true });
    fly(ps, { pitot: true }, 3000, { seconds: 300, vs: -10, tas: 25, each: (r) => { check(r, 'Pitot'); if (r.ias === 0) zero = true; } });
    assert.ok(zero, 'Pitot bouché en descente : 0 atteint');
    zero = false;
    const ps2 = new PitotStatic();
    ps2.update(STEP, truthAt({ tas: 25, altitude: 0 }), { static: true });
    fly(ps2, { static: true }, 0, { seconds: 300, vs: 10, tas: 25, each: (r) => { check(r, 'statique'); if (r.ias === 0) zero = true; } });
    assert.ok(zero, 'statique bouchée en montée : 0 atteint');
    const ps3 = new PitotStatic();
    const bad = { cas: NaN, ias: NaN, altitude: NaN, qnh: undefined, setting: NaN, deltaT: NaN, flaps: NaN, verticalSpeed: NaN };
    check(ps3.update(STEP, bad, { pitot: true, static: true, altStatic: true }), 'entrées NaN');
    check(ps3.update(STEP, bad, { pitot: true, static: true, altStatic: true }), 'entrées NaN, pas suivant');
});

test('Pitot givré : PITOT HT tenue PITOT_DEICE_TIME s le dégage (événement fin, cause « rechauffe ») ; coupée avant, la glace reste ; insectes : jamais ; sans courant : rien', () => {
    const bench = (cause) => {
        const failures = new Failures({ aircraft: 'c172' });
        const systems = new Systems();
        systems.failures = failures;
        const readings = new InstrumentReadings();
        failures.trigger('pitot', { cause });
        const truth = { ...truthAt({ tas: 50, altitude: 900 }), roll: 0, pitch: 0, heading: 0, rpm: 2300 };
        const run = (seconds) => { for (let i = 0; i < Math.round(seconds / STEP); i++) { failures.tick(STEP, { heightFt: 2000, iasKt: 90, onGround: false }); readings.update(STEP, truth, { failures, systems }); } };
        return { failures, systems, readings, run };
    };
    const ice = bench('glace');
    ice.run(60);
    assert.ok(ice.failures.failed('pitot'), 'sans réchauffe : bouché');
    ice.systems.switches.pitotHeat = true;
    ice.run(PITOT_DEICE_TIME - 10);
    ice.systems.switches.pitotHeat = false;   // (coupée avant la fin : la glace reste, le compte repart de zéro)
    ice.run(5);
    ice.systems.switches.pitotHeat = true;
    ice.run(PITOT_DEICE_TIME - 1);
    assert.ok(ice.failures.failed('pitot'), 'réchauffe pas encore tenue assez longtemps');
    ice.run(2);
    assert.equal(ice.failures.failed('pitot'), false, 'dégagé par la réchauffe');
    assert.deepEqual(ice.failures.events.at(-1).action, 'fin');
    assert.equal(ice.failures.events.at(-1).cause, 'rechauffe');
    assert.equal(ice.readings.readings.ias, null, 'lecture rendue à la valeur vraie');

    const bugs = bench('insectes');
    bugs.systems.switches.pitotHeat = true;
    bugs.run(300);
    assert.ok(bugs.failures.failed('pitot'), 'insectes : la réchauffe ne les dégage pas');

    const dark = bench('glace');
    dark.systems.switches.pitotHeat = true;
    dark.systems.switches.masterBat = false;   // (réseau éteint : réchauffe sans courant)
    dark.run(2 * PITOT_DEICE_TIME);
    assert.ok(dark.failures.failed('pitot'), 'sans courant : la réchauffe ne chauffe pas');
});
