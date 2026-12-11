// Lot 14 : mesure du R44 (HeliModel + R44Systems, au banc, sans navigateur) contre le POH R44 II (RTR 462).
// Relevé de l'état du modèle AVANT le lot (docs/lot-14-r44.md, « Écarts mesurés ») ; à relancer après chaque étape.
//   node tools/mesure-r44.mjs            tout
//   node tools/mesure-r44.mjs plafonds   une partie : plafonds, vitesses, autorotation, arrondi, lacet, conso, lowg,
//                                        roulis, anneau, alarmes, decrochage
// Sources et pages : docs/lot-14-sources.md. Banc comme tests/helpers/aircraft-fingerprint.js (makeHeli) : sol plat,
// atmosphère type (ISA), régulateur et moteur réels, aide au stationnaire (réglage par défaut du jeu) ; pas de 1/120 s
// comme le jeu (PlaneControls), HeliModel sous-découpe à 1/240 s.
import { Object3D, Vector3 } from 'three';
import { HeliModel, R44_HELI } from '../js/HeliModel.js';
import { R44Systems } from '../js/R44Systems.js';
import { seededRandom } from '../js/Random.js';

const DT = 1 / 120;
const KT = 0.514444, FT = 0.3048, LB = 0.45359237;
const SKID = 1.64;                       // origine du modèle au-dessus du bas des patins (R44_SKID_HEIGHT)
const fpm = (vy) => vy / FT * 60;
const only = process.argv[2];
const part = (name) => !only || only === name;
const out = (...a) => console.log(...a);
const f0 = (v) => (Number.isFinite(v) ? v.toFixed(0) : String(v));
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : String(v));

// Banc : appareil en vol (heightFt au-dessus d'un sol plat à groundFt), à ktas nœuds vrais, cap nord ; masse en kg
function bench({ massKg = R44_HELI.mass, groundFt = 0, heightFt = 1000, ktas = 0, seed = 1, assist = true, onGround = false } = {}) {
    const object = new Object3D();
    const model = new HeliModel(object, { ...R44_HELI, mass: massKg });
    model.mass = massKg;
    const ground = groundFt * FT;
    model.groundHeight = () => ground;
    model.surfaceAt = () => 'asphalt';
    model.minAltitude = SKID;
    model.random = seededRandom(seed);
    const sys = new R44Systems();
    model.engine = sys;
    model.assists.heliStability = assist;
    if (onGround) {
        object.position.set(0, ground + SKID, 0);
        model.placeOnGround();
        model.restart(true);
        model.spinUp();
    } else {
        object.position.set(0, ground + SKID + heightFt * FT, 0);
        model.restart(false);
        model.velocity.set(0, 0, -ktas * KT);
        model.throttle = 0.5;
    }
    return { object, model, sys, ground, t: 0 };
}
function step(b) {
    b.model.step(DT);
    b.sys.update(DT, b.model.throttle);
    b.t += DT;
}
// pilot(b) appelé avant chaque pas ; rend false pour arrêter
function run(b, seconds, pilot) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n && !b.model.crashed; i++) {
        if (pilot && pilot(b) === false) break;
        step(b);
    }
}
const kias = (b) => b.model.indicatedSpeed / KT;
const agl = (b) => b.object.position.y - SKID - b.ground;     // hauteur du bas des patins (m)
const deg = (r) => r * 180 / Math.PI;
const bank = (b) => deg(Math.asin(new Vector3(1, 0, 0).applyQuaternion(b.object.quaternion).y));
const pitch = (b) => deg(Math.asin(new Vector3(0, 0, -1).applyQuaternion(b.object.quaternion).y));
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

