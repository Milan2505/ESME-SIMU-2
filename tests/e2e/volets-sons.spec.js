// Sons des volets et de l'aérofrein du F-15 (bug signalé par Milan, 06/12/2026) : relevés à chaque image dans le vrai
// simulateur, au sol et en vol.
// - Volets : moteur en boucle continu pendant toute la course et un seul clac de fin de course, à toute cadence d'images.
//   Cadence imposée à la physique (chaque image avance PlaneControls de 1/fps s : au-dessus de 120 i/s, des images sans
//   pas, comme sur un écran de 144 ou 240 Hz) ; avant la correction (js/FlapMotion.js), le clac et la coupure du moteur
//   revenaient à chaque image sans pas.
// - Aérofrein (non-régression, déjà juste avant la correction) : un bruit par manœuvre, aucun au hangar après un vol fini
//   aérofrein sorti.
import { test, expect } from '@playwright/test';

test.setTimeout(5 * 60_000);
import { journey, waitPhase, waitSimSeconds } from './parcours-commun.js';

// Sonde : appels des sons relevés image par image ; fps : cadence imposée à la physique (0 : cadence réelle)
async function installProbe(page, fps) {
    await page.evaluate((fps) => {
        const sim = window.__sim, controls = sim.controls, sounds = sim.sounds, jet = sim.jetSound;
        const log = { frames: 0, zeroTicks: 0, motorOn: 0, motorCuts: 0, lastOn: false, stops: [], airbrakes: [] };
        window.__flapLog = log;
        const update = controls.__update ?? controls.update.bind(controls);
        controls.__update = update;
        controls.update = (delta) => { log.frames++; const n = update(fps ? 1 / fps : delta); if (n === 0) log.zeroTicks++; return n; };
        const setLoop = sounds.__setLoop ?? sounds.setLoop.bind(sounds);
        sounds.__setLoop = setLoop;
        sounds.setLoop = (name, level, rate) => {
            if (name === 'flapMotor') {
                const on = level > 0;
                if (on && !log.lastOn) log.motorOn++;
                if (!on && log.lastOn && controls.getFlaps() > 1e-4 && controls.getFlaps() < 1 - 1e-4) log.motorCuts++;
                log.lastOn = on;
            }
            return setLoop(name, level, rate);
        };
        const play = sounds.__play ?? sounds.play.bind(sounds);
        sounds.__play = play;
        sounds.play = (name, options) => {
            if (name === 'flapsStop') log.stops.push(+controls.getFlaps().toFixed(3));
            return play(name, options);
        };
        const jetPlay = jet.__play ?? jet.play.bind(jet);
        jet.__play = jetPlay;
        jet.play = (name, volume) => {
            if (name === 'air-brakes' && volume > 0) log.airbrakes.push(window.__sim.phase);
            return jetPlay(name, volume);
        };
    }, fps);
}
const readLog = (page) => page.evaluate(() => ({ ...window.__flapLog }));
const resetLog = (page) => page.evaluate(() => Object.assign(window.__flapLog, { motorOn: 0, motorCuts: 0, stops: [], airbrakes: [], zeroTicks: 0, frames: 0 }));

async function f15OnRunway(page) {
    const j = journey(page);
    await j.open();
    await j.toHangar('campagne');
    await j.chooseAircraft('f15');
    await j.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.locator('#depart-liste button').first().click();
    await waitPhase(page, 'vol');
    await waitSimSeconds(page, 3);
    return j;
}

// Une course complète des volets (touche T : rentrés, G : sortis), jusqu'au bout de la course puis 30 images de plus
// (clac de fin de course). Attente sur la position des volets elle-même : à cadence imposée, la physique n'avance pas au
// rythme de l'horloge simulée de la page (simTime)
async function flapTravel(page, key) {
    await resetLog(page);
    const from = await page.evaluate(() => window.__sim.controls.getFlaps());
    await page.keyboard.press(key);
    const target = from > 0.5 ? 0 : 1;
    await page.waitForFunction((target) => Math.abs(window.__sim.controls.getFlaps() - target) < 1e-6, target, { timeout: 120_000 });
    await page.evaluate(() => new Promise((done) => { let n = 30; const step = () => (--n > 0 ? requestAnimationFrame(step) : done()); requestAnimationFrame(step); }));
    const to = await page.evaluate(() => window.__sim.controls.getFlaps());
    return { from, to, ...(await readLog(page)) };
}

function expectOneTravel(r, label) {
    expect(Math.abs(r.to - r.from), `${label} : course complète des volets`).toBeGreaterThan(0.99);
    expect(r.motorOn, `${label} : moteur des volets lancé une fois`).toBe(1);
    expect(r.motorCuts, `${label} : moteur coupé pendant la course`).toBe(0);
    expect(r.stops.length, `${label} : clacs de fin de course (positions : ${r.stops.join(', ')})`).toBe(1);
}

for (const fps of [0, 60, 144, 240]) {
    test(`F-15 : sons des volets au sol et en vol à ${fps || 'cadence réelle'} i/s`, async ({ page }) => {
        await f15OnRunway(page);
        await installProbe(page, fps);
        // Au sol (départ de la piste : volets sortis)
        const ground = await flapTravel(page, 'KeyT');
        console.log(`[volets ${fps}] sol`, JSON.stringify(ground));
        expect(await page.evaluate(() => window.__sim.controls.isOnGround())).toBe(true);
        expectOneTravel(ground, `${fps} i/s, au sol, rentrée`);
        // En vol
        await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 5000, speedKt: 250, headingDeg: 90 }));
        await waitSimSeconds(page, 1);
        const air = await flapTravel(page, 'KeyG');
        console.log(`[volets ${fps}] vol`, JSON.stringify(air));
        expect(await page.evaluate(() => window.__sim.controls.isOnGround())).toBe(false);
        expectOneTravel(air, `${fps} i/s, en vol, sortie`);
        if (fps > 120) expect(air.zeroTicks, 'images sans pas de physique bien présentes').toBeGreaterThan(0);
    });
}

test('F-15 : un bruit d\'aérofrein par manœuvre, aucun au hangar après un vol fini aérofrein sorti', async ({ page }) => {
    const j = await f15OnRunway(page);
    await installProbe(page, 0);
    await page.evaluate(() => window.__sim.placeInFlight({ altitudeFt: 5000, speedKt: 250, headingDeg: 90 }));
    await waitSimSeconds(page, 1);
    await resetLog(page);
    await page.keyboard.press('KeyU');
    await waitSimSeconds(page, 3);
    await page.keyboard.press('KeyU');
    await waitSimSeconds(page, 3);
    expect((await readLog(page)).airbrakes, 'sortie puis rentrée : deux bruits').toEqual(['vol', 'vol']);
    // Vol fini aérofrein sorti, retour au hangar, autre appareil puis F-15 de nouveau
    await page.keyboard.press('KeyU');
    await waitSimSeconds(page, 1);
    await resetLog(page);
    await j.backToHangar();
    await j.chooseAircraft('c172');
    await page.waitForTimeout(500);
    await j.chooseAircraft('f15');
    await page.waitForTimeout(2000);
    expect((await readLog(page)).airbrakes, 'aucun bruit d\'aérofrein au hangar').toEqual([]);
});
