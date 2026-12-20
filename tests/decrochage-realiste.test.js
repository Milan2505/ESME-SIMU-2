// Décrochage du Cessna 172P sur le modèle réaliste (js/RigidBodyModel.js, constantes STALL) : alarme, buffet, rupture,
// aile qui tombe, hystérésis, décrochage secondaire, perte d'altitude de la sortie.
// Sources :
// - POH 172P (édition 1980, ManualsLib n° 2382555, lue par OCR ; scan D1251-13 non relu ; mêmes performances que
//   l'édition 1985 citée ailleurs) p. 4-17 :
//   « aural warning is provided by a stall warning horn which sounds between 5 and 10 knots above the stall in all
//   configurations » ; fig. 5-3 (2 400 lb, moteur réduit), note 1 : « Altitude loss during a stall recovery may be as
//   much as 230 feet ».
// - 14 CFR 23.201 et 23.207 (texte ancien, amendement 62) : entrée à 1 kt/s au plus (23.201(b)), manche en butée 2 s
//   (23.201(c)), roulis et lacet tenus à 15° aux commandes (23.201(d)), alarme à 5 kt au moins, jusqu'au décrochage
//   (23.207(c)). (Le 172P relève du CAR 3 : ces textes servent de méthode d'essai, pas de base de certification.)
// - FAA Airplane Flying Handbook FAA-H-8083-3C ch. 5 (AFH) : p. 5-12 buffet, « uncommanded nose down pitch », « some
//   loss of altitude is expected » ; p. 5-15 indices plus faibles moteur réduit ; p. 5-15 et 5-16 sortie : rendre la main
//   sous l'incidence critique jusqu'à la fin des indices, ailes à plat, puissance ; p. 5-18 décrochage secondaire (ressource
//   brutale, ou puissance seule sans rendre la main) ; p. 5-19 et 5-20 aile qui tombe en vol décoordonné.
// Banc commun : 2 400 lb, centrages avant et arrière du TCDS 3A12 (rév. 69 p. 13 : 39,5 et 47,3 in à 2 400 lb), 1 000 m,
// air calme, aides coupées (palonnier automatique compris, sauf joueur au clavier), entrée ailes à plat bille au milieu à
// 1 kt/s depuis Vs + 10 kt. Vitesses en KCAS (le POH ne dit pas KIAS ou KCAS pour l'alarme ; la fig. 5-3 est en KCAS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAircraft, airborne, run, attitude, bankHold, coordinate, altitudeHold, speedWithThrottle, KT, FT, DT } from './helpers/flight.js';
import { InputRamp } from '../js/InputRamp.js';

const RAD = 180 / Math.PI, LB = 0.45359237, IN = 0.0254;
const MASS = 2400 * LB;
const CG = { avant: 39.5 * IN, arriere: 47.3 * IN };   // TCDS 3A12 p. 13 ; cgOffset : écart au centrage de référence (1,0 m)
const FLAPS = [[0, 'lisse'], [1, 'volets 10°'], [3, 'volets 30°']];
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
// Incidence visée au manche (degrés) : sortie et ressource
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

// Après le décrochage : manche en butée arrière `hold` s (23.201(c)), ailerons au neutre, bille au milieu au palonnier ;
// puis sortie standard (POH, AFH p. 5-15 et 5-16) : incidence ramenée sous celle de l'alarme jusqu'à la fin de l'alarme,
// plein gaz, ailes à plat, puis ressource douce (incidence sous l'alarme, 2 g au plus, choix du banc) jusqu'au palier.
// Mesures : inclinaison et écart de cap maxi, tangage, assiette mini, perte d'altitude, nouveaux décrochages
function recover(f, { hold = 0, maxSeconds = 40 } = {}) {
    const { model, object } = f;
    const alpha = alphaLoop(f), wings = bankHold(f, 0), ball = coordinate(f);
    const start = attitude(f);
    const r = { maxBank: 0, maxHeading: 0, minPitch: Infinity, pitchStall: start.pitch * RAD, firstNoseDown: null, yMin: object.position.y,
        yStall: object.position.y, secondary: 0, unstalled: false, maxLoad: 0, level: false, stallSeconds: null };
    let phase = hold > 0 ? 'hold' : 'lower', time = 0, stop = null, top = -Infinity;
    run(f, maxSeconds, { pilot: (t) => {
        time = t;
        const a = attitude(f);
        if (phase === 'hold') {
            // La main continue de tirer (1 course de manche par seconde) jusqu'en butée, puis l'y tient `hold` s
            model.controls.pitch = Math.min(1, model.controls.pitch + DT);
            model.controls.roll = 0;
            ball();
            if (model.controls.pitch >= 1) stop ??= t;
            // Tangage à piquer non commandé : le nez redescend de 2° sous le plus haut atteint, manche qui tire
            top = Math.max(top, a.pitch * RAD);
            r.holdDrop = Math.max(r.holdDrop ?? 0, top - a.pitch * RAD);
            if (r.firstNoseDown === null && a.pitch * RAD < top - 2) { r.firstNoseDown = t; r.noseDownAfterStop = stop === null ? 0 : t - stop; }
            if (stop !== null && t - stop >= hold) phase = 'lower';
        } else if (phase === 'lower') {
            alpha(model.warningAlpha() * RAD - 1);
            model.throttle = 1;
            wings(); ball();
            if (!model.stalled && !model.nearStall()) phase = 'pullout';
        } else if (phase === 'pullout') {
            // Ressource douce : incidence visée sous l'alarme, rendue si le facteur de charge passe 2 g
            const limit = model.loadFactor > 1.8 ? model.alpha * RAD - 2 : model.warningAlpha() * RAD - 1;
            alpha(limit);
            wings(); ball();
            if (model.velocity.y >= 0) { phase = 'done'; r.level = true; }
        }
        if (!model.stalled && !r.unstalled) { r.unstalled = true; r.stallSeconds = t; }
        r.maxBank = Math.max(r.maxBank, Math.abs(a.bank * RAD));
        r.maxHeading = Math.max(r.maxHeading, Math.abs(((a.heading - start.heading + 540) % 360) - 180));
        r.minPitch = Math.min(r.minPitch, a.pitch * RAD);
        r.yMin = Math.min(r.yMin, object.position.y);
        r.maxLoad = Math.max(r.maxLoad, model.loadFactor);
    }, until: () => {
        if (r.unstalled && model.stalled && !r.wasStalled) r.secondary++;
        r.wasStalled = model.stalled;
        return phase === 'done';
    } });
    r.seconds = time;
    r.altitudeLostFt = (r.yStall - r.yMin) / FT;
    r.crashed = model.crashed;
    return r;
}
const fmt = (x, d = 1) => (x === null || x === undefined ? '-' : x.toFixed(d));

