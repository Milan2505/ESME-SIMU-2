// Banc de performances du Robinson R44 II (lot 14) : HeliModel + R44Systems réels, sans navigateur, comme
// tests/helpers/c172-perf.js pour le Cessna. Procédures de mesure partagées par tests/perf-r44.test.js (contre le POH)
// et par tools/mesure-r44.mjs (affichage des écarts, docs/lot-14-r44.md) ; sources et pages : docs/lot-14-sources.md
// (POH R44 II, RTR 462, abrégé « POH p. x »).
// Banc : sol plat, atmosphère type (ISA) avec écart de température (deltaT), régulateur et moteur réels, aide au
// stationnaire en marche (réglage par défaut du jeu) sauf mention ; pas de 1/120 s comme le jeu (PlaneControls),
// HeliModel sous-découpe à 1/240 s. Masse : propriété de l'instance (model.mass), l'objet R44_HELI n'est pas copié.
import { Object3D, Vector3 } from 'three';
import { HeliModel, R44_HELI } from '../../js/HeliModel.js';
import { R44Systems, R44_RATIO } from '../../js/R44Systems.js';
import { seededRandom } from '../../js/Random.js';
import { isa } from '../../js/Atmosphere.js';
import { r44ModelLoad, r44Compute, r44InsideEnvelope } from '../../js/R44WeightBalance.js';

export const DT = 1 / 120;
export const KT = 0.514444, FT = 0.3048, LB = 0.45359237;
export const SKID = 1.64;                       // origine du modèle au-dessus du bas des patins (R44_SKID_HEIGHT)
export const fpm = (vy) => vy / FT * 60;
export const deg = (r) => r * 180 / Math.PI;
export const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

// Résultats mémorisés : une mesure n'est faite qu'une fois par exécution des tests
const memo = new Map();
export const once = (key, compute) => { if (!memo.has(key)) memo.set(key, compute()); return memo.get(key); };

// --- Plaque de pression d'admission (POH p. 2-9, relue sur la page rendue ; docs/lot-14-sources.md § 2) ---------------
// MAP (inHg) de la puissance maxi continue (205 ch) par altitude-pression (ft) et température extérieure (°C) ; null :
// case « pleins gaz » (moteur pleins gaz avant cette MAP) ; puissance de décollage (245 ch, 5 min) : ajouter 2,8 inHg
export const MAP_PLATE = {
    hp: [0, 2000, 4000, 6000, 8000, 10000, 12000],
    oat: [-30, -20, -10, 0, 10, 20, 30, 40],
    cells: [
        [21.5, 21.8, 22.1, 22.4, 22.6, 22.9, 23.1, 23.3],
        [20.9, 21.2, 21.5, 21.8, 22.1, 22.3, 22.5, 22.8],
        [20.4, 20.7, 21.0, 21.3, 21.5, 21.8, 22.0, 22.2],
        [19.9, 20.2, 20.5, 20.8, 21.0, 21.3, 21.5, 21.7],
        [19.5, 19.8, 20.1, 20.3, 20.6, 20.8, 21.0, 21.3],
        [19.1, 19.4, 19.6, 19.9, null, null, null, null],
        [null, null, null, null, null, null, null, null],
    ],
};
export const MAP_TAKEOFF_ADD = 2.8;
// MAP de la plaque (inHg) : interpolation linéaire entre les cases (le POH ne la décrit pas ; températures bornées à
// -30 / +40 °C) ; Infinity : case « pleins gaz » d'un côté de l'interpolation, ou au-dessus de 12 000 ft : pas de limite
export function plateMap(hpFt, oatC, { takeoff = false } = {}) {
    const { hp, oat, cells } = MAP_PLATE;
    const at = (axis, v) => {
        const x = Math.max(axis[0], Math.min(axis[axis.length - 1], v));
        let i = 0;
        while (i < axis.length - 2 && x > axis[i + 1]) i++;
        return [i, (x - axis[i]) / (axis[i + 1] - axis[i])];
    };
    if (hpFt >= hp[hp.length - 1]) return Infinity;
    const [i, u] = at(hp, hpFt), [j, w] = at(oat, oatC);
    const cell = (a, b) => cells[a][b] ?? Infinity;
    const lerp = (a, b, k) => (k === 0 ? a : k === 1 ? b : Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * k : Infinity);
    const v = lerp(lerp(cell(i, j), cell(i, j + 1), w), lerp(cell(i + 1, j), cell(i + 1, j + 1), w), u);
    return v + (takeoff ? MAP_TAKEOFF_ADD : 0);
}
// Écart à l'atmosphère type (K) pour une température extérieure (°C) à une altitude (ft) : model.temperatureOffset
export const deltaTFor = (altFt, oatC) => oatC + 273.15 - isa(altFt * FT).temperature;

// --- Banc du moteur seul (R44Systems.drive, sans modèle de vol) ----------------------------------------------------------
// Air de l'altitude-pression (ft, atmosphère type) à la température extérieure (°C) ; poignée grip, collectif nul,
// régulateur sans effet (update n'est pas appelé) ; rotor tenu pour que le moteur tourne à 102 % (2 718 tr/min : régime
// des puissances du POH p. 1-5). Rend la puissance au frein (ch : couple des courroies ramené au vilebrequin × régime du
// moteur), la pression d'admission (inHg), le régime du moteur (%) et slip : courroies qui patinent (capacité de
// l'embrayage dépassée, moteur qui s'emballe : bien au-delà de la plaque, à basse altitude)
export function engineAt({ altitudeFt = 0, oatC = 15, grip = 1 } = {}) {
    const air = isa(altitudeFt * FT, deltaTFor(altitudeFt, oatC));
    const sys = new R44Systems();
    sys.setGrip(grip);
    const dt = 1 / 240;
    let omega = sys.engineSpeed / R44_RATIO, belt = 0;
    for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 240; i++) belt = sys.drive(omega, dt, air);
        omega *= 102 / sys.enginePercent;
    }
    for (let i = 0; i < 240; i++) belt = sys.drive(omega, dt, air);
    // (rotorHp : puissance reçue par l'arbre du rotor, après le glissement des courroies : belt × Ω)
    return { hp: belt / R44_RATIO * sys.engineSpeed / 745.7, rotorHp: belt * omega / 745.7, map: sys.manifoldPressure,
        enginePercent: sys.enginePercent, grip, slip: Math.abs(sys.enginePercent - 102) > 0.5, fuelFlow: sys.fuelFlow };
}
// Poignée qui donne une valeur cible (key : 'hp' ou 'map') au banc du moteur (dichotomie ; courroies qui patinent :
// au-delà de la cible) ; full : cible hors d'atteinte pleins gaz (rend alors la mesure pleins gaz)
export function engineFor(key, target, conditions) {
    return once(`engine-${key}-${target}-${conditions.altitudeFt}-${conditions.oatC}`, () => {
        const above = (r) => r.slip || r[key] >= target;
        const full = engineAt({ ...conditions, grip: 1 });
        if (!above(full)) return { ...full, full: true };
        let lo = 0, hi = 1, r = full;
        for (let k = 0; k < 30; k++) {
            const mid = (lo + hi) / 2;
            r = engineAt({ ...conditions, grip: mid });
            if (above(r)) hi = mid; else lo = mid;
        }
        return { ...r, full: false };
    });
}

// Banc : appareil en vol (heightFt au-dessus d'un sol plat à groundFt), à ktas nœuds vrais, cap nord ; masse en kg ;
// deltaT : écart de température à l'atmosphère type (K)
// aircraft : caractéristiques (R44_HELI par défaut ; copie modifiée pour un banc de comparaison)
// load : chargement de R44WeightBalance.js (lot 14, E7 ; kg et gal) : masse, centrage et inertie du chargement à la place de
// massKg, réservoirs remplis ; avec fuel, ils suivent le carburant brûlé à chaque pas, comme le jeu (simulator.js, updateLoad)
export function bench({ massKg = R44_HELI.mass, groundFt = 0, heightFt = 1000, ktas = 0, seed = 1, assist = true, onGround = false, deltaT = 0, aircraft = R44_HELI,
    load = null, fuel = false } = {}) {
    const object = new Object3D();
    const model = new HeliModel(object, aircraft);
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
    const shift = load ? r44ModelLoad(load) : null;
    if (load) {
        sys.fuel = [load.fuelMain, load.fuelAux];
        model.setLoad(shift);
    }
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
    return { object, model, sys, ground, t: 0, load: fuel ? { ...load } : null, shift };
}
export function step(b) {
    b.model.step(DT);
    b.sys.update(DT, b.model.throttle);
    if (b.load) {   // (chargement qui suit le carburant : comme simulator.js, après les systèmes)
        b.load.fuelMain = b.sys.fuel[0];
        b.load.fuelAux = b.sys.fuel[1];
        b.model.setLoad(r44ModelLoad(b.load, b.shift));
    }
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
// MAP limite de la plaque p. 2-9 à l'altitude et à la température du banc (puissance maxi continue, ou de décollage)
export function mapLimit(b, takeoff = false) {
    const h = b.object.position.y, air = isa(h, b.model.temperatureOffset);
    return plateMap(h / FT, air.temperature - 273.15, { takeoff });
}
// Puissance maxi continue (ou de décollage, takeoff) : collectif levé jusqu'à la MAP de la plaque p. 2-9 ou aux pleins
// gaz, sans laisser le rotor sous 101 % (POH p. 2-2) ; au-delà de la MAP de la plaque, collectif baissé (le pilote du
// POH respecte la plaque : D3). Avant le lot 14 (E1) : collectif levé jusqu'à l'admission pleine (moteur de 205 ch à
// toute altitude)
// (régime filtré sur 1 s : le régulateur oscille de ±1 % autour de 102 %)
export function maxPower(b, st, takeoff = false) {
    st.rf = (st.rf ?? b.model.rotorPercent) + (b.model.rotorPercent - (st.rf ?? b.model.rotorPercent)) * DT;
    // (vitesse du collectif proportionnelle à l'écart de MAP (inHg) et de régime (rotor visé : 101 %, POH p. 2-2), lente
    // devant le régulateur : en tout ou rien, les deux boucles se battaient, régime de 99 à 105 % en 5,5 s)
    st.mf = (st.mf ?? b.sys.manifoldPressure) + (b.sys.manifoldPressure - (st.mf ?? b.sys.manifoldPressure)) * DT;
    const byMap = 0.01 * (mapLimit(b, takeoff) - st.mf), byRotor = 0.02 * (st.rf - 101);
    const d = Math.max(-0.04, Math.min(0.03, byMap, byRotor));
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + d * DT));
}
// Collectif retenu pour ne pas dépasser la MAP de décollage de la plaque p. 2-9 (D3) : réduction intégrée de l'excès
export function capMap(b, st, takeoff = true) {
    st.reduce = Math.max(0, (st.reduce ?? 0) + (b.sys.manifoldPressure - mapLimit(b, takeoff)) * 0.1 * DT);
    b.model.throttle = Math.max(0, b.model.throttle - st.reduce);
}
// Vario nul au collectif (holdVs) sans dépasser la puissance maxi continue (MAP de la plaque p. 2-9, POH p. 1-5 : 205 ch en
// continu) : collectif réduit de l'excès de MAP intégré (gain mcpGain par inHg et par seconde), intégrateur du vario figé
// pendant la réduction (sans cela, il s'emballait et le collectif repartait au-dessus à la fin de la réduction). Au-delà
// de la VH (120 KIAS à 3 000 ft), le palier est impossible : l'appareil descend à la puissance maxi continue. Avant
// (relecture du 12/12/2026) : holdVs seul, collectif levé à fond, rotor décroché à 82-85 %, 2 800 à 3 400 ft/min de
// descente avant même le geste (stickCircle à 120 KIAS)
export const MCP_GAIN = 1;
export function holdVsMcp(b, st, mcpGain = MCP_GAIN) {
    const i = st.i;
    holdVs(b, 0, st);
    st.mcp = Math.max(0, (st.mcp ?? 0) + (b.sys.manifoldPressure - mapLimit(b, false)) * mcpGain * DT);
    if (st.mcp > 0) {
        b.model.throttle = Math.max(0, b.model.throttle - st.mcp);
        if (i !== undefined && st.i > i) st.i = i;
    }
}
// Collectif réglé pour tenir un régime rotor (autorotation, POH p. 3-2 : 97-108 %)
export function holdRotor(b, percent, state) {
    const r = b.model.rotorPercent, rate = (r - (state.prev ?? r)) / DT;
    state.prev = r;
    b.model.throttle = Math.max(0, Math.min(1, b.model.throttle + ((r - percent) * 0.004 + rate * 0.02) * DT));
}

