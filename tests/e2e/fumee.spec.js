// Test de fumée en ligne (US-009, 16/12/2026) : npm run test:fumee (playwright.fumee.config.js, hors de test:e2e et de
// check:full), lancé aussi par le workflow .github/workflows/fumee.yml après chaque publication. Charge le site comme un
// joueur (sans ?test=1 : service worker, vrais réglages) et vérifie ce que relève tests/e2e/fumee-commun.js : menu
// principal affiché, version de js/Version.js du commit vérifié, aucun fichier principal en erreur, console sans erreur.
// Adresse : ESME_FUMEE_URL (le site en ligne par défaut) ; ESME_FUMEE_URL=local : serveur de test (tests/e2e/server.js,
// ?test=1, sans réseau).
import { test, expect } from '@playwright/test';
import { FUMEE_URL_DEFAUT, fumee } from './fumee-commun.js';

const local = process.env.ESME_FUMEE_URL === 'local';

test('fumée : menu, version, fichiers principaux, console', async ({ page, baseURL }) => {
    const adresse = local ? `${baseURL}/?test=1` : process.env.ESME_FUMEE_URL || FUMEE_URL_DEFAUT;
    if (local) await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    console.log(`[fumée] ${adresse}`);
    const { problemes, version } = await fumee(page, adresse);
    console.log(`[fumée] ${version ?? 'menu non affiché'} ; ${problemes.length} problème(s)`);
    expect(problemes, `site ${adresse}`).toEqual([]);
});
