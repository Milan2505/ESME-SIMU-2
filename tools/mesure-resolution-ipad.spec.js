// Mesure (enquête 2 du 11/12/2026, rapport iPad v725 « resolution-rafale », carte Mer, F-15 sur le pont) : parcours du
// joueur relevé seconde par seconde par la résolution automatique. Hors des tests (aucune attente vérifiée) : lancé seul,
//   npx playwright test --config=tools/mesure-resolution-ipad.config.mjs
// Chromium (carte graphique du poste), profil iPad (UA « Macintosh » de Safari, tactile, 1180 x 788, densité 2 : résolution
// automatique de 1,5 à 1, hystérésis de l'iPad), ?test=1&qualite=moyen ; carte Mer choisie au menu (rechargement et entrée
// directe dans la partie, comme la session fiy74m357ctp), aérodrome, hangar (F-15), départ, vol en temps réel.
// Relevé (mesures/diag-ipad-*.json et sortie) : phases, chaque seconde mesurée par Graphics.adaptResolution (i/s, jugée ou
// non, rapport de pixels, secondes basses comptées), chaque changement (pile d'appel), intervalles d'images > 50 ms,
// à-coups notés par le jeu, anomalies du diagnostic. Le FpsGovernor est coupé en mode test : les secondes relevées
// permettent de le rejouer (tests/resolution-prereglage-auto.test.js).
// Variables : ESME_DIAG_GPU_MS (ms ajoutées par image et par million de pixels rendus : appareil lent simulé, 0 par
// défaut ; 12 reproduit la session du rapport), ESME_DIAG_CPU (processeur ralenti N fois par CDP), ESME_DIAG_PAUSES
// (attentes du joueur à l'aérodrome, au hangar et au départ, en s : « 5,10,3 » comme la session), ESME_DIAG_AVION
// (« f15 » : appareil gardé de la session d'avant, chargé avec la carte ; sinon Cessna, F-15 choisi au hangar),
// ESME_DIAG_VOL_S (secondes de vol, 40).
// Mesures du 11/12/2026 (RTX 5070 Ti, poste partagé) : gpu 0 : aucun changement ; gpu 12 : 5 baisses à 18,7 / 23,8 /
// 28,9 / 38,1 / 43,2 s et « resolution-rafale » à 43,2 s, comme la session (41,4 s).
import { test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { waitPhase, waitStarted, LOADING } from '../tests/e2e/sim-time.js';

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
test.use({ userAgent: IPAD_UA, hasTouch: true, viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2 });

const GPU_MS = Number(process.env.ESME_DIAG_GPU_MS ?? 0);
const FLIGHT_S = Number(process.env.ESME_DIAG_VOL_S ?? 40);
const PAUSES = (process.env.ESME_DIAG_PAUSES ?? '0,0,0').split(',').map((s) => Number(s) * 1000);   // (attente du joueur : aérodrome, hangar, départ, s réelles)
const PAUSE = PAUSES[0];
const CPU = Number(process.env.ESME_DIAG_CPU ?? 1);   // (processeur ralenti CPU fois, CDP)
const AVION = process.env.ESME_DIAG_AVION ?? '';   // (f15 : avion gardé de la session d'avant, chargé avec la carte)

async function hook(page) {
    await page.addInitScript(([gpuMs, avion]) => {
        try { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5, configurable: true }); } catch { /* déjà */ }
        try { localStorage.setItem('guide-plein-ecran', '0'); if (avion) localStorage.setItem('avion', avion); } catch { /* stockage */ }
        const log = window.__diag = { seconds: [], changes: [], frames: [], phases: [], gpuMs };
        let lastPhase = null, lastRaf = 0;
        const raf = (t) => {
            if (lastRaf && t - lastRaf > 50) log.frames.push({ t: +(t / 1000).toFixed(2), ms: Math.round(t - lastRaf), phase: lastPhase });
            lastRaf = t;
            requestAnimationFrame(raf);
        };
        requestAnimationFrame(raf);
        const timer = setInterval(() => {
            const g = window.esmeDebug?.graphics;
            let phase = null;
            try { phase = window.__sim?.phase ?? null; } catch { /* pas prête */ }
            if (phase !== lastPhase) { lastPhase = phase; log.phases.push({ t: +(performance.now() / 1000).toFixed(2), phase }); }
            if (!g || g.__diag) return;
            g.__diag = true;
            const adapt = g.adaptResolution;
            g.adaptResolution = function (canResize, cap) {
                const q = this._quality, start = q.start, frames = q.frames + 1, now = performance.now();
                adapt.call(this, canResize, cap);
                if (q.start !== start) {
                    log.seconds.push({ t: +(now / 1000).toFixed(2), fps: +((frames * 1000) / (now - start)).toFixed(1), canResize, cap, phase: lastPhase,
                        ratio: +this.renderer.getPixelRatio().toFixed(2), held: now < q.holdUntil, bad: q.badSeconds, good: q.goodSeconds });
                }
            };
            const onPixelRatio = g.onPixelRatio;
            g.onPixelRatio = (ratio, ...rest) => {
                log.changes.push({ t: +(performance.now() / 1000).toFixed(2), de: +g.renderer.getPixelRatio().toFixed(2), a: +ratio.toFixed(2), phase: lastPhase,
                    pile: new Error().stack.split('\n').slice(2, 5).map((s) => s.trim()).join(' < ') });
                onPixelRatio?.(ratio, ...rest);
            };
            if (gpuMs > 0) {
                const render = g.render;
                g.render = function (...args) {
                    const r = render.apply(this, args);
                    const canvas = this.renderer.domElement;
                    const until = performance.now() + gpuMs * (canvas.width * canvas.height) / 1e6;
                    while (performance.now() < until) { /* appareil lent simulé */ }
                    return r;
                };
            }
        }, 20);
        addEventListener('pagehide', () => clearInterval(timer));
    }, [GPU_MS, AVION]);
}