// --- Plafonds en stationnaire (POH p. 5-4, 5-5) -------------------------------------------------------------------
// Stationnaire tenu 25 s à une hauteur de patins donnée, sol à groundFt (ISA + deltaT), puissance de décollage au plus
// (MAP de la plaque p. 2-9 + 2,8 inHg, ou pleins gaz : p. 5-4, 5-5) ; possible si le rotor reste ≥ 101 %
// (POH p. 2-2 : mini moteur en marche ; au banc : moyenne ≥ 100,5 %, mini ≥ 99 % : le régulateur tient le MOTEUR à 102 %, le rotor suit à
// ~101-101,7 % selon le glissement des courroies) et la hauteur tenue. Plafond : plus haute altitude possible, par pas de 250 ft
export function hoverAt(massKg, groundFt, skidFt, deltaT = 0) {
    const b = bench({ massKg, groundFt, heightFt: skidFt, deltaT });
    const st = { base: 0.6 };
    const rotor = [], coll = [], err = [], ff = [], map = [];
    run(b, 25, () => {
        holdHeight(b, skidFt * FT, st);
        capMap(b, st);
        if (b.t > 15) map.push(b.sys.manifoldPressure);
        if (b.t > 15) { rotor.push(b.model.rotorPercent); coll.push(b.model.throttle); err.push(Math.abs(agl(b) - skidFt * FT)); ff.push(b.sys.fuelFlow); }
    });
    const ok = !b.model.crashed && mean(rotor) >= 100.5 && Math.min(...rotor) >= 99 && mean(err) < 0.5;
    return { ok, rotor: mean(rotor), coll: mean(coll), err: mean(err), grip: b.sys.grip, adm: b.sys.throttle, power: b.model.rotorPower, ff: mean(ff),
        map: mean(map), mapLimit: mapLimit(b, true), crashed: b.model.crashed };
}
export function ceiling(massKg, skidFt, deltaT = 0) {
    let best = null, last = null;
    for (let ft = 0; ft <= 20000; ft += 500) {
        const r = hoverAt(massKg, ft, skidFt, deltaT);
        if (!r.ok) { last = { ft, ...r }; break; }
        best = { ft, ...r };
    }
    return { best, last };
}

// --- Plafonds par bilan de puissance (lot 14, E2 ; décision D32 de docs/lot-14-r44.md) ---------------------------------
// Le stationnaire au banc avec le régulateur du jeu (hoverAt) bascule près des pleins gaz : poignée en butée, intégrale du
// régulateur qui s'emballe, rotor de 98 à 105 % en 10 s ; le plafond trouvé sautait de ±1 000 ft d'une altitude à la
// suivante. Ici, comme l'abaque (POH p. 5-4 : pleins gaz ; p. 5-5 : puissance de décollage ou pleins gaz) : puissance
// demandée par le stationnaire tenu (arbre du rotor : rotor principal, anticouple, frottements ; rotor tenu à 101,2 %, le
// régime du rotor quand le moteur est à 102 % sous cette charge) contre puissance que le moteur donne à cet arbre (banc
// du moteur seul, MAP de décollage de la plaque p. 2-9 ou pleins gaz, D3).
// Altitude : celle de l'appareil (altitude-pression, ft) ; sol plat skidFt plus bas ; oatC : température extérieure à
// cette altitude (°C ; omise : atmosphère type)
const HOLD_ROTOR = 101.2;
export function hoverPower(massKg, altFt, skidFt, oatC) {
    return once(`hover-power-${massKg}-${altFt}-${skidFt}-${oatC}`, () => {
        const deltaT = oatC === undefined ? 0 : deltaTFor(altFt, oatC);
        const b = bench({ massKg, groundFt: altFt - skidFt, heightFt: skidFt, deltaT });
        const target = R44_HELI.rotorRpm * Math.PI / 30 * HOLD_ROTOR / 100;
        let integral = 0, shaft = 0;
        // (régulateur idéal : couple à l'arbre pour tenir le régime, proportionnel et intégral)
        b.model.engine = { drive: (omega, dt) => {
            integral = Math.max(0, integral + 40000 * (target - omega) * dt);
            shaft = Math.max(0, 20000 * (target - omega) + integral);
            return shaft;
        } };
        const st = { base: 0.6 }, hp = [], err = [];
        run(b, 20, () => {
            holdHeight(b, skidFt * FT, st);
            if (b.t > 12) { hp.push(shaft * b.model.rotorSpeed / 745.7); err.push(Math.abs(agl(b) - skidFt * FT)); }
        });
        // (lot 14, E3 : stationnaire impossible, rotor décroché ou hauteur perdue : puissance demandée infinie ; avant, un
        // appareil qui tombait faute de traction demandait peu de puissance et le plafond sortait à 20 000 ft)
        const held = !b.model.crashed && mean(err) < 1 && b.model.rotorStall < 0.01;
        return { hp: held ? mean(hp) : Infinity, err: mean(err), coll: b.model.throttle, crashed: b.model.crashed, stall: b.model.rotorStall };
    });
}
// --- Régulateur du jeu (lot 14, E6 ; POH p. 2-2, 4-7, 7-6, relus) ------------------------------------------------------
// Stationnaire hors effet de sol (skidFt de patins au-dessus d'un sol plat, altFt : altitude de l'appareil), hauteur tenue
// serrée au collectif par le pilote de test (holdHeight : c'est elle qui entretenait le cycle du régulateur d'avant E6),
// MAP de décollage de la plaque p. 2-9 au plus (capMap), régulateur et moteur du jeu ; seconds s, relevé sur les
// window dernières. Rend le régime du rotor et du moteur (mini, maxi, moyenne, %), la poignée (mini, maxi), le crash
export function governorHover(massKg, altFt, { skidFt = 400, seconds = 60, window = 30 } = {}) {
    const b = bench({ massKg, groundFt: altFt - skidFt, heightFt: skidFt });
    const st = { base: 0.6 }, rotor = [], engine = [], grip = [];
    run(b, seconds, () => {
        holdHeight(b, skidFt * FT, st);
        capMap(b, st);
        if (b.t > seconds - window) { rotor.push(b.model.rotorPercent); engine.push(b.sys.enginePercent); grip.push(b.sys.grip); }
    });
    const span = (a) => ({ min: Math.min(...a), max: Math.max(...a), mean: mean(a) });
    return { rotor: span(rotor), engine: span(engine), grip: span(grip), crashed: b.model.crashed, held: Math.abs(agl(b) / FT - skidFt) < 10 };
}

// Coup de collectif en palier (US-152 ; POH p. 7-4, 7-6, 10-3, relus : en altitude, régulateur et corrélateur moins
// efficaces, réponse du régulateur parfois trop lente, sans chiffre) : palier à kt KIAS tenu 45 s (altFt : altitude de
// l'appareil, sol plat 1 500 ft plus bas), puis collectif déplacé de dColl en ramp s et laissé, vitesse tenue au cyclique,
// 20 s. Rend le régime moteur mini et maxi (%) et le dernier instant (s) où le moteur est hors de 101-103 %
export function governorStep({ massKg = 930, altFt = 0, kt = 60, dColl, ramp = 1 } = {}) {
    const b = bench({ massKg, heightFt: 1500, groundFt: altFt - 1500, ktas: kt });
    const st = { base: 0.5 };
    run(b, 45, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const c0 = b.model.throttle, t0 = b.t;
    let min = Infinity, max = 0, out = 0, admission = 0;
    run(b, 20, () => {
        const t = b.t - t0;
        b.model.throttle = Math.max(0, Math.min(1, c0 + dColl * Math.min(1, t / ramp)));
        holdSpeed(b, kt, st);
        const e = b.sys.enginePercent;
        min = Math.min(min, e);
        max = Math.max(max, e);
        admission = Math.max(admission, b.sys.throttle);
        if (e < 101 || e > 103) out = t;
    });
    return { min, max, out, admission, crashed: b.model.crashed };
}

// --- Alarmes du régime rotor (lot 14, E6 ; POH p. 3-10, 3-11, relus) ------------------------------------------------------
// Panne moteur en palier à kt KIAS (3 000 ft, clé sur OFF), collectif tenu delay s (le pilote qui n'a pas encore réagi),
// puis baissé en 1,5 s jusqu'en butée et laissé, vitesse tenue au cyclique, 30 s. Rend les alarmes vues collectif encore
// levé (LOW RPM, klaxon), celles d'après (collectif en bas : LOW RPM, klaxon, survitesse ; rotor maxi), l'instant où la
// survitesse s'allume, le régime à cet instant, et la poignée des gaz avant / après (régulateur inactif moteur arrêté)
export function autorotationWarnings({ massKg = 930, kt = 70, delay = 1.5 } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt });
    const m = b.model, st = { base: 0.5 };
    run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const grip0 = b.sys.grip, coll = m.throttle;
    b.sys.setKey(0);
    const t0 = b.t;
    const up = { lowRpm: false, horn: false }, down = { lowRpm: false, horn: false, overspeed: false, rotorMax: 0 };
    let overspeedAt = null;
    run(b, 30, () => {
        const t = b.t - t0, w = b.sys.warnings;
        m.throttle = t < delay ? coll : Math.max(0, m.throttle - coll / 1.5 * DT);
        holdSpeed(b, kt, st);
        if (t < delay) { up.lowRpm ||= w.lowRpm; up.horn ||= w.lowRpmHorn; }
        else if (m.throttle === 0) {
            down.lowRpm ||= w.lowRpm; down.horn ||= w.lowRpmHorn; down.overspeed ||= w.overspeed;
            down.rotorMax = Math.max(down.rotorMax, m.rotorPercent);
        }
        if (overspeedAt === null && w.overspeed) overspeedAt = { t, rotor: m.rotorPercent };
    });
    return { up, down, overspeedAt, rotorEnd: m.rotorPercent, overspeedEnd: b.sys.warnings.overspeed, grip0, grip: b.sys.grip,
        running: b.sys.running, crashed: m.crashed };
}
// Entrée en autorotation depuis le palier à kt KIAS (3 000 ft), échantillons du carnet de vols (10 par seconde : champs lus
// par le débriefing, FlightReview.review) : mode 'failure', panne moteur (clé sur OFF) et collectif baissé tout de suite
// (POH p. 3-1) ; 'practice', autorotation d'entraînement sans panne (POH p. 4-11 : collectif en butée basse, régulateur
// coupé, poignée fermée en 1 s). Collectif baissé en lowerTime s jusqu'en butée et laissé ; vitesse tenue au cyclique
// (holdSpeed), ou cyclique poussé à push (part de la course, vers l'avant) pendant pushTime s, à partir de pushAt s après
// le début de l'entrée ; seconds s. Rend les échantillons, le facteur de charge mini et la durée passée sous 0,5 g
export function autorotationEntry({ massKg = 930, kt = 70, mode = 'failure', lowerTime = 1, push = 0, pushAt = 4, pushTime = 1.5, seconds = 12 } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt });
    const m = b.model, c = m.controls, st = { base: 0.5 };
    run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const coll = m.throttle, t0 = b.t, samples = [];
    if (mode === 'failure') b.sys.setKey(0);
    else b.sys.switches.governor = false;
    const grip0 = b.sys.grip;
    let nMin = Infinity, lowFor = 0, next = 0;
    run(b, seconds, () => {
        const t = b.t - t0;
        m.throttle = Math.max(0, coll * (1 - t / lowerTime));
        if (mode === 'practice') b.sys.setGrip(Math.max(0, grip0 * (1 - t)));
        holdSpeed(b, kt, st);
        if (push && t >= pushAt && t < pushAt + pushTime) c.pitch = -push;
        nMin = Math.min(nMin, m.loadFactor);
        if (m.loadFactor < 0.5) lowFor += DT;
        if (t >= next - 1e-9) {
            next += 0.1;
            samples.push({ t, load: m.loadFactor, agl: agl(b) / FT, ground: 0, throttle: m.throttle, pitchIn: c.pitch, rollIn: c.roll,
                ias: kias(b), vs: fpm(m.velocity.y), bank: bank(b), rpm: m.rotorPercent, stall: 0 });
        }
    });
    return { samples, nMin, lowFor, crashed: m.crashed };
}
// Collectif levé à fond et tenu (SN-10, relu : lever le collectif à bas régime fait décrocher le rotor presque tout de
// suite) depuis un stationnaire tenu à heightFt de patins (sol plat, niveau de la mer), seconds s. Rend l'instant du klaxon
// LOW RPM (s), celui où le rotor passe sous la ligne de décrochage de p. 4-11 (80 % au niveau de la mer), celui du
// décrochage installé (part décrochée ≥ 0,5), le régime mini, la hauteur maxi (ft), le crash et son instant
export function fullCollective({ massKg = 930, heightFt = 10, seconds = 8, load = null } = {}) {
    const b = bench({ massKg, heightFt, load });
    const m = b.model, st = { base: 0.5 };
    run(b, 15, () => holdHeight(b, heightFt * FT, st));
    let crashAt = null, crashReason = null, hornAt = null, lightAt = null, below80At = null, stallAt = null, rotorMin = Infinity, maxFt = 0;
    const t0 = b.t;
    m.addEventListener('crash', (e) => { crashAt = b.t - t0; crashReason = e.reason; });
    run(b, seconds, () => {
        const t = b.t - t0, w = b.sys.warnings;
        m.throttle = 1;
        if (hornAt === null && w.lowRpmHorn) hornAt = t;
        if (lightAt === null && w.lowRpm) lightAt = t;
        if (below80At === null && m.rotorPercent < 80) below80At = t;
        if (stallAt === null && m.rotorStall >= 0.5) stallAt = t;
        rotorMin = Math.min(rotorMin, m.rotorPercent);
        maxFt = Math.max(maxFt, agl(b) / FT);
    });
    return { hornAt, lightAt, below80At, stallAt, rotorMin, maxFt, crashed: m.crashed, crashAt, crashReason };
}

