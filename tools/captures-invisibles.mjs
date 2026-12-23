// Captures des gains invisibles d'US-184 (décision de Milan du 23/12/2026 : étendus à tous les appareils, « rien ne doit
// changer à l'image ») : cubemap du ciel et cube de l'éclairage sans profondeur, ping-pong du PMREM rendu après chaque
// calcul, profondeur des cartes d'ombres en 16 bits. Points de vue fixes de tools/captures.mjs (mêmes positions, météo
// Jour, même graine des nuages et du vent, Math.random à graine, joueur ordinaire sans ?test=1), Chromium avec fenêtre sur
// la vraie carte graphique, PNG sans perte de l'image 3D seule. Profils : pc (1280 × 720, Ultra) et ipad (profil iPad des
// tests e2e : 1180 × 788 en densité 2, user agent de Safari sur iPadOS, 5 points tactiles, Device.memoryLimited ; Moyen).
//   node tools/captures-invisibles.mjs --sortie=<dossier> --nom=<série> [--copie=<copie servie>] [--profils=pc,ipad] [vue...]
//   node tools/captures-invisibles.mjs --sortie=<dossier> --comparer=<série A>,<série B>[,…] [--profils=pc,ipad] [vue...]
// Écrit <profil>/<série>-<vue>.png et <profil>/<série>.json (cibles relevées à chaque vue : profondeur des cubes, des cartes
// d'ombres, ping-pong du PMREM). --comparer : chaque paire de séries comparée pixel à pixel, vue par vue (écart moyen sur
// 255, part des pixels dont un canal change de plus de 2, de 8 et de 32, écart le plus grand), dans comparaison.json. Le
// jeu tourne pendant la capture (nuages, eau, lissage temporel) : deux séries du même code ne sont pas identiques au pixel
// près ; l'écart avant / après se juge contre celui de deux séries du même code. Verrou de la carte graphique pris avant
// le navigateur (tools/mesure-commun.mjs, open).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve, open, gamePage, ROOT } from './mesure-commun.mjs';
import { VIEWS as BASE_VIEWS, startFlight, shoot } from './captures.mjs';
import { iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(import.meta.url);
const { PNG } = require('playwright-core/lib/utilsBundle');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(option('sortie') ?? 'test-results/captures-invisibles');
const NAME = option('nom') ?? 'apres';
const COPY = resolve(option('copie') ?? ROOT);
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const PROFILES = {
    pc: { preset: 'ultra', context: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, serviceWorkers: 'block' } },
    ipad: { preset: 'moyen', init: iphoneInit, context: { viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA, serviceWorkers: 'block' } },
};
// lfma-piste : avion tenu immobile 4 m au-dessus de la piste de LFMA, 600 m avant son milieu, dans l'axe (son ombre nette sur
// la piste, hangars au loin) ; lfma-sol de captures.mjs (avion libre au départ) bouge d'un lancement à l'autre (cap,
// caméra) : écart dominé par ce mouvement, pas par le rendu
const VIEWS = { ...BASE_VIEWS, 'lfma-piste': { map: 'provence', cabin: false, place: { runway: 600, height: 4 } } };
const chosenProfiles = (option('profils') ?? 'pc,ipad').split(',');
const chosenViews = args.filter((a) => !a.startsWith('--'));
const viewList = chosenViews.length ? chosenViews : ['lfma-piste', 'campagne', 'cabine'];
for (const v of viewList) if (!VIEWS[v]) throw new Error(`vue inconnue : ${v}`);

// Cibles du moment (ce que les gains invisibles changent) et réglages
const targets = (page) => page.evaluate(() => {
    const g = window.esmeDebug.graphics, renderer = window.esmeDebug.renderer;
    const shadow = (light) => (light ? { taille: light.shadow.mapSize.x, profondeur: light.shadow.map?.depthTexture ? `texture ${light.shadow.map.depthTexture.type}` : (light.shadow.map ? 'renderbuffer' : 'aucune') } : null);
    return { pixelRatio: renderer.getPixelRatio(), cielProfondeur: g.skyCamera.renderTarget.depthBuffer, eclairageProfondeur: g.environment.cube?.depthBuffer ?? null,
        pingPong: g.environment.pmrem ? (g.environment.pmrem._pingPongRenderTarget ? 'présent (rendu ou gardé)' : 'aucun') : null,
        ombreSoleil: shadow(g.sunLight), ombreFine: shadow(g.detailLight), msaa: g.composer.renderTarget1.samples, taa: g.taa?.enabled ?? null,
        eclairage: g.lightingLevel };
});

