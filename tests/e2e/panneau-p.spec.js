// Panneau P (fluidité, journal, anomalies) : « le journal ouvert, on ne peut plus le refermer » (Milan, 07/12/2026, v650).
// Ouvert à la souris (clic sur le voyant des anomalies) ou par la touche P, il doit se refermer à la souris (bouton ×),
// par Échap et par la touche P, y compris juste après un clic sur « Copier le journal » (focus sur ce bouton).
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';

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
