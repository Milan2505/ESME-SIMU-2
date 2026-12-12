// Banc des leçons du R44 (lot 14, E8) : le banc de performances du R44 (helpers/r44-perf.js : HeliModel + R44Systems réels,
// sol plat à 0, atmosphère type, aide au stationnaire en marche, chargement par défaut) avec un module des pannes (Failures,
// catalogue du R44) et le VRAI moteur des leçons (Initiation.js), dans l'ordre de simulator.js : avant chaque pas,
// instructorOutput (moniteur aux commandes : pilote de l'hélicoptère, HeliInstructorPilot.js ; ses sorties passent par le
// canal du pilote automatique, comme PlaneControls : manche = sortie, le joueur ne touche à rien ; collectif et poignée des
// gaz posés par Initiation) ; pas du modèle ; pannes puis systèmes (systemsTick : failures.tick, R44Systems.update avec le
// collectif) ; leçon un pas sur 4 (lessonTick). Piste fictive « 18 » : seuil en (0, 0), axe vers le nord (-z), along = -z.
// L'élève de test fait ce que fait tests/e2e/lecon-*.spec.js : toutes les 0,25 s, Terminer sur une explication, sinon
// _autoDo de l'étape (une fois, puis toutes les 5 s) : le moniteur prend les commandes et vole la leçon.
import { Group, Vector3 } from 'three';
import { bench, SKID, FT, KT } from './r44-perf.js';
import { Initiation } from '../../js/Initiation.js';
import { Failures, lessonEngineFailure } from '../../js/Failures.js';
import { r44SpeedLimits, r44Autorotating } from '../../js/R44Limits.js';
import { isa } from '../../js/Atmosphere.js';
import { R44_DEFAULT_LOAD, r44ModelLoad } from '../../js/R44WeightBalance.js';
import { seededRandom } from '../../js/Random.js';

export const STEP = 1 / 120;               // pas de la physique (PlaneControls)
const LESSON_TICKS = 4;                    // simulator.js : lessonTick, un pas sur 4

const element = () => ({ textContent: '', hidden: true, style: {}, offsetWidth: 0, classList: { add() {}, remove() {} } });

