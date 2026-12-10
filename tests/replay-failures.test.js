// Rejeu fidèle d'un vol avec pannes (lot 11, étape 3b ; js/Replay.js, js/FlightRecorder.js, js/InstrumentReadings.js,
// js/Failures.js). Vol au banc branché comme simulator.js (systemsTick puis Logbook.recordSample) : modèle de vol
// réaliste, Failures, Systems, InstrumentReadings (toupies comprises) réels, enregistré par FlightRecorder avec le
// journal des pannes (FailureJournal) ; pannes vacuum, puis pitot, puis static (Pitot remis en état ensuite).
// Au rejeu (Replay : sauts en avant et en arrière, ×1 et ×8), à 20 instants tirés : lectures (anémomètre, altimètre,
// vario, horizon, conservateur) égales à celles du vol au même instant, à la tolérance d'interpolation de l'enregistreur
// près (10 échantillons/s : variation de la lecture du vol entre les deux échantillons qui encadrent l'instant) ; voyants
// (VAC, VOLTS, OIL) égaux ; même image à un instant donné quel que soit le chemin ; horloge du carnet (pas celle du
// module des pannes) pour les événements.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InstrumentReadings } from '../js/InstrumentReadings.js';
import { Gyros } from '../js/Gyros.js';
import { Failures } from '../js/Failures.js';
import { Systems } from '../js/Systems.js';
import { FlightRecorder, FailureJournal, sampleAt } from '../js/FlightRecorder.js';
import { Replay } from '../js/Replay.js';
import { failureEventText } from '../js/FlightReview.js';
import { altimeterReading } from '../js/Atmosphere.js';
import { seededRandom } from '../js/Random.js';
import { makeAircraft, airborne, attitude } from './helpers/flight.js';

const STEP = 1 / 120, QNH = 1013.25, FT = 0.3048, KT = 0.514444;
const RECORD_FROM = 5;   // s de vol avant le début de l'enregistrement : horloge du carnet = temps des pannes − 5 s
const DURATION = 170;
const angle = (a) => ((a % 360) + 540) % 360 - 180;   // écart d'angle par le plus court chemin

