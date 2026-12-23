// US-175 (critères relus par Milan le 20/12/2026) : choix « Auto (recommandé) » en tête de Paramètres > Qualité, ligne
// « Auto : Bas » quand Auto est actif, coupé par un choix du joueur et repris dans la liste, qualité en clair au journal ;
// téléphone à Auto éteint (sauvegarde d'avant la version 6) : Auto remis une fois avec un message au « vous ».
// Projets : chromium (ordinateur : sauvegarde gardée, aucun message) et webkit-iphone (iPhone 13 : passage unique).
// Mode test (?test=1) : préréglage Bas, réglages jamais écrits (Settings persist faux dès la construction : la sauvegarde
// posée par le test n'est jamais réécrite, vérifié à la fin). Capture du menu : ESME_CAPTURES=<dossier> (hors du dépôt).
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { iphoneInit } from './webkit-iphone.js';
import { journey } from './parcours-commun.js';

const ORDER = ['"auto"', '"tresbas"', '"bas"', '"moyen"', '"haut"', '"ultra"', '"perso"'];
// Sauvegarde d'avant la version 6 : réglages personnalisés choisis par le joueur (Auto éteint)
const OLD_SAVE = { version: 5, preset: 'perso', auto: false, values: { fps: 30, resolution: 'auto', antialias: 0, taa: false, shadows: 1024, clouds: 0.5,
    cloudLayer: false, terrain: 128, visibility: 3000, decor: 0.25, decorStyle: 'realiste', bloom: false, sky: 'leger', lighting: 'leger', cloudRender: 'leger' } };

async function capture(page, name) {
    const dir = process.env.ESME_CAPTURES;
    if (!dir) return;
    mkdirSync(dir, { recursive: true });
    await page.locator('#reglages-dialog').screenshot({ path: join(dir, name) });
}

test('US-175 : Paramètres > Qualité, « Auto (recommandé) » en tête, « Auto : Bas », coupé par un choix et repris ; journal en clair', async ({ page, context }, testInfo) => {
    const phone = testInfo.project.name === 'webkit-iphone';
    if (phone) await context.addInitScript(iphoneInit);
    // Sauvegarde d'avant la version 6, Auto éteint : téléphone → Auto remis une fois ; ordinateur → gardée
    await context.addInitScript((saved) => { localStorage.setItem('esme-fs-reglages', saved); }, JSON.stringify(OLD_SAVE));
    const j = journey(page, { touch: phone });
    const { sim, click, noErrors } = j;
    await j.open('&carte=campagne');
    const notice = page.locator('#mp-qualite-auto');
    if (phone) {
        await expect(notice, 'message du passage en Auto').toBeVisible();
        await expect(notice).toContainText('Personnalisé');
        await expect(notice).toContainText('Paramètres > Qualité');
        expect(await notice.textContent()).toMatch(/\b(vous|votre|vos)\b/);
    } else {
        await expect(notice, 'ordinateur : aucun message').toHaveCount(0);
    }
    await click('#mp-parametres');
    await expect(page.locator('#reglages-dialog')).toBeVisible();
    const select = page.locator('#reglages-dialog select[name="preset"]');
    const values = await select.locator('option').evaluateAll((options) => options.map((o) => o.value));
    expect(values, 'Auto en tête, puis Très bas à Ultra, puis Personnalisé').toEqual(ORDER);
    const first = select.locator('option').first();
    if (phone) {
        // Auto remis : la ligne montre le préréglage choisi par le jeu
        await expect(select).toHaveValue('"auto"');
        await expect(first).toHaveText('Auto : Bas');
        expect(await sim(() => window.__sim.settings.qualityText())).toBe('auto (bas)');
        await capture(page, `apres-${testInfo.project.name}-auto.png`);
        // « Personnalisé » : réglages d'avant repris (ombres basses), Auto coupé
        await select.selectOption('"perso"');
        expect(await sim(() => [window.__sim.settings.auto, window.__sim.settings.values.shadows])).toEqual([false, 1024]);
        await expect(first).toHaveText('Auto (recommandé)');
    } else {
        // Ordinateur : choix du joueur gardé, Auto éteint (le mode test pose Bas sans toucher à Auto), Auto proposé en tête
        await expect(select).toHaveValue('"bas"');
        await expect(first).toHaveText('Auto (recommandé)');
        expect(await sim(() => window.__sim.settings.qualityText())).toBe('choisie (bas)');
        // « Personnalisé » : réglages personnalisés de la sauvegarde repris
        await select.selectOption('"perso"');
        expect(await sim(() => [window.__sim.settings.auto, window.__sim.settings.values.shadows, window.__sim.settings.qualityText()]))
            .toEqual([false, 1024, 'choisie (personnalisé)']);
        await capture(page, `apres-${testInfo.project.name}-choisie.png`);
    }
    if (phone) {
        // iPhone plafonné à Moyen (US-184, décision de Milan du 23/12/2026) : Haut et Ultra montrés avec la mention, Haut choisi
        // donne Moyen, avec un mot au « vous » sous la liste
        await expect(select.locator('option[value=\'"haut"\']')).toHaveText('Haut (limité à Moyen sur votre téléphone)');
        await expect(select.locator('option[value=\'"ultra"\']')).toHaveText('Ultra (limité à Moyen sur votre téléphone)');
        await select.selectOption('"haut"');
        expect(await sim(() => [window.__sim.settings.auto, window.__sim.settings.preset, window.__sim.settings.values.shadows])).toEqual([false, 'moyen', 1024]);
        await expect(select).toHaveValue('"moyen"');
        await expect(page.locator('#reglages-dialog .reglage-avis')).toContainText('limité à Moyen sur votre téléphone');
        await capture(page, `apres-${testInfo.project.name}-haut-limite.png`);
    }
    // Préréglage choisi : Auto coupé
    await select.selectOption('"moyen"');
    expect(await sim(() => [window.__sim.settings.auto, window.__sim.settings.preset])).toEqual([false, 'moyen']);
    await expect(first).toHaveText('Auto (recommandé)');
    // Auto repris dans la liste : préréglage de l'appareil, montré sur la ligne
    await select.selectOption('"auto"');
    const [auto, preset, label] = await sim(() => [window.__sim.settings.auto, window.__sim.settings.preset, window.__sim.settings.autoLabel()]);
    expect(auto).toBe(true);
    if (phone) expect(preset, 'téléphone : Bas').toBe('bas');
    await expect(first).toHaveText(label);
    expect(label).toMatch(/^Auto : (Très bas|Bas|Moyen|Haut|Ultra)$/);
    await expect(select).toHaveValue('"auto"');
    if (!phone) await capture(page, `apres-${testInfo.project.name}-auto.png`);
    // Journal : qualité en clair à chaque changement
    const report = await sim(() => window.__sim.journal.report());
    expect(report).toContain('qualité : choisie (moyen)');
    expect(report).toMatch(/qualité : auto \((très bas|bas|moyen|haut|ultra)\)/);
    await click('#reglages-fermer');
    await expect(page.locator('#reglages-dialog')).toBeHidden();
    // Mode test : sauvegarde du joueur jamais réécrite
    expect(await sim(() => localStorage.getItem('esme-fs-reglages'))).toBe(JSON.stringify(OLD_SAVE));
    await noErrors('qualité auto');
});