// Régulateurs du pilote de test : collectif sur la hauteur ou le vario, cyclique (assiette par l'aide) sur l'IAS
function holdHeight(b, targetM, state) {
    const e = targetM - agl(b), vy = b.model.velocity.y;
    state.i = Math.max(-0.5, Math.min(0.5, (state.i ?? 0) + e * 0.02 * DT));
    b.model.throttle = Math.max(0, Math.min(1, (state.base ?? 0.6) + 0.08 * e - 0.12 * vy + state.i));
}
function holdVs(b, vsTarget, state) {
    const e = vsTarget - b.model.velocity.y;
    state.i = Math.max(-0.8, Math.min(0.8, (state.i ?? 0) + e * 0.05 * DT));
    b.model.throttle = Math.max(0, Math.min(1, (state.base ?? 0.5) + 0.06 * e + state.i));
}
function holdSpeed(b, target, state) {
    const e = kias(b) - target;
    state.si = Math.max(-0.6, Math.min(0.6, (state.si ?? 0) + 0.01 * e * DT));
    b.model.controls.pitch = Math.max(-1, Math.min(1, 0.04 * e + state.si));
}
// Puissance maxi continue : collectif levé jusqu'à l'admission pleine (205 ch au régime régulé, R44Systems), sans
// laisser le rotor sous 101 % (POH p. 2-2)
// (régime filtré sur 1 s : le régulateur oscille de ±1 % autour de 102 %)
function maxPower(b, st) {
    st.rf = (st.rf ?? b.model.rotorPercent) + (b.model.rotorPercent - (st.rf ?? b.model.rotorPercent)) * DT;
    const d = st.rf < 100.5 ? -0.04 : b.sys.throttle < 0.99 ? 0.03 : 0;
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + d * DT));
}
// Collectif réglé pour tenir un régime rotor (autorotation, POH p. 3-2 : 97-108 %)
function holdRotor(b, percent, state) {
    const r = b.model.rotorPercent, rate = (r - (state.prev ?? r)) / DT;
    state.prev = r;
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + ((r - percent) * 0.004 + rate * 0.02) * DT));
}

// --- Plafonds en stationnaire (POH p. 5-4, 5-5) -------------------------------------------------------------------
// Stationnaire tenu 25 s à une hauteur de patins donnée, sol à groundFt (ISA) ; possible si le rotor reste ≥ 101 %
// (POH p. 2-2 : mini moteur en marche ; au banc : moyenne ≥ 100,5 %, mini ≥ 99 % : le régulateur tient le MOTEUR à 102 %, le rotor suit à
// ~101-101,7 % selon le glissement des courroies) et la hauteur tenue. Plafond : plus haute altitude possible, par pas de 250 ft
function hoverAt(massKg, groundFt, skidFt) {
    const b = bench({ massKg, groundFt, heightFt: skidFt });
    const st = { base: 0.6 };
    const rotor = [], coll = [], err = [], ff = [];
    run(b, 25, () => {
        holdHeight(b, skidFt * FT, st);
        if (b.t > 15) { rotor.push(b.model.rotorPercent); coll.push(b.model.throttle); err.push(Math.abs(agl(b) - skidFt * FT)); ff.push(b.sys.fuelFlow); }
    });
    const ok = !b.model.crashed && mean(rotor) >= 100.5 && Math.min(...rotor) >= 99 && mean(err) < 0.5;
    return { ok, rotor: mean(rotor), coll: mean(coll), err: mean(err), grip: b.sys.grip, adm: b.sys.throttle, power: b.model.rotorPower, ff: mean(ff), crashed: b.model.crashed };
}
function ceiling(massKg, skidFt) {
    let best = null, last = null;
    for (let ft = 0; ft <= 20000; ft += 500) {
        const r = hoverAt(massKg, ft, skidFt);
        if (!r.ok) { last = { ft, ...r }; break; }
        best = { ft, ...r };
    }
    return { best, last };
}
if (part('plafonds')) {
    out('\n=== Plafonds en stationnaire, ISA (POH p. 5-4 HIGE à 2 ft de patins, p. 5-5 HOGE) ===');
    for (const [label, kg] of [['2 500 lb (1 134 kg, masse maxi)', 2500 * LB], ['930 kg (masse du jeu)', 930], ['2 100 lb (953 kg)', 2100 * LB]]) {
        const ige = ceiling(kg, 2), oge = ceiling(kg, 400);
        out(`${label} : HIGE ${ige.best ? ige.best.ft : '< 0'} ft (rotor ${f1(ige.best?.rotor)} %, collectif ${ige.best?.coll?.toFixed(2)}, `
            + `admission ${ige.best?.adm?.toFixed(2)}) ; échec à ${ige.last?.ft} ft (rotor ${f1(ige.last?.rotor)} %, collectif ${ige.last?.coll?.toFixed(2)}) | `
            + `HOGE ${oge.best ? oge.best.ft : '< 0'} ft (rotor ${f1(oge.best?.rotor)} %, admission ${oge.best?.adm?.toFixed(2)}) ; échec à ${oge.last?.ft} ft (rotor ${f1(oge.last?.rotor)} %, collectif ${oge.last?.coll?.toFixed(2)})`);
    }
    const sl = hoverAt(2500 * LB, 0, 2), slo = hoverAt(2500 * LB, 0, 400);
    out(`Puissance rotor au niveau de la mer, 2 500 lb : IGE ${f0(sl.power / 745.7)} ch, OGE ${f0(slo.power / 745.7)} ch (moteur : 205 ch continus, 245 ch 5 min, POH p. 1-5)`);
    out('POH : HIGE 2 500 lb jour standard ~8 800 ft (lecture d\'abaque p. 5-4 ; site de l\'éditeur 8 950 ft) ; HOGE ~4 200-4 600 ft (p. 5-5 ; brochure 4 500 ft)');
}

