// Images du premier vol (tests/e2e/images-vol.spec.js, 05/12/2026) : npm run test:images. Durées d'image en temps réel :
// UN simulateur à la fois (workers: 1) et poste libre (le banc attend la fin de tout autre banc : tests/e2e/poste-libre.js),
// d'où un lancement à part de test:e2e (3 simulateurs en parallèle partagent la carte graphique). Même cadre que
// playwright.config.js pour le reste (priorité basse, carte graphique détectée, sinon SwiftShader).
// Verrou commun de la carte graphique (tools/verrou-gpu.mjs) pris pour tout le lancement (globalSetup
// tests/e2e/verrou-gpu-setup.js, rendu en fin de lancement) : aucun autre banc de mesure sur la carte graphique pendant.
// Projets : chromium (profils ordinateur et iPhone) ; webkit-iphone (profil iPhone dans WebKit : durées non fidèles sous
// Windows, voir le test et docs/images-premier-vol.md).
import base from './playwright.config.js';
import { iphoneUse } from './tests/e2e/webkit-iphone.js';

export default {
    ...base, testIgnore: [], testMatch: ['**/images-vol.spec.js'], workers: 1, fullyParallel: false,
    globalSetup: './tests/e2e/verrou-gpu-setup.js',
    projects: [
        { name: 'chromium', use: { browserName: 'chromium' } },
        { name: 'webkit-iphone', use: { ...iphoneUse, launchOptions: {} } },
    ],
};
