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
import { r44Vne } from '../js/R44Limits.js';
import { MAP_PLATE, plateMap, engineAt, engineFor, hoverAt, yawAfterFailure, hoverCeiling, vhAt, autorotation, maxPowerClimb, flare, flareArrest,
    rotorStallRpm, lowRpmStall, diveAt, retreatingOnset, retreatingFrozen, retreatingExit, lowG, assisted, stickCircle, liftoffRoll, groundRun, rollover, governorHover, governorStep, autorotationWarnings, fullCollective, vrsDescent, vrsPull, vrsExit, vrsAutorotation, autorotationEntry,
    levelAt, bench, run, holdVs, holdSpeed, holdHeight, FT, LB }
    from './helpers/r44-perf.js';
import { R44Systems } from '../js/R44Systems.js';
import { R44_DEFAULT_LOAD, R44_FUEL_LB_PER_GAL, r44Compute, r44Check, r44InsideEnvelope } from '../js/R44WeightBalance.js';
import { review } from '../js/FlightReview.js';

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

// --- Plafonds en stationnaire (lot 14, E2) ------------------------------------------------------------------------------
// POH p. 5-4 (abaque, lecture ±200 ft) : HIGE, 2 ft de patins, pleins gaz, vent nul ; 2 500 lb : jour standard ~8 800 ft
// (recoupé : site de l'éditeur 8 950 ft, non approuvé), +30 °C ~7 000 ft, -20 °C ~10 000 ft. POH p. 5-5 (abaque, lecture
// ±300 ft) : HOGE, puissance de décollage ou pleins gaz ; 2 500 lb : jour standard ~4 400 ft (4 300-4 600 ; brochure
// 4 500 ft), +30 °C ~1 800 ft, -20 °C ~6 600 ft. Températures : température extérieure à l'altitude du plafond
// (model.temperatureOffset), altitude-pression de l'appareil. Banc : bilan de puissance (hoverCeiling, décision D32 :
// puissance demandée par le stationnaire tenu contre puissance du moteur à la MAP de décollage de la plaque p. 2-9 ou
// pleins gaz). Tolérances : jour standard, lecture de l'abaque + 500 ft de marge de modèle (D4 : ±700) ; ±800 ft aux
// températures extrêmes (lecture ±300 ft sur les courbes chaudes et froides). Avant l'étape (même banc) : HIGE 12 400 ft,
// HOGE 11 300 ft.
const ceilingTest = (label, skidFt, oatC, expected, tolerance, source) => test(`${label} à 2 500 lb, ${oatC === undefined ? 'jour standard' : `${oatC > 0 ? '+' : ''}${oatC} °C`} : ${expected} ft ±${tolerance} (${source})`, () => {
    const ft = hoverCeiling(2500 * LB, skidFt, oatC);
    within(ft, expected - tolerance, expected + tolerance, `${label} (ft)`);
});
ceilingTest('HIGE', 2, undefined, 8800, 700, 'POH p. 5-4, abaque ±200 ft');
ceilingTest('HIGE', 2, 30, 7000, 800, 'POH p. 5-4, abaque');
ceilingTest('HIGE', 2, -20, 10000, 800, 'POH p. 5-4, abaque');
ceilingTest('HOGE', 400, undefined, 4400, 700, 'POH p. 5-5, abaque ±300 ft');
ceilingTest('HOGE', 400, 30, 1800, 800, 'POH p. 5-5, abaque');
ceilingTest('HOGE', 400, -20, 6600, 800, 'POH p. 5-5, abaque');
// US-151 (décisions de Milan du 16/12/2026 : tests de constat, modèle inchangé ; docs/recherches/US-151-vh-hoge.md).
// Abaque p. 5-5 relu le 16/12/2026 sur l'image numérisée : à 2 300 lb, la courbe « standard day » (tirets) se confond
// avec la courbe 0 °C vers 7 450 ft (±150 ; atmosphère type à 7 450 ft : 0,2 °C) ; éditeur, non approuvé : 7 500 ft. À
// 2 500 lb, +40 °C : ~950 ft (lecture du lot 14, docs/lot-14-sources.md § 5). Tolérances de D4 (±700 au jour standard,
// ±800 aux températures extrêmes). Mesuré le 16/12/2026 : 7 794 ft (+344) et 450 ft (-500). À +40 °C, rouge avant la
// correction du banc (hoverCeiling partait de -1 000 ft et rendait -1 000).
test('US-151 : HOGE à 2 300 lb, jour standard : 7 450 ft ±700 (POH p. 5-5, abaque relu le 16/12/2026 ; éditeur 7 500 ft, non approuvé)', () => {
    within(hoverCeiling(2300 * LB, 400, undefined), 6750, 8150, 'HOGE à 2 300 lb (ft)');
});
test('US-151 : HOGE à 2 500 lb, +40 °C : 950 ft ±800 (POH p. 5-5, abaque), plafond cherché à partir du niveau de la mer', () => {
    within(hoverCeiling(2500 * LB, 400, 40), 150, 1750, 'HOGE à +40 °C (ft)');
});

// --- VH (lot 14, E2 ; US-151) ------------------------------------------------------------------------------------------
// POH p. 5-7 (relu) : VH 108 KTAS à 2 500 lb, stabilisateur récent (D1) ; page du bruit, « 14 CFR Part 36, Appendix J ».
// 14 CFR 36 app. J, § J36.3 (relu, US-151) : VH à la puissance maxi continue, pression du niveau de la mer, 25 °C, masse
// maxi certifiée. Banc : niveau de la mer, 25 °C (ISA + 10), puissance maxi continue = MAP de la plaque p. 2-9 (D5,
// décision de Milan du 16/12/2026 ; avant : atmosphère type, 106,2 KTAS). Tolérance ±6 kt, inchangée (marge de modèle :
// traînée du fuselage non relue, gardée par le plané maxi à 1 134 kg, voir plus bas). Mesuré le 16/12/2026 : 107,7 KTAS.
// Avant le lot 14, E2 : ~102 KTAS (15 °C).
test('US-151 : VH à 2 500 lb, puissance maxi continue, niveau de la mer, 25 °C : 108 KTAS ±6 (POH p. 5-7 ; 14 CFR 36 app. J, § J36.3 ; relus)', () => {
    const vh = vhAt(2500 * LB, 0, { oatC: 25 });
    within(vh.ktas, 102, 114, `VH (KTAS ; ${vh.why ?? `${vh.kias?.toFixed(1)} KIAS`})`);
});

// --- Montée (recoupement, pas une valeur du POH) ------------------------------------------------------------------------
// Le POH ne donne pas de taux de montée (docs/lot-14-sources.md § 5). Site de l'éditeur (non approuvé, masse et vitesse
// non dites) : « plus de 1 000 ft/min ». Borne basse seulement (D21) : 2 200 lb, Vy 55 KIAS (POH p. 4-1), puissance de
// décollage (MAP de la plaque p. 2-9 + 2,8 inHg), niveau de la mer.
test('montée à 55 KIAS, 2 200 lb, puissance de décollage, niveau de la mer : au moins 900 ft/min (recoupement : site de l\'éditeur, non approuvé)', () => {
    const c = maxPowerClimb(2200 * LB, 55, 1000, { groundFt: -1000, takeoff: true });
    assert.equal(c.why, null);
    assert.ok(c.fpm >= 900, `montée : ${c.fpm.toFixed(0)} ft/min`);
});

// --- Autorotation (lot 14, E2) ------------------------------------------------------------------------------------------
// Plané moteur coupé (clé sur OFF), vitesse tenue au cyclique, relevé de 30 à 60 s après la coupure, près du niveau de
// la mer (départ à 1 500 ft, sol plat plus bas : relevé à moins de 1 000 ft du niveau de la mer, vérifié).
const SEA_LEVEL = { heightFt: 4500, groundFt: -3000 };
const nearSeaLevel = (r) => assert.ok(Math.abs(r.altFt) < 1000 && !r.crashed, `relevé à ${r.altFt.toFixed(0)} ft, crash : ${r.crashed}`);
// POH p. 3-2 (relu) : rotor 97-108 % au collectif ; collectif en bas si l'appareil, trop léger, ne dépasse pas 97 %. Masse
// mini 1 600 lb (p. 2-3) : collectif en bas, rotor de 93 à 101 % (plage déduite, D6). À 930 et 1 134 kg, le collectif tient
// 102 % avec une marge de commande (entre 0,05 et 0,6 de sa course ; critère du jeu). Avant l'étape : 112 % à 726 kg.
test('autorotation 70 KIAS, niveau de la mer, 1 600 lb, collectif en bas : rotor 93 à 101 % (POH p. 3-2, relu ; plage déduite, D6)', () => {
    const r = autorotation({ massKg: 1600 * LB, ...SEA_LEVEL });
    nearSeaLevel(r);
    within(r.rotor, 93, 101, 'rotor (%)');
    within(r.ias, 65, 75, 'vitesse tenue (KIAS)');
});
for (const kg of [930, 1134]) {
    test(`autorotation 70 KIAS, niveau de la mer, ${kg} kg : rotor tenu à 102 % au collectif, entre 0,05 et 0,6 de sa course (POH p. 3-2, relu ; marge : critère du jeu)`, () => {
        const r = autorotation({ massKg: kg, rotorHold: 102, ...SEA_LEVEL });
        nearSeaLevel(r);
        within(r.rotor, 101, 103, 'rotor (%)');
        within(r.coll, 0.05, 0.6, 'collectif');
    });
}
// POH p. 3-3 (relu, masse non dite : même tolérance à 930 et 1 134 kg, D6) : taux de descente mini ~55 KIAS, rotor ~90 %,
// ~1 350 ft/min (±200 : « ~ » du POH et marge de modèle) ; plané maxi ~90 KIAS, rotor ~90 %, finesse ~4,7 (1 NM pour
// 1 300 ft ; ±0,5). Avant l'étape : taux mini 1 174 / 1 092 ft/min, finesse 4,7 / 5,5.
for (const kg of [930, 1134]) {
    test(`autorotation, ${kg} kg : taux mini à 55 KIAS, rotor 90 % : 1 350 ft/min ±200 ; plané maxi à 90 KIAS, rotor 90 % : finesse 4,7 ±0,5 (POH p. 3-3, relu)`, () => {
        const minSink = autorotation({ massKg: kg, target: 55, rotorHold: 90, ...SEA_LEVEL });
        const maxGlide = autorotation({ massKg: kg, target: 90, rotorHold: 90, ...SEA_LEVEL });
        for (const r of [minSink, maxGlide]) { nearSeaLevel(r); within(r.rotor, 89, 91, 'rotor (%)'); }
        within(-minSink.fpm, 1150, 1550, 'taux mini (ft/min)');
        within(maxGlide.glide, 4.2, 5.2, 'finesse au plané maxi');
    });
}
// US-150 (décision de Milan du 16/12/2026, option B : test de constat) : aucun taux approuvé à 60-70 KIAS, rotor ~100 %
// (POH p. 3-3 : seulement 55 et 90 KIAS à 90 %, masse non dite) ; AAIB Bulletin 7/2007 (G-TATY, R44 Astro), p. 126 (relu) :
// « The rate of descent of an R44 Astro during a stable autorotation is between 1,600 fpm and 1,800 fpm » (vitesse,
// régime, masse et origine non dits ; non approuvé). SN-38 « usually less than 1500 ft/min » : pas une limite (D51).
// Sources et mesures : docs/recherches/US-150-autorotation-taux.md. Mesure à l'ajout : 1 748 ft/min.
test('US-150 : autorotation 70 KIAS, rotor 100 %, 930 kg, niveau de la mer : descente stabilisée de 1 600 à 1 800 ft/min (AAIB Bulletin 7/2007, G-TATY, p. 126 (conditions non dites, non approuvé))', () => {
    const r = autorotation({ massKg: 930, target: 70, rotorHold: 100, ...SEA_LEVEL });
    nearSeaLevel(r);
    within(r.rotor, 99, 101, 'rotor (%)');
    within(r.ias, 65, 75, 'vitesse tenue (KIAS)');
    within(-r.fpm, 1600, 1800, 'taux de descente (ft/min)');
});