// --- Décrochage du rotor à bas régime (lot 14, E3 ; POH p. 4-11, relu : « catastrophic rotor stall could occur if the
// rotor RPM ever drops below 80 % plus 1 % per 1000 feet of altitude ») ---------------------------------------------------
// Stationnaire hors effet de sol (400 ft de patins, sol plat ; altFt : altitude de l'appareil), hauteur tenue au collectif
// (le pilote qui lève le collectif pour ne pas s'enfoncer : SN-10, relu) ; régime du rotor imposé par un régulateur idéal
// (couple à l'arbre, comme hoverPower), tenu 10 s à 101,2 % puis baissé de rate % par seconde. Rend le régime où la
// traction ne porte plus l'appareil (descente de plus de 300 ft/min : effondrement), celui où le décrochage commence
// (rotorStall > 0), et le collectif à ce moment
export function rotorStallRpm(massKg, altFt, { rate = 0.5, deltaT = 0 } = {}) {
    const skidFt = 400;
    const b = bench({ massKg, groundFt: altFt - skidFt, heightFt: skidFt, deltaT });
    const omega100 = R44_HELI.rotorRpm * Math.PI / 30;
    let target = omega100 * HOLD_ROTOR / 100, integral = 0;
    b.model.engine = { drive: (omega, dt) => {
        integral = Math.max(0, integral + 40000 * (target - omega) * dt);
        return Math.max(0, 20000 * (target - omega) + integral);
    } };
    const st = { base: 0.6 };
    let onset = null, collapse = null;
    run(b, 10 + (HOLD_ROTOR - 50) / rate, () => {
        holdHeight(b, skidFt * FT, st);
        if (b.t > 10) target = omega100 * (HOLD_ROTOR - rate * (b.t - 10)) / 100;
        if (b.t < 10) return;
        const r = b.model.rotorPercent;
        if (onset === null && b.model.rotorStall > 0) onset = { rotor: r, coll: b.model.throttle };
        if (collapse === null && fpm(b.model.velocity.y) < -300) collapse = { rotor: r, coll: b.model.throttle, stall: b.model.rotorStall };
        if (collapse && b.model.rotorPercent < collapse.rotor - 5) return false;
    });
    return { onset, collapse, crashed: b.model.crashed };
}

// Sens du décrochage en vol en avant (SN-24, relu : la pale reculante décroche la première, le disque bascule en arrière) :
// palier à kt KIAS (20 s), moteur coupé (clé sur OFF), collectif tenu (le pilote qui ne baisse pas le collectif), vitesse
// tenue au cyclique ; rend le basculement du disque par rapport au mât qui ne vient pas du cyclique (battement : + = vers
// l'arrière, °) avant la coupure et quand le décrochage est pleinement installé, et l'assiette à ces deux instants
export function lowRpmStall({ massKg = 2500 * LB, kt = 60, heightFt = 3000 } = {}) {
    const b = bench({ massKg, heightFt, ktas: kt });
    const m = b.model, st = { base: 0.5 };
    run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const flapBack = () => {
        const d = m.disc.clone().applyQuaternion(b.object.quaternion.clone().invert());
        return deg(Math.atan2(d.z, d.y) + R44_HELI.mastTilt - m.cyclic.pitch * R44_HELI.cyclicPitch);
    };
    const before = { flap: flapBack(), pitch: pitch(b), rotor: m.rotorPercent };
    const coll = m.throttle;
    b.sys.setKey(0);
    let stalled = null;
    run(b, 15, () => {
        m.throttle = coll;
        holdSpeed(b, kt, st);
        if (stalled === null && m.rotorStall >= 1) stalled = { flap: flapBack(), pitch: pitch(b), rotor: m.rotorPercent, t: b.t - 20 };
        if (stalled) return false;
    });
    return { before, stalled };
}

// --- Décrochage de pale reculante (lot 14, E4 ; HFH p. 11-10, relu : vibration, nez qui monte, roulis du côté de la
// pale reculante ; sortie : baisser le collectif) ---------------------------------------------------------------------
// Piqué stabilisé : vitesse indiquée tenue au cyclique (aide au stationnaire en marche, comme le jeu), descente de vsFpm
// tenue au collectif, sans dépasser la pression d'admission de la puissance maxi continue de la plaque p. 2-9 (au-delà,
// collectif retenu et descente plus forte : le régulateur garde le rotor à 101-102 %) ; relevé de 20 à 30 s, centré sur
// altFt (altitude-pression, atmosphère type + deltaT ; départ recalé une fois sur la descente mesurée). aircraft : autres
// caractéristiques que R44_HELI (banc de comparaison, décrochage de pale coupé). Rend la moyenne de l'indicateur de
// charge de la pale reculante (retreatingLoad), la part décrochée (moyenne, maxi), le basculement du disque par rapport
// au mât qui ne vient pas du cyclique (battement, ° : back + = vers l'arrière, left + = vers la gauche), les vibrations
// de la cabine (buffet), la vitesse tenue, le régime du rotor, l'altitude ; then(b, st) : suite jouée sur le même banc (st : état des régulateurs du pilote de test)
// (rend r.after)
const DIVE_WINDOW = [20, 30];
function dive({ massKg, altFt, target, vsFpm, deltaT, aircraft, heightFt, then }) {
    const tas = target / Math.sqrt(isa(altFt * FT, deltaT).sigma);
    const b = bench({ massKg, groundFt: altFt - 3000, heightFt, ktas: tas, deltaT, aircraft });
    const m = b.model, st = { base: 0.5 };
    const load = [], rs = [], ias = [], rotor = [], alt = [], back = [], left = [], buffet = [];
    const flap = () => {
        const d = m.disc.clone().applyQuaternion(b.object.quaternion.clone().invert());
        return [deg(Math.atan2(d.z, d.y) + R44_HELI.mastTilt - m.cyclic.pitch * R44_HELI.cyclicPitch),
            deg(Math.atan2(-d.x, d.y) - m.cyclic.roll * R44_HELI.cyclicRoll)];
    };
    run(b, DIVE_WINDOW[1], () => {
        // (descente visée creusée doucement tant que la pression d'admission dépasse celle de la puissance maxi continue :
        // 100 ft/min par seconde et par inHg ; un collectif retenu directement se battait avec la tenue du vario)
        st.vs = Math.min(vsFpm, (st.vs ?? vsFpm) - (b.sys.manifoldPressure - mapLimit(b)) * 100 * DT);
        holdVs(b, st.vs * FT / 60, st);
        holdSpeed(b, target, st);
        if (b.t < DIVE_WINDOW[0]) return;
        load.push(m.retreatingLoad); rs.push(m.retreatingStall); ias.push(kias(b)); rotor.push(m.rotorPercent);
        alt.push(b.object.position.y / FT); buffet.push(m.buffet);
        const [fb, fl] = flap();
        back.push(fb); left.push(fl);
    });
    const r = { load: mean(load), stall: mean(rs), stallMax: Math.max(...rs), ias: mean(ias), rotorMin: Math.min(...rotor), rotor: mean(rotor),
        altFt: mean(alt), back: mean(back), left: mean(left), buffet: Math.max(...buffet), coll: m.throttle, crashed: m.crashed, heightFt };
    if (then && !m.crashed) r.after = then(b, st);
    return r;
}
export function diveAt({ massKg = 2500 * LB, altFt = 0, kias: target, vsFpm = -2500, deltaT = 0, aircraft = R44_HELI, then = null } = {}) {
    const args = { massKg, altFt, target, vsFpm, deltaT, aircraft, then };
    const first = dive({ ...args, heightFt: 3000 + Math.abs(vsFpm) * (DIVE_WINDOW[0] + DIVE_WINDOW[1]) / 2 / 60 });
    if (first.crashed || Math.abs(first.altFt - altFt) < 100) return first;
    return dive({ ...args, heightFt: first.heightFt + altFt - first.altFt });
}
// Caractéristiques du banc de comparaison : décrochage de pale reculante coupé (indicateur calculé, sans effet)
export const NO_RETREATING_STALL = { ...R44_HELI, retreatingLimit: Infinity };
// Caractéristiques changées en vol (masse de l'instance gardée : l'accesseur de FlightModel la remet à celle de l'objet)
function swapAircraft(model, aircraft) {
    const mass = model.mass;
    model.aircraft = aircraft;
    model.mass = mass;
}
// Signes du décrochage, commandes figées (HFH p. 11-10 : nez qui monte, roulis du côté de la pale reculante) : piqué
// établi à kias sur le banc de comparaison, puis aide coupée, commandes figées à leur position (collectif tenu) pendant
// seconds, décrochage rendu (stall : caractéristiques R44_HELI) ou laissé coupé. Rend l'assiette et l'inclinaison prises
// (°, + = nez en haut, à gauche), la part décrochée et les vibrations maxi
export function retreatingFrozen({ massKg = 2500 * LB, altFt, kias: target, stall = true, seconds = 1 }) {
    return diveAt({ massKg, altFt, kias: target, aircraft: NO_RETREATING_STALL, then: (b) => {
        const m = b.model, c = m.controls;
        if (stall) swapAircraft(m, R44_HELI);
        m.assists.heliStability = false;
        c.pitch = m.cyclic.pitch; c.roll = m.cyclic.roll; c.yaw = m.pedal;
        const coll = m.throttle, pitch0 = pitch(b), bank0 = bank(b);
        let rs = 0, buffet = 0;
        run(b, seconds, () => { m.throttle = coll; rs = Math.max(rs, m.retreatingStall); buffet = Math.max(buffet, m.buffet); });
        return { pitch: pitch(b) - pitch0, bank: bank(b) - bank0, stall: rs, buffet, crashed: m.crashed };
    } }).after;
}
// Sortie (HFH p. 11-10 : baisser le collectif) : piqué établi à kias avec le décrochage (R44_HELI), puis collectif baissé
// de drop (vitesse toujours tenue au cyclique, comme le pilote du banc) pendant seconds. Rend le délai (s) où la part
// décrochée revient à 0 (null : jamais) et la part décrochée moyenne pendant ces secondes, et la même moyenne avant
export function retreatingExit({ massKg = 2500 * LB, altFt, kias: target, drop = 0.15, seconds = 3 }) {
    const r = diveAt({ massKg, altFt, kias: target, then: (b, st) => {
        const m = b.model, coll = m.throttle - drop, t0 = b.t, rs = [];
        let cleared = null;
        run(b, seconds, () => {
            m.throttle = coll;
            holdSpeed(b, target, st);
            rs.push(m.retreatingStall);
            if (cleared === null && m.retreatingStall === 0) cleared = b.t - t0;
        });
        return { cleared, stall: mean(rs), crashed: m.crashed };
    } });
    return { before: r.stall, ...r.after };
}
// Vitesse indiquée (KIAS) où le décrochage de pale reculante commence (indicateur au seuil retreatingLimit) : piqués de
// 5 en 5 kt sur le banc de comparaison (l'indicateur suit la vitesse sans que le décrochage ne trouble le pilote de
// test), interpolation de l'indicateur entre les deux vitesses qui l'encadrent
export function retreatingOnset({ massKg = 2500 * LB, altFt = 0, deltaT = 0, vsFpm = -2500, from = 70, to = 170 } = {}) {
    return once(`retreating-${massKg}-${altFt}-${deltaT}-${vsFpm}-${from}-${to}`, () => {
        let prev = null;
        for (let v = from; v <= to; v += 5) {
            const r = diveAt({ massKg, altFt, kias: v, vsFpm, deltaT, aircraft: NO_RETREATING_STALL });
            if (r.crashed) return { kias: NaN, why: `crash à ${v} KIAS` };
            if (prev && prev.load < R44_HELI.retreatingLimit && r.load >= R44_HELI.retreatingLimit) {
                return { kias: prev.ias + (r.ias - prev.ias) * (R44_HELI.retreatingLimit - prev.load) / (r.load - prev.load), below: prev, above: r };
            }
            prev = r;
        }
        return { kias: NaN, why: `indicateur sous le seuil jusqu'à ${to} KIAS` };
    });
}

