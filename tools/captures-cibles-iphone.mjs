// Captures avant / après d'US-184 (23/12/2026) : les coupes visibles acceptées par Milan sur iPhone (ombre fine de
// l'avion coupée, puis à 512 depuis la décision de Milan du 23/12/2026 : --nom=ombre512-avant / ombre512-apres ; en Moyen,
// MSAA coupé et ombre du soleil à 512), au profil iPhone (WebKit, iPhone 13 de
// tests/e2e/webkit-iphone.js), préréglage Moyen, rapport de pixels imposé à 1,5 (résolution fixe), jour (météo du mode
// test), carte Provence. Points de vue : menu, hangar de LFMA, F-15 au départ en piste (vue extérieure : son ombre au sol,
// les bords de l'avion et des hangars), F-15 en cabine au même endroit, R44 au départ (vue extérieure).
//   node tools/captures-cibles-iphone.mjs --sortie=<dossier> [--nom=apres] [--copie=<copie servie>]
// --copie : site photographié pris ailleurs (copie de référence d'avant la correction) ; le nom des fichiers commence par
// --nom (« avant », « apres »). Écrit <nom>-<vue>.png et <nom>.json (réglages relevés à chaque vue). Verrou de la carte
// graphique pris avant le navigateur (tools/mesure-commun.mjs, verrouGpu).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { serve, verrouGpu, ROOT } from './mesure-commun.mjs';
import { iphoneUse, iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(import.meta.url);
const { webkit } = require('playwright');
const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(option('sortie') ?? 'test-results/captures-cibles-iphone');
const NAME = option('nom') ?? 'apres';
const COPY = resolve(option('copie') ?? ROOT);
const RATIO = 1.5;
const LOADING = 600_000;

mkdirSync(OUT, { recursive: true });
await verrouGpu();
const server = await serve(COPY);
const browser = await webkit.launch({ headless: true });
const facts = [];
try {
    const context = await browser.newContext({ ...iphoneUse, serviceWorkers: 'block' });
    await context.addInitScript(iphoneInit);
    // (guide « Plein écran » de l'iPhone non montré : il couvrirait la scène)
    await context.addInitScript(() => { try { localStorage.setItem('guide-plein-ecran', '0'); } catch { /* */ } });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    const sim = (f, a) => page.evaluate(f, a);
    const click = (s) => page.evaluate((x) => document.querySelector(x).click(), s);
    const phase = (p) => page.waitForFunction((x) => window.__sim?.phase === x, p, { timeout: LOADING, polling: 250 });
    // Quelques images dessinées (WebKit logiciel : ~10 i/s), puis la capture de l'image 3D seule (commandes tactiles,
    // menus et fenêtres masqués le temps de la capture) et les réglages du moment
    async function shoot(view) {
        await page.waitForTimeout(3000);
        await sim(() => {
            const canvas = document.querySelector('canvas');
            const keep = new Set();
            for (let e = canvas; e; e = e.parentElement) keep.add(e);
            window.__masques = [...document.body.querySelectorAll('*')].filter((e) => !keep.has(e) && e.parentElement && keep.has(e.parentElement) && e.style.visibility !== 'hidden');
            for (const e of window.__masques) e.style.visibility = 'hidden';
        });
        await page.waitForTimeout(500);
        await page.screenshot({ path: join(OUT, `${NAME}-${view}.png`) });
        await sim(() => { for (const e of window.__masques) e.style.visibility = ''; });
        const r = await sim(() => {
            const g = window.esmeDebug.graphics;
            return { preset: window.__sim.preset, pixelRatio: window.esmeDebug.renderer.getPixelRatio(), detailShadow: Boolean(g.detailLight), detailShadowSize: g.detailLight?.shadow.mapSize.x ?? null,
                sceneSamples: g.composer.renderTarget1.samples, sunShadowSize: g.sunLight.shadow.mapSize.x, cloudScale: g.clouds3d.scale,
                renderTargetsMo: Math.round((window.__sim.memory().renderTargets + window.__sim.memory().drawingBuffer) / 1048576 * 10) / 10 };
        });
        facts.push({ view, ...r });
        console.log(`[captures ${NAME}] ${view.padEnd(16)} ${JSON.stringify(r)}`);
    }
    await page.goto(`${server.url}?test=1&carte=provence&qualite=moyen`);
    await page.waitForFunction(() => window.esmeStarted === true, null, { timeout: LOADING, polling: 250 });
    await sim((r) => window.esmeDebug.graphics.setResolution(r), RATIO);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    await shoot('menu');
    await click('#mp-vol-libre');
    await phase('carte');
    await click('#carte-liste button[data-carte="provence"]');
    await click('#carte-continuer');
    await phase('aerodrome');
    await click('#aerodrome-liste button');
    await phase('hangar');
    await shoot('hangar');
    const choose = async (type) => {
        await click(`#hangar-avions [data-avion="${type}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), type, { timeout: LOADING, polling: 250 });
    };
    const depart = async () => {
        await click('#hangar-partir');
        await phase('depart');
        await sim(() => {
            const b = [...document.querySelectorAll('#depart-liste button')];
            (b.find((x) => /Piste/.test(x.textContent)) ?? b[0]).click();
        });
        await phase('vol');
    };
    await choose('f15');
    await depart();
    await shoot('f15-exterieur');
    await sim(() => window.esmeDebug.toggleView());
    await shoot('f15-cabine');
    await sim(() => window.esmeDebug.toggleView());
    await click('#retour-hangar');
    await phase('hangar');
    await choose('r44');
    await depart();
    await shoot('r44-exterieur');
} finally {
    writeFileSync(join(OUT, `${NAME}.json`), JSON.stringify({ copie: COPY, rapport: RATIO, vues: facts }, null, 1));
    await browser.close();
    server.close();
}
