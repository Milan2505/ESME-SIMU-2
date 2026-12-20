// Mesure (US-156) : autorotation du 172P au décrochage par la portance des demi-ailes. Rejoue, sans navigateur, les
// critères A à D (NASA TP-1927, relus par Milan le 16/12/2026 : tests/decrochage-realiste.test.js), les vrilles du POH
// (tests/flying-qualities.test.js) et la robustesse des critères à ±1° d'ailerons et de direction. Mêmes bancs que les
// tests (copiés ici : les tests ne les exportent pas).
// Lancement : node tools/mesure-us156.mjs [parties] ['{"STALL": {…}, "AERO": {…}}']
//   parties : criteres, vrilles, robustesse, sensibilite-A, centrage, trace-A0 (direction au neutre), trace-A (direction
//   3°), trace-B, trace-C, trace-C-arriere, trace-N, trace-vrille (vrille du POH d'un tour, pas à pas, perte d'altitude),
//   trace-vrille6 (séparées par
//   des virgules ; défaut : criteres,vrilles). L'argument JSON remplace, le temps de l'essai, des constantes de STALL
//   (js/RigidBodyModel.js) ou des tables de js/data/C172pAero.js. (Clés de STALL des essais du 20/12/2026 :
//   autorotation, strips, washout, stripYaw… : code du commit c9fcde0 seulement ; essais d'US-163 (balance rotative
//   ClRot, CnRot, CmRot, rotation ; STALL rotaryBlend, slipstream, residualRollDamping, asymmetricRoll) : code du
//   commit de l'essai US-163 seulement ; note docs/recherches/US-156-autorotation-c172.md). Les traces affichent Ω̂
//   (model.spinRate) et les termes de tangage (model._dbgCm) quand le modèle essayé les donne

// Rien ne s'exécute ni ne se modifie quand le fichier est importé (lancé par node seulement) : un test ou un outil qui
// l'importerait garderait STALL et C172P_AERO intacts (tests/mesure-us156-outil.test.js).
import { pathToFileURL } from 'node:url';
import { Vector3 } from 'three';
import { makeAircraft, airborne, run, attitude, bankHold, coordinate, KT, DT } from '../tests/helpers/flight.js';
import { C172P_AERO } from '../js/data/C172pAero.js';
import { STALL } from '../js/RigidBodyModel.js';

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
const parts = isMain ? (process.argv[2] ?? 'criteres,vrilles').split(',') : [];
if (isMain) {
    const overrides = JSON.parse(process.argv[3] ?? '{}');
    Object.assign(STALL, overrides.STALL ?? {});
    Object.assign(C172P_AERO, overrides.AERO ?? {});
}

