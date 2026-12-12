// Leçon « Autorotation » du R44 (lot 14, E8 ; js/lessons/autorotation.js) jouée hors navigateur par le VRAI moteur des
// leçons (Initiation.js) sur le banc du R44 (tests/helpers/heli-lesson-bench.js : HeliModel, R44Systems, module des pannes,
// chargement par défaut suivi au carburant) : chaque étape passe par sa condition, la démonstration (pilote de
// l'hélicoptère, js/HeliInstructorPilot.js, lois du banc de performances r44-perf.js et loi d'arrondi d'E3) mène la leçon
// jusqu'au posé, mention « Excellent » ; une erreur provoquée (collectif baissé trop tard, vitesse, régime, Vne moteur
// coupé, pas d'arrondi) fait manquer son critère. Leçons du Cessna inchangées : pilote de l'avion (InstructorPilot.js)
// intouché, aucune leçon du Cessna n'a d'appareil ni de carte imposés, contexte sans c.heli.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D } from 'three';
import { fakeDocument } from './helpers/systems-bench.js';
import { playHeliLesson } from './helpers/heli-lesson-bench.js';
import { FLARE_POH } from './helpers/r44-perf.js';
import autorotation, { LESSON } from '../js/lessons/autorotation.js';
import pannes from '../js/lessons/pannes.js';
import { FIELD } from '../js/lessons/panne-campagne.js';
import { LESSONS, lessonById } from '../js/lessons/index.js';
import { HELI_FLARE, HeliInstructorPilot } from '../js/HeliInstructorPilot.js';
import { Initiation } from '../js/Initiation.js';

before(() => { globalThis.document = fakeDocument; });
after(() => { delete globalThis.document; });

const describe = (r) => `${r.log.map((l) => `${l.t} s ${l.title}${l.ok ? '' : ' SANS CONDITION'}`).join(' | ')}\n`
    + (r.result ? `${r.result.score}/100 ${r.result.mention} : ${r.result.details.map((d) => `${d.key} ${typeof d.value === 'number' ? d.value.toFixed(1) : d.value} (${d.compare} ${d.limit}) ${d.ok ? 'ok' : 'MANQUÉ'}`).join(' ; ')}` : 'pas de note');

// Étape titled transformée par change(plan, c, tools) : erreur provoquée dans la démonstration du moniteur
const spoil = (title, change) => (step) => {
    if (step.title !== title) return step;
    const demo = step.demo;
    return { ...step, demo: (c, tools) => change(demo(c, tools), c, tools) };
};

// Leçon jouée une fois (mémorisée : plusieurs tests la lisent)
let played = null;
const lesson = () => (played ??= playHeliLesson(autorotation));

