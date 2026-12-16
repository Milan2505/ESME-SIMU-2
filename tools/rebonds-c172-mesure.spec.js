// US-131 : relevé au pas de la physique du toucher ferme et des rebonds du C172 de tests/e2e/alarmes.spec.js:117
// (« rebonds du train » : 0 contact compté en 8 s, rouge dans ~4 check:full sur 20, vert rejoué seul).
// Le scénario est celui du test, commande pour commande et avec les mêmes attentes Playwright (mêmes sondages de 250 ms
// et 16 ms, mêmes allers-retours vers la page) ; seul s'y ajoute un relevé posé sur controls.afterTick, qui ne change
// aucune commande. Relevé : état au premier contact des roues (vitesse, assiette, vitesse verticale, impact), retard de
// l'armement des rebonds après le toucher, chaque passage en l'air (durée, dégagement maximal), chaque bascule
// d'onGround, chaque coup de manche, et ce que le compteur par image du test a vu (images, bascules manquées).
// Lancement (verrou GPU pris par le globalSetup) :
//   npx playwright test --config playwright.rebonds.config.js --repeat-each=4 --workers=1   (seul)
//   npx playwright test --config playwright.rebonds.config.js --repeat-each=6 --workers=3   (sous charge, comme check:full)
// Armement imposé (preuve de la cause) : ESME_REBONDS_RETARD=<s> (secondes simulées après le toucher, au pas, dans la page)
// Relevés : test-results/rebonds-mesure/*.json ; rejeu hors navigateur : node tools/rebonds-c172-balayage.mjs --rejeu <relevé>
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { journey, simWait, waitPhase } from '../tests/e2e/parcours-commun.js';

const KT = 0.514444;
const OUT = join(import.meta.dirname, '..', 'test-results', 'rebonds-mesure');

// Pilote du test (copie de alarmes.spec.js, installPilot)
async function installPilot(page) {
    await page.evaluate(() => {
        const controls = window.__sim.controls, before = controls.beforeTick;
        window.__pilot = { pitch: 0, sink: null, bounces: 0, flare: 0 };
        controls.beforeTick = (dt) => {
            before?.(dt);
            const p = window.__pilot;
            let pitch = p.pitch;
            if (p.sink !== null) pitch = controls.isOnGround() ? 0 : Math.max(-0.15, Math.min(0.15, 0.02 + 0.05 * (-p.sink - controls.getVerticalSpeed())));
            if (p.bounces > 0 && controls.isOnGround() && p.flare <= 0) { p.bounces--; p.flare = 0.6; }
            if (p.flare > 0) { p.flare -= dt; pitch = 0.35; }
            controls.setTouchInput({ pitch, roll: 0, yaw: 0 });
        };
    });
}