// --- 1. Alarme 5 à 10 kt avant le décrochage, buffet qui monte -----------------------------------------------------

for (const [flapLevel, label] of FLAPS) {
    test(`alarme ${label} : de 5 à 10 kt au-dessus du décrochage, centrages avant et arrière, moteur réduit et avec puissance, sans interruption jusqu'au décrochage (POH 172P p. 4-17 ; 23.207(c))`, (t) => {
        for (const [cg, throttle] of [['avant', 0], ['arriere', 0], ['arriere', 0.75]]) {
            const f = setup({ flapLevel, cg, throttle }), r = enter(f);
            t.diagnostic(`${label}, centrage ${cg}${throttle ? ', avec puissance' : ''} : alarme à ${fmt(r.warnKt)} KCAS, décrochage à ${fmt(r.stallKt)} KCAS (Vs calculée ${fmt(r.vs)}) : ${fmt(r.warnKt - r.stallKt)} kt ; entrée de ${fmt(r.seconds, 0)} s`);
            assert.ok(r.stalled, 'décroché');
            const margin = r.warnKt - r.stallKt;
            assert.ok(margin >= 5 && margin <= 10, `alarme ${margin.toFixed(1)} kt avant le décrochage (POH : 5 à 10 kt)`);
            assert.ok(r.warnContinuous, 'alarme continue de son début au décrochage');
        }
    });
}

test('buffet : nul en vol normal et sous l\'incidence de l\'alarme, croissant jusqu\'au décrochage, plus fort avec la puissance (AFH p. 5-12, 5-15)', (t) => {
    // Vol normal, altitude tenue : croisière (100 KCAS, 75 % de puissance environ) et approche volets 30° (65 KCAS)
    for (const [speedKt, flapLevel, throttle] of [[100, 0, 0.75], [65, 3, 0.5]]) {
        const f = setup({ speedKt, flapLevel, throttle, cg: 'avant' });
        const hold = altitudeHold(f, ALTITUDE), power = speedWithThrottle(f, speedKt * KT / sigma(f.model));
        let max = 0, warned = false;
        run(f, 20, { pilot: () => { hold(); power(); max = Math.max(max, f.model.buffet); warned ||= f.model.nearStall(); } });
        t.diagnostic(`vol normal à ${speedKt} KCAS : ${fmt(kcas(f.model))} KCAS après 20 s, buffet maxi ${max}`);
        assert.ok(!warned && Math.abs(kcas(f.model) - speedKt) < 5, 'vol normal, sans alarme');
        assert.equal(max, 0, `buffet à ${speedKt} kt : ${max}`);
    }
    const idle = enter(setup({ flapLevel: 0 }));
    assert.equal(idle.buffetBeforeWarn, 0, 'pas de buffet avant l\'alarme');
    // Croissant avec l'incidence jusqu'au décrochage (entrée lente : incidence croissante)
    const rising = idle.buffet.filter(([, b]) => b > 0);
    let monotone = true;
    for (let i = 1; i < rising.length; i++) if (rising[i][0] > rising[i - 1][0] + 1e-4 && rising[i][1] < rising[i - 1][1] - 1e-6) monotone = false;
    assert.ok(monotone && rising.length > 0, 'buffet croissant avec l\'incidence');
    const peakIdle = Math.max(...idle.buffet.map(([, b]) => b));
    // Même entrée avec 75 % de puissance environ (gaz 0,75)
    const f = setup({ flapLevel: 0, throttle: 0.75 }), power = enter(f);
    const peakPower = Math.max(...power.buffet.map(([, b]) => b));
    t.diagnostic(`buffet au décrochage : ${fmt(peakIdle, 2)} moteur réduit, ${fmt(peakPower, 2)} avec puissance`);
    assert.ok(peakIdle > 0.3 && peakPower > peakIdle, 'plus fort avec la puissance');
    assert.ok(peakPower <= 1, 'borné à 1');
});