// Puissance disponible à l'arbre du rotor (ch) : MAP de décollage de la plaque p. 2-9 ou pleins gaz
export function availablePower(altFt, oatC) {
    const oat = oatC ?? isa(altFt * FT).temperature - 273.15;
    const r = engineFor('map', plateMap(altFt, oat, { takeoff: true }), { altitudeFt: altFt, oatC: oat });
    return { hp: r.rotorHp, full: r.full };
}
// Plafond (ft) : altitude où la puissance demandée rejoint la puissance disponible (dichotomie à 50 ft près), cherché
// du niveau de la mer (bas des abaques p. 5-4 et 5-5) à 20 000 ft ; 0 si le stationnaire n'est pas tenu au niveau de la
// mer. (US-151 : la recherche partait de -1 000 ft, où le banc donne moins de puissance qu'au niveau de la mer, plaque
// p. 2-9 définie à partir de 0 ft ; à +40 °C et 2 500 lb, la marge y était négative et le plafond rendu -1 000 ft, pour
// ~450 ft en partant du niveau de la mer)
export function hoverCeiling(massKg, skidFt, oatC) {
    const margin = (ft) => availablePower(ft, oatC).hp - hoverPower(massKg, ft, skidFt, oatC).hp;
    let lo = 0, hi = 20000;
    if (margin(lo) < 0) return lo;
    if (margin(hi) > 0) return hi;
    while (hi - lo > 50) { const mid = Math.round((lo + hi) / 2); if (margin(mid) > 0) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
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
// Vario (ft/min) à la puissance maxi continue (ou de décollage), vitesse indiquée tenue au cyclique, 90 s ; why : raison
// du crash éventuel
// (altFt : hauteur au-dessus du sol plat, à groundFt d'altitude ; deltaT : écart à l'atmosphère type, °C)
export function maxPowerClimb(massKg, target, altFt = 3000, { takeoff = false, groundFt = 0, deltaT = 0 } = {}) {
    const b = bench({ massKg, heightFt: altFt, ktas: target, groundFt, deltaT });
    const st = {}, vys = [], tas = [];
    let why = null;
    b.model.addEventListener('crash', (ev) => { why = ev.reason; });
    run(b, 90, () => { maxPower(b, st, takeoff); holdSpeed(b, target, st); if (b.t > 70) { vys.push(b.model.velocity.y); tas.push(b.model.airspeed / KT); } });
    return { fpm: fpm(mean(vys)), ktas: mean(tas), why, t: b.t, rotor: b.model.rotorPercent, coll: b.model.throttle };
}
// VH (POH p. 1-6 : vitesse en palier stabilisé à la puissance maxi continue) : vitesse vraie (KTAS) où le vario à la
// puissance maxi continue passe par zéro, interpolée entre des vitesses indiquées tenues de 5 en 5 kt (sans vent) ;
// altFt : altitude de l'appareil au départ de chaque mesure (sol plat 1 000 ft plus bas) ; oatC : température extérieure
// à cette altitude (°C ; omise : atmosphère type). La VH de la p. 5-7 se mesure à 25 °C au niveau de la mer (14 CFR 36
// app. J, § J36.3 ; US-151)
export function vhAt(massKg, altFt = 0, { oatC } = {}) {
    const deltaT = oatC === undefined ? 0 : deltaTFor(altFt, oatC);
    return once(`vh-${massKg}-${altFt}-${deltaT}`, () => {
        let prev = null;
        for (let v = 80; v <= 140; v += 5) {
            const c = maxPowerClimb(massKg, v, 1000, { groundFt: altFt - 1000, deltaT });
            if (c.why) return { ktas: NaN, why: c.why };
            if (prev && prev.fpm > 0 && c.fpm <= 0) return { ktas: prev.ktas + (c.ktas - prev.ktas) * prev.fpm / (prev.fpm - c.fpm), kias: prev.v + 5 * prev.fpm / (prev.fpm - c.fpm) };
            prev = { ...c, v };
        }
        return { ktas: NaN, why: 'vario positif jusqu\'à 140 KIAS' };
    });
}

// --- Autorotation (POH p. 3-2, 3-3) ---------------------------------------------------------------------------------
// Plané moteur coupé (clé sur OFF après 10 s de palier), vitesse tenue au cyclique ; collectif baissé en 1,5 s et laissé
// en bas (rotorHold null) ou réglé sur un régime ; relevé de 30 à 60 s après la coupure (altFt : altitude moyenne du
// relevé). heightFt : hauteur de départ au-dessus du sol plat, à groundFt d'altitude (groundFt < 0 : relevé près du niveau
// de la mer)
export function autorotation({ massKg, target = 70, rotorHold = null, heightFt = 6000, groundFt = 0 }) {
    const b = bench({ massKg, heightFt, ktas: target, groundFt });
    const st = { base: 0.5 };
    run(b, 10, () => { holdVs(b, 0, st); holdSpeed(b, target, st); });
    const yaw0 = b.model._currentHeading();
    b.sys.setKey(0);                                        // moteur coupé (clé sur OFF)
    const rotor = [], ias = [], vy = [], coll = [], alt = [];
    let yaw1 = null;
    run(b, 60, () => {
        if (b.t > 10 + 1 && yaw1 === null) yaw1 = b.model._currentHeading();
        if (rotorHold === null || b.t < 14) b.model.throttle = Math.max(0, b.model.throttle - DT / 1.5);
        else holdRotor(b, rotorHold, st);
        holdSpeed(b, target, st);
        if (b.t > 40) {
            rotor.push(b.model.rotorPercent); ias.push(kias(b)); vy.push(b.model.velocity.y); coll.push(b.model.throttle);
            alt.push(b.object.position.y / FT);
        }
    });
    const r = { rotorMin: Math.min(...rotor), rotorMax: Math.max(...rotor), rotor: mean(rotor), ias: mean(ias), fpm: fpm(mean(vy)), coll: mean(coll),
        altFt: mean(alt), crashed: b.model.crashed };
    r.glide = r.ias * 6076.12 / 60 / -r.fpm;
    r.yaw1 = deg(yaw1 - yaw0);
    return r;
}

// --- Arrondi de l'autorotation (POH p. 3-2, relu : « at about 40 ft AGL, begin cyclic flare to reduce rate of descent
// and forward speed ; at about 8 ft AGL, apply forward cyclic to level aircraft and raise collective just before
// touchdown to cushion landing » ; p. 3-3 et 4-11 : idem, collectif juste avant le toucher) -------------------------------
// Gestes du POH joués par le pilote de test, aide au stationnaire en marche (réglage par défaut du jeu : le cyclique
// commande une assiette ; manche au neutre, assiette de référence de l'aide, -2,5° ; à fond, 30° de plus). Moteur coupé
// (clé sur OFF) en palier à 70 KIAS, 1 500 ft ; plané à 70 KIAS, collectif baissé puis réglé sur 102 % (p. 3-2 : 97-108 %) ;
// puis (loi d'E3, rétablie le 12/12/2026, décision de Milan « Banc d'E3 + récit ») :
// - arrondi (sous h1, 40 ft) : cyclique en arrière, réglé pour une descente qui décroît avec la hauteur jusqu'à ~10 ft
//   (descente visée (h - ha) / tau, montée visée au plus 0,3 m/s ; « réduire la descente et la vitesse ») ; collectif
//   laissé ;
// - remise à plat (sous h2, 8 ft, dès que la vitesse sol tombe sous 20 kt ou que l'appareil s'enfonce à plus de
//   ~400 ft/min) : cyclique un peu en avant (manche à level : -0,9° sous l'assiette de référence de l'aide, soit -3,4° ;
//   au-delà de 0,05 de course, ce qui coupe aussi le maintien en stationnaire de l'aide, qui relèverait le nez pour
//   arrêter la glissade) ;
// - amorti : collectif levé tant que la descente dépasse une descente visée qui décroît avec la hauteur, tenu ensuite,
//   baissé si l'appareil remonte (vitesse de levée proportionnelle à l'écart, au plus toute la course en 1 s).
// Avant le lot 14 (E3), le collectif montait sous 4 ft jusqu'au toucher sans jamais s'arrêter (0,71 de sa course) :
// l'appareil, rotor à 110 %, remontait à 89 ft et retombait rotor à 52 % (crash à 4 425 ft/min) ; et l'arrondi à assiette
// fixe (16°) touchait à ~50 kt. Paramètres (assiettes, gains, vitesse de levée du collectif) : ceux du banc, non relus
// (le POH ne les chiffre pas), choisis au balayage du 11/12/2026 (docs/lot-14-r44.md, état de l'étape E3). Centrage
// aligné sur le POH (D46, 12/12/2026 ; l'aide vise alors -2,5° manche au neutre) : level -0,06 -> -0,03 (balayage du
// 12/12/2026 ; avec -0,06, 1 134 kg touchait à 371 ft/min et le chargement « arriere » à 17,1 kt). Hauteurs : celles du
// POH (40 et 8 ft), gardées.
// Ce que fait cette loi (relectures du 12/12/2026, mesuré sur cette loi, déroulé : node tools/arrondi-r44.mjs '{}' '{}' trace) :
// - level -0,03 a été choisi CONTRE le critère (« arriere » posé à 14,94 kt pour 15, 1 134 kg à 4,8° pour 5°), pas tiré
//   de la seule référence ; valeurs tirées d'un principe : +0,023 (même assiette visée qu'avant D46, -1,8°) : assiette 5,9°
//   et 6,5° au toucher, rouge ; +0,083 (« level ship » du POH p. 3-2, assiette 0°) : « arriere » à 15,9 kt, rouge ;
// - posés verts hors des gestes de p. 3-2 : la descente s'arrête vers 7 à 11 ft (930 kg : ~7,3 ft à 1,8 s), l'appareil
//   REMONTE (ballon : 117 à 207 ft/min, jusqu'à 10,7-14,9 ft ; 930 kg : 200 ft/min, 12,2 ft à 3,0 s), l'arrondi continue
//   sous 8 ft (vario sous 2 m/s, vitesse au-dessus de 20 kt) et la remise à plat part de 5,6-8 ft nez à 29-31°, à
//   21-23 kt (930 kg : 6,7 ft, 30,6°, 21,1 kt) ;
// - rotor non tenu sous 108 % (limite moteur coupé, p. 2-2, relu) : le collectif est laissé pendant l'arrondi, rotor maxi
//   111,5 à 116,0 % dans les posés verts (930 kg : 114,5 % ; 1 134 kg : 116,0 %) ; au toucher 94-96 % ;
// - tout ou rien selon le vario à 8 ft : descente arrêtée au-dessus de ~8 ft -> ballon, ralenti, posé à 11-15 kt ; sinon
//   8 ft passés à plus de 2 m/s, remise à plat à 59-65 kt, toucher à 49-60 kt. Ce qui décide : la hauteur où la descente
//   peut s'arrêter (flareArrest, cyclique arrière à fond dès 40 ft), qui baisse avec le centrage avant (D49) et avec la
//   masse : sur la grille de 51 chargements (flareGrid), les 32 échecs l'ont sous 7,6 ft (0 à 7,5 ft), les 19 posés à
//   7,7 ft ou plus ; 930 kg : 7,9 ft. Limite du modèle au centrage avant (course du cyclique en plané, D46), pas de la loi :
//   les lois essayées le 12/12/2026 (remise à plat toujours à 8 ft, vitesse sol visée) font pire (43 à 53 échecs sur 53).
//   Hors des tests : récit « Arrondi du R44 au centrage avant : course du cyclique en plané » (docs/lot-14-r44.md, « Récits pour le
//   backlog »), mesure par tools/arrondi-r44.mjs.
export const FLARE_POH = { h1: 40, h2: 8, ha: 10, tau: 2, kp: 0.6, kd: 0.2, level: -0.03, gsLevel: 20, sinkLevel: 2,
    cushionTau: 1, cushionMin: 0.3, kc: 0.3, raise: 1, lower: 0.5 };
// options.load : chargement (R44WeightBalance.js ; lot 14, E7) à la place de massKg ; options.aircraft : appareil modifié
// (banc de comparaison, tools/arrondi-r44.mjs) ; options.trace : fonction appelée tous les dixièmes de seconde après h1
// (déroulé, tools/arrondi-r44.mjs). Rend aussi le cyclique (part de sa course, + = en arrière) le plus en arrière pendant
// l'arrondi et l'amorti (cyclicMax), le temps passé en butée arrière (stopTime, s : cyclique à 0,99 ou plus), le régime mini
// et maxi après h1 (minRotor, maxRotor), la hauteur maxi après h1 (maxHeight), l'état à la remise à plat (at8). Ces relevés
// et options ne changent pas le vol : loi et pilote identiques à ceux d'E3 (commit 3463e55)
export function flare(massKg, withFlare = true, options = {}) {
    const { load = null, aircraft = R44_HELI, trace = null, ...gains } = options;
    const P = { ...FLARE_POH, ...gains };
    const b = bench({ massKg, heightFt: 1500, ktas: 70, load, aircraft });
    const m = b.model, st = { base: 0.5 };
    run(b, 8, () => { holdVs(b, 0, st); holdSpeed(b, 70, st); });
    b.sys.setKey(0);
    const gs = () => Math.hypot(m.velocity.x, m.velocity.z) / KT;
    let touch = null, impact = 0, crashReason = null, at8 = null, maxRotor = 0, minRotor = Infinity, flareStart = null, maxHeight = 0, cyclicMax = -1, stopTime = 0;
    m.addEventListener('touchdown', (e) => {
        touch ??= { impact: e.impact, fpm: e.impact / FT * 60, gs: gs(), rotor: m.rotorPercent, pitch: pitch(b), t: b.t };
    });
    m.addEventListener('crash', (e) => { crashReason = e.reason; });
    let phase = 'plané', vyPrev = m.velocity.y, ay = 0, tH1 = null;
    run(b, 120, () => {
        if (touch) return false;
        const h = agl(b) / FT, hm = agl(b), vy = m.velocity.y, r = m.rotorPercent;
        ay += ((vy - vyPrev) / DT - ay) * Math.min(1, DT / 0.1);      // (accélération verticale filtrée sur 0,1 s)
        vyPrev = vy;
        if (h < 1) impact = Math.max(impact, -vy);
        if (tH1 === null && h < P.h1) tH1 = b.t;
        if (trace && tH1 !== null && Math.round((b.t - tH1) * 120) % 12 === 0) {
            trace({ t: b.t - tH1, phase, h, fpm: fpm(vy), gs: gs(), pitch: pitch(b), stick: m.controls.pitch, cyclic: m.cyclic.pitch, collective: m.throttle, rotor: r });
        }
        if (phase !== 'plané') {
            cyclicMax = Math.max(cyclicMax, m.cyclic.pitch);
            if (m.cyclic.pitch >= 0.99) stopTime += DT;
            maxRotor = Math.max(maxRotor, r);
            minRotor = Math.min(minRotor, r);
            maxHeight = Math.max(maxHeight, h);
        }
        if (phase === 'plané') {
            if (b.t < 12) m.throttle = Math.max(0, m.throttle - DT / 1.5);
            else holdRotor(b, 102, st);
            holdSpeed(b, 70, st);
            if (withFlare && h < P.h1) { phase = 'arrondi'; flareStart = b.t; }
        } else if (phase === 'arrondi') {
            const target = Math.min(0.3, -(hm - P.ha * FT) / P.tau);
            m.controls.pitch = Math.max(0, Math.min(1, 1 - P.kp * (vy - target) - P.kd * ay));
            if (h < P.h2 && (gs() < P.gsLevel || vy < -P.sinkLevel)) {
                phase = 'amorti';
                at8 = { fpm: fpm(vy), gs: gs(), rotor: r, pitch: pitch(b), height: h, seconds: b.t - flareStart };
            }
        } else {
            m.controls.pitch = P.level;
            const target = -(P.cushionMin + hm / P.cushionTau);
            const rate = Math.max(-P.lower, Math.min(P.raise, P.kc * (target - vy) - 0.05 * ay));
            m.throttle = Math.max(0, Math.min(1, m.throttle + rate * DT));
        }
    });
    return { touch, crashed: m.crashed, crashReason, impact, gs: gs(), at8, maxRotor, minRotor, maxHeight, cyclicMax, stopTime };
}
// Moteur coupé à 1 500 ft en palier à 70 KIAS, plané à 70 KIAS rotor 102 % jusqu'à h1 (POH p. 3-2) : banc de flareArrest
// (même plané que flare, joué à part). Rend le banc à l'entrée dans l'arrondi (ou crashé)
function glideTo(h1, massKg, load, aircraft) {
    const b = bench({ massKg, heightFt: 1500, ktas: 70, load, aircraft });
    const m = b.model, st = { base: 0.5 };
    run(b, 8, () => { holdVs(b, 0, st); holdSpeed(b, 70, st); });
    b.sys.setKey(0);
    run(b, 120, () => {
        if (agl(b) / FT < h1) return false;
        if (b.t < 12) m.throttle = Math.max(0, m.throttle - DT / 1.5);
        else holdRotor(b, 102, st);
        holdSpeed(b, 70, st);
    });
    return b;
}
// Rotor dans les limites (hors de [low ; high] : collectif réglé au gain du plané, holdRotor) ; st.r : régime précédent
function rotorLimits(b, st, low, high) {
    const m = b.model, r = m.rotorPercent, dr = (r - (st.r ?? r)) / DT;
    st.r = r;
    const out = r - Math.max(low, Math.min(high, r));
    if (out !== 0) m.throttle = Math.max(0, Math.min(1, m.throttle + (out * 0.004 + dr * 0.02) * DT));
}
// Arrêt de la descente au plus tôt (limite du modèle, pas un geste du POH) : même plané que flare, puis dès h1 cyclique en
// butée arrière (manche à fond, aide en marche) et collectif levé au-dessus de 108 % (p. 2-2), jusqu'à ce que l'appareil ne
// descende plus. Rend la hauteur (ft) et la vitesse sol (kt) à cet instant, le temps depuis h1 et le temps en butée arrière
// du cyclique. Sous h2 (8 ft), aucune loi d'arrondi ne peut remettre à plat à 8 ft un appareil déjà ralenti : il y passe
// encore en descente, à la vitesse de l'arrondi
export function flareArrest(massKg, { load = null, aircraft = R44_HELI, h1 = FLARE_POH.h1 } = {}) {
    const b = glideTo(h1, massKg, load, aircraft);
    const m = b.model, st = {}, t0 = b.t;
    let out = null, stopTime = 0;
    run(b, 10, () => {
        if (m.velocity.y >= 0 || m.onGround) {
            out = { heightFt: agl(b) / FT, gs: Math.hypot(m.velocity.x, m.velocity.z) / KT, seconds: b.t - t0, stopTime, pitch: pitch(b) };
            return false;
        }
        m.controls.pitch = 1;
        if (m.cyclic.pitch >= 0.99) stopTime += DT;
        rotorLimits(b, st, 0, 108);
    });
    return out ?? { heightFt: 0, gs: Math.hypot(m.velocity.x, m.velocity.z) / KT, seconds: b.t - t0, stopTime, crashed: m.crashed };
}

// Grille de chargements dans l'enveloppe au décollage (POH p. 2-4, relue ; r44InsideEnvelope), pour l'arrondi selon le
// chargement (D46) : pilote 150, 200, 250 lb ; passager avant 0, 170, 250 lb ; deux passagers arrière de 0 ou 170 lb ; 0 ou
// 100 lb de bagages avant ; plein ou quart des réservoirs (51 chargements dans l'enveloppe). Partagée par
// tests/perf-r44.test.js et tools/arrondi-r44.mjs
export function flareGrid() {
    const grid = [];
    for (const pilot of [150, 200, 250]) for (const copilot of [0, 170, 250]) for (const rear of [0, 170]) for (const bag of [0, 100]) for (const fuel of [1, 0.25]) {
        const load = { pilot: pilot * LB, copilot: copilot * LB, rearRight: rear * LB, rearLeft: rear * LB, baggageFront: bag * LB, baggageRear: 0,
            fuelMain: 29.5 * fuel, fuelAux: 17 * fuel };
        const c = r44Compute(load);
        if (r44InsideEnvelope(c.arm, c.lb, c.lateral)) grid.push({ load, what: `${c.lb.toFixed(0)} lb à ${c.arm.toFixed(1)} in (${pilot} / ${copilot} / 2 × ${rear} lb, ${bag} lb de bagages, ${fuel * 100} % du carburant)` });
    }
    return grid;
}

// --- Lacet à la panne moteur (POH p. 3-1 : nez à gauche) ---------------------------------------------------------------
// Stationnaire (kt = 0, hauteur tenue) ou palier à kt KIAS, 20 s pour s'établir ; puis commandes figées à leur position
// d'équilibre (aide coupée au moment de la panne : ni pied ni cyclique corrigés), collectif tenu ; panne : clé sur OFF.
// Rend le cap pris (°, + = à gauche) aux instants demandés (s après la panne)
// Lot 14 (E2) : puis 30 s collectif figé (aide en marche) avant de figer le reste : avec la puissance induite calée, la
// hauteur tenue serrée par le pilote de test (traction constante) entretient un cycle du régulateur (rotor de 99,7 à
// 103 %, période ~6 s, couple transmis de 2 500 à 3 600 N·m) ; collectif figé, il s'amortit (±0,4 % après 10 s, ±0,02 % après 30 s)
export function yawAfterFailure({ kt = 0, fail = true, massKg = 930, heightFt = 3000, times = [0.25, 0.5, 1, 2, 3] } = {}) {
    const b = bench({ massKg, heightFt, ktas: kt });
    const st = { base: 0.6 };
    run(b, 20, () => { kt ? holdVs(b, 0, st) : holdHeight(b, heightFt * FT, st); if (kt) holdSpeed(b, kt, st); });
    const settle = b.model.throttle;
    run(b, 30, () => { b.model.throttle = settle; if (kt) holdSpeed(b, kt, st); });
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

// --- Faible facteur de charge (POH p. 2-5, SN-11, HFH p. 11-13) -----------------------------------------------------------
// Poussée sur le cyclique (lot 14, E5) : palier à kt KIAS à 3 000 ft (15 s, aide en marche), puis collectif tenu et :
// - sans l'aide (assist : false, le pilote tient le cyclique, palonniers figés à l'équilibre) : cyclique poussé de push
//   (part de la course, depuis l'équilibre) pendant pushT s, puis réglé pour garder le facteur de charge vers nHold (le
//   pilote garde la poussée) ;
// - avec l'aide (assist : true, joueur au clavier) : manche poussé à fond (assiette visée -push × 30°) pendant pushT s, puis
//   à moitié.
// Réaction (response), dès que le facteur de charge passe sous 0,3 :
// - 'lateral' : réflexe que SN-11 met en garde (relu : le pilote combat le roulis au cyclique latéral) : dès que
//   l'appareil a roulé de seen degrés (ou 1,5 s après l'entrée en faible G), cyclique latéral à fond contre le roulis
//   pendant 1,5 s, la poussée gardée ;
// - 'aft' : sortie du POH p. 2-5 et de SN-11 (relus) : cyclique ramené en arrière doucement (aftRate de sa course par
//   seconde depuis sa position, au plus 0,5 au-delà de l'équilibre, puis ramené vers l'équilibre à la même vitesse une
//   fois le rotor rechargé ; aide : manche lâché), aucun cyclique latéral ; fin after s après que le facteur de charge est
//   repassé au-dessus de 0,8 (rotor rechargé) ;
// - 'none' : poussée gardée 1,5 s, ni cyclique arrière ni latéral.
// Rend le facteur de charge mini, l'écart disque / mât maxi (°) en tout et pendant que le rotor est déchargé (facteur de
// charge sous R44_HELI.unloadedLoad), le roulis pris pendant le faible G (°, + = à gauche ; de l'entrée sous 0,3 g à
// 1,5 s après, ou au retour au-dessus de 0,5 g) et sa vitesse maxi (°/s, signée, + = à gauche), l'instant du
// rechargement (s après l'entrée), le crash éventuel ; l'avertissement de contact rotor-mât maxi (mastContact, D41) et
// son avance sur le crash (lead, s : depuis le début de la dernière suite d'avertissement d'au moins 0,3). aircraft :
// caractéristiques (banc de comparaison)
export function lowG({ massKg = 930, kt = 100, response = 'aft', assist = false, push = 1, pushT = 0.7, nHold = 0.05, seen = 10,
    aftRate = 0.5, after = 2, pushGain = 2, aircraft = R44_HELI, load = null } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt, aircraft, load });
    const m = b.model, st = { base: 0.5 };
    run(b, 15, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const trim = { pitch: m.cyclic.pitch, roll: m.cyclic.roll, yaw: m.pedal, coll: m.throttle };
    const c = m.controls;
    const lateralTrim = assist ? 0 : trim.roll;
    if (assist) Object.assign(c, { pitch: 0, roll: 0, yaw: 0 });
    else { m.assists.heliStability = false; Object.assign(c, { pitch: trim.pitch, roll: trim.roll, yaw: trim.yaw }); }
    let crashReason = null;
    m.addEventListener('crash', (e) => { crashReason = e.reason; });
    const t0 = b.t, unloaded = aircraft.unloadedLoad;
    let nMin = Infinity, flapMax = 0, flapLow = 0, low = null, lowBank = 0, lowEnd = null, rollLowG = 0, rateMax = 0;
    let reloaded = null, side = 0, fight = null, contactMax = 0, warnSince = null, crashT = null;
    m.addEventListener('crash', () => { crashT = b.t; });
    // (poussée gardée : cyclique réglé sur le facteur de charge ; aide : manche à moitié)
    const keepPushing = () => {
        if (assist) c.pitch = -push / 2;
        else c.pitch = Math.max(-1, Math.min(1, c.pitch - pushGain * (m.loadFactor - nHold) * DT));
    };
    run(b, 12, () => {
        const t = b.t - t0, n = m.loadFactor;
        nMin = Math.min(nMin, n);
        flapMax = Math.max(flapMax, deg(m.flapping));
        if (n < unloaded) flapLow = Math.max(flapLow, deg(m.flapping));
        contactMax = Math.max(contactMax, m.mastContact ?? 0);
        if ((m.mastContact ?? 0) < 0.3) warnSince = null;
        else warnSince ??= b.t;
        if (low === null && n < 0.3) { low = t; lowBank = bank(b); }
        if (low !== null && lowEnd === null) {
            if (Math.abs(deg(m._omega.z)) > Math.abs(rateMax)) rateMax = deg(m._omega.z);
            if ((t - low > 0.3 && n > 0.5) || t - low >= 1.5) { lowEnd = t; rollLowG = bank(b) - lowBank; }
        }
        m.throttle = trim.coll;
        if (t < pushT) { c.pitch = assist ? -push : trim.pitch - push; return; }
        if (low === null) { keepPushing(); return t < 6; }
        const since = t - low;
        if (response === 'lateral') {
            keepPushing();
            if (fight === null && (Math.abs(bank(b) - lowBank) >= seen || since >= 1.5)) { fight = t; side = -Math.sign(bank(b) - lowBank || -1); }
            c.roll = lateralTrim + (fight !== null && t - fight < 1.5 ? side : 0);
            if (fight !== null && t - fight > 2.5) return false;
        } else if (response === 'aft') {
            if (reloaded === null && n > 0.8) reloaded = t;
            if (assist) c.pitch = 0;
            else if (reloaded === null) c.pitch = Math.min(trim.pitch + 0.5, c.pitch + aftRate * DT);
            else c.pitch += Math.max(-aftRate * DT, Math.min(aftRate * DT, trim.pitch - c.pitch));
            c.roll = lateralTrim;
            if (reloaded !== null && t - reloaded > after) return false;
        } else {
            keepPushing();
            if (since > 1.5) return false;
        }
    });
    return { nMin, flapMax, flapLow, rollLowG, rateMax, low, fight, reloaded: reloaded === null ? null : reloaded - low,
        crashed: m.crashed, crashReason, kias: kias(b), bank: bank(b), contactMax,
        lead: crashT !== null && warnSince !== null ? crashT - warnSince : null };
}

// Aide au stationnaire en marche (D12) : joueur au clavier qui, depuis le palier à kt KIAS (3 000 ft), tire le manche à fond
// pendant pull s, le pousse à fond pendant push s (la plus forte poussée que l'aide laisse faire : facteur de charge
// jusqu'à ~0), puis le lâche ; collectif tenu. Ou turbulence (0 -> 1, 1 = tempête) pendant seconds s, manche qui bouge
// doucement. Rend le facteur de charge mini, l'écart disque / mât maxi pendant que le rotor est déchargé (°), le crash,
// l'avertissement de contact rotor-mât maxi (mastContact, D41)
export function assisted({ massKg = 930, kt = 100, pull = 2, push = 2, release = 4, turbulence = 0, seconds = 0 } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt });
    const m = b.model, st = { base: 0.5 };
    // (palier sans dépasser la puissance maxi continue, holdVsMcp, comme stickCircle : avant (relecture d'US-153 du
    // 19/12/2026), holdVs seul, à 120 KIAS, 726 et 1 134 kg : collectif levé à fond pendant la mise en palier, rotor
    // décroché sous 80 %, pales dans la poutre (5,8 et 7,8 s) : le geste se jouait sur un appareil déjà perdu (930 kg :
    // facteur de charge mini 0,37, la poussée ne déchargeait plus le rotor). 60 KIAS : vols inchangés au bit près ; 100 KIAS
    // et tempête : puissance maxi continue dépassée un instant, écart disque / mât maxi changé de 0,005° au plus)
    run(b, 15, () => { holdVsMcp(b, st); holdSpeed(b, kt, st); });
    const coll = m.throttle, c = m.controls;
    Object.assign(c, { pitch: 0, roll: 0, yaw: 0 });
    m.turbulence = turbulence;
    let crashReason = null, nMin = Infinity, flapLow = 0, contactMax = 0;
    m.addEventListener('crash', (e) => { crashReason = e.reason; });
    const t0 = b.t;
    run(b, seconds || pull + push + release, () => {
        const t = b.t - t0;
        nMin = Math.min(nMin, m.loadFactor);
        if (m.loadFactor < R44_HELI.unloadedLoad) flapLow = Math.max(flapLow, deg(m.flapping));
        contactMax = Math.max(contactMax, m.mastContact ?? 0);
        if (seconds) {
            c.pitch = 0.3 * Math.sin(t * 0.5);
            c.roll = 0.5 * Math.sin(t * 0.3);
            holdVs(b, 0, st);
        } else {
            m.throttle = coll;
            c.pitch = t < pull ? 1 : t < pull + push ? -1 : 0;
        }
    });
    return { nMin, flapLow, contactMax, seconds: b.t - t0, crashed: m.crashed, crashReason };
}

