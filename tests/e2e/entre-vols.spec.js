// États d'un vol à l'autre (audit du 30/11/2026). Accident puis retour au hangar avant le retour automatique (5 s) :
// l'avion reste au hangar (il était téléporté au dernier départ, systèmes allumés, sous le hangar ; bandeau resté affiché)
import { test, expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitStarted } from './sim-time.js';

test('accident puis hangar : pas de retour automatique au départ, bandeau retiré', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    const sim = (expression, arg) => page.evaluate(expression, arg);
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

    await sim(() => window.__sim.model.crash('essai'));
    await simWait(page, () => window.__sim.phase === 'crash', null, { sim: 5 });
    await expect(page.locator('#crash')).toHaveClass(/actif/);
    // Retour au hangar par le menu Commandes, avant les 5 s du retour automatique
    await sim(() => document.getElementById('retour-hangar').click());
    await waitPhase(page, 'hangar');
    const before = await sim(() => window.__sim.state.position);
    // (minuteur du jeu en temps réel : attente réelle, plus longue que CRASH_RESET_DELAY)
    await page.waitForTimeout(6500);
    expect(await sim(() => window.__sim.phase), 'toujours au hangar').toBe('hangar');
    const after = await sim(() => window.__sim.state.position);
    expect(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z), 'avion resté au hangar').toBeLessThan(0.5);
    await expect(page.locator('#crash')).not.toHaveClass(/actif/);
    expect(errors).toEqual([]);
});

// Réglage réaliste : F-15, puis Cessna (modèle réaliste), puis réglage passé à Simplifié au hangar : le Cessna repart avec
// ses propres caractéristiques (audit du 30/11/2026 : il gardait celles du F-15, deux crans de volets, moteur du F-15)
test('F-15 puis Cessna en modèle simplifié : caractéristiques du Cessna', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    const sim = (expression, arg) => page.evaluate(expression, arg);
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    const choose = async (avion) => {
        await page.click(`#hangar-avions [data-avion="${avion}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), avion, { timeout: LOADING, polling: 250 });
    };
    const depart = async () => {
        await page.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.click('#depart-liste button');
        await waitPhase(page, 'vol');
    };
    await choose('f15');
    await depart();
    expect(await sim(() => window.__sim.model.aircraft.flapLevels.length), 'F-15 : deux crans').toBe(2);
    await sim(() => document.getElementById('retour-hangar').click());
    await waitPhase(page, 'hangar');
    await choose('c172');
    await depart();
    expect(await sim(() => window.__sim.state.flightModel)).toBe('realiste');
    await sim(() => document.getElementById('retour-hangar').click());
    await waitPhase(page, 'hangar');
    // (réglage « Modèle de vol (Cessna) » changé au hangar, comme dans la fenêtre Paramètres)
    await sim(() => window.__sim.settings.set('flightModel', 'simplifie'));
    await depart();
    expect(await sim(() => window.__sim.state.flightModel)).toBe('simplifie');
    expect(await sim(() => window.__sim.model.aircraft.flapLevels.length), 'Cessna : quatre crans').toBe(4);
    expect(errors).toEqual([]);
});

// Audit du 30/11/2026, bug 13 : accident pendant le tour de piste (initiation) ; la leçon restait sur son étape de vol,
// avion remis au parking (bloquée, ou « Posé ! freinez » au parking). Elle doit reprendre du début.
test('initiation : accident en cours de leçon, la leçon reprend du début', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    const sim = (expression, arg) => page.evaluate(expression, arg);
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="1"]');
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    // Leçon avancée jusqu'à une étape de vol (comme si l'élève avait décollé)
    const flightIndex = await sim(() => {
        const init = window.__sim.initiation;
        const k = init.steps.findIndex((s) => s.flight);
        init.index = k - 1;
        init._next();
        return init.index;
    });
    expect(flightIndex).toBeGreaterThan(0);
    await sim(() => window.__sim.model.crash('essai'));
    await simWait(page, () => window.__sim.phase === 'crash', null, { sim: 5 });
    await simWait(page, () => /Accident/.test(document.getElementById('moniteur-texte')?.textContent ?? window.__sim.initiation.ui.text.textContent), null, { sim: 5 });
    // Retour automatique au départ (5 s), puis leçon reprise à sa première étape
    await simWait(page, () => window.__sim.phase === 'vol' && window.__sim.initiation.index === 0, null, { sim: 30 });
    const after = await sim(() => ({ active: window.__sim.initiation.active, path: window.__sim.initiation.path.shown, ground: window.__sim.state.onGround }));
    expect(after).toEqual({ active: true, path: false, ground: true });
    expect(errors).toEqual([]);
});
