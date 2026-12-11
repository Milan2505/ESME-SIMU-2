// Panneau P (fluidité, journal, anomalies) : « le journal ouvert, on ne peut plus le refermer » (Milan, 07/12/2026, v650).
// Ouvert à la souris (clic sur le voyant des anomalies) ou par la touche P, il doit se refermer à la souris (bouton ×),
// par Échap et par la touche P, y compris juste après un clic sur « Copier le journal » (focus sur ce bouton).
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { waitPhase, waitStarted } from './sim-time.js';

test('panneau P : ouvert au voyant ou par P, refermé par le bouton ×, par Échap et par P, même après « Copier le journal »', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page);
    const panel = page.locator('#perf');
    const close = async (how) => {
        await page.click('#perf-copier');
        await expect(page.locator('#perf-copier')).toHaveText('Journal copié ✓');
        if (how === 'bouton') await page.click('#perf-fermer');
        else await page.keyboard.press(how);
        await expect(panel, `refermé par ${how}`).toBeHidden();
        expect(await page.evaluate(() => window.__sim.settings.values.perf)).toBe(false);
    };
    // Ouvert par la touche P, refermé par P
    await page.keyboard.press('KeyP');
    await expect(panel).toBeVisible();
    await close('KeyP');
    // Ouvert à la souris (voyant des anomalies), refermé à la souris
    await page.evaluate(() => window.__sim.anomalies.provoke('erreur', 1)).catch(() => {});
    await expect(page.locator('#anomalies-voyant')).toBeVisible({ timeout: 60_000 });
    await page.click('#anomalies-voyant');
    await expect(panel).toBeVisible();
    await expect(page.locator('#perf-fermer')).toBeVisible();
    await close('bouton');
    // … et par Échap
    await page.click('#anomalies-voyant');
    await expect(panel).toBeVisible();
    await close('Escape');
    expect(errors.filter((m) => !/erreur provoquée/.test(m))).toEqual([]);
});

// « mon panneau n'apparaît pas pour afficher le journal, et quand je l'ouvre je ne peux pas le refermer » (Milan,
// 11/12/2026, v725) : au menu principal, le clic sur le voyant ne montrait rien (panneau caché à l'accueil) ; aux écrans
// cartes, aérodrome et hangar, Échap ne le refermait pas ; partout, le × sautait de 73 px vers la droite moins d'une
// seconde après l'ouverture (panneau élargi par la liste des anomalies) : le clic visé tombait à côté
test('panneau P : visible au menu principal, refermé par Échap à chaque écran, bouton × immobile', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1');
    await waitStarted(page);
    const panel = page.locator('#perf');
    await page.evaluate(() => window.__sim.anomalies.provoke('erreur', 1)).catch(() => {});
    await expect(page.locator('#anomalies-voyant')).toBeVisible({ timeout: 60_000 });
    const fermer = () => page.evaluate(() => { const r = document.getElementById('perf-fermer').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y)]; });
    // Menu principal : ouvert au voyant, visible au-dessus du menu, × immobile, refermé par le ×
    await page.click('#anomalies-voyant');
    await expect(panel, 'visible au menu principal').toBeVisible();
    const first = await fermer();
    await page.waitForTimeout(1500);
    expect(await fermer(), 'bouton × immobile').toEqual(first);
    await page.click('#perf-fermer');
    await expect(panel).toBeHidden();
    // … par la touche P aussi, refermé par Échap
    await page.keyboard.press('KeyP');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel, 'refermé par Échap au menu principal').toBeHidden();
    // Écrans cartes, aérodrome, hangar : refermé par Échap
    const escape = async (screen) => {
        await page.click('#anomalies-voyant');
        await expect(panel).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(panel, `refermé par Échap (${screen})`).toBeHidden();
    };
    await page.click('#mp-vol-libre');
    await escape('cartes');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await escape('aérodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await escape('hangar');
    expect(await page.evaluate(() => window.__sim.settings.values.perf)).toBe(false);
});
