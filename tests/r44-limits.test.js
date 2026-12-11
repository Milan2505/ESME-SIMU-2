// Vne du jour du R44 II (js/R44Limits.js, lot 14, E4) contre le POH R44 II (RTR 462), section 2, relue
// (docs/lot-14-sources.md § 2) : p. 2-1 (Vne 130 KIAS jusqu'à 2 200 lb, 120 au-delà, autorotation 100), p. 2-9 (plaque Vne
// par altitude-pression et température ; -10 KIAS au-delà de 2 200 lb ; -30 KIAS en autorotation ; cases vides : vol
// interdit). La plaque est recopiée ici à part du module (relue sur la page rendue) : chaque case est vérifiée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VNE_PLATE, plateVne, r44Vne, r44SpeedLimits, r44Autorotating, LB } from '../js/R44Limits.js';

// POH R44 II p. 2-9 (relu) : Vne (KIAS), 2 200 lb et moins ; null : « vol interdit »
const HP = [0, 2000, 4000, 6000, 8000, 10000, 12000, 14000];
const OAT = [-30, -20, -10, 0, 10, 20, 30, 40];
const PLATE_P29 = [
    [130, 130, 130, 130, 130, 130, 130, 130],   // 0 ft
    [130, 130, 130, 130, 130, 130, 127, 123],   // 2 000 ft
    [130, 130, 130, 130, 126, 122, 118, 114],   // 4 000 ft
    [130, 130, 126, 122, 117, 113, 108, 103],   // 6 000 ft
    [126, 122, 117, 112, 107, 101, 96, 91],     // 8 000 ft
    [117, 112, 106, 101, 95, 90, 85, null],     // 10 000 ft
    [107, 101, 95, 89, null, null, null, null], // 12 000 ft
    [95, 89, null, null, null, null, null, null], // 14 000 ft
];

test('plaque Vne du module = plaque relue du POH p. 2-9 (axes et 64 cases)', () => {
    assert.deepEqual(VNE_PLATE.hp, HP);
    assert.deepEqual(VNE_PLATE.oat, OAT);
    assert.deepEqual(VNE_PLATE.cells, PLATE_P29);
});

test('Vne du jour case par case, 2 200 lb, moteur en marche = plaque p. 2-9 (relu) ; case vide : vol interdit (null)', () => {
    HP.forEach((hp, i) => OAT.forEach((oat, j) => {
        assert.equal(r44Vne({ pressureAltitudeFt: hp, oatC: oat, massLb: 2200 }), PLATE_P29[i][j], `${hp} ft, ${oat} °C`);
    }));
});

test('au-delà de 2 200 lb : -10 KIAS dans chaque case (POH p. 2-9 et p. 2-1 : 120 KIAS au-delà de 2 200 lb, relus)', () => {
    HP.forEach((hp, i) => OAT.forEach((oat, j) => {
        const cell = PLATE_P29[i][j];
        for (const massLb of [2201, 2350, 2500]) {
            assert.equal(r44Vne({ pressureAltitudeFt: hp, oatC: oat, massLb }), cell === null ? null : cell - 10, `${hp} ft, ${oat} °C, ${massLb} lb`);
        }
        // (2 200 lb et moins : la plaque telle quelle, jusqu'à la masse mini de 1 600 lb, p. 2-3)
        assert.equal(r44Vne({ pressureAltitudeFt: hp, oatC: oat, massLb: 1600 }), cell, `${hp} ft, ${oat} °C, 1 600 lb`);
    }));
    assert.equal(r44Vne({ pressureAltitudeFt: 0, oatC: 15, massLb: 2500 }), 120);
});

test('autorotation (moteur coupé) : -30 KIAS dans chaque case, quelle que soit la masse (POH p. 2-9, p. 2-1 : 100 KIAS, relus ; D38)', () => {
    HP.forEach((hp, i) => OAT.forEach((oat, j) => {
        const cell = PLATE_P29[i][j];
        for (const massLb of [1600, 2200, 2500]) {
            assert.equal(r44Vne({ pressureAltitudeFt: hp, oatC: oat, massLb, engineOff: true }), cell === null ? null : cell - 30, `${hp} ft, ${oat} °C, ${massLb} lb`);
        }
    }));
    // p. 2-1 : autorotation 100 KIAS (niveau de la mer)
    assert.equal(r44Vne({ pressureAltitudeFt: 0, oatC: 15, massLb: 2500, engineOff: true }), 100);
});

