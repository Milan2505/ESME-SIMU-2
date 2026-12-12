// Lot 14 : mesure du R44 (HeliModel + R44Systems, au banc, sans navigateur) contre le POH R44 II (RTR 462).
// Relevé de l'état du modèle AVANT le lot (docs/lot-14-r44.md, « Écarts mesurés ») ; à relancer après chaque étape.
//   node tools/mesure-r44.mjs            tout
//   node tools/mesure-r44.mjs plafonds   une partie : plafonds, vitesses, autorotation, arrondi, lacet, conso, masse,
//                                        lowg, roulis, anneau, alarmes, decrochage, pale
// Sources et pages : docs/lot-14-sources.md. Procédures de mesure (banc, régulateurs du pilote de test) :
// tests/helpers/r44-perf.js, partagé avec tests/perf-r44.test.js ; ce script garde l'affichage.
import { R44Systems } from '../js/R44Systems.js';
import { FT, LB, bench, run, kias, holdVs, holdSpeed, holdHeight, hoverAt, ceiling, levelAt, maxPowerClimb, autorotation, flare,
    yawAfterFailure, lowG, assisted, stickCircle, rollover, vrsDescent, vrsPull, vrsExit, vrsAutorotation, governorHover, autorotationWarnings,
    fullCollective, hoverCeiling, hoverPower, availablePower, vhAt, rotorStallRpm, lowRpmStall,
    diveAt, retreatingOnset, retreatingFrozen, retreatingExit }
    from '../tests/helpers/r44-perf.js';
import { isa } from '../js/Atmosphere.js';
import { R44_DEFAULT_LOAD, r44Compute, r44Check } from '../js/R44WeightBalance.js';
import { r44Vne } from '../js/R44Limits.js';

const only = process.argv[2];
const part = (name) => !only || only === name;
const out = (...a) => console.log(...a);
const f0 = (v) => (Number.isFinite(v) ? v.toFixed(0) : String(v));
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));

// --- Plafonds en stationnaire (POH p. 5-4, 5-5) -------------------------------------------------------------------
if (part('plafonds')) {
    out('\n=== Plafonds en stationnaire, ISA (POH p. 5-4 HIGE à 2 ft de patins, p. 5-5 HOGE) ===');
    out('Banc de vol (hoverAt : pilote de test serré, régulateur du jeu, sol à l\'altitude dite ; sous-estime près des pleins gaz, cycle du régulateur : voir D32 et le bilan de puissance plus bas) :');
    for (const [label, kg] of [['2 500 lb (1 134 kg, masse maxi)', 2500 * LB], ['930 kg (masse du jeu)', 930], ['2 100 lb (953 kg)', 2100 * LB]]) {
        const ige = ceiling(kg, 2), oge = ceiling(kg, 400);
        out(`${label} : HIGE ${ige.best ? ige.best.ft : '< 0'} ft (rotor ${f1(ige.best?.rotor)} %, collectif ${ige.best?.coll?.toFixed(2)}, `
            + `admission ${ige.best?.adm?.toFixed(2)}) ; échec à ${ige.last?.ft} ft (rotor ${f1(ige.last?.rotor)} %, collectif ${ige.last?.coll?.toFixed(2)}) | `
            + `HOGE ${oge.best ? oge.best.ft : '< 0'} ft (rotor ${f1(oge.best?.rotor)} %, admission ${oge.best?.adm?.toFixed(2)}) ; échec à ${oge.last?.ft} ft (rotor ${f1(oge.last?.rotor)} %, collectif ${oge.last?.coll?.toFixed(2)})`);
    }
    const sl = hoverAt(2500 * LB, 0, 2), slo = hoverAt(2500 * LB, 0, 400);
    out(`Puissance rotor au niveau de la mer, 2 500 lb : IGE ${f0(sl.power / 745.7)} ch, OGE ${f0(slo.power / 745.7)} ch (moteur : 205 ch continus, 245 ch 5 min, POH p. 1-5)`);
    out('POH : HIGE 2 500 lb jour standard ~8 800 ft (lecture d\'abaque p. 5-4 ; site de l\'éditeur 8 950 ft) ; HOGE ~4 200-4 600 ft (p. 5-5 ; brochure 4 500 ft)');
    // Bilan de puissance (lot 14, E2, D32 : banc des tests de perf-r44, sans le cycle du régulateur près des pleins gaz)
    out('Bilan de puissance (demandée par le stationnaire tenu, rotor 101,2 % ; disponible : MAP de décollage de la plaque p. 2-9 ou pleins gaz) :');
    for (const ft of [0, 4400, 8800]) {
        const a = availablePower(ft), i = hoverPower(2500 * LB, ft, 2), o = hoverPower(2500 * LB, ft, 400);
        out(`  2 500 lb, ${ft} ft : disponible ${f0(a.hp)} ch${a.full ? ' (pleins gaz)' : ''}, demandée IGE ${f0(i.hp)} ch (collectif ${i.coll.toFixed(2)}), OGE ${f0(o.hp)} ch (collectif ${o.coll.toFixed(2)})`);
    }
    for (const [label, oat, ige, oge] of [['jour standard', undefined, '~8 800', '~4 400'], ['+30 °C', 30, '~7 000', '~1 800'], ['-20 °C', -20, '~10 000', '~6 600']]) {
        out(`  2 500 lb, ${label} : HIGE ${f0(hoverCeiling(2500 * LB, 2, oat))} ft (POH p. 5-4 ${ige}), HOGE ${f0(hoverCeiling(2500 * LB, 400, oat))} ft (POH p. 5-5 ${oge})`);
    }
    out(`  930 kg, jour standard : HIGE ${f0(hoverCeiling(930, 2))} ft, HOGE ${f0(hoverCeiling(930, 400))} ft`);
}

