// Enregistrement des vols (lot 5, js/FlightRecorder.js, js/FlightStore.js) : 10 échantillons par seconde de temps de jeu,
// événements, interpolation pour le rejeu, export puis import CSV à l'identique, carnet des 20 derniers vols ; lot 11,
// étape 3b : colonnes facultatives (lectures des instruments en panne, volets dissymétriques), pannes au carnet
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlightRecorder, FIELDS, OPTIONAL_FIELDS, LIMIT_FIELDS, TRUE_OF, FailureJournal, sampleAt, toCsv, fromCsv, RATE } from '../js/FlightRecorder.js';
import { FlightStore, MAX_FLIGHTS } from '../js/FlightStore.js';

function fakeFlight(seconds = 20, step = 1 / 60) {
    const r = new FlightRecorder();
    r.start({ aircraft: 'c172', airport: 'ESME', lesson: '' });
    for (let t = 0; t <= seconds + 1e-9; t += step) {
        const s = Object.fromEntries(FIELDS.map((k) => [k, 0]));
        Object.assign(s, { x: t * 50, y: 100 + t, z: -t * 10, qx: 0, qy: Math.sin(t / 20), qz: 0, qw: Math.cos(t / 20), ias: 90, hdg: (350 + t) % 360, phase: t < 5 ? 'roulage' : 'vol', ground: t < 5 ? 1 : 0, loc: null });
        r.record(t, s);
        if (Math.abs(t - 5) < step / 2) r.event(t, 'liftoff', 'Envol');
    }
    r.event(seconds, 'atc', 'F-GESM, bonjour, "test", à vous');
    return r.stop();
}

test('10 échantillons par seconde de temps de jeu, quel que soit le pas', () => {
    for (const step of [1 / 120, 1 / 60, 1 / 13, 0.1]) {
        const f = fakeFlight(20, step);
        const rate = (f.samples.length - 1) / f.meta.duration;
        assert.ok(Math.abs(rate - RATE) < 0.6, `pas ${step.toFixed(3)} : ${rate.toFixed(2)} échantillons/s`);
    }
});

test('vol trop court : pas de débriefing ; arrêt sans départ : rien', () => {
    const r = new FlightRecorder();
    assert.equal(r.stop(), null);
    r.start();
    r.record(0, { x: 0 });
    r.record(1, { x: 1 });
    assert.equal(r.stop(), null);
});

test('rejeu : interpolation entre deux échantillons (position, cap par le plus court, quaternion normé, champs discrets)', () => {
    const f = fakeFlight();
    const a = sampleAt(f, 9.95);
    assert.ok(Math.abs(a.x - 9.95 * 50) < 1e-6);
    assert.equal(a.phase, 'vol');
    assert.ok(Math.abs(Math.hypot(a.qx, a.qy, a.qz, a.qw) - 1) < 1e-9);
    const wrap = sampleAt({ samples: [{ ...f.samples[0], t: 0, hdg: 355 }, { ...f.samples[1], t: 1, hdg: 5 }] }, 0.5);
    assert.ok(Math.abs(wrap.hdg) < 1e-9 || Math.abs(wrap.hdg - 360) < 1e-9, `cap ${wrap.hdg}`);
    assert.equal(sampleAt(f, -5).t, 0);
    assert.equal(sampleAt(f, 1e6).t, f.samples[f.samples.length - 1].t);
});

test('CSV : export puis import à l\'identique (métadonnées, événements avec guillemets et virgules, valeurs vides)', () => {
    const f = fakeFlight();
    const back = fromCsv(toCsv(f));
    assert.equal(back.meta.aircraft, 'c172');
    assert.equal(back.samples.length, f.samples.length);
    assert.deepEqual(back.events.map((e) => [e.kind, e.text]), f.events.map((e) => [e.kind, e.text]));
    for (const key of ['x', 'y', 'ias', 'hdg', 'phase', 'loc']) {
        assert.equal(back.samples[37][key] === null ? null : back.samples[37][key], f.samples[37][key] === null ? null : (typeof f.samples[37][key] === 'number' ? Math.round(f.samples[37][key] * 1e4) / 1e4 : f.samples[37][key]), key);
    }
    assert.throws(() => fromCsv('a,b,c\n1,2,3'), /pas un vol/);
    assert.throws(() => fromCsv('# esme-vol,1\nt,x\n'), /vide ou illisible/);
});

