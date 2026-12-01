// « Réessayer » de l'écran de chargement (audit du 30/11/2026, bug 17) : carte Mer, le premier téléchargement du
// porte-avions échoue (réseau coupé), le joueur clique Réessayer ; le modèle doit alors être posé sur les deux navires.
// Avant le 01/12/2026, seul le téléchargement était refait : chargement fini, navires invisibles (pont invisible sous
// l'avion).
import { test, expect } from '@playwright/test';
import { waitPhase, waitStarted, LOADING } from './sim-time.js';

test('carte Mer : porte-avions affichés après un échec du téléchargement suivi de Réessayer', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    let failures = 0;
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'localhost') return route.abort();
        if (/\/asset\/carrier\/truman[^/]*\.glb$/.test(url.pathname) && failures === 0) {
            failures++;
            return route.abort('failed');
        }
        return route.continue();
    });
    await page.goto('/?test=1&carte=mer');
    await waitStarted(page);
    expect(failures, 'premier téléchargement coupé').toBe(1);
    // Entrée en partie : l'écran de chargement signale l'échec et propose Réessayer
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="mer"]');
    await page.click('#carte-continuer');
    const retry = page.locator('#chargement-reessayer');
    await retry.waitFor({ state: 'visible', timeout: LOADING });
    await retry.click();
    await waitPhase(page, 'aerodrome');
    // Chaque navire porte une copie du modèle (maillages du GLB) et ses navettes de catapulte
    const meshes = await page.evaluate(() => window.esmeDebug.airport.list.map((carrier) => {
        let count = 0;
        carrier.group.children[0].traverse((child) => { if (child.isMesh) count++; });   // (groupe du modèle, voir Carrier.build)
        return { count, shuttles: carrier._shuttles.filter((s) => s.group).length };
    }));
    expect(meshes).toHaveLength(2);
    for (const ship of meshes) {
        expect(ship.count, 'maillages du navire').toBeGreaterThan(0);
        expect(ship.shuttles, 'navettes des catapultes').toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
});
