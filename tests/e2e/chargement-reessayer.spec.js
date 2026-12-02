// « Réessayer » de l'écran de chargement (audit du 30/11/2026, bug 17) : carte Mer, le téléchargement du porte-avions
// échoue (réseau coupé), le joueur clique Réessayer ; le modèle doit alors être posé sur les deux navires.
// Avant le 01/12/2026, seul le téléchargement était refait : chargement fini, navires invisibles (pont invisible sous
// l'avion).
// Depuis le 02/12/2026, chaque fichier a ses propres essais (Net.js) et chaque lot se relance seul (Loading.js) : le
// porte-avions reste coupé jusqu'à l'apparition de « Réessayer » (tous les essais automatiques épuisés), et le message
// dit quel fichier manque.
import { test, expect } from '@playwright/test';
import { waitPhase, waitStarted, LOADING } from './sim-time.js';

test('carte Mer : porte-avions affichés après un échec du téléchargement suivi de Réessayer', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    let failures = 0, blocked = true;
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'localhost') return route.abort();
        if (/\/asset\/carrier\/truman[^/]*\.glb$/.test(url.pathname) && blocked) {
            failures++;
            return route.abort('failed');
        }
        return route.continue();
    });
    await page.goto('/?test=1&carte=mer');
    await waitStarted(page);
    // Entrée en partie : l'écran de chargement signale l'échec et propose Réessayer
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="mer"]');
    await page.click('#carte-continuer');
    const retry = page.locator('#chargement-reessayer');
    await retry.waitFor({ state: 'visible', timeout: LOADING });
    // (tous les essais automatiques faits avant : 3 par fichier, 3 par lot ; le message nomme le fichier)
    expect(failures, 'essais automatiques avant Réessayer').toBeGreaterThanOrEqual(9);
    await expect(page.locator('#chargement-erreur-texte')).toContainText(/asset\/carrier\/truman[^ ]*\.glb \(3 essais\)/);
    blocked = false;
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