test('parcours iPad Mer F-15 : résolution automatique relevée', async ({ page }) => {
    const step = (m) => console.log(new Date().toISOString().slice(11, 19), m);
    page.setDefaultTimeout(180_000);
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await hook(page);
    if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await page.goto('/?test=1&qualite=moyen');
    await waitStarted(page);
    step('menu');
    await page.click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    step('carte');
    await page.click('#carte-liste button[data-carte="mer"]');
    await page.click('#carte-continuer');
    // (rechargement sur la carte Mer, entrée directe dans la partie)
    await page.waitForFunction(() => window.__sim?.phase === 'aerodrome', null, { timeout: LOADING, polling: 100 });
    step('aerodrome');
    await page.waitForTimeout(PAUSE);
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    step('hangar ' + await page.evaluate(() => window.__sim.aircraftType));
    await page.waitForTimeout(PAUSES[1] / 2);
    if (await page.evaluate(() => window.__sim.aircraftType) !== 'f15') {
        await page.click('#hangar-avions [data-avion="f15"]');
        await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 100 });
    }
    await page.waitForTimeout(PAUSES[1] / 2);
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    step('depart');
    await page.waitForTimeout(PAUSES[2]);
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    step('vol');
    await page.waitForTimeout(FLIGHT_S * 1000);
    const result = await page.evaluate(() => ({ ...window.__diag, aCoups: window.esmeFreezes().aCoups, anomalies: window.__sim.anomalies.entries, preset: window.__sim.preset,
        position: window.__sim.state && [window.__sim.state.altitude], max: window.esmeDebug.graphics._autoMaxRatio(), css: window.esmeDebug.graphics._cssSize,
        hysteresis: window.esmeDebug.graphics.resolutionRules }));
    mkdirSync('mesures', { recursive: true });
    const name = `mesures/diag-ipad-gpu${GPU_MS}-pauses${PAUSES.join("-")}-${AVION}-cpu${CPU}-${Date.now()}.json`;
    writeFileSync(name, JSON.stringify(result, null, 1));
    console.log(name);
    console.log('phases', JSON.stringify(result.phases));
    console.log('changements', JSON.stringify(result.changes, null, 0));
    console.log('anomalies', JSON.stringify(result.anomalies.map((e) => ({ type: e.type, t: e.t, v: e.valeurs }))));
    console.log('secondes', result.seconds.map((s) => `${s.t}:${s.phase}:${s.fps}${s.canResize ? '' : 'x'}${s.held ? 'h' : ''}/${s.ratio}/b${s.bad}`).join(' '));
    console.log('images>50', JSON.stringify(result.frames.slice(0, 80)));
    console.log('aCoups', JSON.stringify(result.aCoups));
});
