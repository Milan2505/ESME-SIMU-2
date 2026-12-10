// Lectures des instruments du Cessna 172P (lot 11, étape 1c, js/InstrumentReadings.js) : un seul filtre entre les valeurs
// vraies et leurs lecteurs. Sans panne : lectures identiques (===) aux valeurs d'avant le lot 11 pour la cabine et le HUD
// (readIas, readAltimeter, readVerticalSpeed, readRpm, toupies), les capteurs du KAP 140 et ceux du moniteur, et aucun
// champ « lu » au carnet ; instrument bloqué : aiguille figée, valeur vraie libre, remise en état : l'aiguille repart ;
// capteurs du KAP 140 choisis un par un (inclinaison et assiette vraies sous panne de dépression, altitude figée sous
// panne de la statique, altimètre du tableau bloqué sans effet) ; capteurs du moniteur tous vrais ; champs « lus » du
// carnet ; rejeu des lectures enregistrées (replay, étape 3b).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InstrumentReadings, autopilotSensorValues, trueSensorValues, INSTRUMENTS } from '../js/InstrumentReadings.js';
import { Gyros } from '../js/Gyros.js';
import { Failures } from '../js/Failures.js';
import { Systems } from '../js/Systems.js';
import { altimeterReading } from '../js/Atmosphere.js';
import { seededRandom } from '../js/Random.js';
import { makeAircraft, airborne, attitude } from './helpers/flight.js';

const STEP = 1 / 120, QNH = 1013.25, FT = 0.3048, KT = 0.514444;

// Banc branché comme simulator.js (systemsTick) : pannes, systèmes, puis lectures (toupies comprises), au pas
function bench({ model = 'realiste' } = {}) {
    const fixture = airborne(makeAircraft({ model }), { altitude: 900, speed: 50, throttle: 0.6 });
    const failures = new Failures({ aircraft: 'c172' });
    const systems = new Systems();
    systems.failures = failures;
    systems.setWeather(30, -15);   // (hors de l'abaque du givrage)
    const gyros = new Gyros();
    const readings = new InstrumentReadings({ gyros });
    const random = seededRandom(5);
    const truth = () => {
        const m = fixture.model, a = attitude(fixture);
        return { cas: m.calibratedSpeed, ias: m.indicatedSpeed, altitude: fixture.object.position.y, qnh: QNH, setting: QNH, deltaT: 0,
            flaps: m.flaps, verticalSpeed: m.velocity.y, roll: a.bank * 180 / Math.PI, pitch: a.pitch * 180 / Math.PI, heading: a.heading,
            rpm: systems.rpm, bankRad: a.bank, pitchRad: a.pitch };
    };
    let t = 0;
    // Un pas : modèle, pannes, systèmes, lectures ; check(truth) après chaque pas
    const fly = (seconds, { pilot, check } = {}) => {
        for (let i = 0; i < Math.round(seconds / STEP); i++) {
            pilot?.(t);
            fixture.model.step(STEP);
            t += STEP;
            failures.tick(STEP, { heightFt: 2900, iasKt: 95, onGround: false });
            systems.update(STEP, 0.6, fixture.model.airspeed, fixture.model.rpm);
            const v = truth();
            readings.update(STEP, v, { failures, systems, random });
            check?.(v);
        }
    };
    // Pilotes (inclinaison et assiette tenues, consignes en degrés selon le temps) : virages et ondulations lents (le cap
    // et l'attitude bougent), montée plein gaz
    const hold = (bankDeg, pitchDeg, throttle = 0.6) => {
        let previous = null;
        return (time) => {
            const a = attitude(fixture), c = fixture.model.controls;
            const rate = previous ? { bank: (a.bank - previous.bank) / STEP, pitch: (a.pitch - previous.pitch) / STEP } : { bank: 0, pitch: 0 };
            previous = a;
            c.roll = Math.max(-1, Math.min(1, 2.5 * (bankDeg(time) * Math.PI / 180 - a.bank) - 1.2 * rate.bank));
            c.pitch = Math.max(-1, Math.min(1, 0.05 + 0.06 * (pitchDeg(time) - a.pitch * 180 / Math.PI) - 0.04 * rate.pitch * 180 / Math.PI));
            fixture.model.throttle = typeof throttle === 'function' ? throttle(time) : throttle;
        };
    };
    const wander = (throttle) => hold((time) => 20 * Math.sin(time / 12), (time) => 3 + 2 * Math.sin(time / 9), throttle);
    const climb = () => hold(() => 0, () => 8, 1);
    return { fixture, failures, systems, gyros, readings, truth, fly, wander, climb };
}
// Capteurs du KAP 140 et du moniteur tels que simulator.js les calculait avant le lot 11 (autopilotSensors, updateAutopilot)
const kapBefore = (v, dg) => ({ heading: dg, altitude: altimeterReading(v.altitude, QNH, QNH) / 0.3048, vs: v.verticalSpeed / 0.3048 * 60,
    bank: v.bankRad, pitch: v.pitchRad, ias: v.ias, tas: 50 });
