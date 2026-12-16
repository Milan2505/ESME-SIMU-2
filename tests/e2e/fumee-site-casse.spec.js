// US-009 : le test de fumée détecte un site cassé. Même vérification que npm run test:fumee (tests/e2e/fumee-commun.js),
// sur le serveur de test (sans réseau, ?test=1) : site intact sans problème relevé ; fichier principal en 404 (feuille de
// style : le menu s'affiche quand même ; module du jeu : démarrage raté) et version différente de js/Version.js relevés.
import { test, expect } from '@playwright/test';
import { fumee, versionAttendue } from './fumee-commun.js';

// Page sans réseau ; `manquant` : chemin servi en 404, comme un fichier absent de la publication (essais de rechargement
// compris : ?essai=…)
async function charger(page, baseURL, { manquant = null, attendue } = {}) {
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    if (manquant) await page.route((url) => url.pathname === `/${manquant}`, (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: '404' }));
    return fumee(page, `${baseURL}/?test=1`, attendue ? { attendue } : {});
}

test('site intact : aucun problème relevé, version de js/Version.js au menu', async ({ page, baseURL }) => {
    const { problemes, version } = await charger(page, baseURL);
    expect(problemes).toEqual([]);
    expect(version).toBe(versionAttendue().libelle);
});

test('feuille de style en 404 : la fumée échoue en nommant le fichier', async ({ page, baseURL }) => {
    const { problemes } = await charger(page, baseURL, { manquant: 'css/04-fenetres.css' });
    expect(problemes.join('\n')).toContain('css/04-fenetres.css');
});

test('module du jeu en 404 : la fumée échoue (démarrage raté, fichier nommé)', async ({ page, baseURL }) => {
    const { problemes } = await charger(page, baseURL, { manquant: 'js/Draggable.js' });
    expect(problemes.join('\n')).toContain('js/Draggable.js');
    expect(problemes.join('\n')).toMatch(/démarrage raté|menu principal non affiché/);
});

test('version publiée différente de js/Version.js : la fumée échoue', async ({ page, baseURL }) => {
    const { problemes } = await charger(page, baseURL, { attendue: { numero: 1, libelle: 'Version 0.1 (01/01/2000)' } });
    expect(problemes).toEqual([`version affichée « ${versionAttendue().libelle} », attendue « Version 0.1 (01/01/2000) »`]);
});
