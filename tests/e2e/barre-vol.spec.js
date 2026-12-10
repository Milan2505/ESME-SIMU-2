// Bout en bout, barre du haut en vol : elle n'est remesurée (fitMenuBar, mise en page forcée du navigateur) que si un
// libellé change. Relevé du 10/12/2026 (première minute de vol, hors mode test) : 22 remesures de 6 à 9 ms, chacune
// déclenchée par un événement de la radio qui réécrivait le bouton « Tour · 118.300 » à l'identique
import { test, expect } from '@playwright/test';
import { waitPhase, waitStarted } from './sim-time.js';

test('barre du haut en vol : pas remesurée par les événements de la radio, remesurée au changement de fréquence', async ({ page }) => {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));

    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await expect(page.locator('#simulator')).toHaveClass(/barre/);

    // Écritures dans la case de la radio (ce que guette la barre) et remesures de la barre (fitMenuBar demande au
    // navigateur le rectangle de chaque case : mise en page forcée)
    await page.evaluate(() => {
        const seen = window.__barre = { writes: 0, fits: 0 };
        const cell = document.getElementById('atc-case');
        new MutationObserver((records) => { seen.writes += records.length; }).observe(cell, { childList: true, characterData: true, subtree: true });
        cell.getBoundingClientRect = function () {
            seen.fits++;
            return Element.prototype.getBoundingClientRect.call(this);
        };
    });
    const frames = (n) => page.evaluate(async (count) => {
        for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
    }, n);
    const seen = () => page.evaluate(() => ({ ...window.__barre }));
    const label = () => page.locator('#atc-bouton').textContent();

    // Événements de la radio sans changement de fréquence (message reçu, choix proposés, ATIS…) : 20, sur 40 images
    await frames(3);
    const before = await label();
    expect(before).toMatch(/\S+ · \d{3}\.\d{3}/);
    await page.evaluate(() => { window.__barre.writes = window.__barre.fits = 0; });
    for (let i = 0; i < 20; i++) {
        await page.evaluate(() => window.__sim.atc.dispatchEvent({ type: 'change' }));
        await frames(2);
    }
    expect(await label()).toBe(before);
    expect(await seen(), 'libellé inchangé : rien d\'écrit dans la barre, barre pas remesurée').toEqual({ writes: 0, fits: 0 });

    // Autre fréquence : le bouton change, la barre est remesurée (une fois)
    const other = await page.evaluate(() => {
        const atc = window.__sim.atc;
        const id = atc.stations.find((station) => station.id !== atc.freq).id;
        atc.setFrequency(id);
        return id;
    });
    await frames(3);
    expect(await label(), `fréquence ${other}`).not.toBe(before);
    const after = await seen();
    expect(after.writes).toBeGreaterThan(0);
    expect(after.fits).toBeGreaterThan(0);
    expect(after.fits, 'une remesure (12 rectangles au plus : 6 essais d\'échelle, sur une puis deux lignes)').toBeLessThanOrEqual(12);
    // Retour à la première fréquence : libellé d'origine
    await page.evaluate((id) => window.__sim.atc.setFrequency(id), await page.evaluate(() => window.__sim.atc.standbyFreq));
    await frames(3);
    expect(await label()).toBe(before);
    expect(errors, errors.join('\n')).toEqual([]);
});
