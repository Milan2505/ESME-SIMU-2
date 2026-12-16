// Mesure (US-148) : décrochage du Cessna 172P sur le modèle réaliste, aile décrochée et ailerons braqués ; virages
// décrochés selon la méthode du 14 CFR 23.203. Aucun test : sert la note docs/recherches/US-148-decrochage-ailerons.md.
// Banc repris de tests/decrochage-realiste.test.js (2 400 lb, centrage arrière du TCDS 3A12, 1 000 m, air calme, aides
// coupées, entrée à 1 kt/s depuis Vs + 10 kt). Inclinaison : + = aile gauche basse (attitude() des aides de test).
// Lancement : node tools/mesure-decrochage-ailerons.mjs
import { makeAircraft, airborne, run, attitude, bankHold, coordinate, KT, DT } from '../tests/helpers/flight.js';

const RAD = 180 / Math.PI, LB = 0.45359237, IN = 0.0254;
const MASS = 2400 * LB, CG = { avant: 39.5 * IN, arriere: 47.3 * IN }, ALTITUDE = 1000, FT = 0.3048;
const kcas = (m) => m.calibratedSpeed / KT;
const sigma = (m) => Math.sqrt(m.airDensity() / 1.225);
const vsKcas = (m) => m.stallSpeed() * sigma(m) / KT;
const fmt = (x, d = 0) => (x === null || x === undefined ? '-' : x.toFixed(d));