test('carnet : les 20 derniers vols, du plus récent au plus ancien, résumés', async () => {
    const store = new FlightStore(null);
    const f = fakeFlight(10);
    const ids = [];
    for (let i = 0; i < MAX_FLIGHTS + 5; i++) ids.push(await store.save({ ...f, meta: { ...f.meta, started: `vol ${i}` } }));
    const list = await store.list();
    assert.equal(list.length, MAX_FLIGHTS);
    assert.equal(list[0].started, `vol ${MAX_FLIGHTS + 4}`);
    assert.equal(await store.load(ids[0]), null);
    assert.equal((await store.load(ids.at(-1))).samples.length, f.samples.length);
    assert.equal(list[0].aircraft, 'c172');
    assert.ok(list[0].duration >= 9.9);
});

// Audit du 01/12/2026 : fichier retouché à la main, cellule non numérique : NaN, avion invisible pendant le rejeu
test('CSV retouché : cellule non numérique lue comme absente (null), jamais NaN', () => {
    const csv = toCsv(fakeFlight()).split('\n');
    const header = csv.findIndex((l) => l.startsWith('t,'));
    const keys = csv[header].split(',');
    const cells = csv[header + 5].split(',');
    cells[keys.indexOf('x')] = 'abc';
    cells[keys.indexOf('y')] = 'NaN';
    csv[header + 5] = cells.join(',');
    const back = fromCsv(csv.join('\n'));
    const s = back.samples[4];
    assert.equal(s.x, null);
    assert.equal(s.y, null);
    for (const sample of back.samples) for (const [k, v] of Object.entries(sample)) assert.ok(typeof v !== 'number' || Number.isFinite(v), `${k} : ${v}`);
});

// --- Lot 11, étape 3b : colonnes facultatives (lectures des instruments en panne, volets dissymétriques) et pannes au
// carnet (FailureJournal) ---
test('colonnes facultatives : absentes sans panne (en-tête du CSV inchangé), gardées seulement là où elles ont une valeur', () => {
    const plain = fakeFlight();
    for (const s of plain.samples) for (const key of OPTIONAL_FIELDS) assert.ok(!(key in s), key);
    const csv = toCsv(plain).split('\n');
    assert.equal(csv.find((l) => l.startsWith('t,')), FIELDS.join(','), 'vol sans panne : mêmes colonnes qu\'avant');
    const r = new FlightRecorder();
    r.start({ aircraft: 'c172' });
    const base = Object.fromEntries(FIELDS.map((k) => [k, 0]));
    for (let i = 0; i <= 30; i++) {
        const t = i / 10;
        r.record(t, { ...base, ias: 80, alt: 2000, hdg: 350, bank: 5, phase: 'vol',
            ...(i >= 10 ? { iasLu: 90 + i, dgLu: (350 + 2 * i) % 360, aiRollLu: 20, aiPitchLu: 3, iasTrue: 1, vsLu: NaN } : {}),
            ...(i >= 20 ? { flapsLeft: 30, flapsRight: 10 } : {}) });
    }
    const f = r.stop({ minSeconds: 1 });
    assert.ok(!('iasLu' in f.samples[9]) && f.samples[10].iasLu === 100, 'écrit seulement quand il existe');
    assert.ok(!('vsLu' in f.samples[15]) && !('iasTrue' in f.samples[15]), 'valeur non finie ou champ inconnu : absent');
    const back = fromCsv(toCsv(f));
    const header = toCsv(f).split('\n').find((l) => l.startsWith('t,'));
    assert.equal(header, [...FIELDS, 'iasLu', 'aiRollLu', 'aiPitchLu', 'dgLu', 'flapsLeft', 'flapsRight'].join(','));
    assert.ok(!('iasLu' in back.samples[9]), 'cellule vide : champ absent après import');
    assert.equal(back.samples[25].iasLu, 115);
    assert.equal(back.samples[25].flapsRight, 10);
    assert.ok(!('flapsLeft' in back.samples[19]));
});

test('rejeu des colonnes facultatives : interpolées, valeur vraie (TRUE_OF) de l\'échantillon qui ne les a pas, cap du conservateur par le plus court chemin', () => {
    const s = (t, extra) => ({ ...Object.fromEntries(FIELDS.map((k) => [k, 0])), t, ias: 80, hdg: 0, bank: 4, phase: 'vol', ...extra });
    const f = { samples: [s(0, {}), s(1, { iasLu: 100, dgLu: 350, aiRollLu: 10 }), s(2, { iasLu: 120, dgLu: 10, aiRollLu: 12 }), s(3, {})] };
    assert.ok(!('iasLu' in sampleAt(f, -1)) && !('dgLu' in sampleAt(f, 3.5)));
    assert.ok(Math.abs(sampleAt(f, 0.5).iasLu - 90) < 1e-9, 'de la vraie (80) à la lue (100)');
    assert.ok(Math.abs(sampleAt(f, 0.5).aiRollLu - 7) < 1e-9, 'inclinaison vraie 4 -> 10');
    assert.ok(Math.abs(sampleAt(f, 1.5).iasLu - 110) < 1e-9);
    const dg = sampleAt(f, 1.5).dgLu;
    assert.ok(Math.abs(dg) < 1e-9 || Math.abs(dg - 360) < 1e-9, `cap ${dg} (350 -> 10 par 0)`);
    assert.ok(Math.abs(sampleAt(f, 2.5).iasLu - 100) < 1e-9, 'de la lue (120) à la vraie (80)');
    assert.equal(TRUE_OF.dgLu, 'hdg');
    assert.deepEqual(Object.keys(TRUE_OF), OPTIONAL_FIELDS);
});