test('registre : leçon « Autorotation » sur le R44, carte Campagne, critères sourcés avec leur degré de lecture', () => {
    assert.equal(lessonById('autorotation'), autorotation);
    assert.equal(LESSONS.indexOf(autorotation), LESSONS.indexOf(pannes) + 1);
    const s = autorotation.setup;
    assert.equal(s.aircraft, 'r44');
    assert.deepEqual(s.maps, ['campagne']);
    assert.equal(s.place, 'air');
    assert.equal(s.altitudeFt, 2000);
    assert.equal(s.aboveGround, true, '2 000 ft au-dessus du sol (plan, E8)');
    assert.equal(s.speedKt, 70);
    assert.equal(s.wind, 'calm');
    assert.equal(s.load, 'default', 'chargement par défaut : arrondi jugé à ce chargement (D36, D46)');
    for (const c of autorotation.criteria) {
        assert.ok(c.label.fr && c.label.en, c.key);
        assert.ok(/relu|critère du jeu/.test(c.source), `${c.key} : source avec son degré de lecture (${c.source})`);
    }
    const byKey = Object.fromEntries(autorotation.criteria.map((c) => [c.key, c]));
    // POH R44 II p. 3-1 (« immediately ») et D17 : 2 s ; ACS FAA-S-ACS-15 PH.VI.B.S7 et PH.VIII.B.S2 : ±10 kt ; POH p. 3-2 :
    // 97-108 % ; SN-38 : 60-70 KIAS ; posé : critères d'E3 (D8, tests/perf-r44.test.js) ; p. 2-2 : 90 % ; Vne moteur coupé
    assert.equal(byKey.reaction.limit, 2);
    assert.match(byKey.reaction.source, /p\. 3-1/);
    assert.equal(byKey.vitesse.limit, 10);
    assert.match(byKey.vitesse.source, /PH\.VIII\.B\.S2/);
    assert.equal(byKey.rotorMin.limit, 97);
    assert.equal(byKey.rotorMax.limit, 108);
    assert.match(byKey.rotorMin.source, /p\. 3-2/);
    assert.equal(byKey.controleVitesse.limit, 5);
    assert.equal(LESSON.checkSpeed[0], 60);
    assert.equal(LESSON.checkSpeed[1], 70);
    assert.equal(LESSON.practice, (LESSON.checkSpeed[0] + LESSON.checkSpeed[1]) / 2);
    assert.match(byKey.controleVitesse.source, /SN-38/);
    assert.equal(LESSON.checkFt, 100);
    assert.equal(byKey.toucherTaux.limit, 360);
    assert.equal(byKey.toucherVitesse.limit, 15);
    assert.equal(byKey.toucherRotor.limit, 90);
    assert.equal(byKey.toucherAssiette.limit, 5);
    assert.equal(byKey.vne.limit, 0);
    assert.match(byKey.vne.source, /p\. 2-9/);
    // Étapes bilingues, toutes en vol avec une démonstration (le moniteur garde les commandes d'une étape à l'autre)
    for (const lang of ['fr', 'en']) {
        const steps = autorotation.build(lang, { T: (fr, en) => (lang === 'en' ? en : fr), plan: {}, since: () => 0, measure() {}, mark() {}, fail() {} });
        assert.equal(steps.length, 5);
        for (const s of steps) {
            assert.ok(s.title && s.flight && typeof s.demo === 'function', `${s.title} : étape en vol avec démonstration`);
            assert.ok(s.say, `${s.title} : consigne`);
        }
    }
});

test('démonstration : arrondi par la loi d\'E3 du banc (constantes FLARE_POH de r44-perf.js)', () => {
    assert.deepEqual(HELI_FLARE, FLARE_POH);
});

test('leçon « Autorotation » jouée par la démonstration : chaque étape par sa condition, posé dans le champ, « Excellent »', (t) => {
    const r = lesson();
    t.diagnostic(describe(r));
    assert.equal(r.crashed, false, 'pas d\'accident');
    assert.equal(r.ended, true, 'leçon menée jusqu\'au bilan');
    assert.deepEqual(r.log.filter((l) => !l.ok).map((l) => l.title), [], 'étapes passées sans leur condition');
    assert.equal(r.log.length, r.initiation.steps.length - 1);
    for (const d of r.result.details) assert.ok(d.ok, `${d.key} : ${d.value} (${d.compare} ${d.limit}, ${d.source})`);
    assert.equal(r.result.passed, true);
    assert.equal(r.result.score, 100);
    assert.equal(r.result.mentionKey, 'excellent');
    assert.equal(r.initiation.progress.autorotation.attempts, 1, 'progression (en mémoire)');
    // Panne moteur posée par la leçon (cause « lecon »)
    assert.deepEqual(r.failures.events.filter((e) => e.action === 'debut').map((e) => `${e.id}:${e.cause}`), ['engine:lecon']);
    // Contrôle des 100 ft relevé, posé dans la bande de la piste 18 (FIELD : piste d'ESME et bande plate qui la prolonge)
    const check = r.initiation.plan.check;
    assert.ok(check && check.rotor >= 97 && check.rotor <= 108 && check.ias >= 60 && check.ias <= 70, JSON.stringify(check));
    const c = r.initiation._context();
    assert.ok(c.along >= FIELD.from && c.along <= FIELD.to && Math.abs(c.left) <= FIELD.half, `posé à ${c.along.toFixed(0)} m du seuil, ${c.left.toFixed(0)} m de l'axe`);
    const touch = r.initiation._touchdown;
    assert.ok(touch.fpm < 360 && touch.gsKt < 15 && touch.rotor >= 90 && Math.abs(touch.pitch) < 5, JSON.stringify(touch));
});

