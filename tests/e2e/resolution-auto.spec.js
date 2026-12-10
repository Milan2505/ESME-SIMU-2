// Résolution automatique et anomalie « resolution-rafale » dans le vrai simulateur (rapports v590 à v653, 05 au
// 10/12/2026), sur un écran à haute densité (2 points par pixel CSS : rapport de pixels de 1,5 au plus, 5 crans de 0,1
// jusqu'au plancher de 1 ; les autres tests tournent à 1 point par pixel, où la résolution automatique n'a aucun cran).
// 1. Menu principal (dessiné à 30 i/s au plus, MENU_FPS) avec 60 i/s visées (« Moyen ») : la résolution ne baisse pas
//    tant que le menu tient son plafond, aucune rafale. Avant : un cran de moins toutes les 5 s, plancher et anomalie
//    en 25 s, sur tout appareil.
// 2. En vol : la touche P (panneau de fluidité, réglage sans effet sur le rendu) ne remet pas la résolution automatique à
//    son plafond ; un préréglage choisi par le joueur n'est pas compté par le diagnostic, un préréglage changé par le jeu
//    l'est toujours.
import { test, expect } from '@playwright/test';
import { waitPhase, waitSimSeconds, LOADING } from './sim-time.js';
import { startFlight, describeEntries } from './anomalies-commun.js';

test.use({ viewport: { width: 1024, height: 576 }, deviceScaleFactor: 2 });

const MENU_FPS = 30;   // (js/sim/Warmup.js)
const LOW_FPS = 0.7;   // (js/Graphics.js : baisse sous 70 % des i/s visées)

// Relevé dans la page : chaque changement du rapport de pixels (rappel de Graphics, celui du diagnostic gardé), avec
// l'instant (s depuis l'ouverture de la page, comme le « t » des anomalies), les i/s de la dernière seconde jugée par la
// résolution automatique et la phase du jeu
async function watchResolution(page) {
    await page.evaluate(() => {
        const g = window.esmeDebug.graphics;
        const log = window.__resolution = { changes: [], seconds: [] };
        const onSecond = g.onSecond, onPixelRatio = g.onPixelRatio;
        g.onSecond = (fps, atFloor) => { log.seconds.push(Math.round(fps * 10) / 10); onSecond?.(fps, atFloor); };
        g.onPixelRatio = (ratio, ...rest) => {
            const round = (x) => Math.round(x * 10) / 10;
            log.changes.push({ t: round(performance.now() / 1000), de: round(g.renderer.getPixelRatio()), a: round(ratio), ifs: log.seconds.at(-1) ?? null, phase: window.__sim.phase });
            onPixelRatio?.(ratio, ...rest);
        };
    });
}
const rafales = (page) => page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'resolution-rafale'));
const pixelRatio = (page) => page.evaluate(() => window.esmeDebug.graphics.renderer.getPixelRatio());

test('menu principal à 30 i/s au plus, 60 i/s visées : la résolution automatique ne baisse pas, aucune rafale', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&qualite=moyen');
    // (relevé posé dès la fin du démarrage : le menu est déjà dessiné sous l'écran de chargement de la première visite)
    await page.waitForFunction(() => window.esmeStarted === true && Boolean(window.esmeDebug?.graphics?.onPixelRatio), null, { timeout: LOADING, polling: 100 });
    await watchResolution(page);
    const start = await page.evaluate(() => ({ ratio: window.esmeDebug.graphics.renderer.getPixelRatio(), max: window.esmeDebug.graphics._autoMaxRatio(),
        cible: window.esmeDebug.graphics.targetFps, auto: window.esmeDebug.graphics.autoResolution }));
    expect(start, 'écran à haute densité, résolution automatique, 60 i/s visées').toEqual({ ratio: 1.5, max: 1.5, cible: 60, auto: true });
    await waitPhase(page, 'menu');
    await waitSimSeconds(page, 32);
    const { changes, seconds } = await page.evaluate(() => window.__resolution);
    const sorted = seconds.slice().sort((a, b) => a - b);
    const found = await rafales(page);
    console.log(`menu : rapport de pixels ${await pixelRatio(page)}, changements ${JSON.stringify(changes)}, i/s jugés : médiane ${sorted[sorted.length >> 1]}, min ${sorted[0]}, ${seconds.length} s ; rafales : ${JSON.stringify(found.map((e) => ({ t: e.t, ...e.valeurs })))}`);
    // Une baisse au menu n'est fondée que sous 70 % de son plafond d'images (21 i/s : banc trop lent pour tenir le menu)
    const unfounded = changes.filter((c) => c.a < c.de && !(c.ifs < LOW_FPS * MENU_FPS));
    expect.soft(unfounded, 'baisses de résolution alors que le menu tenait son plafond').toEqual([]);
    // Banc trop lent pour tenir le menu à son plafond (changements tous fondés) : la résolution suit ses i/s, ses
    // va-et-vient sont ceux du banc ; noté, la rafale n'est pas jugée
    if (changes.length && !unfounded.length) {
        test.info().annotations.push({ type: 'banc lent', description: `${changes.length} changement(s) de résolution fondé(s) au menu (sous ${LOW_FPS * MENU_FPS} i/s), rafale non jugée` });
        return;
    }
    expect(found, describeEntries(found)).toEqual([]);
});

