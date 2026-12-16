// US-131 : balayage hors navigateur (Node, comme tests/flight-regression.test.js) du toucher ferme et des rebonds du C172
// de tests/e2e/alarmes.spec.js:117. Mêmes pièces que dans la page : PlaneControls (pas fixe de 1/120 s, InputRamp à
// l'échelle du mode test), RigidBodyModel du C172, le pilote du test (sink 2,5 m/s gain doux, manche au neutre roues au
// sol, deux coups de manche de 0,6 s à 0,35 au contact), et son compteur (bascules d'onGround lues une fois par image).
// Sol plat en herbe, piste cap nord, volets 10°, vent de face réglable. Ce qui varie :
//  - retard de l'armement des rebonds après le toucher (latence de Playwright : sondage de 250 ms, aller-retour) ;
//  - état au toucher : vitesse et vitesse verticale, réglées par la vitesse au début de la descente (à 8 m) et la
//    vitesse verticale tenue par le pilote ;
//  - durée d'image du compteur (60 i/s, ou 10 i/s sous charge).
// Rend, pour chaque cas : état au toucher, passages en l'air (durée, dégagement maximal), bascules d'onGround au pas et
// retours au sol dans la fenêtre de 8 s, contacts vus par le compteur par image.
// Usage : node tools/rebonds-c172-balayage.mjs [--json]            (balayage synthétique : départ en palier à 8 m)
//        node tools/rebonds-c172-balayage.mjs --rejeu <relevé>   (rejeu d'un relevé de la page, puis balayage sur ce rejeu)
//        node tools/rebonds-c172-balayage.mjs --corrige <relevés…> (pilote corrigé du test rejoué sur ces relevés)
import { Object3D, Vector3 } from 'three';
import { RigidBodyModel } from '../js/RigidBodyModel.js';
import { CESSNA_172 } from '../js/Cessna172.js';
import { seededRandom } from '../js/Random.js';

globalThis.window = { addEventListener() {}, removeEventListener() {} };
const { PlaneControls } = await import('../js/PlaneControls.js');

const KT = 0.514444;
const TICK = 1 / 120;
const R = 180 / Math.PI;

// Réglages relevés dans la page (tools/rebonds-c172-mesure.spec.js, config, 16/12/2026) : hauteur des roues, échelle
// d'InputRamp (controlRamp 0,5), volets 10° (départ « Piste »), masse, piste en herbe (Campagne : seul ce sol redonne la
// décélération relevée au roulage ; ESME_REBONDS_SOL pour un autre)
export const PAGE = { minAltitude: 0.81302, ramp: 0.5, throttle: 0.5, flapLevel: 1, mass: 864.43, surface: process.env.ESME_REBONDS_SOL ?? 'grass' };

function aircraft({ headwind = 0, minAltitude = PAGE.minAltitude, ramp = PAGE.ramp } = {}) {
    const object = new Object3D();
    const controls = new PlaneControls(object);
    const model = new RigidBodyModel(object, { ...CESSNA_172 });
    controls.useModel(model);
    model.groundHeight = () => 0;
    model.surfaceAt = () => PAGE.surface;
    model.minAltitude = minAltitude;
    model.random = seededRandom(1);
    controls.inputRamp.setScale(ramp);
    model.placeOnGround();
    model.restart(true);
    model.setFlapLevel(PAGE.flapLevel);
    model.flaps = PAGE.flapLevel / 3;
    model.mass = PAGE.mass;
    model.wind.set(0, 0, headwind * KT);   // (cap nord, -z : vent de face = vers +z)
    return { object, controls, model };
}

// Pilote du test (copie de alarmes.spec.js, installPilot), au pas
function pilot(controls) {
    const p = { pitch: 0, sink: null, bounces: 0, flare: 0 };
    controls.beforeTick = (dt) => {
        let pitch = p.pitch;
        if (p.sink !== null) pitch = controls.isOnGround() ? 0 : Math.max(-0.15, Math.min(0.15, 0.02 + 0.05 * (-p.sink - controls.getVerticalSpeed())));
        if (p.bounces > 0 && controls.isOnGround() && p.flare <= 0) { p.bounces--; p.flare = 0.6; }
        if (p.flare > 0) { p.flare -= dt; pitch = 0.35; }
        controls.setTouchInput({ pitch, roll: 0, yaw: 0 });
    };
    return p;
}