// --- Vitesses : VH (vitesse maxi en palier à la puissance maxi continue), Vy, Vne (POH p. 2-1, 2-9, 4-1, 5-7) -------------
// Palier tenu au collectif, vitesse au cyclique ; puissance maxi continue : poignée à 1 et régime ≥ 101 %
function levelAt(massKg, target, altFt = 1000) {
    const b = bench({ massKg, heightFt: altFt, ktas: target });
    const st = { base: 0.5 };
    const rotor = [], ias = [], vy = [], pw = [], ff = [], coll = [];
    run(b, 50, () => {
        holdVs(b, 0, st);
        holdSpeed(b, target, st);
        if (b.t > 35) { rotor.push(b.model.rotorPercent); ias.push(kias(b)); vy.push(b.model.velocity.y); pw.push(b.model.rotorPower); ff.push(b.sys.fuelFlow); coll.push(b.model.throttle); }
    });
    return { ok: !b.model.crashed && Math.min(...rotor) >= 100 && Math.abs(mean(vy)) < 0.3 && Math.abs(mean(ias) - target) < 3,
        rotor: Math.min(...rotor), ias: mean(ias), vy: mean(vy), hp: mean(pw) / 745.7, ff: mean(ff), coll: mean(coll), grip: b.sys.grip };
}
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
    // Puissance maxi (pleine admission, POH p. 1-5 : 205 ch continus) à vitesse tenue : vario ; VH = vitesse où il passe
    // par zéro (POH p. 5-7 : VH 109 / 108 KTAS à 2 500 lb) ; montée à Vy 55 KIAS (POH p. 4-1)
    for (const kg of [2500 * LB, 930]) {
        const rows = [];
        let vh = null, prev = null, roc55 = null;
        for (let v = 40; v <= 130; v += 5) {
            const b = bench({ massKg: kg, heightFt: 3000, ktas: v });
            const st = {}, vys = [], tas = [];
            let why = null;
            b.model.addEventListener('crash', (ev) => { why = ev.reason; });
            run(b, 90, () => { maxPower(b, st); holdSpeed(b, v, st); if (b.t > 70) { vys.push(b.model.velocity.y); tas.push(b.model.airspeed / KT); } });
            const vz = fpm(mean(vys));
            if (v === 55) roc55 = vz;
            if (prev && prev.vz > 0 && vz <= 0) vh = prev.v + (v - prev.v) * prev.vz / (prev.vz - vz);
            rows.push(why ? `${v}: crash à ${f0(b.t)} s (${why})` : `${v}: ${f0(vz)} (rotor ${f1(b.model.rotorPercent)} %, coll. ${b.model.throttle.toFixed(2)})`);
            prev = { v, vz };
        }
        out(`${f0(kg)} kg, puissance maxi, vario (ft/min) selon KIAS : ${rows.join(' | ')}`);
        out(`  -> VH ≈ ${vh ? f0(vh) : '?'} KIAS vers 3 000 ft (POH p. 5-7 : 109 / 108 KTAS) ; montée à 55 KIAS ${f0(roc55)} ft/min (site de l'éditeur : « plus de 1 000 ft/min », non approuvé)`);
    }
    // Piqué : vitesse atteinte, rien ne se passe au-delà de Vne (pas de décrochage de pale reculante)
    const b = bench({ massKg: 930, heightFt: 6000, ktas: 100 });
    let maxIas = 0;
    run(b, 40, () => { b.model.controls.pitch = -0.6; b.model.throttle = 0.7; maxIas = Math.max(maxIas, kias(b)); });
    out(`Piqué (cyclique en avant, collectif 0,7, 930 kg) : ${f0(maxIas)} KIAS atteints, crash : ${b.model.crashed} (Vne 130 KIAS ; le modèle n'a ni décrochage de pale reculante ni alarme)`);
}

