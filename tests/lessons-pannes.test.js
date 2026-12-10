// Leçon « Pannes » (lot 11, étape 4, js/lessons/pannes.js) jouée hors navigateur par le VRAI moteur des leçons
// (Initiation.js) sur le banc du modèle réaliste avec Systems, Failures, toupies et InstrumentReadings réels
// (tests/helpers/systems-bench.js) : chaque étape passe par sa condition, le moniteur vole (InstructorPilot, capteurs
// vrais) et fait les gestes de la procédure (demo(c).gestures -> setSwitch), la leçon obtient la meilleure mention
// (« Excellent ») ; une erreur provoquée à chaque étape (cap tenu de travers, virage trop serré, AVIONICS oublié, PITOT HT
// jamais mise, vitesse prise sur l'anémomètre bouché) fait manquer son critère et baisser la note. Limite : le moniteur voit
// l'attitude vraie, ce banc ne prouve pas que la leçon se vole au panneau partiel (docs/lot-11-pannes.md, « ce qui reste »).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D } from 'three';
import { fakeDocument, playLessonWithSystems } from './helpers/systems-bench.js';
import pannes, { PANNES, ALTERNATOR_STEPS, procedureErrors, watchAlternator, shedDone, standardRateBank } from '../js/lessons/pannes.js';
import { LESSONS, lessonById } from '../js/lessons/index.js';
import vrille from '../js/lessons/vrille.js';
import { Initiation } from '../js/Initiation.js';
import { Failures, lessonEngineFailure } from '../js/Failures.js';
import { InstrumentReadings, lessonReadings } from '../js/InstrumentReadings.js';
import { Systems } from '../js/Systems.js';

before(() => { globalThis.document = fakeDocument; });
after(() => { delete globalThis.document; });

const describe = (r) => `${r.log.map((l) => `${l.t} s ${l.title}${l.ok ? '' : ' SANS CONDITION'}`).join(' | ')}\n`
    + (r.result ? `${r.result.score}/100 ${r.result.mention} : ${r.result.details.map((d) => `${d.key} ${typeof d.value === 'number' ? d.value.toFixed(1) : d.value} (${d.compare} ${d.limit}) ${d.ok ? 'ok' : 'MANQUÉ'}`).join(' ; ')}` : 'pas de note');

// Étape titled transformée par change(plan, c) : erreur provoquée dans la démonstration du moniteur
const spoil = (title, change) => (step) => {
    if (step.title !== title) return step;
    const demo = step.demo;
    return { ...step, demo: (c, tools) => change(demo(c, tools), c) };
};

