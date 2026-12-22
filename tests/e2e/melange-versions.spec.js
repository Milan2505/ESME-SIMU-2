// Mélange de versions après une mise en ligne (US-173, 21/12/2026 ; banc d'origine : tools/banc-melange-versions.mjs).
// Rapport iPhone v1095 : la page rechargée pour la mise à jour exécutait `Version.js` et `WorldLoading.js` neufs avec
// `Graphics.js` ancien. Cause mesurée : WebKit réutilise sans les redemander les modules préchargés (modulepreload) de la
// page d'avant ; Chromium, avant max-age, toutes ses copies (sauf Version.js). Remède : adresses des modules marquées de
// l'empreinte de leur contenu (index.html, tools/asset-hashes.mjs), service worker qui les garde et refuse une empreinte
// fausse, filet au démarrage (js/VersionMix.js).
// Serveur propre au test, comme GitHub Pages (Cache-Control: max-age, Last-Modified et ETag communs à la mise en ligne,
// 304) : version N = la copie servie telle quelle ; version N+1 = la même avec un module préchargé (js/Graphics.js) et un
// module non préchargé (js/sim/WorldLoading.js) modifiés ensemble (export ESME_BANC = 'B') et js/Version.js + 1 ;
// index.html de N+1 refait par tools/asset-hashes.mjs de la copie servie, s'il sait le faire (sur main : inchangé).
// ESME_BANC_RACINE : autre copie servie (mesure de main, avant le remède : rouge). ESME_BANC_SANS_PRELOAD=1 : préchargements
// des modules du jeu retirés d'index.html (essai du rôle de modulepreload). Projets webkit-iphone et chromium.
// Mesures (temps jusqu'au menu, demandes de modules) : test-results/melange-versions-<projet>.json
import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { iphoneUse, iphoneInit } from './webkit-iphone.js';

const ROOT = resolve(process.env.ESME_BANC_RACINE ?? fileURLToPath(new URL('../..', import.meta.url)));
const MAX_AGE = 30;   // s (GitHub Pages : 600 ; mis à l'échelle comme le banc : rechargement en fraction de max-age)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
    '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
    '.flac': 'audio/flac', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.gz': 'application/gzip',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain', '.csv': 'text/csv; charset=utf-8' };
const sha10 = (bytes) => createHash('sha1').update(bytes).digest('hex').slice(0, 10);
const MARK = "\n// (banc US-173 : version N+1)\nexport const ESME_BANC = 'B';\n";

// Les deux versions servies
async function versions() {
    const read = (path) => readFileSync(join(ROOT, path));
    const versionA = Number(/VERSION\s*=\s*(\d+)/.exec(read('js/Version.js').toString())[1]);
    const B = new Map([
        ['js/Graphics.js', Buffer.concat([read('js/Graphics.js'), Buffer.from(MARK)])],
        ['js/sim/WorldLoading.js', Buffer.concat([read('js/sim/WorldLoading.js'), Buffer.from(MARK)])],
        ['js/Version.js', Buffer.from(read('js/Version.js').toString().replace(/VERSION\s*=\s*\d+/, `VERSION = ${versionA + 1}`))],
    ]);
    const tool = join(ROOT, 'tools', 'asset-hashes.mjs');
    const hashes = existsSync(tool) ? await import(pathToFileURL(tool).href) : {};
    let indexB = read('index.html').toString();
    if (hashes.withModuleHashes && hashes.moduleHashes) {
        const modules = hashes.moduleHashes(ROOT);
        for (const [path, body] of B) modules[path] = sha10(body);
        indexB = hashes.withModuleHashes(indexB, modules, versionA + 1);
    }
    B.set('index.html', Buffer.from(indexB));
    return { versionA, versionB: versionA + 1, B };
}