// --- Vitesses : VH (vitesse maxi en palier à la puissance maxi continue), Vy, Vne (POH p. 2-1, 2-9, 4-1, 5-7) -------------
if (part('vitesses')) {
    out('\n=== Vitesses en palier, 1 000 ft ISA (puissance du rotor principal, débit carburant) ===');
    for (const kg of [2500 * LB, 930]) {
        let vh = null;
        const rows = [];
        for (let v = 20; v <= 140; v += 10) {
            const r = levelAt(kg, v);
            rows.push(`${v} kt : ${r.ok ? '' : '(NON TENU) '}${f0(r.hp)} ch, ${f1(r.ff)} gal/h, rotor ${f1(r.rotor)} %, coll. ${r.coll.toFixed(2)}`);
            if (r.ok) vh = v;
        }
        out(`${f0(kg)} kg : ${rows.join(' | ')}`);
        out(`  -> vitesse maxi tenue en palier : ${vh} KIAS (POH p. 5-7 : VH 108-109 KTAS à 2 500 lb ; Vne 130 KIAS ≤ 2 200 lb, 120 au-delà, p. 2-1)`);
    }
    // Puissance maxi à vitesse tenue : vario ; VH = vitesse où il passe par zéro (POH p. 5-7 : VH 109 / 108 KTAS à
    // 2 500 lb) ; montée à Vy 55 KIAS (POH p. 4-1)
    for (const kg of [2500 * LB, 930]) {
        const rows = [];
        let vh = null, prev = null, roc55 = null;
        for (let v = 40; v <= 130; v += 5) {
            const c = maxPowerClimb(kg, v);
            const vz = c.fpm;
            if (v === 55) roc55 = vz;
            if (prev && prev.vz > 0 && vz <= 0) vh = prev.v + (v - prev.v) * prev.vz / (prev.vz - vz);
            rows.push(c.why ? `${v}: crash à ${f0(c.t)} s (${c.why})` : `${v}: ${f0(vz)} (rotor ${f1(c.rotor)} %, coll. ${c.coll.toFixed(2)})`);
            prev = { v, vz };
        }
        out(`${f0(kg)} kg, puissance maxi, vario (ft/min) selon KIAS : ${rows.join(' | ')}`);
        out(`  -> VH ≈ ${vh ? f0(vh) : '?'} KIAS vers 3 000 ft (POH p. 5-7 : 109 / 108 KTAS) ; montée à 55 KIAS ${f0(roc55)} ft/min (site de l'éditeur : « plus de 1 000 ft/min », non approuvé)`);
    }
    const vh = vhAt(2500 * LB, 0), climb = maxPowerClimb(2200 * LB, 55, 1000, { groundFt: -1000, takeoff: true });
    out(`VH au niveau de la mer, 2 500 lb, puissance maxi continue : ${f1(vh.ktas)} KTAS (${f1(vh.kias)} KIAS ; POH p. 5-7 : 108 KTAS) ; montée à 55 KIAS, 2 200 lb, puissance de décollage, niveau de la mer : ${f0(climb.fpm)} ft/min (site : « plus de 1 000 »)`);
    // Piqué : vitesse atteinte, rien ne se passe au-delà de Vne (pas de décrochage de pale reculante)
    const b = bench({ massKg: 930, heightFt: 6000, ktas: 100 });
    let maxIas = 0;
    run(b, 40, () => { b.model.controls.pitch = -0.6; b.model.throttle = 0.7; maxIas = Math.max(maxIas, kias(b)); });
    out(`Piqué (cyclique en avant, collectif 0,7, 930 kg) : ${f0(maxIas)} KIAS atteints, crash : ${b.model.crashed} (Vne 130 KIAS à 930 kg, p. 2-1 ; pas d'alarme de survitesse ; décrochage de pale reculante (E4) : partie « pale »)`);
}