// --- 2. Rupture : tangage à piquer, abattée modérée, ailes à plat en vol coordonné ----------------------------------

for (const [throttle, label] of [[0, 'moteur réduit'], [0.75, 'avec puissance']]) {
    test(`rupture ${label}, vol coordonné : nez qui tombe manche en butée, inclinaison et cap à 15° au plus, quelle que soit la graine (23.201(b) à (d) ; AFH p. 5-12)`, (t) => {
        const results = [];
        for (const seed of [1, 2, 3, 4]) {
            const f = setup({ throttle, seed });
            enter(f);
            const r = recover(f, { hold: 2 });
            results.push(r);
            t.diagnostic(`graine ${seed} : nez qui tombe ${fmt(r.firstNoseDown, 2)} s après le décrochage (${fmt(r.noseDownAfterStop, 2)} s après la butée), abattée manche tenu ${fmt(r.holdDrop)}°, assiette ${fmt(r.pitchStall)}° -> ${fmt(r.minPitch)}°, inclinaison max ${fmt(r.maxBank)}°, cap ${fmt(r.maxHeading)}°, ${fmt(r.altitudeLostFt, 0)} ft`);
            assert.ok(r.firstNoseDown !== null && r.noseDownAfterStop <= 2, 'tangage à piquer non commandé, manche qui tire, au plus 2 s après la butée');
            assert.ok(r.maxBank <= 15, `inclinaison ${r.maxBank.toFixed(1)}° (23.201(d) : 15°)`);
            assert.ok(r.maxHeading <= 15, `écart de cap ${r.maxHeading.toFixed(1)}°`);
            assert.ok(r.level && !r.crashed, 'sortie jusqu\'au palier');
            // Abattée bornée, manche tenu en butée : 20° au plus (choix du banc, non sourcé : aucune valeur publiée pour le 172 ;
            // avant le 26/11/2026, 29° moteur réduit, 42° avec puissance)
            assert.ok(r.holdDrop <= 20, `abattée ${r.holdDrop.toFixed(1)}°`);
        }
        for (const r of results.slice(1)) assert.equal(r.maxBank.toFixed(6), results[0].maxBank.toFixed(6), 'le tirage ne décide plus de rien');
    });
}

// Le cas parfaitement symétrique ci-dessus ne dit rien de la stabilité : une petite vitesse de roulis à la rupture
// (rafale, touche d'ailerons) ne doit pas se changer en aile qui tombe quand l'avion reste coordonné
test('petite vitesse de roulis à la rupture (5 et 10°/s), vol coordonné, ailerons au neutre, manche en butée 2 s : inclinaison à 15° au plus (23.201(d))', (t) => {
    for (const throttle of [0, 0.75]) for (const rate of [5, 10]) for (const side of [1, -1]) {
        const f = setup({ throttle });
        enter(f);
        f.model._angularVelocity.z -= side * rate / RAD;   // (p = -w.z, + = roulis à droite)
        const r = recover(f, { hold: 2 });
        t.diagnostic(`gaz ${throttle}, ${side * rate}°/s : inclinaison max ${fmt(r.maxBank)}°, cap ${fmt(r.maxHeading)}°`);
        assert.ok(r.maxBank <= 15, `inclinaison ${r.maxBank.toFixed(1)}° (23.201(d) : 15°)`);
        assert.ok(r.level && !r.crashed && r.secondary === 0, 'sortie jusqu\'au palier');
    }
});

test('décoordonné (palonnier à fond, pieds croisés) : une aile tombe franchement, plus de 30° en 2 s (AFH p. 5-19, 5-20)', (t) => {
    for (const side of [1, -1]) {
        const f = setup({ throttle: 0 }), { model } = f;
        enter(f, { keepWings: false });   // (entrée sans ailerons ni palonnier : ailes à plat d'elles-mêmes, β = 0)
        const start = attitude(f);
        let maxBank = 0, beta = 0;
        run(f, 2, { pilot: () => {
            Object.assign(model.controls, { pitch: 1, roll: 0, yaw: side });
            beta = Math.max(beta, Math.abs(model.beta * RAD));
            maxBank = Math.max(maxBank, Math.abs((attitude(f).bank - start.bank) * RAD));
        } });
        t.diagnostic(`pied ${side > 0 ? 'gauche' : 'droit'} : dérapage ${fmt(beta)}°, inclinaison ${fmt(maxBank)}° en 2 s, vers la ${attitude(f).bank > 0 ? 'gauche' : 'droite'}`);
        assert.ok(maxBank > 30, `inclinaison ${maxBank.toFixed(1)}°`);
        assert.ok(Math.sign(attitude(f).bank) === side, 'l\'aile tombe du côté du pied (vers l\'aile intérieure du dérapage)');
    }
});

