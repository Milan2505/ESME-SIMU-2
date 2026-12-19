// Bandeaux d'alarme (DÉCROCHAGE, BANK ANGLE, SINK RATE / PULL UP) dans le vrai simulateur, relevés à CHAQUE image
// (requestAnimationFrame) : aucun à l'accueil, au hangar, au choix du départ, au roulage, aux rebonds du toucher, avec
// le C172, le F-15 et le R44 ; décrochage réel du Cessna en vol : DÉCROCHAGE une seule fois, sans scintillement.
// Rapport iPhone du 03/12/2026 (bandeau DÉCROCHAGE au sol à 7 kt, au hangar et à l'accueil avec le F-15, qui
// clignotait à chaque image) ; règle : js/AlarmGate.js, tests/alarm-gate.test.js
import { test, expect } from '@playwright/test';
import { journey, simWait, waitPhase, waitSimSeconds } from './parcours-commun.js';

const KT = 0.514444;
const BANNERS = ['alarme', 'alarme-inclinaison', 'alarme-terrain', 'alarme-poutre'];   // (poutre coupée du R44 : US-153)

// Relevé posé dans la page : à chaque image, état de chaque bandeau (classe « actif ») ; transitions gardées avec la
// phase, l'appareil, le temps simulé et l'état du vol
async function installMonitor(page) {
    await page.evaluate((ids) => {
        const log = { frames: 0, shownFrames: {}, transitions: [] };
        const last = {};
        for (const id of ids) { last[id] = false; log.shownFrames[id] = 0; }
        const loop = () => {
            const sim = window.__sim;
            log.frames++;
            for (const id of ids) {
                const on = document.getElementById(id)?.classList.contains('actif') ?? false;
                if (on) log.shownFrames[id]++;
                if (on !== last[id]) {
                    const s = sim.state;
                    log.transitions.push({ id, on, phase: sim.phase, aircraft: sim.aircraftType, t: +sim.simTime.toFixed(2),
                        onGround: s?.onGround, stalled: s?.stalled, kias: +((s?.indicatedSpeed ?? 0) / 0.514444).toFixed(1),
                        height: s ? +(s.altitude - sim.heightAt(s.position.x, s.position.z)).toFixed(1) : null,
                        alpha: s ? +(s.alpha * 57.2958).toFixed(1) : null, vs: s ? +s.verticalSpeed.toFixed(1) : null });
                    last[id] = on;
                }
            }
            requestAnimationFrame(loop);
        };
        window.__alarmLog = log;
        requestAnimationFrame(loop);
    }, BANNERS);
}
// Pilote de test dans la page, à chaque pas de physique (crochet beforeTick) : manche tenu (setInput seul est réécrit à
// chaque image par les commandes tactiles, TouchControls.update)
async function installPilot(page) {
    await page.evaluate(() => {
        const controls = window.__sim.controls, before = controls.beforeTick;
        // (sink : vitesse verticale tenue, m/s, au lieu d'un manche fixe, gain doux : un gain fort tirait jusqu'à 10°
        // d'incidence à 58 kt, alarme de décrochage légitime ; roues au sol : manche au neutre)
        window.__pilot = { pitch: 0, sink: null, bounce: null };
        controls.beforeTick = (dt) => {
            before?.(dt);
            const p = window.__pilot, b = p.bounce, ground = controls.isOnGround();
            let pitch = p.pitch;
            if (p.sink !== null) pitch = ground ? 0 : Math.max(-0.15, Math.min(0.15, 0.02 + 0.05 * (-p.sink - controls.getVerticalSpeed())));
            // Rebonds (US-131), tout au pas, sans attendre Playwright : au premier toucher, gaz réduits et coup de manche de
            // 0,6 s, l'avion ballonne et retombe (rebond d'un toucher trop rapide où l'élève tire) ; fenêtre de `window` s
            // ouverte à ce toucher, retours des roues au sol comptés au pas ; second coup au contact suivant, seulement
            // après un envol reconnu (onGround faux). Mesure du 16/12/2026 (docs/backlog.md, US-131) : armé par Playwright
            // 0 à 0,3 s après le toucher, gaz à 0,5, le coup faisait redécoller l'avion 7 à 8 s, presque toute la fenêtre
            // de 8 s, d'autant plus longtemps que l'armement tardait : 0 contact compté dans ~1 check:full sur 5
            if (b) {
                if (b.t === null) {
                    if (ground) { Object.assign(b, { t: 0, pulls: 1, left: 0.6, air: false, last: true }); controls.throttle = 0; }
                } else {
                    b.t += dt;
                    if (!ground) b.air = true;
                    if (ground && !b.last && b.t <= b.window) b.contacts++;
                    if (ground && b.air && b.pulls < 2 && b.left <= 0) { b.pulls++; b.left = 0.6; b.air = false; }
                    b.last = ground;
                }
                if (b.left > 0) { b.left -= dt; pitch = 0.35; }
            }
            controls.setTouchInput({ pitch, roll: 0, yaw: 0 });
        };
    });
}
const stick = (page, pitch) => page.evaluate((p) => { window.__pilot.pitch = p; window.__pilot.sink = null; window.__pilot.bounce = null; }, pitch);
const alarmLog = (page) => page.evaluate(() => window.__alarmLog);
// n images (relevé hors du vol : au menu et au hangar, le temps simulé n'avance pas forcément)
const frames = (page, n) => page.evaluate((count) => new Promise((resolve) => {
    let left = count;
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
}), n);