// Geste extrême (D41, décision de Milan du 11/12/2026) : depuis le palier à kt KIAS (3 000 ft), collectif tenu, manche
// cyclique tourné en rond à fond : d'abord poussé à fond, puis un tour complet toutes les period s (sens : turn, 1 = vers
// la gauche après la poussée, -1 = vers la droite), pendant seconds s. Aide en marche (assist) ou coupée (manche à fond
// autour du neutre, sans l'équilibre). Rend le facteur de charge mini, l'écart disque / mât maxi rotor déchargé (°),
// l'avertissement de contact rotor-mât maxi (mastContact) et l'instant où il passe warnAt pour la première fois, la
// vibration maxi (buffet), l'instant du crash et sa raison, et l'avance de l'avertissement sur le crash (lead, s : depuis
// le début de la dernière suite d'avertissement d'au moins warnAt ; null sans avertissement en cours au crash)
export function stickCircle({ massKg = 930, kt = 100, assist = false, period = 2, turn = 1, seconds = 8, warnAt = 0.3, aircraft = R44_HELI } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt, aircraft });
    const m = b.model, st = { base: 0.5 };
    run(b, 15, () => { holdVsMcp(b, st); holdSpeed(b, kt, st); });
    const coll = m.throttle, c = m.controls;
    m.assists.heliStability = assist;
    let crashReason = null, crashT = null, nMin = Infinity, flapLow = 0, contactMax = 0, warnT = null, buffetMax = 0, since = null;
    m.addEventListener('crash', (e) => { crashReason = e.reason; crashT = b.t - t0; });
    const t0 = b.t;
    run(b, seconds, () => {
        const t = b.t - t0, a = 2 * Math.PI * t / period;
        nMin = Math.min(nMin, m.loadFactor);
        if (m.loadFactor < aircraft.unloadedLoad) flapLow = Math.max(flapLow, deg(m.flapping));
        const contact = m.mastContact ?? 0;
        contactMax = Math.max(contactMax, contact);
        if (warnT === null && contact >= warnAt) warnT = t;
        if (contact < warnAt) since = null;
        else since ??= t;
        buffetMax = Math.max(buffetMax, m.buffet);
        m.throttle = coll;
        c.pitch = -Math.cos(a);
        c.roll = turn * Math.sin(a);
    });
    return { nMin, flapLow, contactMax, warnT, buffetMax, crashT, crashed: m.crashed, crashReason,
        lead: crashT !== null && since !== null ? crashT - since : null };
}