function trimFor(model, speedKt) {
    const A = model.aircraft, target = speedKt * KT / sigma(model);
    let low = A.trimTabMin, high = A.trimTabMax;
    for (let i = 0; i < 40; i++) {
        model.trim = (low + high) / 2;
        if (model.trimSpeed() > target) low = model.trim; else high = model.trim;
    }
}
function setup({ cg = 'arriere', throttle = 0, mass = MASS } = {}) {
    const f = airborne(makeAircraft({ model: 'realiste', seed: 1 }), { altitude: ALTITUDE, speed: 40, throttle });
    const { model } = f;
    model.mass = mass;
    model.cgOffset = CG[cg] - 1.0;
    model.setFlapLevel(0);
    model.flaps = 0;
    const speed = vsKcas(model) + 12;
    airborne(f, { altitude: ALTITUDE, speed: speed * KT / sigma(model), throttle });
    model.setFlapLevel(0);
    model.flaps = 0;
    trimFor(model, speed);
    const cl = model.mass * 9.81 / (0.5 * model.airDensity() * (speed * KT / sigma(model)) ** 2 * model.aircraft.wingArea);
    f.object.rotateX((cl - model.aircraft.cl0) / model.aircraft.clAlpha);
    model.step(DT);
    return f;
}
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
function alphaLoop(f) {
    let integral = null;
    return (targetDeg) => {
        const { model } = f;
        const alpha = model.alpha * RAD, q = model._angularVelocity.x * RAD;
        integral ??= Math.max(-0.5, Math.min(0.5, model.controls.pitch));
        const error = targetDeg - alpha;
        integral = Math.max(-0.8, Math.min(0.8, integral + 0.2 * error * DT));
        model.controls.pitch = Math.max(-1, Math.min(1, integral + 0.08 * error - 0.03 * q));
    };
}
// Entrée à `rate` kt/s depuis Vs + 10 kt, inclinaison tenue à `bankDeg` (ailerons), bille au milieu ; jusqu'au décrochage.
// En virage, la vitesse de décrochage monte (facteur de charge) : la décélération part de la vitesse du moment
function enter(f, { bankDeg = 0, rate = 1, maxSeconds = 120 } = {}) {
    const { model } = f;
    const vs = vsKcas(model);
    const pitch = pitchLoop(f), wings = bankHold(f, bankDeg / RAD), ball = coordinate(f);
    let target = null, pitchTarget = attitude(f).pitch * RAD, previous = kcas(model);
    // Mise en virage d'abord (10 s), vitesse tenue
    run(f, bankDeg ? 10 : 0, { pilot: () => { pitch(pitchTarget + DT * 0.8 * (kcas(model) - vs - 12)); pitchTarget = attitude(f).pitch * RAD; wings(); ball(); } });
    run(f, maxSeconds, { pilot: () => {
        const speed = kcas(model);
        target = target === null ? Math.min(speed, vs + 10 / Math.sqrt(Math.cos(bankDeg / RAD))) : Math.max(0, target - rate * DT);
        const r = (speed - previous) / DT;
        previous = speed;
        pitchTarget = Math.max(-10, Math.min(30, pitchTarget + DT * (0.8 * (speed - target) + 1.5 * (r + rate))));
        pitch(pitchTarget);
        wings(); ball();
    }, until: () => model.stalled });
    return model.stalled;
}
// Après le décrochage : manche jusqu'en butée et tenu `hold` s, ailerons `roll` (-1..1, ou fonction du temps), palonnier
// au neutre ou bille au milieu (`rudder` : 'neutre' | 'bille') ; puis sortie standard (incidence sous l'alarme, plein gaz,
// ailes à plat, bille au milieu, ressource douce). Rend l'inclinaison à chaque seconde du maintien, ses extrêmes et
// la perte d'altitude
function holdThenRecover(f, { hold = 2, roll = 0, rudder = 'bille', maxSeconds = 40 } = {}) {
    const { model, object } = f;
    const alpha = alphaLoop(f), wings = bankHold(f, 0), ball = coordinate(f);
    const start = attitude(f), y0 = object.position.y;
    const r = { at: [], maxLeft: -Infinity, maxRight: -Infinity, maxHold: 0, yMin: y0, level: false, spin: 0, startBank: start.bank * RAD, maxHeading: 0, maxRollRate: 0 };
    let phase = hold > 0 ? 'hold' : 'lower', stop = null, nextMark = 1;
    run(f, maxSeconds, { pilot: (t) => {
        const a = attitude(f), bank = a.bank * RAD;
        if (phase === 'hold') {
            model.controls.pitch = Math.min(1, model.controls.pitch + DT);
            model.controls.roll = typeof roll === 'function' ? roll(t, a) : roll;
            if (rudder === 'bille') ball(); else model.controls.yaw = typeof rudder === 'number' ? rudder : 0;
            if (model.controls.pitch >= 1) stop ??= t;
            r.maxHold = Math.max(r.maxHold, Math.abs(bank));
            r.holdHeading = Math.max(r.holdHeading ?? 0, Math.abs(((a.heading - start.heading + 540) % 360) - 180));
            r.holdRollRate = Math.max(r.holdRollRate ?? 0, Math.abs(model._angularVelocity.z) * RAD);
            r.holdBankEnd = bank;
            if (t >= nextMark) { r.at.push(bank); nextMark++; }
            if (stop !== null && t - stop >= hold) { phase = 'lower'; r.bankEndHold = bank; }
        } else if (phase === 'lower') {
            alpha(model.warningAlpha() * RAD - 1);
            model.throttle = 1;
            wings(); ball();
            if (!model.stalled && !model.nearStall()) phase = 'pullout';
        } else if (phase === 'pullout') {
            const limit = model.loadFactor > 1.8 ? model.alpha * RAD - 2 : model.warningAlpha() * RAD - 1;
            alpha(limit);
            wings(); ball();
            if (model.velocity.y >= 0) { phase = 'done'; r.level = true; }
        }
        r.maxHeading = Math.max(r.maxHeading, Math.abs(((a.heading - start.heading + 540) % 360) - 180));
        r.maxRollRate = Math.max(r.maxRollRate, Math.abs(model._angularVelocity.z) * RAD);
        r.maxLeft = Math.max(r.maxLeft, bank);
        r.maxRight = Math.max(r.maxRight, -bank);
        r.spin = Math.max(r.spin, Math.abs(model._angularVelocity.y) * RAD);
        r.yMin = Math.min(r.yMin, object.position.y);
    }, until: () => phase === 'done' });
    r.lostFt = (y0 - r.yMin) / FT;
    r.crashed = model.crashed;
    return r;
}

