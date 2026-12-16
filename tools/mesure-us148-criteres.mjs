// Mesure (US-148) : critères A à D relus par Milan le 16/12/2026 (docs/recherches/US-148-decrochage-ailerons.md), tirés
// des essais en vol du Cessna 172 de la NASA (NASA TP-1927, 1982), sur le modèle réaliste du 172P. Les critères sont aussi
// des tests en todo (US-156) : le modèle actuel en manque trois (A, B, D) et la tentative de correction du 16/12/2026 a buté sur un
// conflit décrit dans la note. Ce script garde le banc des critères (repris de tests/decrochage-realiste.test.js : même
// entrée au décrochage) pour la suite.
// Lancement : node tools/mesure-us148-criteres.mjs ['{"ClrStall": …}']
// L'argument facultatif remplace des tables de js/data/C172pAero.js pour un essai (objet partagé avec le modèle).
import { makeAircraft, airborne, run, attitude, bankHold, coordinate, KT, DT } from '../tests/helpers/flight.js';
import { C172P_AERO } from '../js/data/C172pAero.js';

Object.assign(C172P_AERO, JSON.parse(process.argv[2] ?? '{}'));
const RAD = 180 / Math.PI, LB = 0.45359237, IN = 0.0254;
const MASS = 2400 * LB;
const CG = { avant: 39.5 * IN, arriere: 47.3 * IN };   // TCDS 3A12 p. 13 ; cgOffset : écart au centrage de référence (1,0 m)
const ALTITUDE = 1000;
const kcas = (model) => model.calibratedSpeed / KT;
const sigma = (model) => Math.sqrt(model.airDensity() / 1.225);
// Vitesse de décrochage en vol rectiligne (KCAS) de la configuration : CLmax du modèle
const vsKcas = (model) => model.stallSpeed() * sigma(model) / KT;
// Trim réglé pour tenir `speedKt` (KCAS) manche lâché, dans ses butées (le pilote trime pendant la mise en configuration)
function trimFor(model, speedKt) {
    const A = model.aircraft, target = speedKt * KT / sigma(model);
    let low = A.trimTabMin, high = A.trimTabMax;
    for (let i = 0; i < 40; i++) {
        model.trim = (low + high) / 2;
        if (model.trimSpeed() > target) low = model.trim; else high = model.trim;
    }
}

// Avion en palier à `speedKt` (KCAS ; par défaut Vs + 12 kt), trimé, 2 400 lb (ou `mass`, en kg), au centrage et aux
// volets demandés
function setup({ flapLevel = 0, cg = 'arriere', throttle = 0, speedKt = null, seed = 1, mass = MASS } = {}) {
    const f = airborne(makeAircraft({ model: 'realiste', seed }), { altitude: ALTITUDE, speed: 40, throttle });
    const { model } = f;
    model.mass = mass;
    model.cgOffset = CG[cg] - 1.0;
    model.setFlapLevel(flapLevel);
    model.flaps = model.aircraft.flapLevels[flapLevel] / model.aircraft.flapLevels.at(-1);
    const speed = speedKt ?? vsKcas(model) + 12;
    airborne(f, { altitude: ALTITUDE, speed: speed * KT / sigma(model), throttle });
    model.setFlapLevel(flapLevel);
    model.flaps = model.aircraft.flapLevels[flapLevel] / model.aircraft.flapLevels.at(-1);
    trimFor(model, speed);
    // Incidence du palier dès le départ (avion lancé nez sur la trajectoire : sinon il tombe en commençant)
    const cl = model.mass * 9.81 / (0.5 * model.airDensity() * (speed * KT / sigma(model)) ** 2 * model.aircraft.wingArea);
    const alpha = (cl - model.aircraft.cl0 - model.aircraft.flapLift * model.flaps) / model.aircraft.clAlpha;
    f.object.rotateX(alpha);
    model.step(DT);   // (vitesses des instruments calculées)
    return f;
}

