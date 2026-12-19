// US-134 (provisoire) : baisse de la qualité automatique en vol sans gel (rapport v767 du 13/12/2026 : iPad, Safari 27,
// F-15 sur Provence en vue cabine ; la qualité automatique passe de Moyen à Bas à t = 72,9 s et l'image suivante dure
// 13,2 s, « rendu 13229 ms » ; puis 392 ms au retour en vue extérieure). Cause : ombres coupées (shadowMap.enabled,
// castShadow, carte fine cachée) et éclairage léger (cubemap du ciel de 32 au lieu de 128 px, carte PMREM d'une autre
// hauteur) changeaient la clé du programme de chaque matière éclairée : tout recompilé à la première image, au premier
// usage (voir tests/qualite-vol-programmes.test.js, la même chose sans navigateur).
// Profil : iPad du rapport (user agent de Safari sur iPadOS, écran tactile : Device.js reconnaît l'iPad, memoryLimited :
// MSAA 2, ombres 1024, pas de lissage temporel), 1180 × 788 en densité 2, préréglage Moyen (celui que le jeu choisit sur
// tablette) ; Chromium (projet chromium) et WebKit (projet webkit-iphone). F-15 en vol sur Provence, vue cabine, pilote de
// test (ailes à plat, altitude tenue) ; baisse Moyen -> Bas par le chemin de la qualité automatique
// (window.__sim.lowerPresetAuto : js/sim/SettingsUi.js, lowerPreset ; la décision de FpsGovernor est coupée en mode test).
// Jugé : aucun programme créé pendant une image après la baisse (premier usage : compilation dans l'image, ce qui figeait
// l'écran sur l'iPad), en cabine puis en vue extérieure ; cible de la scène gardée (mêmes échantillons du MSAA, même
// texture de profondeur attachée : sous Metal, l'état de dessin de chaque programme en dépend, voir
// Graphics.setAntialias) ; sous Chromium aussi, aucune image de plus de 1 s (WebKit sous Windows : rendu logiciel à
// ~10 i/s, durées non jugées, comme tests/e2e/images-vol.spec.js).
// Relevé (pièce jointe « qualite-vol ») : programmes créés, plus longues images, état du rendu avant et après.
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const MAX_FRAME_MS = 1000;

// Sonde posée avant les scripts du jeu : intervalle entre deux rappels d'image (performance.now au début du rappel)
function probe() {
    const frames = [];
    let last = 0;
    const loop = () => {
        const now = performance.now();
        if (last && !document.hidden) frames.push({ at: Math.round(last), ms: Math.round(now - last) });
        last = now;
        if (frames.length > 20000) frames.splice(0, 10000);
        requestAnimationFrame(loop);
    };
    window.__qualite = { frames };
    requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { last = 0; });
}

