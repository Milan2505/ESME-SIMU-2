// Outils communs des mesures du menu principal (tools/mesure-*.mjs) : Chromium de Playwright AVEC fenêtre, sur la vraie
// carte graphique (ANGLE / Direct3D 11), joueur ordinaire (pas de ?test=1 : qualité par défaut de l'ordinateur, « Haut »),
// réseau coupé sauf le serveur local (tests/e2e/server.js de la copie mesurée), arbres EZ-Tree servis depuis une copie
// locale à l'adresse du CDN (téléchargée une fois dans test-results/mesure-menu/cdn), service worker bloqué,
// Math.random à graine. Rien de tout cela n'est publié (outillage, comme package.json).
//
// Copie mesurée : un dossier qui contient le site (la copie de travail, ou une version extraite par
// tools/mesure-menu-serie.mjs : git archive dans test-results/mesure-menu/<nom>, node_modules relié par une jonction).
// Résultats, traces et captures : test-results/mesure-menu/ (non suivi par git).
// Verrou commun de la carte graphique (tools/verrou-gpu.mjs, 05/12/2026) : pris par open() avant le premier navigateur,
// gardé jusqu'à la fin du processus (plusieurs ouvertures d'une même mesure sans trou où un autre banc s'intercale) :
// tout banc de tools/ qui passe par open() (mesure-*, scintillement, stabilité, captures, sondes…) mesure seul.
// ESME_VERROU_GPU_ATTENTE : attente au plus, en minutes (60 par défaut).
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prendreVerrouGpu } from './verrou-gpu.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = resolve(ROOT, 'test-results/mesure-menu');
const require = createRequire(resolve(ROOT, 'package.json'));
export const { chromium } = require('playwright');

export const WIDTH = 1600, HEIGHT = 900, DPR = 1.5;
const EZ_URL = 'https://cdn.jsdelivr.net/npm/@dgreenheck/ez-tree@1.1.0/build/ez-tree.es.js';   // (même adresse que js/Scenery.js)

// Options de Chromium : vraie carte graphique, fenêtre jamais considérée comme cachée (sinon images et minuteries ralenties)
export const LAUNCH = {
    headless: false,
    args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required',
        '--mute-audio', '--disable-features=CalculateNativeWinOcclusion', `--window-size=${WIDTH + 20},${HEIGHT + 140}`,
        // Plafond d'images coupé (MESURE_VSYNC=1 : le garder) : l'intervalle entre deux images ne dépend plus de l'écran
        ...(process.env.MESURE_VSYNC ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])],
};
export const CONTEXT = { viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: DPR, serviceWorkers: 'block' };

export function out(...parts) {
    const file = resolve(OUT, ...parts);
    mkdirSync(dirname(file), { recursive: true });
    return file;
}

export async function ezTree() {
    const file = out('cdn', 'ez-tree.es.js');
    if (!existsSync(file)) {
        const response = await fetch(EZ_URL);
        if (!response.ok) throw new Error(`EZ-Tree : ${response.status}`);
        writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    return readFileSync(file);
}

export async function freePort() {
    return new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => done(p)); }); });
}

// Serveur de la copie mesurée -> { url, close }. port : imposé (joueur qui revient : même origine d'un lancement à
// l'autre, sinon son localStorage, propre à chaque port, repart vide) ; sans : port libre
export async function serve(copy, port) {
    port ??= await freePort();
    const server = spawn(process.execPath, [resolve(copy, 'tests/e2e/server.js')], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
    for (let i = 0; i < 100; i++) {
        const ok = await fetch(`http://localhost:${port}/package.json`).then((r) => r.ok, () => false);
        if (ok) break;
        await new Promise((r) => setTimeout(r, 100));
    }
    return { url: `http://localhost:${port}/`, close: () => server.kill() };
}

// Navigateur et contexte : profil neuf (première visite), ou profil gardé d'un lancement à l'autre (profile : dossier ;
// caches des shaders et du navigateur chauds, comme chez un joueur qui revient)
let verrou = null;
// Verrou de la carte graphique, pris une fois par processus et gardé jusqu'à sa sortie (voir l'en-tête)
export function verrouGpu() {
    verrou ??= prendreVerrouGpu({
        nom: process.argv[1]?.split(/[\\/]/).pop() ?? 'banc', attenteMax: Number(process.env.ESME_VERROU_GPU_ATTENTE ?? 60) * 60_000,
    });
    return verrou;
}

// contextOptions : cadre de la page (par défaut CONTEXT, ordinateur ; tools/mesure-vol.mjs --telephone : iPhone)
export async function open(profile, contextOptions = CONTEXT) {
    await verrouGpu();
    if (profile) {
        const context = await chromium.launchPersistentContext(profile, { ...LAUNCH, ...contextOptions });
        return { context, close: () => context.close() };
    }
    const browser = await chromium.launch(LAUNCH);
    const context = await browser.newContext(contextOptions);
    return { context, close: async () => { await context.close(); await browser.close(); } };
}

// Page du jeu en joueur ordinaire : réseau coupé sauf le serveur local, EZ-Tree local, Math.random à graine
export async function gamePage(context) {
    const EZ = await ezTree();
    const page = context.pages()[0] ?? await context.newPage();
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'localhost') return route.continue();
        if (url.pathname.endsWith('/ez-tree.es.js')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: EZ });
        return route.abort();
    });
    // Voix de l'ordinateur (réglage du joueur, js/sim/AtcWindow.js) : le réseau coupé ici faisait échouer au chargement le
    // téléchargement des voix réalistes (Hugging Face : « Failed to fetch », message de Chromium pour route.abort()),
    // anomalie « cdn-indisponible » relevée dans chaque partie mesurée (rapports v587 à v601, envoyés par les relais tant
    // que Diagnostic.js ne reconnaissait pas un navigateur piloté). Même repli que chez un joueur hors ligne ; aucune
    // mesure de ces bancs ne porte sur les voix
    await page.addInitScript(() => { try { localStorage.setItem('atc-voix-type', 'system'); } catch { /* stockage indisponible */ } });
    await page.addInitScript(() => {
        let x = 987654321;
        Math.random = () => { x |= 0; x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    });
    return page;
}

// Fin du chargement en arrière-plan (tout ce que suit Loading.js est prêt)
export function waitLoaded(page) {
    return page.evaluate(() => new Promise((done) => {
        import('/js/Loading.js').then(({ summary }) => {
            const check = () => (summary().pending.length === 0 ? done(performance.now()) : setTimeout(check, 100));
            check();
        });
    }));
}

// Trace Chrome (CDP Tracing) : start() puis stop(fichier)
export async function tracer(context, page, categories) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Tracing.start', { transferMode: 'ReturnAsStream', traceConfig: { recordMode: 'recordContinuously', includedCategories: categories } });
    return async (file) => {
        const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
        await cdp.send('Tracing.end');
        const { stream } = await done;
        const chunks = [];
        for (;;) {
            const { data, eof, base64Encoded } = await cdp.send('IO.read', { handle: stream, size: 1 << 22 });
            chunks.push(base64Encoded ? Buffer.from(data, 'base64') : Buffer.from(data));
            if (eof) break;
        }
        await cdp.send('IO.close', { handle: stream });
        writeFileSync(file, Buffer.concat(chunks));
    };
}
