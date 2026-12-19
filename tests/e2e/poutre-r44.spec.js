// R44, pales dans la poutre de queue (US-153) dans le vrai simulateur, en temps réel (×1, sans les pas supplémentaires
// du temps accéléré, simulateStep) : le bout de la poutre arraché (js/R44Tailboom.js) tombe à chaque image, le bandeau
// « POUTRE DE QUEUE COUPÉE » s'allume. Relecture du 19/12/2026 : à ×1, la boucle d'images appelait updateHeli() sans la
// durée de l'image ; le morceau restait figé en l'air, et aucun test ne le voyait (les tests Node donnent la durée
// eux-mêmes, les tests e2e tournent en temps accéléré). Contact provoqué par l'API de test (window.__sim.cutTailboom :
// même chemin que le modèle de vol au contact)
import { test, expect } from '@playwright/test';
import { journey, waitPhase, waitSimSeconds } from './parcours-commun.js';

test('R44 : pales dans la poutre en temps réel (×1) : le bout de la poutre tombe, bandeau allumé', async ({ page }) => {
    const j = journey(page);
    const { sim, click, noErrors } = j;
    await j.open('&carte=campagne');
    await j.toHangar('campagne');
    await j.chooseAircraft('r44');
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await click('#depart-liste button');
    await waitPhase(page, 'vol');
    await sim(() => window.__sim.placeInFlight({ altitudeFt: 2000, speedKt: 60, headingDeg: 0 }));
    await waitSimSeconds(page, 1);
    expect(await sim(() => window.__sim.timeScale), 'temps réel').toBe(1);
    expect(await sim(() => window.__sim.tailboom)).toMatchObject({ detached: false });

    await sim(() => window.__sim.cutTailboom());
    const start = await sim(() => ({ boom: window.__sim.tailboom, t: window.__sim.simTime, cut: window.__sim.model.tailboomCut }));
    expect(start.cut, 'poutre coupée').toBe(true);
    // (détaché à l'image qui suit le contact)
    await waitSimSeconds(page, 0.2);
    const detached = await sim(() => window.__sim.tailboom);
    expect(detached.detached, 'morceau détaché').toBe(true);
    expect(detached.visible, 'morceau visible').toBe(true);
    await expect(page.locator('#alarme-poutre')).toHaveClass(/actif/);
    await expect(page.getByRole('alert').filter({ hasText: 'POUTRE DE QUEUE COUPÉE' })).toBeVisible();

    // 2 s de chute : au moins 10 m plus bas (chute libre d'environ 20 m, coup vers le bas de 3 m/s en plus ; vitesse
    // verticale de l'appareil au contact proche de zéro)
    await waitSimSeconds(page, 2);
    const fallen = await sim(() => ({ boom: window.__sim.tailboom, t: window.__sim.simTime, scale: window.__sim.timeScale }));
    expect(fallen.scale, 'toujours en temps réel').toBe(1);
    const drop = detached.position[1] - fallen.boom.position[1];
    expect(drop, `chute de ${drop.toFixed(1)} m en ${(fallen.t - start.t).toFixed(1)} s`).toBeGreaterThan(10);
    expect(fallen.boom.landed, 'pas encore au sol (2 000 ft)').toBe(false);
    await noErrors('poutre coupée');
});