// --- 3. Hystérésis, sortie, décrochage secondaire --------------------------------------------------------------------

test('hystérésis : l\'aile décrochée porte moins qu\'attachée à même incidence, et ne recolle que nettement sous l\'incidence du décrochage', (t) => {
    const f = setup({ throttle: 0 }), { model } = f;
    for (let d = -3; d <= 3; d += 0.5) {
        const a = model.stallAlpha() + d / RAD;
        assert.ok(model._liftCoefficient(a, 1) < model._liftCoefficient(a, 0), `à ${d}° du CLmax, branche décrochée sous la branche attachée`);
    }
    const r = enter(f);
    // Main rendue lentement : l'aile recolle à quelle incidence ?
    let unstallAlpha = null;
    run(f, 15, { pilot: () => { model.controls.pitch = Math.max(-0.3, model.controls.pitch - 0.3 * DT); model.controls.roll = 0; }, until: () => {
        if (!model.stalled && unstallAlpha === null) unstallAlpha = model.alpha * RAD;
        return unstallAlpha !== null;
    } });
    t.diagnostic(`décroché à ${fmt(r.alphaStall)}°, recollé à ${fmt(unstallAlpha)}° (CLmax à ${fmt(model.stallAlpha() * RAD)}°)`);
    assert.ok(unstallAlpha !== null && unstallAlpha < model.stallAlpha() * RAD - 2, 'recollement plus de 2° sous l\'incidence du CLmax');
});

test('sortie trop rapide impossible : manche tenu tiré, plein gaz (puissance seule), l\'aile reste décrochée ; relâcher un instant sans reprendre de vitesse ne suffit pas (AFH p. 5-18)', (t) => {
    // Puissance seule, manche tenu en butée : 10 s
    const f = setup({ throttle: 0 }), { model } = f;
    enter(f);
    let stalledShare = 0, n = 0;
    run(f, 10, { pilot: () => { Object.assign(model.controls, { pitch: 1, roll: 0 }); model.throttle = 1; n++; stalledShare += model.stalled ? 1 : 0; } });
    t.diagnostic(`puissance seule, manche en butée : décroché ${(stalledShare / n * 100).toFixed(0)} % de 10 s`);
    assert.ok(stalledShare / n >= 0.9, 'toujours décroché');
    // Tension relâchée 0,5 s (manche à mi-course), puis de nouveau tiré
    const g = setup({ throttle: 0 }), m = g.model;
    enter(g);
    run(g, 1, { pilot: () => { Object.assign(m.controls, { pitch: 1, roll: 0 }); } });
    let always = true, kt = kcas(m);
    run(g, 0.5, { pilot: () => { Object.assign(m.controls, { pitch: 0.5, roll: 0 }); if (!m.stalled) always = false; } });
    run(g, 2, { pilot: () => { Object.assign(m.controls, { pitch: 1, roll: 0 }); if (!m.stalled) always = false; } });
    t.diagnostic(`main relâchée 0,5 s à ${fmt(kt)} KCAS : ${always ? 'toujours décroché' : 'recollé'}, ${fmt(kcas(m))} KCAS ensuite`);
    assert.ok(always, 'toujours décroché');
});

test('ressource trop tôt (manche à fond dès que l\'aile recolle) : décrochage secondaire dans les 5 s ; sortie standard : aucun (AFH p. 5-15 à 5-18)', (t) => {
    const f = setup({ throttle: 0 }), { model } = f;
    enter(f);
    let phase = 'lower', tRecolle = null, secondary = null;
    run(f, 20, { pilot: (time) => {
        if (phase === 'lower') {
            Object.assign(model.controls, { pitch: -0.3, roll: 0 });
            if (!model.stalled) { phase = 'yank'; tRecolle = time; }
        } else {
            Object.assign(model.controls, { pitch: 1, roll: 0 });
            if (model.stalled && secondary === null) secondary = time - tRecolle;
        }
    }, until: () => secondary !== null });
    t.diagnostic(`décrochage secondaire ${fmt(secondary, 2)} s après le recollement`);
    assert.ok(secondary !== null && secondary <= 5, 'décrochage secondaire');
    const g = setup({ throttle: 0 });
    enter(g);
    const r = recover(g);
    assert.equal(r.secondary, 0, 'sortie standard : pas de décrochage secondaire');
});

// --- 4. Perte d'altitude de la sortie standard ------------------------------------------------------------------------

