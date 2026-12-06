// Reproduction (provisoire) : sons des volets du F-15 relevés à chaque image
import { test, expect } from '@playwright/test';
import { journey, waitPhase, waitSimSeconds } from './parcours-commun.js';

async function installProbe(page, fps) {
    await page.evaluate((fps) => {
        const sim = window.__sim, controls = sim.controls, sounds = sim.sounds;
        const log = { frames: 0, ticks: [], stops: 0, loopOn: 0, loopToggles: 0, lastOn: false, flaps: [], calls: [] };
        window.__flapLog = log;
        const update = controls.update.bind(controls);
        // Cadence d'images imposée : chaque image avance la physique de 1/fps s (au-dessus de 120 i/s, des images sans pas)
        controls.update = (delta) => { log.frames++; const n = update(fps ? 1 / fps : delta); log.ticks.push(n); log.flaps.push(+controls.getFlaps().toFixed(5)); return n; };
        const setLoop = sounds.setLoop.bind(sounds), play = sounds.play.bind(sounds);
        sounds.setLoop = (name, level, rate) => {
            if (name === 'flapMotor') {
                const on = level > 0;
                if (on) log.loopOn++;
                if (on !== log.lastOn) { log.loopToggles++; log.lastOn = on; }
            }
            return setLoop(name, level, rate);
        };
        sounds.play = (name, options) => {
            if (name === 'flapsStop') { log.stops++; log.calls.push(log.frames); }
            return play(name, options);
        };
    }, fps);
}

for (const fps of [0, 60, 144, 240]) {
    test(`volets du F-15 : sons relevés à ${fps || 'cadence réelle'} i/s`, async ({ page }) => {
        const j = journey(page);
        await j.open();
        await j.toHangar('campagne');
        await j.chooseAircraft('f15');
        await j.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.locator('#depart-liste button').first().click();
        await waitPhase(page, 'vol');
        await installProbe(page, fps);
        const powered = await j.sim(() => window.__sim.controls.model.flapsPowered);
        await page.keyboard.press('KeyG');
        await waitSimSeconds(page, 6);
        const log = await j.sim(() => { const l = window.__flapLog; return { ...l, flaps: l.flaps.slice(0, 40), ticks: l.ticks.slice(0, 40), calls: l.calls.slice(0, 40) }; });
        console.log(fps, 'alimentés', powered, JSON.stringify(log));
        expect(log.stops).toBe(1);
    });
}
