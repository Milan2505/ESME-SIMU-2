// Banc de performances du Robinson R44 II (lot 14) : HeliModel + R44Systems réels, sans navigateur, comme
// tests/helpers/c172-perf.js pour le Cessna. Procédures de mesure partagées par tests/perf-r44.test.js (contre le POH)
// et par tools/mesure-r44.mjs (affichage des écarts, docs/lot-14-r44.md) ; sources et pages : docs/lot-14-sources.md
// (POH R44 II, RTR 462, abrégé « POH p. x »).
// Banc : sol plat, atmosphère type (ISA) avec écart de température (deltaT), régulateur et moteur réels, aide au
// stationnaire en marche (réglage par défaut du jeu) sauf mention ; pas de 1/120 s comme le jeu (PlaneControls),
// HeliModel sous-découpe à 1/240 s. Masse : propriété de l'instance (model.mass), l'objet R44_HELI n'est pas copié.
import { Object3D, Vector3 } from 'three';
import { HeliModel, R44_HELI } from '../../js/HeliModel.js';
import { R44Systems } from '../../js/R44Systems.js';
import { seededRandom } from '../../js/Random.js';

export const DT = 1 / 120;
export const KT = 0.514444, FT = 0.3048, LB = 0.45359237;
export const SKID = 1.64;                       // origine du modèle au-dessus du bas des patins (R44_SKID_HEIGHT)
export const fpm = (vy) => vy / FT * 60;
export const deg = (r) => r * 180 / Math.PI;
export const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

// Résultats mémorisés : une mesure n'est faite qu'une fois par exécution des tests
const memo = new Map();
export const once = (key, compute) => { if (!memo.has(key)) memo.set(key, compute()); return memo.get(key); };

// Banc : appareil en vol (heightFt au-dessus d'un sol plat à groundFt), à ktas nœuds vrais, cap nord ; masse en kg ;
// deltaT : écart de température à l'atmosphère type (K)
export function bench({ massKg = R44_HELI.mass, groundFt = 0, heightFt = 1000, ktas = 0, seed = 1, assist = true, onGround = false, deltaT = 0 } = {}) {
    const object = new Object3D();
    const model = new HeliModel(object);
    model.mass = massKg;
    model.temperatureOffset = deltaT;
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
export function step(b) {
    b.model.step(DT);
    b.sys.update(DT, b.model.throttle);
    b.t += DT;
}
// pilot(b) appelé avant chaque pas ; rend false pour arrêter
export function run(b, seconds, pilot) {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n && !b.model.crashed; i++) {
        if (pilot && pilot(b) === false) break;
        step(b);
    }
}
export const kias = (b) => b.model.indicatedSpeed / KT;
export const agl = (b) => b.object.position.y - SKID - b.ground;     // hauteur du bas des patins (m)
export const bank = (b) => deg(Math.asin(new Vector3(1, 0, 0).applyQuaternion(b.object.quaternion).y));
export const pitch = (b) => deg(Math.asin(new Vector3(0, 0, -1).applyQuaternion(b.object.quaternion).y));