test('une erreur provoquée fait manquer son critère et rater la leçon', (t) => {
    const cases = [
        // Collectif gardé 3 s après la panne (POH p. 3-1 : tout de suite ; D17 : 2 s)
        ['collectif baissé 3 s après la panne', 'reaction', spoil('Panne moteur', (p, c, tools) => (tools.since('panne') < 3 ? { ...p, collective: c.heli.collective } : p))],
        // Autorotation d'entraînement à 80 kt au lieu de 65
        ['entraînement à 80 kt', 'vitesse', spoil('Autorotation d’entraînement', (p) => ({ ...p, speed: 80 }))],
        // Régime tenu à 110 % au collectif (POH p. 3-2 : 108 % au plus)
        ['rotor tenu à 110 %', 'rotorMax', spoil('Autorotation d’entraînement', (p) => (p.rotor ? { ...p, rotor: 110 } : p))],
        // Plané moteur coupé à 105 kt au-dessus de 300 ft (Vne moteur coupé du jour ~100 KIAS au niveau de la mer)
        ['plané à 105 kt', 'vne', spoil('Panne moteur', (p, c) => (c.heli.agl > 300 ? { ...p, speed: 105 } : p))],
    ];
    for (const [name, key, mutate] of cases) {
        const r = playHeliLesson(autorotation, { mutate });
        t.diagnostic(`${name} : ${describe(r)}`);
        assert.equal(r.ended, true, `${name} : leçon menée jusqu'au bilan`);
        const d = r.result.details.find((x) => x.key === key);
        assert.equal(d.ok, false, `${name} : critère ${key} manqué (${d.value})`);
        assert.ok(r.result.score < 100, `${name} : note ${r.result.score}`);
        assert.equal(r.result.passed, false, `${name} : leçon non réussie`);
    }
});

test('posé jugé sur le toucher de l\'autorotation, pas sur un toucher moteur en marche avant la panne', (t) => {
    // Remontée : l'élève descend jusqu'à poser les patins (moteur en marche, rotor ~101 %), puis redécolle 4 s plus tard.
    // Au sol, le pilote de démonstration baisse le collectif : le collectif est forcé à 0,62 pendant le redécollage.
    let touchedAt = null, early = null;
    const update = HeliInstructorPilot.prototype.update;
    HeliInstructorPilot.prototype.update = function (dt, s, plan) {
        if (!plan?.liftOff) return update.call(this, dt, s, plan);
        return { ...update.call(this, dt, { ...s, onGround: false }, plan), throttle: plan.liftOff };
    };
    try {
        const mutate = (step) => {
            if (step.title !== 'Remontée à 1 000 ft') return step;
            const demo = step.demo;
            return { ...step, demo: (c, tools) => {
                const p = demo(c, tools);
                if (c.heli.touchdown && touchedAt === null) { touchedAt = c.time; early = { ...c.heli.touchdown }; }
                if (touchedAt === null) return { ...p, vs: c.heli.agl > 30 ? -500 : -150, speed: c.heli.agl > 30 ? 40 : 15 };
                if (c.time - touchedAt < 4) return { speed: 30, liftOff: 0.62 };
                return p;
            } };
        };
        const r = playHeliLesson(autorotation, { mutate });
        t.diagnostic(`toucher d'avant la panne : ${JSON.stringify(early)}\n${describe(r)}`);
        assert.ok(early && early.rotor > 100, `toucher moteur en marche pendant la remontée (${JSON.stringify(early)})`);
        assert.equal(r.crashed, false);
        assert.equal(r.ended, true);
        const touch = r.initiation._touchdown;
        assert.ok(touch.time > early.time, `toucher retenu après la panne (${JSON.stringify(touch)})`);
        const rotor = r.result.details.find((d) => d.key === 'toucherRotor');
        assert.ok(rotor.value < 100, `rotor au toucher de l'autorotation (moteur coupé), pas celui du toucher moteur en marche : ${rotor.value}`);
        assert.equal(rotor.value, touch.rotor);
    } finally {
        HeliInstructorPilot.prototype.update = update;
    }
});