// Vol au banc : rend le vol enregistré et le relevé des lectures et des voyants du vol à chaque pas (heure du carnet)
function flyBench() {
    const fixture = airborne(makeAircraft({ model: 'realiste' }), { altitude: 900, speed: 50, throttle: 0.6 });
    const failures = new Failures({ aircraft: 'c172' });
    const systems = new Systems();
    systems.failures = failures;
    systems.setWeather(30, -15);   // (hors de l'abaque du givrage)
    const readings = new InstrumentReadings({ gyros: new Gyros() });
    const random = seededRandom(7);
    const recorder = new FlightRecorder();
    const journal = new FailureJournal(recorder, { describe: (kind, data) => failureEventText('c172', kind, data) });
    failures.onEvent((event) => journal.failure(event));

    // Pilote : inclinaison et assiette tenues (consignes selon le temps), gaz
    let previous = null, bankDeg = () => 0, pitchDeg = () => 3, throttle = 0.6;
    const pilot = (time) => {
        const a = attitude(fixture), c = fixture.model.controls;
        const rate = previous ? { bank: (a.bank - previous.bank) / STEP, pitch: (a.pitch - previous.pitch) / STEP } : { bank: 0, pitch: 0 };
        previous = a;
        c.roll = Math.max(-1, Math.min(1, 2.5 * (bankDeg(time) * Math.PI / 180 - a.bank) - 1.2 * rate.bank));
        c.pitch = Math.max(-1, Math.min(1, 0.05 + 0.06 * (pitchDeg(time) - a.pitch * 180 / Math.PI) - 0.04 * rate.pitch * 180 / Math.PI));
        fixture.model.throttle = throttle;
    };
    const truth = () => {
        const m = fixture.model, a = attitude(fixture);
        return { cas: m.calibratedSpeed, ias: m.indicatedSpeed, altitude: fixture.object.position.y, qnh: QNH, setting: QNH, deltaT: 0,
            flaps: m.flaps, verticalSpeed: m.velocity.y, roll: a.bank * 180 / Math.PI, pitch: a.pitch * 180 / Math.PI, heading: a.heading, rpm: systems.rpm };
    };
    // Échantillon du carnet comme Logbook.flightSample : champs vrais, plus les lectures quand une panne est survenue
    const sample = (v) => ({
        x: fixture.object.position.x, y: fixture.object.position.y, z: fixture.object.position.z, qx: 0, qy: 0, qz: 0, qw: 1,
        ias: v.ias / KT, tas: fixture.model.airspeed / KT, alt: altimeterReading(v.altitude, QNH, QNH) / FT, vs: v.verticalSpeed / FT * 60,
        hdg: v.heading, bank: -v.roll, pitch: v.pitch, rpm: v.rpm, flaps: 0, ground: 0, stall: 0, phase: 'vol',
        ...(journal.seen ? readings.sampleFields({ roll: v.roll, pitch: v.pitch, heading: v.heading }) : {}),
    });

    failures.arm('vacuum', { kind: 'delay', seconds: 20 });
    const log = [];        // lectures et voyants du vol à chaque pas : { t (carnet), ias, alt, vs, bank, pitch, dg, warnings }
    const triggered = {};  // temps des pannes (Failures.time) de chaque début et fin
    failures.onEvent((e) => { triggered[`${e.id}-${e.action}`] = e.t; });
    let clock = 0, offset = 0;   // (offset : temps des pannes − heure du carnet, fixé au début de l'enregistrement)
    for (let i = 0; i < Math.round(DURATION / STEP); i++) {
        const time = failures.time;
        if (Math.abs(time - 60) < STEP / 2) { failures.trigger('pitot', { cause: 'insectes' }); bankDeg = () => 0; pitchDeg = () => 8; throttle = 1; }
        if (Math.abs(time - 100) < STEP / 2) { failures.trigger('static'); bankDeg = (t) => 15 * Math.sin(t / 10); pitchDeg = () => -3; throttle = 0.3; }
        if (Math.abs(time - 140) < STEP / 2) failures.repair('pitot');
        if (time < 60) bankDeg = (t) => 20 * Math.sin(t / 12);
        pilot(time);
        fixture.model.step(STEP);
        // systemsTick : pannes, systèmes, lectures
        failures.tick(STEP, { heightFt: 2900, iasKt: fixture.model.indicatedSpeed / KT, onGround: false });
        systems.update(STEP, fixture.model.throttle, fixture.model.airspeed, fixture.model.rpm);
        const v = truth();
        readings.update(STEP, v, { failures, systems, random });
        // Logbook.recordSample : début de l'enregistrement, horloge du carnet, journal, échantillon
        if (failures.time < RECORD_FROM - 1e-9) continue;
        if (!recorder.recording) {
            recorder.start({ aircraft: 'c172' });
            clock = 0;
            journal.start(failures.active);
        }
        clock += STEP;
        if (clock === STEP) offset = failures.time - clock;
        journal.flush(clock);
        if (recorder.due(clock)) recorder.record(clock, sample(v));
        const g = readings.gyros.indicate(v.roll, v.pitch, v.heading);
        log.push({
            t: clock, ias: readings.readIas(v.ias) / KT, alt: readings.readAltimeter(altimeterReading(v.altitude, QNH, QNH)) / FT,
            vs: readings.readVerticalSpeed(v.verticalSpeed) / FT * 60, bank: -g.roll, pitch: g.pitch, dg: g.heading, warnings: systems.warnings,
        });
    }
    return { flight: recorder.stop(), log, triggered, offset };
}

const bench = flyBench();