const kapTruth = (v, dg) => ({ dgHeading: dg, altimeter: altimeterReading(v.altitude, QNH, QNH), verticalSpeed: v.verticalSpeed,
    bank: v.bankRad, pitch: v.pitchRad, ias: v.ias, tas: 50 });

test('sans panne : lectures identiques (===) aux valeurs d\'avant le lot 11 (cabine, HUD, toupies, KAP 140, moniteur), aucun champ « lu » au carnet', () => {
    const b = bench();
    let checked = 0;
    b.fly(90, {
        pilot: b.wander(),
        check: (v) => {
            const r = b.readings, altimeter = altimeterReading(v.altitude, QNH, QNH);
            assert.equal(r.readIas(v.ias), v.ias);
            assert.equal(r.readAltimeter(altimeter), altimeter);
            assert.equal(r.readVerticalSpeed(v.verticalSpeed), v.verticalSpeed);
            assert.equal(r.readRpm(b.systems.rpm), b.systems.rpm);
            assert.deepEqual(r.readings, { ias: null, altimeter: null, verticalSpeed: null, rpm: null });
            assert.equal(r.gyros.healthy, b.gyros.healthy);
            assert.equal(r.gyros.healthy, true, 'toupies saines');
            assert.deepEqual(r.gyros.indicate(v.roll, v.pitch, v.heading), { roll: v.roll, pitch: v.pitch, heading: v.heading });
            const kap = autopilotSensorValues(r, kapTruth(v, v.heading));
            assert.deepEqual(kap, kapBefore(v, v.heading));
            assert.deepEqual(autopilotSensorValues(null, kapTruth(v, v.heading)), kap, 'rejeu : mêmes capteurs');
            const extra = { side: 0.1, throttle: 0.6 };
            assert.deepEqual(trueSensorValues(kap, { heading: v.heading, altimeter, verticalSpeed: v.verticalSpeed, ...extra }),
                { ...kap, heading: v.heading, altitude: altimeter / 0.3048, vs: v.verticalSpeed / 0.3048 * 60, ...extra });
            assert.deepEqual(r.sampleFields(v), {}, 'carnet : aucun champ « lu »');
            checked++;
        },
    });
    assert.equal(checked, 90 * 120);
});

test('instrument bloqué (asi, alt, vsi, tach) : valeur figée à l\'instant de la panne, valeur vraie libre ; remise en état : l\'aiguille repart', () => {
    const fields = { asi: 'ias', alt: 'altimeter', vsi: 'verticalSpeed', tach: 'rpm' };
    for (const [instrument, field] of Object.entries(fields)) {
        const b = bench();
        b.fly(5, { pilot: b.wander() });
        b.failures.trigger('instrument', { instrument });
        let held = null;
        const values = new Set();
        b.fly(20, {
            pilot: b.wander((time) => 0.5 + 0.3 * Math.sin(time)),
            check: (v) => {
                const r = b.readings.readings;
                held ??= r[field];
                assert.equal(b.readings.stuck, instrument);
                assert.ok(Number.isFinite(r[field]), `${instrument} : lecture figée`);
                assert.equal(r[field], held, `${instrument} : figée`);
                values.add(field === 'ias' ? v.ias : field === 'altimeter' ? v.altitude : field === 'verticalSpeed' ? v.verticalSpeed : v.rpm);
                for (const other of Object.values(fields)) if (other !== field) assert.equal(r[other], null, `${instrument} : ${other} intact`);
            },
        });
        assert.ok(values.size > 100, `${instrument} : la valeur vraie bouge (${values.size} valeurs)`);
        b.failures.repair('instrument');
        b.fly(STEP);
        assert.equal(b.readings.readings[field], null, `${instrument} : remise en état`);
        assert.equal(b.readings.stuck, null);
    }
});

