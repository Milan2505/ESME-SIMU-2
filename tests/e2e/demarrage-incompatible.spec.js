// Navigateur incompatible (11/12/2026) : WebGL 2 refusé (accélération matérielle coupée, carte graphique sur liste
// noire, iOS 14) ou navigateur trop ancien (structuredClone absent). Attendu : message « Navigateur incompatible », sans
// le « site mis à jour » du démarrage raté ordinaire ni ses 3 rechargements automatiques (compteur « esme-relance »
// vide). Script de démarrage d'index.html joué hors navigateur : tests/demarrage-incompatible.test.js.
import { test, expect } from '@playwright/test';

// (délai de la relance du démarrage raté ordinaire, index.html : 4 s ; attendu ici un peu plus)
const RELOAD_DELAY = 6000;

async function open(page, init) {
    await page.addInitScript(init);
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    let loads = 0;
    page.on('load', () => loads++);
    await page.goto('/?test=1');
    const box = page.locator('#demarrage-rate');
    await expect(box).toBeVisible();
    await expect(box).toHaveAttribute('data-incompatible', '1');
    await expect(box.locator('strong')).toHaveText('Navigateur incompatible');
    await expect(box.locator('button')).toHaveText('Réessayer');
    await page.waitForTimeout(RELOAD_DELAY);
    expect(loads, 'aucun rechargement automatique').toBe(1);
    expect(await page.evaluate(() => sessionStorage.getItem('esme-relance'))).toBeNull();
    return box;
}

test('WebGL 2 refusé : « Navigateur incompatible », raison donnée, aucun rechargement', async ({ page }) => {
    const box = await open(page, () => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
            return type === 'webgl2' ? null : original.call(this, type, ...rest);
        };
    });
    await expect(box.locator('small')).toContainText('WebGL 2 indisponible');
});

test('navigateur trop ancien (structuredClone absent) : « Navigateur incompatible » dès le chargement, aucun rechargement', async ({ page }) => {
    const box = await open(page, () => { delete window.structuredClone; });
    await expect(box.locator('small')).toContainText('trop ancien');
});