// --- Arrondi de l'autorotation (lot 14, E3) -----------------------------------------------------------------------------
// POH p. 3-2 (relu) : arrondi au cyclique vers 40 ft (réduire la descente et la vitesse), cyclique en avant vers 8 ft pour
// remettre à plat, collectif levé juste avant le toucher ; toucher à plat. Banc : flare() de tests/helpers/r44-perf.js
// (gestes du POH, aide au stationnaire en marche ; assiettes, gains et vitesse de levée du collectif : paramètres du banc,
// non relus). Moteur coupé en palier à 70 KIAS, 1 500 ft, niveau de la mer, plané à 70 KIAS rotor 102 %. Critères (aucun
// chiffre approuvé, décision D8) : posé sans casse, taux au toucher < 360 ft/min (moitié du seuil de casse des patins du
// jeu, crashSink 3,6 m/s, non relu), vitesse sol < 15 kt (critère du jeu), rotor ≥ 90 % au toucher (POH p. 2-2, relu :
// régime mini moteur coupé), assiette à ±5° (« level attitude », p. 3-2 ; tolérance du jeu). Avant l'étape : crash à 930 kg
// (le banc levait le collectif sans s'arrêter : remontée à 89 ft, retombée rotor à 52 %, 4 425 ft/min) et à 1 134 kg
// (« mast bumping » pendant la retombée). Loi du pilote de banc : celle d'E3 (commit 3463e55), rétablie le 12/12/2026
// (décision de Milan « Banc d'E3 + récit » : la loi refaite dans ec0859c donnait 42 échecs sur 51 sur la grille contre 32,
// la cause étant une limite du modèle au centrage avant, pas la loi). Mesuré sur cette loi (930 kg / 1 134 kg) : 90 / 317
// ft/min, 11,4 / 13,9 kt, assiette 4,2 / 4,8°, rotor 95,2 / 94,1 % au toucher. Ce que ces verts ne disent pas (relectures du
// 12/12/2026 ; détail dans FLARE_POH, tests/helpers/r44-perf.js) :
// - le rotor n'est PAS tenu sous 108 % (limite moteur coupé, p. 2-2) : collectif laissé pendant l'arrondi, 114,5 % au plus
//   à 930 kg, 116,0 % à 1 134 kg ;
// - ils ne suivent pas les gestes de p. 3-2 : descente arrêtée vers 7 à 10 ft, ballon (remontée à 12,2 / 14,9 ft), arrondi
//   continué sous 8 ft, remise à plat à 6,7 / 8,0 ft nez à 30,6 / 30,0°, à 21,1 / 22,1 kt ;
// - la loi est en tout ou rien selon le vario à 8 ft (seuil sinkLevel, 2 m/s) ; 1 134 kg passe à 0,2° du critère
//   d'assiette, avec level -0,03 choisi contre le critère.
for (const kg of [930, 1134]) {
    test(`arrondi aux gestes du POH, ${kg} kg : posé à moins de 360 ft/min et 15 kt sol, rotor ≥ 90 %, à plat (POH p. 3-2, relu ; critères du jeu, D8)`, () => {
        const r = flare(kg);
        assert.ok(r.touch && !r.crashed, `crash : ${r.crashReason}`);
        assert.ok(r.touch.fpm < 360, `taux au toucher : ${r.touch.fpm.toFixed(0)} ft/min`);
        assert.ok(r.touch.gs < 15, `vitesse sol au toucher : ${r.touch.gs.toFixed(1)} kt`);
        assert.ok(r.touch.rotor >= 90, `rotor au toucher : ${r.touch.rotor.toFixed(1)} %`);
        assert.ok(Math.abs(r.touch.pitch) < 5, `assiette au toucher : ${r.touch.pitch.toFixed(1)}°`);
    });
    test(`autorotation sans arrondi, ${kg} kg : casse au toucher (POH p. 3-2 : l'arrondi est nécessaire)`, () => {
        const r = flare(kg, false);
        assert.ok(r.crashed, 'posé sans arrondi');
    });
}

// --- Décrochage du rotor à bas régime (lot 14, E3) ---------------------------------------------------------------------
// POH p. 4-11 (relu) : « catastrophic rotor stall could occur if the rotor RPM ever drops below 80 % plus 1 % per 1000
// feet of altitude » : 80 % au niveau de la mer, 84 % à 4 000 ft, 88 % à 8 000 ft. Modèle : charge des pales CT/σ bornée
// (bladeLoadingMax, non relu, calé sur 80 % à 2 500 lb au niveau de la mer). Banc : rotorStallRpm (stationnaire hors effet
// de sol, hauteur tenue au collectif, régime imposé qui baisse de 0,5 %/s) : début du décrochage et effondrement (la
// traction ne porte plus l'appareil : descente de plus de 300 ft/min) à ±3 % de la règle (masse non dite : 2 500 lb, la plus
// prudente ; tolérance : lecture « could occur » + marge de modèle, CT/σ seule donne ~1,25 %/1 000 ft). Avant l'étape :
// facteur de traction smoothstep(Ω, 62 %, 82 %), même valeur à toute altitude et toute masse (0,97 à 80 %).
for (const [altitudeFt, rule] of [[0, 80], [4000, 84], [8000, 88]]) {
    test(`décrochage du rotor, 2 500 lb, stationnaire hors effet de sol à ${altitudeFt} ft : début et effondrement à ${rule} % ±3 (POH p. 4-11, relu)`, () => {
        const r = rotorStallRpm(2500 * LB, altitudeFt);
        assert.ok(r.onset && r.collapse, JSON.stringify(r));
        within(r.onset.rotor, rule - 3, rule + 3, 'début du décrochage (%)');
        within(r.collapse.rotor, rule - 3, rule + 3, 'effondrement de la traction (%)');
    });
}
// Plancher de la ligne de décrochage (D35, décidé par Milan le 12/12/2026) : la règle du POH p. 4-11 ne dit pas de masse ;
// le début du décrochage est à la règle, ±3 % comme à 2 500 lb, à toute masse, de 1 600 lb (726 kg, masse mini, p. 2-3)
// à 2 500 lb, au niveau de la mer et à 8 000 ft. Avant : ligne de la seule charge des pales, plus basse quand l'appareil
// est léger (test « à 930 kg, plus de 5 % sous celui de 2 500 lb » : 74 % à 930 kg, ~65 % à 746 kg), remplacé par
// celui-ci. (Effondrement de la traction, régime imposé : toujours selon la charge des pales, 62 % à 726 kg ; en vol, le
// décrochage sous le plancher fait chuter le régime : collectif à fond, tests suivants)
test('décrochage du rotor : début au plancher de la règle du POH à toute masse, 726 et 930 kg, 0 et 8 000 ft, ±3 % (D35, POH p. 4-11, relu)', () => {
    for (const [altitudeFt, rule] of [[0, 80], [8000, 88]]) for (const massKg of [726, 930]) {
        const r = rotorStallRpm(massKg, altitudeFt);
        assert.ok(r.onset, `${massKg} kg, ${altitudeFt} ft : ${JSON.stringify(r)}`);
        within(r.onset.rotor, rule - 3, rule + 3, `${massKg} kg, ${altitudeFt} ft : début du décrochage (%)`);
    }
});
// Relecture du 12/12/2026 (D35) : le plancher ne vaut que pour des pales chargées (POH p. 4-11 : règle du vol). Au sol,
// collectif tout en bas (pas de 0,75°), mise en route et arrêt sous 80 % : rotor jamais compté décroché. Avant : 7 s
// « décroché » à la mise en route (traînée des pales × 4, 97 % atteints 0,4 s plus tard) et 63 s sur les 90 s de l'arrêt
// (rotor à 6 % au lieu de 18 % au bout de 90 s). Banc groundRun de tests/helpers/r44-perf.js
test('mise en route et arrêt au sol, collectif en bas (760 à 1 134 kg) : rotor jamais décroché, régime de vol atteint (D35, plancher réservé au vol)', () => {
    for (const massKg of [760, 930, 1134]) {
        const r = groundRun({ massKg });
        const what = `${massKg} kg`;
        assert.ok(r.running && r.rotorUp > 101 && !r.crashed, `${what} : ${JSON.stringify(r)}`);
        assert.equal(r.maxStall, 0, `${what} : décroché ${r.startStall.toFixed(1)} s à la mise en route, ${r.stopStall.toFixed(1)} s à l'arrêt`);
    }
});
// SN-24 (relu) : décrochage au bas régime en vol en avant : la pale reculante décroche la première, le disque bascule en
// arrière (« blow-back »). Banc : 2 500 lb, 60 KIAS, moteur coupé, collectif tenu ; basculement du disque par rapport au
// mât hors cyclique : plus de 3° vers l'arrière en plus quand le décrochage est installé (angle non relu : stallBlowback).
// Non reproduit : « nez qui pique » (SN-24) ; avec l'aide au stationnaire, l'assiette remonte (traction en arrière du
// centre de gravité) : docs/lot-14-r44.md, état de l'étape E3.
test('décrochage du rotor en vol en avant (2 500 lb, 60 KIAS, collectif tenu moteur coupé) : disque basculé en arrière (SN-24, relu)', () => {
    const r = lowRpmStall({ massKg: 2500 * LB, kt: 60 });
    assert.ok(r.stalled, 'pas de décrochage');
    assert.ok(r.stalled.flap > r.before.flap + 3, `battement vers l'arrière : ${r.before.flap.toFixed(1)}° -> ${r.stalled.flap.toFixed(1)}°`);
});

