// Toupies de l'horizon et du conservateur du Cessna 172P (lot 11, étape 1b, js/Gyros.js) : dépression bonne, lectures
// identiques aux valeurs vraies (au bit près : aucun calcul) ; dépression perdue (panne de la pompe, moteur arrêté), les
// toupies ralentissent : justes les premières secondes, puis dérive croissante (IFH p. 11-7, PHAK p. 8-21, relu ; durées
// et vitesses non relues) ; même suite avec la même graine ; moteur arrêté sans panne : même ralentissement que la panne
// (changement annoncé du lot 11 : avant, gyros figés d'un coup) ; dépression rétablie : l'horizon se redresse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Gyros } from '../js/Gyros.js';
import { Systems } from '../js/Systems.js';
import { Failures } from '../js/Failures.js';
import { seededRandom } from '../js/Random.js';

const STEP = 1 / 120;
// Vol au banc : virages et ondulations d'assiette lents (°), cap qui tourne (taux standard ~3 °/s par moments)
function truth(t) {
    const roll = 20 * Math.sin(t / 15), pitch = 3 + 2 * Math.sin(t / 7);
    const heading = ((((90 + 60 * Math.sin(t / 25) + 0.5 * t) % 360) + 360) % 360);
    return { roll, pitch, heading };
}
const headingError = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
// Écart le plus grand entre lecture et valeur vraie (°) : horizon (roulis, assiette) et conservateur
const worst = (g, v) => Math.max(Math.abs(g.roll - v.roll), Math.abs(g.pitch - v.pitch), headingError(g.heading, v.heading));

// Fait voler `seconds` s à partir de t0 ; vacuum(t) : dépression ; rend les lectures { t, g, v } à chaque seconde
function fly(gyros, seconds, vacuum, { t0 = 0, random = seededRandom(7) } = {}) {
    const out = [];
    let t = t0;
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
        t += STEP;
        const v = truth(t);
        const g = gyros.update(STEP, { vacuum: vacuum(t), ...v, random });
        if (i % 120 === 119) out.push({ t, g, v });
    }
    return out;
}

test('dépression bonne : lectures identiques (===) aux valeurs vraies, toupies saines', () => {
    const gyros = new Gyros();
    let t = 0;
    for (let i = 0; i < 120 * 60; i++) {
        t += STEP;
        const v = truth(t);
        const g = gyros.update(STEP, { vacuum: true, ...v, random: () => { throw new Error('aucun tirage sans panne'); } });
        assert.ok(g.roll === v.roll && g.pitch === v.pitch && g.heading === v.heading, `t = ${t}`);
        assert.equal(g.spin, 1);
    }
    assert.equal(gyros.healthy, true);
    const r = gyros.indicate(12.5, -3, 271);
    assert.deepEqual(r, { roll: 12.5, pitch: -3, heading: 271 });
    // pas nul (rejeu, crash, choix du départ) : rien ne change
    assert.deepEqual(gyros.update(0, { vacuum: false, roll: 1, pitch: 2, heading: 3 }), { roll: 1, pitch: 2, heading: 3, spin: 1 });
    assert.equal(gyros.healthy, true);
});

test('dépression perdue : écart < 1° les premières secondes, puis croissant (toupies qui ralentissent et dérivent)', () => {
    const gyros = new Gyros();
    fly(gyros, 10, () => true);
    const after = fly(gyros, 240, () => false, { t0: 10 });
    const at = (s) => worst(after[s - 1].g, after[s - 1].v);
    for (let s = 1; s <= 10; s++) assert.ok(at(s) < 1, `${s} s après la panne : écart ${at(s).toFixed(2)}°`);
    assert.ok(at(60) > at(10) && at(120) > at(60) && at(120) > 5, `écarts à 10, 60, 120 s : ${[at(10), at(60), at(120)].map((x) => x.toFixed(1))}°`);
    assert.equal(gyros.healthy, false);
    assert.ok(gyros.spin < 0.2, `toupies presque arrêtées après 4 min : ${gyros.spin.toFixed(2)}`);
    // Toupies arrêtées : plus de rigidité, l'instrument suit la case (horizon et cap figés sur la case)
    const a = after[after.length - 2], b = after[after.length - 1];
    assert.ok(Math.abs(gyros.rigidity) < 0.4);
    assert.ok(Math.abs(b.g.roll - a.g.roll) < Math.abs(b.v.roll - a.v.roll) + 1e-9, 'horizon qui suit moins que l\'avion');
});

