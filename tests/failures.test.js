// Pannes programmables (lot 11, js/Failures.js) : catalogue par appareil, déclencheurs (maintenant, délai, altitude,
// vitesse, aléatoire), remise en état, événements, pannes actives au rejeu (activeAt), même instant à toute cadence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, catalogFor, Failures, activeAt } from '../js/Failures.js';
import { seededRandom } from '../js/Random.js';

const truth = (heightFt = 0, iasKt = 0) => ({ heightFt, iasKt, onGround: heightFt <= 0 });
// Avance de `seconds` au pas `step` (s) ; rend les événements
function run(f, seconds, step = 1 / 120, t = truth()) {
    const events = [];
    const n = Math.round(seconds / step);
    for (let i = 0; i < n; i++) events.push(...f.tick(step, typeof t === 'function' ? t(f.time) : t));
    return events;
}

test('catalogue : chaque entrée a un id unique, un groupe, un libellé fr / en, une source ; le C172 propose ses pannes', () => {
    const ids = CATALOG.map((e) => `${e.id}:${e.aircraft.join(',')}`);
    assert.equal(new Set(ids).size, ids.length);
    for (const e of CATALOG) {
        assert.ok(e.group && e.label.fr && e.label.en && e.source, e.id);
        assert.ok(e.aircraft.length > 0, e.id);
    }
    const c172 = catalogFor('c172').map((e) => e.id);
    for (const id of ['alternator', 'battery', 'vacuum', 'magneto', 'engine', 'enginePartial', 'oilPressure', 'carbIce',
        'pitot', 'static', 'instrument', 'flapsJam', 'flapsSplit', 'com1', 'com2', 'transponder']) assert.ok(c172.includes(id), id);
});

test('panne inconnue de l\'appareil ou déclencheur inconnu : refusés', () => {
    const f = new Failures({ aircraft: 'c172' });
    assert.equal(f.arm('nimporte'), false);
    assert.equal(f.trigger('nimporte'), false);
    assert.equal(f.arm('alternator', { kind: 'quand-je-veux' }), false);
    assert.deepEqual(f.active, []);
    assert.deepEqual(f.armed, []);
    const autre = new Failures({ aircraft: 'zeppelin' });
    assert.equal(autre.arm('alternator'), false);
});

test('maintenant : active tout de suite, événement « debut », paramètres par défaut ; remise en état : « fin »', () => {
    const f = new Failures({ aircraft: 'c172' });
    const heard = [];
    f.onEvent((e) => heard.push(e));
    assert.ok(f.arm('magneto'));
    assert.ok(f.failed('magneto'));
    assert.deepEqual(f.params('magneto'), { side: 'gauche' });
    assert.ok(f.trigger('pitot', { cause: 'insectes' }));
    assert.deepEqual(f.params('pitot'), { cause: 'insectes' });
    assert.ok(f.trigger('static', { inutile: 1 }));
    assert.deepEqual(f.params('static'), {}, 'paramètre inconnu ignoré');
    run(f, 2);
    assert.ok(Math.abs(f.since('magneto') - 2) < 1e-9);
    assert.ok(f.repair('magneto'));
    assert.equal(f.failed('magneto'), false);
    assert.equal(f.repair('magneto'), false, 'déjà remise en état');
    assert.deepEqual(heard.map((e) => `${e.id}:${e.action}:${e.cause}`),
        ['magneto:debut:instructeur', 'pitot:debut:instructeur', 'static:debut:instructeur', 'magneto:fin:reparation']);
    assert.ok(Math.abs(heard[3].t - 2) < 1e-9);
    f.repairAll();
    assert.deepEqual(f.active, []);
    assert.equal(f.events.length, 6);
});

test('délai : instant exact au pas près, rien compté pendant des tick(0)', () => {
    const f = new Failures({ aircraft: 'c172' });
    f.arm('alternator', { kind: 'delay', seconds: 10 });
    assert.equal(f.armed.length, 1);
    for (let i = 0; i < 5000; i++) f.tick(0, truth());   // (choix du départ, crash, rejeu)
    assert.equal(f.time, 0);
    run(f, 10 - 1 / 120);
    assert.equal(f.failed('alternator'), false, 'un pas avant');
    const events = f.tick(1 / 120, truth());
    assert.equal(f.failed('alternator'), true);
    assert.equal(events.length, 1);
    assert.equal(events[0].cause, 'delai');
    assert.ok(Math.abs(events[0].t - 10) < 1e-6);
    assert.deepEqual(f.armed, []);
    assert.ok(!f.disarm('alternator'));
});

