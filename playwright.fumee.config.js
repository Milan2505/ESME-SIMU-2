// Test de fumée en ligne (US-009, 16/12/2026) : npm run test:fumee. Un seul fichier (tests/e2e/fumee.spec.js), Chromium,
// un simulateur, sur l'adresse ESME_FUMEE_URL (site en ligne par défaut) ; hors de test:e2e et de check:full. Même cadre
// que playwright.config.js, dont le verrou de la carte graphique (globalSetup hérité, tests/verrou-gpu-tous.test.js).
// Serveur de test lancé seulement pour ESME_FUMEE_URL=local.
import process from 'node:process';
import base from './playwright.config.js';

const local = process.env.ESME_FUMEE_URL === 'local';

export default {
    ...base,
    testIgnore: [],
    testMatch: ['**/fumee.spec.js'],
    workers: 1,
    fullyParallel: false,
    retries: 0,
    timeout: 15 * 60_000,
    reporter: process.env.CI ? [['github'], ['list']] : [['list']],
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
    webServer: local ? base.webServer : undefined,
};