// --- Autorotation (POH p. 3-2, 3-3) ---------------------------------------------------------------------------------
const sayAuto = (r) => `rotor ${f1(r.rotorMin)}-${f1(r.rotorMax)} % (moy. ${f1(r.rotor)}), ${f0(r.ias)} KIAS, ${f0(r.fpm)} ft/min, finesse ${f1(r.glide)}, collectif ${r.coll.toFixed(2)}`;
if (part('autorotation')) {
    out('\n=== Autorotation, moteur coupé (POH p. 3-2 : 70 KIAS, rotor 97-108 % au collectif ; p. 3-3) ===');
    out('Départ à 6 000 ft (relevé vers 4 500-5 500 ft ; mesure d\'avant le lot) :');
    for (const kg of [1600 * LB, 930, 2500 * LB]) {
        out(`${f0(kg)} kg, 70 KIAS, collectif en bas : ${sayAuto(autorotation({ massKg: kg }))}`);
        out(`${f0(kg)} kg, 70 KIAS, collectif réglé sur 102 % : ${sayAuto(autorotation({ massKg: kg, rotorHold: 102 }))}`);
    }
    for (const kg of [930, 2500 * LB]) {
        out(`${f0(kg)} kg, taux mini (55 KIAS, rotor 90 %) : ${sayAuto(autorotation({ massKg: kg, target: 55, rotorHold: 90 }))} (POH ~1 350 ft/min, finesse ~4)`);
        out(`${f0(kg)} kg, plané maxi (90 KIAS, rotor 90 %) : ${sayAuto(autorotation({ massKg: kg, target: 90, rotorHold: 90 }))} (POH finesse ~4,7)`);
    }
    // Près du niveau de la mer (lot 14, E2 : tests de perf-r44 ; départ à 1 500 ft, relevé autour du niveau de la mer)
    const SL = { heightFt: 4500, groundFt: -3000 };
    const at = (r) => `${sayAuto(r)}, relevé vers ${f0(r.altFt)} ft`;
    out('Niveau de la mer :');
    out(`  726 kg, 70 KIAS, collectif en bas : ${at(autorotation({ massKg: 1600 * LB, ...SL }))} (POH p. 3-2 : ≤ 97 % au poids léger ; banc 93-101 %)`);
    for (const kg of [930, 2500 * LB]) {
        out(`  ${f0(kg)} kg, 70 KIAS, collectif en bas : ${at(autorotation({ massKg: kg, ...SL }))}`);
        out(`  ${f0(kg)} kg, 70 KIAS, collectif réglé sur 102 % : ${at(autorotation({ massKg: kg, rotorHold: 102, ...SL }))}`);
        out(`  ${f0(kg)} kg, taux mini (55 KIAS, rotor 90 %) : ${at(autorotation({ massKg: kg, target: 55, rotorHold: 90, ...SL }))} (POH ~1 350 ft/min)`);
        out(`  ${f0(kg)} kg, plané maxi (90 KIAS, rotor 90 %) : ${at(autorotation({ massKg: kg, target: 90, rotorHold: 90, ...SL }))} (POH finesse ~4,7)`);
    }
    out('Vne en autorotation : 100 KIAS (POH p. 2-1), 30 KIAS de moins que la plaque (p. 2-9) : rien dans le modèle');
}

