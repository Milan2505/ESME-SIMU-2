// Tests de bout en bout (npm run test:e2e) : Chromium sans fenêtre, WebGL logiciel (SwiftShader : pas de carte graphique
// nécessaire), fichiers servis par tests/e2e/server.js sans aucun accès réseau. Lents (quelques minutes) : voir CLAUDE.md
// PC utilisable pendant les tests (01/12/2026) : 3 simulateurs au plus, processus à priorité basse (keep-awake.js) ;
// ESME_E2E_GPU=1 : Chromium sur la vraie carte graphique (lancements à la main), références d'images à part (-gpu)
import { execFileSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';
import { iphoneUse } from './tests/e2e/webkit-iphone.js';

// Port du serveur de test : un port libre propre à chaque lancement (choisi par le système : port 0), pour que deux
// lancements Playwright simultanés ne partagent plus un serveur (avant, port fixe 8765 et reuseExistingServer : la fin
// du premier lancement coupait le serveur du second). Choisi une fois par le processus principal ; les workers, lancés
// ensuite, héritent de la variable d'environnement et relisent le même port
process.env.ESME_E2E_PORT ||= execFileSync(process.execPath, ['-e',
    "const s = require('net').createServer().listen(0, '127.0.0.1', () => { process.stdout.write(String(s.address().port)); s.close(); });"],
{ encoding: 'utf8' }).trim();
const PORT = Number(process.env.ESME_E2E_PORT);

// Rendu : WebGL logiciel par défaut (SwiftShader, même image sur tout poste : tests automatiques) ; ESME_E2E_GPU=1 : vraie
// carte graphique (Direct3D 11 par ANGLE, sans fenêtre : le Chromium sans fenêtre de Playwright la voit), pour les
// lancements à la main sur un PC : bien plus rapide, le processeur reste libre
const GPU = process.env.ESME_E2E_GPU === '1';
// (--in-process-gpu : rendu WebGL dans le processus du navigateur, qui hérite de la priorité basse, voir keep-awake.js.
// Sous Windows, Chromium relève de lui-même son processus GPU au-dessus de la normale (priorité 10, relevé du 01/12/2026) :
// avec SwiftShader, c'est lui qui dessine tout sur le processeur, il échappait à la priorité basse et prenait la main
// sur le poste)
const COMMON_ARGS = ['--ignore-gpu-blocklist', '--in-process-gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
const SWIFTSHADER_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...COMMON_ARGS];
const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', ...COMMON_ARGS];

export default defineConfig({
    testDir: 'tests/e2e',
    globalSetup: './tests/e2e/keep-awake.js',   // pas de mise en veille du poste pendant les tests (Windows)
    // Initiations complètes (Campagne et Provence) : à part, npm run test:initiation (playwright.initiation.config.js)
    testIgnore: ['**/initiation.spec.js', '**/initiation-provence.spec.js'],
    // Délais : les attentes des tests comptent en temps simulé (tests/e2e/sim-time.js, 25/11/2026) ; le délai par test
    // n'est qu'un filet contre un simulateur figé (sous charge, une image peut prendre plusieurs secondes)
    timeout: 60 * 60_000,
    expect: { timeout: 120_000 },     // interface (menus, fenêtres) : suit les images, lentes sous charge
    fullyParallel: true,
    // Simulateurs en parallèle : au plus 3, jamais plus du quart des cœurs logiques (01/12/2026, PC utilisable pendant les
    // tests). Avant : un par cœur physique (moitié des cœurs logiques, 10 sur 20) : processeur saturé, poste inutilisable,
    // et chaque test si lent (WebGL logiciel à plusieurs fils par page) que check:full durait 35 à 56 min et que les
    // parcours iPhone dépassaient leur délai de chargement. Avant le 20/11/2026 : un par cœur logique, pire encore
    workers: Math.min(3, Math.max(1, Math.floor(availableParallelism() / 4))),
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
    // (tests/e2e/webkit-iphone.js), le parcours iPhone seulement (mémoire sous le budget, voir iphone.spec.js). Mêmes
    // workers pour les deux projets
    projects: [
        { name: 'chromium', use: { browserName: 'chromium' }, testIgnore: ['**/initiation.spec.js', '**/initiation-provence.spec.js', '**/iphone.spec.js'] },
        { name: 'webkit-iphone', use: { ...iphoneUse, launchOptions: {} }, testMatch: '**/iphone.spec.js' },
    ],
    webServer: { command: 'node tests/e2e/server.js', env: { PORT: String(PORT) }, port: PORT, reuseExistingServer: false, timeout: 30_000 },
});