// Relevé au pas (après chaque pas de physique : état du calcul, pas l'état interpolé de l'affichage)
async function installRecorder(page) {
    await page.evaluate(() => {
        const sim = window.__sim, controls = sim.controls, after = controls.afterTick;
        const r = { t: 0, on: false, rows: [], toggles: [], air: [], flares: [], commands: [], firstContact: null, armed: null,
            counter: null, frames: [], wind: null, winds: [], snapStart: null, snapContact: null, config: null };
        // État complet du calcul (rejeu hors navigateur : tools/rebonds-c172-balayage.mjs) : nombres, booléens, vecteurs et
        // quaternions du modèle, un niveau de ses objets simples (propulsion, roues…), commandes de PlaneControls
        const dump = (o, depth = 0) => {
            const out = {};
            for (const k of Object.keys(o)) {
                const v = o[k];
                if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
                else if (v && (v.isVector3 || v.isQuaternion || v.isEuler)) out[k] = { arr: v.toArray() };
                else if (depth < 1 && Array.isArray(v) && v.every((x) => x && x.constructor === Object)) out[k] = v.map((x) => dump(x, depth + 1));
                else if (depth < 1 && v && typeof v === 'object' && !['aircraft', 'data', 'object'].includes(k) && (v.constructor === Object || k === 'propulsion')) out[k] = dump(v, depth + 1);
            }
            return out;
        };
        const fullState = (m, obj, p) => ({ t: r.t, ground: m.groundHeight(obj.position.x, obj.position.z), model: dump(m), position: obj.position.toArray(), quaternion: obj.quaternion.toArray(),
            ramp: { ...controls.inputRamp.value }, controls: controls._controls.toArray(), smoothed: controls._smoothed.toArray(), pilot: { ...p } });
        r.config = { minAltitude: controls.model.minAltitude, rampRise: { ...controls.inputRamp.rise }, assists: { ...controls.model.assists },
            turbulence: controls.model.turbulence, mass: controls.model.mass, heading: controls.getHeading(), flaps: controls.model.flaps, trim: controls.model.trim };
        window.__rec = r;
        // (impact du toucher : _impact est remis à 0 dans le pas même du toucher ; l'événement le porte)
        r.touchdowns = [];
        controls.addEventListener('touchdown', (e) => r.touchdowns.push({ t: +(r.t + 1 / 120).toFixed(4), impact: +(e.impact ?? 0).toFixed(3) }));
        let lastGround = controls.model.onGround, lastWheel = null, lastFlare = 0, lastCmd = null, seg = null;
        const R = 180 / Math.PI;
        const snap = (m, obj) => ({ t: +r.t.toFixed(4), kias: +(m.indicatedSpeed / 0.514444).toFixed(2), pitch: +(m.pitchAttitude * R).toFixed(2),
            alpha: +(m.alpha * R).toFixed(2), vy: +m.velocity.y.toFixed(3), clr: +(obj.position.y - m.groundHeight(obj.position.x, obj.position.z) - m.minAltitude).toFixed(3) });
        controls.afterTick = (dt) => {
            after?.(dt);
            r.t += dt;
            const m = controls.model, obj = controls.object, p = window.__pilot;
            const cmd = `${p?.pitch}|${p?.sink}|${m.throttle.toFixed(2)}`;
            if (cmd !== lastCmd) { r.commands.push({ ...snap(m, obj), cmd, onGround: m.onGround }); lastCmd = cmd; }
            if (m.onGround !== lastGround) { r.toggles.push({ ...snap(m, obj), onGround: m.onGround, armed: r.armed !== null }); lastGround = m.onGround; }
            if (!r.on) return;
            // (ESME_REBONDS_RETARD : armement imposé dans la page, au pas, tant de secondes simulées après le toucher)
            if (r.tdT === undefined && m.onGround) r.tdT = r.t;
            if (r.forceDelay != null && r.tdT !== undefined && !r.armed && r.t - r.tdT >= r.forceDelay - 1e-9) {
                p.bounces = 2;
                r.armed = { t: +r.t.toFixed(4), onGround: m.onGround, kias: +(m.indicatedSpeed / 0.514444).toFixed(2), simTime: sim.simTime, forced: r.forceDelay };
            }
            if (!r.snapStart) r.snapStart = fullState(m, obj, p);
            if (r.winds.length < 4000) r.winds.push([+r.t.toFixed(4), m.wind.x, m.wind.y, m.wind.z, m.turbulence]);
            const wheel = Boolean(m._anyWheel);
            const s = snap(m, obj);
            if (wheel && !r.firstContact) {
                r.firstContact = { ...s, impact: +m._impact.toFixed(3), wheels: m.wheels.map((w) => w.contact) };
                r.snapContact = fullState(m, obj, p);
                r.wind = { x: +m.wind.x.toFixed(2), y: +m.wind.y.toFixed(2), z: +m.wind.z.toFixed(2) };
            }
            if (r.firstContact) {
                if (!wheel && lastWheel) seg = { t0: s.t, kias: s.kias, maxClr: s.clr, armed: r.armed !== null };
                if (!wheel && seg) seg.maxClr = Math.max(seg.maxClr, s.clr);
                if (wheel && !lastWheel && seg) { seg.dur = +(s.t - seg.t0).toFixed(4); r.air.push(seg); seg = null; }
            }
            lastWheel = wheel;
            if (p && p.flare > lastFlare + 0.3) r.flares.push({ ...s, onGround: m.onGround, bouncesLeft: p.bounces });
            lastFlare = p?.flare ?? 0;
            if (r.firstContact && r.rows.length < 2400) r.rows.push([s.t, s.kias, s.pitch, s.alpha, s.vy, s.clr, wheel ? 1 : 0, m.onGround ? 1 : 0, +controls._controls.x.toFixed(3)]);
        };
    });
}