// Décollage aide en marche (relecture du 12/12/2026, D41) : posé sur sol plat, rotor lancé, collectif levé de 0,06 par seconde
// jusqu'à l'envol (appui sous 0,05), cyclique latéral du joueur tenu à roll (part de la course, + = à gauche). Rend le
// cyclique latéral le plus faible (dans le sens du geste) pendant que l'appareil est léger sur les patins (appui de 0,2 à
// 0,5 du poids : le rotor ne porte que 0,5 à 0,8 du poids, sans aucun faible G), et le crash éventuel
export function liftoffRoll({ massKg = 930, roll = 0.3, rate = 0.06 } = {}) {
    const b = bench({ massKg, onGround: true, assist: true });
    const m = b.model, c = m.controls;
    let crashReason = null, minRoll = Infinity, samples = 0;
    m.addEventListener('crash', (e) => { crashReason = e.reason; });
    run(b, 3, () => { m.throttle = 0; });
    run(b, 30, () => {
        if (m.groundLoad < 0.05) return false;
        m.throttle = Math.min(1, m.throttle + rate * DT);
        c.roll = roll;
        c.pitch = 0;
        if (m.groundLoad > 0.2 && m.groundLoad < 0.5) {
            minRoll = Math.min(minRoll, m.cyclic.roll * Math.sign(roll));
            samples++;
        }
    });
    return { minRoll, samples, crashed: m.crashed, crashReason };
}

// Mise en route et arrêt au sol (relecture du 12/12/2026, D35) : appareil éteint (coldAndDark), batterie et régulateur, clé
// sur START (démarreur relâché après 3 s), embrayage à 8 s, poignée ouverte de 0,1 par seconde dès 20 s (le régulateur la
// prend au-delà de 80 %), collectif tout en bas ; après 90 s, clé sur OFF et 90 s d'arrêt. Rend le temps passé rotor
// décroché (rotorStall > 0) pendant la mise en route et pendant l'arrêt, le décrochage maxi, les instants où le rotor
// passe 50 et 97 %, le régime à la fin de la mise en route et à la fin de l'arrêt
export function groundRun({ massKg = 930 } = {}) {
    const b = bench({ massKg, onGround: true });
    const m = b.model, sys = b.sys;
    m.rotorSpeed = 0;
    sys.coldAndDark();
    sys.toggle('masterBat');
    sys.toggle('governor');
    sys.setKey(4);
    let clutch = false, t50 = null, t97 = null, startStall = 0, stopStall = 0, maxStall = 0;
    run(b, 90, () => {
        m.throttle = 0;
        if (b.t > 3 && sys.key === 4) sys.releaseStarter();
        if (!clutch && b.t >= 8) { sys.toggle('clutch'); clutch = true; }
        if (b.t >= 20) sys.setGrip(Math.min(1, sys.grip + 0.1 * DT));
        maxStall = Math.max(maxStall, m.rotorStall);
        if (m.rotorStall > 0) startStall += DT;
        if (t50 === null && m.rotorPercent >= 50) t50 = b.t;
        if (t97 === null && m.rotorPercent >= 97) t97 = b.t;
    });
    const running = sys.running, rotorUp = m.rotorPercent;
    sys.setKey(0);
    run(b, 90, () => {
        m.throttle = 0;
        maxStall = Math.max(maxStall, m.rotorStall);
        if (m.rotorStall > 0) stopStall += DT;
    });
    return { running, rotorUp, rotorDown: m.rotorPercent, t50, t97, startStall, stopStall, maxStall, crashed: m.crashed };
}

