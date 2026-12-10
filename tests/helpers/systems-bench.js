// Banc des leçons avec systèmes et pannes (lot 11, étape 4) : le banc du modèle réaliste (helpers/flight.js) avec un
// Systems, un Failures, des toupies (Gyros) et un InstrumentReadings RÉELS, avancés au pas de la physique (1/120 s) dans
// l'ordre de simulator.js (systemsTick : pannes, systèmes, lectures ; puis puissance, mixture, volets copiés dans le
// modèle), et le VRAI moteur des leçons (Initiation.js) : tick un pas sur 4 (lessonTick), instructorOutput avant chaque
// pas (updateAutopilot : capteurs vrais, trueSensorValues), gestes de la démonstration par setSwitch (comme
// js/sim/Lessons.js), pannes de la leçon par lessonEngineFailure (Failures.js, comme simulator.js), lectures c.readings
// par lessonReadings. L'élève de test fait ce que fait tests/e2e/lecon-*.spec.js : toutes les 0,25 s, Terminer sur une
// explication, sinon _autoDo de l'étape (une fois, puis toutes les 5 s) : le moniteur prend les commandes et vole la
// leçon. Air calme, sol plat à 0, aucune radio (atc réduit au strict nécessaire), aucun DOM (document réduit).
// helpers/flight.js ne branche aucun Systems : d'où ce banc.
import { Group } from 'three';
import { makeAircraft, airborne, attitude, KT, FT } from './flight.js';
import { Initiation } from '../../js/Initiation.js';
import { Systems } from '../../js/Systems.js';
import { Failures, lessonEngineFailure } from '../../js/Failures.js';
import { Gyros } from '../../js/Gyros.js';
import { InstrumentReadings, trueSensorValues, lessonReadings } from '../../js/InstrumentReadings.js';
import { seededRandom } from '../../js/Random.js';

const DEG = Math.PI / 180;
export const STEP = 1 / 120;               // pas de la physique (PlaneControls)
const LESSON_TICKS = 4;                    // simulator.js : lessonTick, un pas sur 4
const TRIM_RATE = 8 * DEG * 0.25;          // servo de trim (PlaneControls : _TRIM_RATE × _AP_TRIM)

// Élément de page factice (textContent, hidden, style, classList)
const element = () => ({ textContent: '', hidden: true, style: {}, offsetWidth: 0, classList: { add() {}, remove() {} } });
const ctx2d = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}) });
// Document réduit : anneau des cibles (canvas), panneau radio fermé, aucun élément HTML à faire clignoter
export const fakeDocument = {
    createElement: () => ({ getContext: () => ctx2d }),
    getElementById: () => ({ hidden: true }),
    querySelectorAll: () => [],
};

