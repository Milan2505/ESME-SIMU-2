// Tests de bout en bout (npm run test:e2e) : Chromium sans fenêtre, sur la carte graphique si le poste en a une, sinon
// WebGL logiciel (SwiftShader), fichiers servis par tests/e2e/server.js sans aucun accès réseau. Lents (quelques minutes) : voir CLAUDE.md
// PC utilisable pendant les tests (01/12/2026) : 3 simulateurs au plus, processus à priorité basse (keep-awake.js) ;
// rendu : carte graphique détectée ou SwiftShader (ESME_E2E_GPU=0 pour l'imposer), références d'images à part (-gpu)
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';
import { iphoneUse } from './tests/e2e/webkit-iphone.js';
import { chooseRendering, GPU_ARGS, SWIFTSHADER_ARGS } from './tests/e2e/gpu-detect.js';
import { e2eWorkers } from './tests/e2e/workers.js';

// Port du serveur de test : un port libre propre à chaque lancement (choisi par le système : port 0), pour que deux
// lancements Playwright simultanés ne partagent plus un serveur (avant, port fixe 8765 et reuseExistingServer : la fin
// du premier lancement coupait le serveur du second). Choisi une fois par le processus principal ; les workers, lancés
// ensuite, héritent de la variable d'environnement et relisent le même port
process.env.ESME_E2E_PORT ||= execFileSync(process.execPath, ['-e',
    "const s = require('net').createServer().listen(0, '127.0.0.1', () => { process.stdout.write(String(s.address().port)); s.close(); });"],
{ encoding: 'utf8' }).trim();
const PORT = Number(process.env.ESME_E2E_PORT);

// Rendu (02/12/2026) : vraie carte graphique par défaut quand Chromium en trouve une (Direct3D 11 par ANGLE, sans fenêtre :
// bien plus rapide, le processeur reste libre), SwiftShader sinon (WebGL logiciel) ; ESME_E2E_GPU=0 impose SwiftShader,
// ESME_E2E_GPU=1 la carte graphique. Détection une fois, dans le processus principal (tests/e2e/gpu-detect.js) ; le
// mode choisi est écrit au lancement
const RENDERING = chooseRendering();
if (!process.env.TEST_WORKER_INDEX) console.log(`[e2e] Rendu : ${RENDERING.message}`);
const GPU = RENDERING.gpu;