test('registre : leçon « Pannes » après la vrille, critères sourcés avec leur degré de lecture, tolérances de l\'ACS', () => {
    assert.equal(lessonById('pannes'), pannes);
    assert.equal(LESSONS.indexOf(pannes), LESSONS.indexOf(vrille) + 1);
    assert.equal(pannes.setup.place, 'air');
    assert.equal(pannes.setup.altitudeFt, 3000);
    assert.equal(pannes.setup.wind, 'calm');
    assert.equal(pannes.setup.load, 'utility');
    for (const c of pannes.criteria) {
        assert.ok(c.label.fr && c.label.en, c.key);
        assert.ok(/relu|OCR/.test(c.source), `${c.key} : source avec son degré de lecture (${c.source})`);
    }
    const byKey = Object.fromEntries(pannes.criteria.map((c) => [c.key, c]));
    // FAA-S-ACS-6C Area VIII (PDF de la FAA, novembre 2023) : PA.VIII.A.S2 p. 46, PA.VIII.B p. 47, PA.VIII.D.S1 p. 49
    assert.equal(byKey.altitude.limit, 200);
    assert.equal(byKey.cap.limit, 20);
    assert.equal(byKey.vitesse.limit, 10);
    assert.equal(byKey.sortie.limit, 10);
    assert.equal(byKey.montee.limit, 10);
    assert.match(byKey.cap.source, /PA\.VIII\.A\.S2, p\. 46/);
    assert.match(byKey.sortie.source, /PA\.VIII\.D\.S1, p\. 49/);
    assert.match(byKey.montee.source, /PA\.VIII\.B\.S2 et S3, p\. 47/);
    assert.match(byKey.procedure.source, /POH 172P p\. 3-9 \(OCR/);
    assert.match(byKey.rechauffe.source, /non relu/);
    assert.equal(byKey.procedure.limit, 0);
    // Étapes bilingues, toutes en vol avec une démonstration
    for (const lang of ['fr', 'en']) {
        const steps = pannes.build(lang, { T: (fr, en) => (lang === 'en' ? en : fr), plan: {}, headingDiff: () => 0, since: () => 0, measure() {}, set() {}, mark() {}, fail() {}, repair() {} });
        assert.ok(steps.length >= 7);
        for (const s of steps) {
            assert.ok(s.title && s.flight && typeof s.demo === 'function', `${s.title} : étape en vol avec démonstration`);
            assert.ok(s.say, `${s.title} : consigne`);
        }
    }
});

test('procédure alternateur (POH p. 3-9) : gestes relevés dans l\'ordre, oublis et inversions comptés', () => {
    assert.equal(procedureErrors(ALTERNATOR_STEPS), 0);
    assert.equal(procedureErrors(['masterOff', 'masterOn', 'altOff']), 1, 'AVIONICS oublié');
    assert.equal(procedureErrors(['altOff', 'avionicsOff', 'masterOff', 'masterOn']), 1, 'ALT coupé trop tôt');
    assert.equal(procedureErrors([]), 4);
    // Relevé sur les interrupteurs : une coupure des deux moitiés du MASTER n'est pas « ALT OFF » (2 s tenues)
    const sw = { avionics: true, avionics2: true, masterBat: true, masterAlt: true, land: false, taxi: false, pitotHeat: false };
    const st = {};
    const at = (t, change) => { Object.assign(sw, change); return watchAlternator(st, sw, t); };
    at(0, { avionics: false, avionics2: false });
    at(1, { masterAlt: false });
    at(1.5, { masterBat: false });
    at(3, { masterBat: true, masterAlt: true });
    assert.deepEqual(st.events, ['avionicsOff', 'masterOff', 'masterOn']);
    at(5, { masterAlt: false });
    at(6.9, {});
    assert.ok(!st.events.includes('altOff'));
    at(7, {});
    assert.deepEqual(st.events, ALTERNATOR_STEPS);
    assert.equal(shedDone(sw), true);
    assert.equal(shedDone({ ...sw, land: true }), false);
    // Taux standard : ~15° à 100 kt vrais (règle « vitesse / 10 + 7 » : 17°)
    const bank = standardRateBank(100 * 0.514444);
    assert.ok(bank > 14 && bank < 17, `${bank.toFixed(1)}°`);
});

test('leçon « Pannes » jouée par le moniteur : chaque étape par sa condition, gestes faits, mention « Excellent »', (t) => {
    const r = playLessonWithSystems(pannes);
    t.diagnostic(describe(r));
    assert.equal(r.fixture.model.crashed, false);
    assert.equal(r.ended, true, 'leçon menée jusqu\'au bilan');
    assert.deepEqual(r.log.filter((l) => !l.ok).map((l) => l.title), [], 'étapes passées sans leur condition');
    assert.equal(r.log.length, r.initiation.steps.length - 1);
    for (const d of r.result.details) assert.ok(d.ok, `${d.key} : ${d.value} (${d.compare} ${d.limit}, ${d.source})`);
    assert.equal(r.result.passed, true);
    assert.equal(r.result.score, 100);
    assert.equal(r.result.mentionKey, 'excellent');
    assert.equal(r.initiation.progress.pannes.attempts, 1, 'progression (en mémoire)');
    // Pannes posées par la leçon (cause « lecon »), Pitot dégagé par la réchauffe (PITOT HT mise par un geste du moniteur)
    assert.deepEqual(r.failures.events.map((e) => `${e.id}:${e.action}:${e.cause}`), ['vacuum:debut:lecon', 'vacuum:fin:lecon',
        'alternator:debut:lecon', 'alternator:fin:lecon', 'pitot:debut:lecon', 'pitot:fin:rechauffe']);
    const sw = r.systems.switches;
    assert.ok(sw.pitotHeat && sw.masterBat && sw.masterAlt && sw.avionics && sw.avionics2, 'interrupteurs après les gestes');
    // L'anémomètre a menti (c.readings) pendant que la vitesse vraie était tenue
    assert.ok(r.initiation.plan.lie > 5, `anémomètre bouché : ${r.initiation.plan.lie.toFixed(1)} kt de trop`);
    assert.ok(r.result.details.find((d) => d.key === 'montee').value <= PANNES.speedTol);
});

test('une erreur provoquée à chaque étape fait manquer son critère et baisser la note', (t) => {
    const cases = [
        ['dépression : cap tenu 35° de travers', 'cap', spoil('Panne de dépression', (p) => ({ ...p, heading: p.heading + 35 }))],
        ['virage au chronomètre trop incliné', 'sortie', spoil('Virage au chronomètre', (p) => (p.bank ? { ...p, bank: p.bank * 1.5 } : p))],
        ['alternateur : AVIONICS oublié', 'procedure', spoil('Panne d\'alternateur', (p) => ({ ...p, gestures: p.gestures.filter((g) => !/avionics/.test(g.name)) }))],
        ['Pitot : réchauffe jamais mise', 'rechauffe', spoil('Pitot givré', (p) => ({ ...p, gestures: [] }))],
        ['Pitot : vitesse prise sur l\'anémomètre bouché', 'montee', spoil('Pitot givré', (p, c) => ({ ...p, speed: PANNES.climb - (c.readings.iasKt - c.trueIas) }))],
    ];
    for (const [name, key, mutate] of cases) {
        const r = playLessonWithSystems(pannes, { mutate });
        t.diagnostic(`${name} : ${describe(r)}`);
        assert.equal(r.ended, true, `${name} : leçon menée jusqu'au bilan`);
        const d = r.result.details.find((x) => x.key === key);
        assert.equal(d.ok, false, `${name} : critère ${key} manqué (${d.value})`);
        assert.ok(r.result.score < 100, `${name} : note ${r.result.score}`);
        assert.equal(r.result.passed, false, `${name} : leçon non réussie`);
    }
});

// Pannes voulues par la leçon (Failures.js, lessonEngineFailure -> setFailure), comme la panne moteur des leçons du lot 6
test('pannes de la leçon : reposées après une remise au départ (touche R), sauf celle que la réchauffe a dégagée', () => {
    const failures = new Failures({ aircraft: 'c172' });
    const lesson = lessonEngineFailure(failures);
    const respawn = () => { failures.reset('c172'); lesson.restoreLessonFailure(); };
    lesson.setFailure('vacuum', true);
    lesson.setFailure('pitot', true, { cause: 'glace' });
    failures.repair('pitot', 'rechauffe');
    respawn();
    assert.deepEqual(failures.active.map((a) => [a.id, a.cause]), [['vacuum', 'lecon']]);
    lesson.setFailure('vacuum', false);
    respawn();
    assert.deepEqual(failures.active, []);
    // Fin de leçon (js/sim/Lessons.js : repairAll, forgetLessonFailure) : plus rien de reposé
    lesson.setFailure('alternator', true);
    failures.repairAll('lecon');
    lesson.forgetLessonFailure();
    respawn();
    assert.deepEqual(failures.active, []);
});

test('Initiation : outils fail / repair / failed, c.failures, c.readings, c.trueIas ; gestes faits une fois, à leur heure', () => {
    const failures = new Failures({ aircraft: 'c172' });
    const lesson = lessonEngineFailure(failures);
    const switched = [];
    const initiation = new Initiation({
        scene: new Group(), cockpit: { group: new Group() }, aircraft: new Object3D(), groundHeight: () => 0,
        failures, setFailure: lesson.setFailure, setSwitch: (name, value) => switched.push([name, value]),
    });
    initiation.def = pannes;
    initiation.lang = 'fr';
    initiation._marks = {};
    initiation._tracks = {};
    initiation.plan = {};
    const tools = initiation._tools();
    tools.fail('pitot', { cause: 'insectes' });
    assert.equal(tools.failed('pitot'), true);
    assert.deepEqual(failures.active.map((a) => [a.id, a.params.cause, a.cause]), [['pitot', 'insectes', 'lecon']]);
    tools.repair('pitot');
    assert.equal(tools.failed('pitot'), false);
    // Gestes : rien avant que l'étape soit dite, puis chacun une fois à son heure
    initiation._time = 10;
    initiation._state = { spoken: false };
    const plan = { gestures: [{ at: 2, name: 'avionics', value: false }, { at: 5, name: 'masterAlt', value: false }] };
    initiation._gestures(plan);
    assert.deepEqual(switched, []);
    initiation._state = { spoken: true, spokenAt: 10 };
    initiation._time = 12;
    initiation._gestures(plan);
    initiation._gestures(plan);
    assert.deepEqual(switched, [['avionics', false]]);
    initiation._time = 20;
    initiation._gestures(plan);
    assert.deepEqual(switched, [['avionics', false], ['masterAlt', false]]);
    initiation._gestures({});   // (étape sans gestes : rien)
    assert.equal(switched.length, 2);
});

test('lectures pour les leçons (lessonReadings) : sans panne, valeurs vraies ; Pitot bouché : IAS lue qui s\'écarte', () => {
    const systems = new Systems();
    systems.rpm = 2300;   // (moteur en croisière : alternateur en charge, voyant LOW VOLTAGE éteint)
    const truth = { ias: 50, altimeter: 1000, verticalSpeed: 2, roll: -10, pitch: 3, heading: 90, dgOffset: 0 };
    const free = lessonReadings(null, truth, systems);
    assert.ok(Math.abs(free.iasKt - 50 / 0.514444) < 1e-9);
    assert.ok(Math.abs(free.altimeterFt - 1000 / 0.3048) < 1e-9);
    assert.equal(free.bank, 10);
    assert.equal(free.dg, 90);
    assert.equal(free.lowVoltage, false);
    const readings = new InstrumentReadings();
    const same = lessonReadings(readings, truth, systems);
    assert.deepEqual(same, free, 'InstrumentReadings sans panne : lectures = valeurs vraies');
    // Pitot bouché en montée : l'IAS lue monte avec l'altitude
    const failures = new Failures({ aircraft: 'c172' });
    failures.trigger('pitot', { cause: 'insectes' });
    const step = (altitude) => readings.update(1 / 120, { cas: 50, ias: 50, altitude, qnh: 1013.25, setting: 1013.25, deltaT: 0, flaps: 0,
        verticalSpeed: 2, roll: 0, pitch: 3, heading: 90, rpm: 2300 }, { failures, systems });
    step(1000);
    for (let i = 1; i <= 120 * 60; i++) step(1000 + i * 2 / 120);
    const climbed = lessonReadings(readings, { ...truth, altimeter: 1120 }, systems);
    assert.ok(climbed.iasKt > free.iasKt + 5, `IAS lue ${climbed.iasKt.toFixed(1)} kt pour ${free.iasKt.toFixed(1)} vrais`);
});