test('même graine : même suite de lectures ; autre graine : autre dérive', () => {
    const run = (seed) => {
        const gyros = new Gyros();
        return fly(gyros, 180, (t) => t < 5, { random: seededRandom(seed) }).map((r) => [r.g.roll, r.g.pitch, r.g.heading]);
    };
    assert.deepEqual(run(3), run(3));
    assert.notDeepEqual(run(3), run(4));
});

test('moteur arrêté sans panne (changement annoncé) : même ralentissement que la panne de la pompe, plus de gyros figés d\'un coup', () => {
    // Deux avions : l'un perd sa pompe (Failures), l'autre son moteur (mixture tirée) ; mêmes toupies, même graine
    const planes = ['vacuum', 'engine'].map((kind) => {
        const systems = new Systems(), failures = new Failures({ aircraft: 'c172' });
        systems.failures = failures;
        return { kind, systems, failures, gyros: new Gyros(), random: seededRandom(5), readings: [] };
    });
    let t = 0;
    for (let i = 0; i < 120 * 120; i++) {
        t += STEP;
        const v = truth(t);
        for (const p of planes) {
            if (i === 120 * 5) {
                if (p.kind === 'vacuum') p.failures.trigger('vacuum');
                else p.systems.setMixture(0);   // étouffoir : le moteur s'arrête
            }
            p.failures.tick(STEP, null);
            p.systems.update(STEP, 0.6, 50);
            const g = p.gyros.update(STEP, { vacuum: p.systems.vacuum, ...v, random: p.random });
            if (i % 120 === 119) p.readings.push({ g, v });
        }
    }
    const [pump, engine] = planes;
    assert.equal(pump.systems.vacuum, false);
    assert.equal(pump.systems.running, true, 'pompe en panne : le moteur tourne');
    assert.equal(engine.systems.running, false);
    assert.deepEqual(engine.readings.map((r) => r.g), pump.readings.map((r) => r.g), 'mêmes lectures');
    // Plus de gel d'un coup : 5 s après l'arrêt, le conservateur suit encore le virage (toupies rigides)
    const r5 = engine.readings[9], r10 = engine.readings[14];
    assert.ok(headingError(r10.g.heading, r10.v.heading) < 1);
    assert.ok(headingError(r10.g.heading, r5.g.heading) > 1, 'le cap lu bouge avec l\'avion après l\'arrêt du moteur');
});

test('dépression rétablie : toupies relancées, horizon qui se redresse (attitude vraie, === à nouveau) ; le conservateur garde son écart', () => {
    const gyros = new Gyros();
    fly(gyros, 5, () => true);
    fly(gyros, 120, () => false, { t0: 5 });
    assert.ok(gyros.errors.roll !== 0 && gyros.errors.heading !== 0);
    // (toupies relancées : rigides de nouveau passé la moitié du régime, RIGID_SPIN ; avant, elles suivent encore l'avion)
    fly(gyros, 30, () => true, { t0: 125 });
    assert.equal(gyros.rigidity, 1);
    const heading = gyros.errors.heading;
    const back = fly(gyros, 300, () => true, { t0: 155 });
    assert.equal(gyros.spin, 1);
    assert.equal(gyros.errors.roll, 0);
    assert.equal(gyros.errors.pitch, 0);
    const last = back[back.length - 1];
    assert.equal(last.g.roll, last.v.roll, 'horizon redressé');
    assert.equal(last.g.pitch, last.v.pitch);
    assert.ok(Math.abs(gyros.errors.heading - heading) < 1e-9, 'conservateur : écart gardé, à recaler au compas (IFH p. 5-19)');
    // conservateur recalé (nouveau vol) : toupies saines
    gyros.reset(1);
    assert.equal(gyros.healthy, true);
});

test('avion éteint au parking (toupies arrêtées) : lectures figées sur la case, puis justes une fois lancées et redressées', () => {
    const gyros = new Gyros({ spin: 0 });
    assert.equal(gyros.healthy, false);
    const g0 = gyros.update(STEP, { vacuum: false, roll: 0, pitch: 0, heading: 120 });
    assert.deepEqual([g0.roll, g0.pitch, g0.heading], [0, 0, 120]);
    // avion poussé au parking : cap qui change, conservateur figé (toupie arrêtée)
    const g1 = gyros.update(STEP, { vacuum: false, roll: 0, pitch: 0, heading: 150 });
    assert.equal(g1.heading, 120);
    // moteur en marche : toupies lancées, plein régime en une minute
    for (let i = 0; i < 120 * 70; i++) gyros.update(STEP, { vacuum: true, roll: 0, pitch: 0, heading: 150 });
    assert.equal(gyros.spin, 1);
    assert.equal(gyros.errors.roll, 0);
});
