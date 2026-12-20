// US-172 (enquête, 20/12/2026) : banc de l'envoi du rapport quand le script de Turnstile est bloqué, sans réponse, ou
// quand le défi tourne pendant le vol. Hors de test:e2e et de check:full, lancé à la main sous le verrou GPU :
//   npx playwright test --config playwright.turnstile.config.js --workers=1
// Aucun réseau réel : relais et Turnstile simulés (page.route), tout autre hôte que localhost coupé (journey). Le défi
// simulé tourne dans un cadre d'une autre origine (https://challenges.cloudflare.com/banc/…, servi par la route), comme
// le vrai widget : TRANCHES tranches de TRANCHE_MS ms de calcul sur le fil du cadre, enchaînées par setTimeout(0), puis
// le jeton par postMessage. Quantité de calcul du vrai Turnstile : inconnue (non relu) ; seul compte le rapport entre le
// menu et le vol. Relevés : mesures/turnstile/<test>-<projet>.json (mesures/ est ignoré par git).
// Rien ne change le jeu : le banc lit le bouton, son infobulle, « en attente », le journal (__sim.journal) et la file
// (__sim.anomalies.relay()).
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { iphoneInit } from '../tests/e2e/webkit-iphone.js';
import { journey } from '../tests/e2e/parcours-commun.js';

const OUT = join(import.meta.dirname, '..', 'mesures', 'turnstile');
const RELAIS = 'https://esme-rapports.milan-eliayan.workers.dev/rapport';
const TRANCHES = Number(process.env.ESME_TS_TRANCHES ?? 200);
const TRANCHE_MS = Number(process.env.ESME_TS_TRANCHE_MS ?? 5);
const ATTENTE_BLOQUE_MS = Number(process.env.ESME_TS_ATTENTE_MS ?? 60_000);

// api.js simulé : chaque render() pose un cadre d'une autre origine qui calcule puis rend le jeton ; durée relevée
const API = `window.__banc = window.__banc || { jetons: [], rendus: 0 };
window.turnstile = {
    render(el, o) {
        const n = ++window.__banc.rendus;
        const f = document.createElement('iframe');
        f.src = 'https://challenges.cloudflare.com/banc/defi.html?n=' + n;
        f.style.cssText = 'width:2px;height:2px;border:0';
        const t0 = performance.now();
        const ecoute = (e) => {
            if (e.source !== f.contentWindow || !e.data || !e.data.jeton) return;
            removeEventListener('message', ecoute);
            window.__banc.jetons.push({ n, ms: Math.round(performance.now() - t0), tranches: e.data.tranches, cadreMs: e.data.cadreMs });
            o.callback(e.data.jeton);
        };
        addEventListener('message', ecoute);
        el.append(f);
        return 'w' + n;
    },
    remove() {},
};`;
const DEFI = `<!doctype html><script>
const t0 = performance.now();
let i = 0;
function tranche() {
    const fin = performance.now() + ${TRANCHE_MS};
    while (performance.now() < fin) { /* calcul */ }
    if (++i < ${TRANCHES}) setTimeout(tranche, 0);
    else parent.postMessage({ jeton: 'jeton-banc', tranches: i, cadreMs: Math.round(performance.now() - t0) }, '*');
}
setTimeout(tranche, 0);
</script>`;

function ecrire(nom, info, data) {
    mkdirSync(OUT, { recursive: true });
    const fichier = join(OUT, `${nom}-${info.project.name}.json`);
    writeFileSync(fichier, JSON.stringify(data, null, 2));
    console.log(`[turnstile] ${fichier}\n${JSON.stringify(data, null, 2)}`);
}

// Page du jeu (?test=1&envoiRapport=1, carte Campagne), profil du projet ; scriptTurnstile(route) : réponse au script ;
// relais simulé (202, issue n° 7, CORS de l'origine exacte)
async function ouvrir(page, context, info, scriptTurnstile) {
    const touch = info.project.name === 'webkit-iphone';
    if (touch) await context.addInitScript(iphoneInit);
    const j = journey(page, { touch });
    const relais = [];
    const scripts = [];
    await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/turnstile/v0/api.js') {
            scripts.push({ t: Date.now(), url: request.url() });
            return scriptTurnstile(route);
        }
        if (url.hostname === 'challenges.cloudflare.com' && url.pathname === '/banc/defi.html') {
            return route.fulfill({ status: 200, contentType: 'text/html', body: DEFI });
        }
        if (request.url() === RELAIS) {
            const origine = request.headers().origin;
            const cors = { 'Access-Control-Allow-Origin': origine, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-Turnstile-Jeton',
                'Access-Control-Allow-Methods': 'POST, OPTIONS' };
            if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
            relais.push({ t: Date.now(), jeton: request.headers()['x-turnstile-jeton'] });
            return route.fulfill({ status: 202, headers: cors, contentType: 'application/json', body: JSON.stringify({ issue: 7, regroupe: false }) });
        }
        return route.fallback();
    });
    return { j, relais, scripts, touch };
}

// État lu dans la page : bouton, infobulle (message complet), « en attente », événements « rapport-* » du journal, file
async function etat(page) {
    return page.evaluate(() => {
        const b = document.getElementById('perf-rapport');
        const r = window.__sim.anomalies.relay();
        const evenements = (window.__sim.journal.current?.evenements ?? []).filter((e) => /rapport/.test(e.type)).map((e) => `${e.type} : ${e.detail}`);
        return { bouton: b.textContent, infobulle: b.title, attente: document.getElementById('perf-attente').textContent.trim(),
            envois: r.envois.map((e) => `${e.etat}${e.motif ? ` ${e.motif}` : ''}${e.detail ? ` (${e.detail})` : ''}${e.file ? ' [file]' : ''}`),
            file: r.attente.length, evenements, enLigne: navigator.onLine };
    });
}