// --- Arrondi de l'autorotation (POH p. 3-2 : arrondi au cyclique vers 40 ft, cyclique en avant vers 8 ft, collectif
// levé juste avant le toucher) ----------------------------------------------------------------------------------------
if (part('arrondi')) {
    out('\n=== Arrondi de l\'autorotation (POH p. 3-2 : 40 ft, 8 ft, collectif juste avant le toucher) ===');
    // Banc flare() : gestes du POH (lot 14, E3) ; variantes : début de l'arrondi à 36 et 44 ft ; masses 726 à 1 134 kg
    const show = (r) => (r.touch ? `toucher ${f0(r.touch.fpm)} ft/min, ${f1(r.touch.gs)} kt sol, rotor ${f1(r.touch.rotor)} %, assiette ${f1(r.touch.pitch)}°`
        : `contact à ${f0(r.impact / FT * 60)} ft/min`) + `, crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`
        + (r.at8 ? ` ; à 8 ft : ${f0(r.at8.fpm)} ft/min, ${f1(r.at8.gs)} kt, rotor ${f1(r.at8.rotor)} %, ${f1(r.at8.seconds)} s après 40 ft ; rotor maxi ${f1(r.maxRotor)} %` : '');
    for (const kg of [930, 2500 * LB]) {
        out(`${f0(kg)} kg, sans arrondi : ${show(flare(kg, false))}`);
        out(`${f0(kg)} kg, gestes du POH (40 ft, 8 ft) : ${show(flare(kg))}`);
    }
    for (const kg of [1600 * LB, 850, 930, 1000, 2500 * LB]) {
        for (const h1 of [36, 44]) out(`${f0(kg)} kg, arrondi à ${h1} ft : ${show(flare(kg, true, { h1 }))}`);
    }
}

// --- Lacet à la panne moteur (POH p. 3-1 : nez à gauche) et couple transmis --------------------------------------------
if (part('lacet')) {
    out('\n=== Lacet à la panne moteur, collectif tenu (POH p. 3-1 : « nose left yaw ») ===');
    // Commandes figées à leur position d'équilibre (aide coupée au moment de la panne : ni pied ni cyclique corrigés),
    // comparées au même vol sans panne
    for (const kt of [0, 60]) {
        const yaw = { panne: yawAfterFailure({ kt, fail: true }), sans: yawAfterFailure({ kt, fail: false }) };
        const say = (at) => Object.entries(at).map(([s, v]) => `${s} s : ${v > 0 ? '+' : ''}${f1(v)}°`).join(', ');
        out(`${kt} kt, 930 kg, commandes figées : panne ${say(yaw.panne)} | sans panne ${say(yaw.sans)} (+ = à gauche ; couple transmis par le mât au fuselage depuis le lot 14, E1 ; avant : couple aérodynamique du rotor, +0,1° en 1 s en stationnaire)`);
    }
}

// --- Consommation (POH p. 3-9 : LOW FUEL ~3 gal, 10 min à la puissance de croisière -> ~18 gal/h) -------------------
if (part('conso')) {
    out('\n=== Consommation ===');
    for (const kg of [930, 2500 * LB]) {
        const h = hoverAt(kg, 0, 2), c = levelAt(kg, 100), m = levelAt(kg, 110);
        out(`${f0(kg)} kg : stationnaire IGE ${f1(h.ff)} gal/h ; 100 KIAS ${f1(c.ff)} gal/h (${f0(c.hp)} ch) ; 110 KIAS ${f1(m.ff)} gal/h (${f0(m.hp)} ch)`);
    }
    const s = new R44Systems();
    out(`Réservoirs du jeu : ${s.fuel.map((x) => x.toFixed(1)).join(' + ')} gal au départ (70 %) ; utilisables POH p. 2-6 : 29,5 + 17,0 gal`);
    out('Débit (lot 14, E7, D16) : proportionnel à la puissance de combustion, 0,55 lb/ch/h au frein à 205 ch (non relu) ; masse et centrage suivis au carburant (partie « masse »)');
}