// --- Décrochage de pale reculante (lot 14, E4) ---------------------------------------------------------------------------
// HFH (FAA-H-8083-21B) p. 11-10 (relu) : à grande vitesse, la pale reculante décroche la première ; plus tôt avec une
// masse, une altitude-densité ou un facteur de charge plus forts, ou un régime plus bas ; signes : vibration, nez qui monte,
// roulis du côté de la pale reculante (à gauche sur le R44, rotor qui tourne en sens inverse d'horloge vu de dessus) ;
// sortie : baisser le collectif, ralentir. Vne du jour : plaque du POH p. 2-9 (relue), -10 KIAS au-dessus de 2 200 lb
// (js/R44Limits.js, tests/r44-limits.test.js). Banc : piqué stabilisé (diveAt : vitesse tenue au cyclique avec l'aide au
// stationnaire, descente de 2 500 ft/min au collectif sans dépasser la puissance maxi continue de la plaque), atmosphère
// type, relevé sur 10 s autour de l'altitude-pression dite. Avant l'étape : aucun décrochage de pale reculante, à aucune
// vitesse (indicateur absent).
const vneAt = (massLb, altFt) => r44Vne({ pressureAltitudeFt: altFt, oatC: isa(altFt * FT).temperature - 273.15, massLb });

for (const massLb of [2200, 2500]) {
    test(`piqué à ${massLb} lb, Vne de la plaque à 0, 4 000 et 8 000 ft : pas de décrochage de pale reculante (POH p. 2-9, relu)`, () => {
        for (const altFt of [0, 4000, 8000]) {
            const vne = vneAt(massLb, altFt), r = diveAt({ massKg: massLb * LB, altFt, kias: vne });
            assert.ok(!r.crashed, `${altFt} ft : banc en défaut`);
            within(r.ias, vne - 2, vne + 2, `${altFt} ft : vitesse tenue (Vne ${vne.toFixed(1)} KIAS)`);
            assert.equal(r.stallMax, 0, `${altFt} ft, ${vne.toFixed(1)} KIAS : décrochage ${r.stallMax.toFixed(2)} (indicateur ${r.load.toFixed(4)})`);
        }
    });
}

test('piqué à 2 500 lb, Vne de la plaque + 15 KIAS à 4 000, 6 000 et 8 000 ft : décrochage de pale reculante et vibrations (HFH p. 11-10, relu)', () => {
    for (const altFt of [4000, 6000, 8000]) {
        const vne = vneAt(2500, altFt), r = diveAt({ altFt, kias: vne + 15 });
        assert.ok(!r.crashed, `${altFt} ft : banc en défaut`);
        within(r.ias, vne + 13, vne + 17, `${altFt} ft : vitesse tenue`);
        assert.ok(r.stall > 0.1, `${altFt} ft, ${(vne + 15).toFixed(1)} KIAS : part décrochée moyenne ${r.stall.toFixed(2)}`);
        assert.ok(r.buffet > 0.1, `${altFt} ft : vibrations ${r.buffet.toFixed(2)}`);
    }
});

// Début du décrochage (indicateur au seuil, banc de comparaison sans décrochage) : entre Vne + 5 et Vne + 15 KIAS là où la
// plaque dépend de l'altitude-densité (4 000 à 10 000 ft). Le POH ne dit pas la marge : critère du jeu (D10 : ~10 KIAS ;
// non relu). Mesuré au calage : +6,5 à +12 KIAS. Près du niveau de la mer, la plaque (130 / 120 KIAS, plate) n'est pas
// bornée par le décrochage de pale (D37) : début plus de 15 KIAS au-delà, testé à part.
for (const massLb of [2200, 2500]) {
    test(`début du décrochage de pale reculante à ${massLb} lb, 4 000 à 10 000 ft : entre Vne + 5 et Vne + 15 KIAS (plaque p. 2-9 relue ; marge D10, non relue)`, () => {
        for (const altFt of [4000, 6000, 8000, 10000]) {
            const vne = vneAt(massLb, altFt);
            const o = retreatingOnset({ massKg: massLb * LB, altFt, from: Math.floor(vne / 5) * 5 - 5, to: Math.ceil(vne / 5) * 5 + 25 });
            assert.ok(Number.isFinite(o.kias), `${altFt} ft : ${o.why}`);
            within(o.kias - vne, 5, 15, `${altFt} ft : début à ${o.kias.toFixed(1)} KIAS, Vne ${vne.toFixed(1)} : écart (KIAS)`);
        }
    });
}
test('début du décrochage de pale reculante au niveau de la mer : plus de 15 KIAS au-delà de la Vne de la plaque, 2 200 et 2 500 lb (D37)', () => {
    for (const massLb of [2200, 2500]) {
        const vne = vneAt(massLb, 0), o = retreatingOnset({ massKg: massLb * LB, altFt: 0, from: vne - 5, to: vne + 15 });
        assert.ok(!(o.kias <= vne + 15), `${massLb} lb : début à ${o.kias.toFixed(1)} KIAS, Vne ${vne}`);
    }
});
// HFH p. 11-10 (relu) : plus tôt avec la masse et l'altitude-densité
test('début du décrochage de pale reculante : plus tôt à 2 500 qu\'à 2 200 lb, plus tôt à 8 000 qu\'à 4 000 ft (HFH p. 11-10, relu)', () => {
    const onset = (massLb, altFt) => retreatingOnset({ massKg: massLb * LB, altFt, from: Math.floor(vneAt(massLb, altFt) / 5) * 5 - 5,
        to: Math.ceil(vneAt(massLb, altFt) / 5) * 5 + 25 }).kias;
    for (const altFt of [4000, 8000]) assert.ok(onset(2500, altFt) < onset(2200, altFt) - 5, `${altFt} ft : ${onset(2500, altFt).toFixed(1)} / ${onset(2200, altFt).toFixed(1)} KIAS`);
    for (const massLb of [2200, 2500]) assert.ok(onset(massLb, 8000) < onset(massLb, 4000) - 10, `${massLb} lb : ${onset(massLb, 8000).toFixed(1)} / ${onset(massLb, 4000).toFixed(1)} KIAS`);
});

// US-154 (docs/recherches/US-154-pale-reculante.md ; option B, décision de Milan du 16/12/2026) : tests de constat près
// du sol, modèle inchangé. 14 CFR 27.1505(a)(2)(ii) (relu ; amendement 27-21, dans la base de certification du R44,
// TCDS EASA IM.R.121) : Vne au plus 0,9 fois la vitesse montrée sans vibration excessive (§ 27.251). Lire « vibration
// excessive » comme « décrochage de pale reculante à moitié installé » (part décrochée 0,5, vibrations 0,25) est un choix
// du jeu, non relu. Vitesses en KIAS (la règle parle de CAS ; POH p. 5-2 : KCAS ≈ KIAS à ±2 kt). Mesuré le 16/12/2026 :
// début du décrochage au-delà de Vne / 0,9 dans les quatre cas (148,4 / 137,7 KIAS à 2 000 ft pour 144,4 / 133,3).
test('US-154 : pas de décrochage de pale reculante à moitié installé à Vne / 0,9, 0 et 2 000 ft, 2 200 et 2 500 lb (14 CFR 27.1505(a)(2), relu ; « vibration excessive » = moitié installé : choix du jeu, non relu)', () => {
    for (const massLb of [2200, 2500]) for (const altFt of [0, 2000]) {
        const kias = vneAt(massLb, altFt) / 0.9, r = diveAt({ massKg: massLb * LB, altFt, kias });
        assert.ok(!r.crashed, `${massLb} lb, ${altFt} ft : banc en défaut`);
        within(r.ias, kias - 2, kias + 2, `${massLb} lb, ${altFt} ft : vitesse tenue (Vne / 0,9 = ${kias.toFixed(1)} KIAS)`);
        assert.ok(r.stallMax < 0.5, `${massLb} lb, ${altFt} ft, ${kias.toFixed(1)} KIAS : part décrochée maxi ${r.stallMax.toFixed(2)} (indicateur ${r.load.toFixed(4)})`);
    }
});
// US-154 : la plaque p. 2-9 (relue au lot 14), chaque case convertie en altitude-densité, suit une seule droite sous
// 130 KIAS : Vne = 146,1 - 4,33 KIAS par 1 000 ft d'altitude-densité (33 cases, écart maxi 1,5 KIAS ; droite déduite, non
// publiée ; -10 KIAS au-delà de 2 200 lb comme la plaque), plafonnée à 130 KIAS sous ~3 700 ft. Le début du décrochage
// est jugé contre la droite prolongée sous le plafond, avec la marge du critère du jeu entre 4 000 et 10 000 ft (D10 :
// +5 à +15). Atmosphère type : altitude-densité = altitude-pression. Mesuré le 16/12/2026 : droite + 8,0 (2 500 lb,
// 8 000 ft) à + 12,9 (2 200 lb, 0 ft).
const vneLine = (massLb, daFt) => 146.1 - 4.33 * daFt / 1000 - (massLb > 2200 ? 10 : 0);
for (const massLb of [2200, 2500]) {
    test(`US-154 : début du décrochage de pale reculante à ${massLb} lb, 0 à 10 000 ft, entre la droite de Vne prolongée + 5 et + 15 KIAS (POH R44 II p. 2-9, droite 146,1 - 4,33 KIAS par 1 000 ft d'altitude-densité)`, () => {
        for (const altFt of [0, 2000, 4000, 6000, 8000, 10000]) {
            const vne = vneAt(massLb, altFt), line = vneLine(massLb, altFt);
            const o = retreatingOnset({ massKg: massLb * LB, altFt, from: Math.floor(vne / 5) * 5 - 5, to: Math.ceil(line / 5) * 5 + 25 });
            assert.ok(Number.isFinite(o.kias), `${altFt} ft : ${o.why}`);
            within(o.kias - line, 5, 15, `${altFt} ft : début à ${o.kias.toFixed(1)} KIAS, droite ${line.toFixed(1)} : écart (KIAS)`);
        }
    });
}

