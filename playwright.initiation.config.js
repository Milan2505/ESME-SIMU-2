// Initiation complète sur le modèle réaliste (tests/e2e/initiation.spec.js, ~15 min) : npm run test:initiation. Même
// cadre que playwright.config.js, ce seul fichier de test.
import base from './playwright.config.js';

// (Chromium seulement : les projets de base filtrent leurs fichiers, initiation.spec.js en est exclu)
export default { ...base, testIgnore: [], testMatch: '**/initiation.spec.js', projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
