// Performances du Robinson R44 II (HeliModel + R44Systems, hors navigateur) contre le manuel de vol : POH R44 II (RTR 462,
// PDF de l'éditeur, sections 1 à 10 relues ; pages et dates FAA dans docs/lot-14-sources.md), abrégé « POH p. x ».
// Variante : R44 II (Raven II), Lycoming IO-540-AE1A5 à injection, stabilisateur récent (docs/lot-14-r44.md, D1).
// Banc : tests/helpers/r44-perf.js (sol plat, atmosphère type avec écart de température, moteur et régulateur réels,
// aide au stationnaire comme le jeu sauf mention ; banc du moteur seul pour la puissance). Chaque test : valeur, figure
// ou page, degré de lecture (relu, abaque, déduit, non relu), tolérance (précision de lecture + marge de modèle dite).
// Les tolérances ne se desserrent pas : un test rouge dit que le modèle est faux (voir CLAUDE.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isa } from '../js/Atmosphere.js';
import { MAP_PLATE, plateMap, engineAt, engineFor, hoverAt, yawAfterFailure, FT } from './helpers/r44-perf.js';

const within = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what} : ${value.toFixed(2)} hors de [${low} ; ${high}]`);
const ambient = (ft) => isa(ft * FT).pressure / 3386.389;   // inHg (atmosphère type : altitude-pression)

// --- Puissance du moteur et plaque de pression d'admission (lot 14, E1) ------------------------------------------------
// POH p. 1-5 (relu) : 205 BHP en continu, 245 BHP au décollage (5 min), à 2 718 tr/min (102 %). POH p. 2-9 (relu sur la
// page rendue) : MAP de la puissance maxi continue par altitude-pression et température ; décollage : + 2,8 inHg ; cases
// « pleins gaz » au-delà. Banc du moteur seul (R44Systems.drive, moteur tenu à 102 %, régulateur sans effet). Tolérance
// MAP : ±0,4 inHg (lecture de la plaque ±0,05, interpolation entre colonnes de 10 °C ~0,1, marge de modèle : la loi
// puissance / MAP du jeu n'est pas relue, D3). Tolérance puissance : ±5 ch.
const POINTS = [];
for (const altitudeFt of [0, 4000, 8000]) for (const oatC of [-10, 15, 30]) POINTS.push({ altitudeFt, oatC });

test('MAP du jeu à 205 ch = plaque p. 2-9 ±0,4 inHg, à 0, 4 000, 8 000 ft et -10, +15, +30 °C (POH p. 1-5, p. 2-9, relus)', () => {
    for (const c of POINTS) {
        const r = engineFor('hp', 205, c), plate = plateMap(c.altitudeFt, c.oatC);
        assert.equal(r.full, false, `205 ch atteints avant les pleins gaz à ${c.altitudeFt} ft, ${c.oatC} °C`);
        within(r.map, plate - 0.4, plate + 0.4, `MAP à 205 ch, ${c.altitudeFt} ft, ${c.oatC} °C (plaque ${plate.toFixed(2)})`);
    }
});

test('MAP du jeu à 205 ch = plaque p. 2-9 ±0,4 inHg dans chacune des 44 cases chiffrées (relu)', () => {
    MAP_PLATE.hp.forEach((altitudeFt, i) => MAP_PLATE.oat.forEach((oatC, j) => {
        const plate = MAP_PLATE.cells[i][j];
        if (plate === null) return;
        const r = engineFor('hp', 205, { altitudeFt, oatC });
        assert.equal(r.full, false, `${altitudeFt} ft, ${oatC} °C : 205 ch atteints`);
        within(r.map, plate - 0.4, plate + 0.4, `MAP à 205 ch, ${altitudeFt} ft, ${oatC} °C (plaque ${plate})`);
    }));
});

test('MAP du jeu à 245 ch = plaque p. 2-9 + 2,8 inHg ±0,4 à 0 et 4 000 ft ; à 8 000 ft, MAP de décollage au-delà de la pression ambiante : pleins gaz avant 245 ch (relu, atmosphère type)', () => {
    for (const c of POINTS) {
        const plate = plateMap(c.altitudeFt, c.oatC, { takeoff: true });
        const r = engineFor('hp', 245, c);
        if (c.altitudeFt < 8000) {
            assert.equal(r.full, false, `245 ch atteints à ${c.altitudeFt} ft, ${c.oatC} °C`);
            within(r.map, plate - 0.4, plate + 0.4, `MAP à 245 ch, ${c.altitudeFt} ft, ${c.oatC} °C (plaque + 2,8 : ${plate.toFixed(2)})`);
        } else {
            // (moteur atmosphérique : la MAP ne dépasse pas la pression ambiante, 22,2 inHg à 8 000 ft)
            assert.ok(plate > ambient(c.altitudeFt), `plaque + 2,8 = ${plate.toFixed(2)} inHg, ambiante ${ambient(c.altitudeFt).toFixed(2)}`);
            assert.equal(r.full, true, `pleins gaz avant 245 ch à 8 000 ft, ${c.oatC} °C : ${r.hp.toFixed(1)} ch`);
            assert.ok(r.map < ambient(c.altitudeFt), 'MAP pleins gaz sous la pression ambiante');
        }
    }
});

test('niveau de la mer, 15 °C : 245 ch ±5 à la MAP de décollage, 205 ch ±5 à la MAP continue (POH p. 1-5, p. 2-9, relus)', () => {
    const c = { altitudeFt: 0, oatC: 15 };
    const takeoff = engineFor('map', plateMap(0, 15, { takeoff: true }), c), mcp = engineFor('map', plateMap(0, 15), c);
    assert.ok(!takeoff.full && !mcp.full && !takeoff.slip && !mcp.slip);
    within(takeoff.hp, 240, 250, `puissance à ${takeoff.map.toFixed(2)} inHg (ch)`);
    within(mcp.hp, 200, 210, `puissance à ${mcp.map.toFixed(2)} inHg (ch)`);
    within(takeoff.enginePercent, 101.5, 102.5, 'régime moteur (%)');
});

test('pleins gaz avant la MAP continue dans les cases « pleins gaz » de la plaque p. 2-9 (10 000 ft +10 °C, 12 000 ft -30 °C), pas à 10 000 ft 0 °C ni 8 000 ft 0 °C (relu ; perte d\'admission déduite)', () => {
    for (const [altitudeFt, oatC] of [[10000, 10], [12000, -30]]) {
        const r = engineAt({ altitudeFt, oatC, grip: 1 });
        assert.ok(r.hp < 205, `${altitudeFt} ft, ${oatC} °C : pleins gaz ${r.hp.toFixed(1)} ch (< 205)`);
    }
    for (const [altitudeFt, oatC] of [[10000, 0], [8000, 0]]) {
        const r = engineAt({ altitudeFt, oatC, grip: 1 });
        assert.ok(r.hp >= 205, `${altitudeFt} ft, ${oatC} °C : pleins gaz ${r.hp.toFixed(1)} ch (≥ 205 : plaque ${plateMap(altitudeFt, oatC)} inHg)`);
    }
});

// --- Critère du jeu (pas du POH) : tests/e2e/vol.spec.js fait décoller le R44 à collectif 0,6 sur chaque carte (Campagne,
// Provence : LFMA ~370 ft) ; le stationnaire dans l'effet de sol (2 ft de patins) à la masse du jeu doit s'y tenir
// sous 0,6 de collectif, à 0 et 1 000 ft (docs/lot-14-r44.md, D24)
test('stationnaire du jeu : 930 kg, 2 ft de patins, tenu sous 0,6 de collectif à 0 et 1 000 ft (décollage de vol.spec.js)', () => {
    for (const groundFt of [0, 1000]) {
        const h = hoverAt(930, groundFt, 2);
        assert.ok(h.ok, `stationnaire tenu à ${groundFt} ft : ${JSON.stringify(h)}`);
        assert.ok(h.coll < 0.6, `collectif ${h.coll.toFixed(3)} à ${groundFt} ft`);
    }
});

// --- Panne moteur : lacet du nez à gauche (POH p. 3-1, relu : « nose left yaw » parmi les signes de la panne) -----------
// Le fuselage reçoit le couple transmis au rotor par le mât (lot 14, E1) : à la roue libre il tombe d'un coup, la poussée
// de l'anticouple tourne le nez à gauche aussitôt. 930 kg, 3 000 ft, stationnaire et 60 KIAS, commandes figées à leur
// position d'équilibre et aide coupée au moment de la panne, collectif tenu. Seuil : plus de 4° en 1 s (déduit, non relu :
// couple de stationnaire ~2 500 N·m sur l'inertie de lacet du jeu, 1 500 kg·m² non relue, amortissement compris :
// ~10° en 0,5 s) ; sans panne, moins de 0,5° en 1 s. Avant l'étape (couple aérodynamique au fuselage) : +0,1 et +0,2°.
for (const kt of [0, 60]) {
    test(`panne moteur ${kt ? 'à 60 KIAS' : 'en stationnaire'}, commandes figées : nez à gauche de plus de 4° en 1 s, sans panne moins de 0,5° (POH p. 3-1, relu ; seuil déduit, non relu)`, () => {
        const fail = yawAfterFailure({ kt, fail: true, times: [1] }), still = yawAfterFailure({ kt, fail: false, times: [1] });
        assert.ok(fail[1] > 4, `cap pris en 1 s : ${fail[1].toFixed(1)}° (+ = à gauche)`);
        assert.ok(Math.abs(still[1]) < 0.5, `sans panne : ${still[1].toFixed(2)}°`);
    });
}