// Serveur « GitHub Pages » à deux versions ; deploy({ lagMs }) : N+1 en ligne, modules de js/ encore servis dans leur
// version N pendant lagMs (fenêtre de la mise en ligne : index.html neuf, modules pas encore propagés)
async function pagesServer(B, { mixVersionJs = null } = {}) {
    let phase = 'A', deployedAt = Math.floor(Date.now() / 1000) - 3600, lagUntil = 0;
    const log = [];
    const t0 = Date.now();
    const server = createServer((request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const path = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
        const lagging = Date.now() < lagUntil && path.endsWith('.js') && path !== 'index.html';
        let body = phase === 'B' && !lagging ? B.get(path) : null;
        if (path === 'js/Version.js' && mixVersionJs !== null) body = Buffer.from(readFileSync(join(ROOT, path)).toString().replace(/VERSION\s*=\s*\d+/, `VERSION = ${mixVersionJs}`));
        if (!body) {
            const file = join(ROOT, path);
            if (!file.startsWith(ROOT) || path.startsWith('.git') || !existsSync(file) || statSync(file).isDirectory()) {
                response.writeHead(404, { 'Cache-Control': `max-age=${MAX_AGE}` });
                response.end();
                return;
            }
            body = readFileSync(file);
        }
        // (essai du rôle de modulepreload, réserve du relecteur : ESME_BANC_SANS_PRELOAD=1, préchargements des modules du jeu
        // retirés des deux versions d'index.html ; sur main, WebKit ne mélange plus)
        if (path === 'index.html' && process.env.ESME_BANC_SANS_PRELOAD === '1') {
            body = Buffer.from(body.toString().replace(/[ \t]*<link rel="modulepreload" href="(?:\.\/)?(?:js\/[^"]+|simulator\.js[^"]*)">\r?\n/g, ''));
        }
        const etag = `"${deployedAt.toString(16)}-${body.length.toString(16)}"`;
        const lastModified = new Date(deployedAt * 1000).toUTCString();
        const notModified = request.headers['if-none-match']?.split(',').map((s) => s.trim()).includes(etag)
            || (!request.headers['if-none-match'] && request.headers['if-modified-since'] && Date.parse(request.headers['if-modified-since']) >= deployedAt * 1000);
        if (/^(js\/|simulator\.js|index\.html|sw\.js)/.test(path)) log.push({ t: Date.now() - t0, path, query: url.search, status: notModified ? 304 : 200 });
        if (notModified) {
            response.writeHead(304, { 'Cache-Control': `max-age=${MAX_AGE}`, ETag: etag, 'Last-Modified': lastModified });
            response.end();
            return;
        }
        response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': `max-age=${MAX_AGE}`,
            'Last-Modified': lastModified, ETag: etag, 'Content-Length': body.length });
        response.end(request.method === 'HEAD' ? undefined : body);
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    return {
        base: `http://localhost:${server.address().port}`, log, now: () => Date.now() - t0,
        deploy: ({ lagMs = 0 } = {}) => { phase = 'B'; deployedAt = Math.floor(Date.now() / 1000); lagUntil = Date.now() + lagMs; },
        close: () => new Promise((ok) => server.close(ok)),
    };
}