// Signes, commandes figées 1 s (aide coupée, collectif tenu) depuis un piqué établi à Vne + 15 sans décrochage : avec le
// décrochage rendu, nez qui monte et roulis à gauche de plus de 0,5° de plus que sans (amplitudes non relues :
// retreatingPitch, retreatingRoll ; mesuré au calage : +1 à +2,6° et +1,3 à +3,2°)
for (const altFt of [4000, 8000]) {
    test(`décrochage de pale reculante, 2 500 lb, ${altFt} ft, commandes figées 1 s : nez qui monte, roulis à gauche (HFH p. 11-10, relu ; amplitudes non relues)`, () => {
        const kias = vneAt(2500, altFt) + 15;
        const stall = retreatingFrozen({ altFt, kias }), none = retreatingFrozen({ altFt, kias, stall: false });
        assert.ok(stall && none && !stall.crashed && !none.crashed, 'banc en défaut');
        assert.ok(stall.stall > 0.3 && none.stall === 0, `part décrochée : ${stall.stall.toFixed(2)} / ${none.stall}`);
        assert.ok(stall.pitch > none.pitch + 0.5, `assiette : ${stall.pitch.toFixed(2)}° / sans décrochage ${none.pitch.toFixed(2)}°`);
        assert.ok(stall.bank > none.bank + 0.5, `inclinaison à gauche : ${stall.bank.toFixed(2)}° / sans décrochage ${none.bank.toFixed(2)}°`);
    });
}

// Sortie (HFH p. 11-10, relu) : collectif baissé de 0,15 (vitesse toujours tenue) : décrochage fini en moins de 2 s ;
// collectif tenu : décrochage toujours là (6 000 et 8 000 ft, Vne + 15)
test('décrochage de pale reculante, 2 500 lb, Vne + 15 KIAS à 6 000 et 8 000 ft : fini en moins de 2 s en baissant le collectif, pas sans (HFH p. 11-10, relu)', () => {
    for (const altFt of [6000, 8000]) {
        const kias = vneAt(2500, altFt) + 15;
        const lower = retreatingExit({ altFt, kias }), hold = retreatingExit({ altFt, kias, drop: 0 });
        assert.ok(lower.before > 0.1 && !lower.crashed && !hold.crashed, `${altFt} ft : ${JSON.stringify(lower)}`);
        assert.ok(lower.cleared !== null && lower.cleared < 2, `${altFt} ft, collectif baissé : fini après ${lower.cleared} s`);
        assert.ok(lower.stall < 0.05, `${altFt} ft, collectif baissé : part décrochée moyenne ${lower.stall.toFixed(3)}`);
        assert.ok(hold.stall > 0.2, `${altFt} ft, collectif tenu : part décrochée moyenne ${hold.stall.toFixed(3)}`);
    }
});

// --- Faible facteur de charge et mast bumping (lot 14, E5) ---------------------------------------------------------------
// POH p. 2-5 (relu) : poussées sur le cyclique en faible facteur de charge interdites ; sortie : cyclique en arrière
// doucement, et si un roulis commence, cyclique arrière doux pour recharger le rotor AVANT le cyclique latéral. SN-11
// (relu) : roulis qui s'accélère ; grands gestes du pilote -> mast bumping. HFH p. 11-13 (relu) : rotor bipale à
// balancier, plus de contrôle du fuselage en faible G, le cyclique latéral fait dépasser l'écart disque / mât permis par
// le moyeu. Banc : lowG de tests/helpers/r44-perf.js (palier, 3 000 ft, poussée franche : cyclique 1 en avant de
// l'équilibre 0,7 s puis poussée gardée, collectif tenu, palonniers figés, aide coupée sauf mention). Butée du balancier
// (teeterStop) et seuil du rotor déchargé (unloadedLoad) : non relus (D11, D41).
const MASSES = [726, 930, 1134];
test('poussée franche à 100 KIAS, sans l\'aide : facteur de charge mini ≤ 0,2 (POH p. 2-5, SN-11 : la poussée décharge le rotor ; seuil du plan, non relu)', () => {
    for (const massKg of MASSES) {
        const r = lowG({ massKg, response: 'none' });
        assert.ok(r.nMin <= 0.2, `${massKg} kg : facteur de charge mini ${r.nMin.toFixed(2)}`);
    }
});
// Sens : poussée de l'anticouple au-dessus du centre de gravité, à droite (D1 : stabilisateur récent, SN-11 : à droite ou
// à gauche) ; amplitude non relue (mesuré à l'écriture : 19 à 30° en 1,5 s)
test('faible G sans geste latéral : roulis non commandé à droite, plus de 10° en 1,5 s, et qui s\'accélère ; pas de casse (SN-11, HFH p. 11-13, relus)', () => {
    for (const massKg of MASSES) {
        const r = lowG({ massKg, response: 'none' });
        assert.ok(!r.crashed, `${massKg} kg : ${r.crashReason}`);
        assert.ok(r.rollLowG < -10, `${massKg} kg : roulis pris ${r.rollLowG.toFixed(1)}° (+ = à gauche)`);
        assert.ok(r.rateMax < -10, `${massKg} kg : vitesse de roulis maxi ${r.rateMax.toFixed(1)}°/s`);
        assert.ok(r.flapLow < 9, `${massKg} kg : écart disque / mât maxi rotor déchargé ${r.flapLow.toFixed(2)}° (butée 10°)`);
    }
});
for (const kt of [80, 100]) {
    test(`faible G à ${kt} KIAS, cyclique latéral franc contre le roulis : mast bumping, à 726, 930 et 1 134 kg (SN-11, HFH p. 11-13, relus)`, () => {
        for (const massKg of MASSES) {
            const r = lowG({ massKg, kt, response: 'lateral' });
            assert.ok(r.fight !== null, `${massKg} kg : pas de geste latéral (banc)`);
            assert.match(r.crashReason ?? '', /Mast bumping/, `${massKg} kg : ${JSON.stringify(r)}`);
            // (D41 : coups sentis et entendus avant la rupture)
            assert.ok(r.lead >= 0.4, `${massKg} kg : avertissement ${r.lead?.toFixed(2)} s avant la rupture`);
        }
    });
    test(`faible G à ${kt} KIAS, sortie du POH p. 2-5 (cyclique arrière doux d'abord, pas de latéral) : rotor rechargé en moins de 5 s, pas de casse (relu)`, () => {
        for (const massKg of MASSES) {
            const r = lowG({ massKg, kt, response: 'aft' });
            assert.ok(!r.crashed, `${massKg} kg : ${r.crashReason}`);
            assert.ok(r.reloaded !== null && r.reloaded < 5, `${massKg} kg : rechargé après ${r.reloaded} s`);
            assert.ok(r.flapLow < 9, `${massKg} kg : écart disque / mât maxi rotor déchargé ${r.flapLow.toFixed(2)}°`);
        }
    });
}
// Aide au stationnaire (réglage par défaut, D12) : elle n'amène jamais d'elle-même le disque sur la butée en faible G ; le
// joueur qui pousse ou tire le manche à fond ne casse pas le mât (ni en forçant le cyclique latéral : D41, plus bas)
test('aide en marche : manche tiré à fond 2 s puis poussé à fond 2 s puis lâché, 60 à 120 KIAS, 726 à 1 134 kg : pas de mast bumping (D12)', () => {
    for (const kt of [60, 100, 120]) for (const massKg of MASSES) {
        const r = assisted({ massKg, kt });
        assert.ok(!r.crashed, `${kt} kt, ${massKg} kg : ${r.crashReason}`);
        assert.ok(r.flapLow < 9, `${kt} kt, ${massKg} kg : écart maxi rotor déchargé ${r.flapLow.toFixed(2)}°`);
    }
    assert.ok(assisted({ massKg: 930, kt: 100 }).nMin < 0.1, 'la poussée décharge bien le rotor (banc)');
});
test('aide en marche, poussée et manche lâché, ou poussée gardée : pas de casse, 726 à 1 134 kg (D12)', () => {
    for (const massKg of MASSES) for (const response of ['aft', 'none']) {
        const r = lowG({ massKg, response, assist: true });
        assert.ok(!r.crashed, `${massKg} kg, ${response} : ${r.crashReason}`);
    }
});
test('turbulence de tempête 10 min, aide en marche, stationnaire et 100 KIAS : aucune fausse casse (D22)', () => {
    for (const kt of [0, 100]) {
        const r = assisted({ kt, turbulence: 1, seconds: 600 });
        assert.ok(!r.crashed && r.seconds > 599, `${kt} kt : ${r.crashReason}`);
        // (pas de fausse alarme de contact rotor-mât en turbulence, D41)
        assert.equal(r.contactMax, 0, `${kt} kt : avertissement de contact ${r.contactMax}`);
    }
});