async function captureSeries() {
    for (const profile of chosenProfiles) {
        const p = PROFILES[profile];
        const dir = join(OUT, profile);
        mkdirSync(dir, { recursive: true });
        const facts = [];
        for (const map of [...new Set(viewList.map((v) => VIEWS[v].map))]) {
            const server = await serve(COPY);
            const browser = await open(undefined, p.context);
            try {
                const page = await gamePage(browser.context);
                if (p.init) await page.addInitScript(p.init);
                const errors = [];
                page.on('pageerror', (e) => errors.push(e.message));
                await startFlight(page, server, map, p.preset, {}, false, 35);
                for (const view of viewList.filter((v) => VIEWS[v].map === map)) {
                    await shoot(page, view, VIEWS[view], join(dir, `${NAME}-${view}.jpg`));
                    // (même image que la JPEG de shoot, sans perte : masque de tout sauf l'écran du jeu)
                    await page.addStyleTag({ content: 'html,body{background:#f0f !important} body *{visibility:hidden !important} #ecran{visibility:visible !important}' });
                    await page.locator('#ecran').screenshot({ path: join(dir, `${NAME}-${view}.png`), type: 'png' });
                    await page.evaluate(() => { for (const s of document.querySelectorAll('style')) if (s.textContent.startsWith('html,body{background:#f0f')) s.remove(); });
                    const t = await targets(page);
                    facts.push({ view, preset: p.preset, ...t });
                    console.log(`[invisibles ${profile} ${NAME}] ${view.padEnd(10)} ${JSON.stringify(t)}`);
                }
                if (errors.length) console.log(`  erreurs (${map}) : ${errors.join(' | ')}`);
                facts.push(...errors.map((e) => ({ erreur: e, map })));
            } finally {
                await browser.close();
                server.close();
            }
        }
        writeFileSync(join(dir, `${NAME}.json`), JSON.stringify({ copie: COPY, profil: profile, vues: facts }, null, 1));
    }
}

// Écart de deux PNG de même taille : moyenne sur 255 (tous canaux RVB), parts des pixels dont un canal change de plus de
// 2, 8 et 32, écart le plus grand
function diff(fileA, fileB) {
    const a = PNG.sync.read(readFileSync(fileA)), b = PNG.sync.read(readFileSync(fileB));
    if (a.width !== b.width || a.height !== b.height) return { erreur: `tailles ${a.width}×${a.height} et ${b.width}×${b.height}` };
    let sum = 0, over2 = 0, over8 = 0, over32 = 0, max = 0;
    const n = a.width * a.height;
    for (let i = 0; i < n; i++) {
        let m = 0;
        for (let c = 0; c < 3; c++) {
            const d = Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]);
            sum += d;
            if (d > m) m = d;
        }
        if (m > 2) over2++;
        if (m > 8) over8++;
        if (m > 32) over32++;
        if (m > max) max = m;
    }
    const pct = (x) => Math.round(x / n * 10000) / 100;
    return { pixels: n, ecartMoyen: Math.round(sum / (3 * n) * 1000) / 1000, plusDe2: pct(over2), plusDe8: pct(over8), plusDe32: pct(over32), ecartMax: max };
}

function compare(series) {
    const result = {};
    for (const profile of chosenProfiles) {
        for (const view of viewList) {
            for (let i = 0; i < series.length; i++) {
                for (let j = i + 1; j < series.length; j++) {
                    const fa = join(OUT, profile, `${series[i]}-${view}.png`), fb = join(OUT, profile, `${series[j]}-${view}.png`);
                    if (!existsSync(fa) || !existsSync(fb)) continue;
                    const key = `${profile} ${view} ${series[i]} / ${series[j]}`;
                    result[key] = diff(fa, fb);
                    console.log(`${key.padEnd(44)} ${JSON.stringify(result[key])}`);
                }
            }
        }
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'comparaison.json'), JSON.stringify(result, null, 1));
}

const toCompare = option('comparer');
if (toCompare) compare(toCompare.split(','));
else await captureSeries();