async function expectNoBanner(page, step) {
    const log = await alarmLog(page);
    expect(log.frames, `${step} : images relevées`).toBeGreaterThan(0);
    expect(log.transitions, `${step} : aucun bandeau d'alarme`).toEqual([]);
}

test('aucune alarme à l\'accueil, au hangar, au choix du départ, au roulage : C172, F-15, R44', async ({ page }) => {
    const j = journey(page);
    await j.open();
    await installMonitor(page);
    await j.toHangar('campagne');
    for (const type of ['c172', 'f15', 'r44']) {
        await j.chooseAircraft(type);
        await frames(page, 90);
        await expectNoBanner(page, `hangar (${type})`);
        await j.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await frames(page, 60);
        await expectNoBanner(page, `choix du départ (${type})`);
        // Départ au parking (au sol, moteur à mettre en route) s'il y en a un, sinon le premier
        const labels = await page.$$eval('#depart-liste button', (buttons) => buttons.map((b) => b.textContent));
        const parking = labels.findIndex((l) => /Parking|Hélisurface|H\d/.test(l));
        await page.locator('#depart-liste button').nth(Math.max(0, parking)).click();
        await waitPhase(page, 'vol');
        // Roulage : un peu de gaz puis réduit (C172 et F-15 : quelques nœuds, comme le rapport : 7 kt au sol)
        if (type !== 'r44') {
            await j.sim(() => window.__sim.setTimeScale(2));
            await j.sim(() => window.__sim.setThrottle(0.35));
            await waitSimSeconds(page, 12);
            await j.sim(() => window.__sim.setThrottle(0));
            await waitSimSeconds(page, 6);
            await j.sim(() => window.__sim.setTimeScale(1));
            expect((await j.sim(() => window.__sim.state)).onGround, `${type} : toujours au sol`).toBe(true);
        } else await waitSimSeconds(page, 6);
        await expectNoBanner(page, `au sol (${type})`);
        await j.backToHangar();
    }
    // Accueil avec le F-15 choisi (le bandeau y clignotait)
    await j.chooseAircraft('f15');
    await j.click('#hangar-menu');
    await waitPhase(page, 'menu');
    await frames(page, 90);
    await expectNoBanner(page, 'accueil (F-15 choisi)');
    await j.noErrors('alarmes au sol');
});

