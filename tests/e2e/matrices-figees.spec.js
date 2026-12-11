// Aucun objet figé déplacé (lot 6 de l'optimisation, js/StaticMatrices.js) : la racine de la scène et les conteneurs
// fixes (relief, Ville, routes, décor réaliste, décor des CSV) ne sont plus recalculés à chaque image. En mode test, le
// garde-fou compare un passage sur 120 à une mise à jour complète (matrix et matrixWorld de chaque objet, au bit près) :
// ici, sur les 4 cartes, en vol (dalles du relief, décor et routes qui changent avec la position), de nuit (lumières du
// paysage, ciel daté), en cabine puis dehors (pièces cachées de l'avion), il ne doit rien relever.
// Test Node du mécanisme : tests/matrices-figees.test.js.
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { simWait, waitSimSeconds } from './sim-time.js';

const guard = (page) => page.evaluate(() => {
    const g = window.__sim.matrixGuard;
    return { checks: g.checks, objects: g.objects, errors: g.errors.slice() };
});

for (const map of ['campagne', 'ville', 'mer', 'provence']) {
    test(`aucun objet figé déplacé · ${map}`, async ({ page }) => {
        const errors = [], guardLogs = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => { if (message.type() === 'error' && /Garde-fou des matrices/.test(message.text())) guardLogs.push(message.text()); });
        await startFlight(page, { map, altitudeFt: 1500 });
        const start = (await guard(page)).checks;
        expect(start, 'garde-fou actif dès le menu').toBeGreaterThan(0);
        // Vol : dalles construites et montrées, décor et routes répartis autour de la caméra
        await waitSimSeconds(page, 20);
        // Nuit : lumières du paysage, ciel daté (voûte tournée à la main)
        await page.evaluate(() => window.__sim.setWeather('nuit'));
        await waitSimSeconds(page, 5);
        // Cabine puis dehors : pièces de l'avion cachées puis remontrées
        await page.keyboard.press('KeyV');
        await waitSimSeconds(page, 3);
        await page.keyboard.press('KeyV');
        await waitSimSeconds(page, 3);
        await simWait(page, (n) => window.__sim.matrixGuard.checks >= n, start + 5, { sim: 120 });
        const { objects, errors: found } = await guard(page);
        expect(objects, 'objets comparés au dernier passage').toBeGreaterThan(100);
        expect(found, 'objets loin d\'une mise à jour complète').toEqual([]);
        expect(guardLogs).toEqual([]);
        expect(errors).toEqual([]);
    });
}