for (const [flapLevel, label] of FLAPS) {
    test(`perte d'altitude ${label}, moteur réduit, sortie standard : 230 ft au plus (POH 172P fig. 5-3 note 1), et une perte (AFH p. 5-12)`, (t) => {
        for (const cg of ['avant', 'arriere']) {
            const f = setup({ flapLevel, cg }), e = enter(f), r = recover(f);
            t.diagnostic(`${label}, centrage ${cg} : ${fmt(r.altitudeLostFt, 0)} ft perdus, assiette ${fmt(e.pitchStall)}° -> ${fmt(r.minPitch)}°, ${fmt(r.maxLoad, 2)} g, palier en ${fmt(r.seconds)} s, décroché ${fmt(r.stallSeconds, 2)} s`);
            assert.ok(r.level && !r.crashed && r.secondary === 0, 'sortie jusqu\'au palier, sans décrochage secondaire');
            assert.ok(r.altitudeLostFt <= 230, `${r.altitudeLostFt.toFixed(0)} ft (POH : 230 ft au plus)`);
            // Borne basse : choix du banc, non sourcé (« some loss of altitude is expected »)
            assert.ok(r.altitudeLostFt >= 50, `${r.altitudeLostFt.toFixed(0)} ft (au moins 50 ft)`);
        }
    });
}

// --- Joueur au clavier, douceur « Vive », palonnier automatique ----------------------------------------------------

test('joueur au clavier (douceur « Vive », palonnier automatique) : décrochage lisse puis sortie propre, sans décrochage secondaire', (t) => {
    const f = setup({ throttle: 0 }), { model } = f;
    model.assists.autoRudder = true;
    const ramp = new InputRamp();
    ramp.setScale(0.5);   // réglage controlRamp « Vive » (Settings.js)
    const keys = { pitch: 0, roll: 0, yaw: 0 };
    let previous = attitude(f), phase = 'slow', yStall = null, yMin = Infinity, secondary = 0, wasStalled = false, recovered = false;
    let maxBank = 0, maxLoad = 0, time = 0, tStall = null;
    run(f, 60, { pilot: (t) => {
        time = t;
        const a = attitude(f), pitchRate = (a.pitch - previous.pitch) / DT * RAD, bankRate = (a.bank - previous.bank) / DT * RAD;
        previous = a;
        const key = (error, rate, lead, band) => { const e = error - rate * lead; return e > band ? 1 : e < -band ? -1 : 0; };
        keys.roll = key(-a.bank * RAD, bankRate, 0.5, 2);
        if (phase === 'slow') {
            // Assiette qui monte doucement jusqu'au décrochage (le joueur tient le nez haut, gaz réduits)
            keys.pitch = key(12 - a.pitch * RAD, pitchRate, 0.6, 0.7);
            if (model.stalled) { phase = 'push'; yStall = f.object.position.y; tStall = t; }
        } else if (phase === 'push') {
            // Il rend la main (touche à piquer) jusqu'à la fin de l'alarme, plein gaz
            keys.pitch = model.nearStall() ? -1 : 0;
            model.throttle = 1;
            if (!model.nearStall() && !model.stalled) phase = 'pullout';
        } else if (phase === 'pullout') {
            // Puis il ramène le nez vers +5°, en relâchant si l'alarme revient
            keys.pitch = model.nearStall() ? -1 : key(5 - a.pitch * RAD, pitchRate, 0.6, 0.7);
            if (model.velocity.y > 0) recovered = true;
        }
        const v = ramp.update(keys, DT, model.indicatedSpeed / KT);
        Object.assign(model.controls, { pitch: v.pitch, roll: v.roll, yaw: v.yaw });
        if (phase !== 'slow') {
            yMin = Math.min(yMin, f.object.position.y);
            maxBank = Math.max(maxBank, Math.abs(a.bank * RAD));
            maxLoad = Math.max(maxLoad, model.loadFactor);
        }
    }, until: () => {
        if (phase !== 'slow' && phase !== 'push' && model.stalled && !wasStalled) secondary++;
        wasStalled = model.stalled;
        return recovered;
    } });
    const lost = (yStall - yMin) / FT;
    t.diagnostic(`clavier : ${fmt(lost, 0)} ft perdus, inclinaison max ${fmt(maxBank)}°, ${fmt(maxLoad, 2)} g, palier ${fmt(time - tStall)} s après le décrochage, ${secondary} décrochage(s) secondaire(s)`);
    assert.ok(yStall !== null && recovered && !model.crashed, 'décroché puis sorti');
    assert.equal(secondary, 0, 'pas de décrochage secondaire');
    assert.ok(maxBank <= 15, `inclinaison ${maxBank.toFixed(1)}°`);
    assert.ok(maxLoad <= 2.5, `facteur de charge ${maxLoad.toFixed(2)} g`);
    assert.ok(lost <= 400, `${lost.toFixed(0)} ft (joueur : pas la borne du POH, qui vaut pour un pilote d'essai ; 400 ft au plus, choix du banc)`);
});