test('US-131 : relevé au pas du toucher ferme et des rebonds (C172, scénario de alarmes.spec.js:117)', async ({ page }, info) => {
    const j = journey(page);
    await j.open();
    await j.toHangar('campagne');
    await j.chooseAircraft('c172');
    await j.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.locator('#depart-liste button', { hasText: 'Piste' }).first().click();
    await waitPhase(page, 'vol');
    expect(await j.sim(() => window.__sim.state.flightModel)).toBe('realiste');
    await installPilot(page);
    await installRecorder(page);

    await j.sim(() => window.__sim.setThrottle(1));
    await simWait(page, (kt) => window.__sim.state.indicatedSpeed > kt, 55 * KT, { sim: 120 });
    await page.evaluate((p) => { window.__pilot.pitch = p; window.__pilot.sink = null; }, 0.3);
    await simWait(page, () => !window.__sim.state.onGround, null, { sim: 60 });
    await page.evaluate((p) => { window.__pilot.pitch = p; window.__pilot.sink = null; }, 0);
    const ground = await j.sim(() => window.__sim.heightAt(window.__sim.state.position.x, window.__sim.state.position.z));
    await simWait(page, (g) => window.__sim.state.altitude - g > 8, ground, { sim: 60, polling: 16 });
    await j.sim(() => window.__sim.setThrottle(0.5));
    // (sink(page, 2.5) du test, plus le relevé mis en marche dans le même appel)
    const forced = process.env.ESME_REBONDS_RETARD ? Number(process.env.ESME_REBONDS_RETARD) : null;
    if (forced !== null) await page.evaluate((d) => { window.__rec.forceDelay = d; }, forced);
    await page.evaluate((v) => { window.__pilot.sink = v; window.__rec.on = true; }, 2.5);
    if (forced !== null) {
        // (armement imposé : fait dans la page au pas voulu ; le compteur démarre comme dans le test, à l'appel suivant)
        await simWait(page, () => window.__rec.armed !== null || window.__sim.state.crashed, null, { sim: 60, polling: 16 });
    } else {
        await simWait(page, () => window.__sim.state.onGround || window.__sim.state.crashed, null, { sim: 60 });
        // (armement du test, plus l'instant relevé dans le même appel)
        await page.evaluate(() => {
            window.__pilot.bounces = 2;
            const m = window.__sim.controls.model;
            window.__rec.armed = { t: +window.__rec.t.toFixed(4), onGround: m.onGround, kias: +(m.indicatedSpeed / 0.514444).toFixed(2), simTime: window.__sim.simTime };
        });
    }
    // Compteur du test (par image), plus ce qu'il a vu à chaque image
    const contacts = await page.evaluate(() => new Promise((resolve) => {
        const sim = window.__sim, end = sim.simTime + 8, r = window.__rec;
        let air = 0, last = sim.state.onGround;
        r.counter = { t0: +r.t.toFixed(4), start: last };
        const step = () => {
            const g = sim.state.onGround;
            r.frames.push([+r.t.toFixed(4), g ? 1 : 0]);
            if (g && !last) air++;
            last = g;
            if (sim.simTime >= end || sim.state.crashed) { r.counter.t1 = +r.t.toFixed(4); r.counter.contacts = air; resolve(air); } else requestAnimationFrame(step);
        };
        step();
    }));
    const landed = await j.sim(() => window.__sim.state);
    const rec = await page.evaluate(() => window.__rec);
    // Bascules d'onGround (au pas) pendant la fenêtre du compteur ; retours au sol que le compteur par image n'a pas vus
    const inWindow = rec.toggles.filter((g) => g.t > rec.counter.t0 && g.t <= rec.counter.t1);
    const returns = inWindow.filter((g) => g.onGround).length;
    const touchdown = rec.toggles.find((g) => g.onGround && g.t >= (rec.firstContact?.t ?? Infinity) - 1e-6);
    const summary = {
        run: `${info.workerIndex}-${info.repeatEachIndex}`, workers: info.config.workers, contacts, crashed: landed.crashed,
        firstContact: rec.firstContact, wind: rec.wind,
        armDelay: rec.armed && touchdown ? +(rec.armed.t - touchdown.t).toFixed(4) : null, armed: rec.armed,
        counter: rec.counter, frames: rec.frames.length, tickReturns: returns, missedByFrames: returns - contacts,
        air: rec.air, toggles: rec.toggles, flares: rec.flares, commands: rec.commands, config: rec.config, touchdowns: rec.touchdowns,
    };
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `rebonds-${Date.now()}-${summary.run}.json`), JSON.stringify({ ...summary, rows: rec.rows, winds: rec.winds, snapStart: rec.snapStart, snapContact: rec.snapContact }));
    const maxAir = rec.air.reduce((a, s) => (s.dur > a.dur ? s : a), { dur: 0, maxClr: 0 });
    console.log(`[rebonds] ${summary.run} contacts=${contacts} retours au pas=${returns} toucher=${JSON.stringify(rec.firstContact && { kias: rec.firstContact.kias, pitch: rec.firstContact.pitch, vy: rec.firstContact.vy, impact: rec.firstContact.impact })} retard armement=${summary.armDelay} s plus long passage en l'air=${maxAir.dur} s / ${maxAir.maxClr} m coups=${rec.flares.length}`);
});
