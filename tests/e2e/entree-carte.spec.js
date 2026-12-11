// Entrée dans la carte depuis le menu (diagnostic du 11/12/2026, rapport v725 d'un iPad : à-coup « hors image » de
// 1 332 ms au passage « chargement (shaders) » -> « aerodrome » sur la carte Mer ; relevé F9 v653 sur PC : 3,0 s à
// l'entrée dans la carte). Parcours du joueur : page ouverte sur la carte Mer, menu principal, Vol libre, carte Mer
// (celle déjà chargée), Continuer : écran de chargement (préchauffage du monde, warmUpWorld, appareil du départ,
// prepareAircraft), puis choix de l'aérodrome.
// Une sonde posée avant les scripts du jeu relève les vrais trous entre deux images (requestAnimationFrame), le temps de
// chaque appel WebGL et de quelques méthodes du rendu pendant chacun. Le test vérifie que les à-coups relevés par le jeu
// (esmeFreezes().aCoups, ceux du rapport envoyé par le joueur) sont de vrais trous : avant, drawFrame rendait la main
// avant l'enregistreur pendant tout l'écran de chargement, et toute sa durée était notée comme un seul trou « hors image ».
// Profil : iPad du rapport (user agent de Safari sur iPadOS, écran tactile : Device.js reconnaît l'iPad, memoryLimited),
// 1180 × 788 en densité 2, préréglage Moyen ; Chromium (projet chromium) et WebKit (projet webkit-iphone).
// Mesure (pas jugée ici, les durées dépendent du poste) : relevé dans test-results (pièce jointe « entree-carte ») ;
// ESME_PROFIL=1 (Chromium) : profil du processeur de l'entrée dans mesures/entree-carte/ (tools/profil-blocages.mjs) ;
// ESME_CPU_LENT=N (Chromium) : processeur ralenti N fois.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { LOADING, waitPhase, waitStarted } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
// Écart permis entre un à-coup du jeu et le vrai trou relevé par la sonde : ce ne sont pas les mêmes rappels d'image
// (le jeu compte de la fin de son travail d'une image au début de celui de la suivante)
const MARGIN_MS = 50;

// Sonde : trous de plus de 50 ms entre deux images, horodatés en performance.now, avec la phase du jeu, le temps passé
// dans chaque appel WebGL et dans les méthodes chronométrées par window.__entreeWrap pendant le trou
function probe() {
    const gaps = [];
    let last = 0, calls = new Map(), jsCalls = new Map();
    const timed = (original, label, into) => function (...args) {
        const start = performance.now();
        try { return original.apply(this, args); } finally {
            const map = into();
            const entry = map.get(label) ?? [0, 0];
            entry[0] += performance.now() - start;
            entry[1]++;
            map.set(label, entry);
        }
    };
    const proto = window.WebGL2RenderingContext?.prototype;
    for (const name of Object.getOwnPropertyNames(proto ?? {})) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (typeof descriptor.value === 'function' && name !== 'constructor') proto[name] = timed(descriptor.value, name, () => calls);
    }
    window.__entreeWrap = (object, name, label) => { object[name] = timed(object[name], label, () => jsCalls); };
    const top = (map) => [...map].sort((a, b) => b[1][0] - a[1][0]).slice(0, 6).map(([name, [ms, n]]) => `${name} ${Math.round(ms)} ms × ${n}`).join(', ');
    const loop = (now) => {
        if (last && now - last > 50 && !document.hidden) {
            gaps.push({ at: Math.round(last), ms: Math.round(now - last), phase: window.__sim?.phase ?? '?', webgl: top(calls), js: top(jsCalls) });
        }
        last = now;
        calls = new Map();
        jsCalls = new Map();
        requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { last = 0; });
    window.__entree = { gaps };
}