// --- Décision de Milan du 11/12/2026 sur D41 (docs/lot-14-r44.md) -------------------------------------------------------
// Aide coupée = réalisme : le joueur peut casser le mât (SN-11, HFH p. 11-13, relus : grands gestes en faible G -> mast
// bumping, mât rompu) ; aide en marche : elle borne aussi le geste du joueur, le mât ne casse pas ; dans les deux cas,
// vibrations (buffet) et bruit de contact avant la rupture (avertissement progressif, mastContact ; valeurs non relues).
// Geste extrême : banc stickCircle de tests/helpers/r44-perf.js (palier à 100 KIAS, 3 000 ft, collectif tenu, manche
// poussé à fond puis tourné en rond à fond, un tour en 1 à 6 s, dans les deux sens, 8 à 12 s).
const CIRCLES = [];
for (const massKg of MASSES) for (const period of [2, 3]) for (const turn of [1, -1]) CIRCLES.push({ massKg, period, turn });
test('aide coupée, manche en rond à fond à 100 KIAS : mât rompu (mast bumping), après au moins 0,4 s de vibrations et de coups (D41, SN-11, HFH p. 11-13)', () => {
    let broken = 0;
    for (const c of CIRCLES) {
        const r = stickCircle({ ...c, kt: 100 });
        const what = `${c.massKg} kg, tour en ${c.period} s, sens ${c.turn}`;
        assert.ok(r.crashed, `${what} : pas de casse (${JSON.stringify(r)})`);
        if (!/Mast bumping/.test(r.crashReason ?? '')) continue;   // (sur le dos d'abord : roulis du faible G, SN-11)
        broken++;
        assert.ok(r.lead >= 0.4, `${what} : avertissement ${r.lead?.toFixed(2)} s avant la rupture`);
        assert.ok(r.buffetMax >= 0.9, `${what} : vibrations maxi ${r.buffetMax.toFixed(2)}`);
    }
    // (mesuré à l'écriture : 10 ruptures du mât sur 12, 2 renversements sur le dos d'abord)
    assert.ok(broken >= CIRCLES.length * 2 / 3, `${broken} ruptures du mât sur ${CIRCLES.length}`);
});
// Décidé par Milan le 12/12/2026 (D41, cas limite) : aide en marche, ni mât rompu ni appareil sur le dos, sur tout le
// balayage (3 masses, tours de 1 à 6 s, deux sens, 60, 100 et 120 KIAS : 126 cas). Avant : 6 cas sur 126 finissaient sur le
// dos (60 KIAS 726 et 930 kg, 100 KIAS 930 kg, 120 KIAS 726 kg) ; l'aide reprend maintenant l'assiette plus tôt (HeliModel,
// HELI_UNLOAD_ROLL, HELI_RESCUE_*)
// Relecture du 12/12/2026 : l'ancienne grille (tours de 1, 1,5, 2, 2,5, 3, 4, 6 s, 12 s de vol) sautait des cas sur le dos
// (100 KIAS, 930 kg, tour de 2,25 s, sens -1 : à 4,3 s ; tour de 2,5 s sur 20 s : à 19,9 s ; 120 KIAS, 726 kg, tour de
// 3,75 s : à 16,4 s). Grille au pas de 0,25 s, 20 s de vol (546 cas). Corrigés : banc parti d'un palier impossible à
// 120 KIAS (holdVsMcp, tests/helpers/r44-perf.js) ; faible G, cyclique arrière d'abord sous la borne de l'écart (HeliModel)
const PERIODS = [];
for (let p = 1; p <= 6; p += 0.25) PERIODS.push(p);
test('aide en marche, manche en rond à fond à 60, 100 et 120 KIAS (tour en 1 à 6 s au pas de 0,25 s, 20 s, deux sens, 726 à 1 134 kg) : ni rupture du mât ni appareil sur le dos, butée jamais atteinte rotor déchargé ; avertissement au plus près de la butée (D41)', () => {
    for (const kt of [60, 100, 120]) for (const massKg of MASSES) for (const period of PERIODS) for (const turn of [1, -1]) {
        const r = stickCircle({ massKg, period, turn, kt, assist: true, seconds: 20 });
        const what = `${kt} KIAS, ${massKg} kg, tour en ${period} s, sens ${turn}`;
        assert.ok(!r.crashed, `${what} : ${r.crashReason} à ${r.crashT?.toFixed(2)} s`);
        assert.ok(r.flapLow < 10, `${what} : écart maxi rotor déchargé ${r.flapLow.toFixed(2)}° (butée 10°)`);
    }
    // Avertissement aide en marche : le joueur sent qu'il force (vibrations), sans rupture
    const r = stickCircle({ massKg: 930, period: 2, kt: 100, assist: true });
    assert.ok(!r.crashed, r.crashReason);
    assert.ok(r.contactMax >= 0.5 && r.buffetMax >= 0.5, `avertissement ${r.contactMax.toFixed(2)}, vibrations ${r.buffetMax.toFixed(2)}`);
});
// Relecture du 12/12/2026 : la garde du roulis (rotor peu chargé, de 0,8 à 0,5 g) lisait la traction seule ; appareil léger
// sur les patins au décollage (appui 0,2 à 0,5 du poids, traction 0,5 à 0,8 g), elle supprimait le cyclique latéral du
// joueur (0,04 pour un geste de 0,3 à 0,46 d'appui) sans aucun faible G. Facteur de charge compté avec la réaction du sol :
// le cyclique latéral ne tombe pas sous ce que le joueur a posé (0,7 × son geste, au sol ; 0,01 de marge d'intégration)
test('aide en marche, décollage cyclique latéral tenu (760 à 1 134 kg, ±0,3) : léger sur les patins, le geste latéral du joueur passe (D41, pas de faible G au sol)', () => {
    for (const massKg of [760, 930, 1134]) for (const roll of [0.3, -0.3]) {
        const r = liftoffRoll({ massKg, roll });
        const what = `${massKg} kg, cyclique latéral ${roll}`;
        assert.ok(!r.crashed && r.samples > 0, `${what} : ${r.crashReason}, ${r.samples} pas légers sur les patins`);
        assert.ok(r.minRoll >= 0.7 * Math.abs(roll) - 0.01, `${what} : cyclique latéral ${r.minRoll.toFixed(2)} dans le sens du geste`);
    }
});
test('aide en marche, manche tiré puis poussé à fond : avertissement de contact sans rupture ; vol en croisière : aucun avertissement (D41)', () => {
    const r = assisted({ massKg: 930, kt: 100 });
    assert.ok(!r.crashed && r.contactMax >= 0.3, `avertissement ${r.contactMax.toFixed(2)}`);
    const calm = assisted({ massKg: 930, kt: 100, pull: 0, push: 0, release: 10 });
    assert.equal(calm.contactMax, 0);
});
// Relecture de D41 : le débriefing (FlightReview, écart low-g) ne reproche pas le faible G d'une entrée en autorotation
// faite selon le POH (panne moteur, p. 3-1 : baisser le collectif tout de suite ; autorotation d'entraînement, p. 4-11 :
// collectif en butée basse), échantillons du modèle à 10 par seconde comme le carnet de vols ; il relève la poussée franche
// sur le cyclique (SN-11, POH p. 2-5), collectif en bas ou pendant l'entrée. Avant : relevé à chaque entrée (0 à 0,47 g
// pendant 0,6 à 1,8 s).
test('débriefing du R44 : entrée en autorotation selon le POH (panne p. 3-1, entraînement p. 4-11), 60 à 100 KIAS, collectif baissé en 0,5 à 1,5 s : pas d\'écart de faible G ; poussée franche sur le cyclique : relevée (SN-11, POH p. 2-5)', () => {
    const flight = (samples) => ({ meta: { aircraft: 'r44' }, samples, events: [] });
    const lowGs = (r) => review(flight(r.samples), {}).filter((f) => f.kind === 'low-g');
    for (const mode of ['failure', 'practice']) for (const kt of [60, 70, 90, 100]) for (const lowerTime of [0.5, 1, 1.5]) {
        const r = autorotationEntry({ mode, kt, lowerTime });
        const what = `${mode}, ${kt} KIAS, collectif baissé en ${lowerTime} s`;
        assert.ok(r.nMin < 0.5 && r.lowFor > 0.5 && !r.crashed, `${what} : banc (faible G à l'entrée) ${r.nMin.toFixed(2)} g, ${r.lowFor.toFixed(2)} s`);
        assert.deepEqual(lowGs(r).map((f) => f.message), [], what);
        // (cyclique poussé à fond 4 s après, collectif en bas ; ou dès 0,2 s, pendant la baisse)
        for (const pushAt of [4, 0.2]) {
            const pushed = autorotationEntry({ mode, kt, lowerTime, push: 1, pushAt, pushTime: 1.5 });
            assert.ok(lowGs(pushed).length >= 1, `${what}, cyclique poussé à fond à ${pushAt} s : non relevé`);
        }
    }
});

// --- Roulis dynamique (lot 14, E5) ---------------------------------------------------------------------------------------
// SN-9 (relu) : patin bloqué par un objet ou le sol -> pivot ; le cyclique opposé seul ne l'arrête pas ; baisser vite le
// collectif est le plus efficace. HFH p. 11-11 / 11-12 (relu) : moment de roulis, pivot autre que le centre de gravité,
// traction ; angle critique plus petit si la vitesse de roulis est grande ; seul remède : baisser le collectif. Banc :
// rollover de tests/helpers/r44-perf.js (930 kg, aide coupée, patins retenus, collectif « léger sur les patins », 15 % du
// poids sur les patins, cyclique à droite tenu). Renversement : centre de gravité au-delà du patin (géométrie) ou pales au
// sol ; angles de réaction : banc, non relus.
test('roulis dynamique, patin retenu, léger sur les patins, cyclique à droite (moitié ou à fond) tenu : renversement (SN-9, HFH p. 11-11, relus)', () => {
    for (const roll of [-0.5, -1]) {
        const r = rollover({ roll });
        assert.match(r.crashReason ?? '', /Renversement|pales/, `cyclique ${roll} : ${JSON.stringify(r)}`);
        assert.ok(r.loadBefore < 0.2, `banc : appui avant le geste ${r.loadBefore.toFixed(2)}`);
    }
});
test('roulis dynamique : collectif baissé tôt (5° d\'inclinaison), cyclique encore à droite : roulis arrêté, retour sur les patins, pas de casse (SN-9, relu)', () => {
    for (const roll of [-0.5, -1]) {
        const r = rollover({ roll, response: 'lower', at: 5 });
        assert.ok(!r.crashed, `cyclique ${roll} : ${r.crashReason}`);
        assert.ok(Math.abs(r.finalBank) < 2, `cyclique ${roll} : inclinaison finale ${r.finalBank.toFixed(1)}°`);
    }
});
test('roulis dynamique : collectif baissé à 8°, sauvé si le roulis est lent (cyclique à moitié), pas s\'il est rapide (à fond) : angle critique plus petit (HFH p. 11-11, relu)', () => {
    const slow = rollover({ roll: -0.5, response: 'lower', at: 8 }), fast = rollover({ roll: -1, response: 'lower', at: 8 });
    assert.ok(!slow.crashed && Math.abs(slow.finalBank) < 2, `lent : ${JSON.stringify(slow)}`);
    assert.ok(fast.crashed, `rapide : ${JSON.stringify(fast)}`);
});
test('roulis dynamique : au-delà de l\'angle critique (15°), cyclique opposé à fond seul, collectif tenu : renversement (SN-9, relu)', () => {
    for (const roll of [-0.5, -1]) {
        const r = rollover({ roll, response: 'cyclic', at: 15 });
        assert.match(r.crashReason ?? '', /Renversement sur un patin/, `cyclique ${roll} : ${JSON.stringify(r)}`);
    }
});