test('délai : même instant à 120, 60 et 30 Hz et à pas variables', () => {
    const instants = [];
    for (const steps of [[1 / 120], [1 / 60], [1 / 30], [1 / 120, 1 / 60, 1 / 30, 1 / 45]]) {
        const f = new Failures({ aircraft: 'c172' });
        f.arm('vacuum', { kind: 'delay', seconds: 7 });
        let i = 0;
        while (!f.failed('vacuum')) f.tick(steps[i++ % steps.length], truth());
        instants.push(f.events[0].t);
    }
    for (const t of instants) assert.ok(t >= 7 - 1e-9 && t < 7 + 1 / 30 + 1e-9, `instant ${t}`);
    // (120, 60, 30 Hz : 7 s est un multiple des trois pas)
    for (const t of instants.slice(0, 3)) assert.ok(Math.abs(t - 7) < 1e-6, `instant ${t}`);
});

test('disarm : un déclencheur retiré ne part pas', () => {
    const f = new Failures({ aircraft: 'c172' });
    f.arm('engine', { kind: 'delay', seconds: 1 });
    assert.ok(f.disarm('engine'));
    run(f, 3);
    assert.equal(f.failed('engine'), false);
});

test('altitude : franchissement vers le haut et vers le bas ; armée déjà du côté demandé, il faut un aller-retour', () => {
    // « au-dessus de 500 ft », armée au sol : part au passage de 500 ft en montée
    let f = new Failures({ aircraft: 'c172' });
    f.tick(1 / 120, truth(0));
    f.arm('pitot', { kind: 'altitude', feet: 500, direction: 'above' });
    run(f, 60, 1 / 120, (t) => truth(t * 10));   // montée de 10 ft/s
    assert.ok(f.failed('pitot'));
    assert.equal(f.events[0].cause, 'altitude');
    assert.ok(Math.abs(f.events[0].t - 50) < 0.02, `parti à ${f.events[0].t} s`);

    // « au-dessous de 500 ft », armée au sol : ne part pas au sol ; part dans la descente qui suit le passage au-dessus
    f = new Failures({ aircraft: 'c172' });
    f.tick(1 / 120, truth(0));
    f.arm('engine', { kind: 'altitude', feet: 500, direction: 'below' });
    run(f, 10, 1 / 120, truth(0));
    assert.equal(f.failed('engine'), false, 'au sol, déjà au-dessous : rien');
    run(f, 120, 1 / 120, (t) => truth(t < 80 ? (t - 10) * 15 : 1050 - (t - 80) * 15));
    assert.ok(f.failed('engine'), 'part dans la descente');
    const t0 = f.events[0].t;
    assert.ok(t0 > 80, `après le sommet (${t0} s)`);

    // armée sans valeur connue (avant tout tick) : le premier tick note le côté, rien ne part
    f = new Failures({ aircraft: 'c172' });
    f.arm('vacuum', { kind: 'altitude', feet: 1000, direction: 'above' });
    f.tick(1 / 120, truth(3000));
    assert.equal(f.failed('vacuum'), false);
    run(f, 1, 1 / 120, truth(900));
    assert.equal(f.failed('vacuum'), false);
    run(f, 1, 1 / 120, truth(1100));
    assert.ok(f.failed('vacuum'));
});

test('vitesse : « au-dessus de 60 kt » armée en croisière part au prochain passage de 60 kt vers le haut', () => {
    const f = new Failures({ aircraft: 'c172' });
    f.tick(1 / 120, truth(3000, 100));
    f.arm('alternator', { kind: 'speed', knots: 60, direction: 'above' });
    run(f, 5, 1 / 120, truth(3000, 100));
    assert.equal(f.failed('alternator'), false);
    run(f, 5, 1 / 120, truth(3000, 55));
    assert.equal(f.failed('alternator'), false, 'passage vers le bas : rien');
    run(f, 1, 1 / 120, truth(3000, 60));
    assert.equal(f.failed('alternator'), false, 'au seuil : rien');
    run(f, 1, 1 / 120, truth(3000, 61));
    assert.ok(f.failed('alternator'));
    assert.equal(f.events[0].cause, 'vitesse');
    // tick(0) : aucun franchissement jugé
    const g = new Failures({ aircraft: 'c172' });
    g.tick(1 / 120, truth(0, 0));
    g.arm('engine', { kind: 'speed', knots: 40, direction: 'above' });
    g.tick(0, truth(0, 80));
    assert.equal(g.failed('engine'), false);
});