test('carnet : événements des pannes à l\'heure du carnet (pas au temps du module des pannes), lectures enregistrées après la première panne seulement', () => {
    const { flight, triggered, offset } = bench;
    assert.ok(Math.abs(offset - RECORD_FROM) < 2 * STEP, `horloges décalées de ${offset} s`);
    const pannes = flight.events.filter((e) => e.kind === 'panne');
    assert.deepEqual(pannes.map((e) => `${e.id}-${e.action}`), ['vacuum-debut', 'pitot-debut', 'static-debut', 'pitot-fin']);
    for (const e of pannes) {
        // (heure du carnet du pas où l'événement est écrit : celui où il arrive (déclencheur), ou le suivant pour une panne
        // posée entre deux pas (fenêtre Pannes) ; au centième)
        const expected = triggered[`${e.id}-${e.action}`] - offset;
        assert.ok(e.t - expected >= -0.005 - 1e-9 && e.t - expected <= STEP + 0.005 + 1e-9, `${e.id} ${e.action} : ${e.t} au carnet, ${expected.toFixed(4)} attendu`);
    }
    assert.equal(pannes[0].cause, 'delai');
    assert.deepEqual(pannes[1].params, { cause: 'insectes' });
    assert.match(pannes[1].text, /Prise Pitot bouchée \(Cause : insectes\)/);
    const before = flight.samples.filter((s) => s.t < pannes[0].t - 0.01);
    assert.ok(before.length > 50);
    for (const s of before) for (const key of ['iasLu', 'altLu', 'vsLu', 'aiRollLu', 'aiPitchLu', 'dgLu', 'rpmLu']) assert.ok(!(key in s), `${key} avant la panne (${s.t})`);
    const has = (key) => flight.samples.some((s) => Number.isFinite(s[key]));
    for (const key of ['iasLu', 'altLu', 'vsLu', 'aiRollLu', 'aiPitchLu', 'dgLu']) assert.ok(has(key), `${key} enregistré`);
});