// Sens des ailerons : commande roll +1 en vol normal (60 KCAS), 1 s
{
    const f = setup({ throttle: 0.5 });
    run(f, 1, { pilot: () => { f.model.controls.roll = 1; } });
    console.log(`Sens : roll = +1 pendant 1 s en vol normal -> inclinaison ${fmt(attitude(f).bank * RAD, 1)}° (+ = aile gauche basse)`);
}

console.log('\nA. Décrochage ailes à plat, puis manche en butée tenu 2 s avec ailerons à fond, puis sortie standard');
for (const throttle of [0, 0.75]) for (const cg of ['avant', 'arriere']) for (const rudder of ['neutre', 'bille']) for (const roll of [1, -1, 0.5, -0.5]) {
    const f = setup({ throttle, cg });
    enter(f);
    const r = holdThenRecover(f, { hold: 2, roll, rudder });
    console.log(`gaz ${throttle}, centrage ${cg}, palonnier ${rudder}, ailerons ${roll} : inclinaison à 1, 2, 3 s ${r.at.slice(0, 3).map((x) => fmt(x)).join(' / ')}°, fin du maintien ${fmt(r.bankEndHold)}°, max gauche ${fmt(r.maxLeft)}°, max droite ${fmt(r.maxRight)}°, lacet max ${fmt(r.spin)}°/s, ${fmt(r.lostFt)} ft${r.level ? '' : ', PAS DE SORTIE'}`);
}

console.log('\nB. AFH p. 5-14 : roulis à gauche à la rupture (10 °/s), ailerons à droite à fond pour relever l\'aile, manche tenu 2 s');
for (const throttle of [0, 0.75]) for (const rudder of ['neutre', 'bille']) {
    const f = setup({ throttle });
    enter(f);
    f.model._angularVelocity.z += 10 / RAD;   // (p = -w.z : roulis à gauche)
    // ailerons « vers la droite » : signe opposé à celui qui incline à gauche (voir « Sens »)
    const probe = setup({ throttle: 0.5 });
    run(probe, 1, { pilot: () => { probe.model.controls.roll = 1; } });
    const rightRoll = attitude(probe).bank > 0 ? -1 : 1;
    const r = holdThenRecover(f, { hold: 2, roll: rightRoll, rudder });
    console.log(`gaz ${throttle}, palonnier ${rudder} : inclinaison à 1, 2, 3 s ${r.at.slice(0, 3).map((x) => fmt(x)).join(' / ')}°, max gauche ${fmt(r.maxLeft)}°, max droite ${fmt(r.maxRight)}°, ${fmt(r.lostFt)} ft`);
}

console.log('\nC. 14 CFR 23.203 : virage à 30° coordonné, décélération 1 kt/s (virage) ou 4 kt/s (accéléré) jusqu\'au décrochage, sortie normale');
for (const [rate, label] of [[1, 'virage décroché'], [4, 'virage accéléré']]) for (const throttle of [0, 0.75]) for (const side of [1, -1]) for (const hold of [0, 1]) {
    const f = setup({ throttle });
    const stalled = enter(f, { bankDeg: 30 * side, rate });
    const r = holdThenRecover(f, { hold, roll: (t, a) => { const b = a.bank * RAD; return Math.max(-1, Math.min(1, 2.5 * (30 * side - b) / RAD)); } });
    const orig = side > 0 ? r.maxLeft : r.maxRight, opp = side > 0 ? r.maxRight : r.maxLeft;
    console.log(`${label}, gaz ${throttle}, virage ${side > 0 ? 'gauche' : 'droite'}, maintien ${hold} s : décroché ${stalled}, inclinaison au décrochage ${fmt(r.startBank)}°, max sens du virage ${fmt(orig)}°, max sens opposé ${fmt(opp)}°, ${fmt(r.lostFt)} ft${r.level ? '' : ', PAS DE SORTIE'}`);
}

