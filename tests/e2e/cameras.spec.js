// Caméras extérieures (lot 16, js/CameraShots.js) dans le vrai simulateur. Touche F2 (Maj + F2 : sens inverse) :
// poursuite, tour de contrôle de l'aérodrome le plus proche, spectateur au seuil, caméra fixe (posée où était la
// caméra), puis chaque autre joueur (suivi) ; chaque changement remet à zéro les historiques temporels du rendu
// (graphics.resetTemporal : lissage temporel et nuages, pas de traînée de l'image d'avant). Rejeu : caméra « Cinéma »,
// plans enchaînés, une coupe à chaque plan. Tests Node : tests/cameras.test.js.
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { startRemotePlayer } from './images-commun.js';
import { startRelay } from './relais-local.js';
import { simWait, waitSimSeconds, waitPhase, waitStarted, LOADING } from './sim-time.js';

const info = (page) => page.evaluate(() => window.__sim.cameras.info());
// Angle (degrés) entre le regard de la caméra et la direction de l'appareil regardé
const aimError = (i) => {
    const d = i.target.map((v, k) => v - i.position[k]), n = Math.hypot(...d);
    const dot = d.reduce((s, v, k) => s + v * i.forward[k], 0) / n;
    return Math.acos(Math.min(1, dot)) * 180 / Math.PI;
};
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Touche F2 : caméra suivante ; rend l'état une fois le changement fait, avec la remise à zéro des historiques
async function press(page, key, mode) {
    const before = (await info(page)).temporalResetAt;
    await page.keyboard.press(key);
    await expect.poll(async () => (await info(page)).mode, { timeout: LOADING }).toBe(mode);
    const after = await info(page);
    expect(after.temporalResetAt, `${mode} : historiques temporels repris de zéro`).toBeGreaterThan(before);
    return after;
}

test('caméras extérieures : tour, spectateur au seuil, caméra fixe, retour, depuis la cabine', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { altitudeFt: 1500 });
    // (modèle de la tour chargé : œil de la vigie posé)
    await expect.poll(async () => (await info(page)).tower, { timeout: LOADING }).not.toBeNull();
    const chase = await info(page);
    expect(chase.mode).toBe('poursuite');

    // Tour : à l'œil de la vigie, regard sur l'avion, cadrage serré (champ plus étroit que la poursuite)
    const tower = await press(page, 'F2', 'tour');
    expect(distance(tower.position, [tower.tower.x, tower.tower.y, tower.tower.z])).toBeLessThan(0.01);
    expect(aimError(tower), 'regard sur l\'avion').toBeLessThan(1);
    expect(tower.fov).toBeLessThan(chase.fov);
    await waitSimSeconds(page, 3);
    const towerLater = await info(page);
    expect(distance(towerLater.position, tower.position), 'la tour ne bouge pas').toBeLessThan(0.01);
    expect(aimError(towerLater), 'elle suit l\'avion').toBeLessThan(1);

    // Spectateur au seuil : debout au sol (1,7 m), regard sur l'avion
    const seuil = await press(page, 'F2', 'seuil');
    expect(Math.abs(seuil.position[1] - seuil.ground - 1.7)).toBeLessThan(0.05);
    expect(aimError(seuil)).toBeLessThan(1);

    // Caméra fixe : posée là où était la caméra (le spectateur), reste en place pendant que l'avion avance
    const fixe = await press(page, 'F2', 'fixe');
    expect(distance(fixe.position, seuil.position)).toBeLessThan(0.5);
    await waitSimSeconds(page, 3);
    const fixeLater = await info(page);
    expect(distance(fixeLater.position, fixe.position)).toBeLessThan(0.01);
    expect(distance(fixeLater.target, fixe.target), 'l\'avion a avancé').toBeGreaterThan(50);
    expect(aimError(fixeLater)).toBeLessThan(1);

    // Maj + F2 : précédente ; puis F2 jusqu'à revenir à la poursuite (aucun autre joueur)
    await press(page, 'Shift+F2', 'seuil');
    await press(page, 'F2', 'fixe');
    const back = await press(page, 'F2', 'poursuite');
    expect(distance(back.position, back.target), 'poursuite : derrière l\'avion').toBeLessThan(100);
    expect(back.fov).toBe(chase.fov);

    // Depuis la cabine (V) : F2 ramène dehors, dans la caméra choisie, sans avancer
    await press(page, 'F2', 'tour');
    await page.keyboard.press('KeyV');
    await expect.poll(async () => (await info(page)).chaseView).toBe(false);
    await page.keyboard.press('F2');
    await expect.poll(async () => (await info(page)).chaseView).toBe(true);
    expect((await info(page)).mode).toBe('tour');
    // C : retour à la poursuite
    await page.keyboard.press('KeyC');
    await expect.poll(async () => (await info(page)).mode).toBe('poursuite');
    expect(await page.evaluate(() => window.__sim.state.loopErrors), 'aucune erreur dans la boucle d\'images').toBe(0);
    expect(errors).toEqual([]);
});

