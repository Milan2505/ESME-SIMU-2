// Banc de mesure de l'entrée en vol pour « pas-manques » (US-010, tests/e2e/pas-manques-mesure.spec.js) : hors de
// test:e2e et de check:full, lancé à la main (npx playwright test --config playwright.pas-manques.config.js
// [--repeat-each=N] [--workers=N]). Même cadre que playwright.config.js (priorité basse, carte graphique détectée, verrou
// commun de la carte graphique pris par le globalSetup de la configuration de base).
import base from './playwright.config.js';

export default { ...base, testIgnore: [], testMatch: ['**/pas-manques-mesure.spec.js'], projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