// D. CAR 3.120(c) et 23.201(a) : roulis produit et corrigé sans inversion jusqu'au tangage à piquer. Entrée à 1 kt/s
// ailes à plat ; ailerons à fond d'un côté à partir de `lead` s avant le décrochage (model.stalled), bille au milieu au
// palonnier ; le manche continue de tirer (boucle d'entrée, puis 1 course/s jusqu'en butée après le décrochage).
// Rend l'inclinaison 0,5 et 1 s après la mise des ailerons, les instants du décrochage, du manche en butée et du tangage à
// piquer (nez 2° sous son plus haut), et l'instant où le roulis repart à l'opposé de la commande
function entryWithAileron({ throttle, lead, roll }) {
    // 1er passage : durée de l'entrée jusqu'au décrochage
    const probe = setup({ throttle });
    let tStall = null;
    {
        const { model } = probe;
        const vs = vsKcas(model), pitch = pitchLoop(probe), wings = bankHold(probe, 0), ball = coordinate(probe);
        let target = null, pitchTarget = attitude(probe).pitch * RAD, previous = kcas(model);
        tStall = run(probe, 120, { pilot: () => {
            const speed = kcas(model);
            target = target === null ? Math.min(speed, vs + 10) : Math.max(0, target - DT);
            const r = (speed - previous) / DT; previous = speed;
            pitchTarget = Math.max(-10, Math.min(30, pitchTarget + DT * (0.8 * (speed - target) + 1.5 * (r + 1))));
            pitch(pitchTarget); wings(); ball();
        }, until: () => model.stalled });
    }
    const f = setup({ throttle });
    const { model } = f;
    const vs = vsKcas(model), pitch = pitchLoop(f), wings = bankHold(f, 0), ball = coordinate(f);
    let target = null, pitchTarget = attitude(f).pitch * RAD, previous = kcas(model), top = -Infinity, stalledAt = null;
    const tStart = Math.max(0, tStall - lead), out = { tStall, noseDown: null, bank05: null, bank1: null, bank0: null };
    run(f, tStart + 2.5, { pilot: (t) => {
        const speed = kcas(model), a = attitude(f);
        if (!model.stalled && stalledAt === null) {
            target = target === null ? Math.min(speed, vs + 10) : Math.max(0, target - DT);
            const r = (speed - previous) / DT; previous = speed;
            pitchTarget = Math.max(-10, Math.min(30, pitchTarget + DT * (0.8 * (speed - target) + 1.5 * (r + 1))));
            pitch(pitchTarget);
        } else {
            stalledAt ??= t;
            model.controls.pitch = Math.min(1, model.controls.pitch + DT);
            if (model.controls.pitch >= 1) out.stop ??= t;
            top = Math.max(top, a.pitch * RAD);
            if (out.noseDown === null && a.pitch * RAD < top - 2) { out.noseDown = t; out.bankNose = a.bank * RAD; }
        }
        if (t < tStart) wings(); else { model.controls.roll = roll; out.bank0 ??= a.bank * RAD; }
        ball();
        if (out.bank05 === null && t >= tStart + 0.5) out.bank05 = a.bank * RAD;
        if (out.bank1 === null && t >= tStart + 1) out.bank1 = a.bank * RAD;
        // Inclinaison dans le sens commandé : plus haut atteint, puis instant où elle repart dans l'autre sens (1° sous ce
        // plus haut ; le plus haut n'est plus suivi ensuite : l'inclinaison passe par ±180° quand l'avion se retourne)
        if (t >= tStart && out.reversed === undefined) {
            const commanded = a.bank * RAD * Math.sign(roll);
            out.peak = Math.max(out.peak ?? 0, commanded);
            if (commanded < out.peak - 1) out.reversed = t;
        }
    } });
    out.stalledAt = stalledAt;
    out.tStart = tStart;
    return out;
}
console.log('\nD. Ailerons braqués pendant l\'entrée (roll = +1 : commande « aile gauche basse »), bille au milieu ; temps depuis le début de l\'entrée');
for (const throttle of [0, 0.75]) for (const roll of [1, 0.5, 0.25]) for (const lead of [3, 1, 0]) {
    const o = entryWithAileron({ throttle, lead, roll });
    const rel = (x) => (x === null ? '-' : (x - o.tStart).toFixed(2));
    console.log(`gaz ${throttle}, ailerons ${roll} ${lead} s avant le décrochage : roulis commandé jusqu'à ${fmt(o.peak, 1)}°, `
        + `repart dans l'autre sens à ${rel(o.reversed ?? null)} s ; décroché à ${rel(o.stalledAt)} s, manche en butée à `
        + `${rel(o.stop ?? null)} s, nez qui tombe à ${rel(o.noseDown)} s (après la mise des ailerons) ; inclinaison `
        + `${fmt(o.bank05, 1)}° à 0,5 s, ${fmt(o.bank1, 1)}° à 1 s, ${fmt(o.bankNose ?? null, 1)}° au tangage à piquer`);
}

