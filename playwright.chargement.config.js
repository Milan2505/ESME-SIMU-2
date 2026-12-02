// Chargement robuste (02/12/2026) : npm run test:chargement. Même cadre que playwright.config.js, un seul fichier
// (tests/e2e/chargement-robuste.spec.js), serveur de test avec réseau simulé : lien 4G partagé (ESME_NET_RATE, 1,1 Mo/s
// par défaut), latence 60 ms, 1 % des réponses coupées en cours de transfert, 0,5 % en erreur 503 (variables
// d'environnement du même nom pour les changer). Nombre de chargements : ESME_LOADS (50 par défaut).
import process from 'node:process';
import base from './playwright.config.js';

const NET = {
    ESME_NET_RATE: process.env.ESME_NET_RATE ?? String(1.1e6),
    ESME_NET_LATENCY: process.env.ESME_NET_LATENCY ?? '60',
    ESME_NET_DROP: process.env.ESME_NET_DROP ?? '0.01',
    ESME_NET_ERROR: process.env.ESME_NET_ERROR ?? '0.005',
};

export default {
    ...base,
    testIgnore: [],
    testMatch: ['**/chargement-robuste.spec.js'],
    workers: 1,
    // (un clic ou une navigation qui ne peut aboutir échoue au bout d'un délai, avec un relevé, au lieu d'attendre sans
    // fin : le 02/12/2026, une feuille de style en 503 laissait le bouton Vol libre inutilisable, test figé)
    use: { ...base.use, actionTimeout: 120_000, navigationTimeout: 240_000 },
    projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
    webServer: { ...base.webServer, env: { ...base.webServer.env, ...NET } },
};