// --- Masse et centrage (lot 14, E7 ; R44WeightBalance.js : POH p. 6-4, 6-6, 2-3, 2-4) ---------------------------------
// Chargements (kg et gal) : centrage du POH ; le modèle reçoit masse, centrage et inertie en écarts au chargement par défaut
if (part('masse')) {
    out('\n=== Masse et centrage : cyclique de compensation, arrondi, faible G, collectif plein selon le chargement ===');
    const kg = (lb) => lb * LB;
    const L = (pilot, copilot, bagFront, main, aux) => ({ ...R44_DEFAULT_LOAD, pilot: kg(pilot), copilot: kg(copilot), baggageFront: kg(bagFront), fuelMain: main, fuelAux: aux });
    const loads = {
        'très avant (hors enveloppe)': L(250, 250, 100, 1, 0), 'avant, plein (dans l\'enveloppe au décollage)': L(220, 220, 100, 29.5, 17),
        'défaut': R44_DEFAULT_LOAD, 'pilote seul 150 lb, plein': L(150, 0, 0, 29.5, 17), 'pilote seul 120 lb, plein (hors enveloppe)': L(120, 0, 0, 29.5, 17),
    };
    const describe = (load) => { const c = r44Compute(load); return `${f0(c.kg)} kg à ${f1(c.arm)} / ${c.lateral.toFixed(1)} in${r44Check(load).problems.length ? ' (hors limites)' : ''}`; };
    for (const [name, load] of Object.entries(loads)) {
        const trim = (kt) => {
            const b = bench({ load, heightFt: 1000, ktas: kt });
            const st = { base: 0.5 }, target = b.object.position.y - 1.64 - b.ground, c = [];
            run(b, 30, () => {
                if (kt) { holdVs(b, 0, st); holdSpeed(b, kt, st); } else holdHeight(b, target, st);
                if (b.t > 20) c.push(b.model.cyclic.pitch);
            });
            return b.model.crashed ? NaN : c.reduce((x, y) => x + y, 0) / c.length;
        };
        const f = flare(null, true, { load });
        out(`${name}, ${describe(load)} : cyclique de compensation (+ = arrière) stationnaire ${trim(0).toFixed(3)}, 100 KIAS ${trim(100).toFixed(3)} ; `
            + `arrondi du POH : ${f.crashed ? `crash (${f.crashReason})` : `posé à ${f0(f.touch?.fpm)} ft/min, ${f1(f.touch?.gs)} kt`}, butée arrière ${f.stopTime.toFixed(2)} s`);
    }
    for (const [name, load] of [['léger (pilote 150 lb, 3 gal)', L(150, 0, 0, 3, 0)], ['défaut', R44_DEFAULT_LOAD], ['lourd (200 + 200 lb, 60 lb de bagages, plein)', L(200, 200, 60, 29.5, 17)]]) {
        const r = lowG({ kt: 100, response: 'none', assist: false, load });
        out(`faible G, ${name}, ${describe(load)}, 100 KIAS, poussée gardée : roulis pris ${f1(r.rollLowG)}° (vitesse maxi ${f0(r.rateMax)}°/s), crash : ${r.crashed}`);
    }
    for (const [name, load] of [['pilote 116 lb, 3 gal', L(116, 0, 0, 3, 0)], ['pilote 150 lb, 3 gal', L(150, 0, 0, 3, 0)]]) {
        const r = fullCollective({ heightFt: 10, seconds: 20, load });
        out(`collectif plein 20 s depuis 10 ft, ${name}, ${describe(load)} : ${JSON.stringify(r)}`);
    }
}