test('horizon ou conservateur bloqué : lecture figée (toupies saines), valeur vraie libre, les autres axes suivent ; remise en état : il repart', () => {
    for (const instrument of ['ai', 'dg']) {
        const b = bench();
        b.fly(5, { pilot: b.wander() });
        const at = b.truth();
        b.failures.trigger('instrument', { instrument });
        b.fly(STEP);
        const first = b.readings.gyros.indicate(at.roll, at.pitch, at.heading);
        let moved = 0;
        b.fly(30, {
            pilot: b.wander(),
            check: (v) => {
                assert.equal(b.readings.gyros.healthy, false);
                const g = b.readings.gyros.indicate(v.roll, v.pitch, v.heading);
                if (instrument === 'ai') {
                    assert.deepEqual([g.roll, g.pitch], [first.roll, first.pitch], 'horizon figé');
                    assert.equal(g.heading, v.heading, 'conservateur libre');
                    if (Math.abs(v.roll - first.roll) > 5) moved++;
                } else {
                    assert.equal(g.heading, first.heading, 'conservateur figé');
                    assert.deepEqual([g.roll, g.pitch], [v.roll, v.pitch], 'horizon libre');
                    if (Math.abs(v.heading - first.heading) > 5) moved++;
                }
            },
        });
        assert.ok(moved > 100, `${instrument} : l'avion a bougé`);
        b.failures.repair('instrument');
        b.fly(STEP);
        const v = b.truth();
        assert.equal(b.readings.gyros.healthy, true);
        assert.deepEqual(b.readings.gyros.indicate(v.roll, v.pitch, v.heading), { roll: v.roll, pitch: v.pitch, heading: v.heading });
    }
    assert.deepEqual(INSTRUMENTS, ['asi', 'alt', 'vsi', 'ai', 'dg', 'tach']);
});