test('multijoueur : suivre un autre joueur (F2), retour à la poursuite quand il part', async ({ page }) => {
    const relay = await startRelay();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let remote = null;
    try {
        await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
        await page.goto(`/?test=1&relais=${encodeURIComponent(relay.url)}`);
        await waitStarted(page);
        await page.click('#mp-vol-libre');
        await page.click('#carte-liste button[data-carte="campagne"]');
        await page.click('#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await page.click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await page.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.click('#depart-liste button');
        await waitPhase(page, 'vol');
        // (partie créée par l'observateur : rejointe sans création, elle attendrait la réponse d'un joueur déjà là)
        await page.evaluate(() => window.esmeDebug.multiplayer.join('ESMECA', 'Observateur', true));
        await page.waitForFunction(() => window.esmeDebug.multiplayer.joined, null, { timeout: 60_000, polling: 250 });
        remote = await startRemotePlayer(page, { url: relay.url, code: 'ESMECA', id: 'suivi0001', aircraft: 'c172', name: 'Suivi' });
        await expect.poll(() => page.evaluate(() => window.esmeDebug.remotePlayers.planes.has('suivi0001')), { timeout: 60_000 }).toBe(true);
        for (const mode of ['tour', 'seuil', 'fixe']) await press(page, 'F2', mode);
        const followed = await press(page, 'F2', 'joueur:suivi0001');
        const plane = await page.evaluate(() => window.esmeDebug.remotePlayers.planes.get('suivi0001').group.position.toArray());
        expect(distance(followed.target, plane), 'appareil regardé : celui du joueur suivi').toBeLessThan(5);
        expect(distance(followed.position, followed.target), 'caméra de poursuite autour de lui').toBeLessThan(100);
        await expect(page.locator('#nom-vue')).toContainText('Suivi');
        // Il quitte la partie : retour à la poursuite de son propre avion
        await remote.stop();
        remote = null;
        await expect.poll(async () => (await info(page)).mode, { timeout: 60_000 }).toBe('poursuite');
        expect(errors).toEqual([]);
    } finally {
        await remote?.stop().catch(() => {});
        await relay.close();
    }
});

test('rejeu « Cinéma » : plans enchaînés, une coupe (historiques temporels repris de zéro) à chaque plan', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { altitudeFt: 1500 });
    await page.evaluate(() => window.__sim.setTimeScale(4));
    await simWait(page, () => window.__sim.flightTime > 60, null, { sim: 240 });
    await page.evaluate(() => window.__sim.endFlight('essai'));
    await page.waitForFunction(() => window.__sim.lastFlight !== null, null, { timeout: LOADING });
    await page.evaluate(() => window.__sim.startReplay(window.__sim.lastFlight.flight, 0));
    await waitPhase(page, 'rejeu');
    const before = await info(page);
    await page.click('#rejeu [data-cam="cinema"]');
    await expect.poll(() => page.evaluate(() => window.__sim.replay.camera)).toBe('cinema');
    // Plans relevés à chaque image pendant le rejeu : sorte de plan, coupes, remises à zéro
    await page.evaluate(() => {
        window.__plans = [];
        const sample = () => {
            if (!window.__sim.replay) return;
            const i = window.__sim.cameras.info();
            const last = window.__plans[window.__plans.length - 1];
            if (!last || last.cuts !== i.cuts) window.__plans.push({ shot: i.shot, cuts: i.cuts, reset: i.temporalResetAt });
            requestAnimationFrame(sample);
        };
        sample();
    });
    await simWait(page, () => window.__plans.length >= 3, null, { sim: 120 });
    const plans = await page.evaluate(() => window.__plans);
    console.log(`rejeu cinéma : ${plans.map((p) => p.shot).join(', ')}`);
    expect(plans[0].reset).toBeGreaterThan(before.temporalResetAt);
    for (let i = 1; i < plans.length; i++) expect(plans[i].reset, `coupe ${i} : historiques repris de zéro`).toBeGreaterThan(plans[i - 1].reset);
    expect(new Set(plans.map((p) => p.shot))).toContain('passage');
    const cinema = await info(page);
    if (cinema.shot === 'poursuite') expect(distance(cinema.position, cinema.target)).toBeLessThan(60);
    else expect(aimError(cinema), 'plan posé : regard sur l\'avion').toBeLessThan(1);
    await page.click('#rejeu-quitter');
    await waitPhase(page, 'vol');
    expect(await page.evaluate(() => window.__sim.state.loopErrors)).toBe(0);
    expect(errors).toEqual([]);
});
