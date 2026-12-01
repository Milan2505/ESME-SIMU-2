// Leçon lancée pendant que le dernier appareil de la session précédente (F-15) se charge encore : elle se fait sur le
// Cessna (audit du 01/12/2026 : avant, le F-15 prêt prenait la place du Cessna et la leçon se déroulait en F-15).
// Le téléchargement du F-15 est retenu jusqu'au clic sur la leçon : la course arrive à chaque fois.
import { test, expect } from '@playwright/test';
import { waitStarted, LOADING } from './sim-time.js';

test('initiation choisie pendant le chargement du F-15 : leçon sur le Cessna', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let release;
    const held = new Promise((done) => { release = done; });
    await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'localhost') return route.abort();
        if (/\/asset\/f15\//.test(url.pathname)) await held;   // (F-15 retenu)
        return route.continue();
    });
    await page.addInitScript(() => { try { localStorage.setItem('avion', 'f15'); } catch { /* */ } });
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="1"]');
    release();
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    // Le F-15 a fini de charger pendant ce temps : la leçon reste sur le Cessna
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => window.__sim.aircraftType)).toBe('c172');
    expect(errors).toEqual([]);
});