// Un toucher : avion à 8 m (dégagement des roues), en palier à v0 kt, gaz 0,5, pilote qui tient `sink` m/s jusqu'aux
// roues ; armement `armDelay` s après le toucher (onGround), compteur pendant 8 s, images de `frame` s
export function touchdown({ v0 = 60, sink = 2.5, armDelay = 0.25, frame = 1 / 60, headwind = 0, height = 8, vy0 = 0, pitch0 = 0 } = {}) {
    const f = aircraft({ headwind }), { object, controls, model } = f;
    object.position.set(0, model.minAltitude + height, 0);
    object.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), pitch0 / R);
    model.restart(false);
    model.velocity.set(0, vy0, -v0 * KT);
    model.airspeed = v0 * KT;
    model.throttle = PAGE.throttle;
    const p = pilot(controls);
    p.sink = sink;
    let t = 0, first = null, tdAt = null, armedAt = null, counterEnd = null;
    let lastWheel = false, seg = null, lastGround = model.onGround;
    const air = [], toggles = [], flares = [];
    let lastFlare = 0;
    let impact = null;
    controls.addEventListener('touchdown', (e) => { if (impact === null) impact = +e.impact.toFixed(3); });
    controls.afterTick = (dt) => {
        t += dt;
        const wheel = Boolean(model._anyWheel), clr = object.position.y - model.minAltitude;
        const snap = { t: +t.toFixed(4), kias: +(model.indicatedSpeed / KT).toFixed(2), pitch: +(model.pitchAttitude * R).toFixed(2), vy: +model.velocity.y.toFixed(3), clr: +clr.toFixed(3) };
        if (wheel && !first) first = { ...snap, impact: null };
        if (first && first.impact === null && impact !== null) first.impact = impact;
        if (first) {
            if (!wheel && lastWheel) seg = { t0: snap.t, kias: snap.kias, maxClr: clr };
            if (!wheel && seg) seg.maxClr = Math.max(seg.maxClr, clr);
            if (wheel && !lastWheel && seg) { seg.dur = +(t - seg.t0).toFixed(4); seg.maxClr = +seg.maxClr.toFixed(3); air.push(seg); seg = null; }
        }
        lastWheel = wheel;
        if (model.onGround !== lastGround) { toggles.push({ ...snap, onGround: model.onGround }); lastGround = model.onGround; }
        if (p.flare > lastFlare + 0.3) flares.push(snap);
        lastFlare = p.flare;
    };
    // Images : l'armement et le compteur n'agissent qu'entre deux images, comme page.evaluate et requestAnimationFrame
    let counted = 0, lastSeen = null;
    const frames = [];
    for (let guard = 0; guard < 120 / frame && !model.crashed; guard++) {
        controls.update(frame);
        if (tdAt === null && model.onGround) tdAt = t;
        if (tdAt !== null && armedAt === null && t - tdAt >= armDelay - 1e-9) {
            armedAt = t; p.bounces = 2; counterEnd = t + 8; lastSeen = model.onGround;
            continue;
        }
        if (armedAt !== null) {
            const g = model.onGround;
            frames.push([t, g]);
            if (g && !lastSeen) counted++;
            lastSeen = g;
            if (t >= counterEnd) break;
        }
    }
    if (seg) { seg.dur = +(t - seg.t0).toFixed(4); seg.maxClr = +seg.maxClr.toFixed(3); seg.open = true; air.push(seg); }
    const inWindow = toggles.filter((g) => armedAt !== null && g.t > armedAt && g.t <= counterEnd);
    const returns = inWindow.filter((g) => g.onGround);
    return {
        v0, sink, armDelay: +(armedAt - tdAt).toFixed(4), frame, headwind, crashed: model.crashed, first, air, toggles, flares,
        tickReturns: returns.length, counted, firstReturn: returns[0] ? +(returns[0].t - armedAt).toFixed(3) : null,
        leftGround: inWindow.some((g) => !g.onGround),
    };
}

