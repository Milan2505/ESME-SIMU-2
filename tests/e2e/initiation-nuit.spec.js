// Tour de piste de nuit (lot 15) : l'initiation complète de niveau 1 (initiation.spec.js), de nuit, sur le modèle réaliste,
// carte Campagne, même pilote de test (initiation-driver.js). En plus : éclairage des instruments, balisage d'ESME allumé par
// le pilote (PCL : cinq coups d'alternat sur la fréquence de la tour, COM 2), météo « Nuit » pendant la leçon et celle
// d'avant rendue à la fin. Chaque étape doit passer parce que sa condition est remplie.
import { test, expect } from '@playwright/test';
import { installInitiationDriver } from './initiation-driver.js';
import { LOADING, simWait, waitStarted } from './sim-time.js';

test.use({ viewport: { width: 480, height: 270 } });

test('modèle réaliste · tour de piste de nuit : chaque étape validée par sa condition, balisage allumé par le pilote', async ({ page }, testInfo) => {
    const errors = [];
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
        const text = message.text();
        if (text.startsWith('[étape]') || text.startsWith('[pilote]')) console.log(text);
    });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);   // chargement jusqu'au menu principal (délai de chargement, sim-time.js)
    await page.click('#mp-parametres');
    await page.selectOption('#reglages-dialog select[name="flightModel"]', '"realiste"');
    await page.click('#reglages-fermer');
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="nuit"]');
    // Chargement de la carte et départ : pas de temps simulé, délai de chargement
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    expect(await page.evaluate(() => window.__sim.state.flightModel)).toBe('realiste');
    // Nuit dès le départ ; balisage éteint (tour fermée) jusqu'aux coups d'alternat
    expect(await page.evaluate(() => window.__sim.weatherName)).toBe('nuit');
    expect(await page.evaluate(() => window.__sim.night.lighting().lit)).toBe(0);
    // INITIATION_JUSQUA : débogage seulement (étapes passées au bouton Passer jusqu'à cet indice) ; jamais dans npm run test:e2e
    await page.evaluate(installInitiationDriver, { fastUntil: Number(process.env.INITIATION_JUSQUA ?? -1) });
    // Temps accéléré ×8 (mode test : même physique, pas de 0,1 s au plus ; radio et moniteur accélérés, voir simulateStep)
    await page.evaluate(() => window.__sim.setTimeScale(8));

    // Jusqu'au bilan (dernière étape), ou crash, ou leçon arrêtée. Délai en temps simulé (sim-time.js) : 19 200 s, l'ancien
    // délai de 40 min réelles à ×8 ; filet réel gardé à 40 min (l'ancien délai) au lieu des 30 min par défaut
    const simStart = await page.evaluate(() => window.__sim.simTime);
    await simWait(page, () => {
        const i = window.__sim.initiation;
        return !i.active || i.step?.end || window.__sim.state.crashed;
    }, null, { sim: 19_200, real: 40 * 60_000, polling: 250 });
    const result = await page.evaluate((from) => ({
        simDuration: window.__sim.simTime - from,
        log: window.__driver.log, notes: window.__driver.notes, max: window.__driver.max,
        end: Boolean(window.__sim.initiation.step?.end), state: window.__sim.state,
        steps: window.__sim.initiation.steps.map((s) => s.title),
    }), simStart);
    const report = [
        ...result.log.map((l) => `${String(l.index).padStart(2)} ${l.title} : ${l.how}`),
        '', ...result.notes, '', `vitesse max ${result.max.kias.toFixed(0)} KIAS, facteur de charge ${result.max.minLoad.toFixed(2)} à ${result.max.load.toFixed(2)} g`,
        `durée de la leçon : ${result.simDuration.toFixed(0)} s de temps simulé`,
    ].join('\n');
    await testInfo.attach('journal-initiation-nuit', { body: report, contentType: 'text/plain' });
    console.log(report);
    expect(result.state.crashed, 'pas de crash').toBe(false);
    expect(result.end, 'leçon menée jusqu\'au bilan').toBe(true);
    const failed = result.log.filter((l) => !l.ok).map((l) => `${l.index} ${l.title} (${l.how})`);
    expect(failed, 'étapes passées sans que leur condition soit remplie').toEqual([]);
    expect(result.log.length, 'toutes les étapes avant le bilan').toBe(result.steps.length - 1);
    const titles = result.log.map((l) => l.title);
    expect(titles).toContain('Éclairage des instruments');
    expect(titles).toContain('Allumer le balisage');
    // Fin de leçon : météo d'avant rendue (jour)
    await page.evaluate(() => window.__sim.initiation.stop());
    expect(await page.evaluate(() => window.__sim.weatherName)).toBe('jour');
    expect(errors, 'erreurs console').toEqual([]);
});
