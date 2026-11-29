// Sonde : maillages retenus (calque caché, voir holdUncompiled dans simulator.js) au menu principal, à l'arrivée puis
// au retour au menu (depuis le choix de l'aérodrome, et après un vol). Attendu : aucun maillage retenu plus de quelques
// images après le retour (tout a déjà été préparé par l'écran de chargement).
//   node tools/sonde-retour-menu.mjs
// Même navigateur que les mesures (tools/mesure-commun.mjs : vraie carte graphique), mode test (?test=1 : menus
// déterministes). Résultats à la console.
import { ROOT, open, serve, gamePage } from './mesure-commun.mjs';

const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    page.on('dialog', (dialog) => dialog.accept());
    await page.goto(`${server.url}?test=1`);
    await page.waitForFunction(() => window.esmeStarted === true && window.__sim?.phase === 'menu', null, { timeout: 120000 });
    // Retenus : maillages sur le seul calque 31 ; relevé toutes les 100 ms pendant `ms`
    const held = (ms) => page.evaluate((ms) => new Promise((done) => {
        const samples = [], start = performance.now();
        const count = () => {
            let n = 0;
            window.esmeDebug.scene.traverse((o) => { if ((o.layers.mask >>> 0) === 0x80000000) n++; });
            return n;
        };
        const tick = () => {
            samples.push([Math.round(performance.now() - start), count()]);
            if (performance.now() - start < ms) setTimeout(tick, 100);
            else done(samples);
        };
        tick();
    }), ms);
    const summary = (label, samples) => {
        const last = samples.findLastIndex(([, n]) => n > 0);
        console.log(label, '| pic', Math.max(...samples.map(([, n]) => n)), '| dernier retenu à', last < 0 ? '-' : `${samples[last][0]} ms`,
            '|', samples.filter((_, i) => i % 5 === 0).map(([t, n]) => `${t}:${n}`).join(' '));
    };
    summary('arrivée au menu', await held(15000));

    // Retour depuis le choix de l'aérodrome
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await page.waitForFunction(() => window.__sim.phase === 'aerodrome', null, { timeout: 120000 });
    await page.click('#aerodrome-menu');
    await page.waitForFunction(() => window.__sim.phase === 'menu', null, { timeout: 120000 });
    summary('retour depuis l\'aérodrome', await held(8000));

    // Retour après un vol
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await page.waitForFunction(() => window.__sim.phase === 'aerodrome', null, { timeout: 120000 });
    await page.click('#aerodrome-liste button');
    await page.waitForFunction(() => window.__sim.phase === 'hangar', null, { timeout: 120000 });
    await page.click('#hangar-partir');
    await page.waitForFunction(() => window.__sim.phase === 'depart', null, { timeout: 120000 });
    await page.click('#depart-liste button');
    await page.waitForFunction(() => window.__sim.phase === 'vol', null, { timeout: 120000 });
    await page.waitForTimeout(4000);
    await page.evaluate(() => document.getElementById('quitter-partie').click());
    await page.waitForFunction(() => window.__sim.phase === 'menu', null, { timeout: 120000 });
    summary('retour après un vol', await held(8000));
} finally {
    await browser.close();
    server.close();
}