// Pilote d'essai, assiette au manche : boucle interne (assiette visée, amortie par la vitesse de tangage), intégrale bornée
function pitchLoop(f) {
    let integral = null;
    return (targetDeg) => {
        const { model } = f;
        const pitch = attitude(f).pitch * RAD, q = model._angularVelocity.x * RAD;
        integral ??= model.controls.pitch;
        const error = targetDeg - pitch;
        integral = Math.max(-0.6, Math.min(0.9, integral + 0.04 * error * DT));
        model.controls.pitch = Math.max(-1, Math.min(1, integral + 0.06 * error - 0.04 * q));
    };
}
// Entrée : ailes à plat (ailerons), bille au milieu (palonnier), vitesse visée qui décroît de 1 kt/s depuis Vs + 10 kt
// (23.201(b)) ; s'arrête au décrochage (model.stalled). Rend les mesures de l'entrée
function enter(f, { maxSeconds = 90, keepWings = true } = {}) {
    const { model } = f;
    const vs = vsKcas(model);
    const pitch = pitchLoop(f), wings = bankHold(f, 0), ball = coordinate(f);
    let target = null, pitchTarget = attitude(f).pitch * RAD, previous = kcas(model);
    const r = { vs, warnKt: null, stallKt: null, warnContinuous: true, buffetBeforeWarn: 0, buffet: [], tStall: null, yStall: null, pitchStall: null };
    let lastKt = kcas(model);
    const t = run(f, maxSeconds, { pilot: (time) => {
        const speed = kcas(model);
        // Vitesse visée : on rejoint Vs + 10 kt, puis -1 kt/s
        target = target === null ? Math.min(speed, vs + 10) : Math.max(0, target - (speed <= vs + 10.5 ? DT : 0));
        if (speed > vs + 10.5) target = vs + 10;
        const rate = (speed - previous) / DT;
        previous = speed;
        // Trop vite : assiette plus haute ; anticipation sur la décélération (visée : -1 kt/s sous Vs + 10)
        pitchTarget = Math.max(-10, Math.min(25, pitchTarget + DT * (0.8 * (speed - target) + 1.5 * (rate + (speed <= vs + 10.5 ? 1 : 0)))));
        pitch(pitchTarget);
        if (keepWings) { wings(); ball(); }
        if (model.nearStall()) { if (r.warnKt === null) r.warnKt = speed; } else if (r.warnKt !== null) r.warnContinuous = false;
        if (r.warnKt === null) r.buffetBeforeWarn = Math.max(r.buffetBeforeWarn, model.buffet);
        r.buffet.push([model.alpha, model.buffet]);
        if (!model.stalled) lastKt = speed;
        r.time = time;
    }, until: () => model.stalled });
    r.stalled = model.stalled;
    r.stallKt = lastKt;
    r.seconds = t;
    r.tStall = t;
    r.yStall = f.object.position.y;
    r.pitchStall = attitude(f).pitch * RAD;
    r.alphaStall = model.alpha * RAD;
    return r;
}

const fmt = (x, d = 1) => (x === null || x === undefined ? '-' : x.toFixed(d));
const NASA = { mass: 905, cg: 'avant', aileron: 20, rudder: 17.7 };

// Décrochage ailes à plat, manche amené en butée (1 course/s) et tenu `hold` s, ailerons et palonnier fixes (commandes
// -1..1 : roll + = aile gauche basse, yaw + = pied gauche). Mesures sur toute la tenue
function nasaHold({ throttle, roll, yaw, hold }) {
    const f = setup({ throttle, cg: NASA.cg, mass: NASA.mass }), { model } = f;
    const entry = enter(f);
    const start = attitude(f);
    const r = { entered: entry.stalled, maxBank: 0, maxRollRate: 0, maxHeading: 0, peakAt: 0, backUnder15: false, endBank: 0 };
    let stop = null;
    run(f, hold + 3, { pilot: (t) => {
        Object.assign(model.controls, { pitch: Math.min(1, model.controls.pitch + DT), roll, yaw });
        if (model.controls.pitch >= 1) stop ??= t;
        const a = attitude(f), bank = Math.abs(a.bank * RAD);
        if (bank > r.maxBank) { r.maxBank = bank; r.peakAt = t; r.backUnder15 = false; }
        if (r.maxBank > 15 && bank < 15) r.backUnder15 = true;
        r.maxRollRate = Math.max(r.maxRollRate, Math.abs(model._angularVelocity.z) * RAD);
        r.maxHeading = Math.max(r.maxHeading, Math.abs(((a.heading - start.heading + 540) % 360) - 180));
        r.endBank = bank;
    }, until: (t) => stop !== null && t - stop >= hold });
    if (r.maxBank <= 15) r.backUnder15 = true;
    r.crashed = model.crashed;
    return r;
}