// --- Autorotation (POH p. 3-2, 3-3) ---------------------------------------------------------------------------------
function autorotation({ massKg, target = 70, rotorHold = null, heightFt = 6000 }) {
    const b = bench({ massKg, heightFt, ktas: target });
    const st = { base: 0.5 };
    run(b, 10, () => { holdVs(b, 0, st); holdSpeed(b, target, st); });
    const yaw0 = b.model._currentHeading();
    b.sys.setKey(0);                                        // moteur coupé (clé sur OFF)
    const rotor = [], ias = [], vy = [], coll = [];
    let yaw1 = null;
    run(b, 60, () => {
        if (b.t > 10 + 1 && yaw1 === null) yaw1 = b.model._currentHeading();
        if (rotorHold === null || b.t < 14) b.model.throttle = Math.max(0, b.model.throttle - DT / 1.5);
        else holdRotor(b, rotorHold, st);
        holdSpeed(b, target, st);
        if (b.t > 40) { rotor.push(b.model.rotorPercent); ias.push(kias(b)); vy.push(b.model.velocity.y); coll.push(b.model.throttle); }
    });
    const r = { rotorMin: Math.min(...rotor), rotorMax: Math.max(...rotor), rotor: mean(rotor), ias: mean(ias), fpm: fpm(mean(vy)), coll: mean(coll), crashed: b.model.crashed };
    r.glide = r.ias * 6076.12 / 60 / -r.fpm;
    r.yaw1 = deg(yaw1 - yaw0);
    return r;
}
const sayAuto = (r) => `rotor ${f1(r.rotorMin)}-${f1(r.rotorMax)} % (moy. ${f1(r.rotor)}), ${f0(r.ias)} KIAS, ${f0(r.fpm)} ft/min, finesse ${f1(r.glide)}, collectif ${r.coll.toFixed(2)}`;
if (part('autorotation')) {
    out('\n=== Autorotation, moteur coupé (POH p. 3-2 : 70 KIAS, rotor 97-108 % au collectif ; p. 3-3) ===');
    for (const kg of [1600 * LB, 930, 2500 * LB]) {
        out(`${f0(kg)} kg, 70 KIAS, collectif en bas : ${sayAuto(autorotation({ massKg: kg }))}`);
        out(`${f0(kg)} kg, 70 KIAS, collectif réglé sur 102 % : ${sayAuto(autorotation({ massKg: kg, rotorHold: 102 }))}`);
    }
    for (const kg of [930, 2500 * LB]) {
        out(`${f0(kg)} kg, taux mini (55 KIAS, rotor 90 %) : ${sayAuto(autorotation({ massKg: kg, target: 55, rotorHold: 90 }))} (POH ~1 350 ft/min, finesse ~4)`);
        out(`${f0(kg)} kg, plané maxi (90 KIAS, rotor 90 %) : ${sayAuto(autorotation({ massKg: kg, target: 90, rotorHold: 90 }))} (POH finesse ~4,7)`);
    }
    out('Vne en autorotation : 100 KIAS (POH p. 2-1), 30 KIAS de moins que la plaque (p. 2-9) : rien dans le modèle');
}