test('entre les cases : interpolation linéaire en altitude et en température (D9, le POH ne la décrit pas)', () => {
    const at = (hp, oat) => plateVne(hp, oat);
    assert.equal(at(7000, 0), (122 + 112) / 2);
    assert.equal(at(8000, 5), (112 + 107) / 2);
    assert.ok(Math.abs(at(9000, 15) - (107 + 101 + 95 + 90) / 4) < 1e-9);
    // atmosphère type à 8 000 ft (-0,85 °C) : entre 117 (-10 °C) et 112 (0 °C)
    assert.ok(Math.abs(at(8000, -0.85) - (112 + 5 * 0.085)) < 1e-9);
    // monotone : jamais plus que la case la plus favorable qui l'encadre, jamais moins que la moins favorable
    for (let hp = 0; hp <= 14000; hp += 500) for (let oat = -30; oat <= 40; oat += 2.5) {
        const v = at(hp, oat);
        if (v === null) continue;
        const i = Math.min(6, Math.floor(hp / 2000)), j = Math.min(6, Math.floor((oat + 30) / 10));
        const corners = [PLATE_P29[i][j], PLATE_P29[i][j + 1], PLATE_P29[i + 1][j], PLATE_P29[i + 1][j + 1]].filter((c) => c !== null);
        assert.ok(v <= Math.max(...corners) + 1e-9 && v >= Math.min(...corners) - 1e-9, `${hp} ft, ${oat} °C : ${v}`);
    }
});

test('bord des cases vides : vol interdit dès qu\'une case vide entre dans l\'interpolation (prudent ; non relu)', () => {
    assert.equal(plateVne(12000, 0), 89);
    assert.equal(plateVne(12000, 0.5), null);
    assert.equal(plateVne(10000, 30), 85);
    assert.equal(plateVne(10000, 31), null);
    assert.equal(plateVne(9000, 35), null);       // (8 000 ft / +40 °C chiffrée, 10 000 ft / +40 °C vide)
    assert.equal(plateVne(13000, -25), (107 + 101 + 95 + 89) / 4);
});

test('hors de la plaque : sous 0 ft et sous -30 °C, bord de la plaque (prudent) ; au-dessus de 14 000 ft ou de +40 °C, vol interdit (non relu)', () => {
    assert.equal(plateVne(-800, 15), 130);
    assert.equal(plateVne(8000, -45), 126);
    assert.equal(plateVne(14001, -30), null);
    assert.equal(plateVne(0, 41), null);
    assert.equal(plateVne(NaN, 15), null);
    assert.equal(r44Vne({ pressureAltitudeFt: 15000, oatC: -40, massLb: 2000 }), null);
});

test('repères du badin : Vne moteur en marche, moteur coupé et celle qui s\'applique, masse en kg', () => {
    const on = r44SpeedLimits({ pressureAltitudeFt: 8000, oatC: 0, massKg: 2500 * LB });
    assert.deepEqual(on, { power: 102, engineOff: 82, vne: 102, autorotation: false });
    const off = r44SpeedLimits({ pressureAltitudeFt: 8000, oatC: 0, massKg: 930, engineOff: true });
    assert.deepEqual(off, { power: 112, engineOff: 82, vne: 82, autorotation: true });
    const forbidden = r44SpeedLimits({ pressureAltitudeFt: 12000, oatC: 20, massKg: 930 });
    assert.equal(forbidden.vne, null);
    assert.equal(forbidden.engineOff, null);
});

test('autorotation : moteur arrêté, ou aiguilles séparées (moteur plus de 2 % sous le rotor ; marge du jeu, non relue)', () => {
    assert.equal(r44Autorotating({ running: false, enginePercent: 0, rotorPercent: 100 }), true);
    assert.equal(r44Autorotating({ running: true, enginePercent: 102, rotorPercent: 101.5 }), false);
    assert.equal(r44Autorotating({ running: true, enginePercent: 75, rotorPercent: 101 }), true);
    assert.equal(r44Autorotating({ running: true, enginePercent: 100, rotorPercent: 101.5 }), false);
});