test.describe('qualité automatique en vol', () => {
    test.use({ viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA });

    test('US-134 : iPad, F-15 en cabine sur Provence, Moyen -> Bas par la qualité automatique : aucun programme compilé en vol, aucune image > 1 s', async ({ page, browserName }, testInfo) => {
        await page.addInitScript(iphoneInit);
        await page.addInitScript(probe);
        await page.addInitScript(() => localStorage.setItem('esme-menu-vu', '1'));
        await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
        });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));

        await page.goto('/?test=1&carte=provence&qualite=moyen');
        await waitStarted(page);
        expect(await page.evaluate(() => document.documentElement.classList.contains('tablette')), 'interface tablette').toBe(true);
        const click = (selector) => page.evaluate((sel) => document.querySelector(sel).click(), selector);
        await click('#mp-vol-libre');
        await waitPhase(page, 'carte');
        await click('#carte-liste button[data-carte="provence"]');
        await click('#carte-continuer');
        await waitPhase(page, 'aerodrome', LOADING);
        await click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await click('#hangar-avions [data-avion="f15"]');
        await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
        await click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.evaluate(() => [...document.querySelectorAll('#depart-liste button')].find((b) => /Piste/.test(b.textContent)).click());
        await waitPhase(page, 'vol');
        // En vol, vue cabine, comme le joueur du rapport ; programmes créés pendant une image du rendu relevés (ceux que
        // la compilation d'avance n'a pas couverts)
        await page.evaluate(() => {
            window.__sim.placeInFlight({ altitudeFt: 3000, speedKt: 350, headingDeg: 140 });
            const controls = window.__sim.controls, before = controls.beforeTick;
            const start = window.__sim.state.altitude;
            controls.beforeTick = (dt) => {
                before?.(dt);
                const st = window.__sim.state, clamp = (v, m) => Math.max(-m, Math.min(m, v));
                window.__sim.setInput({ roll: clamp(-st.roll * 2, 0.4), pitch: clamp(-st.verticalSpeed * 0.03 - (st.altitude - start) * 0.002, 0.5) });
            };
            window.__sim.setThrottle(0.75);
            if (window.esmeDebug.chaseView()) window.esmeDebug.toggleView();
            const { renderer, graphics } = window.esmeDebug;
            const render = graphics.render;
            window.__qualite.created = [];
            graphics.render = function (...args) {
                const known = new Set(renderer.info.programs), start = performance.now();
                try { return render.apply(this, args); } finally {
                    const fresh = renderer.info.programs.filter((p) => !known.has(p));
                    if (fresh.length) window.__qualite.created.push({ at: Math.round(start), ms: Math.round(performance.now() - start), vue: window.esmeDebug.chaseView() ? 'extérieure' : 'cabine', preset: window.__sim.preset, programmes: fresh.map((p) => `${p.name} [${String(p.cacheKey).slice(0, 60)}]`) });
                }
            };
        });
        // (premières secondes en cabine : ce qui n'aurait pas été préparé avant le vol est compilé ici, hors du jugement)
        await waitSimSeconds(page, 5);
        const renderState = () => page.evaluate(() => {
            const { graphics, renderer } = window.esmeDebug;
            return `préréglage ${window.__sim.preset}, ombres ${renderer.shadowMap.enabled ? 'activées' : 'coupées'} (intensité ${graphics.sunLight.shadow.intensity}, carte ${graphics.sunLight.shadow.mapSize.x}), éclairage ${graphics.lightingLevel} (cubemap ${graphics.environment.cube?.width ?? '-'}), ${renderer.info.programs.length} programmes`;
        });
        const before = await renderState();
        expect(before, 'départ en Moyen').toMatch(/^préréglage moyen/);
        // (cible de la scène : échantillons du MSAA et texture de profondeur attachée, par son identifiant)
        const sceneTarget = () => page.evaluate(() => {
            const target = window.esmeDebug.graphics.composer.renderTarget1;
            return { samples: target.samples, depthTexture: target.depthTexture?.uuid ?? null };
        });
        const targetBefore = await sceneTarget();
        expect(targetBefore.depthTexture, 'Moyen : profondeur de la scène attachée (occlusion ambiante, nuages volumiques)').not.toBeNull();

        // --- Baisse par la qualité automatique, en cabine ---
        const from = await page.evaluate(() => {
            window.__sim.lowerPresetAuto('bas');
            return performance.now();
        });
        await waitSimSeconds(page, 5);
        const afterCabin = await renderState();
        expect(afterCabin, 'qualité automatique : Bas').toMatch(/^préréglage bas/);
        const targetAfter = await sceneTarget();
        // --- Retour en vue extérieure (rapport : 392 ms à ce moment), puis de nouveau en cabine ---
        await page.evaluate(() => window.esmeDebug.toggleView());
        await waitSimSeconds(page, 3);
        await page.evaluate(() => window.esmeDebug.toggleView());
        await waitSimSeconds(page, 3);
        const to = await page.evaluate(() => performance.now());

        const { created, frames, anomalies, snapshots } = await page.evaluate(() => ({ created: window.__qualite.created, frames: window.__qualite.frames,
            anomalies: window.__sim.anomalies.entries, snapshots: window.__sim.anomalies.snapshots() }));
        const inFlight = created.filter((c) => c.at >= from - 50 && c.at <= to);
        const long = frames.filter((f) => f.at >= from - 50 && f.at <= to).sort((a, b) => b.ms - a.ms);
        const lines = [`Qualité automatique Moyen -> Bas en vol (${testInfo.project.name}) : avant ${before} ; après ${afterCabin}`,
            `cible de la scène : avant ${JSON.stringify(targetBefore)} ; après ${JSON.stringify(targetAfter)}`,
            `plus longues images après la baisse : ${long.slice(0, 5).map((f) => `${f.ms} ms (+${Math.round(f.at - from)} ms)`).join(', ') || '-'}`,
            // (diagnostic en temps réel : anomalies notées pendant la partie, instant par rapport à la baisse ; instantanés
            // des graves. US-155, constat du 19/12/2026 : image de 3004 ms, puis 2384 ms juste après, sous charge)
            `anomalies notées : ${anomalies.map((e) => `${e.type} ${e.gravite} (${e.t * 1000 - from >= 0 ? '+' : ''}${Math.round(e.t * 1000 - from)} ms${e.fois > 1 ? `, ×${e.fois}` : ''}${Number.isFinite(e.valeurs?.ms) ? `, ${e.valeurs.ms} ms` : ''}${Number.isFinite(e.valeurs?.ifs) ? `, ${e.valeurs.ifs} i/s` : ''})`).join(', ') || '-'}`,
            `instantanés : ${snapshots.map((s) => JSON.stringify(s)).join(', ') || '-'}`,
            ...inFlight.map((c) => `programmes créés au rendu (+${Math.round(c.at - from)} ms, ${c.ms} ms, vue ${c.vue}, ${c.preset}) : ${c.programmes.length} : ${c.programmes.slice(0, 12).join(', ')}`)];
        console.log(lines.join('\n'));
        await testInfo.attach('qualite-vol', { body: lines.join('\n'), contentType: 'text/plain' });

        expect(errors, 'aucune erreur de page').toEqual([]);
        expect(await page.evaluate(() => window.__sim.phase), 'toujours en vol').toBe('vol');
        // Cible de la scène gardée : sinon, sous Metal, état de dessin de chaque programme refait à son premier dessin
        expect(targetAfter, `cible de la scène après la baisse (échantillons, profondeur attachée)\n${lines.join('\n')}`).toEqual(targetBefore);
        // Aucun programme compilé au premier usage après la baisse : la variante de chaque matière reste celle du préchauffage
        expect(inFlight.flatMap((c) => c.programmes), `programmes compilés pendant une image après la baisse\n${lines.join('\n')}`).toEqual([]);
        if (browserName === 'chromium') {
            expect(long[0]?.ms ?? 0, `plus longue image après la baisse\n${lines.join('\n')}`).toBeLessThanOrEqual(MAX_FRAME_MS);
        }
    });
});