// --- Roulis dynamique (SN-9 ; HFH p. 11-11 / 11-12, relus) -------------------------------------------------------------
// Posé sur sol plat, aide coupée (le phénomène, pas l'aide), patins retenus (SN-9 : patin bloqué par un objet ou le sol :
// frottement de 3, banc), 930 kg, assiette tenue au cyclique longitudinal ; rotor lancé, collectif levé jusqu'à « léger sur les patins » (appui unloadedSkids du
// poids, collectif tenu), puis cyclique à droite (roll, part de la course, + = à gauche) tenu. Réaction (response), quand
// l'inclinaison atteint at degrés :
// - 'none' : rien ;
// - 'lower' : collectif en bas en lowerTime s (cyclique tenu à droite : SN-9, « baisser vite le collectif est le plus
//   efficace ») ;
// - 'cyclic' : cyclique à fond à gauche, collectif tenu (SN-9 : le cyclique opposé seul ne l'arrête pas).
// Rend l'inclinaison maxi (°, à droite), l'inclinaison à la fin, l'envol éventuel (plus d'appui), le crash éventuel
const RETAINED = { ...R44_HELI, skidFriction: { ...R44_HELI.skidFriction, asphalt: 3 } };
export function rollover({ response = 'none', at = 8, roll = -1, unloadedSkids = 0.15, lowerTime = 0.4, seconds = 8 } = {}) {
    const b = bench({ massKg: 930, onGround: true, assist: false, aircraft: RETAINED });
    const m = b.model, c = m.controls;
    let maxBank = 0, crashReason = null, lifted = false, reacted = null;
    m.addEventListener('crash', (e) => { crashReason = e.reason; });
    m.addEventListener('liftoff', () => { lifted = true; });
    run(b, 3, () => { m.throttle = 0; });
    // (collectif levé doucement jusqu'à l'appui voulu, puis tenu 2 s, ailes à plat)
    run(b, 15, () => {
        if (m.groundLoad <= unloadedSkids) return false;
        m.throttle = Math.min(1, m.throttle + 0.05 * DT);
    });
    const light = m.throttle, loadBefore = m.groundLoad;
    run(b, 2, () => { m.throttle = light; });
    const t0 = b.t;
    run(b, seconds, () => {
        const right = -bank(b);
        maxBank = Math.max(maxBank, right);
        // (assiette tenue au cyclique longitudinal, comme le pilote qui reste sur place : sans cela, patins retenus, le mât
        // incliné en avant fait basculer l'appareil sur l'avant des patins)
        c.pitch = Math.max(-0.5, Math.min(0.5, -0.1 * pitch(b) - 0.02 * deg(m._omega.x)));
        if (reacted === null && right >= at && response !== 'none') reacted = b.t - t0;
        if (reacted !== null && response === 'lower') {
            m.throttle = Math.max(0, m.throttle - light / lowerTime * DT);
            c.roll = roll;
        } else if (reacted !== null && response === 'cyclic') {
            m.throttle = light;
            c.roll = 1;
        } else {
            m.throttle = light;
            c.roll = roll;
        }
    });
    return { maxBank, finalBank: -bank(b), lifted, crashed: m.crashed, crashReason, light, loadBefore, reacted };
}

// --- Anneau tourbillonnaire (lot 14, E6 ; SN-22, HFH p. 11-9 / 11-10, relus) ---------------------------------------------
// Stationnaire hors effet de sol (heightFt de patins au-dessus d'un sol plat, 15 s), puis descente verticale (ou à kt nœuds
// vers l'avant, vitesse sol tenue au cyclique) au collectif (holdVs), vario visé amené de 0 à vsFpm en ramp s, pendant au
// plus entry s, aide au stationnaire en marche (réglage du jeu). Le pilote ne lève jamais le collectif au-dessus de celui du
// stationnaire, ni au-dessus du plus bas tenu depuis que l'anneau se fait sentir (vortexRing ≥ 0,3, vrsHold du modèle :
// SN-22, le collectif levé aggrave). Dans l'anneau, collectif tenu, la descente s'accélère d'elle-même (relecture d'E6) :
// il n'y a pas de descente établie à collectif constant ; le banc s'arrête donc dès que l'anneau est installé
// (vortexRing ≥ 0,5) et le vario visé atteint (à 50 ft/min près) : c'est l'instant du geste qui suit (vrsPull, vrsExit).
// Rend le banc (pour la suite), installed (arrêt sur l'anneau), l'anneau maxi, l'anneau et la descente (ft/min) à la fin
// (anneau installé), ou en moyenne sur les 5 dernières secondes (sans anneau), et le collectif à la fin. Avant la relecture
// d'E6 : vario tenu 20 s, collectif jamais au-dessus de celui du stationnaire, moyennes des 5 dernières secondes
function holdGround(b, kt, st) {
    const v = -b.model.velocity.z / KT;      // (vitesse sol vers le nord, cap nord)
    st.gi = Math.max(-0.4, Math.min(0.4, (st.gi ?? 0) + 0.01 * (v - kt) * DT));
    b.model.controls.pitch = Math.max(-1, Math.min(1, 0.03 * (v - kt) + st.gi));
}
export function vrsDescent({ vsFpm, kt = 0, massKg = 930, heightFt = 5000, entry = 20, ramp = 10, aircraft = R44_HELI } = {}) {
    const b = bench({ massKg, heightFt, aircraft });
    const st = { base: 0.55 };
    run(b, 15, () => holdVs(b, 0, st));
    const hover = b.model.throttle, t0 = b.t, ring = [], vy = [];
    let cap = hover, vrsMax = 0, installed = false;
    run(b, entry, () => {
        const m = b.model, v = fpm(m.velocity.y);
        if (m.vortexRing >= 0.5 && v <= vsFpm + 50) { installed = true; return false; }
        holdVs(b, vsFpm * Math.min(1, (b.t - t0) / ramp) * FT / 60, st);
        if (m.vortexRing >= 0.3) cap = Math.min(cap, m.throttle);
        m.throttle = Math.min(m.throttle, cap);
        if (kt > 0) holdGround(b, kt, st);
        vrsMax = Math.max(vrsMax, m.vortexRing);
        if (b.t > t0 + entry - 5) { ring.push(m.vortexRing); vy.push(v); }
    });
    const m = b.model;
    return { b, st, installed, vrsMax: Math.max(vrsMax, m.vortexRing), vrs: installed ? m.vortexRing : mean(ring),
        fpm: installed ? fpm(m.velocity.y) : mean(vy), coll: m.throttle, t: b.t - t0, crashed: m.crashed };
}
// Collectif levé de pull (part de sa course) et tenu depuis l'anneau installé à vsFpm (vrsDescent) : descente (ft/min) 3 s
// après, la plus forte sur seconds s, la plus faible tant que l'anneau tient (vyMaxRing : jusqu'à ce qu'il repasse sous
// 0,2), la descente à cet instant (ringOut, null s'il tient) et 1,4 vh en ft/min (vrsOut[0] du modèle, début de l'état de
// moulinet : outFpm), la descente à la fin, l'anneau maxi, le régime mini du rotor ; et, pour comparer, la même descente au
// collectif tenu sans le lever (held)
export function vrsPull({ vsFpm = -800, pull = 0.25, seconds = 10, massKg = 930, aircraft = R44_HELI } = {}) {
    const res = {};
    for (const p of [pull, 0]) {
        const d = vrsDescent({ vsFpm, massKg, aircraft });
        const { b } = d, m = b.model, coll = d.coll, t0 = b.t;
        const rho = isa(b.object.position.y).density;
        const outFpm = -fpm(aircraft.vrsOut[0] * Math.sqrt(m.mass * 9.80665 / (2 * rho * Math.PI * aircraft.radius ** 2)));
        let at3 = null, vyMin = 0, vyMaxRing = -Infinity, vrsMax = 0, rotorMin = Infinity, ringOut = null;
        run(b, seconds, () => {
            m.throttle = Math.min(1, coll + p);
            const vy = fpm(m.velocity.y);
            if (at3 === null && b.t - t0 >= 3) at3 = vy;
            vyMin = Math.min(vyMin, vy);
            if (ringOut === null && m.vortexRing < 0.2) ringOut = vy;
            if (ringOut === null) vyMaxRing = Math.max(vyMaxRing, vy);
            vrsMax = Math.max(vrsMax, m.vortexRing);
            rotorMin = Math.min(rotorMin, m.rotorPercent);
        });
        res[p === 0 ? 'held' : 'pulled'] = { before: d.fpm, vrsBefore: d.vrs, installed: d.installed, coll, at3, vyMin,
            vyMaxRing, vyEnd: fpm(m.velocity.y), vrsMax, ringOut, outFpm, rotorMin, crashed: m.crashed };
    }
    return res;
}
// Sortie d'un anneau établi (descente verticale à vsFpm, vrsDescent) : 'forward' : cyclique en avant (manche à 0,4 de sa
// course : assiette ~12° à piquer par l'aide), collectif tenu (sortie classique, HFH p. 11-10) ; 'vuichard' : cyclique latéral
// vers la droite (côté de la poussée de l'anticouple ; manche à 0,4, ~18° d'inclinaison), collectif levé de 0,1 (puissance de
// montée), cap tenu par l'aide (palonniers) (HFH p. 11-10). Rend l'instant où l'anneau repasse sous 0,2 pour de bon (s), la
// vitesse horizontale à cet instant (kt), la descente 8 s après le geste (ft/min) et l'anneau à ce moment
export function vrsExit({ mode = 'forward', vsFpm = -800, massKg = 930, seconds = 8, aircraft = R44_HELI } = {}) {
    const d = vrsDescent({ vsFpm, massKg, aircraft });
    const { b } = d, m = b.model, c = m.controls, coll = d.coll, t0 = b.t;
    let out = null, outKt = null;
    run(b, seconds, () => {
        if (mode === 'forward') { c.pitch = -0.4; m.throttle = coll; }
        else { c.roll = -0.4; m.throttle = Math.min(1, coll + 0.1); }
        if (m.vortexRing >= 0.2) out = null;
        else if (out === null) { out = b.t - t0; outKt = Math.hypot(m.velocity.x, m.velocity.z) / KT; }
    });
    return { before: d.vrs, out, outKt, fpm: fpm(m.velocity.y), vortexRing: m.vortexRing, crashed: m.crashed };
}
// Panne moteur en stationnaire hors effet de sol (heightFt de patins), collectif baissé en 1 s et laissé en bas, aide en
// marche (manche lâché : l'appareil reste sur place et descend presque à la verticale), seconds s : descente verticale
// moteur coupé, sans puissance (HFH p. 11-9 : l'anneau demande un rotor qui absorbe 20 à 100 % de la puissance). Rend
// l'anneau maxi, la descente maxi (ft/min) et la vitesse horizontale maxi (kt)
export function vrsAutorotation({ massKg = 930, heightFt = 5000, seconds = 20 } = {}) {
    const b = bench({ massKg, heightFt });
    const st = { base: 0.55 };
    run(b, 15, () => holdVs(b, 0, st));
    const coll = b.model.throttle, t0 = b.t;
    b.sys.setKey(0);
    let vrsMax = 0, vyMin = 0, hMax = 0;
    run(b, seconds, () => {
        b.model.throttle = Math.max(0, coll * (1 - (b.t - t0)));
        vrsMax = Math.max(vrsMax, b.model.vortexRing);
        vyMin = Math.min(vyMin, fpm(b.model.velocity.y));
        hMax = Math.max(hMax, Math.hypot(b.model.velocity.x, b.model.velocity.z) / KT);
    });
    return { vrsMax, vyMin, hMax, crashed: b.model.crashed };
}

