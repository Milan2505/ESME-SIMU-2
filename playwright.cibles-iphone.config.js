// US-184 : mesure des cibles de rendu du parcours iPhone (tools/mesure-cibles-iphone.spec.js), WebKit au profil iPhone,
// un simulateur, sans jugement (relevé seulement). Hors de test:e2e et de check:full.
//   npx playwright test --config playwright.cibles-iphone.config.js
import base from './playwright.config.js';
import { iphoneUse } from './tests/e2e/webkit-iphone.js';

export default {
    ...base, testDir: 'tools', testIgnore: [], testMatch: ['**/mesure-cibles-iphone.spec.js'], workers: 1, fullyParallel: false,
    reporter: [['list']],
    projects: [{ name: 'webkit-iphone', use: { ...iphoneUse, launchOptions: {} } }],
};
