// Parcours complet, profil iPhone (projet webkit-iphone : WebKit, iPhone 13, banc tests/e2e/webkit-iphone.js) : menu et
// réglages, hangar et livrées, vol de chaque appareil, retour au menu, initiation, Mes vols ; zéro erreur (console, page,
// boucle d'images) et aucune perte du contexte WebGL à chaque étape. La mémoire sous le budget : iphone.spec.js ; ici,
// seulement avec la fenêtre Commandes > Pannes ouverte en vol (lot 11).
import { test, expect } from '@playwright/test';
import { iphoneInit } from './webkit-iphone.js';
import { AIRCRAFT, journey, waitPhase, waitSimSeconds } from './parcours-commun.js';

test('parcours complet · iPhone : menu, réglages, hangar, livrées, trois appareils, initiation, Mes vols', async ({ page, context }) => {
    await context.addInitScript(iphoneInit);
    const j = journey(page, { touch: true });
    const { sim, click, noErrors } = j;
    const contextKept = async (step) => expect(await sim(() => window.__sim.contextEvents.slice()), `${step} : contexte WebGL gardé`).toEqual([]);
    await j.open('&carte=campagne');
    expect(await sim(() => document.documentElement.classList.contains('telephone')), 'interface téléphone').toBe(true);
    await click('#mp-parametres');
    await expect(page.locator('#reglages-dialog')).toBeVisible();
    await click('#reglages-fermer');
    await j.toHangar('campagne');
    await j.liveries('c172');
    for (const type of AIRCRAFT) {
        await j.departAndFly(type);
        await contextKept(`vol ${type}`);
        await j.backToHangar();
    }
    await j.departAndFly('c172', 4);
    // Commandes > Pannes (lot 11) : fenêtre ouverte (DOM seul), sous le budget mémoire de l'iPhone
    await click('#commandes .menu-titre');
    await click('#pannes');
    await expect(page.locator('#pannes-dialog')).toBeVisible();
    await expect(page.locator('#pannes-dialog .pannes-ligne[data-panne="alternator"]')).toBeVisible();
    expect((await sim(() => window.__sim.overBudget())).map((o) => `${o.poste} ${Math.round(o.octets / 2 ** 20)} Mo > ${Math.round(o.max / 2 ** 20)} Mo`), 'pannes : sous le budget iPhone').toEqual([]);
    await click('#pannes-fermer');
    await expect(page.locator('#pannes-dialog')).toBeHidden();
    await contextKept('pannes');
    await noErrors('iPhone : pannes');
    await j.quitToMenu();
    await click('#mp-initiation');
    await click('#initiation-dialog [data-niveau="1"]');
    await waitPhase(page, 'vol');
    await waitSimSeconds(page, 5);
    await j.quitToMenu();
    await click('#mp-vols');
    await expect(page.locator('#debriefing-dialog')).toBeVisible();
    await click('#debrief-fermer');
    await contextKept('fin');
    await noErrors('iPhone');
});
