// Configuration de la mesure tools/mesure-resolution-ipad.spec.js (hors de test:e2e) : celle des tests de bout en bout
// (serveur de test, rendu sur la carte graphique ou SwiftShader, priorité basse), Chromium seul, une page à la fois.
// Lancer depuis la racine de la copie : npx playwright test --config=tools/mesure-resolution-ipad.config.mjs
import base from '../playwright.config.js';

export default {
    ...base,
    testDir: '.',
    globalSetup: '../tests/e2e/keep-awake.js',
    testMatch: ['mesure-resolution-ipad.spec.js'],
    testIgnore: [],
    outputDir: '../test-results/mesure-resolution-ipad',
    reporter: 'line',
    workers: 1,
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
    webServer: { ...base.webServer, cwd: '..' },
};
