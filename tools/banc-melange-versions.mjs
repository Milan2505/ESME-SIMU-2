// Banc US-173 (mélange de versions après une mise en ligne) : un serveur qui sert deux versions du site comme GitHub
// Pages (Cache-Control: max-age, Last-Modified et ETag communs à toute la mise en ligne, réponses 304), mise en ligne au
// milieu, puis rechargement de mise à jour du jeu (location.replace, comme MainMenu.installUpdate). Relevé : version de
// chaque module réellement exécuté par la page rechargée (Graphics.js avec ou sans HudPass.warm, WorldLoading.js avec ou
// sans l'appel, Version.js), page contrôlée ou non par le service worker, requêtes vues par le serveur.
// Usage : node tools/banc-melange-versions.mjs [--navigateur=chromium|webkit|tous] [--sw=oui|non|tous]
//         [--cas=long|court|tous] [--maxage=60] [--avant=9459d4c] [--apres=9bb0880]
// Cas « long » : le cas du rapport (issue #8) mis à l'échelle de max-age : chargement à 0, mise en ligne à 0,58 max-age
// (19:05:47 - 18:59:57 = 350 s sur 600), rechargement à 2,54 max-age (19:25:22 - 18:59:57 = 1 525 s sur 600).
// Cas « court » : rechargement moins de max-age après le chargement (mise à jour installée dans les 10 min).
// Prend le verrou GPU (un seul navigateur à la fois sur le poste). Résultat : test-results/melange-versions.json
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { prendreVerrouGpu } from './verrou-gpu.mjs';
import { iphoneUse, iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const MAX_AGE = Number(arg('maxage', 60));
const AVANT = arg('avant', '9459d4c'), APRES = arg('apres', '9bb0880');
const NAVIGATEURS = arg('navigateur', 'tous') === 'tous' ? ['chromium', 'webkit'] : [arg('navigateur')];
const SW = arg('sw', 'tous') === 'tous' ? [true, false] : [arg('sw') === 'oui'];
const CAS = arg('cas', 'tous') === 'tous' ? ['long', 'court'] : [arg('cas')];
// --calme=non (par défaut) : fenêtre ouverte entre les deux chargements (MainMenu.calmMoment faux, comme en vol) : la mise à
// jour n'est pas installée d'elle-même, la version en ligne est relue toutes les minutes ; --calme=oui : menu laissé calme
// (le jeu se recharge de lui-même dès qu'il voit la nouvelle version, vers location.pathname, donc sans ?test=1)
const CALME = arg('calme', 'non') === 'oui';
const REPETITIONS = Number(arg('repetitions', 1));
const TIMINGS = { long: { deploy: 350 / 600, reload: 1525 / 600 }, court: { deploy: 0.25, reload: 0.6 } };

// Fichiers qui diffèrent entre les deux versions : servis depuis git (le reste, identique, depuis cette copie)
const git = (...a) => execFileSync('git', a, { cwd: ROOT, maxBuffer: 64 << 20 });
const changed = git('diff', '--name-only', AVANT, APRES).toString().trim().split('\n').filter(Boolean);
const versions = { A: AVANT, B: APRES };
const contents = new Map();
for (const phase of ['A', 'B']) {
    for (const path of changed) {
        try { contents.set(`${phase}:${path}`, git('show', `${versions[phase]}:${path}`)); } catch { /* absent de cette version */ }
    }
}

const VERSION_APRES = Number(/VERSION\s*=\s*(\d+)/.exec(contents.get('B:js/Version.js')?.toString() ?? '')?.[1]);
// (modules préchargés par index.html : <link rel="modulepreload">)
const PRELOADED = new Set([...readFileSync(join(ROOT, 'index.html'), 'utf8').matchAll(/rel="modulepreload" href="(?:\.\/)?([^"]+)"/g)].map((m) => m[1]));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
    '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
    '.flac': 'audio/flac', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.gz': 'application/gzip',
    '.mp4': 'video/mp4', '.ktx2': 'application/octet-stream', '.txt': 'text/plain' };
let phase = 'A';
let deployedAt = Math.floor(Date.now() / 1000) - 3600;   // (Last-Modified commun de la mise en ligne, en secondes)
let log = [];
const t0 = Date.now();
const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/__banc/deploy') {
        phase = 'B';
        deployedAt = Math.floor(Date.now() / 1000);
        response.writeHead(200, { 'Cache-Control': 'no-store' });
        response.end('ok');
        return;
    }
    const path = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
    let body = contents.get(`${phase}:${path}`);
    if (!body) {
        const file = join(ROOT, path);
        if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) {
            response.writeHead(404, { 'Cache-Control': `max-age=${MAX_AGE}` });
            response.end();
            log.push({ t: Date.now() - t0, path, status: 404 });
            return;
        }
        body = readFileSync(file);
    }
    // (GitHub Pages : ETag = date de la mise en ligne et taille, en hexadécimal ; Last-Modified : date de la mise en ligne)
    const etag = `"${deployedAt.toString(16)}-${body.length.toString(16)}"`;
    const lastModified = new Date(deployedAt * 1000).toUTCString();
    const headers = { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': `max-age=${MAX_AGE}`,
        'Last-Modified': lastModified, ETag: etag, Vary: 'Accept-Encoding', 'Accept-Ranges': 'bytes' };
    const inm = request.headers['if-none-match'], ims = request.headers['if-modified-since'];
    const notModified = inm ? inm.split(',').map((s) => s.trim()).includes(etag) : (ims ? Date.parse(ims) >= deployedAt * 1000 : false);
    const entry = { t: Date.now() - t0, path, phase, status: notModified ? 304 : 200, inm: inm ?? null, ims: ims ?? null };
    if (/\/(js|sw)|\.html$|simulator\.js|sw\.js/.test(`/${path}`)) log.push(entry);
    if (notModified) {
        response.writeHead(304, { 'Cache-Control': headers['Cache-Control'], ETag: etag, 'Last-Modified': lastModified });
        response.end();
        return;
    }
    if (request.headers.range) {
        const [, a, b] = /bytes=(\d*)-(\d*)/.exec(request.headers.range) ?? [];
        const start = Number(a || 0), end = b ? Number(b) : body.length - 1;
        response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${body.length}`, 'Content-Length': end - start + 1 });
        response.end(body.subarray(start, end + 1));
        return;
    }
    response.writeHead(200, { ...headers, 'Content-Length': body.length });
    response.end(request.method === 'HEAD' ? undefined : body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const BASE = `http://localhost:${server.address().port}`;
console.log(`serveur ${BASE} ; fichiers différents ${AVANT} -> ${APRES} : ${changed.join(', ')} ; max-age ${MAX_AGE} s`);

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function waitMenu(page, timeout = 240_000) {
    await page.waitForFunction(() => window.esmeStarted === true && window.__sim?.phase === 'menu', null, { timeout, polling: 250 });
}
// Ce que la page exécute vraiment (modules déjà chargés : import() rend l'instance de la carte des modules)
async function state(page) {
    return page.evaluate(async () => {
        const g = await import('/js/Graphics.js'), w = await import('/js/sim/WorldLoading.js'), v = await import('/js/Version.js');
        return {
            version: v.VERSION, graphicsWarm: typeof g.HudPass?.prototype?.warm === 'function',
            worldLoadingWarm: w.installWorldLoading.toString().includes('hud?.warm'),
            controleur: navigator.serviceWorker?.controller?.scriptURL?.replace(location.origin, '') ?? null,
            affiche: document.getElementById('mp-version')?.textContent ?? null,
        };
    });
}

async function run(browserName, sw, cas) {
    const browser = browserName === 'chromium' ? await chromium.launch() : await webkit.launch();
    const options = browserName === 'chromium' ? { viewport: { width: 1280, height: 720 }, serviceWorkers: sw ? 'allow' : 'block' } : { ...iphoneUse };
    delete options.browserName;
    const context = await browser.newContext(options);
    if (browserName === 'webkit') await context.addInitScript(iphoneInit);
    await context.addInitScript(() => { try { localStorage.setItem('guide-plein-ecran', '0'); } catch { /* indisponible */ } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && /warm|not a function/.test(m.text())) errors.push(m.text()); });
    phase = 'A';
    deployedAt = Math.floor(Date.now() / 1000) - 3600;
    log = [];
    const query = sw ? '?test=1&sw=1' : '?test=1';
    try {
        // 1. Première visite (installe le service worker), puis la « partie d'avant » (page contrôlée, caches pleins)
        await page.goto(`${BASE}/${query}`);
        await waitMenu(page);
        await page.evaluate(() => location.replace(location.pathname + location.search));
        await waitMenu(page);
        const loadedAt = Date.now();
        const avant = await state(page);
        // (pas calme : mise à jour marquée « déjà tentée » pour la version qui va sortir, MainMenu.triedRecently, 5 min réelles :
        // la page relit la version en ligne chaque minute sans se recharger d'elle-même, comme en vol)
        if (!CALME) await page.evaluate((v) => sessionStorage.setItem('esme-mise-a-jour-tentee', JSON.stringify({ v, le: Date.now() })), VERSION_APRES);
        // 2. Mise en ligne, puis rechargement de mise à jour (MainMenu.installUpdate : location.replace)
        const { deploy, reload } = TIMINGS[cas];
        await sleep(Math.max(0, loadedAt + deploy * MAX_AGE * 1000 - Date.now()));
        await fetch(`${BASE}/__banc/deploy`);
        const deployT = Date.now() - t0;
        await sleep(Math.max(0, loadedAt + reload * MAX_AGE * 1000 - Date.now()));
        const reloadT = Date.now() - t0;
        await page.evaluate(() => location.replace(location.pathname + location.search));
        await waitMenu(page);
        const apres = await state(page);
        const requetes = log.filter((e) => e.t >= reloadT).filter((e) => /Graphics|WorldLoading|Version|index\.html|sw\.js|simulator/.test(e.path));
        const melange = !(apres.graphicsWarm === apres.worldLoadingWarm && apres.worldLoadingWarm === (apres.version >= VERSION_APRES));
        // Modules de js/ demandés au serveur par le rechargement, selon qu'ils sont préchargés (modulepreload) ou non
        const premier = new Set(log.filter((e) => e.t >= loadedAt - t0 - 120_000 && e.t < loadedAt - t0 + 5_000 && e.path.endsWith('.js')).map((e) => e.path));
        const redemandes = new Set(log.filter((e) => e.t >= reloadT && e.path.endsWith('.js')).map((e) => e.path));
        const precharges = [...premier].filter((f) => PRELOADED.has(f)), autres = [...premier].filter((f) => !PRELOADED.has(f));
        const modules = { precharges: precharges.length, prechargesRedemandes: precharges.filter((f) => redemandes.has(f)).length,
            autres: autres.length, autresRedemandes: autres.filter((f) => redemandes.has(f)).length, indexRedemande: log.some((e) => e.t >= reloadT && e.path === 'index.html') };
        const entre = log.filter((e) => e.t >= loadedAt - t0 && e.t < reloadT).map((e) => `${((e.t - (loadedAt - t0)) / 1000).toFixed(0)} s ${e.path} ${e.phase} ${e.status}`);
        return { navigateur: browserName, sw, cas, calme: CALME, maxAge: MAX_AGE, deployT, reloadT, avant, apres, melange, modules, erreurs: errors.slice(0, 5), entre, requetes };
    } finally {
        await context.close();
        await browser.close();
    }
}