// --- Faible facteur de charge (POH p. 2-5, SN-11, HFH p. 11-13) -----------------------------------------------------
if (part('lowg')) {
    out('\n=== Faible facteur de charge : poussée sur le cyclique, 3 000 ft (POH p. 2-5, SN-11 : roulis, mast bumping) ===');
    const label = { none: 'poussée gardée, rien d\'autre', lateral: 'cyclique latéral à fond contre le roulis', aft: 'cyclique arrière doux d\'abord (POH p. 2-5)' };
    for (const kt of [80, 100]) for (const massKg of [726, 930, 1134]) for (const assist of [false, true]) for (const response of ['none', 'lateral', 'aft']) {
        if (assist && response === 'lateral') continue;
        const r = lowG({ massKg, kt, response, assist });
        out(`${kt} KIAS, ${massKg} kg, aide ${assist ? 'oui' : 'non'}, ${label[response]} : facteur de charge mini ${r.nMin.toFixed(2)}, `
            + `écart disque / mât maxi ${f1(r.flapMax)}° (rotor déchargé ${f1(r.flapLow)}°), roulis pris ${f1(r.rollLowG)}° (vitesse maxi ${f0(r.rateMax)}°/s, + = à gauche)`
            + `${r.reloaded !== null ? `, rechargé après ${f1(r.reloaded)} s` : ''}, contact rotor-mât maxi ${r.contactMax.toFixed(2)}${r.lead !== null ? ` (${r.lead.toFixed(2)} s avant le crash)` : ''}, crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`);
    }
    for (const kt of [60, 100, 120]) {
        const r = assisted({ kt });
        out(`aide en marche, ${kt} KIAS, 930 kg, manche tiré à fond 2 s, poussé à fond 2 s, lâché : facteur de charge mini ${r.nMin.toFixed(2)}, `
            + `écart maxi rotor déchargé ${f1(r.flapLow)}°, contact rotor-mât maxi ${r.contactMax.toFixed(2)}, crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`);
    }
    // Geste extrême (D41, décision de Milan du 11/12/2026) : manche en rond à fond, aide coupée ou en marche
    for (const assist of [false, true]) for (const massKg of [726, 930, 1134]) for (const period of [1, 2, 3, 4]) for (const turn of [1, -1]) {
        const r = stickCircle({ massKg, period, turn, kt: 100, assist, seconds: assist ? 12 : 8 });
        out(`manche en rond à fond, 100 KIAS, ${massKg} kg, aide ${assist ? 'oui' : 'non'}, tour en ${period} s, sens ${turn} : facteur de charge mini ${r.nMin.toFixed(2)}, `
            + `écart maxi rotor déchargé ${f1(r.flapLow)}°, contact rotor-mât maxi ${r.contactMax.toFixed(2)}${r.lead !== null ? ` (${r.lead.toFixed(2)} s avant le crash)` : ''}, `
            + `crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason}, à ${r.crashT.toFixed(2)} s)` : ''}`);
    }
}

// --- Roulis dynamique (SN-9 ; HFH p. 11-11 / 11-12) --------------------------------------------------------------------
if (part('roulis')) {
    out('\n=== Roulis dynamique : posé, patins retenus, « léger sur les patins », cyclique à droite tenu (SN-9 : collectif en bas l\'arrête, cyclique opposé seul non) ===');
    for (const roll of [-0.5, -1]) for (const [response, at] of [['none', 0], ['lower', 5], ['lower', 8], ['lower', 10], ['cyclic', 8], ['cyclic', 15]]) {
        const r = rollover({ roll, response, at });
        const what = response === 'none' ? 'rien' : response === 'lower' ? `collectif en bas à ${at}°` : `cyclique opposé seul à ${at}°`;
        out(`cyclique ${roll}, ${what} : inclinaison maxi ${f1(r.maxBank)}° (à droite), finale ${f1(r.finalBank)}°, crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`);
    }
    out('Renversement statique (centre de gravité au-delà du patin, géométrie du modèle, non relu) : 38,1°');
}

// --- Anneau tourbillonnaire (lot 14, E6 ; SN-22, HFH p. 11-9 / 11-10 : ≥ 300 ft/min, sous l'ETL, 20-100 % de puissance) ---
if (part('anneau')) {
    out('\n=== Anneau tourbillonnaire : descente depuis le stationnaire OGE à 5 000 ft sol (collectif jamais relevé une fois l\'anneau senti ; arrêt à l\'anneau installé) ===');
    for (const vsFpm of [-250, -400, -600, -800, -1200]) {
        out(`${-vsFpm} ft/min visés : ` + [0, 10, 20, 30].map((kt) => {
            const r = vrsDescent({ vsFpm, kt });
            return `${kt} kt : anneau ${r.vrs.toFixed(2)} (maxi ${r.vrsMax.toFixed(2)}${r.installed ? `, installé à ${f1(r.t)} s` : ''}), ${f0(r.fpm)} ft/min, collectif ${r.coll.toFixed(2)}`;
        }).join(' | '));
    }
    for (const massKg of [726, 930, 2500 * LB]) {
        const { pulled: p, held: h } = vrsPull({ massKg });
        out(`${f0(massKg)} kg, 800 ft/min puis collectif +0,25 : avant ${f0(p.before)} ft/min (anneau ${p.vrsBefore.toFixed(2)}, collectif `
            + `${p.coll.toFixed(2)}) ; 3 s après ${f0(p.at3)}, maxi ${f0(p.vyMin)}, après 10 s ${f0(p.vyEnd)} ft/min, rotor mini ${f1(p.rotorMin)} % `
            + `| collectif tenu : 3 s ${f0(h.at3)}, 10 s ${f0(h.vyEnd)} ft/min, rotor mini ${f1(h.rotorMin)} % (SN-22 : lever le collectif peut AUGMENTER la descente)`);
    }
    // (relecture d'E6 : toute levée garde une descente au moins égale tant que l'anneau tient ; l'anneau ne s'éteint qu'au
    // delà de 1,4 vh, état de moulinet)
    for (const massKg of [726, 930, 2500 * LB]) for (const vsFpm of [-800, -1200]) {
        out(`${f0(massKg)} kg, ${-vsFpm} ft/min, levées : ` + [0.05, 0.1, 0.12, 0.15, 0.2, 0.25].map((pull) => {
            const { pulled: p } = vrsPull({ vsFpm, pull, massKg });
            return `+${pull} : 3 s ${f0(p.at3)}, moindre descente dans l'anneau ${f0(p.vyMaxRing)} (avant ${f0(p.before)}), `
                + `anneau éteint à ${p.ringOut === null ? '—' : f0(p.ringOut)} (1,4 vh : ${f0(p.outFpm)}), rotor mini ${f1(p.rotorMin)} %`;
        }).join(' | '));
    }
    for (const mode of ['forward', 'vuichard']) {
        const r = vrsExit({ mode });
        out(`Sortie ${mode === 'forward' ? 'cyclique en avant' : 'de Vuichard (cyclique latéral, collectif +0,1)'} : anneau < 0,2 après ${f1(r.out)} s `
            + `(${f0(r.outKt)} kt), 8 s après ${f0(r.fpm)} ft/min, anneau ${r.vortexRing.toFixed(2)}`);
    }
    for (const massKg of [726, 930, 1134]) {
        const r = vrsAutorotation({ massKg });
        out(`${massKg} kg, descente verticale moteur coupé : anneau maxi ${r.vrsMax.toFixed(2)}, ${f0(r.vyMin)} ft/min, ${f1(r.hMax)} kt (HFH : pas d'anneau sans puissance)`);
    }
}