test('aléatoire : même graine, même instant ; moyenne de 1 000 tirages à ±10 % de meanMinutes', () => {
    const due = (seed) => {
        const f = new Failures({ aircraft: 'c172', random: seededRandom(seed) });
        f.arm('vacuum', { kind: 'random', meanMinutes: 5 });
        return f.armed[0].due;
    };
    assert.equal(due(7), due(7));
    assert.notEqual(due(7), due(8));
    const random = seededRandom(42);
    let sum = 0;
    for (let i = 0; i < 1000; i++) {
        const f = new Failures({ aircraft: 'c172', random });
        f.arm('engine', { kind: 'random', meanMinutes: 5 });
        sum += f.armed[0].due;
    }
    const mean = sum / 1000 / 60;
    assert.ok(Math.abs(mean - 5) <= 0.5, `moyenne ${mean.toFixed(2)} min`);
    // le délai tiré part à l'instant tiré, à toute cadence
    for (const step of [1 / 120, 1 / 30]) {
        const f = new Failures({ aircraft: 'c172', random: seededRandom(3) });
        f.arm('engine', { kind: 'random', meanMinutes: 0.2 });
        const at = f.armed[0].due;
        while (!f.failed('engine')) f.tick(step, truth());
        assert.ok(f.events[0].t >= at - 1e-9 && f.events[0].t < at + step + 1e-9);
        assert.equal(f.events[0].cause, 'aleatoire');
    }
});

test('aléatoire parmi une liste : panne tirée à l\'armement dans la liste (vide : tout le catalogue)', () => {
    const f = new Failures({ aircraft: 'c172', random: seededRandom(5) });
    assert.ok(f.arm('random', { kind: 'random', meanMinutes: 1 }, { pool: ['vacuum', 'pitot'] }));
    assert.ok(['vacuum', 'pitot'].includes(f.armed[0].id));
    const g = new Failures({ aircraft: 'c172', random: seededRandom(5) });
    assert.ok(g.arm('random', { kind: 'random', meanMinutes: 1 }));
    assert.ok(g.has(g.armed[0].id));
    assert.equal(g.arm('random', { kind: 'now' }, { pool: ['inconnue'] }), false);
});

test('repairAll retire aussi les déclencheurs ; reset : nouveau vol, abonnés gardés', () => {
    const f = new Failures({ aircraft: 'c172' });
    const heard = [];
    f.onEvent((e) => heard.push(e.id));
    f.arm('engine', { kind: 'delay', seconds: 1 });
    f.trigger('vacuum');
    f.repairAll();
    run(f, 2);
    assert.equal(f.failed('engine'), false);
    assert.equal(f.failed('vacuum'), false);
    f.reset();
    assert.equal(f.time, 0);
    assert.deepEqual(f.events, []);
    f.trigger('com1');
    assert.deepEqual(heard, ['vacuum', 'vacuum', 'com1']);
});

test('activeAt : pannes actives à un instant d\'après les événements', () => {
    const f = new Failures({ aircraft: 'c172' });
    f.arm('vacuum', { kind: 'delay', seconds: 2 });
    f.arm('pitot', { kind: 'delay', seconds: 4 }, { cause: 'insectes' });
    run(f, 5);
    f.repair('vacuum');
    run(f, 2);
    const events = [...f.events].reverse();   // (ordre quelconque)
    assert.deepEqual([...activeAt(events, 1).keys()], []);
    assert.deepEqual([...activeAt(events, 3).keys()], ['vacuum']);
    assert.deepEqual([...activeAt(events, 4.5)], [['vacuum', {}], ['pitot', { cause: 'insectes' }]]);
    assert.deepEqual([...activeAt(events, 6).keys()], ['pitot']);
});

test('altitude et vitesse : même instant de franchissement à 120, 60 et 30 Hz (au pas près)', () => {
    for (const kind of ['altitude', 'speed']) {
        const instants = [];
        for (const step of [1 / 120, 1 / 60, 1 / 30]) {
            const f = new Failures({ aircraft: 'c172' });
            f.tick(step, truth(0, 0));
            f.arm('vacuum', kind === 'altitude' ? { kind, feet: 500, direction: 'above' } : { kind, knots: 50, direction: 'above' });
            // montée de 10 ft/s ou accélération de 1 kt/s, valeur vraie à la fin de chaque pas
            while (!f.failed('vacuum') && f.time < 100) {
                const t = f.time + step;
                f.tick(step, kind === 'altitude' ? truth(t * 10, 0) : truth(0, t));
            }
            const at = f.events[0].t;
            assert.ok(at >= 50 - 1e-6 && at <= 50 + step + 1e-6, `${kind} à ${Math.round(1 / step)} Hz : ${at} s`);
            instants.push(at);
        }
        assert.ok(Math.max(...instants) - Math.min(...instants) <= 1 / 30 + 1e-6, `${kind} : ${instants.join(', ')}`);
    }
});