// Rejeu d'un relevé de la page (mesures/rebonds/*.json) : état complet du calcul au début de la descente
// (snapStart : modèle, position, attitude, commandes et rampe), vent de chaque pas relevé ; armement `armDelay` s après
// le toucher (null : celui de la page). Sert d'abord à vérifier que le rejeu redonne les bascules d'onGround de la page.
function load(target, dump) {
    for (const [k, v] of Object.entries(dump)) {
        if (!(k in target)) continue;
        const cur = target[k];
        if (typeof v === 'number' || typeof v === 'boolean') { if (typeof cur === typeof v) target[k] = v; }
        else if (v && Array.isArray(v.arr)) cur?.fromArray?.(v.arr);
        else if (Array.isArray(v) && Array.isArray(cur)) v.forEach((x, i) => cur[i] && load(cur[i], x));
        else if (v && typeof v === 'object' && cur && typeof cur === 'object') load(cur, v);
    }
}
export function replay(rec, { armDelay = null, frame = 1 / 60, speedScale = 1, sink = null } = {}) {
    const snap = rec.snapStart;
    const { object, controls, model } = aircraft({ minAltitude: rec.config.minAltitude });
    controls.inputRamp.rise = { ...rec.config.rampRise };
    model.restart(false);
    load(model, snap.model);
    object.position.fromArray(snap.position);
    object.quaternion.fromArray(snap.quaternion);
    if (speedScale !== 1) model.velocity.multiplyScalar(speedScale);
    Object.assign(controls.inputRamp.value, snap.ramp);
    controls._controls.fromArray(snap.controls);
    controls._smoothed.fromArray(snap.smoothed);
    // (sol de la page sous l'avion au départ du rejeu, gardé plat : piste)
    const ground = snap.ground ?? snap.position[1] - rec.config.minAltitude - rec.commands.at(-1).clr;
    model.groundHeight = () => ground;
    const p = pilot(controls);
    Object.assign(p, { pitch: snap.pilot.pitch, sink: sink ?? snap.pilot.sink, bounces: 0, flare: 0 });
    const winds = rec.winds;
    let k = 0;
    const before = controls.beforeTick;
    controls.beforeTick = (dt) => {
        k++;
        const w = winds[Math.min(k, winds.length - 1)];
        model.wind.set(w[1], w[2], w[3]);
        before(dt);
    };
    const delay = armDelay ?? rec.armDelay;
    let t = snap.t, tdAt = null, armedAt = null, counterEnd = null, lastGround = model.onGround, lastWheel = Boolean(model._anyWheel), seg = null, first = null;
    const toggles = [], air = [], rows = [];
    controls.addEventListener('touchdown', (e) => { if (!first) first = { t: +(t + TICK).toFixed(4), impact: +e.impact.toFixed(3), kias: +(model.indicatedSpeed / KT).toFixed(2), vy: +model.velocity.y.toFixed(3), pitch: +(model.pitchAttitude * R).toFixed(2) }; });
    controls.afterTick = (dt) => {
        t += dt;
        const wheel = Boolean(model._anyWheel), clr = object.position.y - ground - model.minAltitude;
        rows.push([+t.toFixed(4), +(model.indicatedSpeed / KT).toFixed(2), +(model.pitchAttitude * R).toFixed(2), +model.velocity.y.toFixed(3), +clr.toFixed(3), +model.controls.pitch.toFixed(3)]);
        if (model.onGround !== lastGround) { toggles.push({ t: +t.toFixed(4), onGround: model.onGround, kias: +(model.indicatedSpeed / KT).toFixed(2), clr: +clr.toFixed(3) }); lastGround = model.onGround; }
        if (first) {
            if (!wheel && lastWheel) seg = { t0: +t.toFixed(4), maxClr: clr };
            if (!wheel && seg) seg.maxClr = Math.max(seg.maxClr, clr);
            if (wheel && !lastWheel && seg) { seg.dur = +(t - seg.t0).toFixed(4); seg.maxClr = +seg.maxClr.toFixed(3); air.push(seg); seg = null; }
        }
        lastWheel = wheel;
        if (tdAt === null && model.onGround) tdAt = t;
        if (tdAt !== null && armedAt === null && t - tdAt >= delay - 1e-9) { armedAt = t; p.bounces = 2; counterEnd = t + 8; }
    };
    let counted = 0, lastSeen = null;
    for (let i = 0; i < 60 / frame && !model.crashed; i++) {
        controls.update(frame);
        if (armedAt === null) continue;
        if (lastSeen === null) { lastSeen = model.onGround; continue; }
        if (model.onGround && !lastSeen) counted++;
        lastSeen = model.onGround;
        if (t >= counterEnd) break;
    }
    if (seg) { seg.dur = +(t - seg.t0).toFixed(4); seg.maxClr = +seg.maxClr.toFixed(3); seg.open = true; air.push(seg); }
    const inWindow = toggles.filter((g) => armedAt !== null && g.t > armedAt && g.t <= counterEnd);
    return { armDelay: delay, speedScale, first, toggles, air, rows, counted, tickReturns: inWindow.filter((g) => g.onGround).length,
        firstReturn: inWindow.find((g) => g.onGround) ? +(inWindow.find((g) => g.onGround).t - armedAt).toFixed(3) : null, crashed: model.crashed };
}

