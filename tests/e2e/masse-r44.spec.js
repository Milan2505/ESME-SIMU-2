// Fenêtre « Masse et centrage », page du Robinson R44 II (lot 14, E7 ; js/R44WeightBalancePage.js, calculs de
// js/R44WeightBalance.js) : onglets, page de l'appareil choisi à l'ouverture, statut rouge hors limites (POH p. 2-3,
// 2-4), chargement par défaut, chargement appliqué à l'hélicoptère à la fermeture (masse et centre de gravité de
// l'instance du modèle de vol, réservoirs), même fenêtre en vol (barre de menus). Écrit pendant l'étape E7 sans être
// lancé (aucun test sous navigateur permis pendant l'étape) : à lancer avec check:full avant la fusion.
import { test, expect } from '@playwright/test';
import { journey, waitPhase } from './parcours-commun.js';
import { r44Compute, R44_DEFAULT_LOAD } from '../../js/R44WeightBalance.js';

test('masse et centrage du R44 : page, refus hors limites, chargement appliqué au modèle de vol', async ({ page }) => {
    const j = journey(page);
    const { sim, click, press, noErrors } = j;
    await j.open('&carte=campagne');
    const tab = (name) => page.locator(`#masse-dialog [data-mc-onglet="${name}"]`);
    const r44Page = page.locator('#masse-dialog .mc-page[data-page="r44"]');
    const c172Page = page.locator('#masse-dialog .mc-page[data-page="c172"]');
    const status = page.locator('#mr-statut');
    const fill = async (key, value) => {
        await page.fill(`[data-r44-valeur="${key}"]`, String(value));
        await page.locator(`[data-r44-valeur="${key}"]`).blur();
    };

    // Menu principal, Cessna choisi : page du Cessna, onglet R44 à côté
    await click('#mp-masse');
    await expect(page.locator('#masse-dialog')).toBeVisible();
    await expect(c172Page).toBeVisible();
    await expect(r44Page).toBeHidden();
    await click('#masse-dialog [data-mc-onglet="r44"]');
    await expect(r44Page).toBeVisible();
    await expect(c172Page).toBeHidden();
    await expect(tab('r44')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#mr-defaut')).toBeVisible();
    await expect(page.locator('#mc-defaut')).toBeHidden();

    // Chargement par défaut : 930 kg (vol d'avant le lot 14), dans les limites
    await expect(page.locator('#mr-masse')).toContainText('930 kg');
    await expect(status).not.toHaveClass(/erreur/);

    // Centrage trop avant (deux occupants lourds devant, bagages avant, presque sans carburant : 90,1 in, POH p. 2-4) :
    // statut rouge qui cite la page du POH
    await fill('pilot', 113);
    await fill('copilot', 113);
    await fill('baggageFront', 45);
    await fill('fuelMain', 1);
    await fill('fuelAux', 0);
    await expect(status).toHaveClass(/erreur/);
    await expect(status).toContainText('Centrage trop avant');
    await expect(status).toContainText('p. 2-4');
    // Bagages au-delà de 50 lb par soute (p. 2-3)
    await fill('baggageFront', 60);
    await expect(status).toContainText('Bagages avant');

    // Chargement par défaut, puis un chargement léger dans les limites (pilote seul de 80 kg, carburant 20 + 10 gal)
    await click('#mr-defaut');
    await expect(status).not.toHaveClass(/erreur/);
    await fill('copilot', 0);
    await fill('pilot', 80);
    await fill('fuelMain', 20);
    await fill('fuelAux', 10);
    await expect(status).not.toHaveClass(/erreur/);
    await click('#mc-fermer');
    await expect(page.locator('#masse-dialog')).toBeHidden();
    await noErrors('fenêtre masse et centrage');

    // Départ en R44 : masse et centre de gravité du modèle selon le chargement (écart au chargement par défaut)
    await j.toHangar('campagne');
    await j.chooseAircraft('r44');
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await click('#depart-liste button');
    await waitPhase(page, 'vol');
    const load = { ...R44_DEFAULT_LOAD, pilot: 80, copilot: 0, fuelMain: 20, fuelAux: 10 };
    const expected = r44Compute(load), byDefault = r44Compute(R44_DEFAULT_LOAD);
    const m = await sim(() => {
        const model = window.__sim.controls.model;
        return { mass: model.mass, cgZ: model.cg.z, cgX: model.cg.x, baseZ: model.aircraft.cg.z, baseX: model.aircraft.cg.x, aircraft: window.__sim.state.aircraft };
    });
    expect(m.aircraft).toBe('r44');
    // (quelques secondes de moteur au départ : moins de 0,5 kg de carburant brûlé)
    expect(m.mass).toBeGreaterThan(expected.kg - 0.5);
    expect(m.mass).toBeLessThanOrEqual(expected.kg + 1e-6);
    // Pilote seul (siège droit), carburant 20 + 10 gal : 846,6 kg à 100,9 / +0,9 in (défaut : 930,0 kg à 96,7 / -0,1 in),
    // 83,4 kg de moins que le chargement par défaut (passager avant de 78,2 kg en moins, pilote 1,8 kg plus lourd, 2,55 gal de
    // carburant en moins : calcul de r44Compute), centrage plus en arrière et à droite
    expect(byDefault.kg - expected.kg).toBeCloseTo(83.4, 1);
    expect(m.mass).toBeLessThan(byDefault.kg - 80);
    expect(m.cgZ - m.baseZ).toBeCloseTo((expected.arm - byDefault.arm) * 0.0254, 2);
    expect(m.cgX - m.baseX).toBeCloseTo((expected.lateral - byDefault.lateral) * 0.0254, 2);

    // En vol, barre de menus : la fenêtre s'ouvre sur la page du R44
    await press('#masse-bouton');
    await expect(page.locator('#masse-dialog')).toBeVisible();
    await expect(r44Page).toBeVisible();
    await expect(tab('r44')).toHaveAttribute('aria-selected', 'true');
    await click('#mc-fermer');
    await expect(page.locator('#masse-dialog')).toBeHidden();
    // Fenêtre refermée sans changer le carburant : pas de plein refait en vol (même règle que le Cessna)
    const after = await sim(() => window.__sim.controls.model.mass);
    expect(after).toBeLessThanOrEqual(m.mass + 1e-6);
    await noErrors('vol du R44 chargé');
});