// --- Alarmes et régulateur (POH p. 2-2, 3-10, 3-11, 4-7, 7-6) --------------------------------------------------------
if (part('alarmes')) {
    out('\n=== Alarmes du régime rotor et régulateur ===');
    const b = bench({ massKg: 930, heightFt: 3000, ktas: 70 });
    const st = { base: 0.5 };
    run(b, 40, () => { holdVs(b, 0, st); holdSpeed(b, 70, st); });
    out(`Croisière 70 KIAS : moteur ${f1(b.sys.enginePercent)} %, rotor ${f1(b.model.rotorPercent)} % (POH p. 4-7 : régulateur 101-102 %)`);
    for (const [massKg, altFt] of [[930, 3000], [2500 * LB, 0], [2500 * LB, 2000], [2500 * LB, 4000], [2500 * LB, 4500]]) {
        const r = governorHover(massKg, altFt);
        out(`Stationnaire OGE tenu serré, ${f0(massKg)} kg, ${altFt} ft : rotor ${r.rotor.min.toFixed(2)}-${r.rotor.max.toFixed(2)} %, moteur `
            + `${r.engine.min.toFixed(2)}-${r.engine.max.toFixed(2)} %, poignée ${r.grip.min.toFixed(2)}-${r.grip.max.toFixed(2)}, crash ${r.crashed} (POH p. 2-2 : 101-102 %)`);
    }
    for (const massKg of [726, 930, 1134]) {
        const r = autorotationWarnings({ massKg });
        out(`Panne moteur à 70 KIAS, ${massKg} kg : collectif tenu : LOW RPM ${r.up.lowRpm}, klaxon ${r.up.horn} ; collectif en bas : LOW RPM `
            + `${r.down.lowRpm}, klaxon ${r.down.horn} (POH p. 3-11 : coupés), survitesse ${r.down.overspeed}${r.overspeedAt ? ` à ${f1(r.overspeedAt.rotor)} % après ${f1(r.overspeedAt.t)} s` : ''}, `
            + `rotor maxi ${f1(r.down.rotorMax)} % ; poignée ${r.grip0.toFixed(3)} -> ${r.grip.toFixed(3)} (régulateur inactif moteur arrêté)`);
    }
    for (const massKg of [726, 930, 2500 * LB]) {
        const r = fullCollective({ massKg });
        out(`Collectif à fond 8 s depuis le stationnaire à 10 ft, ${f0(massKg)} kg : klaxon LOW RPM à ${f1(r.hornAt)} s, rotor sous 80 % à `
            + `${f1(r.below80At)} s, mini ${f1(r.rotorMin)} %, hauteur maxi ${f0(r.maxFt)} ft, crash ${r.crashed ? `à ${f1(r.crashAt)} s (${r.crashReason})` : 'non'} (SN-10)`);
    }
}

