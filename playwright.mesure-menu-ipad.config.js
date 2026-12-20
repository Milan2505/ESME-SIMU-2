// Banc de la première image 3D du menu au profil iPad (US-166, tools/mesure-menu-ipad.spec.js) : hors de test:e2e et de
// check:full, lancé à la main (npx playwright test --config playwright.mesure-menu-ipad.config.js [--repeat-each=N]
// [--workers=N]). Même cadre que playwright.config.js (priorité basse, carte graphique détectée, verrou commun de la carte
// graphique pris par le globalSetup de la configuration de base). Relevés dans mesures/us166/ (ignoré par git).
import base from './playwright.config.js';

export default { ...base, testDir: 'tools', testIgnore: [], testMatch: ['**/mesure-menu-ipad.spec.js'], outputDir: 'test-results/mesure-menu-ipad',
    reporter: [['list']], projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