// E. NASA TP-1927 fig. 7 (p. 34-35) : décrochage ailes à plat à pleine puissance, manche tenu en butée ~9 s (de 16 à 25 s),
// ailerons presque au neutre (+1 à +3°, vers la gauche, sur ±20°), palonnier presque au neutre (-3° : un peu à droite, sur
// ±17,7°). Mesuré en vol : aile droite tombée de 40° au plus vers 20 s, revenue vers 0° à 23 s manche toujours en butée,
// roulis ±30°/s au plus, cap -70°. Ici : ailerons et palonnier fixes pendant 9 s de manche en butée, puis sortie standard
const AIL = 20, RUD = 17.7;
console.log('\nE. NASA TP-1927 fig. 7 : pleine puissance, manche tenu 9 s, ailerons et palonnier fixes presque au neutre');
for (const cg of ['avant', 'arriere']) for (const [ail, rud] of [[0, 0], [2, -3], [0, -3], [2, 0]]) {
    const f = setup({ throttle: 1, cg });
    enter(f);
    const r = holdThenRecover(f, { hold: 9, roll: ail / AIL, rudder: rud / RUD });
    console.log(`centrage ${cg}, ailerons ${ail}° à gauche, palonnier ${-rud}° à droite : manche tenu 9 s, inclinaison max ${fmt(r.maxHold)}° `
        + `(fin du maintien ${fmt(r.holdBankEnd)}°), roulis max ${fmt(r.holdRollRate)}°/s, cap ${fmt(r.holdHeading)}° ; avec la sortie : `
        + `${fmt(r.lostFt)} ft`);
}
// Durée du maintien, et palonnier qui garde la bille au milieu
for (const cg of ['avant', 'arriere']) for (const [ail, rud] of [[2, -3], [2, 'bille'], [0.5, 0]]) for (const hold of [2, 5]) {
    const f = setup({ throttle: 1, cg });
    enter(f);
    const r = holdThenRecover(f, { hold, roll: ail / AIL, rudder: typeof rud === 'number' ? rud / RUD : rud });
    console.log(`centrage ${cg}, ailerons ${ail}° à gauche, palonnier ${typeof rud === 'number' ? `${-rud}° à droite` : 'bille au milieu'}, `
        + `manche tenu ${hold} s : inclinaison max ${fmt(r.maxHold)}°, roulis max ${fmt(r.holdRollRate)}°/s, cap ${fmt(r.holdHeading)}° ; `
        + `inclinaison max avec la sortie ${fmt(Math.max(r.maxLeft, r.maxRight))}°, ${fmt(r.lostFt)} ft`);
}
// Chargement de l'avion de la NASA (fig. 5 p. 31) : ~905 kg, centrage ~23 % de la corde moyenne, soit ~39,5 in si le bord
// d'attaque de la corde moyenne est à ~26 in (valeur non relue) : le centrage « avant » du banc
console.log('\nE bis. Même essai au chargement de la NASA (905 kg, centrage ~39,5 in)');
for (const [ail, rud] of [[2, -3], [0, -3], [2, 0], [2, 'bille']]) for (const hold of [2, 5, 9]) {
    const f = setup({ throttle: 1, cg: 'avant', mass: 905 });
    enter(f);
    const r = holdThenRecover(f, { hold, roll: ail / AIL, rudder: typeof rud === 'number' ? rud / RUD : rud });
    console.log(`ailerons ${ail}° à gauche, palonnier ${typeof rud === 'number' ? `${-rud}° à droite` : 'bille au milieu'}, `
        + `manche tenu ${hold} s : inclinaison max ${fmt(r.maxHold)}° (fin ${fmt(r.holdBankEnd)}°), roulis max ${fmt(r.holdRollRate)}°/s, `
        + `cap ${fmt(r.holdHeading)}° ; avec la sortie ${fmt(Math.max(r.maxLeft, r.maxRight))}°, ${fmt(r.lostFt)} ft`);
}

