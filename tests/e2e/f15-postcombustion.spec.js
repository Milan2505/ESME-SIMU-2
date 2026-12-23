// Postcombustion du F-15 en Ultra (rapports réels v640, 06/12/2026 : iPhone, 45 « sortie-nan » sur les tuyères et les
// flammes, au sol pendant la course de décollage et en vol). Course de décollage plein gaz, postcombustion allumée, en vue
// extérieure (flammes et tuyères dans le champ) : CHAQUE point de l'image balayé en lumière linéaire
// (window.__sim.anomalies.scanImage : passe de la sonde, avant la passe finale), aucun NaN ni infini.
// Chromium : Ultra. webkit-iphone (profil iPhone 13) : Ultra demandé, Moyen appliqué (Settings.js, maxPreset : Haut jusqu'à
// US-184, Moyen depuis la décision de Milan du 23/12/2026), même balayage.
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitStarted, simWait, waitSimSeconds } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';

test('F-15 en Ultra, postcombustion allumée : aucun point NaN ni infini dans l\'image', async ({ page, context }, testInfo) => {
    const iphone = testInfo.project.name === 'webkit-iphone';
    if (iphone) await context.addInitScript(iphoneInit);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Aucun réseau : tout vient du serveur local (WebKit fait aussi passer ici les adresses blob: des textures des GLB :
    // laissées passer, comme dans iphone.spec.js)
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    await page.goto('/?test=1&qualite=ultra');
    await waitStarted(page);
    // (iPhone : Ultra demandé, Moyen appliqué)
    expect(await page.evaluate(() => window.__sim.preset)).toBe(iphone ? 'moyen' : 'ultra');
    // (clics par le DOM : sur l'écran tactile émulé de l'iPhone, un vrai toucher dépend de la mise en page, voir iphone.spec.js)
    const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="ville"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    // (départ en piste : réacteurs au ralenti, prêts)
    await page.evaluate(() => [...document.querySelectorAll('#depart-liste button')].find((b) => /Piste/.test(b.textContent)).click());
    await waitPhase(page, 'vol');
    // Vue extérieure, derrière l'avion : tuyères et flammes dans le champ
    await page.evaluate(() => { if (!window.esmeDebug.chaseView()) window.esmeDebug.toggleView(); });
    await page.evaluate(() => window.__sim.setThrottle(1));
    await simWait(page, () => window.esmeDebug.jetSystems.afterburner > 0.9, null, { sim: 30 });
    const report = [];
    for (let i = 0; i < 12; i++) {
        const scan = await page.evaluate(() => window.__sim.anomalies.scanImage());
        report.push({ ...scan, ab: await page.evaluate(() => window.esmeDebug.jetSystems.afterburner) });
        await waitSimSeconds(page, 0.5);
    }
    console.log(`F-15 postcombustion (${iphone ? 'iPhone, Moyen' : 'Ultra'}) : ${report.map((r) => `NaN ${r.nan}, infini ${r.inf}, crête ${r.peak.toFixed(1)}`).join(' ; ')}`);
    for (const r of report) {
        expect(r.ab, 'postcombustion allumée').toBeGreaterThan(0.9);
        expect(r.nan, `NaN ${JSON.stringify(r.where ?? [])}`).toBe(0);
        expect(r.inf, `infini ${JSON.stringify(r.where ?? [])}`).toBe(0);
        expect(r.width * r.height, 'image entière balayée').toBeGreaterThan(100_000);
    }
    // (dernières images de la sonde relues d'abord : vignette lue par groupes de 32, US-157)
    await page.evaluate(() => window.__sim.anomalies.probeFlush());
    const output = await page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'sortie-nan'));
    expect(output.map((e) => e.type)).toEqual([]);
    expect(errors).toEqual([]);
});
