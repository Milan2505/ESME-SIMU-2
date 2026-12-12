// Arrondi de l'autorotation du R44 sur la grille de chargements de l'enveloppe (lot 14, E7 ; banc flare de
// tests/helpers/r44-perf.js, mêmes critères que tests/perf-r44.test.js : < 360 ft/min, < 15 kt sol, rotor ≥ 90 %,
// assiette ±5°, D8), avec la limite du modèle (flareArrest : hauteur où le cyclique en butée arrière dès 40 ft arrête la
// descente). Usage : node tools/arrondi-r44.mjs ['{"réglage": valeur, ...}' ['{"constante du R44": valeur, ...}' [trace]]]
// (réglages de FLARE_POH à essayer, constantes de R44_HELI à essayer, en degrés pour les angles ; « trace » : déroulé de
// l'arrondi du chargement par défaut).
// Hors de la suite de tests (décision de Milan du 12/12/2026, « Banc d'E3 + récit ») : la grille et le chargement « avant »
// se mesurent ici, récit « Arrondi du R44 au centrage avant : course du cyclique en plané » (docs/lot-14-r44.md). Mesure
// du 12/12/2026, loi d'E3 : 33 échecs sur 54 (« avant » et 32 de la grille), descente arrêtée sous 8 ft au plus tôt : 36
import { flare, flareArrest, flareGrid } from '../tests/helpers/r44-perf.js';
import { R44_HELI } from '../js/HeliModel.js';
import { r44Compute } from '../js/R44WeightBalance.js';

const gains = process.argv[2] ? JSON.parse(process.argv[2]) : {};
const over = process.argv[3] ? JSON.parse(process.argv[3]) : {};
const angles = /Pitch|Roll|Stop|Tilt|Blowback/;
const aircraft = { ...R44_HELI, ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, angles.test(k) ? v * Math.PI / 180 : v])) };
const f0 = (x) => x.toFixed(0), f1 = (x) => x.toFixed(1);
if (process.argv[4] === 'trace') {
    flare(930, true, { ...gains, aircraft, trace: (s) => console.log(`${f1(s.t)} s ${s.phase} : ${f1(s.h)} ft, ${f0(s.fpm)} ft/min, ${f1(s.gs)} kt, `
        + `assiette ${f1(s.pitch)}°, manche ${s.stick.toFixed(2)}, cyclique ${s.cyclic.toFixed(2)}, collectif ${s.collective.toFixed(2)}, rotor ${f1(s.rotor)} %`) });
    process.exit(0);
}
const ok = (r) => r.touch && !r.crashed && r.touch.fpm < 360 && r.touch.gs < 15 && r.touch.rotor >= 90 && Math.abs(r.touch.pitch) < 5;
const show = (r) => (r.touch ? `${f0(r.touch.fpm)} ft/min, ${f1(r.touch.gs)} kt, ${f1(r.touch.pitch)}°, rotor ${f0(r.touch.rotor)} %` : `crash : ${r.crashReason}`)
    + ` (rotor ${f0(r.minRotor)}-${f0(r.maxRotor)} %, à 8 ft ${r.at8 ? `${f0(r.at8.gs)} kt, ${f0(r.at8.fpm)} ft/min, ${f0(r.at8.pitch)}°` : '-'}, butée ${r.stopTime.toFixed(2)} s)`;
// chargement « avant » de tests/perf-r44.test.js (92,8 in), hors de la grille
const LB = 0.45359237, avant = { pilot: 220 * LB, copilot: 220 * LB, rearRight: 0, rearLeft: 0, baggageFront: 100 * LB, baggageRear: 0, fuelMain: 29.5, fuelAux: 17 };
const cases = [{ kg: 930, what: '930 kg (E3)' }, { kg: 1134, what: '1 134 kg (E3)' },
    { load: avant, what: `${f0(r44Compute(avant).kg)} kg, chargement « avant » (${r44Compute(avant).arm.toFixed(1)} in)` },
    ...flareGrid().map(({ load, what }) => ({ load, what: `${f0(r44Compute(load).kg)} kg, ${what}` }))];
let failed = 0, low = 0;
const t0 = Date.now();
for (const { kg = null, load = null, what } of cases) {
    const r = flare(kg, true, { ...gains, load, aircraft }), a = flareArrest(kg, { load, aircraft });
    if (!ok(r)) failed++;
    if (a.heightFt < 8) low++;
    console.log(`${ok(r) ? 'ok   ' : 'ÉCHEC'} ${what} : ${show(r)} ; descente arrêtée au plus tôt à ${f1(a.heightFt)} ft, ${f0(a.gs)} kt`);
}
console.log(`${failed} échecs sur ${cases.length} ; descente arrêtée sous 8 ft au plus tôt : ${low} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