test('en vol : touche P sans effet sur la résolution ; préréglage du joueur non compté, préréglage du jeu compté', async ({ page }) => {
    await startFlight(page);
    await watchResolution(page);
    // Résolution descendue de 4 crans (comme par la résolution automatique), puis touche P : panneau de fluidité montré,
    // résolution inchangée. Lu dans la même tâche de la page : la résolution automatique n'a pas le temps d'agir
    const key = await page.evaluate(() => {
        const g = window.esmeDebug.graphics;
        g.setPixelRatio(1.1);
        const before = g.renderer.getPixelRatio();
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP' }));
        return { before, after: g.renderer.getPixelRatio(), panel: window.__sim.settings.values.perf };
    });
    expect.soft(key, 'touche P : panneau montré, rapport de pixels gardé').toEqual({ before: 1.1, after: 1.1, panel: true });
    // Réglage de qualité changé par le joueur (anticrénelage) : la résolution automatique repart de son plafond, comme avant
    const quality = await page.evaluate(() => {
        const g = window.esmeDebug.graphics;
        g.setPixelRatio(1.1);
        const select = document.querySelector('#reglages-liste select[name="antialias"]');
        select.value = '2';
        select.dispatchEvent(new Event('change'));
        return { after: g.renderer.getPixelRatio(), antialias: window.__sim.settings.values.antialias };
    });
    expect.soft(quality, 'réglage de qualité : résolution repartie du plafond').toEqual({ after: 1.5, antialias: 2 });
    await waitSimSeconds(page, 2);
    // Le joueur essaie 6 préréglages de suite dans Paramètres : son choix, pas une anomalie
    for (const preset of ['tresbas', 'bas', 'tresbas', 'bas', 'tresbas', 'bas']) {
        await page.evaluate((name) => {
            const select = document.querySelector('#reglages-liste select[name="preset"]');
            select.value = JSON.stringify(name);
            select.dispatchEvent(new Event('change'));
        }, preset);
        await waitSimSeconds(page, 1);
    }
    expect(await page.evaluate(() => ({ preset: window.__sim.settings.preset, auto: window.__sim.settings.auto }))).toEqual({ preset: 'bas', auto: false });
    let found = await rafales(page);
    expect.soft(found, `préréglages choisis par le joueur : ${describeEntries(found)}`).toEqual([]);
    // Le jeu qui changerait lui-même de préréglage 5 fois en quelques secondes : rafale relevée
    for (const preset of ['tresbas', 'bas', 'tresbas', 'bas', 'tresbas']) {
        await page.evaluate((name) => window.__sim.settings.applyPreset(name, { auto: true }), preset);
        await waitSimSeconds(page, 1);
    }
    found = await rafales(page);
    expect(found.length, 'préréglage changé 5 fois par le jeu : rafale').toBe(1);
    expect(found[0].valeurs.dernier).toBe('preset');
    const errors = await page.evaluate(() => window.__sim.errors.length);
    expect(errors, 'erreurs de la boucle').toBe(0);
});
