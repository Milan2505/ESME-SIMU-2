// Vol réaliste du F-15 dans le vrai simulateur (22/12/2026, pilote commun des mesures en vol : tests/helpers/vol-realiste.js ;
// demande de Milan : « le F-15 ne doit pas rester en ligne droite : mets la puissance au max et fais des figures »).
// Carte Provence, départ en piste à LFMA par les vrais boutons, décollage, 2 min de temps simulé en temps accéléré (×8) :
// le pilote a passé au moins 70 % du temps en postcombustion, dépassé 5 g, été incliné à plus de 90°, survolé au moins
// 4 blocs de 2 km distincts, jamais plus de 15 s en ligne droite, train rentré à la touche Y, sans crash ni erreur.
// Journal du vol (phases, positions, facteur de charge) joint au résultat : vol-realiste.json.
import { test, expect } from '@playwright/test';
import { ouvrirPartieF15, volRealiste, texteResume } from '../helpers/vol-realiste.js';

test('F-15 sur la carte Provence : plein gaz, figures, décor balayé, sans crash', async ({ page }, testInfo) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // Aucun réseau : tout vient du serveur local
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    await ouvrirPartieF15(page, { carte: 'provence', depart: 'piste' });
    expect(await page.evaluate(() => window.__sim.state.onGround), 'départ en piste').toBe(true);
    const vol = await volRealiste(page, { duree: 120, vitesseTemps: 8, graine: 1, log: (texte) => console.log(texte) });
    await testInfo.attach('vol-realiste.json', { body: JSON.stringify(vol, null, 1), contentType: 'application/json' });
    const r = vol.resume;
    console.log(`phases : ${vol.phases.map((p) => `${p.nom} ${p.debut}-${p.fin ?? 'fin'} s`).join(', ')}`);
    expect(r.crash, `crash : ${r.raisonCrash}`).toBe(false);
    expect(r.duree, 'temps de vol du pilote').toBeGreaterThan(110);
    expect(r.partPostcombustion, texteResume(r)).toBeGreaterThanOrEqual(0.7);
    expect(r.gMax, texteResume(r)).toBeGreaterThan(5);
    expect(r.inclinaisonMax, texteResume(r)).toBeGreaterThan(90);
    expect(r.blocs, texteResume(r)).toBeGreaterThanOrEqual(4);
    expect(r.ligneDroiteMax, texteResume(r)).toBeLessThanOrEqual(15);
    expect(await page.evaluate(() => window.__sim.model.gearDown), 'train rentré (touche Y)').toBe(false);
    expect(await page.evaluate(() => window.__sim.errors.length), 'erreurs de la boucle du jeu').toBe(0);
    expect(errors).toEqual([]);
});
