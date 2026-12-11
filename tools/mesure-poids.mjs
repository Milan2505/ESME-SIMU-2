// Mesure du poids (lot 8, 11/12/2026) : poids publié (tools/publication.mjs) et premier vol C172 sur la Campagne, en 4G
// simulée par le serveur de test (tests/e2e/server.js : 1,1 Mo/s partagé, 60 ms de latence, sans coupure), cache vide
// (contexte neuf) puis plein (même contexte, service worker ?sw=1), sur PC (Chromium de Playwright sur la carte
// graphique, comme tools/mesure-commun.mjs) et iPhone (WebKit en profil iPhone 13, tests/e2e/webkit-iphone.js).
// Relevé par partie : temps jusqu'au menu principal et jusqu'au vol (vrais boutons : Vol libre, Campagne, aérodrome,
// hangar, départ), octets envoyés par le serveur (journal /__net/log : seul le serveur voit ce que le service worker
// sert de son cache sans le redemander ; réponses 304 sans corps, comme GitHub Pages) et par type de fichier.
// Mode test (?test=1) : qualité « Bas », sans arbres EZ-Tree du CDN ; même parcours avant et après, la comparaison seule
// compte. Le serveur de test ne compresse que les .bin ; GitHub Pages compresse aussi html, js, css et json (gzip) :
// octets réels en ligne plus bas pour ces fichiers, identiques pour les sons, images, vidéos et modèles.
//
//   node tools/mesure-poids.mjs [--copie=dossier] [--nom=avant] [--profils=pc,iphone] [--repeter=1]
// Sortie : test-results/mesure-poids/<nom>.json et résumé sur la console. Prend le verrou de la carte graphique.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { serve, verrouGpu, LAUNCH, CONTEXT, ROOT } from './mesure-commun.mjs';
import { publishedFiles, trackedFiles, weigh } from './publication.mjs';
import { iphoneUse, iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const { chromium, webkit } = require('playwright');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const COPY = resolve(option('copie', ROOT));
const NAME = option('nom', 'mesure');
const PROFILES = option('profils', 'pc,iphone').split(',');
const REPEAT = Number(option('repeter', 1));
// (ESME_NET_PAGES : en-têtes de cache et réponses 304 comme GitHub Pages, tests/e2e/server.js)
const NET = { ESME_NET_RATE: String(1.1 * 1048576), ESME_NET_LATENCY: '60', ESME_NET_DROP: '0', ESME_NET_ERROR: '0', ESME_NET_PAGES: '1' };
const LOADING = 15 * 60_000;

const mo = (n) => `${(n / 1048576).toFixed(1)} Mo`;

// Octets en ligne : GitHub Pages compresse (gzip) html, js, css, json, csv, .bin, .glb, manifeste (relevé du 11/12/2026,
// en-têtes Content-Encoding du site publié), pas les .obj (servis en application/x-tgif), images, vidéos ni sons
const GZIPPED = /\.(html|js|mjs|css|json|webmanifest|csv|bin|glb|svg|txt|mtl)$/i;
const gzipCache = new Map();
function online(url, bytes) {
    const path = decodeURIComponent(url.split('?')[0]).replace(/^\//, '') || 'index.html';
    if (!GZIPPED.test(path)) return bytes;
    if (!gzipCache.has(path)) {
        const file = resolve(COPY, path.startsWith('lib/') || existsSync(resolve(COPY, path)) ? path : `node_modules/${path}`);
        gzipCache.set(path, existsSync(file) ? gzipSync(readFileSync(file), { level: 6 }).length : bytes);
    }
    return Math.min(bytes, gzipCache.get(path));
}
const kind = (url) => {
    const path = url.split('?')[0];
    if (/\.(wav|flac|ogg|m4a|mp3|webm|opus)$/i.test(path)) return 'sons';
    if (/\.(glb|gltf|bin|obj|mtl|ktx2|obj\.gz)$/i.test(path)) return 'modèles';
    if (/\.(png|jpe?g|webp|avif|svg)$/i.test(path)) return 'images';
    if (/\.(mp4|webm)$/i.test(path)) return 'vidéos';
    if (/\.(js|mjs|wasm)$/i.test(path)) return 'code';
    if (/^\/data\//.test(path) || /\.(csv|json|bin)$/i.test(path)) return 'données';
    return 'autres';
};

async function phase(page, name) {
    await page.waitForFunction((n) => window.__sim?.phase === n, name, { timeout: LOADING, polling: 100 });
}

// Une partie : chargement jusqu'au menu, puis jusqu'au vol ; octets envoyés par le serveur pendant la partie
async function play(page, base) {
    await fetch(`${base}__net/reset`);
    const start = Date.now();
    await page.goto(`${base}?test=1&sw=1`);
    await page.waitForFunction(() => window.esmeStarted === true, null, { timeout: LOADING, polling: 100 });
    await phase(page, 'menu');
    const menu = Date.now() - start;
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await phase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await phase(page, 'hangar');
    await page.click('#hangar-partir');
    await phase(page, 'depart');
    await page.click('#depart-liste button');
    await phase(page, 'vol');
    const flight = Date.now() - start;
    const log = await (await fetch(`${base}__net/log`)).json();
    const byKind = {}, byFile = {};
    let bytes = 0, net = 0;
    for (const e of log) {
        if (!(e.status >= 200 && e.status < 300) || !e.bytes) continue;
        const o = online(e.url, e.bytes);
        bytes += e.bytes;
        net += o;
        byKind[kind(e.url)] = (byKind[kind(e.url)] ?? 0) + o;
        const path = e.url.split('?')[0];
        byFile[path] = (byFile[path] ?? 0) + o;
    }
    const top = Object.entries(byFile).sort((a, b) => b[1] - a[1]).slice(0, 12);
    return { menuMs: menu, volMs: flight, octets: bytes, enLigne: net, requetes: log.length, parType: byKind, plusGros: top };
}

async function profile(name, base) {
    const browser = name === 'pc' ? await chromium.launch(LAUNCH) : await webkit.launch();
    const options = name === 'pc' ? { ...CONTEXT, serviceWorkers: 'allow' } : { ...iphoneUse };
    delete options.browserName;
    const results = [];
    try {
        for (let r = 0; r < REPEAT; r++) {
            const context = await browser.newContext(options);
            if (name === 'iphone') {
                await context.addInitScript(iphoneInit);
                // (guide « plein écran » de l'iPhone, montré seul au premier lancement : fermé une fois, comme un joueur)
                await context.addInitScript(() => { try { localStorage.setItem('guide-plein-ecran', '0'); } catch { /* indisponible */ } });
            }
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', (e) => errors.push(e.message));
            await page.route('**/*', (route) => {
                const u = new URL(route.request().url());
                return u.hostname === 'localhost' || u.protocol === 'blob:' ? route.continue() : route.abort();
            });
            for (const cache of [ 'vide', 'plein' ]) {
                const res = await play(page, base);
                results.push({ profil: name, cache, ...res, erreurs: errors.splice(0) });
                if (cache === 'vide') console.log(`   plus gros (en ligne) : ${res.plusGros.slice(0, 8).map(([ p, o ]) => `${p.split('/').pop()} ${mo(o)}`).join(', ')}`);
                console.log(`${name.padEnd(6)} cache ${cache.padEnd(5)} : menu ${(res.menuMs / 1000).toFixed(1)} s, vol ${(res.volMs / 1000).toFixed(1)} s, ${mo(res.octets)} servis, ${mo(res.enLigne)} en ligne (${Object.entries(res.parType).map(([k, v]) => `${k} ${mo(v)}`).join(', ')})`);
            }
            await context.close();
        }
    } finally {
        await browser.close();
    }
    return results;
}

const pub = weigh(COPY, publishedFiles(COPY));
const all = weigh(COPY, trackedFiles(COPY));
console.log(`poids suivi par git ${mo(all.total)} ; publié ${mo(pub.total)} (${pub.files} fichiers)`);
await verrouGpu();
// (serveur de test de CETTE copie, qui sert la copie mesurée : même réseau simulé et mêmes en-têtes avant et après)
Object.assign(process.env, NET, { ESME_SERVE_ROOT: COPY });
const server = await serve(ROOT);
const results = [];
try {
    for (const p of PROFILES) results.push(...await profile(p, server.url));
} finally {
    server.close();
}
const out = resolve(ROOT, 'test-results/mesure-poids');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, `${NAME}.json`), JSON.stringify({ nom: NAME, date: new Date().toISOString(), copie: COPY, suivi: all.total, publie: pub.total, parties: results }, null, 1));
console.log(`relevé : test-results/mesure-poids/${NAME}.json`);
process.exit(0);