// « Envoyer le rapport » du panneau P (clic du DOM : profils tactiles), panneau ouvert par la touche P
async function envoyer(page) {
    if (await page.locator('#perf').isHidden()) await page.keyboard.press('KeyP');
    await page.evaluate(() => document.getElementById('perf-rapport').click());
}
const finEnvoi = (page, timeout = 120_000) => page.waitForFunction(() => {
    const t = document.getElementById('perf-rapport').textContent;
    return !/Envoi du rapport|Instantané en cours/.test(t);
}, null, { timeout, polling: 100 });

// Images par seconde de la page pendant ms millisecondes (requestAnimationFrame)
const cadence = (page, ms = 3000) => page.evaluate((duree) => new Promise((resolve) => {
    let n = 0; const t0 = performance.now();
    const pas = () => { n++; if (performance.now() - t0 < duree) requestAnimationFrame(pas); else resolve(Math.round(n / ((performance.now() - t0) / 1000) * 10) / 10); };
    requestAnimationFrame(pas);
}), ms);

test('script Turnstile coupé (onerror) au menu : message, journal, file ; deux appuis ; renvoi au lancement suivant', async ({ page, context }, info) => {
    let coupe = true;
    const { j, relais, scripts } = await ouvrir(page, context, info, (route) => (coupe ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'text/javascript', body: API })));
    await j.open('&carte=campagne&envoiRapport=1');
    const t0 = Date.now();
    await envoyer(page);
    await finEnvoi(page);
    const premier = { ms: Date.now() - t0, ...(await etat(page)) };
    await envoyer(page);
    await finEnvoi(page);
    const second = await etat(page);
    // Lancement suivant (même profil : localStorage gardé), script joignable : renvoi de la file 20 s après le lancement
    coupe = false;
    const avantRelais = relais.length;
    const tRecharge = Date.now();
    await page.reload();
    await page.waitForFunction(() => window.__sim?.phase === 'menu', null, { timeout: 15 * 60_000 });
    const tMenu = Date.now();
    await expect.poll(() => relais.length, { timeout: 120_000, intervals: [250] }).toBeGreaterThan(avantRelais);
    const tPremierRenvoi = Date.now();
    await expect.poll(async () => (await page.evaluate(() => window.__sim.anomalies.relay().attente.length)), { timeout: 120_000 }).toBe(0);
    const apres = await etat(page);
    ecrire('bloque', info, { premier, second, renvoi: { menuApresRechargeMs: tMenu - tRecharge, premierRenvoiApresMenuMs: tPremierRenvoi - tMenu,
        rapportsRecus: relais.length - avantRelais, ...apres }, scripts: scripts.length });
});

test('script Turnstile sans réponse : aucune limite de temps ; deuxième appui ; réponse tardive', async ({ page, context }, info) => {
    let retenue = null;
    const { j, relais } = await ouvrir(page, context, info, (route) => { retenue = route; });
    await j.open('&carte=campagne&envoiRapport=1');
    await envoyer(page);
    await expect.poll(() => retenue !== null, { timeout: 60_000 }).toBe(true);
    await page.waitForTimeout(ATTENTE_BLOQUE_MS);
    const apresAttente = await etat(page);
    await envoyer(page);
    await page.waitForTimeout(2000);
    const secondAppui = await etat(page);
    const flush = await page.evaluate(() => window.__sim.anomalies.flushRelay());
    // Réponse enfin donnée : l'envoi reprend-il ?
    const t0 = Date.now();
    await retenue.fulfill({ status: 200, contentType: 'text/javascript', body: API });
    await finEnvoi(page);
    await expect.poll(() => relais.length, { timeout: 120_000 }).toBeGreaterThanOrEqual(2);
    const fin = { msApresReponse: Date.now() - t0, ...(await etat(page)) };
    ecrire('sans-reponse', info, { attenteMs: ATTENTE_BLOQUE_MS, apresAttente, secondAppui, renvoiPendantAttente: flush, fin, rapportsRecus: relais.length });
});

test('défi simulé (cadre d\'une autre origine, calcul sur son fil) : durée jusqu\'au jeton au menu puis en vol', async ({ page, context }, info) => {
    const { j } = await ouvrir(page, context, info, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: API }));
    await j.open('&carte=campagne&envoiRapport=1');
    const mesurer = async (lieu) => {
        const out = [];
        for (let k = 0; k < 3; k++) {
            const avant = await page.evaluate(() => window.__banc?.jetons.length ?? 0);
            const fps = cadence(page, 4000);
            await envoyer(page);
            await finEnvoi(page);
            await page.waitForFunction((n) => (window.__banc?.jetons.length ?? 0) > n, avant, { timeout: 120_000 });
            const jeton = await page.evaluate(() => window.__banc.jetons.at(-1));
            out.push({ lieu, ...jeton, fps: await fps, bouton: await page.evaluate(() => document.getElementById('perf-rapport').textContent) });
            await page.waitForTimeout(1000);
        }
        return out;
    };
    const menu = await mesurer('menu');
    await page.keyboard.press('KeyP');
    await j.toHangar('campagne');
    await j.departAndFly('c172', 4);
    const vol = await mesurer('vol');
    const calme = Math.round(TRANCHES * TRANCHE_MS);
    ecrire('defi', info, { tranches: TRANCHES, trancheMs: TRANCHE_MS, calculMs: calme, menu, vol });
});