// --- Décrochage du rotor (POH p. 4-11 : 80 % + 1 % par 1 000 ft) --------------------------------------------------------
if (part('decrochage')) {
    out('\n=== Décrochage du rotor à bas régime (POH p. 4-11 : 80 % + 1 % par 1 000 ft) ===');
    // Banc rotorStallRpm : stationnaire hors effet de sol, hauteur tenue au collectif, régime imposé qui baisse de 0,5 %/s
    for (const kg of [930, 2500 * LB]) {
        for (const ft of [0, 4000, 8000]) {
            const r = rotorStallRpm(kg, ft);
            out(`${f0(kg)} kg, ${ft} ft : début du décrochage ${f1(r.onset?.rotor)} % (collectif ${r.onset?.coll.toFixed(2)}), effondrement ${f1(r.collapse?.rotor)} % `
                + `(POH : ${80 + ft / 1000} %)`);
        }
    }
    const s24 = lowRpmStall({ massKg: 2500 * LB, kt: 60 });
    out(`2 500 lb, 60 KIAS, collectif tenu moteur coupé : décroché à ${f1(s24.stalled?.rotor)} % après ${f1(s24.stalled?.t)} s ; battement ${f1(s24.before.flap)}° -> ${f1(s24.stalled?.flap)}° vers l'arrière, `
        + `assiette ${f1(s24.before.pitch)}° -> ${f1(s24.stalled?.pitch)}° (SN-24 : disque en arrière, nez qui pique)`);
}

// --- Décrochage de pale reculante (lot 14, E4 ; Vne du jour : plaque du POH p. 2-9 ; HFH p. 11-10) ---------------------
if (part('pale')) {
    out('\n=== Décrochage de pale reculante (piqué stabilisé, 2 500 ft/min, atmosphère type ; Vne du jour : plaque p. 2-9, -10 KIAS > 2 200 lb) ===');
    const vneAt = (lb, ft) => r44Vne({ pressureAltitudeFt: ft, oatC: isa(ft * FT).temperature - 273.15, massLb: lb });
    for (const lb of [2200, 2500]) {
        const rows = [];
        for (const ft of [0, 2000, 4000, 6000, 8000, 10000]) {
            const vne = vneAt(lb, ft), o = retreatingOnset({ massKg: lb * LB, altFt: ft, from: Math.floor(vne / 5) * 5 - 5, to: Math.ceil(vne / 5) * 5 + 40 });
            rows.push(`${ft} ft : Vne ${f1(vne)}, début ${f1(o.kias)} KIAS (${Number.isFinite(o.kias) ? '+' + f1(o.kias - vne) : o.why})`);
        }
        out(`${lb} lb : ${rows.join(' | ')}`);
    }
    for (const ft of [0, 4000, 6000, 8000]) {
        const vne = vneAt(2500, ft), at = diveAt({ altFt: ft, kias: vne }), over = diveAt({ altFt: ft, kias: vne + 15 });
        out(`2 500 lb, ${ft} ft : à la Vne (${f1(at.ias)} KIAS) indicateur ${at.load.toFixed(4)}, décroché maxi ${at.stallMax.toFixed(2)} ; à Vne + 15 (${f1(over.ias)} KIAS) `
            + `indicateur ${over.load.toFixed(4)}, décroché ${over.stall.toFixed(2)} (maxi ${over.stallMax.toFixed(2)}), vibrations ${over.buffet.toFixed(2)}, rotor mini ${f1(over.rotorMin)} %`);
    }
    for (const ft of [4000, 6000, 8000]) {
        const kias = vneAt(2500, ft) + 15, a = retreatingFrozen({ altFt: ft, kias }), c = retreatingFrozen({ altFt: ft, kias, stall: false });
        const e = retreatingExit({ altFt: ft, kias }), h = retreatingExit({ altFt: ft, kias, drop: 0 });
        out(`2 500 lb, ${ft} ft, Vne + 15, commandes figées 1 s : assiette ${a.pitch.toFixed(2)}° (sans décrochage ${c.pitch.toFixed(2)}°), inclinaison à gauche ${a.bank.toFixed(2)}° (${c.bank.toFixed(2)}°) ; `
            + `collectif baissé de 0,15 : fini après ${f1(e.cleared)} s (décroché moyen sur 3 s ${e.stall.toFixed(3)} ; collectif tenu ${h.stall.toFixed(3)})`);
    }
}