// Entrée en vrille à gauche (fig. 16 à 18) : décrochage ailes à plat à la puissance du palier (gaz 0,5), puis palonnier à
// gauche à fond et manche en butée (2 courses/s), ailerons à fond `aileron` (+1 : à gauche, avec la vrille ; -1 : à
// droite, contre) `delay` s après le palonnier, tenus 5 s. Mesures : vitesse angulaire totale Ω max, inclinaison à 3,8 s,
// plus forte inclinaison à gauche jusqu'à 3,5 s, vitesse de roulis à 2 s (p + = à droite)
function nasaSpinEntry({ aileron, delay }) {
    const f = setup({ throttle: 0.5, cg: NASA.cg, mass: NASA.mass }), { model } = f;
    const entry = enter(f);
    const r = { entered: entry.stalled, maxOmega: 0, bank38: null, maxLeft: -Infinity, p2: null };
    let wrapped = false, previous = 0;
    run(f, 5, { pilot: (t) => {
        Object.assign(model.controls, { yaw: 1, pitch: Math.min(1, model.controls.pitch + 2 * DT), roll: t >= delay ? aileron : 0 });
        const w = model._angularVelocity, bank = attitude(f).bank * RAD;
        r.maxOmega = Math.max(r.maxOmega, Math.hypot(w.x, w.y, w.z) * RAD);
        // (passage par ±180° : l'inclinaison à gauche n'est plus suivie ensuite)
        if (previous > 90 && bank < -90) wrapped = true;
        if (t <= 3.5 && !wrapped) r.maxLeft = Math.max(r.maxLeft, bank);
        previous = bank;
        if (r.bank38 === null && t >= 3.8) r.bank38 = bank;
        if (r.p2 === null && t >= 2) r.p2 = -w.z * RAD;
    } });
    r.crashed = model.crashed;
    return r;
}



const ok = (c) => (c ? 'tenu' : 'MANQUÉ');
const A = nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: -3 / NASA.rudder, hold: 9 });
console.log(`A (fig. 7 p. 34-35 : 60°, 45°/s, 90°, retour sous 15°) ${ok(A.entered && !A.crashed && A.maxBank <= 60 && A.maxRollRate <= 45 && A.maxHeading <= 90 && A.backUnder15)} : `
    + `inclinaison ${fmt(A.maxBank)}°, roulis ${fmt(A.maxRollRate)}°/s, cap ${fmt(A.maxHeading)}°, retour sous 15° ${A.backUnder15}`);
const B = nasaSpinEntry({ aileron: -1, delay: 1 });
console.log(`B (fig. 16 p. 55-56 : Ω 100°/s, 45° à 3,8 s) ${ok(B.entered && B.maxOmega <= 100 && Math.abs(B.bank38) <= 45)} : Ω ${fmt(B.maxOmega)}°/s, inclinaison à 3,8 s ${fmt(B.bank38)}°`);
for (const delay of [0, 1]) {
    const C = nasaSpinEntry({ aileron: 1, delay });
    console.log(`C (fig. ${delay ? 17 : 18} : 120° en 3,5 s, -80°/s à 2 s), ailerons ${delay} s après le palonnier ${ok(C.entered && C.maxLeft >= 120 && C.p2 <= -80)} : `
        + `inclinaison à gauche ${fmt(C.maxLeft)}°, roulis à 2 s ${fmt(C.p2)}°/s`);
}
const [against, neutral, pro] = [-1, 0, 1].map((aileron) => nasaSpinEntry({ aileron, delay: 1 }).maxOmega);
console.log(`D (texte p. 11 : contre < neutre < avec) ${ok(against < neutral && neutral < pro)} : ${fmt(against)} / ${fmt(neutral)} / ${fmt(pro)}°/s`);
// Sensibilité du critère A à la position des commandes (fig. 7 : ailerons +1 à +3°)
for (const [ail, rud] of [[1, -3], [3, -3], [0, -3], [2, 0], [0, 0]]) {
    const r = nasaHold({ throttle: 1, roll: ail / NASA.aileron, yaw: rud / NASA.rudder, hold: 9 });
    console.log(`  A, ailerons ${ail}° à gauche, direction ${-rud}° à droite : inclinaison ${fmt(r.maxBank)}°, roulis ${fmt(r.maxRollRate)}°/s, cap ${fmt(r.maxHeading)}°, retour sous 15° ${r.backUnder15}`);
}
