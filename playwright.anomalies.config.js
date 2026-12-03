// Diagnostic en temps réel : aucune fausse alerte sur 10 min de vol normal par carte et par préréglage
// (tests/e2e/anomalies-vol.spec.js) : npm run test:anomalies. Même cadre que playwright.config.js (3 simulateurs au plus,
// priorité basse, carte graphique détectée, sinon SwiftShader).
import base from './playwright.config.js';

export default { ...base, testIgnore: [], testMatch: ['**/anomalies-vol.spec.js'], projects: [{ name: 'chromium', use: { browserName: 'chromium' } }] };