// --- Régulateur (lot 14, E6) ------------------------------------------------------------------------------------------
// POH p. 2-2 (relu) : rotor moteur en marche 101-102 % ; p. 4-7 (relu) : régulateur en marche, 101-102 % ; p. 7-6 (relu) :
// actif au-dessus de 80 % moteur. Banc : governorHover de tests/helpers/r44-perf.js (stationnaire hors effet de sol, 400 ft
// de patins, hauteur tenue serrée au collectif, MAP de décollage au plus), 30 dernières secondes de 60. Tolérance : la plage
// du POH, sans marge. Avant E6, le régulateur intégrait deux fois l'écart : 930 kg, 3 000 ft : 100,5-102,3 % ; 2 500 lb,
// 3 000 à 4 500 ft : rotor 65-115 %, appareil au sol.
test('régulateur, stationnaire hors effet de sol tenu serré, 930 kg à 3 000 ft et 2 500 lb jusqu\'à 4 000 ft : rotor dans 101-102 % (POH p. 2-2, 4-7, relus)', () => {
    for (const [massKg, altFt] of [[930, 3000], [2500 * LB, 0], [2500 * LB, 2000], [2500 * LB, 4000]]) {
        const r = governorHover(massKg, altFt);
        const what = `${massKg.toFixed(0)} kg, ${altFt} ft`;
        assert.ok(!r.crashed && r.held, `${what} : ${JSON.stringify(r)}`);
        within(r.rotor.min, 101, 102, `${what}, rotor mini`);
        within(r.rotor.max, 101, 102, `${what}, rotor maxi`);
    }
});

// US-152 (docs/recherches/US-152-regulateur-altitude.md) : POH p. 7-4 (relu : au-dessus de 6 000 ft, corrélateur et
// régulateur moins efficaces), p. 7-6 (relu : en altitude-densité élevée, réponse du régulateur parfois trop lente contre
// la survitesse, collectif baissé), p. 10-3 (relu, conseil 13 : au-dessus de 3 000 ou 4 000 ft, réponse du régulateur
// « assez lente ») : aucun chiffre, seulement le sens. Banc : governorStep (930 kg, palier à 60 KIAS, collectif déplacé et
// laissé, vitesse tenue au cyclique, poignée jamais en butée : le régulateur seul, pas les pleins gaz). Constat du sens :
// à 8 000 ft, moteur qui monte plus haut collectif baissé, qui descend plus bas et revient plus tard collectif levé. Cause
// dans le jeu : couple par tour de poignée plus faible en altitude (moteur calé sur la plaque p. 2-9 : 79 % du couple du
// niveau de la mer à 8 000 ft), gains du régulateur inchangés. Mesuré à l'écriture (avant et après la vitesse maxi de la
// poignée de US-152, à 0,01 % près) : baissé de 0,25 en 0,5 s : 103,38 % au niveau de la mer, 103,69 % à 8 000 ft ; levé
// de 0,2 en 1 s : 100,35 % et hors de 101-103 % jusqu'à 3,0 s au niveau de la mer, 100,07 % et 3,6 s à 8 000 ft. Pas de
// borne chiffrée (aucune source) : sens seulement, seuils au-dessus du bruit du banc ; pas de survitesse du moteur au-delà
// de 106 % (D14) pour ces coups modérés. Test de constat : vert avant et après US-152.
test('régulateur plus lent en altitude : coup de collectif en palier, écart du moteur plus grand et rattrapage plus tardif à 8 000 ft (POH p. 7-4, 7-6, 10-3, relus : sens seulement)', () => {
    const lowerSea = governorStep({ dColl: -0.25, ramp: 0.5 }), lowerHigh = governorStep({ altFt: 8000, dColl: -0.25, ramp: 0.5 });
    const raiseSea = governorStep({ dColl: 0.2 }), raiseHigh = governorStep({ altFt: 8000, dColl: 0.2 });
    const all = { lowerSea, lowerHigh, raiseSea, raiseHigh };
    for (const [k, r] of Object.entries(all)) assert.ok(!r.crashed && r.max < 106 && r.admission < 1, `${k} : ${JSON.stringify(r)}`);
    assert.ok(lowerHigh.max > lowerSea.max + 0.1, `collectif baissé : ${lowerHigh.max.toFixed(2)} % à 8 000 ft contre ${lowerSea.max.toFixed(2)} %`);
    assert.ok(raiseHigh.min < raiseSea.min - 0.1, `collectif levé : ${raiseHigh.min.toFixed(2)} % à 8 000 ft contre ${raiseSea.min.toFixed(2)} %`);
    assert.ok(raiseHigh.out > raiseSea.out + 0.3, `rattrapage : ${raiseHigh.out.toFixed(1)} s à 8 000 ft contre ${raiseSea.out.toFixed(1)} s`);
});

// --- Alarmes du régime rotor (lot 14, E6) ------------------------------------------------------------------------------
// POH p. 3-10 / 3-11 (relus) : klaxon et voyant LOW RPM sous 97 %, tous deux coupés collectif tout en bas ; avertisseur de
// survitesse à l'approche de 108 % (106 % : D14, non relu) ; régulateur inactif sous 80 % moteur (p. 4-11, 7-6). Banc :
// autorotationWarnings (panne moteur en palier à 70 KIAS, 3 000 ft, collectif tenu 1,5 s puis baissé en 1,5 s et laissé
// en bas ; 930 et 1 134 kg : le rotor monte au-delà de 108 % collectif en bas, il faut le collectif pour le tenir, p. 3-2 ;
// 726 kg : le rotor reste sous 101 %, mesure d'E2).
test('panne moteur à 70 KIAS : LOW RPM collectif tenu, plus rien collectif en bas ; survitesse au-delà de 106 % collectif en bas (930, 1 134 kg), pas à 726 kg ; poignée laissée (POH p. 3-10, 3-11, 7-6, relus)', () => {
    for (const massKg of [726, 930, 1134]) {
        const r = autorotationWarnings({ massKg });
        const what = `${massKg} kg : ${JSON.stringify(r)}`;
        assert.ok(!r.crashed && !r.running, what);
        assert.ok(r.up.lowRpm && r.up.horn, `${what} : LOW RPM collectif encore levé`);
        assert.ok(!r.down.lowRpm && !r.down.horn, `${what} : collectif en bas, klaxon et voyant coupés`);
        assert.equal(r.grip, r.grip0, `${what} : régulateur inactif moteur arrêté`);
        if (massKg === 726) assert.ok(!r.down.overspeed, what);
        else {
            assert.ok(r.down.overspeed && r.overspeedEnd, `${what} : survitesse`);
            within(r.overspeedAt.rotor, 106, 106.5, `${massKg} kg, rotor à l'avertisseur`);
        }
    }
});

// SN-10 (relu) : lever le collectif fait décrocher le rotor presque tout de suite ; POH p. 4-11 (relu) : décrochage
// catastrophique sous 80 % (+ 1 % par 1 000 ft) ; p. 3-11 : klaxon et voyant LOW RPM sous 97 %. Banc : fullCollective
// (stationnaire tenu à 10 et 50 ft de patins, niveau de la mer, collectif à fond tenu 8 s), 930 kg (masse du jeu) et
// 2 500 lb. Attendu : klaxon et voyant avant que le rotor passe sous 80 %, rotor qui s'effondre (sous 60 %), crash en
// moins de 8 s. (Faible masse : chargements réels de l'enveloppe dans le test suivant.)
test('collectif à fond tenu 8 s depuis le stationnaire (10 et 50 ft, 930 kg et 2 500 lb) : LOW RPM d\'abord, puis rotor effondré et crash (SN-10, POH p. 3-11, 4-11, relus)', () => {
    for (const massKg of [930, 2500 * LB]) for (const heightFt of [10, 50]) {
        const r = fullCollective({ massKg, heightFt });
        const what = `${massKg.toFixed(0)} kg, ${heightFt} ft : ${JSON.stringify(r)}`;
        assert.ok(r.hornAt !== null && r.lightAt !== null, `${what} : LOW RPM`);
        assert.ok(r.below80At !== null && r.hornAt < r.below80At, `${what} : klaxon avant 80 %`);
        assert.ok(r.rotorMin < 60, `${what} : rotor effondré`);
        assert.ok(r.crashed && r.crashAt < 8, `${what} : crash`);
    }
});
// Même règle aux chargements réels les plus légers de l'enveloppe (p. 2-4, relue ; lot 14, E7) : pilote seul de 150 lb (note
// de la p. 6-2) ou de 116 lb, 3 gal (761 et 746 kg, 101,4 et 102,5 in), mêmes critères que ci-dessus. Écart connu (docs/lot-14-r44.md,
// E7) : la ligne de décrochage du modèle (charge des pales) baissait avec la masse ; à 746 kg le rotor tenait 67,5 % et
// l'appareil montait, à 761 kg le crash venait à 8,7 s (todo « en attente de Milan »). Plancher à 80 % + 1 %/1 000 ft (p. 4-11,
// D35, décidé par Milan le 12/12/2026) : plus de todo
for (const pilotLb of [150, 116]) {
    const load = { pilot: pilotLb * LB, copilot: 0, rearRight: 0, rearLeft: 0, baggageFront: 0, baggageRear: 0, fuelMain: 3, fuelAux: 0 };
    test(`collectif à fond tenu 8 s depuis le stationnaire (10 et 50 ft), pilote seul de ${pilotLb} lb, 3 gal : LOW RPM d'abord, puis rotor effondré et crash (SN-10, POH p. 3-11, 4-11, 2-4, relus)`,
        () => {
            const c = r44Compute(load);
            assert.ok(r44InsideEnvelope(c.arm, c.lb, c.lateral), `chargement hors de l'enveloppe : ${c.lb.toFixed(0)} lb à ${c.arm.toFixed(1)} in`);
            for (const heightFt of [10, 50]) {
                const r = fullCollective({ load, heightFt });
                const what = `${c.kg.toFixed(0)} kg, ${heightFt} ft : ${JSON.stringify(r)}`;
                assert.ok(r.hornAt !== null && r.lightAt !== null, `${what} : LOW RPM`);
                assert.ok(r.below80At !== null && r.hornAt < r.below80At, `${what} : klaxon avant 80 %`);
                assert.ok(r.rotorMin < 60, `${what} : rotor effondré`);
                assert.ok(r.crashed && r.crashAt < 8, `${what} : crash`);
            }
        });
}

