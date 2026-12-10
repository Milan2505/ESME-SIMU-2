// Préréglages de qualité changés en vol (rapports v650 du 07/12/2026, F-15 sur Provence : « erreur-webgl » 1286,
// INVALID_FRAMEBUFFER_OPERATION, après un changement de préréglage, et « fuite-memoire-gpu » de 100,5 Mo en 303 s, le
// préréglage étant passé par Moyen, Bas, Ultra et Haut). F-15 en vol sur Provence, vue cabine (HUD dessiné), écran à
// densité 1,5 (la résolution automatique a alors plusieurs crans, comme sur le poste des rapports) :
// 1. Haut, résolution automatique baissée d'un cran, Bas, Ultra : aucune erreur WebGL (gl.getError, diagnostic continu,
//    console de Chromium), scène à l'écran. Avant : la texture de profondeur de la scène, détachée en Bas, y était
//    recréée à sa taille d'avant par le HUD qui la lisait encore, et revenait telle quelle en Ultra sur une cible d'une
//    autre taille : cible de la scène incomplète, 1286 à chaque image (blitFramebuffer : « Attachments are not all the
//    same size »), écran noir où seul le HUD restait (Graphics._resetSceneTarget, HudPass).
// 2. Mémoire GPU de l'inventaire à préréglage égal : Haut au retour comme au départ ; cibles de rendu en Bas les mêmes
//    après Ultra qu'après Haut. Avant : cartes d'ombres, cibles du lissage temporel, des nuages volumiques, du halo et de
//    l'occlusion ambiante gardées quand leur effet était coupé (94 Mo après Haut, 318 Mo après Ultra : Graphics,
//    releaseTargets, setShadows).
// 3. Détecteur de fuite (AnomalyMonitor.memory, fenêtre raccourcie à 40 s) : Moyen puis Ultra, +280 Mo légitimes, aucune
//    « fuite-memoire-gpu » ; une vraie fuite (16 Mo de textures par seconde, préréglage inchangé) est toujours relevée.
import { test, expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { describeEntries } from './anomalies-commun.js';

// (960 × 540 à densité 1,5 : résolution automatique de 1 à 1,5, image rendue de 0,5 à 1,2 million de points)
test.use({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1.5 });

test('F-15 sur Provence, préréglages changés en vol : aucune erreur WebGL, mémoire égale à préréglage égal, pas de fausse fuite', async ({ page }, testInfo) => {
    const glConsole = [];
    page.on('console', (m) => { if (/INVALID_|GL_INVALID|GL_OUT_OF|Framebuffer is incomplete/.test(m.text())) glConsole.push(m.text().slice(0, 300)); });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    await page.goto('/?test=1&qualite=haut&carte=provence');
    await waitStarted(page);
    const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="provence"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.evaluate(() => [...document.querySelectorAll('#depart-liste button')].find((b) => /Piste/.test(b.textContent)).click());
    await waitPhase(page, 'vol');
    // En vol (ailes à plat, altitude tenue par un pilote de test à chaque pas de physique), vue cabine : HUD dessiné
    await page.evaluate(() => {
        window.__sim.placeInFlight({ altitudeFt: 6000, speedKt: 420, headingDeg: 90 });
        const controls = window.__sim.controls, before = controls.beforeTick;
        const start = window.__sim.state.altitude;
        controls.beforeTick = (dt) => {
            before?.(dt);
            const st = window.__sim.state, clamp = (v, m) => Math.max(-m, Math.min(m, v));
            window.__sim.setInput({ roll: clamp(-st.roll * 2, 0.4), pitch: clamp(-st.verticalSpeed * 0.03 - (st.altitude - start) * 0.002, 0.5) });
        };
        window.__sim.setThrottle(0.75);
        if (window.esmeDebug.chaseView()) window.esmeDebug.toggleView();
        // Résolution automatique figée (elle suit les i/s du poste) : son cran est changé ici à la main
        const graphics = window.esmeDebug.graphics;
        graphics.resolutionRules = { ...graphics.resolutionRules, low: Infinity, high: Infinity };
    });
    await waitSimSeconds(page, 3);
    const hud = await page.evaluate(async () => {
        const overlay = await import('/js/Overlay.js');
        return overlay.overlayRoots(window.esmeDebug.scene).filter(overlay.isHud).length;
    });
    expect(hud, 'HUD du F-15 dessiné en vue cabine').toBeGreaterThan(0);

    // État après quelques images : mémoire de l'inventaire (Mo), taille de l'image rendue, erreurs WebGL (lues ici, par
    // le diagnostic continu et dans la console), image avant la passe finale, en lumière linéaire (balayage de chaque
    // point ; luminance moyenne et au centre de la vignette de la sonde : 0,11 et 0,13 à 0,17 ici, 0 quand la scène
    // n'arrive plus à l'écran, HUD seul sur fond noir)
    const steps = [];
    const settle = async (label, seconds = 3) => {
        await waitSimSeconds(page, seconds);
        const step = await page.evaluate(async (lab) => {
            const sim = window.__sim, { renderer, graphics } = window.esmeDebug;
            const gl = renderer.getContext();
            const codes = [];
            for (let code = gl.getError(); code && codes.length < 8; code = gl.getError()) codes.push(code);
            const scan = await sim.anomalies.scanImage();
            const m = sim.memory(), target = graphics.composer.renderTarget1, last = sim.anomalies.probe().derniere;
            return { etape: lab, preset: sim.preset, phase: sim.phase, gpu: (m.textures + m.geometries + m.renderTargets) / 1048576, cibles: m.renderTargets / 1048576,
                taille: `${Math.floor(target.width)} x ${Math.floor(target.height)}`, rapport: renderer.getPixelRatio(), erreurs: codes,
                diagnostic: sim.anomalies.entries.filter((e) => e.type === 'erreur-webgl').map((e) => e.valeurs.code ?? e.valeurs.message),
                image: { nan: scan.nan, inf: scan.inf, max: scan.peak, moyenne: last?.moyenne ?? null, centre: last?.centre ?? null } };
        }, label);
        steps.push(step);
        console.log(`${label} : ${step.preset}, GPU ${step.gpu.toFixed(1)} Mo (cibles ${step.cibles.toFixed(1)}), image ${step.taille} (rapport ${step.rapport.toFixed(2)}), erreurs WebGL ${JSON.stringify(step.erreurs)} / diagnostic ${JSON.stringify(step.diagnostic)}, luminance max ${step.image.max.toFixed(2)}, moyenne ${step.image.moyenne?.toFixed(3)}, au centre ${step.image.centre?.toFixed(3)}`);
        await page.screenshot({ path: testInfo.outputPath(`${steps.length}-${label.replace(/[^a-zA-Z0-9]+/g, '-')}.png`) });
        expect.soft(step.phase, `${label} : en vol`).toBe('vol');
        expect.soft(step.erreurs, `${label} : erreurs WebGL (gl.getError)`).toEqual([]);
        expect.soft(step.diagnostic, `${label} : erreur-webgl du diagnostic`).toEqual([]);
        expect.soft(step.image.max, `${label} : image dessinée (luminance la plus forte)`).toBeGreaterThan(0.05);
        expect.soft(step.image.moyenne, `${label} : scène à l'écran (luminance moyenne de l'image)`).toBeGreaterThan(0.02);
        expect.soft(step.image.nan + step.image.inf, `${label} : ni NaN ni infini`).toBe(0);
        return step;
    };
    const preset = (name) => page.evaluate((p) => window.__sim.settings.applyPreset(p, { auto: false }), name);

    // --- 1. Résolution automatique baissée d'un cran en Haut, puis Bas, puis Ultra ---
    const range = await page.evaluate(() => { const g = window.esmeDebug.graphics; return [g._autoMinRatio(), g._autoMaxRatio()]; });
    expect(range[1], 'résolution automatique : plusieurs crans').toBeGreaterThan(range[0] + 0.2);
    await page.evaluate((ratio) => window.esmeDebug.graphics.setPixelRatio(ratio), range[1]);
    const start = await settle('Haut au départ');
    await page.evaluate((ratio) => window.esmeDebug.graphics.setPixelRatio(ratio), range[0]);
    const lowered = await settle('Haut, résolution baissée');
    expect(lowered.taille, 'image rendue plus petite').not.toBe(start.taille);
    await preset('bas');
    const lowAfterHigh = await settle('Bas après Haut');
    await preset('ultra');
    await settle('Ultra après Bas');
    // (le diagnostic continu lit gl.getError toutes les 5 s, en temps réel)
    await page.waitForTimeout(6000);
    await settle('Ultra, 6 s après', 0.5);

    // --- 2. Mémoire à préréglage égal ---
    await preset('bas');
    const lowAfterUltra = await settle('Bas après Ultra');
    await preset('moyen');
    await settle('Moyen');
    await preset('haut');
    const back = await settle('Haut au retour');
    expect.soft(back.taille, 'même image rendue au retour').toBe(start.taille);
    expect.soft(Math.abs(lowAfterUltra.cibles - lowAfterHigh.cibles), `cibles de rendu en Bas : ${lowAfterHigh.cibles.toFixed(1)} Mo après Haut, ${lowAfterUltra.cibles.toFixed(1)} Mo après Ultra`).toBeLessThan(2);
    expect.soft(Math.abs(back.cibles - start.cibles), `cibles de rendu en Haut : ${start.cibles.toFixed(1)} Mo au départ, ${back.cibles.toFixed(1)} Mo au retour`).toBeLessThan(2);
    // (textures et géométries : le décor chargé suit la position de l'avion, quelques Mo d'écart)
    expect.soft(Math.abs(back.gpu - start.gpu), `mémoire GPU en Haut : ${start.gpu.toFixed(1)} Mo au départ, ${back.gpu.toFixed(1)} Mo au retour`).toBeLessThan(40);
    expect.soft(glConsole, 'erreurs WebGL dans la console').toEqual([]);

    // --- 3. Détecteur de fuite : écart entre préréglages, puis vraie fuite ---
    const leaks = () => page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'fuite-memoire-gpu'));
    await page.evaluate(() => window.__sim.anomalies.configure({ leak: { every: 1, window: 40, js: 1e6 } }));
    await preset('moyen');
    await page.waitForTimeout(16_000);
    const medium = await page.evaluate(() => { const m = window.__sim.memory(); return (m.textures + m.geometries + m.renderTargets) / 1048576; });
    await preset('ultra');
    await page.waitForTimeout(50_000);
    const ultra = await page.evaluate(() => { const m = window.__sim.memory(); return (m.textures + m.geometries + m.renderTargets) / 1048576; });
    const limit = await page.evaluate(() => window.__sim.anomalies.thresholds.leak.gpu);
    console.log(`détecteur de fuite : Moyen ${medium.toFixed(1)} Mo, Ultra ${ultra.toFixed(1)} Mo (seuil ${limit} Mo) ; relevé : ${describeEntries(await leaks()) || 'rien'}`);
    expect(ultra - medium, 'écart légitime entre Moyen et Ultra au-dessus du seuil du détecteur').toBeGreaterThan(limit);
    expect.soft(await leaks(), `écart entre deux préréglages pris pour une fuite : ${describeEntries(await leaks())}`).toEqual([]);
    // Vraie fuite, préréglage inchangé : 16 Mo de textures par seconde pendant 30 s
    const before = (await leaks()).reduce((n, e) => n + e.fois, 0);
    await page.evaluate(() => window.__sim.anomalies.provoke('fuite', 30));
    await simWait(page, (n) => window.__sim.anomalies.entries.filter((e) => e.type === 'fuite-memoire-gpu').reduce((a, e) => a + e.fois, 0) > n, before, { sim: 45 });
    console.log(`vraie fuite relevée : ${describeEntries(await leaks())}`);

    expect(errors).toEqual([]);
    console.log(`étapes : ${steps.map((s) => `${s.etape} ${s.gpu.toFixed(0)} Mo`).join(' ; ')}`);
});