// --- Arrondi de l'autorotation (POH p. 3-2 : arrondi au cyclique vers 40 ft, cyclique en avant vers 8 ft, collectif
// levé juste avant le toucher) ----------------------------------------------------------------------------------------
// P : hauteur de début d'arrondi h1 (ft), cyclique p (aide : 1 = 30° à cabrer), remise à plat h2, collectif levé sous h3
// en rate s
function flare(massKg, withFlare = true, P = { h1: 40, p: 0.55, h2: 8, h3: 4, rate: 0.6 }) {
    const b = bench({ massKg, heightFt: 1500, ktas: 70 });
    const st = { base: 0.5 };
    run(b, 8, () => { holdVs(b, 0, st); holdSpeed(b, 70, st); });
    b.sys.setKey(0);
    let touch = null, impact = 0;
    b.model.addEventListener('touchdown', (e) => { touch ??= { impact: e.impact, gs: Math.hypot(b.model.velocity.x, b.model.velocity.z) / KT, rotor: b.model.rotorPercent, t: b.t }; });
    let crashReason = null;
    b.model.addEventListener('crash', (e) => { crashReason = e.reason; });
    let phase = 'plané';
    run(b, 120, () => {
        const h = agl(b) / FT;
        if (touch) return false;
        if (h < 1) impact = Math.max(impact, -b.model.velocity.y);
        if (phase === 'plané') {
            if (b.t < 12) b.model.throttle = Math.max(0, b.model.throttle - DT / 1.5);
            else holdRotor(b, 102, st);
            holdSpeed(b, 70, st);
            if (withFlare && h < P.h1) phase = 'arrondi';
        } else if (phase === 'arrondi') {
            b.model.controls.pitch = P.p;                      // (aide : assiette visée, 1 = 30° à cabrer)
            if (h < P.h2) phase = 'remise à plat';
        } else {
            b.model.controls.pitch = 0;
            if (h < P.h3) b.model.throttle = Math.min(1, b.model.throttle + DT / P.rate);   // collectif levé avant le toucher
        }
    });
    return { touch, crashed: b.model.crashed, crashReason, impact, gs: Math.hypot(b.model.velocity.x, b.model.velocity.z) / KT };
}
if (part('arrondi')) {
    out('\n=== Arrondi de l\'autorotation (POH p. 3-2 : 40 ft, 8 ft, collectif juste avant le toucher) ===');
    // (réglages trouvés par balayage le 11/12/2026 : à 40 ft, seul un cabré de 30° pose sans casse, à 45-50 kt sol)
    const procs = [['sans arrondi', false, undefined], ['POH : 40 ft, 16° à cabrer, 8 ft', true, undefined],
        ['40 ft, 30° à cabrer, 15 ft', true, { h1: 40, p: 1, h2: 15, h3: 3, rate: 0.6 }],
        ['100 ft, 9° à cabrer, 8 ft', true, { h1: 100, p: 0.3, h2: 8, h3: 3, rate: 0.3 }]];
    for (const kg of [930, 2500 * LB]) {
        for (const [label, withFlare, P] of procs) {
            const r = flare(kg, withFlare, P);
            out(`${f0(kg)} kg, ${label} : ${r.touch ? `toucher ${f0(r.touch.impact / FT * 60)} ft/min, ${f0(r.touch.gs)} kt sol, rotor ${f1(r.touch.rotor)} %` : `contact à ${f0(r.impact / FT * 60)} ft/min`}, `
                + `crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`);
        }
    }
}

