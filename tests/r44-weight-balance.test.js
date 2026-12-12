// Masse et centrage du R44 II (js/R44WeightBalance.js, lot 14, E7) contre le manuel de vol : POH R44 II (RTR 462, PDF de
// l'éditeur), section 6 relue sur les pages rendues (p. 6-4 bras, p. 6-6 exemple de chargement), p. 2-3 (limites, relu),
// p. 2-4 (enveloppe, abaque ±0,2 in / ±20 lb ; latérale ±0,3 in), p. 2-6 (carburant utilisable, relu). Détail des pages :
// docs/lot-14-sources.md § 2 et § 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { R44_LB, R44_ARMS, R44_EMPTY, R44_LIMITS, R44_ENVELOPE, R44_FUEL_MAIN, R44_FUEL_AUX, R44_FUEL_LB_PER_GAL, R44_DEFAULT_LOAD,
    r44Sum, r44Compute, r44Check, r44LongitudinalLimits, r44LateralLimit, r44InsideEnvelope, r44ModelLoad } from '../js/R44WeightBalance.js';
import { R44_HELI } from '../js/HeliModel.js';

const close = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what} : ${a} au lieu de ${b} (±${eps})`);
const kg = (lb) => lb * R44_LB;

test('bras du POH p. 6-4 (relu) et masse à vide de l\'exemple p. 6-6 (relu) ; carburant à 6 lb/gal, 29,5 + 17,0 gal utilisables (p. 6-6, p. 2-6)', () => {
    assert.deepEqual(R44_EMPTY, [1510, 106.5, 0.2]);
    assert.deepEqual(R44_ARMS.pilot, [49.5, 12.2]);
    assert.deepEqual(R44_ARMS.copilot, [49.5, -10.4]);
    assert.deepEqual(R44_ARMS.baggageFrontRight, [44.0, 11.5]);
    assert.deepEqual(R44_ARMS.baggageFrontLeft, [44.0, -11.5]);
    assert.deepEqual(R44_ARMS.rearRight, [79.5, 12.2]);
    assert.deepEqual(R44_ARMS.rearLeft, [79.5, -12.2]);
    assert.deepEqual(R44_ARMS.fuelMain, [106.0, -13.5]);
    assert.deepEqual(R44_ARMS.fuelAux, [102.0, 13.0]);
    assert.equal(R44_FUEL_LB_PER_GAL, 6);
    assert.equal(R44_FUEL_MAIN, 29.5);
    assert.equal(R44_FUEL_AUX, 17.0);
});

test('exemple de chargement du POH p. 6-6 refait poste par poste : 2 217,5 lb à 92,9 / +0,2 in sans carburant, 2 496,5 lb à 94,2 / -0,3 in au décollage (relu)', () => {
    const A = R44_ARMS;
    // Postes de l'exemple (porte avant droite enlevée, 4 occupants de 170 lb, 3 bagages de 10 lb, 5 lb sur les barres d'accessoires)
    const zeroFuel = [R44_EMPTY, [-7.5, ...A.doorFront], [170, ...A.pilot], [170, ...A.copilot], [170, ...A.rearRight], [170, ...A.rearLeft],
        [10, ...A.baggageFrontRight], [10, ...A.baggageFrontLeft], [10, ...A.baggageRearLeft], [5, ...A.accessory]];
    const z = r44Sum(zeroFuel);
    close(z.lb, 2217.5, 1e-9, 'masse sans carburant (lb)');
    close(z.moment, 206104, 1, 'moment longitudinal sans carburant (in·lb ; POH : moments de chaque ligne arrondis)');
    close(z.lateralMoment, 376, 1, 'moment latéral sans carburant');
    assert.equal(z.arm.toFixed(1), '92.9');
    assert.equal(z.lateral.toFixed(1), '0.2');
    const t = r44Sum([...zeroFuel, [29.5 * 6, ...A.fuelMain], [17.0 * 6, ...A.fuelAux]]);
    close(t.lb, 2496.5, 1e-9, 'masse au décollage (lb)');
    close(t.moment, 235270, 1, 'moment longitudinal au décollage');
    close(t.lateralMoment, -688, 1, 'moment latéral au décollage');
    assert.equal(t.arm.toFixed(1), '94.2');
    assert.equal(t.lateral.toFixed(1), '-0.3');
    // Les deux points sont dans l'enveloppe (p. 6-5 : décollage et carburant vide dans les limites)
    assert.ok(r44InsideEnvelope(z.arm, z.lb, z.lateral) && r44InsideEnvelope(t.arm, t.lb, t.lateral));
});

test('même exemple par le chargement du jeu (kg ; bagages partagés à parts égales gauche / droite) : masse et centrage longitudinal au dixième près', () => {
    // (le jeu n'a ni portes ni barres d'accessoires : postes enlevés de l'exemple ; bagages arrière 10 lb partagés)
    const load = { pilot: kg(170), copilot: kg(170), rearRight: kg(170), rearLeft: kg(170), baggageFront: kg(20), baggageRear: kg(10),
        fuelMain: 29.5, fuelAux: 17.0 };
    const r = r44Compute(load), expected = r44Sum([R44_EMPTY, [170, ...R44_ARMS.pilot], [170, ...R44_ARMS.copilot], [340, 79.5, 0],
        [20, 44, 0], [10, 79.5, 0], [177, ...R44_ARMS.fuelMain], [102, ...R44_ARMS.fuelAux]]);
    close(r.lb, 2499, 1e-9, 'masse (lb)');
    close(r.arm, expected.arm, 1e-9, 'centrage (in)');
    close(r.kg, kg(2499), 1e-9, 'masse (kg)');
    const empty = r44Compute(load, 0);
    close(empty.lb, 2499 - 279, 1e-9, 'sans carburant (lb)');
    assert.ok(empty.arm < r.arm, `le carburant brûlé avance le centrage (p. 6-1) : ${empty.arm.toFixed(2)} < ${r.arm.toFixed(2)} in`);
});

test('enveloppe de la p. 2-4 (abaque ±0,2 in) : points de l\'abaque, dedans et dehors ; latérale ±3,0 in jusqu\'à la station 100, ~±1,5 à 102,5', () => {
    assert.deepEqual(R44_ENVELOPE, [[92.0, 1600], [92.0, 2300], [93.0, 2500], [98.0, 2500], [102.5, 2100], [102.5, 1600]]);
    assert.deepEqual(r44LongitudinalLimits(1600), { forward: 92, aft: 102.5 });
    assert.deepEqual(r44LongitudinalLimits(2300), { forward: 92, aft: 102.5 - 4.5 * 200 / 400 });
    assert.deepEqual(r44LongitudinalLimits(2500), { forward: 93, aft: 98 });
    for (const [arm, lb] of R44_ENVELOPE) assert.ok(r44InsideEnvelope(arm, lb), `sommet ${arm} in / ${lb} lb : sur le bord, dedans`);
    for (const [arm, lb] of [[95, 2000], [92.5, 2400], [100, 2300], [97, 1650]]) assert.ok(r44InsideEnvelope(arm, lb), `${arm} in / ${lb} lb dedans`);
    for (const [arm, lb, why] of [[91.7, 2000, 'trop avant'], [92.4, 2450, 'trop avant (coin incliné)'], [102.8, 1800, 'trop arrière'],
        [100, 2400, 'trop arrière (bord incliné)'], [95, 2550, 'trop lourd'], [95, 1550, 'trop léger']]) {
        assert.ok(!r44InsideEnvelope(arm, lb), `${arm} in / ${lb} lb : ${why}`);
    }
    assert.equal(r44LateralLimit(95), 3.0);
    assert.equal(r44LateralLimit(100), 3.0);
    close(r44LateralLimit(102.5), 1.5, 1e-12, 'latéral à 102,5 in');
    assert.ok(r44InsideEnvelope(96, 2000, 2.9) && !r44InsideEnvelope(96, 2000, -3.2), 'latéral à 96 in');
    assert.ok(!r44InsideEnvelope(102, 1800, 2.2), 'latéral resserré en arrière');
});

test('limites de la p. 2-3 (relu) : 1 600 à 2 500 lb, 300 lb par siège bagages compris, 50 lb par soute ; décollage ET carburant vide dans l\'enveloppe (p. 6-5)', () => {
    assert.equal(R44_LIMITS.minLb, 1600);
    assert.equal(R44_LIMITS.maxLb, 2500);
    assert.equal(R44_LIMITS.seatLb, 300);
    assert.equal(R44_LIMITS.compartmentLb, 50);
    const base = { ...R44_DEFAULT_LOAD };
    assert.deepEqual(r44Check(base).problems, [], 'chargement par défaut dans les limites');
    const heavy = r44Check({ ...base, rearRight: 100, rearLeft: 100, fuelMain: 29.5, fuelAux: 17 });
    assert.ok(heavy.problems.some((p) => /Masse maximale/.test(p)), heavy.problems.join(' | '));
    const seat = r44Check({ ...base, pilot: kg(290), baggageFront: kg(40) });
    assert.ok(seat.problems.some((p) => /Pilote : .* par siège/.test(p)), seat.problems.join(' | '));
    const bags = r44Check({ ...base, baggageRear: kg(120) });
    assert.ok(bags.problems.some((p) => /Bagages arrière/.test(p)), bags.problems.join(' | '));
    // Deux occupants lourds à l'avant et des bagages avant, plein : dans les limites au décollage, trop avant sans carburant
    // (p. 6-1 : la charge marchande peut être limitée par le centrage avant quand le carburant est brûlé)
    const forward = r44Check({ ...base, pilot: kg(220), copilot: kg(220), baggageFront: kg(100), fuelMain: 29.5, fuelAux: 17 });
    assert.ok(!forward.problems.some((p) => /au décollage/.test(p)), forward.problems.join(' | '));
    assert.ok(forward.problems.some((p) => /trop avant sans carburant/.test(p)), forward.problems.join(' | '));
    // Pilote seul léger, plein : centrage trop arrière (p. 6-2 : pilote de 150 lb et plein dans les limites ; plus léger, non)
    const solo = r44Check({ ...base, pilot: kg(120), copilot: 0, fuelMain: 29.5, fuelAux: 17 });
    assert.ok(solo.problems.some((p) => /trop arrière au décollage/.test(p)), solo.problems.join(' | '));
    assert.deepEqual(r44Check({ ...base, pilot: kg(150), copilot: 0, fuelMain: 29.5, fuelAux: 17 }).problems, [],
        'pilote de 150 lb seul, plein : dans les limites (note des p. 2-3 et 6-2)');
});

test('chargement par défaut = vol d\'avant le lot (930 kg, centre de gravité R44_HELI.cg) : écarts exactement nuls ; ~172,5 lb par occupant avant, 70 % de carburant', () => {
    const r = r44Compute(R44_DEFAULT_LOAD);
    close(r.kg, R44_HELI.mass, 0.01, 'masse du chargement par défaut (kg)');
    const shift = r44ModelLoad(R44_DEFAULT_LOAD);
    assert.equal(shift.massShift, 0);
    assert.deepEqual(shift.cgShift, { x: 0, y: 0, z: 0 });
    assert.deepEqual(shift.inertiaShift, { x: 0, y: 0, z: 0 });
    assert.equal(R44_DEFAULT_LOAD.fuelMain, 29.5 * 0.7);
    assert.equal(R44_DEFAULT_LOAD.fuelAux, 17.0 * 0.7);
});

// D46 (décidé par Milan le 12/12/2026) : le centre de gravité du modèle au chargement par défaut est celui du POH (station
// et bras latéral de r44Compute : p. 6-4, exemple p. 6-6, relus), l'axe du mât (moyeu, R44_HELI.hub) étant la station 100
// (p. 1-7, 2-4). Avant : ~98,7 in, ~2 in en arrière
test('centre de gravité du modèle au chargement par défaut : celui du POH (station 96,72 in, moyeu à la station 100) (D46)', () => {
    const r = r44Compute(R44_DEFAULT_LOAD);
    const IN = 0.0254;
    const station = 100 + (R44_HELI.cg.z - R44_HELI.hub.z) / IN, lateral = (R44_HELI.cg.x - R44_HELI.hub.x) / IN;
    close(station, r.arm, 0.01, 'station du centre de gravité (in)');
    close(lateral, r.lateral, 0.01, 'bras latéral (in, + = à droite)');
    close(r.arm, 96.72, 0.01, 'station du POH au chargement par défaut (in)');
});

test('écarts donnés au modèle : masse en kg, centrage en m (z vers l\'arrière comme les stations, x à droite), inertie par le théorème de Huygens', () => {
    const base = R44_DEFAULT_LOAD;
    // Carburant brûlé (tout l'auxiliaire, qui se vide le premier, p. 7-11) : plus léger, centrage plus avant (p. 6-1)
    const burnt = r44ModelLoad({ ...base, fuelAux: 0 });
    close(burnt.massShift, -kg(17 * 0.7 * 6), 1e-9, 'masse brûlée (kg)');
    assert.ok(burnt.cgShift.z < 0, `centrage plus avant (z ${burnt.cgShift.z.toFixed(4)} m)`);
    assert.ok(burnt.cgShift.x < 0, 'auxiliaire à droite (+13 in) vidé : centre de gravité vers la gauche');
    // Deux passagers arrière (station 79,5 : devant le centre de gravité, comme tout sauf le carburant) : centrage plus avant,
    // masse + 160 kg ; inertie en tangage et en lacet plus grande
    const rear = r44ModelLoad({ ...base, rearRight: 80, rearLeft: 80 });
    close(rear.massShift, 160, 1e-9, 'masse ajoutée (kg)');
    const r = r44Compute({ ...base, rearRight: 80, rearLeft: 80 }), d = r44Compute(base);
    close(rear.cgShift.z, (r.arm - d.arm) * 0.0254, 1e-12, 'écart de centrage (m)');
    assert.ok(rear.cgShift.z < -0.05, `centrage plus avant de ${(-rear.cgShift.z * 100).toFixed(1)} cm`);
    assert.ok(rear.inertiaShift.x > 0 && rear.inertiaShift.y > 0, JSON.stringify(rear.inertiaShift));
    // Pilote seul : passager avant gauche enlevé, centre de gravité vers la droite (pilote à +12,2 in)
    const solo = r44ModelLoad({ ...base, copilot: 0 });
    assert.ok(solo.cgShift.x > 0 && solo.cgShift.z > 0, JSON.stringify(solo.cgShift));
    // Ordre de grandeur de l'inertie en roulis : les bras latéraux sont courts (±10 à ±13,5 in) : quelques % des 600 kg·m²
    // du modèle (R44_HELI.inertia.z), quel que soit le chargement
    for (const load of [{ ...base, copilot: 0, fuelMain: 0, fuelAux: 0 }, { ...base, rearRight: 100, rearLeft: 100, fuelMain: 29.5, fuelAux: 17 }]) {
        const s = r44ModelLoad(load);
        assert.ok(Math.abs(s.inertiaShift.z) < 0.05 * R44_HELI.inertia.z, `roulis ${s.inertiaShift.z.toFixed(1)} kg·m²`);
    }
});