// --- Pales dans la poutre de queue (US-153 ; docs/recherches/US-153-pales-poutre.md) ----------------------------------
// Coupure moteur (clé sur OFF) depuis le palier à kt KIAS (heightFt au-dessus d'un sol plat, 20 s de palier) : collectif
// tenu hold s (Infinity : tenu jusqu'au bout, SN-24), puis baissé à fond en lower s (essai Robinson / FAA de 1995, AAIB
// 5/2005 p. 107-108 : 1,1 s puis 0,9 s) ; vitesse tenue au cyclique (holdSpeed ; aide en marche, comme le jeu), manche tiré
// en plus de pull (part de la course ; négatif : poussé, -2 : poussé à fond ; manche borné à ±1) à partir de pullAt s après
// la coupure ; seconds s au plus (arrêt au crash). circle (s ; 0 : sans) : pilote « manche en rond » dès la coupure, à la
// place de holdSpeed et de pull, comme stickCircle : manche poussé à fond, puis un tour complet toutes les circle s (vers
// la gauche après la poussée) jusqu'à la fin du vol (relecture du 19/12/2026 : manche qui va et vient de part et d'autre
// de sa position au début du décrochage, borne du rotor décroché éprouvée dans les deux sens).
// Rend, tant que la poutre est entière : le régime mini (%), le battement vers l'arrière maxi (aftFlap, °) et vers le bas
// au-dessus de la poutre maxi (boomFlap, °), l'instant (s après la coupure) du décrochage plein (rotorStall 1) et le régime
// à cet instant (stallRotor, %), l'instant où la condition de contact (battement vers le bas ≥ boomStrikeAngle, sous 80 %,
// en vol) est remplie la première fois (conditionAt) et les tours de rotor faits depuis jusqu'au contact (revsToContact) ; l'excès maxi de cyclique arrière de
// l'aide rotor décroché (assistAft : cyclique au-delà de celui d'avant le décrochage plus ce que le pilote de test a tiré
// en plus depuis, part de la course ; assistAftCut : de même après la coupe, contre une ancre gardée jusqu'à la fin du
// vol (décrochage en cours à la coupe, ou premier qui suit), à chaque pas, rotor décroché ou non, mode faible G de l'aide
// compris ; dont assistAftCutLowG : pendant le faible G (_unload > 0) ; assistAftCutAnchor : de même contre l'ancre du
// modèle au dernier pas avant la coupe (stalledAtCut : rotor décroché à la coupe), voir plus bas ; lowGAfterCut : s passées en faible G, rotor
// décroché, poutre coupée ; restallsAfterCut : nouveaux décrochages du rotor, poutre coupée, après au moins un pas du
// relevé sans décrochage ; rotorMinCut : régime mini après la coupe, %) ; le contact (instant, régime %, hauteur perdue
// depuis la coupure en ft, hauteur en ft, assiette et inclinaison en °, vitesse verticale en ft/min) ; la vitesse de lacet (°/s, valeur absolue) moyenne sur la seconde d'avant le contact et maxi après ; la poussée du
// rotor anticouple maxi après (N) ; les vibrations avant le contact (boomWarning, buffet : warnAt, instant où
// l'avertissement passe 0,3 dans la dernière suite qui mène au contact ; warnMax, avertissement maxi ; buffetBefore, vibrations maxi avant le contact)
// et après (buffetAfter, maxi) ; le crash (instant, raison, hauteur des patins en ft) ; les échantillons du carnet de
// vols (10 par seconde, champs lus par le débriefing) et ses événements ('poutre' { rotor } au contact, comme simulator.js,
// 'crash')
export function tailboomCut({ massKg = 930, kt = 100, heightFt = 3000, hold = Infinity, lower = 0.9, pull = 0, pullAt = 0,
    seconds = 40, assist = true, circle = 0, aircraft = R44_HELI } = {}) {
    const b = bench({ massKg, heightFt, ktas: kt, aircraft, assist });
    const m = b.model, c = m.controls, st = { base: 0.5 };
    run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const coll = m.throttle, t0 = b.t, h0 = agl(b);
    b.sys.setKey(0);
    const r = { rotorMin: Infinity, aftFlapMax: 0, boomFlapMax: 0, stallAt: null, stallRotor: null, conditionAt: null, revsToContact: null,
        assistAft: 0, assistAftCut: 0, assistAftCutLowG: 0, assistAftCutAnchor: 0, stalledAtCut: null, lowGAfterCut: 0, restallsAfterCut: 0, rotorMinCut: Infinity, warnAt: null, warnMax: 0, buffetBefore: 0, buffetAfter: 0, contact: null, yawBefore: 0, yawAfter: 0, tailThrustAfter: 0, crashAt: null, crashReason: null, crashFt: null,
        samples: [], events: [] };
    const strike = deg(aircraft.boomStrikeAngle);
    let revs = 0, next = 0, before = null, kept = null, input = c.pitch, anchorBefore = null, anchorCut = null;
    const yaw = [];
    m.addEventListener('tailboom', (e) => {
        r.contact = { t: b.t - t0, rotor: e.rotor, lostFt: (h0 - agl(b)) / FT, ft: agl(b) / FT, pitch: pitch(b), bank: bank(b), vs: fpm(m.velocity.y) };
        r.revsToContact = r.conditionAt === null ? null : revs;
        r.yawBefore = mean(yaw);
        r.events.push({ t: b.t - t0, kind: 'poutre', text: 'Pales dans la poutre de queue', rotor: e.rotor });
    });
    m.addEventListener('crash', (e) => {
        r.crashAt = b.t - t0; r.crashReason = e.reason; r.crashFt = agl(b) / FT;
        r.events.push({ t: b.t - t0, kind: 'crash', text: e.reason });
    });
    run(b, seconds, () => {
        const t = b.t - t0, stick = c.pitch;   // (stick : manche du pas qui vient d'être fait)
        m.throttle = t < hold ? coll : Math.max(0, coll * (1 - (t - hold) / lower));
        if (circle) {
            const a = 2 * Math.PI * t / circle;
            c.pitch = -Math.cos(a);
            c.roll = Math.sin(a);
        } else {
            holdSpeed(b, kt, st);
            if (pull && t >= pullAt) c.pitch = Math.max(-1, Math.min(1, c.pitch + pull));
        }
        if (t >= next - 1e-9) {
            next += 0.1;
            r.samples.push({ t, agl: agl(b) / FT, ground: m.groundLoad > 0.05 ? 1 : 0, throttle: m.throttle, pitchIn: c.pitch,
                rollIn: c.roll, load: m.loadFactor, ias: kias(b), vs: fpm(m.velocity.y), bank: bank(b), rpm: m.rotorPercent,
                rotor: m.rotorPercent, stall: 0 });
        }
        // (aide rotor décroché : cyclique et manche du pilote de test relevés au pas d'avant le décrochage ; avant le contact :
        // assistAft, rotor décroché ; après : assistAftCut, mode faible G de l'aide compris (_unload : cyclique ramené en
        // arrière, SN-11, D41 ; avant le 19/12/2026, laissé de côté) ; assistAftCutLowG, pendant le faible G seulement.
        // Après la coupe, ancre GARDÉE (kept : relevé du décrochage en cours à la coupe, ou du premier qui suit, jamais
        // repris) et apport mesuré à chaque pas jusqu'à la fin du vol, rotor décroché ou non : avant, l'ancre était reprise
        // à chaque nouveau décrochage et l'apport mesuré rotor décroché seulement ; rotor presque arrêté (~7 %), décrochage
        // qui bascule à chaque pas, le cyclique ramené en arrière d'un répit à l'autre ne se voyait pas, relecture du
        // 19/12/2026 : 0,39 de la course)
        if (m.rotorStall > 0) {
            if (before === null && m.tailboomCut) r.restallsAfterCut++;
            before ??= { cyclic: input, stick: c.pitch };
            if (m.tailboomCut) kept ??= before;
            else r.assistAft = Math.max(r.assistAft, m.cyclic.pitch - (before.cyclic + Math.max(0, c.pitch - before.stick)));
        } else before = null;
        if (kept !== null) {
            const excess = m.cyclic.pitch - (kept.cyclic + Math.max(0, c.pitch - kept.stick));
            r.assistAftCut = Math.max(r.assistAftCut, excess);
            if (m._unload > 0) r.assistAftCutLowG = Math.max(r.assistAftCutLowG, excess);
        }
        // (assistAftCutAnchor, relecture du 19/12/2026 : ancre relevée sur le modèle au dernier pas avant la coupe, celle du
        // décrochage en cours à la coupe, sinon celle du premier décrochage qui suit ; apport contre elle, manche du pas fait,
        // à chaque pas jusqu'à la fin du vol. kept, reconstruit d'un pas du relevé (1/120 s) à l'autre, ne suit pas un manche
        // rapide : le modèle s'ancre au sous-pas de 1/240 s et le manche relevé est celui du pas suivant ; manche en rond
        // (2 s), 930 kg, 60 et 120 KIAS : 0,068 et 0,067 sur un modèle qui tient sa borne, 0 contre l'ancre du modèle. Ancre
        // oubliée à la coupe puis reprise au premier décrochage qui suit : vue ici, pas par kept)
        if (!m.tailboomCut) anchorBefore = m._stallPitch;
        else if (anchorCut === null) {
            anchorCut = anchorBefore ?? m._stallPitch;
            r.stalledAtCut = anchorBefore !== null;
        }
        if (anchorCut) {
            r.assistAftCutAnchor = Math.max(r.assistAftCutAnchor, m.cyclic.pitch - (anchorCut.cyclic + Math.max(0, stick - anchorCut.input)));
        }
        if (m.tailboomCut && m.rotorStall > 0 && m._unload > 0) r.lowGAfterCut += DT;
        input = m.cyclic.pitch;
        if (m.tailboomCut) {
            r.rotorMinCut = Math.min(r.rotorMinCut, m.rotorPercent);
            r.yawAfter = Math.max(r.yawAfter, Math.abs(deg(m._omega.y)));
            r.tailThrustAfter = Math.max(r.tailThrustAfter, Math.abs(m.tailThrust));
            r.buffetAfter = Math.max(r.buffetAfter, m.buffet);
            return;
        }
        r.rotorMin = Math.min(r.rotorMin, m.rotorPercent);
        r.aftFlapMax = Math.max(r.aftFlapMax, deg(m.aftFlap));
        r.boomFlapMax = Math.max(r.boomFlapMax, deg(m.boomFlap));
        r.buffetBefore = Math.max(r.buffetBefore, m.buffet);
        r.warnMax = Math.max(r.warnMax, m.boomWarning);
        if (m.boomWarning < 0.3) r.warnAt = null;
        else r.warnAt ??= t;
        if (r.stallAt === null && m.rotorStall >= 1) { r.stallAt = t; r.stallRotor = m.rotorPercent; }
        if (m.groundLoad < 0.05 && m.rotorPercent < 80 && deg(m.boomFlap) >= strike) {
            r.conditionAt ??= t;
            revs += m.rotorSpeed * DT / (2 * Math.PI);
        }
        yaw.push(Math.abs(deg(m._omega.y)));
        if (yaw.length > 120) yaw.shift();
    });
    return { ...r, cut: m.tailboomCut, crashed: m.crashed };
}

// Geste du joueur, rotor décroché (US-153, relecture du 19/12/2026 ; décision de Milan du 19/12/2026 : borne de l'aide =
// cyclique du début du décrochage plus ce que le joueur tire en plus depuis, son geste passe) : coupure moteur depuis le
// palier à kt KIAS (3 000 ft, comme tailboomCut), collectif tenu, vitesse tenue au cyclique jusqu'à ce que l'aide pose sa
// borne (_stallPitch du modèle : l'ancre) ; puis manche tenu à celui de l'ancre pendant wait s, et tiré de gesture en plus
// jusqu'à wait + pulled s. Rend l'ancre, si elle est restée la même (sameAnchor) et le rotor décroché (stalled) tout du
// long, la coupe éventuelle, le cyclique au-delà de celui de l'ancre (part de la course), maxi manche tenu (held) et manche
// tiré (pulled), et l'excès maxi sur la borne (capExcess : cyclique au-delà de l'ancre plus ce que le manche du pas fait a
// tiré en plus)
export function stallPull({ massKg = 930, kt = 60, gesture = 0.3, wait = 0.3, pulled = 0.9 } = {}) {
    const b = bench({ massKg, heightFt: 3000, ktas: kt });
    const m = b.model, c = m.controls, st = { base: 0.5 };
    run(b, 20, () => { holdVs(b, 0, st); holdSpeed(b, kt, st); });
    const coll = m.throttle;
    b.sys.setKey(0);
    const r = { anchor: null, sameAnchor: true, stalled: true, cut: false, held: -Infinity, pulled: -Infinity, capExcess: -Infinity };
    let ref = null, tA = null;
    run(b, 30, () => {
        const stick = c.pitch;   // (manche du pas qui vient d'être fait)
        m.throttle = coll;
        if (ref === null) {
            holdSpeed(b, kt, st);
            if (m._stallPitch) { ref = m._stallPitch; r.anchor = { ...ref }; tA = b.t; c.pitch = ref.input; }
            return;
        }
        const t = b.t - tA;
        if (t > wait + pulled) return false;
        r.sameAnchor &&= m._stallPitch === ref;
        r.stalled &&= m.rotorStall > 0;
        r.cut ||= m.tailboomCut;
        const ahead = m.cyclic.pitch - r.anchor.cyclic;
        if (t <= wait) r.held = Math.max(r.held, ahead);
        else r.pulled = Math.max(r.pulled, ahead);
        r.capExcess = Math.max(r.capExcess, ahead - Math.max(0, stick - r.anchor.input));
        c.pitch = r.anchor.input + (t < wait ? 0 : gesture);
    });
    return r;
}

// Arrêt au sol avec collectif levé (US-153, porte « en vol » du contact : patins chargés) : posé sur sol plat, rotor lancé
// (5 s au ralenti), clé sur OFF, collectif tenu à collective (part de la course) pendant seconds s. Rend, rotor sous 80 %
// et tournant (plus de 5 rad/s) : le battement vers le bas au-dessus de la poutre maxi (boomFlapMax, °), le temps passé
// au-dessus de boomStrikeAngle (aboveStrike, s), l'appui des patins mini (groundLoadMin, part du poids) ; le contact
// éventuel (cut) et le crash
export function groundRundown({ massKg = 930, collective = 0.3, seconds = 60 } = {}) {
    const b = bench({ massKg, onGround: true });
    const m = b.model;
    run(b, 5, () => { m.throttle = 0; });
    b.sys.setKey(0);
    const strike = deg(m.aircraft.boomStrikeAngle);
    const r = { boomFlapMax: 0, aboveStrike: 0, groundLoadMin: 1 };
    run(b, seconds, () => {
        m.throttle = collective;
        if (m.rotorPercent >= 80 || m.rotorSpeed <= 5) return;
        r.boomFlapMax = Math.max(r.boomFlapMax, deg(m.boomFlap));
        if (deg(m.boomFlap) >= strike) r.aboveStrike += DT;
        r.groundLoadMin = Math.min(r.groundLoadMin, m.groundLoad);
    });
    return { ...r, cut: m.tailboomCut, crashed: m.crashed };
}