test.describe('entrée dans la carte', () => {
    test.use({ viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA });

    test('carte Mer depuis le menu, iPad, Moyen : à-coups du rapport = vrais trous entre deux images', async ({ page, browserName }, testInfo) => {
        // (maxTouchPoints à 5 comme un vrai iPad ; WebKit : Web Audio factice, voir webkit-iphone.js)
        await page.addInitScript(iphoneInit);
        await page.addInitScript(probe);
        await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
        });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
        if (cdp && process.env.ESME_CPU_LENT) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.ESME_CPU_LENT) });
        const frames = (n) => page.evaluate((count) => new Promise((resolve) => {
            let left = count;
            const next = () => (--left <= 0 ? resolve() : requestAnimationFrame(next));
            requestAnimationFrame(next);
        }), n);

        await page.goto('/?test=1&carte=mer&qualite=moyen');
        await waitStarted(page);
        expect(await page.evaluate(() => window.__sim.map)).toBe('mer');
        expect(await page.evaluate(() => document.documentElement.classList.contains('tablette')), 'interface tablette').toBe(true);
        await page.evaluate(() => {
            const { renderer, graphics, scene } = window.esmeDebug;
            for (const name of ['compile', 'compileAsync', 'render', 'initTexture']) window.__entreeWrap(renderer, name, `renderer.${name}`);
            window.__entreeWrap(graphics, 'render', 'graphics.render');
            window.__entreeWrap(scene, 'traverse', 'scene.traverse');
        });
        // (menu prêt : écran du lancement effacé, comme pour le joueur resté au menu puis au choix de la carte)
        await page.waitForFunction(() => !window.esmeDebug.menuCover().active, null, { timeout: LOADING, polling: 250 });
        await page.evaluate(() => document.querySelector('#mp-vol-libre').click());
        await waitPhase(page, 'carte');
        await page.evaluate(() => document.querySelector('#carte-liste button[data-carte="mer"]').click());
        await frames(10);
        const profiling = cdp && process.env.ESME_PROFIL;
        if (profiling) {
            await cdp.send('Profiler.enable');
            await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
            await cdp.send('Profiler.start');
        }
        const from = await page.evaluate(() => {
            document.querySelector('#carte-continuer').click();
            return performance.now();
        });
        await waitPhase(page, 'aerodrome', LOADING);
        await frames(20);   // (premières images du choix de l'aérodrome : la première après l'écran porte l'ancien trou)
        const to = await page.evaluate(() => performance.now());
        const { gaps } = await page.evaluate(() => window.__entree);
        // (à-coups relevés par le jeu, ceux du rapport du joueur : at en secondes de performance.now, arrondi)
        const freezes = (await page.evaluate(() => window.esmeFreezes().aCoups)).filter((a) => a.at * 1000 >= from - 500 && a.at * 1000 <= to + 500);
        const during = gaps.filter((g) => g.at >= from - 50 && g.at <= to);
        const longest = Math.max(0, ...during.map((g) => g.ms));
        const lines = [`Entrée dans la carte Mer (${testInfo.project.name}${process.env.ESME_CPU_LENT ? `, processeur ÷${process.env.ESME_CPU_LENT}` : ''}) : ${Math.round(to - from)} ms, plus long trou entre deux images ${longest} ms`,
            `trous > 50 ms : ${during.map((g) => `${g.ms} ms (+${Math.round(g.at - from)} ms, ${g.phase})`).join(' ; ') || 'aucun'}`,
            ...during.map((g) => `  ${g.ms} ms : ${g.js || '-'} | WebGL : ${g.webgl || '-'}`),
            `à-coups du jeu : ${freezes.map((a) => `image ${a.image} ms, hors image ${a.horsImage} ms (${a.parts.join(', ') || '-'}, at ${a.at} s)`).join(' ; ') || 'aucun'}`];
        if (profiling) {
            const { profile } = await cdp.send('Profiler.stop');
            mkdirSync('mesures/entree-carte', { recursive: true });
            const file = `mesures/entree-carte/profil-${testInfo.project.name}-${Date.now()}.cpuprofile`;
            writeFileSync(file, JSON.stringify(profile));
            lines.push(`profil : ${file} (node tools/profil-blocages.mjs ${file})`);
        }
        console.log(lines.join('\n'));
        await testInfo.attach('entree-carte', { body: lines.join('\n'), contentType: 'text/plain' });
        expect(errors, 'aucune erreur de page').toEqual([]);
        // Chaque à-coup du jeu pendant l'entrée est un vrai trou : jamais la durée de tout l'écran de chargement
        for (const freeze of freezes) {
            expect(freeze.horsImage, `à-coup du jeu « hors image » ${freeze.horsImage} ms (at ${freeze.at} s) : plus long vrai trou ${longest} ms\n${lines.join('\n')}`)
                .toBeLessThanOrEqual(longest + MARGIN_MS);
        }
    });
});