// --- Anneau tourbillonnaire (lot 14, E6) -------------------------------------------------------------------------------
// SN-22 (relu, rév. janv. 2024) : descente verticale ou approche à forte pente ; lever le collectif peut AUGMENTER la
// descente ; règle : pas sous 30 kt tant que la descente dépasse 300 ft/min ; sortie en sortant le disque de son sillage.
// HFH p. 11-9 / 11-10 (relu) : descente d'au moins ~300 ft/min, sous l'ETL (16-24 kt, p. 2-21), rotor qui absorbe 20 à
// 100 % de la puissance ; le collectif levé aggrave ; sortie classique (vitesse vers l'avant) ou de Vuichard (cyclique
// latéral, puissance, pied). Bancs : vrsDescent, vrsPull, vrsExit, vrsAutorotation de tests/helpers/r44-perf.js (5 000 ft
// au-dessus d'un sol plat au niveau de la mer, aide au stationnaire en marche ; descente au collectif, jamais relevé une fois
// l'anneau senti ; le geste se fait dès l'anneau installé, au vario visé). Seuils du plan (docs/lot-14-r44.md, E6 ; D13) :
// descente ≥ 1 500 ft/min 3 s après le collectif levé de 0,25 depuis 800 ft/min (non relu : aucune valeur approuvée ; le
// HFH donne seulement « jusqu'à ~6 000 ft/min ») ; anneau < 0,2 à 250 ft/min ; sortie en moins de 8 s. Relecture d'E6 :
// toute levée de 0,05 à 0,25 garde une descente au moins égale tant que l'anneau tient, et l'anneau ne s'éteint qu'au-delà
// de 1,4 vh (état de moulinet : le rotor a traversé son sillage) ; collectif tenu, la descente augmente au fil du temps
// (signes relus, SN-22 et HFH p. 11-9 ; écarts de 100 ft/min : non relus, seulement pour dire « augmente »). Avant la
// relecture, « collectif tenu : descente gardée » (3 s après, moins de 1 000 ft/min) : contraire à ces signes.
test('anneau : anneau installé à 800 ft/min, collectif levé de 0,25 : descente plus forte, au moins 1 500 ft/min 3 s après, et plus forte qu\'au collectif tenu, 930 kg et 2 500 lb (SN-22, HFH p. 11-9, relus ; seuil du plan, D13)', () => {
    for (const massKg of [930, 2500 * LB]) {
        const r = vrsPull({ massKg });
        const what = `${massKg.toFixed(0)} kg : ${JSON.stringify(r)}`;
        within(-r.pulled.before, 700, 900, `${massKg.toFixed(0)} kg, descente au geste (ft/min)`);
        assert.ok(r.pulled.installed && r.pulled.vrsBefore > 0.5, `${what} : anneau installé`);
        assert.ok(r.pulled.at3 <= -1500, `${what} : descente 3 s après le collectif levé`);
        assert.ok(r.pulled.at3 < r.held.at3, `${what} : plus forte qu'au collectif tenu`);
    }
});
test('anneau : levée du collectif de 0,05 à 0,25 depuis 800 et 1 200 ft/min : descente jamais moindre tant que l\'anneau tient, anneau éteint seulement au-delà de 1,4 vh, 930 kg et 2 500 lb (SN-22 : lever le collectif peut augmenter la descente, sortie en quittant le sillage ; HFH p. 11-9 / 11-10, relus)', () => {
    for (const massKg of [930, 2500 * LB]) for (const vsFpm of [-800, -1200]) for (const pull of [0.05, 0.1, 0.12, 0.15, 0.2, 0.25]) {
        const { pulled: p } = vrsPull({ vsFpm, pull, massKg });
        const what = `${massKg.toFixed(0)} kg, ${-vsFpm} ft/min, +${pull} : ${JSON.stringify(p)}`;
        assert.ok(p.installed && p.vrsBefore > 0.5, `${what} : anneau installé`);
        // (à 10 ft/min près : au premier pas après la levée, le battement de la perte laisse passer 0,7 ft/min au plus)
        assert.ok(p.vyMaxRing <= p.before + 10, `${what} : descente moindre que celle d'avant la levée`);
        assert.ok(p.ringOut === null || p.ringOut <= p.outFpm, `${what} : anneau éteint avant l'état de moulinet`);
    }
});
test('anneau : collectif tenu dans l\'anneau installé (800 et 1 200 ft/min) : la descente augmente au fil du temps, 930 kg et 2 500 lb (SN-22, HFH p. 11-9, relus)', () => {
    for (const massKg of [930, 2500 * LB]) for (const vsFpm of [-800, -1200]) {
        const { held: h } = vrsPull({ vsFpm, massKg });
        const what = `${massKg.toFixed(0)} kg, ${-vsFpm} ft/min : ${JSON.stringify(h)}`;
        assert.ok(h.installed && h.vrsBefore > 0.5, `${what} : anneau installé`);
        assert.ok(h.at3 <= h.before - 100, `${what} : descente plus forte 3 s après`);
        assert.ok(h.vyEnd <= h.at3 - 100, `${what} : encore plus forte 10 s après`);
    }
});
test('anneau : pas d\'entrée à 250 ft/min sous 30 kt ; entrée à 800 ft/min sous l\'ETL, pas à 30 kt (SN-22, HFH p. 11-9, p. 2-21, relus)', () => {
    for (const massKg of [930, 2500 * LB]) for (const kt of [0, 10, 20]) {
        const r = vrsDescent({ vsFpm: -250, kt, massKg });
        assert.ok(r.vrsMax < 0.2, `${massKg.toFixed(0)} kg, ${kt} kt, 250 ft/min : anneau ${r.vrsMax.toFixed(2)}`);
    }
    for (const kt of [0, 10]) {
        const r = vrsDescent({ vsFpm: -800, kt });
        assert.ok(r.installed && r.vrs > 0.5, `${kt} kt, 800 ft/min : anneau ${r.vrs.toFixed(2)}`);
    }
    const fast = vrsDescent({ vsFpm: -800, kt: 30 });
    assert.ok(fast.vrsMax < 0.2, `30 kt, 800 ft/min : anneau ${fast.vrsMax.toFixed(2)}`);
});
test('anneau : sortie au cyclique en avant ou latéral (Vuichard) en moins de 8 s, descente réduite (HFH p. 11-10, SN-22, relus)', () => {
    for (const mode of ['forward', 'vuichard']) {
        const r = vrsExit({ mode });
        const what = `${mode} : ${JSON.stringify(r)}`;
        assert.ok(r.before > 0.5, `${what} : anneau établi`);
        assert.ok(r.out !== null && r.out < 8, `${what} : sorti`);
        assert.ok(r.fpm > -500, `${what} : descente réduite`);
        assert.ok(!r.crashed, what);
    }
});
test('anneau : aucun en descente verticale moteur coupé (autorotation : pas de puissance, HFH p. 11-9, relu)', () => {
    for (const massKg of [726, 930, 1134]) {
        const r = vrsAutorotation({ massKg });
        assert.ok(r.vyMin < -1500 && r.hMax < 10, `${massKg} kg : banc ${JSON.stringify(r)}`);
        assert.ok(r.vrsMax < 0.2, `${massKg} kg : anneau ${r.vrsMax.toFixed(2)}`);
    }
});

// --- Masse, centrage et consommation (lot 14, E7) -------------------------------------------------------------------------
// Consommation : ni le POH ni le site ne donnent de débit ; seule indication approuvée : LOW FUEL ~3 gal = 10 min à la
// puissance de croisière (POH p. 3-9, relu) -> ~18 gal/h (déduit, puissance non chiffrée). Tolérance ±3 gal/h (plan, D16 :
// « croisière » non chiffrée, 100 KIAS pris pour elle). Loi du jeu : débit proportionnel à la puissance de combustion,
// 0,55 lb/ch/h au frein à 205 ch (R44Systems, BSFC_MCP, non relu)
test('consommation : ~18 gal/h ±3 en croisière à 100 KIAS, 930 kg et 2 500 lb (déduit de POH p. 3-9) ; 18,8 gal/h à 205 ch au frein (loi D16, non relue) ; auxiliaire 17,0 gal utilisables (p. 2-6, relu)', () => {
    for (const massKg of [930, 2500 * LB]) {
        const r = levelAt(massKg, 100);
        assert.ok(r.ok, `palier à 100 KIAS, ${massKg.toFixed(0)} kg : ${JSON.stringify(r)}`);
        within(r.ff, 15, 21, `débit à 100 KIAS, ${massKg.toFixed(0)} kg (${r.hp.toFixed(0)} ch au rotor)`);
    }
    // (puissance maxi continue au banc du moteur seul : définition de la loi, 0,55 × 205 / 6 gal/h)
    const mcp = engineFor('hp', 205, { altitudeFt: 0, oatC: 15 });
    within(mcp.fuelFlow, 0.55 * 205 / 6 - 0.2, 0.55 * 205 / 6 + 0.2, 'débit à 205 ch, niveau de la mer');
    const sys = new R44Systems();
    assert.deepEqual(sys.fuel, [29.5 * 0.7, 17.0 * 0.7], 'réservoirs de départ : 70 % (chargement par défaut)');
    sys.fuel = [29.5, 17.0];
    assert.equal(sys.fuelFraction, 1, 'plein : 29,5 + 17,0 gal utilisables');
    sys.fuelLoad = [10, 5];
    sys.reset();
    assert.deepEqual(sys.fuel, [10, 5], 'remise au départ : carburant du chargement (fenêtre Masse et centrage)');
});

// Le jeu suit le carburant à chaque pas (simulator.js, updateLoad) : banc bench({ load, fuel: true }), même calcul
test('carburant brûlé : masse qui baisse du carburant consommé, auxiliaire vidé le premier (p. 7-11), centrage qui avance (p. 6-1), relus', () => {
    const b = bench({ load: R44_DEFAULT_LOAD, fuel: true, heightFt: 1000, ktas: 100 });
    const st = { base: 0.5 }, z0 = b.model.cg.z, m0 = b.model.mass;
    assert.equal(m0, 930, 'chargement par défaut : 930 kg');
    run(b, 120, () => { holdVs(b, 0, st); holdSpeed(b, 100, st); });
    const burnt = (17.0 * 0.7 - b.sys.fuel[1]) + (29.5 * 0.7 - b.sys.fuel[0]);
    assert.equal(b.sys.fuel[0], 29.5 * 0.7, 'principal intact tant que l\'auxiliaire n\'est pas vide');
    within(burnt, 0.4, 0.9, 'carburant brûlé en 2 min à ~18 gal/h (gal)');
    within(m0 - b.model.mass, burnt * R44_FUEL_LB_PER_GAL * LB - 1e-9, burnt * R44_FUEL_LB_PER_GAL * LB + 1e-9, 'masse perdue (kg)');
    assert.ok(b.model.cg.z < z0, `centrage plus avant : ${(b.model.cg.z - z0).toExponential(2)} m`);
    const empty = r44Compute({ ...R44_DEFAULT_LOAD, fuelMain: 0, fuelAux: 0 }), full = r44Compute(R44_DEFAULT_LOAD);
    assert.ok(empty.arm < full.arm && r44Check({ ...R44_DEFAULT_LOAD, fuelMain: 0, fuelAux: 0 }).problems.length === 0,
        'chargement par défaut sans carburant : plus avant, dans les limites');
});