test('rejeu : à 20 instants tirés (sauts, ×1, ×8), lectures égales au vol à la tolérance d\'interpolation de l\'enregistreur près, voyants égaux, même image quel que soit le chemin', () => {
    const { flight, log } = bench;
    const random = seededRandom(31);
    const panneTimes = flight.events.filter((e) => e.kind === 'panne').map((e) => e.t);
    const duration = flight.samples[flight.samples.length - 1].t;
    // Rejeu : lectures posées par InstrumentReadings.replay, voyants d'après les pannes de l'instant (Failures.replayActive),
    // régime posé comme Logbook.applySample
    const replayed = () => {
        const failures = new Failures({ aircraft: 'c172' });
        const systems = new Systems();
        systems.failures = failures;
        systems.setWeather(30, -15);
        return { readings: new InstrumentReadings({ gyros: new Gyros() }), failures, systems };
    };
    const show = (r, player, s) => {
        r.readings.replay(s);
        r.failures.replayActive(player.failuresAt(s.t));
        r.systems.rpm = s.rpm;
        r.systems.running = s.rpm > 300;
        const g = r.readings.gyros.indicate(-s.bank, s.pitch, s.hdg);
        return {
            ias: r.readings.readIas(s.ias * KT) / KT, alt: r.readings.readAltimeter(s.alt * FT) / FT, vs: r.readings.readVerticalSpeed(s.vs * FT / 60) * 60 / FT,
            bank: -g.roll, pitch: g.pitch, dg: g.heading, warnings: r.systems.warnings, healthy: r.readings.gyros.healthy,
        };
    };
    const a = replayed(), b = replayed();
    const player = new Replay(flight);
    let seen = { ias: 0, alt: 0, ai: 0, dg: 0 }, backwards = 0, fast = 0, prev = 0;
    for (let n = 0; n < 20; n++) {
        let target;
        do target = 1 + random() * (duration - 2); while (panneTimes.some((t) => Math.abs(t - target) < 0.02));   // (heure des événements au centième)
        // Chemin : saut direct, ou saut avant l'instant puis lecture à ×1 ou ×8
        const mode = n % 3;
        if (mode === 0) { player.setSpeed(1); player.seek(target); player.play(); }
        else {
            const speed = mode === 1 ? 1 : 8, dt = 0.37;
            player.setSpeed(speed);
            player.seek(Math.max(0, target - speed * dt));
            player.play();
            player.advance(dt);
            if (speed === 8) fast++;
        }
        const s = player.advance(0);
        if (player.t < prev) backwards++;
        prev = player.t;
        const t = player.t;
        const shown = show(a, player, s);
        // Même instant par un autre chemin (autre lecteur, lectures déjà posées ailleurs) : même image
        const other = new Replay(flight, duration * random());
        other.advance(0.5);
        show(b, other, other.advance(0));
        other.seek(t);
        assert.deepEqual(show(b, other, other.advance(0)), shown, `t = ${t.toFixed(2)} : même image quel que soit le chemin`);
        // Vol au même instant : pas le plus proche ; tolérance : variation de la lecture du vol entre les deux échantillons
        // qui encadrent l'instant (heures du carnet arrondies au centième)
        const i1 = flight.samples.findIndex((x) => x.t >= t), i0 = Math.max(0, i1 - 1);
        const t0 = flight.samples[i0].t - 0.01, t1 = flight.samples[i1].t + 0.01;
        const span = log.filter((x) => x.t >= t0 && x.t <= t1);
        const here = log.reduce((best, x) => (Math.abs(x.t - t) < Math.abs(best.t - t) ? x : best));
        for (const key of ['ias', 'alt', 'vs', 'bank', 'pitch', 'dg']) {
            const diff = (p, q) => (key === 'dg' ? angle(p - q) : p - q);
            let variation = 0;
            for (let k = 1; k < span.length; k++) variation += Math.abs(diff(span[k][key], span[k - 1][key]));
            const gap = Math.abs(diff(shown[key], here[key]));
            assert.ok(gap <= variation + 1e-6, `t = ${t.toFixed(2)} ${key} : rejeu ${shown[key].toFixed(3)}, vol ${here[key].toFixed(3)} (écart ${gap.toFixed(4)}, tolérance ${variation.toFixed(4)})`);
        }
        assert.deepEqual(shown.warnings, here.warnings, `t = ${t.toFixed(2)} : voyants`);
        const sm = sampleAt(flight, t);
        if ('iasLu' in sm) seen.ias++;
        if ('altLu' in sm) seen.alt++;
        if ('aiRollLu' in sm) seen.ai++;
        if ('dgLu' in sm) seen.dg++;
    }
    assert.ok(backwards >= 3 && fast >= 3, `chemins variés (${backwards} sauts en arrière, ${fast} à ×8)`);
    assert.ok(seen.ias >= 3 && seen.alt >= 3 && seen.ai >= 10 && seen.dg >= 10, `instants pris sous panne : ${JSON.stringify(seen)}`);
});

test('rejeu : pannes de l\'instant pour les voyants seulement ; avant la première, rien ; fin de rejeu : état du vol rendu', () => {
    const { flight } = bench;
    const player = new Replay(flight);
    const vacuumAt = flight.events.find((e) => e.kind === 'panne' && e.id === 'vacuum').t;
    assert.deepEqual([...player.failuresAt(vacuumAt - 0.1).keys()], []);
    assert.deepEqual([...player.failuresAt(vacuumAt + 0.1).keys()], ['vacuum']);
    assert.deepEqual([...player.failuresAt(flight.meta.duration).keys()].sort(), ['static', 'vacuum']);
    const failures = new Failures({ aircraft: 'c172' });
    failures.trigger('alternator');
    failures.replayActive(player.failuresAt(vacuumAt + 0.1));
    assert.equal(failures.failed('vacuum'), true);
    assert.equal(failures.failed('alternator'), false, 'au rejeu : pannes du vol rejoué, pas celles du vol en cours');
    assert.equal(failures.tick(1, null).length, 0);
    failures.replayActive(null);
    assert.equal(failures.failed('alternator'), true);
    assert.equal(failures.failed('vacuum'), false);
});
