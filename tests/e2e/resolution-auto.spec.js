// Résolution automatique dans le vrai simulateur (rapports « resolution-rafale » v590 à v653, 05 au 10/12/2026), sur un
// écran à haute densité (2 points par pixel CSS : rapport de pixels de 1,5 au plus, 5 crans de 0,1 jusqu'au plancher de
// 1 ; les autres tests tournent à 1 point par pixel, où la résolution automatique n'a aucun cran).
// 1. Menu principal (dessiné à 30 i/s au plus, MENU_FPS) avec 60 i/s visées (« Moyen ») : la résolution ne baisse pas
//    tant que le menu tient son plafond, aucune rafale. Avant : un cran de moins toutes les 5 s, plancher et anomalie
//    en 25 s, sur tout appareil.
// 2. En vol : la touche P (panneau de fluidité, réglage sans effet sur le rendu) ne remet pas la résolution automatique à
//    son plafond ; un réglage de qualité l'y remet, comme avant.
// Le détecteur « resolution-rafale » lui-même n'est pas changé (js/AnomalyMonitor.js ; tests/anomalies.test.js).
import { test, expect } from '@playwright/test';
import { waitPhase, waitSimSeconds, LOADING } from './sim-time.js';
import { startFlight, describeEntries } from './anomalies-commun.js';

test.use({ viewport: { width: 1024, height: 576 }, deviceScaleFactor: 2 });

const MENU_FPS = 30;   // (js/sim/Warmup.js)
const LOW_FPS = 0.7;   // (js/Graphics.js : baisse sous 70 % des i/s visées, pendant 4 s jugées de suite sur ordinateur)

// Relevé dans la page : chaque changement du rapport de pixels (rappel de Graphics, celui du diagnostic gardé), avec
// l'instant (s depuis l'ouverture de la page, comme le « t » des anomalies), les i/s des 4 dernières secondes jugées par
// la résolution automatique (Graphics.onSecond : mêmes secondes que celles qu'elle compte) et la phase du jeu
async function watchResolution(page) {
    await page.evaluate(() => {
        const g = window.esmeDebug.graphics;
        const log = window.__resolution = { changes: [], seconds: [] };
        const onSecond = g.onSecond, onPixelRatio = g.onPixelRatio;
        g.onSecond = (fps, atFloor) => { log.seconds.push(Math.round(fps * 10) / 10); onSecond?.(fps, atFloor); };
        g.onPixelRatio = (ratio, ...rest) => {
            const round = (x) => Math.round(x * 10) / 10;
            log.changes.push({ t: round(performance.now() / 1000), de: round(g.renderer.getPixelRatio()), a: round(ratio), ifs: log.seconds.slice(-4), phase: window.__sim.phase });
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
    // Une baisse au menu n'est fondée que si les 4 dernières secondes jugées (celles relevées, si le relevé en a moins)
    // sont toutes sous 70 % du plafond d'images du menu (21 i/s). Une seule seconde à 21 i/s ou plus parmi elles (menu
    // qui tient son plafond, banc qui oscille entre 21 et 42 i/s) : la baisse vient des 60 i/s visées, le test échoue
    const unfounded = changes.filter((c) => c.a < c.de && !c.ifs.every((fps) => fps < LOW_FPS * MENU_FPS));
    expect.soft(unfounded, 'baisses de résolution alors que le menu tenait son plafond').toEqual([]);
    // Banc qui ne tient pas le menu (SwiftShader, poste chargé : 4 s de suite sous 21 i/s, changements tous fondés) : la
    // résolution suit les i/s du banc, avec ou sans le correctif (sous 21 i/s, on est aussi sous 70 % de 60) ; ce test ne
    // peut alors rien départager et le dit (annotation). La rafale n'est pas jugée non plus : sur un banc aussi lent, la
    // descente jusqu'au plancher en est une, voulue (tests/resolution-auto.test.js, « appareil lent en vol »). Ce qui
    // protège alors le correctif : tests/resolution-auto.test.js, « menu principal plafonné à 30 i/s » (vraie
    // adaptResolution, horloge simulée : aucune baisse à 30 i/s, ordinateur et iPhone / iPad), « vraie lenteur » et le
    // branchement de simulator.js (plafond du moment transmis)
    if (changes.length && !unfounded.length) {
        test.info().annotations.push({ type: 'banc lent', description: `${changes.length} changement(s) de résolution fondé(s) au menu (4 s de suite sous ${LOW_FPS * MENU_FPS} i/s) : correctif du menu non départagé ici, voir tests/resolution-auto.test.js` });
        return;
    }
    expect(found, describeEntries(found)).toEqual([]);
});

test('en vol : la touche P ne remet pas la résolution automatique au plafond ; un réglage de qualité si', async ({ page }) => {
    await startFlight(page);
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
    const errors = await page.evaluate(() => window.__sim.errors.length);
    expect(errors, 'erreurs de la boucle').toBe(0);
});