// Pilote corrigé du test (US-131, alarmes.spec.js, installPilot : même logique, à garder en accord) : rebonds armés
// avant la descente (p.bounce), déclenchés dans la page au pas du premier toucher, fenêtre de 8 s ouverte à ce toucher,
// contacts comptés au pas ; coup de manche de `pull` s à `stick`, gaz réduits (`idle`) au toucher ; second coup armé
// seulement après un envol reconnu (onGround faux), au contact suivant
export function bounceStep(controls, b, dt, g) {
    let pitch = null;
    if (b.t === null) {
        if (!g) return null;
        Object.assign(b, { t: 0, pulls: 1, left: b.pull, air: false, last: true, contacts: 0 });
        b.wait = b.delay ?? 0;   // (banc seulement : premier coup retardé de tant de secondes après le toucher)
        if (b.idle) controls.throttle = 0;
    } else {
        b.t += dt;
        if (!g) b.air = true;
        if (g && !b.last && b.t <= 8) b.contacts++;
        if (g && b.air && b.pulls < 2 && b.left <= 0) { b.pulls++; b.left = b.pull; b.air = false; }
        b.last = g;
    }
    if (b.wait > 0) { b.wait -= dt; return null; }
    if (b.left > 0) { b.left -= dt; pitch = b.stick; }
    return pitch;
}
export function replayV2(rec, { pull = 0.6, stick = 0.35, idle = true, delay = 0, speedScale = 1, sink = null } = {}) {
    const snap = rec.snapStart;
    const { object, controls, model } = aircraft({ minAltitude: rec.config.minAltitude });
    controls.inputRamp.rise = { ...rec.config.rampRise };
    model.restart(false);
    load(model, snap.model);
    object.position.fromArray(snap.position);
    object.quaternion.fromArray(snap.quaternion);
    if (speedScale !== 1) model.velocity.multiplyScalar(speedScale);
    Object.assign(controls.inputRamp.value, snap.ramp);
    controls._controls.fromArray(snap.controls);
    controls._smoothed.fromArray(snap.smoothed);
    const ground = snap.ground ?? snap.position[1] - rec.config.minAltitude - rec.commands.at(-1).clr;
    model.groundHeight = () => ground;
    const p = { pitch: snap.pilot.pitch, sink: sink ?? snap.pilot.sink, bounce: { t: null, pull, stick, idle, delay } };
    const winds = rec.winds;
    let k = 0, t = 0, maxClr = 0, first = null, returnAt = null, lastGround = model.onGround, maxAlpha = 0, warn = false, stalled = false;
    const toggles = [];
    controls.addEventListener('touchdown', (e) => { if (!first) first = { impact: +e.impact.toFixed(3), kias: +(model.indicatedSpeed / KT).toFixed(2), vy: +model.velocity.y.toFixed(3) }; });
    controls.beforeTick = (dt) => {
        k++;
        const w = winds[Math.min(k, winds.length - 1)];
        model.wind.set(w[1], w[2], w[3]);
        const g = controls.isOnGround();
        let pitch = p.pitch;
        if (p.sink !== null) pitch = g ? 0 : Math.max(-0.15, Math.min(0.15, 0.02 + 0.05 * (-p.sink - controls.getVerticalSpeed())));
        const b = bounceStep(controls, p.bounce, dt, g);
        if (b !== null) pitch = b;
        controls.setTouchInput({ pitch, roll: 0, yaw: 0 });
    };
    controls.afterTick = (dt) => {
        t += dt;
        const b = p.bounce;
        if (b.t !== null) maxClr = Math.max(maxClr, object.position.y - ground - model.minAltitude);
        if (b.t !== null && !model.onGround) { maxAlpha = Math.max(maxAlpha, model.alpha * R); warn ||= model.nearStall(); stalled ||= model.stalled; }
        if (model.onGround !== lastGround) { toggles.push({ t: b.t, onGround: model.onGround }); lastGround = model.onGround; }
        if (b.t !== null && returnAt === null && b.contacts > 0) returnAt = b.t;
    };
    while (t < 80 && !model.crashed && !(p.bounce.t !== null && p.bounce.t > 8)) controls.update(1 / 60);
    return { contacts: p.bounce.contacts ?? 0, firstReturn: returnAt, maxClr, maxAlpha, warn, stalled, crashed: model.crashed, first, toggles, pulls: p.bounce.pulls };
}