// Leçon def (setup.aircraft 'r44') jouée par le moniteur. mutate(step) : étape modifiée (erreur provoquée). trace(r) : appelé
// toutes les secondes (déroulé). load : chargement (R44WeightBalance.js ; par défaut celui de la leçon, R44_DEFAULT_LOAD),
// suivi au carburant brûlé à chaque pas comme le jeu (simulator.js, updateR44Load). Rend { result, log, initiation, b (banc), failures, time, ended, crashed }
export function playHeliLesson(def, { mutate = null, maxSeconds = 900, trace = null, load = R44_DEFAULT_LOAD } = {}) {
    const setup = def.setup ?? {};
    const b = bench({ heightFt: setup.altitudeFt ?? 2000, ktas: setup.speedKt ?? 70, load, fuel: true });
    const { model, object, sys } = b;
    const failures = new Failures({ aircraft: 'r44', random: seededRandom(11) });
    sys.failures = failures;
    const lessonFailure = lessonEngineFailure(failures);
    const runway = { name: '18', heading: 0, threshold: { x: 0, z: 0 }, direction: { x: 0, z: -1 }, left: { x: -1, z: 0 }, circuitSide: { x: 1, z: 0 } };
    const forward = new Vector3(), right = new Vector3();
    const attitude = () => {
        forward.set(0, 0, -1).applyQuaternion(object.quaternion);
        right.set(1, 0, 0).applyQuaternion(object.quaternion);
        return { heading: (Math.atan2(forward.x, -forward.z) * 180 / Math.PI + 360) % 360, pitchRate: forward.y / Math.max(1e-6, Math.hypot(forward.x, forward.z)),
            roll: Math.atan2(right.y, Math.hypot(right.x, right.z)) };
    };
    const controls = {
        model, object,
        get throttle() { return model.throttle; }, set throttle(v) { model.throttle = v; },
        getRoll: () => -attitude().roll, getPitchRate: () => attitude().pitchRate, getHeading: () => attitude().heading,
        getVerticalSpeed: () => model.velocity.y, getSpeed: () => model.airspeed, getIndicatedSpeed: () => model.indicatedSpeed,
        getAltitude: () => object.position.y, getThrottle: () => model.throttle, getFlapLevel: () => 0, setFlapLevel() {},
        isOnGround: () => model.onGround, isCrashed: () => model.crashed, isStalled: () => false, isNearStall: () => false,
    };
    // (atc : hauteur au-dessus du sol comme AtcWindow, bas des patins)
    const atc = { lang: 'fr', airport: { aerodrome: {}, runways: [runway] }, options: [], radioOk: true, clearLog() {},
        get s() { return { agl: Math.max(0, object.position.y - SKID) / FT, airborne: !model.onGround, active: runway }; } };
    const ui = new Proxy({}, { get: (target, key) => (key === 'grade' ? undefined : (target[key] ??= key === 'buttons' ? {} : element())) });
    const startLesson = (s) => {
        // Départ en vol : le long de l'axe (along, m), hauteur au-dessus du sol plat, vitesse vers le nord (banc), collectif
        object.position.set(-(s.lateral ?? 0), SKID + (s.altitudeFt ?? 2000) * FT, -(s.along ?? 0));
        model.restart(false);
        model.velocity.set(0, 0, -(s.speedKt ?? 70) * KT);
        model.throttle = s.collective ?? 0.45;
        return { runway };
    };
    const initiation = new Initiation({
        scene: new Group(), cockpit: { group: new Group() }, aircraft: object, groundHeight: () => 0,
        systems: sys, controls, atc, ui, avionics: {},
        voices: { speakInstructor: () => ({ finally: (fn) => fn() }), stopInstructor() {}, student: false },
        startLesson, endLesson: () => failures.repairAll('lecon'),
        setEngineFailure: lessonFailure.setEngineFailure, engineFailed: lessonFailure.engineFailed,
        failures, setFailure: lessonFailure.setFailure,
        setSwitch: (name, value) => { if (name in sys.switches && Boolean(sys.switches[name]) !== Boolean(value)) sys.toggle(name); },
        aircraftSystems: () => sys,
        heliSpeedLimits: () => {
            const y = object.position.y, air = isa(y, model.temperatureOffset ?? 0);
            return r44SpeedLimits({ pressureAltitudeFt: y / FT, oatC: air.temperature - 273.15, massKg: model.mass,
                engineOff: r44Autorotating({ running: sys.running, enginePercent: sys.enginePercent, rotorPercent: model.rotorPercent }) });
        },
        altimeterFt: () => object.position.y / FT,
        reviewFlight: () => [], pilotInput: () => false, persistProgress: false,
        focusCabin() {}, pilotView() {}, openAtc() {},
    });
    initiation.cameraGuide = false;
    initiation.start(def.id, false, 'fr');
    if (mutate) initiation.steps = initiation.steps.map((step) => mutate({ ...step }) ?? step);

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

    let ticks = 0, lessonTime = 0, studentClock = 0, acted = null, actedAt = 0, time = 0, traced = 0;
    while (time < maxSeconds && initiation.active && !initiation.step?.end) {
        // Avant le pas : moniteur aux commandes (updateAutopilot ; sortie sur le canal du pilote automatique de PlaneControls)
        if (initiation.demonstrating && !model.crashed) {
            const out = initiation.instructorOutput(STEP, null);
            const c = model.controls;
            c.pitch = out ? Math.max(-1, Math.min(1, out.pitch ?? 0)) : 0;
            c.roll = out ? Math.max(-1, Math.min(1, out.roll ?? 0)) : 0;
            c.yaw = out ? Math.max(-1, Math.min(1, out.yaw ?? 0)) : 0;
        }
        if (!model.crashed) {
            model.step(STEP);
            failures.tick(STEP, { heightFt: (object.position.y - SKID) / FT, iasKt: model.indicatedSpeed / KT, onGround: model.onGround });
            sys.update(STEP, model.throttle);
            b.load.fuelMain = sys.fuel[0];
            b.load.fuelAux = sys.fuel[1];
            model.setLoad(r44ModelLoad(b.load, b.shift));
        }
        time += STEP;
        lessonTime += STEP;
        if (++ticks >= LESSON_TICKS) {
            initiation.tick(lessonTime);
            ticks = 0;
            lessonTime = 0;
        }
        if (trace && time >= traced) {
            traced += 1;
            trace({ t: time, step: initiation.step?.title, c: initiation._context() });
        }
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
    return { result: initiation.grade ?? null, log, initiation, b, failures, time, ended: Boolean(initiation.step?.end), crashed: model.crashed };
}
