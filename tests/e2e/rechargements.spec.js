// Rechargements automatiques (contexte WebGL perdu, affichage bloqué) : au plus 3 en quelques minutes, puis un message
// avec le choix du joueur (audit du 01/12/2026 : rechargements sans fin). Mode test : rechargement compté, jamais fait.
import { test, expect } from '@playwright/test';
import { waitStarted } from './sim-time.js';

test('quatrième rechargement automatique en quelques minutes : message, plus de rechargement seul', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1');
    await waitStarted(page);
    const message = page.locator('#rechargement-limite');
    for (let i = 1; i <= 3; i++) {
        await page.evaluate(() => window.__sim.recoverFromFreeze('essai'));
        await expect(message, `rechargement ${i} : permis`).toHaveCount(0);
    }
    await page.evaluate(() => window.__sim.recoverFromFreeze('essai'));
    await expect(message).toBeVisible();
    await expect(message.getByRole('button')).toHaveCount(2);
    await expect(message).toContainText('ne redémarre plus tout seul');
    expect(errors).toEqual([]);
});
