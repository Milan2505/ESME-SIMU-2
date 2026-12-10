// Bout en bout, lot 12 : check-list du Cessna dans le vrai jeu. F2 affiche le panneau ; défi depuis l'avion froid au
// parking : listes cochées seules par les vrais systèmes (Systems.js), éléments manuels cochés au clic, liste suivante
// enchaînée, temps arrêté à l'envol et rangé dans le vol (carnet, débriefing) ; panne moteur en vol : liste d'urgence
// ouverte d'elle-même. Aucune erreur de console, de page ni de boucle
import { test, expect } from '@playwright/test';
import { simWait, waitPhase, waitStarted, waitSimSeconds, LOADING } from './sim-time.js';

test('check-list : défi de la mise en route au décollage, urgence en vol', async ({ page }) => {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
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
    // Avion froid au parking (comme un départ « avion froid ») : tout coupé, frein serré
    await sim(() => {
        const s = window.__sim;
        s.systems.coldAndDark();
        s.controls.throttle = 0;
        s.controls.parkingBrake = s.systems.brake = true;
        s.setTimeScale(4);
    });
    await waitSimSeconds(page, 1);

    // F2 : panneau affiché
    const panel = page.locator('#checklist');
    await expect(panel).toBeHidden();
    await page.keyboard.press('F2');
    await expect(panel).toBeVisible();
    await page.click('#checklist .cl-defi');
    expect(await sim(() => window.__sim.checklist.book.open)).toBe('avant-mise-en-route');

    // Le pilote coche à la main, dans l'ordre, ce qui ne se détecte pas
    const readManual = async () => {
        for (let i = 0; i < 30; i++) {
            const current = page.locator('#checklist li.courant.manuel');
            if (!(await current.count())) return;
            await current.first().click({ timeout: 10_000 });
        }
    };
    const listOpen = (id) => simWait(page, (want) => window.__sim.checklist.book.open === want, id, { sim: 60 });

    await readManual();
    await sim(() => { window.__sim.systems.fuelSelector = 1; });
    await listOpen('mise-en-route');
    // Mise en route : mixture, amorçage, gaz, (hélice dégagée), master, démarreur
    await sim(() => {
        const s = window.__sim;
        s.systems.setMixture(1);
        for (let i = 0; i < 3; i++) s.systems.primeStroke();
        s.controls.throttle = 0.1;
    });
    await waitSimSeconds(page, 1);
    await readManual();
    await sim(() => {
        const s = window.__sim;
        s.systems.switches.masterBat = s.systems.switches.masterAlt = true;
        s.systems.turnMagnetos(4);
    });
    await simWait(page, () => window.__sim.systems.running, null, { sim: 30 });
    await listOpen('avant-decollage');
    expect(await sim(() => window.__sim.checklist.book.run('mise-en-route').complete)).toBe(true);

    // Avant le décollage, dans l'ordre du POH : trim, essai moteur et magnétos, réchauffe, ralenti, radios (avionique),
    // frein desserré (avionique allumée plus tôt : essais du moteur signalés sautés, comme dans le vrai défi)
    await sim(() => { const s = window.__sim; s.controls.trim = s.controls.getTakeoffTrim(); });
    await readManual();
    await sim(() => { window.__sim.controls.throttle = 0.55; });
    await simWait(page, () => window.__sim.systems.rpm > 1650, null, { sim: 30 });
    for (const m of [ 1, 2, 3 ]) {
        await sim((v) => { window.__sim.systems.magnetos = v; }, m);
        await waitSimSeconds(page, 1);
    }
    await sim(() => { window.__sim.systems.switches.carbHeat = true; });
    await waitSimSeconds(page, 1);
    await sim(() => { window.__sim.systems.switches.carbHeat = false; });
    await waitSimSeconds(page, 0.5);
    await readManual();
    await sim(() => { window.__sim.controls.throttle = 0; });
    await simWait(page, () => window.__sim.systems.rpm < 1000, null, { sim: 30 });
    await sim(() => { window.__sim.systems.switches.avionics = true; });
    await waitSimSeconds(page, 0.5);
    await readManual();
    await sim(() => { const s = window.__sim; s.controls.parkingBrake = s.systems.brake = false; });
    await listOpen('decollage');
    const before = await sim(() => window.__sim.checklist.book.run('avant-decollage').state.map((s) => s.status));
    expect(before.filter((s) => s === 'attente'), 'avant le décollage : tout fait').toEqual([]);

    // Décollage (comme carnet.spec.js) : le défi s'arrête à l'envol
    await sim(() => window.__sim.setThrottle(1));
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > 55 * 0.5144; }, null, { sim: 720 });
    await sim(() => window.__sim.setInput({ pitch: 0.3 }));
    await simWait(page, () => window.__sim.checklist.result !== null || window.__sim.state.crashed, null, { sim: 480 });
    const result = await sim(() => window.__sim.checklist.result);
    expect(result, 'défi terminé à l\'envol').toBeTruthy();
    expect(result.seconds).toBeGreaterThan(5);
    const skippedItems = await sim(() => {
        const book = window.__sim.checklist.book;
        return ['avant-mise-en-route', 'mise-en-route', 'avant-decollage', 'decollage']
            .flatMap((id) => book.run(id).list.items.filter((_, i) => book.run(id).state[i].skipped).map((it) => `${id}/${it.id}`));
    });
    expect(result.skipped, `éléments sautés : ${skippedItems.join(', ')}`).toBe(0);
    await expect(panel.locator('.cl-chrono')).toContainText('Défi :');

    // Panne moteur en vol (moteur arrêté, clé et mixture en place) : liste d'urgence affichée d'elle-même
    await sim(() => window.__sim.setInput({ pitch: 0.1 }));
    await simWait(page, () => window.__sim.checklist.situation().aglFt > 150, null, { sim: 120 });
    await sim(() => window.__sim.systems._stop('essai'));
    await simWait(page, () => ['panne-apres-decollage', 'panne-vol'].includes(window.__sim.checklist.book.open), null, { sim: 10 });
    await expect(panel).toHaveClass(/urgence/);

    // Temps du défi rangé dans le vol
    await sim(() => window.__sim.endFlight('essai'));
    await page.waitForFunction(() => window.__sim.lastFlight !== null, null, { timeout: LOADING });
    const meta = await sim(() => window.__sim.lastFlight.flight.meta.checklistChallenge);
    expect(meta.seconds).toBeCloseTo(result.seconds, 0);
    expect(await sim(() => window.__sim.errors.map((e) => e.message))).toEqual([]);
    expect(errors).toEqual([]);
});