const RAD = 180 / Math.PI, LB = 0.45359237, IN = 0.0254;
const CG = { avant: 39.5 * IN, arriere: 47.3 * IN };
const ALTITUDE = 1000;
const kcas = (model) => model.calibratedSpeed / KT;
const sigma = (model) => Math.sqrt(model.airDensity() / 1.225);
const vsKcas = (model) => model.stallSpeed() * sigma(model) / KT;
const fmt = (x, d = 1) => (x === null || x === undefined ? '-' : x.toFixed(d));
function trimFor(model, speedKt) {
    const A = model.aircraft, target = speedKt * KT / sigma(model);
    let low = A.trimTabMin, high = A.trimTabMax;
    for (let i = 0; i < 40; i++) {
        model.trim = (low + high) / 2;
        if (model.trimSpeed() > target) low = model.trim; else high = model.trim;
    }
}
function setup({ flapLevel = 0, cg = 'arriere', throttle = 0, speedKt = null, seed = 1, mass = 2400 * LB } = {}) {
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
    const cl = model.mass * 9.81 / (0.5 * model.airDensity() * (speed * KT / sigma(model)) ** 2 * model.aircraft.wingArea);
    const alpha = (cl - model.aircraft.cl0 - model.aircraft.flapLift * model.flaps) / model.aircraft.clAlpha;
    f.object.rotateX(alpha);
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
function enter(f, { maxSeconds = 90 } = {}) {
    const { model } = f;
    const vs = vsKcas(model);
    const pitch = pitchLoop(f), wings = bankHold(f, 0), ball = coordinate(f);
    let target = null, pitchTarget = attitude(f).pitch * RAD, previous = kcas(model);
    run(f, maxSeconds, { pilot: () => {
        const speed = kcas(model);
        target = target === null ? Math.min(speed, vs + 10) : Math.max(0, target - (speed <= vs + 10.5 ? DT : 0));
        if (speed > vs + 10.5) target = vs + 10;
        const rate = (speed - previous) / DT;
        previous = speed;
        pitchTarget = Math.max(-10, Math.min(25, pitchTarget + DT * (0.8 * (speed - target) + 1.5 * (rate + (speed <= vs + 10.5 ? 1 : 0)))));
        pitch(pitchTarget);
        wings(); ball();
    }, until: () => model.stalled });
    return { stalled: model.stalled };
}

const NASA = { mass: 905, cg: 'avant', aileron: 20, rudder: 17.7 };
// Trace : une ligne toutes les `every` s
function tracer(f, every = 0.25) {
    let next = 0;
    return (t, extra = '') => {
        if (t + 1e-9 < next) return;
        next += every;
        const { model } = f, a = attitude(f), w = model._angularVelocity;
        console.log(`  t ${fmt(t, 2)} α ${fmt(model.alpha * RAD)} β ${fmt(model.beta * RAD)} sép ${fmt(model.separation[0], 2)}/${fmt(model.separation[1], 2)} `
            + `assiette ${fmt(a.pitch * RAD)} incl ${fmt(a.bank * RAD)} p ${fmt(-w.z * RAD)} q ${fmt(w.x * RAD)} r ${fmt(-w.y * RAD)} KCAS ${fmt(kcas(model))} ${extra}` + (model._dbgCm ? ` | Cm ${Object.entries(model._dbgCm).map(([k, v]) => k + " " + fmt(v, 3)).join(" ")}` : "") + (model._dbg ? ` | Clβ ${fmt(model._dbg.clb, 3)} Clp ${fmt(model._dbg.clp, 3)} Clr+rot ${fmt(model._dbg.clr, 3)} Clδa ${fmt(model._dbg.da, 3)} Ω̂ ${fmt(model.spinRate, 3)}` : ""));
    };
}
function nasaHold({ throttle, roll, yaw, hold, trace = false, cg = NASA.cg, mass = NASA.mass }) {
    const f = setup({ throttle, cg, mass }), { model } = f;
    const entry = enter(f);
    const start = attitude(f);
    const r = { entered: entry.stalled, maxBank: 0, maxRollRate: 0, maxHeading: 0, peakAt: 0, backUnder15: false, endBank: 0, minPitch: 90, maxAlpha: 0 };
    let stop = null;
    const tr = trace ? tracer(f) : null;
    run(f, hold + 3, { pilot: (t) => {
        Object.assign(model.controls, { pitch: Math.min(1, model.controls.pitch + DT), roll, yaw });
        if (model.controls.pitch >= 1) stop ??= t;
        const a = attitude(f), bank = Math.abs(a.bank * RAD);
        if (bank > r.maxBank) { r.maxBank = bank; r.peakAt = t; r.backUnder15 = false; }
        if (r.maxBank > 15 && bank < 15) r.backUnder15 = true;
        r.maxRollRate = Math.max(r.maxRollRate, Math.abs(model._angularVelocity.z) * RAD);
        r.maxHeading = Math.max(r.maxHeading, Math.abs(((a.heading - start.heading + 540) % 360) - 180));
        r.minPitch = Math.min(r.minPitch, a.pitch * RAD);
        r.maxAlpha = Math.max(r.maxAlpha, model.alpha * RAD);
        r.endBank = bank;
        tr?.(t);
    }, until: (t) => stop !== null && t - stop >= hold });
    if (r.maxBank <= 15) r.backUnder15 = true;
    r.crashed = model.crashed;
    r.ok = r.entered && !r.crashed && r.maxBank <= 60 && r.maxRollRate <= 45 && r.maxHeading <= 90 && r.backUnder15;
    return r;
}
function nasaSpinEntry({ aileron, delay, rudder = 1, trace = false, cg = NASA.cg, mass = NASA.mass }) {
    const f = setup({ throttle: 0.5, cg, mass }), { model } = f;
    const entry = enter(f);
    const r = { entered: entry.stalled, maxOmega: 0, bank38: null, maxLeft: -Infinity, p2: null };
    let wrapped = false, previous = 0;
    const tr = trace ? tracer(f, trace === true ? 0.25 : trace) : null;
    run(f, 5, { pilot: (t) => {
        Object.assign(model.controls, { yaw: rudder, pitch: Math.min(1, model.controls.pitch + 2 * DT), roll: t >= delay ? aileron : 0 });
        const w = model._angularVelocity, bank = attitude(f).bank * RAD;
        r.maxOmega = Math.max(r.maxOmega, Math.hypot(w.x, w.y, w.z) * RAD);
        if (previous > 90 && bank < -90) wrapped = true;
        if (t <= 3.5 && !wrapped) r.maxLeft = Math.max(r.maxLeft, bank);
        previous = bank;
        if (r.bank38 === null && t >= 3.8) r.bank38 = bank;
        if (r.p2 === null && t >= 2) r.p2 = -w.z * RAD;
        tr?.(t, `Ω ${fmt(Math.hypot(w.x, w.y, w.z) * RAD)}`);
    } });
    r.crashed = model.crashed;
    return r;
}
const okB = (r) => r.entered && !r.crashed && r.maxOmega <= 100 && Math.abs(r.bank38) <= 45;
const okC = (r) => r.entered && !r.crashed && r.maxLeft >= 120 && r.p2 <= -80;
const ok = (c) => (c ? 'tenu' : 'MANQUÉ');

// Vrille du POH (copie du banc de tests/flying-qualities.test.js)
const UTILITY = { mass: 2100 * LB, cgForward: 36.5 * IN };
const _omega = new Vector3();
function spin({ side, turns: held, mass = UTILITY.mass, cg = UTILITY.cgForward, trace = false }) {
    const f = airborne(makeAircraft({ model: 'realiste' }), { altitude: 2500, speed: 65 * KT, throttle: 0 }), { model, object } = f;
    model.mass = mass;
    model.cgOffset = cg - 1.0;
    model.trim = 0;
    const r = { perTurn: [], recoveryTurns: null, altitudeLost: null, maxLoad: 0, crashed: false, level: false };
    let phase = 'slow', stick = 0, turns = 0, tPare = null, turnsAtPare = 0, yEntry = null, current = null;
    const y0 = object.position.y;
    const tr = trace ? tracer(f, trace === true ? 0.25 : trace) : null;
    run(f, 180, { pilot: (t) => {
        const c = model.controls, a = attitude(f);
        if (phase !== 'slow') tr?.(t, `${phase} tours ${fmt(turns, 2)} Ω̂ ${fmt(model.spinRate, 2)} perte ${fmt((yEntry - object.position.y) / 0.3048, 0)} ft`);
        _omega.copy(model._angularVelocity).applyQuaternion(object.quaternion);
        turns += _omega.y * DT / (2 * Math.PI) * side;
        if (phase === 'slow') {
            stick = Math.max(-1, Math.min(1, stick + DT * (0.08 * (y0 - object.position.y) - 0.15 * model.velocity.y)));
            Object.assign(c, { pitch: stick, roll: 0, yaw: 0 });
            if (t > 1 && (model.alpha > model.stallAlpha() - 1 / RAD || model.stalled)) { phase = 'spin'; turns = 0; yEntry = object.position.y; r.tEntry = t; }
        } else if (phase === 'spin') {
            Object.assign(c, { pitch: 1, roll: 0, yaw: side });
            const k = Math.max(0, Math.floor(turns));
            if (current?.k !== k) { current = { k, n: 0, stalled: 0, pitch: 0, maxKias: 0, maxLoad: 0, t0: t, rate: 0, alpha: 0 }; r.perTurn.push(current); }
            current.n++; current.stalled += model.stalled ? 1 : 0; current.pitch += a.pitch * RAD;
            current.maxKias = Math.max(current.maxKias, model.indicatedSpeed / KT); current.maxLoad = Math.max(current.maxLoad, model.loadFactor);
            current.t1 = t; current.rate += Math.abs(_omega.y) * C172P_AERO.span / (2 * Math.max(1, model.airspeed)); current.alpha += model.alpha * RAD;
            if (turns >= held) { phase = 'pare'; tPare = t; turnsAtPare = turns; }
        } else if (phase === 'pare') {
            Object.assign(c, { pitch: -0.5, roll: 0, yaw: -side });
            if (Math.abs(_omega.y) < 0.1 && t - tPare > 0.3) { phase = 'pullout'; r.recoveryTurns = turns - turnsAtPare; }
        } else if (phase === 'pullout') {
            Object.assign(c, { pitch: 0.3, yaw: 0, roll: Math.max(-1, Math.min(1, -2 * a.bank)) });
            if (a.pitch > 0) { phase = 'done'; r.level = true; r.altitudeLost = (yEntry - object.position.y) / 0.3048; }
        }
        if (phase !== 'slow') r.maxLoad = Math.max(r.maxLoad, model.loadFactor);
    }, until: () => phase === 'done' });
    r.crashed = model.crashed;
    r.perTurn = r.perTurn.map((p) => ({ turn: p.k + 1, stalled: p.stalled / p.n, pitch: p.pitch / p.n, maxKias: p.maxKias, maxLoad: p.maxLoad, seconds: p.t1 - p.t0, rate: p.rate / p.n, alpha: p.alpha / p.n }));
    return r;
}

if (parts.includes('criteres')) {
    const A = nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: -3 / NASA.rudder, hold: 9 });
    console.log(`A entrées de TP-1927, direction 3° (pour mémoire) ${ok(A.ok)} : inclinaison ${fmt(A.maxBank)}° (à ${fmt(A.peakAt)} s), roulis ${fmt(A.maxRollRate)}°/s, cap ${fmt(A.maxHeading)}°, retour sous 15° ${A.backUnder15}, assiette mini ${fmt(A.minPitch)}°, α max ${fmt(A.maxAlpha)}°`);
    const A0 = nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: 0, hold: 9 });
    console.log(`A (direction au neutre, décision de Milan du 20/12/2026) ${ok(A0.ok)} : inclinaison ${fmt(A0.maxBank)}° (à ${fmt(A0.peakAt)} s), roulis ${fmt(A0.maxRollRate)}°/s, cap ${fmt(A0.maxHeading)}°, retour sous 15° ${A0.backUnder15}, assiette mini ${fmt(A0.minPitch)}°, α max ${fmt(A0.maxAlpha)}°`);
    const B = nasaSpinEntry({ aileron: -1, delay: 1 });
    console.log(`B ${ok(okB(B))} : Ω ${fmt(B.maxOmega)}°/s, inclinaison à 3,8 s ${fmt(B.bank38)}°`);
    for (const delay of [0, 1]) {
        const C = nasaSpinEntry({ aileron: 1, delay });
        console.log(`C ${delay} s ${ok(okC(C))} : inclinaison à gauche ${fmt(C.maxLeft)}°, roulis à 2 s ${fmt(C.p2)}°/s, Ω ${fmt(C.maxOmega)}°/s`);
    }
    const [against, neutral, pro] = [-1, 0, 1].map((aileron) => nasaSpinEntry({ aileron, delay: 1 }).maxOmega);
    console.log(`D ${ok(against < neutral && neutral < pro)} : ${fmt(against)} / ${fmt(neutral)} / ${fmt(pro)}°/s`);
}
if (parts.includes('robustesse')) {
    // A (direction au neutre, décision de Milan du 20/12/2026) : ailerons 1 à 3° à gauche, direction -1 à +1°
    for (const ail of [1, 2, 3]) for (const rud of [-1, 0, 1]) {
        const r = nasaHold({ throttle: 1, roll: ail / NASA.aileron, yaw: -rud / NASA.rudder, hold: 9 });
        console.log(`  A ailerons ${ail}°, direction ${rud}° : ${ok(r.ok)} ${fmt(r.maxBank)}°, ${fmt(r.maxRollRate)}°/s, cap ${fmt(r.maxHeading)}°, retour ${r.backUnder15}`);
    }
    // B, C, D : ailerons à fond ±1° (19/20), palonnier à fond moins 1° (16,7/17,7 ; le palonnier est en butée), au
    // centrage du banc (avant, 905 kg) et au centrage arrière (905 et 952,5 kg : masses de la partie « centrage »), où C
    // n'était joué qu'au point d'essai (réserve 2 de la relecture d'US-156 du 20/12/2026). Compte des cas de C tenus.
    let cTenus = 0, cJoues = 0;
    for (const [cg, mass] of [['avant', 905], ['arriere', 905], ['arriere', 952.5]]) {
        for (const [ail, rud] of [[19 / 20, 1], [1, 16.7 / 17.7], [19 / 20, 16.7 / 17.7]]) {
            const B = nasaSpinEntry({ aileron: -ail, delay: 1, rudder: rud, cg, mass });
            const C0 = nasaSpinEntry({ aileron: ail, delay: 0, rudder: rud, cg, mass });
            const C1 = nasaSpinEntry({ aileron: ail, delay: 1, rudder: rud, cg, mass });
            const N = nasaSpinEntry({ aileron: 0, delay: 1, rudder: rud, cg, mass });
            const D = B.maxOmega < N.maxOmega && N.maxOmega < C1.maxOmega;
            cJoues += 2; cTenus += okC(C0) + okC(C1);
            console.log(`  centrage ${cg}, ${mass} kg, ailerons ${fmt(ail * 20)}°, direction ${fmt(rud * 17.7)}° : B ${ok(okB(B))} (${fmt(B.maxOmega)}°/s, ${fmt(B.bank38)}°) ; `
                + `C0 ${ok(okC(C0))} (${fmt(C0.maxLeft)}°, ${fmt(C0.p2)}°/s) ; C1 ${ok(okC(C1))} (${fmt(C1.maxLeft)}°, ${fmt(C1.p2)}°/s) ; D ${ok(D)} (${fmt(B.maxOmega)} / ${fmt(N.maxOmega)} / ${fmt(C1.maxOmega)})`);
        }
    }
    console.log(`  C (robustesse ±1°, centrages avant et arrière) : tenu dans ${cTenus} cas sur ${cJoues}`);
}
if (parts.includes('vrilles')) {
    const one = {};
    for (const [label, side] of [['gauche', 1], ['droite', -1]]) {
        const r1 = one[side] = spin({ side, turns: 1 });
        const ok1 = r1.level && !r1.crashed && r1.perTurn[0].stalled >= 0.8 && r1.recoveryTurns < 0.25 && r1.altitudeLost >= 750 && r1.altitudeLost <= 1250;
        console.log(`vrille 1 tour ${label} ${ok(ok1)} : ${fmt(r1.altitudeLost, 0)} ft, sortie ${fmt(r1.recoveryTurns, 2)} tour, 1er tour ${fmt(r1.perTurn[0].stalled * 100, 0)} % décroché en ${fmt(r1.perTurn[0].seconds)} s`);
        const r6 = spin({ side, turns: 6 });
        const [first, second] = r6.perTurn, later = r6.perTurn.slice(2);
        const ratio = r6.altitudeLost / r1.altitudeLost;
        const ok6 = r6.level && !r6.crashed && first.stalled >= 0.8 && second.stalled >= 0.8 && second.pitch <= -40 && later.some((p) => p.stalled < 0.5)
            && Math.max(...later.map((p) => p.maxKias)) > second.maxKias && Math.max(...later.map((p) => p.maxLoad)) > second.maxLoad
            && r6.maxLoad <= 4.4 && Math.abs(r6.recoveryTurns) < 0.25 && ratio >= 2 && ratio <= 3;
        console.log(`vrille 6 tours ${label} ${ok(ok6)} : ${fmt(r6.altitudeLost, 0)} ft (×${fmt(ratio, 2)}), sortie ${fmt(r6.recoveryTurns, 2)} tour, ${fmt(r6.maxLoad)} g ; `
            + r6.perTurn.map((p) => `${p.turn}: ${fmt(p.stalled * 100, 0)} % ${fmt(p.pitch, 0)}° ${fmt(p.maxKias, 0)} kt ${fmt(p.maxLoad)} g ${fmt(p.seconds)} s Ωb/2V ${fmt(p.rate, 2)} α ${fmt(p.alpha, 0)}°`).join(' | '));
    }
}
if (parts.includes('sensibilite-A')) {
    // A selon chaque entrée seule (proposition (a) de la note : critère A direction au neutre)
    for (const [ail, rud] of [[0, 0], [2, 0], [0, 3], [2, 3]]) {
        const r = nasaHold({ throttle: 1, roll: ail / NASA.aileron, yaw: -rud / NASA.rudder, hold: 9 });
        console.log(`  A ailerons ${ail}°, direction ${rud}° : ${ok(r.ok)} ${fmt(r.maxBank)}°, ${fmt(r.maxRollRate)}°/s, cap ${fmt(r.maxHeading)}°, retour ${r.backUnder15}`);
    }
}
if (parts.includes('centrage')) {
    // A (direction au neutre) à D aux deux centrages (TCDS 3A12 p. 13 : 39,5 et 47,3 in) et à deux masses (905 kg du NASA TP-1927, 952,5 kg :
    // 2 100 lb, catégorie utilitaire) ; avant : aussi 800 kg
    for (const [cg, masses] of [['avant', [800, 952.5]], ['arriere', [905, 952.5]]]) for (const mass of masses) {
        const A = nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: 0, hold: 9, cg, mass });
        const B = nasaSpinEntry({ aileron: -1, delay: 1, cg, mass });
        const C0 = nasaSpinEntry({ aileron: 1, delay: 0, cg, mass });
        const C1 = nasaSpinEntry({ aileron: 1, delay: 1, cg, mass });
        const N = nasaSpinEntry({ aileron: 0, delay: 1, cg, mass });
        const D = B.maxOmega < N.maxOmega && N.maxOmega < C1.maxOmega;
        console.log(`  centrage ${cg}, ${mass} kg : A ${ok(A.ok)} (${fmt(A.maxBank)}°) ; B ${ok(okB(B))} (${fmt(B.maxOmega)}°/s, ${fmt(B.bank38)}°) ; `
            + `C0 ${ok(okC(C0))} (${fmt(C0.maxLeft)}°, ${fmt(C0.p2)}°/s) ; C1 ${ok(okC(C1))} (${fmt(C1.maxLeft)}°, ${fmt(C1.p2)}°/s) ; D ${ok(D)} (${fmt(B.maxOmega)} / ${fmt(N.maxOmega)} / ${fmt(C1.maxOmega)})`);
    }
}
if (parts.includes('trace-A0')) { console.log('trace A direction au neutre'); nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: 0, hold: 9, trace: true }); }
if (parts.includes('trace-A')) { console.log('trace A'); nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: -3 / NASA.rudder, hold: 9, trace: true }); }
if (parts.includes('trace-B')) { console.log('trace B'); nasaSpinEntry({ aileron: -1, delay: 1, trace: true }); }
if (parts.includes('trace-C')) { console.log('trace C'); nasaSpinEntry({ aileron: 1, delay: 1, trace: true }); }
// C 1 s au centrage arrière, 905 kg, palonnier 1° sous la butée (réserve 2 de la relecture du 20/12/2026) : trace fine
if (parts.includes('trace-C-arriere')) { console.log('trace C 1 s, centrage arrière, direction 16,7°'); nasaSpinEntry({ aileron: 1, delay: 1, rudder: 16.7 / 17.7, cg: 'arriere', trace: 0.05 }); }
// Vrille du POH, 1 tour à gauche (ou 6 : trace-vrille6), pas à pas
if (parts.includes('trace-vrille')) { console.log('trace vrille 1 tour à gauche'); spin({ side: 1, turns: 1, trace: true }); }
if (parts.includes('trace-vrille6')) { console.log('trace vrille 6 tours à gauche'); spin({ side: 1, turns: 6, trace: 0.5 }); }
if (parts.includes('trace-N')) { console.log('trace neutre'); nasaSpinEntry({ aileron: 0, delay: 1, trace: true }); }
