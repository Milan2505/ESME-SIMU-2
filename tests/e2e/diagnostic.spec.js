// Relevé de diagnostic (F9, js/Diagnostic.js, 02/12/2026) : en vol, F9 enregistre un fichier JSON (dossier
// Téléchargements du navigateur) : poste, carte graphique, réglages, état du rendu, images une par une, captures, journaux.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitPhase, waitStarted } from './sim-time.js';

test('F9 en vol : relevé de diagnostic complet enregistré', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/?test=1');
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
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.keyboard.press('F9')]);
    expect(download.suggestedFilename()).toMatch(/^esme-diagnostic-\d+-[\d-]+\.json$/);
    const report = JSON.parse(readFileSync(await download.path(), 'utf8'));
    expect(report.version).toBeGreaterThan(0);
    expect(report.poste.carteGraphique).toBeTruthy();
    expect(report.poste.ecran.densite).toBeGreaterThan(0);
    expect(report.reglages.valeurs).toBeTruthy();
    expect(report.rendu.image).toHaveLength(2);
    expect(report.frames.length, 'images relevées une par une').toBeGreaterThan(5);
    expect(report.frames[0]).toMatchObject({ phase: 'vol', avion: 'c172' });
    expect(report.captures.length, 'captures (début, milieu, fin)').toBe(3);
    for (const shot of report.captures) expect(shot.image).toMatch(/^data:image\/png;base64,/);
    expect(typeof report.journal).toBe('string');
    expect(errors).toEqual([]);
});