test('décollage et rebonds au toucher (C172) (US-131) : aucune alarme ; décrochage réel en vol : DÉCROCHAGE une fois, sans scintillement', async ({ page }) => {
    const j = journey(page);
    await j.open();
    await j.toHangar('campagne');
    await j.chooseAircraft('c172');
    await installMonitor(page);
    await j.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.locator('#depart-liste button', { hasText: 'Piste' }).first().click();
    await waitPhase(page, 'vol');
    expect(await j.sim(() => window.__sim.state.flightModel)).toBe('realiste');
    await installPilot(page);

    // Décollage (rotation), puis descente depuis 8 m sans arrondi jusqu'au toucher, trop rapide (~68 kt, ~0,7 m/s de
    // descente : relevé du 16/12/2026), et rebonds sur le train (un piqué plus bas serait une vraie descente vers le sol :
    // SINK RATE y est légitime)
    await j.sim(() => window.__sim.setThrottle(1));
    await simWait(page, (kt) => window.__sim.state.indicatedSpeed > kt, 55 * KT, { sim: 120 });
    await stick(page, 0.3);
    await simWait(page, () => !window.__sim.state.onGround, null, { sim: 60 });
    await stick(page, 0);   // (montée à vitesse sûre, trim de décollage : nez tenu haut, l'avion approchait du décrochage)
    const ground = await j.sim(() => window.__sim.heightAt(window.__sim.state.position.x, window.__sim.state.position.z));
    await simWait(page, (g) => window.__sim.state.altitude - g > 8, ground, { sim: 60, polling: 16 });
    // (gaz coupés en montée : l'avion décroche et tombe, toucher à plus de 1 500 ft/min = crash ; pilote qui vise 2,5 m/s
    // de descente, gaz à 0,5, jusqu'aux roues, sans arrondi ; parti en montée, il touche à ~0,7 m/s mais à ~68 kt)
    await j.sim(() => window.__sim.setThrottle(0.5));
    // Rebonds armés avant la descente, joués par le pilote dans la page (voir installPilot) ; contacts du train comptés au
    // pas pendant 8 s depuis le toucher
    await page.evaluate(() => { window.__pilot.sink = 2.5; window.__pilot.bounce = { t: null, left: 0, contacts: 0, window: 8 }; });
    await simWait(page, () => window.__pilot.bounce.t !== null || window.__sim.state.crashed, null, { sim: 60 });
    await simWait(page, () => window.__pilot.bounce.t > window.__pilot.bounce.window || window.__sim.state.crashed, null, { sim: 30 });
    const contacts = await page.evaluate(() => window.__pilot.bounce.contacts);
    const landed = await j.sim(() => window.__sim.state);
    test.info().annotations.push({ type: 'toucher', description: `rebonds : ${contacts}, crash : ${landed.crashed}` });
    expect(landed.crashed, 'toucher trop rapide et rebond, pas un crash').toBe(false);
    expect(contacts, 'rebonds du train').toBeGreaterThanOrEqual(1);
    await expectNoBanner(page, 'décollage et toucher');

    // Décrochage réel : en vol à 4 500 ft, 80 kt, moteur réduit, manche tiré à fond jusqu'à la rupture, tenu 3 s, puis rendu
    await j.sim(() => window.__sim.placeInFlight({ altitudeFt: 4500, speedKt: 80, headingDeg: 0 }));
    await waitSimSeconds(page, 1);
    await j.sim(() => window.__sim.setThrottle(0));
    await stick(page, 0);
    await waitSimSeconds(page, 4);
    expect(await alarmLog(page).then((l) => l.transitions), 'en vol à 80 kt : pas d\'alarme').toEqual([]);
    await stick(page, 1);
    await simWait(page, () => window.__sim.state.stalled || window.__sim.state.crashed, null, { sim: 90 });
    expect((await j.sim(() => window.__sim.state)).stalled, 'aile décrochée').toBe(true);
    await waitSimSeconds(page, 3);
    await stick(page, -0.3);
    await simWait(page, (kt) => window.__sim.state.indicatedSpeed > kt, 75 * KT, { sim: 60 });
    await stick(page, 0);
    await waitSimSeconds(page, 6);
    const log = await alarmLog(page);
    test.info().annotations.push({ type: 'décrochage', description: JSON.stringify(log.transitions) });
    const stall = log.transitions.filter((t) => t.id === 'alarme');
    expect(stall.map((t) => t.on), 'DÉCROCHAGE : une seule apparition, puis éteint').toEqual([true, false]);
    expect(stall[0].onGround).toBe(false);
    expect(log.shownFrames.alarme, 'affiché pendant le décrochage').toBeGreaterThan(10);
    expect(log.transitions.filter((t) => t.id !== 'alarme'), 'pas d\'autre bandeau').toEqual([]);
    await j.noErrors('décrochage');
});