// --- 4. US-148 / US-156 : essais en vol du Cessna 172 de la NASA (critères relus par Milan le 16/12/2026) -----------
// Source : NASA TP-1927 (Stewart, Suit, Moul, Brown, « Spin Tests of a Single-Engine, High-Wing Light Airplane », 1982 ;
// scan NTRS relu le 16/12/2026) : Cessna 172 de 150 ch, perches d'essai en bout d'aile (inertie en roulis +23,5 %),
// ~905 kg, centrage ~23 % de la corde moyenne (fig. 5 p. 31). Banc : 905 kg, centrage 39,5 in (≈ 23 % de la corde :
// conversion non relue), lisse, 1 000 m (NASA : ~2 400 m), air calme, aides coupées, entrée ailes à plat à 1 kt/s.
// Marges des critères relues par Milan (avion mesuré entre parenthèses). Débattements de l'avion de la NASA : ailerons
// ±20°, direction ±17,7°. Critère A joué direction au neutre (décision de Milan du 20/12/2026 : le modèle n'a plus
// d'effets de l'hélice à compenser, retirés le 22/11/2026 ; seuils inchangés). US-156 (20/12/2026, sources
// docs/recherches/US-162-sources-vrille.md) : C tenu au centrage avant à ±1° d'ailerons et de direction, et au centrage
// arrière aux entrées de l'essai ; au centrage arrière, palonnier 1° sous la butée, C 1 s manqué : 14 cas sur 18 de
// tools/mesure-us156.mjs robustesse ; A, B et D manqués : le roulis dû au lacet de l'aile décrochée (ClrStall du c172p,
// ×35 juste au-delà du décrochage) l'emporte sur les ailerons, et le réduire vers la balance rotative de NASA CR-3097 fait
// perdre la vrille d'un tour du POH (US-156 : 1 255 à 1 998 ft ; US-163 : 1 350 à 2 178 ft ; 1 250 au plus :
// docs/recherches/US-156-autorotation-c172.md, « Reprise sur sources » et section US-163).
//
// US-163 clos sur l'écart mesuré (décision de Milan du 20/12/2026) : A, B, D et C au centrage arrière palonnier 1° sous la
// butée sont des tests de constat. Ils figent le comportement du modèle de main (899da98, inchangé par US-163) et non le
// critère de la NASA, rappelé en commentaire avec sa valeur : la vrille d'un tour du POH (tests/flying-qualities.test.js)
// prime. Un constat qui rougit signale un changement du vol décroché : relever l'écart à TP-1927 de nouveau (meilleur ou
// pire), puis mettre à jour la valeur figée avec l'accord de Milan.
// Marge CONSTAT (±0,05 °, °/s) : dispersion numérique seulement. Mesurée le 20/12/2026 (Windows, Node du poste) en
// perturbant la masse et la vitesse initiale du banc : écart relatif 1e-15 à 1e-9 (bien au-delà d'un écart d'arrondi
// entre plateformes) -> 2e-6 au plus sur chaque valeur ; 1e-5 -> 0,012 au plus ; 1e-4 -> 0,12 (A : 0,88). Aucun saut
// (les quatre cas varient continûment) : la marge vaut 25 000 fois la dispersion d'un écart de 1e-9 et reste sous ce que
// donne un écart de 1e-4 ; tout changement du modèle qui touche au vol décroché la dépasse.
const CONSTAT = 0.05;
function constat(value, expected, label) {
    assert.ok(Math.abs(value - expected) <= CONSTAT, `${label} : ${value.toFixed(3)} (figé : ${expected} ± ${CONSTAT})`);
}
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
// plus forte inclinaison à gauche jusqu'à 3,5 s, vitesse de roulis à 2 s (p + = à droite). `rudder` (1 : à fond), `cg`
// et `mass` : banc de la NASA par défaut ; autres valeurs pour la robustesse (centrage arrière, palonnier sous la butée)
function nasaSpinEntry({ aileron, delay, rudder = 1, cg = NASA.cg, mass = NASA.mass }) {
    const f = setup({ throttle: 0.5, cg, mass }), { model } = f;
    const entry = enter(f);
    const r = { entered: entry.stalled, maxOmega: 0, bank38: null, maxLeft: -Infinity, p2: null };
    let wrapped = false, previous = 0;
    run(f, 5, { pilot: (t) => {
        Object.assign(model.controls, { yaw: rudder, pitch: Math.min(1, model.controls.pitch + 2 * DT), roll: t >= delay ? aileron : 0 });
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



// Critère A d'US-148 (direction au neutre au lieu des 3° à droite de TP-1927 : décision de Milan du 20/12/2026, voir plus
// haut), constat d'US-163. NASA TP-1927 fig. 7 p. 34-35, texte p. 7-8 : inclinaison 40°, roulis ~30°/s, cap ~70°, retour
// vers 0° (critère : 60°, 45°/s, 90° au plus, retour sous 15°). Modèle : 37,67°, 51,42°/s, cap 14,80°, pas de retour
// (37,67° à la fin des 9 s) : roulis et retour manqués. Cause : roulis dû au lacet de l'aile décrochée (ClrStall ×35, que
// la vrille d'un tour du POH exige), α max 26,5° (TP-1927 : 20-21°) ; la balance rotative de CR-3097 (fig. A1-A3) à sa
// place donne 178 à 180° (spirale). Note : docs/recherches/US-156-autorotation-c172.md, section US-163, « Mesures » et
// « Ce que les mesures montrent » 4.
test('US-163 (constat, écart à NASA TP-1927 accepté par Milan le 20/12/2026) : critère A, décrochage à pleine puissance, manche tenu 9 s, ailerons 2° à gauche fixes, direction au neutre : 37,67°, roulis 51,42°/s, cap 14,80°, sans retour sous 15° (NASA fig. 7 : 40°, ~30°/s, ~70°, retour)', (t) => {
    const r = nasaHold({ throttle: 1, roll: 2 / NASA.aileron, yaw: 0, hold: 9 });
    t.diagnostic(`inclinaison max ${fmt(r.maxBank, 3)}° (à ${fmt(r.peakAt)} s), roulis max ${fmt(r.maxRollRate, 3)}°/s, cap ${fmt(r.maxHeading, 3)}°, fin ${fmt(r.endBank)}°, retour sous 15° ${r.backUnder15} (avion : 40°, ~30°/s, ~70°, retour vers 0°)`);
    assert.ok(r.entered && !r.crashed, 'décroché, sans crash');
    constat(r.maxBank, 37.67, 'inclinaison max (°)');
    constat(r.maxRollRate, 51.42, 'roulis max (°/s)');
    constat(r.maxHeading, 14.80, 'cap (°)');
    assert.equal(r.backUnder15, false, 'constat : l\'inclinaison ne repasse pas sous 15° (NASA : retour vers 0°)');
});

// Critère B d'US-148, constat d'US-163. NASA TP-1927 fig. 16 p. 55-56, texte p. 11 : Ω 75°/s, ~30° à gauche à 3,8 s
// (critère : 100°/s, 45° au plus). Modèle : Ω 392,08°/s (manqué, ×5,2), -5,56° à 3,8 s (tenu). Cause : ClrStall ×35, que
// la vrille d'un tour du POH exige, l'emporte sur les ailerons ; la balance rotative de CR-3097 (fig. A1-A2) à sa place
// donne 114 à 171°/s mais perd la vrille du POH (1 350 à 2 178 ft, 1 250 au plus). Note : section US-163, « Mesures ».
test('US-163 (constat, écart à NASA TP-1927 accepté par Milan le 20/12/2026) : critère B, entrée en vrille à gauche, ailerons à fond contre la vrille 1 s après le palonnier : Ω 392,08°/s, inclinaison -5,56° à 3,8 s (NASA fig. 16 : 75°/s, ~30° à gauche)', (t) => {
    const r = nasaSpinEntry({ aileron: -1, delay: 1 });
    t.diagnostic(`Ω max ${fmt(r.maxOmega, 3)}°/s, inclinaison à 3,8 s ${fmt(r.bank38, 3)}° (+ = gauche) (avion : 75°/s, ~30° à gauche)`);
    assert.ok(r.entered && !r.crashed, 'décroché, sans crash');
    constat(r.maxOmega, 392.08, 'Ω max (°/s)');
    constat(r.bank38, -5.56, 'inclinaison à 3,8 s (°, + = gauche)');
});

for (const delay of [0, 1]) {
    test(`US-148 : entrée en vrille à gauche, ailerons à fond avec la vrille ${delay} s après le palonnier : 120° d'inclinaison au moins en 3,5 s, roulis 80°/s au moins à 2 s (NASA TP-1927 fig. ${delay ? '17 p. 57-58' : '18 p. 59-60'})`, (t) => {
        const r = nasaSpinEntry({ aileron: 1, delay });
        t.diagnostic(`inclinaison à gauche max ${fmt(r.maxLeft)}° en 3,5 s, roulis à 2 s ${fmt(r.p2)}°/s (avion : ~150 à 160°, ~-100°/s)`);
        assert.ok(r.entered && !r.crashed, 'décroché, sans crash');
        assert.ok(r.maxLeft >= 120, `inclinaison à gauche ${r.maxLeft.toFixed(0)}° (avion : ~150 à 160°)`);
        assert.ok(r.p2 <= -80, `roulis ${r.p2.toFixed(0)}°/s à 2 s (avion : ~-100°/s)`);
    });
}

// Critère C au centrage arrière (TCDS 3A12 p. 13 : 47,3 in), même masse : C s'y effondrait sur main (c45878c : 88° et
// -14°/s à 2 s), tenu depuis les étapes 2 et 1 d'US-156 (20/12/2026 : 179,1° et -129,9°/s à 0 s ; 175,2° et -177,7°/s
// à 1 s ; tools/mesure-us156.mjs centrage). Mêmes seuils.
for (const delay of [0, 1]) {
    test(`US-156 : critère C au centrage arrière (47,3 in, 905 kg), ailerons à fond avec la vrille ${delay} s après le palonnier : 120° d'inclinaison au moins en 3,5 s, roulis 80°/s au moins à 2 s (NASA TP-1927 fig. ${delay ? '17 p. 57-58' : '18 p. 59-60'})`, (t) => {
        const r = nasaSpinEntry({ aileron: 1, delay, cg: 'arriere' });
        t.diagnostic(`inclinaison à gauche max ${fmt(r.maxLeft)}° en 3,5 s, roulis à 2 s ${fmt(r.p2)}°/s`);
        assert.ok(r.entered && !r.crashed, 'décroché, sans crash');
        assert.ok(r.maxLeft >= 120, `inclinaison à gauche ${r.maxLeft.toFixed(0)}°`);
        assert.ok(r.p2 <= -80, `roulis ${r.p2.toFixed(0)}°/s à 2 s`);
    });
}

// Robustesse de C (±1° autour des entrées) au centrage arrière : palonnier 1° sous la butée (16,7° sur 17,7°), ailerons
// à fond 1 s après. Manqué (réserve 2 de la relecture d'US-156 du 20/12/2026) : l'avion passe bien 175 à 178°
// d'inclinaison, mais l'aile se recolle un instant vers 1,7 à 1,9 s (α 25° -> 6,7°) et le roulis retombe à -22°/s
// pile à 2 s avant de repartir à -186°/s à 2,1 s (tools/mesure-us156.mjs trace-C-arriere) ; c45878c : -106°/s, tenu.
// Même cause que A, B et D : vrille du modèle à 14° d'incidence, surtout en roulis (TP-1927 : 22 à 28°).
// Constat d'US-163. NASA TP-1927 fig. 17 p. 57-58 : ~150 à 160° d'inclinaison, roulis ~-100°/s à 2 s (critère : 120° au
// moins en 3,5 s, -80°/s au moins à 2 s). Modèle : 176,58° (tenu), -23,30°/s à 2 s (manqué ; 952,5 kg : -25°/s). Les
// essais de la balance rotative de CR-3097 (fig. A1-A3) ne le tiennent pas mieux (6 cas sur 18 de la robustesse au lieu
// de 14). Note : docs/recherches/US-156-autorotation-c172.md, « Reprise sur sources » et section US-163.
test('US-163 (constat, écart à NASA TP-1927 accepté par Milan le 20/12/2026) : critère C au centrage arrière (47,3 in, 905 kg), palonnier 1° sous la butée, ailerons à fond avec la vrille 1 s après : 176,58° en 3,5 s, roulis -23,30°/s à 2 s (NASA fig. 17 : ~150 à 160°, ~-100°/s)', (t) => {
    const r = nasaSpinEntry({ aileron: 1, delay: 1, rudder: 16.7 / NASA.rudder, cg: 'arriere' });
    t.diagnostic(`inclinaison à gauche max ${fmt(r.maxLeft, 3)}° en 3,5 s, roulis à 2 s ${fmt(r.p2, 3)}°/s (avion : ~150 à 160°, ~-100°/s)`);
    assert.ok(r.entered && !r.crashed, 'décroché, sans crash');
    constat(r.maxLeft, 176.58, 'inclinaison à gauche max en 3,5 s (°)');
    constat(r.p2, -23.30, 'roulis à 2 s (°/s)');
});

// Critère D d'US-148, constat d'US-163. NASA TP-1927 texte p. 11 : Ω max en 5 s 75 (ailerons contre), 200 (au neutre),
// plus de 250°/s (avec la vrille), croissante. Modèle : 392,08 / 352,46 / 303,80°/s, ordre inversé (manqué). Cause : ClrStall
// ×35, que la vrille d'un tour du POH exige ; la balance rotative de CR-3097 (fig. A1-A2) remet l'ordre (114 / 122 / 131
// à 168 / 192 / 233°/s) mais perd la vrille du POH (1 350 à 2 178 ft). Note : section US-163, « Mesures ».
test('US-163 (constat, écart à NASA TP-1927 accepté par Milan le 20/12/2026) : critère D, entrée en vrille, Ω max en 5 s ailerons contre, au neutre, avec la vrille : 392,08 / 352,46 / 303,80°/s, ordre inversé (NASA p. 11 : 75, 200, plus de 250°/s)', (t) => {
    const [against, neutral, pro] = [-1, 0, 1].map((aileron) => nasaSpinEntry({ aileron, delay: 1 }).maxOmega);
    t.diagnostic(`Ω max en 5 s : contre ${fmt(against, 3)}, neutre ${fmt(neutral, 3)}, avec ${fmt(pro, 3)}°/s (avion : 75, 200, plus de 250°/s)`);
    constat(against, 392.08, 'Ω ailerons contre (°/s)');
    constat(neutral, 352.46, 'Ω ailerons au neutre (°/s)');
    constat(pro, 303.80, 'Ω ailerons avec la vrille (°/s)');
    assert.ok(against > neutral && neutral > pro, 'constat : ordre inversé (NASA : croissant)');
});