// --- Lacet à la panne moteur (POH p. 3-1 : nez à gauche) et couple transmis --------------------------------------------
if (part('lacet')) {
    out('\n=== Lacet à la panne moteur, collectif tenu (POH p. 3-1 : « nose left yaw ») ===');
    // Commandes figées à leur position d'équilibre (aide coupée au moment de la panne : ni pied ni cyclique corrigés),
    // comparées au même vol sans panne
    for (const kt of [0, 60]) {
        const yaw = {};
        for (const fail of [false, true]) {
            const b = bench({ massKg: 930, heightFt: 3000, ktas: kt });
            const st = { base: 0.6 };
            run(b, 20, () => { kt ? holdVs(b, 0, st) : holdHeight(b, 3000 * FT, st); if (kt) holdSpeed(b, kt, st); });
            const h0 = b.model._currentHeading(), coll = b.model.throttle;
            const c = b.model.controls;
            b.model.assists.heliStability = false;
            c.pitch = b.model.cyclic.pitch; c.roll = b.model.cyclic.roll; c.yaw = b.model.pedal;
            if (fail) b.sys.setKey(0);
            const at = {}, t0 = b.t;
            run(b, 3.01, () => {
                b.model.throttle = coll;
                for (const s of [0.25, 0.5, 1, 2, 3]) if (at[s] === undefined && b.t - t0 >= s - 1e-6) at[s] = deg(b.model._currentHeading() - h0);
            });
            yaw[fail ? 'panne' : 'sans'] = at;
        }
        const say = (at) => Object.entries(at).map(([s, v]) => `${s} s : ${v > 0 ? '+' : ''}${f1(v)}°`).join(', ');
        out(`${kt} kt, 930 kg, commandes figées : panne ${say(yaw.panne)} | sans panne ${say(yaw.sans)} (+ = à gauche ; HeliModel applique au fuselage le couple aérodynamique du rotor, pas le couple transmis)`);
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
    out(`Réservoirs du jeu : ${s.fuel.map((x) => x.toFixed(1)).join(' + ')} gal au départ ; utilisables POH p. 2-6 : 29,5 + 17,0 gal (le jeu : 29,5 + 17,2)`);
    out('Masse de l\'appareil : constante (R44_HELI.mass, 930 kg) ; le carburant brûlé ne l\'allège pas ; pas de centrage');
}

// --- Faible facteur de charge (POH p. 2-5, SN-11) ---------------------------------------------------------------------
function pushover(assist, lateral = 0) {
    const b = bench({ massKg: 930, heightFt: 3000, ktas: 100 });
    const st = { base: 0.5 };
    run(b, 15, () => { holdVs(b, 0, st); holdSpeed(b, 100, st); });
    const trim = { pitch: b.model.cyclic.pitch, roll: b.model.cyclic.roll, yaw: b.model.pedal };
    if (!assist) { b.model.assists.heliStability = false; b.model.controls.yaw = trim.yaw; }
    let nMin = Infinity, bankMax = 0, lowG = 0, crashReason = null;
    b.model.addEventListener('crash', (e) => { crashReason = e.reason; });
    const t0 = b.t, bank0 = bank(b);
    run(b, 6, () => {
        const t = b.t - t0;
        // (aide : -1 = assiette visée -30° ; sans aide : cyclique en avant de 0,5 de sa course pendant 1 s)
        b.model.controls.pitch = assist ? (t < 1.5 ? -1 : 0) : trim.pitch + (t < 1 ? -0.5 : 0);
        b.model.controls.roll = (assist ? 0 : trim.roll) + (lateral && t > 0.8 && t < 2.5 ? lateral : 0);
        nMin = Math.min(nMin, b.model.loadFactor);
        bankMax = Math.max(bankMax, Math.abs(bank(b) - bank0));
        lowG = Math.max(lowG, b.model.lowG);
    });
    return { nMin, bankMax, lowG, crashed: b.model.crashed, crashReason };
}
if (part('lowg')) {
    out('\n=== Faible facteur de charge : poussée sur le cyclique à 100 KIAS (POH p. 2-5, SN-11 : roulis, mast bumping) ===');
    for (const assist of [true, false]) {
        for (const lateral of [0, 1]) {
            const r = pushover(assist, lateral);
            out(`aide ${assist ? 'oui' : 'non'}, ${lateral ? 'cyclique latéral à fond pendant le faible G' : 'sans geste latéral'} : facteur de charge mini ${r.nMin.toFixed(2)}, `
                + `roulis pris ${f0(r.bankMax)}°, ${f1(r.lowG)} s sous 0,25 g, crash : ${r.crashed}${r.crashReason ? ` (${r.crashReason})` : ''}`);
        }
    }
}

// --- Roulis dynamique au sol (SN-9 ; FAA-H-8083-21B ch. 11) ------------------------------------------------------------
if (part('roulis')) {
    out('\n=== Roulis dynamique : posé, collectif « léger sur les patins », cyclique latéral (SN-9 : collectif en bas l\'arrête) ===');
    for (const [label, lower] of [['cyclique à droite tenu', false], ['cyclique à droite puis collectif en bas à 8°', true]]) {
        const b = bench({ massKg: 930, onGround: true });
        let maxBank = 0, crashReason = null, lowered = false, lifted = false;
        b.model.addEventListener('crash', (e) => { crashReason = e.reason; });
        b.model.addEventListener('liftoff', () => { lifted = true; });
        run(b, 3, () => { b.model.throttle = 0; });
        run(b, 8, () => {
            if (!lowered) b.model.throttle = Math.min(0.62, b.model.throttle + DT * 0.3);
            b.model.controls.roll = -1;                                   // (- = à droite)
            const k = Math.abs(bank(b));
            maxBank = Math.max(maxBank, k);
            if (lower && k > 8) lowered = true;
            if (lowered) b.model.throttle = Math.max(0, b.model.throttle - DT * 2);
        });
        out(`${label} : inclinaison maxi ${f1(maxBank)}°, décollé : ${lifted}, crash : ${b.model.crashed}${crashReason ? ` (${crashReason})` : ''} (renversement du modèle : 32° fixes, non relu)`);
    }
}

// --- Anneau tourbillonnaire (SN-22 ; FAA-H-8083-21B ch. 11 : ≥ 300 ft/min, < translation, 20-100 % de puissance) --------
if (part('anneau')) {
    out('\n=== Anneau tourbillonnaire : descente verticale depuis le stationnaire OGE à 5 000 ft sol ===');
    for (const [label, vsFpm, pull] of [['descente 800 ft/min puis collectif levé', -800, true], ['descente 1 500 ft/min puis collectif levé', -1500, true]]) {
        const b = bench({ massKg: 930, heightFt: 5000 });
        const st = { base: 0.55 };
        run(b, 15, () => holdVs(b, 0, st));
        const coll = [];
        run(b, 15, () => { holdVs(b, vsFpm * FT / 60, st); coll.push(b.model.throttle); });
        const vrsBefore = b.model.vortexRing, vyBefore = fpm(b.model.velocity.y), collBefore = b.model.throttle;
        let vyMin = 0, vrsMax = 0;
        if (pull) run(b, 10, () => { b.model.throttle = Math.min(1, collBefore + 0.25); vyMin = Math.min(vyMin, fpm(b.model.velocity.y)); vrsMax = Math.max(vrsMax, b.model.vortexRing); });
        out(`${label} : avant ${f0(vyBefore)} ft/min, anneau ${vrsBefore.toFixed(2)}, collectif ${collBefore.toFixed(2)} ; collectif +0,25 : `
            + `descente maxi ${f0(vyMin)} ft/min, anneau maxi ${vrsMax.toFixed(2)}, après 10 s ${f0(fpm(b.model.velocity.y))} ft/min `
            + `(SN-22 : lever le collectif peut AUGMENTER la descente ; FAA : jusqu'à ~6 000 ft/min)`);
        // Sortie : cyclique en avant
        const b2 = bench({ massKg: 930, heightFt: 5000 });
        const st2 = { base: 0.55 };
        run(b2, 15, () => holdVs(b2, 0, st2));
        run(b2, 15, () => holdVs(b2, vsFpm * FT / 60, st2));
        const c2 = b2.model.throttle;
        run(b2, 8, () => { b2.model.throttle = c2; b2.model.controls.pitch = -0.4; });
        out(`  sortie cyclique en avant 8 s : ${f0(kias(b2))} KIAS, ${f0(fpm(b2.model.velocity.y))} ft/min, anneau ${b2.model.vortexRing.toFixed(2)}`);
    }
}

// --- Alarmes et régulateur (POH p. 3-10, 3-11, 7-6) --------------------------------------------------------------------
if (part('alarmes')) {
    out('\n=== Alarmes du régime rotor et régulateur ===');
    const b = bench({ massKg: 930, heightFt: 3000, ktas: 70 });
    const st = { base: 0.5 };
    run(b, 40, () => { holdVs(b, 0, st); holdSpeed(b, 70, st); });
    out(`Croisière 70 KIAS : moteur ${f1(b.sys.enginePercent)} %, rotor ${f1(b.model.rotorPercent)} % (POH p. 4-7 : régulateur 101-102 %)`);
    b.sys.setKey(0);
    let at97 = null;
    run(b, 6, () => { b.model.throttle = 0.5; if (at97 === null && b.sys.warnings.lowRpm) at97 = b.model.rotorPercent; });
    run(b, 0.2, () => { b.model.throttle = 0; });
    const w = b.sys.warnings;
    out(`Moteur coupé : voyant LOW RPM à ${f1(at97)} % ; collectif en bas, rotor ${f1(b.model.rotorPercent)} % : voyant ${w.lowRpm}, klaxon ${w.lowRpmHorn} `
        + '(POH p. 3-11 : klaxon ET voyant coupés collectif en bas)');
    run(b, 20, () => { b.model.throttle = 0; holdSpeed(b, 70, st); });
    const hi = b.model.rotorPercent, keys = Object.keys(b.sys.warnings);
    out(`Autorotation collectif en bas : rotor ${f1(hi)} % ; alarmes du jeu : ${keys.join(', ')} ; avertisseur de survitesse (POH p. 3-11 : modulation vers 108 %) : ${keys.some((k) => /high/i.test(k)) ? 'oui' : 'absent'}`);
}

// --- Décrochage du rotor (POH p. 4-11 : 80 % + 1 % par 1 000 ft) --------------------------------------------------------
if (part('decrochage')) {
    out('\n=== Décrochage du rotor à bas régime ===');
    // HeliModel : bladeStall = smoothstep(Ω/Ω100, 0,62, 0,82), indépendant de l'altitude et de l'incidence des pales
    const s = (x) => { const t = Math.max(0, Math.min(1, (x - 0.62) / 0.2)); return t * t * (3 - 2 * t); };
    out(`Facteur de traction du modèle : 90 % ${s(0.9).toFixed(2)}, 85 % ${s(0.85).toFixed(2)}, 80 % ${s(0.8).toFixed(2)}, 75 % ${s(0.75).toFixed(2)}, 70 % ${s(0.7).toFixed(2)} `
        + '(même valeur à toute altitude) ; POH p. 4-11 : décrochage catastrophique possible sous 80 % + 1 % par 1 000 ft (88 % à 8 000 ft)');
}
