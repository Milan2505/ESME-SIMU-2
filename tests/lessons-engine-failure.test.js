// Panne moteur des leçons du lot 6 (panne-campagne, panne-decollage) par le module des pannes (lot 11, étape 1b) : outil
// failEngine d'Initiation.js -> dépendance setEngineFailure de simulator.js (lessonEngineFailure de js/Failures.js) ->
// panne totale « engine » -> Systems.update (au pas de systemsTick) : moteur arrêté au pas suivant, démarreur sans effet
// tant que la panne dure (même effet qu'avant le lot 11, où simulator.js l'appliquait à chaque pas dans updateAutopilot),
// fin de leçon (Initiation.stop) : remise en état, redémarrage possible. Failures, Systems et Initiation réels (le
// banc de tests/lessons-panne.test.js remplace failEngine par une fonction vide : il ne prouve rien sur ce point).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D } from 'three';
import { Initiation } from '../js/Initiation.js';
import { Failures, lessonEngineFailure } from '../js/Failures.js';
import { Systems } from '../js/Systems.js';
import panneCampagne from '../js/lessons/panne-campagne.js';

// (le constructeur dessine l'anneau des cibles dans un canvas : document réduit au strict nécessaire)
const ctx2d = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}) });
before(() => { globalThis.document = { createElement: () => ({ getContext: () => ctx2d }) }; });
after(() => { delete globalThis.document; });

const STEP = 1 / 120;
// Branché comme dans simulator.js : un module de pannes lu par les systèmes, dépendances de la leçon, pas de systemsTick
function bench() {
    const failures = new Failures({ aircraft: 'c172' });
    const systems = new Systems();
    systems.failures = failures;
    systems.setWeather(30, -15);   // (hors de l'abaque du givrage)
    let ended = 0;
    const lesson = lessonEngineFailure(failures);
    const initiation = new Initiation({
        scene: new Group(), cockpit: { group: new Group() }, aircraft: new Object3D(), groundHeight: () => 0,
        voices: { stopInstructor() {}, student: false }, endLesson: () => { ended++; },
        atc: { lang: 'fr' }, ui: { panel: {} },
        setEngineFailure: lesson.setEngineFailure, engineFailed: lesson.engineFailed,
    });
    initiation.lang = 'fr';
    initiation._marks = {};
    initiation.def = panneCampagne;
    initiation.active = true;
    // (simulator.js, systemsTick : pannes avancées avant les systèmes, au pas de la physique)
    const tick = (seconds, throttle = 0.6) => {
        for (let i = 0; i < Math.round(seconds / STEP); i++) {
            failures.tick(STEP, { heightFt: 2000, iasKt: 90, onGround: false });
            systems.update(STEP, throttle, 46, systems.running ? 2300 : null);
        }
    };
    // (remise au départ, simulator.js startFailures : nouveau vol sans panne, puis panne de la leçon reposée)
    const respawn = () => {
        failures.reset('c172');
        systems.reset();
        lesson.restoreLessonFailure();
    };
    return { failures, systems, initiation, tick, respawn, lesson, ended: () => ended };
}

test('leçon panne-campagne : l\'étape « Panne moteur ! » arrête le moteur au pas suivant par la panne « engine » du module', () => {
    const { failures, systems, initiation, tick } = bench();
    tick(2);
    assert.ok(systems.running);
    const tools = initiation._tools();
    const steps = panneCampagne.build('fr', tools);
    const failureStep = steps.find((s) => /Panne moteur/.test(s.title));
    assert.ok(failureStep?.enter, 'étape de la panne');
    failureStep.enter({}, initiation);
    assert.equal(failures.failed('engine'), true);
    assert.equal(initiation.engineFailed(), true, 'c.engineFailed (Initiation._context) lu dans le module');
    assert.deepEqual(failures.active.map((a) => [a.id, a.cause]), [['engine', 'lecon']]);
    assert.ok(systems.running, 'rien avant le pas suivant');
    tick(STEP);
    assert.equal(systems.running, false, 'moteur arrêté au pas suivant');
    assert.equal(systems.stopReason, 'panne');
    assert.equal(systems.power, 0);
});

test('panne des leçons : démarreur sans effet tant qu\'elle dure (POH p. 3-4 : « START if propeller is stopped » essayé en vain)', () => {
    const { systems, initiation, tick } = bench();
    initiation._tools().failEngine();
    tick(1);
    assert.equal(systems.running, false);
    for (let i = 0; i < 4; i++) {
        systems.primeStroke();
        systems.turnMagnetos(1);
        tick(2, 0.1);
        assert.equal(systems.running, false, `appui ${i + 1} sur START : sans effet`);
        assert.equal(systems.cranking, false);
    }
    // outil restoreEngine (même dépendance) : la panne cesse, le démarreur relance le moteur
    initiation._tools().restoreEngine();
    for (let i = 0; i < 4 && !systems.running; i++) { systems.turnMagnetos(1); tick(1.7, 0.1); }
    assert.equal(systems.running, true);
});

test('fin de leçon (Initiation.stop) : panne remise en état, redémarrage possible', () => {
    const { failures, systems, initiation, tick, ended } = bench();
    initiation._tools().failEngine();
    tick(3);
    assert.equal(systems.running, false);
    initiation.stop();
    assert.equal(ended(), 1);
    assert.equal(failures.failed('engine'), false);
    assert.equal(initiation.engineFailed(), false);
    assert.deepEqual(failures.events.map((e) => [e.id, e.action, e.cause]), [['engine', 'debut', 'lecon'], ['engine', 'fin', 'lecon']]);
    for (let i = 0; i < 4 && !systems.running; i++) { systems.turnMagnetos(1); tick(1.7, 0.1); }
    assert.equal(systems.running, true, 'redémarrage possible');
});

// Relevé le 10/12/2026 dans la vraie page (tests/e2e/pannes.spec.js) : la touche R pendant la leçon remettait les pannes à
// zéro (nouveau vol) et le moteur repartait ; l'étape « Panne moteur ! », qui attend c.engineFailed, ne finissait plus.
// Avant le lot 11, le drapeau de la leçon durait jusqu'à sa fin
test('touche R pendant la leçon : la panne moteur de la leçon est reposée, jusqu\'à la fin de la leçon', () => {
    const { failures, systems, initiation, tick, respawn, lesson } = bench();
    initiation._tools().failEngine();
    tick(1);
    respawn();
    assert.equal(initiation.engineFailed(), true, 'panne reposée au nouveau vol');
    assert.deepEqual(failures.active.map((a) => [a.id, a.cause]), [['engine', 'lecon']]);
    assert.ok(systems.running, 'remis en marche par la remise au départ…');
    tick(STEP);
    assert.equal(systems.running, false, '… et arrêté au pas suivant');
    // Fin de la leçon : plus rien de reposé
    initiation.stop();
    respawn();
    assert.equal(failures.failed('engine'), false);
    // Leçon commencée (js/sim/Lessons.js, forgetLessonFailure) : rien de reposé avant sa propre panne
    lesson.setEngineFailure(true);
    lesson.forgetLessonFailure();
    respawn();
    assert.equal(failures.failed('engine'), false);
    // Sans panne de la leçon : remise au départ sans panne
    respawn();
    assert.deepEqual(failures.active, []);
});