export default defineConfig({
    testDir: 'tests/e2e',
    // Priorité basse, pas de mise en veille du poste (Windows), et verrou commun de la carte graphique pour tout lancement,
    // toutes configurations (tests/e2e/verrou-gpu-setup.js : deux lancements simultanés s'attendent, 11/12/2026)
    globalSetup: './tests/e2e/verrou-gpu-setup.js',
    // Initiations complètes (Campagne, Provence, tour de piste de nuit) : à part, npm run test:initiation (playwright.initiation.config.js)
    // Images du premier vol (durées d'image, mesurées seul sur le poste) : à part, npm run test:images (playwright.images.config.js)
    // Test de fumée en ligne (US-009, site publié) : à part, npm run test:fumee (playwright.fumee.config.js)
    testIgnore: ['**/initiation.spec.js', '**/initiation-provence.spec.js', '**/initiation-nuit.spec.js', '**/chargement-robuste.spec.js', '**/anomalies-vol.spec.js', '**/images-vol.spec.js', '**/pas-manques-mesure.spec.js', '**/fumee.spec.js'],
    // Délais : les attentes des tests comptent en temps simulé (tests/e2e/sim-time.js, 25/11/2026) ; le délai par test
    // n'est qu'un filet contre un simulateur figé (sous charge, une image peut prendre plusieurs secondes)
    timeout: 60 * 60_000,
    expect: { timeout: 120_000 },     // interface (menus, fenêtres) : suit les images, lentes sous charge
    fullyParallel: true,
    // Simulateurs en parallèle : au plus 3, jamais plus du quart des cœurs logiques (01/12/2026, PC utilisable pendant les
    // tests). Avant : un par cœur physique (moitié des cœurs logiques, 10 sur 20) : processeur saturé, poste inutilisable,
    // et chaque test si lent (WebGL logiciel à plusieurs fils par page) que check:full durait 35 à 56 min et que les
    // parcours iPhone dépassaient leur délai de chargement. Avant le 20/11/2026 : un par cœur logique, pire encore
    // ESME_E2E_WORKERS=N (06/12/2026) : autre nombre, sans la limite du quart des cœurs (tests/e2e/workers.js)
    workers: e2eWorkers(process.env, availableParallelism(), process.env.TEST_WORKER_INDEX ? () => {} : console.warn),
    retries: 0,
    reporter: [['list'], ['html', { open: 'never' }]],
    outputDir: 'test-results',
    use: {
        baseURL: `http://localhost:${PORT}`,
        headless: true,
        viewport: { width: 1280, height: 720 },
        screenshot: 'off',
        video: 'off',
        trace: 'retain-on-failure',
        launchOptions: { args: GPU ? GPU_ARGS : SWIFTSHADER_ARGS },
    },
    // (références d'images de rendu propres à chaque mode : la vraie carte graphique ne dessine pas au pixel près comme
    // SwiftShader ; suffixe -gpu, ex. dessus-gpu-chromium-win32.png)
    ...(GPU ? { snapshotPathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-gpu{-projectName}{-snapshotSuffix}{ext}' } : {}),
    // Chromium (ordinateur) : tous les scénarios sauf le parcours iPhone ; webkit-iphone : WebKit, profil iPhone 13
    // (tests/e2e/webkit-iphone.js), le parcours iPhone seulement (mémoire sous le budget, voir iphone.spec.js), la
    // postcombustion du F-15, l'entrée dans la carte Mer sur iPad (entree-carte.spec.js, aussi sous Chromium) et la baisse
    // de qualité automatique en vol sur iPad (qualite-vol-ipad.spec.js, aussi sous Chromium), l'instantané d'une anomalie grave
    // (instantane-ipad.spec.js : iPad sous Chromium, iPhone sous WebKit), le chargement de la page au profil iPad
    // (chargement-ipad.spec.js, US-149, aussi sous Chromium), l'envoi du rapport au relais (rapport-relais.spec.js, US-172 :
    // fichier sur un bouton séparé sur iOS, Turnstile coupé, sans réponse ou lent ; aussi sous Chromium), le mélange de versions après une mise en ligne
    // (melange-versions.spec.js, US-173, aussi sous Chromium), le choix Auto de Paramètres > Qualité
    // (qualite-auto.spec.js, US-175, aussi sous Chromium). Mêmes
    // workers pour les deux projets
    projects: [
        { name: 'chromium', use: { browserName: 'chromium' }, testIgnore: ['**/initiation.spec.js', '**/initiation-provence.spec.js', '**/initiation-nuit.spec.js', '**/iphone.spec.js', '**/parcours-iphone.spec.js', '**/chargement-robuste.spec.js', '**/anomalies-vol.spec.js', '**/images-vol.spec.js', '**/pas-manques-mesure.spec.js', '**/fumee.spec.js'] },
        { name: 'webkit-iphone', use: { ...iphoneUse, launchOptions: {} }, testMatch: ['**/iphone.spec.js', '**/parcours-iphone.spec.js', '**/f15-postcombustion.spec.js', '**/entree-carte.spec.js', '**/qualite-vol-ipad.spec.js', '**/instantane-ipad.spec.js', '**/chargement-ipad.spec.js', '**/rapport-relais.spec.js', '**/melange-versions.spec.js', '**/qualite-auto.spec.js'] },
    ],
    webServer: { command: 'node tests/e2e/server.js', env: { PORT: String(PORT) }, port: PORT, reuseExistingServer: false, timeout: 30_000 },
});