const line = (r) => {
    const big = r.air.reduce((a, s) => (s.dur > a.dur ? s : a), { dur: 0, maxClr: 0 });
    return `v0 ${String(r.v0).padStart(3)} kt  sink ${r.sink}  retard ${r.armDelay.toFixed(3)} s  image ${(r.frame * 1000).toFixed(0)} ms  vent ${r.headwind} kt | toucher ${r.first?.kias} kt, ${r.first?.vy} m/s, assiette ${r.first?.pitch}°, impact ${r.first?.impact} m/s | `
        + `plus long en l'air ${big.dur} s / ${big.maxClr} m${big.open ? ' (pas revenu)' : ''} | envol ${r.leftGround ? 'oui' : 'NON'} | retours au pas ${r.tickReturns}, 1er à ${r.firstReturn} s | compteur ${r.counted}${r.counted < 1 ? '  <-- ROUGE' : ''}${r.crashed ? ' CRASH' : ''}`;
};

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('rebonds-c172-balayage.mjs')) {
    const json = process.argv.includes('--json');
    // Pilote corrigé (US-131) rejoué sur des relevés de la page : vitesse au début de la descente x0,8 à x1,15 (toucher
    // ~54 à ~73 kt), retard du premier coup 0 à 0,5 s ; chaque case : retour au sol (s après le toucher), P = pas
    // d'envol (onGround reste vrai), T = pas revenu dans les 8 s, X = crash
    const corrige = process.argv.indexOf('--corrige');
    if (corrige > 0) {
        const { readFileSync } = await import('node:fs');
        const recs = process.argv.slice(corrige + 1).filter((a) => a.endsWith('.json')).map((p) => JSON.parse(readFileSync(p, 'utf8')));
        for (const delay of [0, 0.1, 0.2, 0.3, 0.4, 0.5]) {
            console.log(`# Retard du premier coup ${delay} s (${recs.length} relevés)`);
            for (const speedScale of [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15]) {
                const out = recs.map((rec) => replayV2(rec, { delay, speedScale }));
                const code = (r) => (r.crashed ? 'X' : r.contacts >= 1 ? r.firstReturn.toFixed(1) : r.toggles.some((g) => !g.onGround) ? 'T' : 'P');
                console.log(`  x${speedScale} : toucher ${out[0].first?.kias} kt, ${out[0].first?.vy} m/s | ${out.map(code).join(' ')} | hauteur max ${Math.max(...out.map((r) => r.maxClr)).toFixed(2)} m, incidence max ${Math.max(...out.map((r) => r.maxAlpha)).toFixed(1)}°, avertisseur ${out.filter((r) => r.warn).length}, décrochage ${out.filter((r) => r.stalled).length}`);
            }
        }
        process.exit(0);
    }
    const rejeu = process.argv.indexOf('--rejeu');
    if (rejeu > 0) {
        const { readFileSync } = await import('node:fs');
        const rec = JSON.parse(readFileSync(process.argv[rejeu + 1], 'utf8'));
        const fmt = (g) => g.map((x) => `${x.onGround ? 'sol' : 'air'}@${x.t}`).join(' ');
        console.log(`# Page : contacts ${rec.contacts}, retard ${rec.armDelay} s, toucher ${JSON.stringify(rec.firstContact && { t: rec.firstContact.t, kias: rec.firstContact.kias, vy: rec.firstContact.vy })}, impact ${rec.touchdowns?.[0]?.impact}`);
        console.log(`  bascules de la page : ${fmt(rec.toggles.filter((g) => g.t >= rec.snapStart.t))}`);
        const same = replay(rec);
        console.log(`# Rejeu, même retard : compteur ${same.counted}, toucher ${JSON.stringify(same.first)}`);
        console.log(`  bascules du rejeu   : ${fmt(same.toggles)}`);
        for (const armDelay of [0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1]) {
            const r = replay(rec, { armDelay });
            const big = r.air.reduce((a, s) => (s.dur > a.dur ? s : a), { dur: 0, maxClr: 0 });
            console.log(`  retard ${armDelay.toFixed(2)} s : compteur ${r.counted}, retours au pas ${r.tickReturns}, 1er à ${r.firstReturn} s, plus long en l'air ${big.dur} s / ${big.maxClr} m${big.open ? ' (pas revenu)' : ''}${r.counted < 1 ? '  <-- ROUGE' : ''}`);
        }
        // Balayage sur le rejeu : vitesse au début de la descente (vitesse au toucher ~55 à 75 kt) et vitesse verticale
        // tenue par le pilote (vitesse verticale au toucher), retard d'armement ; issue du compteur : 1 = contact compté,
        // P = saut trop petit (onGround reste vrai : jamais 0,3 s et 0,1 m en l'air), T = avion reparti en l'air et pas
        // revenu avant la fin des 8 s, X = crash, - = pas de toucher en 60 s
        const delays = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.75];
        console.log(`# Balayage (rejeu) : retards ${delays.join(' ')} s`);
        for (const sink of [1, 2.5, 4]) {
            for (const speedScale of [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15]) {
                const runs = delays.map((armDelay) => replay(rec, { armDelay, speedScale, sink }));
                const code = (r) => (r.crashed ? 'X' : !r.first ? '-' : r.counted >= 1 ? '1' : r.toggles.some((g) => !g.onGround && g.t > r.first.t) ? 'T' : 'P');
                const f0 = runs[0].first;
                console.log(`  sink ${sink} m/s, vitesse x${speedScale} : toucher ${f0?.kias} kt, ${f0?.vy} m/s, impact ${f0?.impact} | ${runs.map(code).join(' ')}`);
            }
        }
        process.exit(0);
    }
    const results = [];
    const run = (o) => { const r = touchdown(o); results.push(r); if (!json) console.log(line(r)); };
    console.log('# Retard de l\'armement (v0 60 kt, sink 2,5, 60 i/s)');
    for (const armDelay of [0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2]) run({ armDelay });
    console.log('# Vitesse au début de la descente (8 m), retard 0,25 s');
    for (const v0 of [55, 58, 60, 62, 65, 68, 70, 72, 75]) run({ v0 });
    console.log('# Vitesse verticale tenue (sink), v0 60 kt, retard 0,25 s');
    for (const sink of [0.5, 1, 1.5, 2, 2.5, 3, 3.5]) run({ sink });
    console.log('# Images de 100 ms (charge), v0 60 kt');
    for (const armDelay of [0, 0.25, 0.5]) run({ armDelay, frame: 0.1 });
    console.log('# Vent de face');
    for (const headwind of [-4, -2, 2, 4, 6]) run({ headwind });
    if (json) console.log(JSON.stringify(results));
}