// F. NASA TP-1927 fig. 16, 17, 18 (p. 55-60) : entrée en vrille à gauche depuis le palier à 29 m/s (56 KIAS), puissance
// du palier ; palonnier à gauche à fond et manche en butée arrière, ailerons à fond 1 s plus tard (fig. 16 : à droite,
// contre la vrille ; fig. 17 : à gauche, avec) ou en même temps (fig. 18 : à gauche). Mesuré en vol : fig. 16, inclinaison
// ~30° à gauche 3,8 s après le palonnier, p ~-60°/s, Ω 75°/s au plus ; fig. 17 et 18, ~150° à gauche ~3 s après le
// palonnier, p ~-100°/s à 2 s, ~-200°/s aux 2e et 3e tours, Ω ~200 à 250°/s. (Attitudes du gyroscope faussées dès que
// l'assiette passe -85° : comparer seulement avant.) Ici : 905 kg, centrage ~39,5 in, gaz 0,5 (palier approché), entrée
// à 1 kt/s jusqu'au décrochage (comme la NASA : vitesse qui baisse jusqu'à ~27 m/s), puis les commandes de vrille
console.log('\nF. NASA TP-1927 fig. 16-18 : entrée en vrille à gauche, ailerons contre ou avec la vrille');
for (const [aileron, delay, label] of [[-1, 1, 'fig. 16, ailerons à droite (contre), 1 s après'], [1, 1, 'fig. 17, ailerons à gauche (avec), 1 s après'],
    [1, 0, 'fig. 18, ailerons à gauche (avec), sans délai'], [0, 0, 'ailerons au neutre']]) {
    const f = setup({ throttle: 0.5, cg: 'avant', mass: 905 });
    enter(f);
    const { model } = f;
    const marks = {};
    let maxOmega = 0, minPitch = 0;
    run(f, 6, { pilot: (t) => {
        model.controls.yaw = 1;
        model.controls.pitch = Math.min(1, model.controls.pitch + 2 * DT);   // (manche en butée en moins d'une demi-seconde)
        model.controls.roll = t >= delay ? aileron : 0;
        const a = attitude(f), w = model._angularVelocity;
        maxOmega = Math.max(maxOmega, Math.hypot(w.x, w.y, w.z) * RAD);
        minPitch = Math.min(minPitch, a.pitch * RAD);
        for (const s of [1, 2, 3, 4]) if (marks[s] === undefined && t >= s) marks[s] = `${fmt(a.bank * RAD)}° (p ${fmt(-w.z * RAD)}°/s, assiette ${fmt(a.pitch * RAD)}°)`;
    } });
    console.log(`${label} : inclinaison (+ = gauche) à 1 s ${marks[1]}, 2 s ${marks[2]}, 3 s ${marks[3]}, 4 s ${marks[4]} ; Ω max ${fmt(maxOmega)}°/s en 6 s`);
}
