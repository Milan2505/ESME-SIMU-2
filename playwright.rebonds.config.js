// Banc de mesure des rebonds du C172 (US-131, tools/rebonds-c172-mesure.spec.js) : hors de test:e2e et de check:full,
// lancé à la main (npx playwright test --config playwright.rebonds.config.js [--repeat-each=N] [--workers=N]). Même cadre
// que playwright.config.js (priorité basse, carte graphique détectée, verrou commun de la carte graphique pris par le
// globalSetup de la configuration de base). Relevés dans mesures/rebonds/ (ignoré par git) : un lancement de la
// configuration de base vide test-results/ en entier.
import base from './playwright.config.js';

export default { ...base, testDir: 'tools', testIgnore: [], testMatch: ['**/rebonds-c172-mesure.spec.js'], outputDir: 'test-results/rebonds-playwright',
    reporter: [['list']], projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
