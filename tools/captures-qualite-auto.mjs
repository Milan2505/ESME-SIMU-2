// Captures du menu Paramètres > Qualité avant / après le choix « Auto (recommandé) » (US-175, 21/12/2026).
//   node tools/captures-qualite-auto.mjs --sortie=<dossier> [--avant=main]
// Sans --avant : le code de la copie ; avec --avant=<révision> : les fichiers du jeu changés par US-175 servis tels qu'ils
// sont dans cette révision (git show), le reste de la copie inchangé. Deux profils : ordinateur (Chromium, 1280 × 720) et
// iPhone (WebKit, profil iPhone 13 de tests/e2e/webkit-iphone.js). Mode test (?test=1 : préréglage Bas, réglages jamais
// écrits), réseau coupé sauf le serveur local ; sauvegarde d'un joueur d'avant la version 6 posée (« Personnalisé », Auto
// éteint, comme l'iPhone 16 Pro de Milan : rapports #5 à #8). Écrit, par profil : menu principal, fenêtre Paramètres, et
// <nom>-<profil>.json (libellés de la liste Qualité, valeur choisie, qualité en clair, message du passage en Auto).
// Verrou de la carte graphique pris avant le premier navigateur (tools/mesure-commun.mjs, verrouGpu).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve, verrouGpu, ROOT } from './mesure-commun.mjs';
import { iphoneUse, iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('playwright');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(option('sortie') ?? 'test-results/captures-qualite-auto');
const BEFORE = option('avant');
const NAME = BEFORE ? 'avant' : 'apres';
// Fichiers du jeu changés par US-175 (servis depuis la révision --avant)
const CHANGED = ['js/Settings.js', 'simulator.js', 'js/sim/Diagnostic.js', 'js/Journal.js', 'js/AnomalyMonitor.js', 'js/AnomalyReport.js', 'js/Diagnostic.js'];
const OLD_SAVE = { version: 5, preset: 'perso', auto: false, values: { fps: 30, resolution: 'auto', antialias: 0, taa: false, shadows: 1024, clouds: 0.5,
    cloudLayer: false, terrain: 128, visibility: 3000, decor: 0.25, decorStyle: 'realiste', bloom: false, sky: 'leger', lighting: 'leger', cloudRender: 'leger' } };
const PROFILES = [
    { name: 'ordinateur', browser: chromium, context: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }, touch: false },
    { name: 'iphone', browser: webkit, context: { ...iphoneUse }, touch: true },
];

mkdirSync(OUT, { recursive: true });
await verrouGpu();
const server = await serve(ROOT);
const old = BEFORE ? Object.fromEntries(CHANGED.map((file) => [`/${file}`, execFileSync('git', ['show', `${BEFORE}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })])) : {};
try {
    for (const profile of PROFILES) {
        const browser = await profile.browser.launch({ headless: true });
        try {
            const context = await browser.newContext({ ...profile.context, serviceWorkers: 'block' });
            if (profile.touch) await context.addInitScript(iphoneInit);
            await context.addInitScript((saved) => { localStorage.setItem('esme-fs-reglages', saved); }, JSON.stringify(OLD_SAVE));
            const page = await context.newPage();
            await page.route('**/*', (route) => {
                const url = new URL(route.request().url());
                if (!url.protocol.startsWith('http')) return route.continue();
                if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
                const body = old[decodeURIComponent(url.pathname)];
                return body === undefined ? route.continue() : route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body });
            });
            await page.goto(`${server.url}?test=1&carte=campagne`);
            await page.waitForFunction(() => window.esmeStarted === true && !document.getElementById('menu-principal')?.hidden, null, { timeout: 600_000, polling: 250 });
            await page.waitForTimeout(1000);
            await page.screenshot({ path: join(OUT, `${NAME}-${profile.name}-menu.png`) });
            await page.evaluate(() => document.getElementById('mp-parametres').click());
            await page.locator('#reglages-dialog').waitFor({ state: 'visible' });
            await page.waitForTimeout(500);
            await page.screenshot({ path: join(OUT, `${NAME}-${profile.name}-parametres.png`) });
            const facts = await page.evaluate(() => {
                const select = document.querySelector('#reglages-dialog select[name="preset"]');
                const s = window.__sim.settings;
                return { liste: [...select.options].map((o) => o.textContent), choisi: select.selectedOptions[0]?.textContent ?? null,
                    auto: s.auto, preset: s.preset, qualite: s.qualityText?.() ?? null,
                    message: document.getElementById('mp-qualite-auto')?.textContent ?? null };
            });
            writeFileSync(join(OUT, `${NAME}-${profile.name}.json`), JSON.stringify(facts, null, 2));
            console.log(profile.name, JSON.stringify(facts));
            await context.close();
        } finally {
            await browser.close();
        }
    }
} finally {
    server.close();
}
process.exit(0);