// Régulateurs du pilote de test : collectif sur la hauteur ou le vario, cyclique (assiette par l'aide) sur l'IAS
export function holdHeight(b, targetM, state) {
    const e = targetM - agl(b), vy = b.model.velocity.y;
    state.i = Math.max(-0.5, Math.min(0.5, (state.i ?? 0) + e * 0.02 * DT));
    b.model.throttle = Math.max(0, Math.min(1, (state.base ?? 0.6) + 0.08 * e - 0.12 * vy + state.i));
}
export function holdVs(b, vsTarget, state) {
    const e = vsTarget - b.model.velocity.y;
    state.i = Math.max(-0.8, Math.min(0.8, (state.i ?? 0) + e * 0.05 * DT));
    b.model.throttle = Math.max(0, Math.min(1, (state.base ?? 0.5) + 0.06 * e + state.i));
}
export function holdSpeed(b, target, state) {
    const e = kias(b) - target;
    state.si = Math.max(-0.6, Math.min(0.6, (state.si ?? 0) + 0.01 * e * DT));
    b.model.controls.pitch = Math.max(-1, Math.min(1, 0.04 * e + state.si));
}
// Puissance maxi continue : collectif levé jusqu'à l'admission pleine (205 ch au régime régulé, R44Systems), sans
// laisser le rotor sous 101 % (POH p. 2-2)
// (régime filtré sur 1 s : le régulateur oscille de ±1 % autour de 102 %)
export function maxPower(b, st) {
    st.rf = (st.rf ?? b.model.rotorPercent) + (b.model.rotorPercent - (st.rf ?? b.model.rotorPercent)) * DT;
    const d = st.rf < 100.5 ? -0.04 : b.sys.throttle < 0.99 ? 0.03 : 0;
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + d * DT));
}
// Collectif réglé pour tenir un régime rotor (autorotation, POH p. 3-2 : 97-108 %)
export function holdRotor(b, percent, state) {
    const r = b.model.rotorPercent, rate = (r - (state.prev ?? r)) / DT;
    state.prev = r;
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + ((r - percent) * 0.004 + rate * 0.02) * DT));
}