test('capteurs du KAP 140 : inclinaison et assiette vraies sous panne de dépression (horizon qui dérive) ; altitude et vario figés sous panne de la statique ; altimètre du tableau bloqué sans effet ; moniteur : tous vrais', () => {
    // Dépression : l'horizon dérive, le KAP 140 garde le roulis et l'assiette vrais
    const vac = bench();
    vac.failures.trigger('vacuum');
    let drift = 0;
    vac.fly(180, {
        pilot: vac.wander(),
        check: (v) => {
            const g = vac.readings.gyros.indicate(v.roll, v.pitch, v.heading);
            drift = Math.max(drift, Math.abs(g.roll - v.roll));
            const kap = autopilotSensorValues(vac.readings, kapTruth(v, g.heading));
            assert.equal(kap.bank, v.bankRad);
            assert.equal(kap.pitch, v.pitchRad);
            assert.equal(kap.heading, g.heading, 'cap : celui du conservateur');
        },
    });
    assert.ok(drift > 1, `horizon qui dérive (${drift.toFixed(1)}°)`);
    const fields = vac.readings.sampleFields(vac.truth());
    assert.ok('aiRollLu' in fields && 'aiPitchLu' in fields && 'dgLu' in fields, `carnet : ${Object.keys(fields)}`);

    // Statique : altitude figée, vario vers 0 ; moniteur : valeurs vraies
    const st = bench();
    st.fly(2, { pilot: st.wander() });
    st.failures.trigger('static');
    st.fly(STEP);
    const frozen = autopilotSensorValues(st.readings, kapTruth(st.truth(), 0)).altitude;
    st.fly(60, {
        pilot: st.climb(),
        check: (v) => {
            const kap = autopilotSensorValues(st.readings, kapTruth(v, 0));
            assert.equal(kap.altitude, frozen, 'altitude figée');
            const truthAlt = altimeterReading(v.altitude, QNH, QNH);
            const monitor = trueSensorValues(kap, { heading: v.heading, altimeter: truthAlt, verticalSpeed: v.verticalSpeed, side: 0, throttle: 1 });
            assert.equal(monitor.altitude, truthAlt / FT, 'moniteur : altitude vraie');
            assert.equal(monitor.vs, v.verticalSpeed / FT * 60, 'moniteur : vario vrai');
        },
    });
    const v = st.truth();
    assert.ok(altimeterReading(v.altitude, QNH, QNH) / FT - frozen > 100, 'l\'avion est monté');
    assert.ok(Math.abs(autopilotSensorValues(st.readings, kapTruth(v, 0)).vs) < 50, 'vario du KAP 140 vers 0');
    assert.ok('altLu' in st.readings.sampleFields(v) && 'vsLu' in st.readings.sampleFields(v), 'carnet : altLu, vsLu');

    // Altimètre du tableau bloqué : le KAP 140 lit sa propre prise statique
    const alt = bench();
    alt.failures.trigger('instrument', { instrument: 'alt' });
    alt.fly(20, {
        pilot: alt.climb(),
        check: (w) => assert.equal(autopilotSensorValues(alt.readings, kapTruth(w, 0)).altitude, altimeterReading(w.altitude, QNH, QNH) / 0.3048),
    });
    assert.deepEqual(Object.keys(alt.readings.sampleFields(alt.truth())), ['altLu']);
});

test('carnet : champ « lu » seul de la lecture qui s\'écarte (Pitot : iasLu ; compte-tours : rpmLu), unités du carnet', () => {
    const b = bench();
    b.failures.trigger('pitot');
    b.fly(30, { pilot: b.climb() });
    const fields = b.readings.sampleFields(b.truth());
    assert.deepEqual(Object.keys(fields), ['iasLu']);
    assert.equal(fields.iasLu, b.readings.readings.ias / KT);
    assert.ok(fields.iasLu > b.truth().ias / KT, 'IAS lue au-dessus de la vraie en montée');
    b.failures.repair('pitot');
    b.failures.trigger('instrument', { instrument: 'tach' });
    b.fly(1);
    assert.deepEqual(Object.keys(b.readings.sampleFields(b.truth())), ['rpmLu']);
});

test('rejeu (étape 3b) : lectures enregistrées posées telles quelles, champ absent = valeur vraie ; replay(null) rend la main', () => {
    const r = new InstrumentReadings({ gyros: new Gyros() });
    r.replay({ iasLu: 100, altLu: 3000, vsLu: 500, aiRollLu: 10, aiPitchLu: 4, dgLu: 270, rpmLu: 2100 });
    assert.ok(Math.abs(r.readIas(0) - 100 * KT) < 1e-12);
    assert.ok(Math.abs(r.readAltimeter(0) - 3000 * FT) < 1e-9);
    assert.ok(Math.abs(r.readVerticalSpeed(0) - 500 / 60 * FT) < 1e-12);
    assert.equal(r.readRpm(0), 2100);
    assert.equal(r.gyros.healthy, false);
    assert.deepEqual(r.gyros.indicate(1, 2, 3), { roll: -10, pitch: 4, heading: 270 });
    r.replay({ ias: 90 });
    assert.equal(r.readIas(7), 7);
    assert.equal(r.gyros.healthy, true);
    assert.deepEqual(r.gyros.indicate(1, 2, 3), { roll: 1, pitch: 2, heading: 3 });
    r.replay(null);
    assert.deepEqual(r.gyros.indicate(1, 2, 3), { roll: 1, pitch: 2, heading: 3 });
});
