// Banc de l'envoi du rapport quand Turnstile est bloqué, sans réponse ou lent sous charge (US-172, enquête du 20/12/2026,
// tools/turnstile-mesure.spec.js) : hors de test:e2e et de check:full, lancé à la main
// (npx playwright test --config playwright.turnstile.config.js --workers=1 [--project=chromium|webkit-iphone]).
// Même cadre que playwright.config.js (priorité basse, carte graphique détectée, verrou commun de la carte graphique pris
// par le globalSetup de la configuration de base). Relevés dans mesures/turnstile/ (ignoré par git).
import base from './playwright.config.js';
import { iphoneUse } from './tests/e2e/webkit-iphone.js';

export default { ...base, testDir: 'tools', testIgnore: [], testMatch: ['**/turnstile-mesure.spec.js'], outputDir: 'test-results/turnstile-playwright',
    reporter: [['list']], fullyParallel: false,
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }, { name: 'webkit-iphone', use: { ...iphoneUse, launchOptions: {} } }] };