// --- Lot 14, E4 : limites du moment (R44 : Vne du jour, champ vne) ---
test('limites du moment (vne du R44) : écrites quand l\'appareil en a, CSV aller-retour, rejeu sans interpolation ; Cessna inchangé', () => {
    assert.deepEqual(LIMIT_FIELDS, ['vne']);
    const r = new FlightRecorder();
    r.start({ aircraft: 'r44' });
    const base = Object.fromEntries(FIELDS.map((k) => [k, 0]));
    for (let i = 0; i <= 30; i++) r.record(i / 10, { ...base, ias: 90, phase: 'vol', vne: i < 20 ? 117 : 87 });
    const f = r.stop({ minSeconds: 1 });
    assert.equal(f.samples[5].vne, 117);
    const csv = toCsv(f);
    assert.equal(csv.split('\n').find((l) => l.startsWith('t,')), [...FIELDS, 'vne'].join(','));
    const back = fromCsv(csv);
    assert.equal(back.samples[25].vne, 87);
    assert.equal(sampleAt(back, 1.95).vne, 117, 'valeur de l\'échantillon d\'avant');
    assert.equal(sampleAt(back, 2.05).vne, 87);
    // Sans le champ (Cessna, F-15, vols d'avant) : ni colonne, ni champ au rejeu
    const plain = fakeFlight();
    assert.equal(toCsv(plain).split('\n').find((l) => l.startsWith('t,')), FIELDS.join(','));
    assert.ok(!('vne' in sampleAt(plain, 1)));
});

test('pannes au carnet (FailureJournal) : écrites à l\'heure du carnet du pas, pannes encore actives au début du vol, CSV aller-retour', () => {
    const r = new FlightRecorder();
    const journal = new FailureJournal(r, { describe: (kind, data) => `${kind}:${data.id ?? data.reason}` });
    journal.failure({ t: 3, id: 'pitot', action: 'debut', cause: 'instructeur', params: { cause: 'glace' } });
    journal.flush(1);   // (pas de vol enregistré : rien d'écrit)
    r.start({ aircraft: 'c172' });
    journal.start([{ id: 'vacuum', params: {}, cause: 'delai' }]);
    assert.equal(journal.seen, true);
    journal.failure({ t: 50.123, id: 'static', action: 'debut', cause: 'altitude', params: {} });
    journal.reaction({ t: 60, id: 'static', gesture: 'altStatic', delay: 9.877, already: false });
    journal.stop({ reason: 'huile', text: 'Moteur arrêté : serré' });
    assert.equal(r.flight.events.length, 1, 'en attente jusqu\'au pas du carnet');
    journal.flush(12.3456);
    const base = Object.fromEntries(FIELDS.map((k) => [k, 0]));
    r.record(0, { ...base, phase: 'vol' });
    r.record(20, { ...base, phase: 'vol' });
    journal.failure({ t: 70, id: 'static', action: 'fin', cause: 'reparation', params: {} });
    journal.flush(20);
    const f = r.stop({ minSeconds: 1 });
    assert.deepEqual(f.events.map((e) => [e.t, e.kind, e.text]), [
        [0, 'panne', 'panne:vacuum'], [12.35, 'panne', 'panne:static'], [12.35, 'reaction', 'reaction:static'],
        [12.35, 'arret', 'Moteur arrêté : serré'], [20, 'panne', 'panne:static'],
    ]);
    assert.deepEqual(f.events[0], { t: 0, kind: 'panne', text: 'panne:vacuum', id: 'vacuum', action: 'debut', cause: 'delai', params: {}, ongoing: true });
    assert.deepEqual(f.events[2], { t: 12.35, kind: 'reaction', text: 'reaction:static', id: 'static', gesture: 'altStatic', delay: 9.877, already: false });
    const back = fromCsv(toCsv(f));
    assert.deepEqual(back.events, f.events);
    // Nouveau vol : attente vidée, rien de vu
    r.start();
    journal.failure({ t: 1, id: 'pitot', action: 'fin', cause: 'reparation', params: {} });
    journal.start([]);
    journal.flush(1);
    assert.equal(r.flight.events.length, 0);
    assert.equal(journal.seen, false);
});
