// Initiation complète sur le modèle réaliste, carte Campagne (tests/e2e/initiation.spec.js) et carte Provence à LFMA
// (tests/e2e/initiation-provence.spec.js), tour de piste de nuit (tests/e2e/initiation-nuit.spec.js, lot 15) :
// npm run test:initiation. Même cadre que playwright.config.js, ces fichiers
// (3 simulateurs au plus, priorité basse, carte graphique détectée, sinon SwiftShader ; ESME_E2E_GPU=0 : SwiftShader imposé).
import base from './playwright.config.js';

// (Chromium seulement : les projets de base filtrent leurs fichiers, initiation.spec.js en est exclu)
export default { ...base, testIgnore: [], testMatch: ['**/initiation.spec.js', '**/initiation-provence.spec.js', '**/initiation-nuit.spec.js'], projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