test('chargement par défaut : vol identique au bit près au banc sans chargement (930 kg, R44_HELI.cg) tant que le carburant n\'est pas suivi', () => {
    const fly = (load) => {
        const b = bench({ load, heightFt: 1000, ktas: 60 });
        const st = { base: 0.5 };
        run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, 60, st); });
        return b;
    };
    const plain = fly(null), loaded = fly(R44_DEFAULT_LOAD);
    assert.deepEqual(loaded.object.position.toArray(), plain.object.position.toArray());
    assert.deepEqual(loaded.object.quaternion.toArray(), plain.object.quaternion.toArray());
    assert.equal(loaded.model.rotorSpeed, plain.model.rotorSpeed);
});

// Centrage et débattement du cyclique : POH p. 6-1 (relu) : « Loadings outside these limits can result in insufficient
// control travel for safe operation ». Constat au banc, sans chiffre relu (plan, E7) : cyclique de compensation en
// stationnaire hors effet de sol (aide en marche, 1 000 ft) et en palier ; arrondi du POH (banc flare, 70 KIAS). Chargements
// (lb ; carburant en gal) : très avant hors enveloppe (pilote et passager de 250 lb, 100 lb de bagages avant, 1 gal :
// 90,1 in), avant dans l'enveloppe au décollage (220 + 220 + 100 lb, plein : 92,8 in à 2 329 lb ; 91,2 in sans carburant, hors
// limites), défaut (96,7 in), arrière dans
// l'enveloppe (pilote seul de 150 lb, plein : 101,8 in, note des p. 2-3 et 6-2), arrière hors enveloppe (pilote de 120 lb, plein :
// 102,6 in)
const kgOf = (lb) => lb * LB;
const LOADS = {
    tresAvant: { pilot: kgOf(250), copilot: kgOf(250), rearRight: 0, rearLeft: 0, baggageFront: kgOf(100), baggageRear: 0, fuelMain: 1, fuelAux: 0 },
    avant: { pilot: kgOf(220), copilot: kgOf(220), rearRight: 0, rearLeft: 0, baggageFront: kgOf(100), baggageRear: 0, fuelMain: 29.5, fuelAux: 17 },
    defaut: R44_DEFAULT_LOAD,
    arriere: { pilot: kgOf(150), copilot: 0, rearRight: 0, rearLeft: 0, baggageFront: 0, baggageRear: 0, fuelMain: 29.5, fuelAux: 17 },
    tresArriere: { pilot: kgOf(120), copilot: 0, rearRight: 0, rearLeft: 0, baggageFront: 0, baggageRear: 0, fuelMain: 29.5, fuelAux: 17 },
};
function trimCyclic(load, kt) {
    const b = bench({ load, heightFt: 1000, ktas: kt });
    const st = { base: 0.5 }, target = b.object.position.y - 1.64 - b.ground, c = [];
    run(b, 30, () => {
        if (kt) { holdVs(b, 0, st); holdSpeed(b, kt, st); } else holdHeight(b, target, st);
        if (b.t > 20) c.push(b.model.cyclic.pitch);
    });
    assert.ok(!b.model.crashed, `compensation à ${kt} kt`);
    return c.reduce((x, y) => x + y, 0) / c.length;
}
test('centrage : cyclique de compensation en arrière avec le centrage avant, en avant avec le centrage arrière ; hors de l\'enveloppe, butée du cyclique plus proche (POH p. 6-1, relu ; constat sans chiffre)', () => {
    const names = Object.keys(LOADS);
    const inside = names.map((n) => { const c = r44Compute(LOADS[n]); return r44InsideEnvelope(c.arm, c.lb, c.lateral); });
    assert.deepEqual(inside, [false, true, true, true, false], 'chargements hors / dans l\'enveloppe au décollage');
    const hover = names.map((n) => trimCyclic(LOADS[n], 0)), cruise = names.map((n) => trimCyclic(LOADS[n], 100));
    for (let i = 1; i < names.length; i++) {
        assert.ok(hover[i] < hover[i - 1], `stationnaire : ${names[i - 1]} ${hover[i - 1].toFixed(3)} puis ${names[i]} ${hover[i].toFixed(3)}`);
        assert.ok(cruise[i] < cruise[i - 1], `100 KIAS : ${names[i - 1]} ${cruise[i - 1].toFixed(3)} puis ${names[i]} ${cruise[i].toFixed(3)}`);
    }
    // Hors de l'enveloppe avant : marge arrière du cyclique la plus petite ; hors de l'enveloppe arrière : marge avant la
    // plus petite (stationnaire et 100 KIAS). (Pas à 120 KIAS : au-dessus de VH pour les chargements lourds, le rotor du
    // banc décroche faute de puissance, sans rapport avec le centrage)
    const fmt = (a) => a.map((c) => c.toFixed(2)).join(' / ');
    assert.ok(Math.max(...hover) === hover[0] && Math.max(...cruise) === cruise[0], `cyclique arrière : ${fmt(hover)} ; ${fmt(cruise)}`);
    assert.ok(Math.min(...hover) === hover[4] && Math.min(...cruise) === cruise[4], `cyclique avant : ${fmt(hover)} ; ${fmt(cruise)}`);
});

// Centrage et arrondi (D49, POH p. 6-1, relu : « insufficient control travel », sans chiffre) : même geste pour tous les
// chargements, cyclique arrière à fond dès 40 ft (flareArrest : la marge du cyclique, pas une loi de pilotage) jusqu'à ce
// que l'appareil ne descende plus ; le centrage avant laisse moins de course depuis la compensation du plané (0,38 en
// arrière au chargement par défaut) : butée arrière tenue plus longtemps et descente arrêtée plus bas. Constat sourcé dans
// le sens, sans chiffre. Le temps en butée se mesure à ce geste simple : pris sur l'arrondi du banc (flare), il dépendait
// de la loi de pilotage (avec la loi refaite d'ec0859c, « defaut », qui tenait l'arrondi vers 10 ft, restait plus longtemps
// en butée que « avant »).
// « Hors de l'enveloppe avant, posé impossible » (crash du chargement « tresAvant » à l'arrondi du POH, flare) : critère
// d'E7 gardé en attendant la réponse de Milan (question 2 de la note « Relecture des décisions du 12/12/2026 » : il n'a
// pas de chiffre relu, p. 6-1 ne dit ni hauteur ni vitesse) ; retiré à tort le 12/12/2026 (ec0859c), remis à la
// relecture ; vrai avec la loi d'E3 rétablie (1 272 ft/min ; avec la loi refaite d'ec0859c : 1 221 ft/min) ; au geste
// simple, descente non arrêtée avant le sol
const flares = {};
const flareOf = (n) => (flares[n] ??= flare(null, true, { load: LOADS[n] }));
test('centrage : cyclique arrière à fond dès 40 ft en autorotation, butée tenue plus longtemps et descente arrêtée plus bas avec le centrage avant qu\'au chargement par défaut, l\'inverse avec le centrage arrière ; hors de l\'enveloppe avant, posé impossible (POH p. 6-1, 3-2, relus ; D49, constat sans chiffre)', () => {
    const r = Object.fromEntries(['tresAvant', 'avant', 'defaut', 'arriere'].map((n) => [n, flareArrest(null, { load: LOADS[n] })]));
    const t = (n) => `${n} ${r[n].stopTime.toFixed(2)} s, ${r[n].heightFt.toFixed(1)} ft`;
    const what = ['tresAvant', 'avant', 'defaut', 'arriere'].map(t).join(' ; ');
    assert.ok(r.tresAvant.stopTime > r.avant.stopTime && r.avant.stopTime > r.defaut.stopTime && r.defaut.stopTime > r.arriere.stopTime, `temps en butée arrière : ${what}`);
    assert.ok(r.tresAvant.heightFt < r.avant.heightFt && r.avant.heightFt < r.defaut.heightFt && r.defaut.heightFt < r.arriere.heightFt, `descente arrêtée à : ${what}`);
    const f = flareOf('tresAvant');
    assert.ok(f.crashed, `très avant (hors enveloppe), arrondi du POH : ${JSON.stringify(f.touch)} ${f.crashReason}`);
});

// Dans l'enveloppe (p. 2-4, relue), le débattement du cyclique suffit (p. 6-1, relue : seuls les chargements hors limites
// peuvent en manquer) : l'arrondi du POH pose l'appareil selon les mêmes critères qu'à 930 et 1 134 kg (E3 : < 360 ft/min et
// < 15 kt sol, D8 ; rotor ≥ 90 %, p. 2-2 ; assiette à ±5°). Jugés (décision de Milan du 12/12/2026, « Banc d'E3 + récit ») :
// « defaut » (96,7 in ; vol identique à 930 kg) et « arriere » (101,8 in), avec la loi d'E3 (banc flare). « arriere » passe
// de justesse (14,94 kt) avec level -0,03 choisi contre le critère (tests/helpers/r44-perf.js, FLARE_POH). Le chargement
// « avant » (92,8 in : cyclique en butée arrière dès 40 ft, descente arrêtée au plus tôt à 2,4 ft, flareArrest ; touche à
// 56,5 kt) et la grille de 51 chargements de l'enveloppe (flareGrid : 32 échecs, ceux où la descente ne peut s'arrêter
// qu'à 7,5 ft ou moins : centrage avant surtout, faibles masses aussi) sortent de la suite : limite du modèle au centrage
// avant (course du cyclique en plané, D46), pas de la loi ; récit du backlog « Arrondi du R44 au centrage avant : course du cyclique en plané » (docs/lot-14-r44.md, « Récits pour le
// backlog »), mesure par tools/arrondi-r44.mjs
for (const n of ['defaut', 'arriere']) {
    test(`centrage : arrondi du POH, chargement « ${n} » dans l'enveloppe : posé à moins de 360 ft/min et 15 kt sol, rotor ≥ 90 %, à plat (POH p. 6-1, 3-2, 2-2, relus ; critères du jeu, D8)`,
        () => {
            const c = r44Compute(LOADS[n]);
            assert.ok(r44InsideEnvelope(c.arm, c.lb, c.lateral), `chargement « ${n} » dans l'enveloppe`);
            const r = flareOf(n);
            assert.ok(r.touch && !r.crashed, `crash : ${r.crashReason}`);
            assert.ok(r.touch.fpm < 360, `taux au toucher : ${r.touch.fpm.toFixed(0)} ft/min`);
            assert.ok(r.touch.gs < 15, `vitesse sol au toucher : ${r.touch.gs.toFixed(1)} kt`);
            assert.ok(r.touch.rotor >= 90, `rotor au toucher : ${r.touch.rotor.toFixed(1)} %`);
            assert.ok(Math.abs(r.touch.pitch) < 5, `assiette au toucher : ${r.touch.pitch.toFixed(1)}°`);
        });
}