// Leçon def jouée par le moniteur. mutate(step) : étape modifiée (erreur provoquée), appliquée aux étapes construites
// Rend { result, log (étapes : titre, condition remplie au passage, s), failures, systems, initiation, fixture }
export function playLessonWithSystems(def, { mutate = null, maxSeconds = 1200, seed = 1 } = {}) {
    const setup = def.setup ?? {};
    const fixture = airborne(makeAircraft({ model: 'realiste', seed }), { altitude: (setup.altitudeFt ?? 3000) * FT,
        speed: (setup.speedKt ?? 95) * KT, throttle: setup.throttle ?? 0.68 });
    const { model, object } = fixture;
    model.setFlapLevel(setup.flaps ?? 0);
    model.trim = (setup.trimDeg ?? 14) * DEG;
    const heading = typeof setup.heading === 'number' ? setup.heading : 0;
    object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, -heading * DEG);
    model.velocity.set(Math.sin(heading * DEG), 0, -Math.cos(heading * DEG)).multiplyScalar(model.airspeed);

    // Systèmes, pannes, toupies, lectures (simulator.js : startFailures, systemsTick)
    const failures = new Failures({ aircraft: 'c172', random: seededRandom(11) });
    const systems = new Systems();
    systems.failures = failures;
    systems.setWeather(30, -15);   // (hors de l'abaque du givrage du carburateur)
    const gyros = new Gyros();
    const readings = new InstrumentReadings({ gyros });
    const gyroRandom = seededRandom(12);
    const lessonFailure = lessonEngineFailure(failures);

    // Commandes de l'avion (comme PlaneControls : valeurs pour les instruments)
    const controls = {
        model, object,
        get throttle() { return model.throttle; }, set throttle(v) { model.throttle = v; },
        getRoll: () => attitude(fixture).bank, getPitchRate: () => Math.tan(attitude(fixture).pitch), getHeading: () => attitude(fixture).heading,
        getVerticalSpeed: () => model.velocity.y, getSpeed: () => model.airspeed, getIndicatedSpeed: () => model.indicatedSpeed,
        getAltitude: () => object.position.y, getThrottle: () => model.throttle, getFlapLevel: () => model.flapLevel ?? 0,
        setFlapLevel: (n) => model.setFlapLevel(n), isOnGround: () => model.onGround, isCrashed: () => model.crashed,
        isStalled: () => model.stalled, isNearStall: () => model.nearStall(),
    };
    const altimeter = () => object.position.y;   // (calage standard, sol à 0 : lecture sans panne = altitude)
    const truth = () => {
        const a = attitude(fixture);
        return { ias: model.indicatedSpeed, altimeter: altimeter(), verticalSpeed: model.velocity.y, roll: a.bank / DEG,
            pitch: a.pitch / DEG, heading: a.heading, dgOffset: 0 };
    };
    // (panneau du moniteur : éléments factices ; pas de tableau de la note, ui.grade absent : Initiation ne le dessine pas)
    const ui = new Proxy({}, { get: (target, key) => (key === 'grade' ? undefined : (target[key] ??= key === 'buttons' ? {} : element())) });
    const atc = { lang: 'fr', airport: { aerodrome: {} }, options: [], radioOk: true, clearLog() {} };
    const initiation = new Initiation({
        scene: new Group(), cockpit: { group: new Group() }, aircraft: object, groundHeight: () => 0,
        systems, controls, atc, ui, avionics: {},
        voices: { speakInstructor: () => ({ finally: (fn) => fn() }), stopInstructor() {}, student: false },
        startLesson: () => ({ runway: null }), endLesson: () => failures.repairAll('lecon'),
        setEngineFailure: lessonFailure.setEngineFailure, engineFailed: lessonFailure.engineFailed,
        failures, setFailure: lessonFailure.setFailure,
        readInstruments: () => lessonReadings(readings, truth(), systems),
        setSwitch: (name, value) => { if (name in systems.switches && Boolean(systems.switches[name]) !== Boolean(value)) systems.toggle(name); },
        altimeterFt: () => readings.readAltimeter(altimeter()) / FT,
        dgHeading: () => (gyros.healthy ? attitude(fixture).heading : readings.gyros.indicate(0, 0, attitude(fixture).heading).heading),
        reviewFlight: () => [], pilotInput: () => false, persistProgress: false,
        focusCabin() {}, pilotView() {}, openAtc() {},
    });
    initiation.cameraGuide = false;
    initiation.start(def.id, false, 'fr');
    if (mutate) {   // (leçon modifiée : mêmes étapes, une erreur provoquée)
        initiation.steps = initiation.steps.map((step) => mutate({ ...step }) ?? step);
    }

    // Journal des étapes : condition remplie au moment du passage ?
    const log = [];
    const next = initiation._next.bind(initiation);
    initiation._next = (...args) => {
        const step = initiation.step;
        if (step && !step.end) {
            let ok = Boolean(step.next);
            if (!ok && step.done) { try { ok = Boolean(step.done(initiation._context(), initiation._state.flags, 0)); } catch { ok = false; } }
            log.push({ title: step.title, ok, t: Math.round(initiation._time) });
        }
        return next(...args);
    };

    const instruments = {};
    let ticks = 0, lessonTime = 0, studentClock = 0, acted = null, actedAt = 0, time = 0;
    while (time < maxSeconds && initiation.active && !initiation.step?.end && !model.crashed) {
        // Avant le pas : moniteur aux commandes (updateAutopilot, capteurs vrais)
        if (initiation.demonstrating) {
            const a = attitude(fixture);
            const sensors = trueSensorValues({ bank: model.bankAngle ?? a.bank, pitch: model.pitchAttitude ?? a.pitch, ias: model.indicatedSpeed,
                tas: model.airspeed, onGround: model.onGround },
            { heading: a.heading, altimeter: altimeter(), verticalSpeed: model.velocity.y, side: model.sideAcceleration ?? 0, throttle: model.throttle });
            const out = initiation.instructorOutput(STEP, sensors);
            if (out) {
                const c = model.controls;
                c.pitch = out.pitch; c.roll = out.roll; c.yaw = out.yaw;
                if (out.trim) model.trim = Math.max(model.aircraft.trimTabMin, Math.min(model.aircraft.trimTabMax, model.trim + out.trim * TRIM_RATE * STEP));
            }
        }
        model.step(STEP);
        time += STEP;
        // Après le pas : systemsTick (pannes, systèmes, lectures, puissance copiée dans le modèle)
        failures.tick(STEP, { heightFt: object.position.y / FT, iasKt: model.indicatedSpeed / KT, onGround: model.onGround });
        systems.update(STEP, model.throttle, model.airspeed, model.rpm ?? null);
        const t = truth(), m = model;
        Object.assign(instruments, { cas: m.calibratedSpeed ?? 0, ias: m.indicatedSpeed ?? 0, altitude: object.position.y, qnh: 1013.25, setting: 1013.25,
            deltaT: 0, flaps: m.flaps ?? 0, verticalSpeed: t.verticalSpeed, roll: t.roll, pitch: t.pitch, heading: t.heading,
            rpm: systems.rpm });
        readings.update(STEP, instruments, { failures, systems, random: gyroRandom });
        model.enginePower = systems.power;
        model.mixture = systems.mixture ?? 1;
        model.intakeDensity = systems.intakeDensity ?? 1;
        model.flapsPowered = systems.flapsPowered;
        // Leçon : un pas sur 4
        lessonTime += STEP;
        if (++ticks >= LESSON_TICKS) {
            initiation.tick(lessonTime);
            ticks = 0;
            lessonTime = 0;
        }
        // Élève de test (comme tests/e2e/lecon-*.spec.js, toutes les 0,25 s)
        if ((studentClock += STEP) >= 0.25 - 1e-9) {
            studentClock = 0;
            const step = initiation.step;
            if (initiation.active && step && !step.end) {
                const now = initiation._time;
                if (step.next) initiation.continue();
                else if (acted !== step || now - actedAt > 5) {
                    acted = step;
                    actedAt = now;
                    initiation._autoDo(step);
                }
            }
        }
    }
    // Bilan (comme le bouton Terminer : la note est calculée à l'arrivée sur l'étape de bilan)
    const result = initiation.grade ?? null;
    return { result, log, failures, systems, readings, initiation, fixture, time, ended: Boolean(initiation.step?.end) };
}