test('panne moteur sans arrondi (POH p. 3-2 : l\'arrondi est nécessaire) : casse, leçon « Non réussi »', (t) => {
    const r = playHeliLesson(autorotation, { mutate: spoil('Panne moteur', (p) => ({ ...p, flare: false })) });
    t.diagnostic(describe(r));
    assert.equal(r.crashed, true);
    assert.equal(r.ended, true, 'bilan tout de suite après l\'accident');
    assert.equal(r.result.passed, false);
    assert.equal(r.result.mentionKey, 'failed');
    assert.ok(r.result.penalties.some((p) => p.kind === 'crash'));
});

test('leçons du Cessna inchangées : ni appareil ni carte imposés, pas de c.heli, pilote de l\'avion', () => {
    for (const def of LESSONS.filter((l) => l !== autorotation)) {
        assert.equal(def.setup?.aircraft, undefined, `${def.id} : appareil par défaut (Cessna)`);
        assert.equal(def.setup?.maps, undefined, `${def.id} : cartes d'avant (toutes sauf Provence)`);
    }
    const model = { velocity: { x: 0, y: 0, z: -50 }, throttle: 0.6, indicatedSpeed: 50, addEventListener() {} };
    const controls = { model, getIndicatedSpeed: () => 50, getSpeed: () => 50, getHeading: () => 0, getRoll: () => 0, getPitchRate: () => 0,
        getVerticalSpeed: () => 0, isOnGround: () => false, getFlapLevel: () => 0, getThrottle: () => 0.6, isStalled: () => false, isCrashed: () => false };
    const initiation = new Initiation({ scene: new Group(), cockpit: { group: new Group() }, aircraft: new Object3D(), groundHeight: () => 0,
        controls, systems: { rpm: 2300, switches: {} }, atc: { airport: { aerodrome: {} } } });
    initiation.def = pannes;
    initiation.plan = {};
    assert.equal(initiation.heliLesson, false);
    assert.equal(initiation._context().heli, undefined);
    initiation.def = autorotation;
    assert.equal(initiation.heliLesson, true);
    // (pilote de l'hélicoptère : objet à part, remis à zéro avec celui de l'avion)
    assert.ok(initiation.heliInstructor instanceof HeliInstructorPilot);
    assert.notEqual(initiation.heliInstructor, initiation.instructor);
});

test('pilote de l\'hélicoptère : collectif baissé en butée, poignée amenée sans à-coup, cyclique sur la vitesse, au sol manche au neutre', () => {
    const pilot = new HeliInstructorPilot();
    const s = { iasKt: 70, vy: 0, agl: 300, gs: 36, rotor: 100, collective: 0.45, grip: 0.4, onGround: false };
    let out = pilot.update(1 / 120, s, { collective: 'down', speed: 70, grip: 0 });
    assert.ok(Math.abs(out.throttle - (0.45 - 1 / 120 / 1.5)) < 1e-12, 'collectif baissé de la butée haute à la butée basse en 1,5 s');
    assert.ok(Math.abs(out.grip - (0.4 - 0.5 / 120)) < 1e-12, 'poignée réduite à 0,5 par seconde');
    assert.equal(out.pitch, 0, 'à la vitesse visée : manche au neutre');
    assert.equal(out.roll, 0);
    assert.equal(out.yaw, 0);
    out = pilot.update(1 / 120, { ...s, iasKt: 80 }, { speed: 70 });
    assert.ok(out.pitch > 0, 'trop vite : cyclique en arrière');
    out = pilot.update(1 / 120, { ...s, onGround: true }, { speed: 70 });
    assert.equal(out.pitch, 0);
    assert.ok(out.throttle < s.collective, 'au sol : collectif baissé');
    assert.equal(pilot.update(1 / 120, s, null), null);
});
