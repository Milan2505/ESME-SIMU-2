// Perte du contexte WebGL (iPhone / iPad : mémoire ; ailleurs : pilote, processus graphique) : simulée par l'extension
// WEBGL_lose_context (loseContext puis restoreContext). Attendu : bandeau affiché à la perte, perte et retour notés au
// journal (Journal.js) et dans window.__sim.contextEvents, aucune erreur de page ; au retour, les textures dessinées une
// seule fois (CanvasMemory : tableau de bord, sol, livrées) étant revenues vides, rechargement propre demandé
// (recoverFromFreeze : noté au journal, raison gardée pour la page suivante ; en mode test, pas de rechargement réel :
// il est fait ici par le test) ; page rechargée : message « Affichage 3D relancé », fermé par OK, bandeau d'origine rendu.
import { test, expect } from '@playwright/test';
import { waitStarted, waitSimSeconds } from './sim-time.js';

test('perte puis retour du contexte WebGL : bandeau, journal, rechargement propre', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1');
    await waitStarted(page);
    await waitSimSeconds(page, 1);

    // Perte : bandeau, journal, événement
    await page.evaluate(() => { window.__lose = window.esmeDebug.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lose.loseContext(); });
    await expect(page.locator('#contexte-perdu')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__sim.contextEvents.map((e) => e.type))).toEqual(['perdu']);
    expect(await page.evaluate(() => window.__sim.journal.current.contexte.pertes)).toBe(1);
    // Mémoire de l'instant toujours lisible, sans carte graphique (rien de compté)
    expect(await page.evaluate(() => window.__sim.memory().textures)).toBe(0);

    // Retour : textures dessinées une fois revenues vides -> rechargement demandé (journal, raison gardée)
    await page.evaluate(() => window.__lose.restoreContext());
    await expect(page.locator('#contexte-perdu')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__sim.contextEvents.map((e) => e.type))).toEqual(['perdu', 'rendu']);
    const events = await page.evaluate(() => window.__sim.journal.current.evenements.map((e) => e.type));
    expect(events).toEqual(['contexte-perdu', 'contexte-rendu', 'rechargement']);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('esme-freeze-precedent')).raison)).toMatch(/contexte/);
    // Le jeu tourne toujours (temps simulé qui avance, images dessinées), sans erreur
    await waitSimSeconds(page, 1);
    expect(errors).toEqual([]);

    // Page rechargée (ce que fait recoverFromFreeze hors mode test) : message, fermé par OK, bandeau d'origine rendu
    await page.reload();
    await waitStarted(page);
    const panel = page.locator('#contexte-perdu');
    await expect(panel).toBeVisible();
    await expect(panel.locator('strong')).toHaveText('Affichage 3D relancé');
    await page.evaluate(() => document.getElementById('contexte-perdu-recharger').click());
    await expect(panel).toBeHidden();
    await expect(panel.locator('strong')).toHaveText('Affichage 3D interrompu par la carte graphique');
    await expect(panel.locator('button')).toHaveText('Recharger');
    expect(errors).toEqual([]);
});