const rendre = await prendreVerrouGpu({ nom: 'banc-melange-versions' });
const results = [];
try {
    for (const browserName of NAVIGATEURS) {
        for (const sw of SW) {
            for (const cas of CAS) for (let rep = 0; rep < REPETITIONS; rep++) {
                const r = await run(browserName, sw, cas).catch((error) => ({ navigateur: browserName, sw, cas, erreur: String(error).slice(0, 400) }));
                results.push(r);
                console.log(`${browserName} sw=${sw ? 'oui' : 'non'} cas=${cas} : ${r.erreur ?? `version ${r.apres.version}, Graphics.warm ${r.apres.graphicsWarm}, `
                    + `WorldLoading appel ${r.apres.worldLoadingWarm}, contrôleur ${r.apres.controleur}, mélange ${r.melange}, modules ${JSON.stringify(r.modules)}, erreurs ${r.erreurs.length}`}`);
                if (r.entre) console.log(`    entre les deux : ${r.entre.join(' ; ')}`);
                if (r.requetes) for (const q of r.requetes) console.log(`    +${((q.t - r.reloadT) / 1000).toFixed(1)} s ${q.path} ${q.phase} ${q.status}${q.inm ? ` INM ${q.inm}` : ''}${q.ims ? ` IMS ${q.ims}` : ''}`);
            }
        }
    }
} finally {
    rendre();
    server.close();
}
mkdirSync(join(ROOT, 'test-results'), { recursive: true });
writeFileSync(join(ROOT, 'test-results', arg('sortie', 'melange-versions.json')), JSON.stringify(results, null, 1));
console.log('relevé : test-results/melange-versions.json');