async function newPage(browser, browserName, { serviceWorkers = 'allow' } = {}) {
    const options = browserName === 'webkit' ? { ...iphoneUse } : { viewport: { width: 1280, height: 720 } };
    delete options.browserName;
    const context = await browser.newContext({ ...options, serviceWorkers });
    if (browserName === 'webkit') await context.addInitScript(iphoneInit);
    await context.addInitScript(() => { try { localStorage.setItem('guide-plein-ecran', '0'); } catch { /* indisponible */ } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
}

// Menu atteint ; rend le temps depuis le début de la navigation (ms)
async function waitMenu(page, timeout = 240_000) {
    await page.waitForFunction(() => window.esmeStarted === true && window.__sim?.phase === 'menu' && !window.__esmeAvantRechargement, null, { timeout, polling: 100 });
    return page.evaluate(() => Math.round(performance.now()));
}
// (MainMenu.installUpdate : location.replace ; lancé après le retour de evaluate, sinon WebKit détruit le contexte avant la
// réponse : « Execution context was destroyed » ; page d'avant marquée, pour que waitMenu attende la nouvelle)
const reload = (page) => page.evaluate(() => {
    window.__esmeAvantRechargement = true;
    setTimeout(() => location.replace(location.pathname + location.search), 0);
});

// Ce que la page exécute vraiment (import() rend l'instance déjà chargée, à l'adresse de la carte d'import)
function executed(page) {
    return page.evaluate(async () => {
        const g = await import('/js/Graphics.js'), w = await import('/js/sim/WorldLoading.js'), v = await import('/js/Version.js');
        return { graphics: g.ESME_BANC ?? 'A', worldLoading: w.ESME_BANC ?? 'A', version: v.VERSION,
            controleur: Boolean(navigator.serviceWorker?.controller) };
    });
}

// (fichier relu avant chaque écriture : les tests tournent dans plusieurs workers, chacun avec son module ; avant, le
// dernier worker effaçait les mesures des autres ; passages répétés (--repeat-each) : n° du passage dans la clé)
function noter(info, key, value) {
    mkdirSync('test-results', { recursive: true });
    const file = join('test-results', `melange-versions-${info.project.name}${process.env.ESME_BANC_RACINE ? '-reference' : ''}${process.env.ESME_BANC_SANS_PRELOAD === '1' ? '-sans-preload' : ''}.json`);
    let mesures = {};
    try { mesures = JSON.parse(readFileSync(file, 'utf8')); } catch { /* premier relevé */ }
    mesures[info.repeatEachIndex ? `${key} #${info.repeatEachIndex}` : key] = value;
    writeFileSync(file, JSON.stringify(mesures, null, 1));
}

// Partie d'avant chargée (première visite : service worker installé ; puis page contrôlée), mise en ligne à 0,58 max-age
// (cas du rapport : 350 s sur 600), rechargement de mise à jour à `reloadAt` fois max-age : chaque module exécuté est N+1
async function updateCase(browser, browserName, reloadAt, info) {
    const { versionB, B } = await versions();
    const server = await pagesServer(B);
    const { context, page, errors } = await newPage(browser, browserName);
    try {
        await page.goto(`${server.base}/?test=1&sw=1`);
        await waitMenu(page);
        await reload(page);
        await waitMenu(page);
        const loadedAt = Date.now();
        // (partie d'avant « pas calme » : la mise à jour n'est pas installée d'elle-même, comme en vol)
        await page.evaluate((v) => sessionStorage.setItem('esme-mise-a-jour-tentee', JSON.stringify({ v, le: Date.now() })), versionB);
        await page.waitForTimeout(Math.max(0, loadedAt + 0.58 * MAX_AGE * 1000 - Date.now()));
        server.deploy();
        await page.waitForTimeout(Math.max(0, loadedAt + reloadAt * MAX_AGE * 1000 - Date.now()));
        const reloadT = server.now();
        await reload(page);
        await waitMenu(page);
        const after = await executed(page);
        const requested = server.log.filter((e) => e.t >= reloadT && e.path.endsWith('.js')).length;
        noter(info, `mise a jour a ${reloadAt} max-age`, { ...after, modulesDemandes: requested, erreurs: errors.slice(0, 3) });
        expect(after.controleur, 'page contrôlée par le service worker').toBe(true);
        expect(after, 'chaque module exécuté est celui de N+1').toMatchObject({ graphics: 'B', worldLoading: 'B', version: versionB });
    } finally {
        await context.close();
        await server.close();
    }
}

test.describe('mélange de versions après une mise en ligne (US-173)', () => {
    test('WebKit : rechargement de mise à jour 1 fois max-age après le chargement, chaque module exécuté est N+1', async ({ browser, browserName }, info) => {
        test.skip(browserName !== 'webkit', 'projet webkit-iphone');
        await updateCase(browser, browserName, 1, info);
    });

    test('WebKit : rechargement de mise à jour 2,5 fois max-age après le chargement (cas du rapport), chaque module exécuté est N+1', async ({ browser, browserName }, info) => {
        test.skip(browserName !== 'webkit', 'projet webkit-iphone');
        await updateCase(browser, browserName, 2.5, info);
    });

    test('Chromium : rechargement de mise à jour dans les 10 min (0,35 max-age), chaque module exécuté est N+1', async ({ browser, browserName }, info) => {
        test.skip(browserName !== 'chromium', 'projet chromium');
        await updateCase(browser, browserName, 0.35, info);
    });

    // Réserve du relecteur : fenêtre juste après la mise en ligne (index.html neuf, modules pas encore propagés : tâche
    // « deploy » de GitHub Pages, médiane 17 s, tools/mesure-fenetre-mise-en-ligne.mjs). Le service worker refuse l'ancienne
    // version sous la nouvelle empreinte, réessaie, et la page démarre sur N+1 sans mélange
    test('fenêtre de la mise en ligne : index.html neuf, modules anciens pendant 17 s, la page démarre sur N+1 sans mélange', async ({ browser, browserName }, info) => {
        test.skip(browserName !== 'chromium', 'projet chromium (WebKit : même service worker)');
        const { versionB, B } = await versions();
        const server = await pagesServer(B);
        const { context, page } = await newPage(browser, browserName);
        try {
            await page.goto(`${server.base}/?test=1&sw=1`);
            await waitMenu(page);
            await reload(page);
            await waitMenu(page);
            await page.evaluate((v) => sessionStorage.setItem('esme-mise-a-jour-tentee', JSON.stringify({ v, le: Date.now() })), versionB);
            server.deploy({ lagMs: 17_000 });
            const t = Date.now();
            await reload(page);
            await waitMenu(page);
            const after = await executed(page);
            const refused = server.log.filter((e) => e.path === 'js/Graphics.js').length;
            noter(info, 'fenetre de mise en ligne 17 s', { ...after, menuApres: Date.now() - t, demandesGraphics: refused,
                relances: await page.evaluate(() => sessionStorage.getItem('esme-relance')) });
            expect(after).toMatchObject({ graphics: 'B', worldLoading: 'B', version: versionB });
        } finally {
            await context.close();
            await server.close();
        }
    });

    // Critère 5 : page démarrée deux fois sans mise en ligne, service worker actif : aucun module à empreinte redemandé au
    // serveur ; temps jusqu'au menu relevé (avant / après : ESME_BANC_RACINE)
    test('deux démarrages sans mise en ligne : aucun module de js/ redemandé au serveur, temps jusqu\'au menu relevé', async ({ browser, browserName }, info) => {
        const { B } = await versions();
        const server = await pagesServer(B);
        const { context, page } = await newPage(browser, browserName);
        try {
            await page.goto(`${server.base}/?test=1&sw=1`);
            const premier = await waitMenu(page);
            await reload(page);
            const deuxieme = await waitMenu(page);
            const t = server.now();
            await reload(page);
            const troisieme = await waitMenu(page);
            // (modules du jeu demandés au serveur par le troisième démarrage : tous, pour la mesure avant / après ; à empreinte,
            // pour le critère ; les workers et la relecture de js/Version.js par MainMenu.checkVersion restent sans empreinte)
            const modules = server.log.filter((e) => e.t >= t && /^(js\/.+|simulator)\.js$/.test(e.path));
            const hashed = modules.filter((e) => e.query.includes('h='));
            const index = readFileSync(join(ROOT, 'index.html'));
            const mapped = await page.evaluate(() => Object.keys(JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports)
                .filter((k) => /^\.\/(js\/.+|simulator)\.js$/.test(k)).length);
            const { gzipSync } = await import('node:zlib');
            noter(info, 'demarrages sans mise en ligne', { menuMs: [premier, deuxieme, troisieme], modulesDemandes: modules.length,
                modulesAEmpreinteDemandes: hashed.length, modulesCarteImport: mapped,
                exemples: modules.slice(0, 8).map((e) => `${e.path}${e.query} ${e.status}`), indexOctets: index.length, indexGzip: gzipSync(index).length });
            expect(mapped, 'modules de js/ à empreinte dans la carte d\'import').toBeGreaterThan(150);
            expect(hashed.map((e) => `${e.path}${e.query} ${e.status}`), 'modules à empreinte servis par le service worker').toEqual([]);
        } finally {
            await context.close();
            await server.close();
        }
    });

    // Critère 4 : mélange qui passerait malgré tout (sans service worker : Version.js d'une autre version sous la bonne
    // adresse) : anomalie melange-versions, message, rechargement ; même mélange au rechargement : « Fermez puis rouvrez »
    test('filet : mélange au démarrage, anomalie notée, rechargement, puis « Fermez puis rouvrez le simulateur »', async ({ browser, browserName }) => {
        test.skip(browserName !== 'chromium', 'projet chromium');
        const { versionA, B } = await versions();
        const server = await pagesServer(B, { mixVersionJs: versionA - 1 });
        const { context, page } = await newPage(browser, browserName, { serviceWorkers: 'block' });
        try {
            await page.goto(`${server.base}/?test=1`);
            const box = page.locator('#melange-versions');
            await expect(box).toContainText('Une mise à jour est en cours d\'installation');
            await expect(box).toHaveAttribute('data-recharge', '1');
            const first = await page.evaluate(() => window.__sim?.anomalies?.entries?.find((e) => e.type === 'melange-versions')?.valeurs ?? null);
            if (first) expect(first).toEqual({ page: versionA, code: versionA - 1 });
            // (rechargement propre par le jeu, puis même mélange)
            await page.waitForFunction(() => document.getElementById('melange-versions')?.dataset.recharge === '0', null, { timeout: 120_000 });
            await expect(page.locator('#melange-versions')).toContainText('Fermez puis rouvrez le simulateur pour finir la mise à jour');
            await page.waitForFunction(() => window.__sim?.anomalies?.entries?.some((e) => e.type === 'melange-versions'), null, { timeout: 120_000 });
            const seen = await page.evaluate(() => ({
                anomalie: window.__sim.anomalies.entries.find((e) => e.type === 'melange-versions'),
                journal: window.__sim.journal.report(),
            }));
            expect(seen.anomalie.gravite).toBe('grave');
            expect(seen.anomalie.valeurs).toEqual({ page: versionA, code: versionA - 1, deja: true });
            expect(seen.journal).toContain('melange-versions');
            expect(seen.journal).toContain('ANOMALIE melange-versions');
            await page.waitForTimeout(4000);
            expect(await page.evaluate(() => document.getElementById('melange-versions')?.dataset.recharge), 'pas de boucle de rechargements').toBe('0');
        } finally {
            await context.close();
            await server.close();
        }
    });
});