// --- Plafonds en stationnaire (POH p. 5-4, 5-5) -------------------------------------------------------------------
// Stationnaire tenu 25 s à une hauteur de patins donnée, sol à groundFt (ISA) ; possible si le rotor reste ≥ 101 %
// (POH p. 2-2 : mini moteur en marche ; au banc : moyenne ≥ 100,5 %, mini ≥ 99 % : le régulateur tient le MOTEUR à 102 %, le rotor suit à
// ~101-101,7 % selon le glissement des courroies) et la hauteur tenue. Plafond : plus haute altitude possible, par pas de 250 ft
export function hoverAt(massKg, groundFt, skidFt) {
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
export function ceiling(massKg, skidFt) {
    let best = null, last = null;
    for (let ft = 0; ft <= 20000; ft += 500) {
        const r = hoverAt(massKg, ft, skidFt);
        if (!r.ok) { last = { ft, ...r }; break; }
        best = { ft, ...r };
    }
    return { best, last };
}

// --- Vitesses en palier (POH p. 2-1, 2-9, 4-1, 5-7) ------------------------------------------------------------------
// Palier tenu au collectif, vitesse au cyclique
export function levelAt(massKg, target, altFt = 1000) {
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
// Vario (ft/min) à la puissance maxi, vitesse indiquée tenue au cyclique, 90 s ; why : raison du crash éventuel
export function maxPowerClimb(massKg, target, altFt = 3000) {
    const b = bench({ massKg, heightFt: altFt, ktas: target });
    const st = {}, vys = [], tas = [];
    let why = null;
    b.model.addEventListener('crash', (ev) => { why = ev.reason; });
    run(b, 90, () => { maxPower(b, st); holdSpeed(b, target, st); if (b.t > 70) { vys.push(b.model.velocity.y); tas.push(b.model.airspeed / KT); } });
    return { fpm: fpm(mean(vys)), why, t: b.t, rotor: b.model.rotorPercent, coll: b.model.throttle };
}

// --- Autorotation (POH p. 3-2, 3-3) ---------------------------------------------------------------------------------
export function autorotation({ massKg, target = 70, rotorHold = null, heightFt = 6000 }) {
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

// --- Arrondi de l'autorotation (POH p. 3-2 : arrondi au cyclique vers 40 ft, cyclique en avant vers 8 ft, collectif
// levé juste avant le toucher) ----------------------------------------------------------------------------------------
// P : hauteur de début d'arrondi h1 (ft), cyclique p (aide : 1 = 30° à cabrer), remise à plat h2, collectif levé sous h3
// en rate s
export function flare(massKg, withFlare = true, P = { h1: 40, p: 0.55, h2: 8, h3: 4, rate: 0.6 }) {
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

// --- Lacet à la panne moteur (POH p. 3-1 : nez à gauche) ---------------------------------------------------------------
// Stationnaire (kt = 0, hauteur tenue) ou palier à kt KIAS, 20 s pour s'établir ; puis commandes figées à leur position
// d'équilibre (aide coupée au moment de la panne : ni pied ni cyclique corrigés), collectif tenu ; panne : clé sur OFF.
// Rend le cap pris (°, + = à gauche) aux instants demandés (s après la panne)
export function yawAfterFailure({ kt = 0, fail = true, massKg = 930, heightFt = 3000, times = [0.25, 0.5, 1, 2, 3] } = {}) {
    const b = bench({ massKg, heightFt, ktas: kt });
    const st = { base: 0.6 };
    run(b, 20, () => { kt ? holdVs(b, 0, st) : holdHeight(b, heightFt * FT, st); if (kt) holdSpeed(b, kt, st); });
    const h0 = b.model._currentHeading(), coll = b.model.throttle;
    const c = b.model.controls;
    b.model.assists.heliStability = false;
    c.pitch = b.model.cyclic.pitch; c.roll = b.model.cyclic.roll; c.yaw = b.model.pedal;
    if (fail) b.sys.setKey(0);
    const at = {}, t0 = b.t;
    run(b, Math.max(...times) + 0.01, () => {
        b.model.throttle = coll;
        for (const s of times) if (at[s] === undefined && b.t - t0 >= s - 1e-6) at[s] = deg(b.model._currentHeading() - h0);
    });
    return at;
}

// --- Faible facteur de charge (POH p. 2-5, SN-11) ---------------------------------------------------------------------
export function pushover(assist, lateral = 0) {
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

// --- Roulis dynamique au sol (SN-9 ; FAA-H-8083-21B ch. 11) : posé, collectif « léger sur les patins », cyclique à
// droite tenu ; lower : collectif baissé dès 8° d'inclinaison ------------------------------------------------------------
export function rollover(lower) {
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
    return { maxBank, lifted, crashed: b.model.crashed, crashReason };
}

// --- Anneau tourbillonnaire (SN-22 ; FAA-H-8083-21B ch. 11) : descente verticale depuis le stationnaire OGE à 5 000 ft
// sol, puis collectif +0,25 (pull) ; et sortie au cyclique en avant ------------------------------------------------------
export function vortexRing(vsFpm, pull = true) {
    const b = bench({ massKg: 930, heightFt: 5000 });
    const st = { base: 0.55 };
    run(b, 15, () => holdVs(b, 0, st));
    run(b, 15, () => { holdVs(b, vsFpm * FT / 60, st); });
    const vrsBefore = b.model.vortexRing, vyBefore = fpm(b.model.velocity.y), collBefore = b.model.throttle;
    let vyMin = 0, vrsMax = 0;
    if (pull) run(b, 10, () => { b.model.throttle = Math.min(1, collBefore + 0.25); vyMin = Math.min(vyMin, fpm(b.model.velocity.y)); vrsMax = Math.max(vrsMax, b.model.vortexRing); });
    const pulled = { vrsBefore, vyBefore, collBefore, vyMin, vrsMax, vyAfter: fpm(b.model.velocity.y) };
    // Sortie : cyclique en avant
    const b2 = bench({ massKg: 930, heightFt: 5000 });
    const st2 = { base: 0.55 };
    run(b2, 15, () => holdVs(b2, 0, st2));
    run(b2, 15, () => holdVs(b2, vsFpm * FT / 60, st2));
    const c2 = b2.model.throttle;
    run(b2, 8, () => { b2.model.throttle = c2; b2.model.controls.pitch = -0.4; });
    return { pulled, exit: { kias: kias(b2), fpm: fpm(b2.model.velocity.y), vortexRing: b2.model.vortexRing } };
}
