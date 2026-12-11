// Entrée dans la carte depuis le menu (diagnostic du 11/12/2026, rapport v725 d'un iPad : à-coup « hors image » de
// 1 332 ms au passage « chargement (shaders) » -> « aerodrome » sur la carte Mer ; relevé F9 v653 sur PC : 3,0 s à
// l'entrée dans la carte). Parcours du joueur : page ouverte sur la carte Mer, menu principal, Vol libre, carte Mer
// (celle déjà chargée), Continuer : écran de chargement (préchauffage du monde, warmUpWorld, appareil du départ,
// prepareAircraft), puis choix de l'aérodrome.
// Une sonde posée avant les scripts du jeu relève les vrais trous entre deux images (début de son rappel d'image, lu à
// performance.now : voir probe), le temps de chaque appel WebGL et de quelques méthodes du rendu pendant chacun. Le test vérifie que les à-coups relevés par le jeu
// (esmeFreezes().aCoups, ceux du rapport envoyé par le joueur) sont de vrais trous : avant, drawFrame rendait la main
// avant l'enregistreur pendant tout l'écran de chargement, et toute sa durée était notée comme un seul trou « hors image ».
// Il vérifie aussi qu'aucun programme n'est compilé pendant une image du préchauffage (graphics.render) : tous le sont
// d'avance, en parallèle (compileScene). Avant, la lumière du ciel (scene.environment) n'était posée qu'au premier rendu ;
// le joueur qui quitte le menu avant sa première image (vidéo du choix de la carte) entrait dans le préchauffage sans
// elle : variantes sans IBL compilées d'avance, puis programmes du ciel (PMREM) et variantes IBL du porte-avions compilés
// d'un coup à la première image (WebKit : 2,4 à 2,6 s sans image ; voir Graphics.setLightingLevel).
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

// Sonde : trous de plus de 50 ms entre deux images, avec la phase du jeu, le temps passé dans chaque appel WebGL et dans
// les méthodes chronométrées par window.__entreeWrap pendant le trou.
// Trou mesuré à l'horloge performance.now, lue au début du rappel d'image de la sonde : du début de son rappel dans une
// image au début de son rappel dans la suivante. Jamais par l'horodatage passé au rappel (vérification du 11/12/2026 :
// 2 rouges sur 8 sous Chromium, à-coups du jeu de 241 et 215 ms pour des « vrais trous » de 183 et 117 ms) : c'est l'heure
// où le navigateur commence l'image, prise avant que le fil principal ne la serve ; une tâche longue qui retarde les
// rappels de l'image (tranche du préchauffage entre deux images, initTexture 125 ms) lui échappe, alors que l'écran
// reste figé pendant ce temps. La sonde, inscrite avant les scripts du jeu et réinscrite avant tout autre travail, est le
// premier rappel de chaque image (vérifié : notFirst) : de son début au début du suivant, tout le travail de l'image (le
// rappel du jeu, drawFrame, puis les tranches du préchauffage qui suivent un nextFrame : scene.traverse 168 ms), le
// dessin du navigateur et les tâches d'entre deux images. C'est ce que compte l'enregistreur du jeu pendant l'écran de
// chargement (FreezeRecorder.freezeLoadingFrame : performance.now au début de drawFrame, le rappel qui suit celui de la
// sonde), et un majorant de son « hors image » en partie (de la fin du travail de drawFrame au début du suivant).
// Horodatage du rappel gardé dans le relevé (« horodatage »), pour comparaison
function probe() {
    const gaps = [];
    let last = 0, lastStamp = 0, calls = new Map(), jsCalls = new Map();
    // (rappels d'image comptés par image, reconnue à son horodatage, le même pour tous ses rappels : la sonde vérifie
    // qu'elle passe la première)
    const raf = window.requestAnimationFrame.bind(window);
    let frameStamp = -1, ranInFrame = 0, notFirst = 0;
    window.requestAnimationFrame = (callback) => raf((stamp) => {
        if (stamp !== frameStamp) {
            frameStamp = stamp;
            ranInFrame = 0;
        }
        ranInFrame++;
        return callback(stamp);
    });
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
    // (premier usage lent d'un programme : getProgramInfoLog attend la fin de sa compilation ; programme nommé à la fin)
    const slowUses = [];
    const infoLog = proto?.getProgramInfoLog;
    if (infoLog) {
        proto.getProgramInfoLog = function (program) {
            const start = performance.now();
            try { return infoLog.call(this, program); } finally {
                const ms = performance.now() - start;
                if (ms >= 20) slowUses.push({ at: Math.round(start), ms: Math.round(ms), program });
            }
        };
    }
    window.__entreeWrap = (object, name, label) => { object[name] = timed(object[name], label, () => jsCalls); };
    const top = (map) => [...map].sort((a, b) => b[1][0] - a[1][0]).slice(0, 6).map(([name, [ms, n]]) => `${name} ${Math.round(ms)} ms × ${n}`).join(', ');
    const loop = (stamp) => {
        const now = performance.now();
        window.requestAnimationFrame(loop);   // (avant tout autre : premier rappel de l'image suivante aussi)
        if (ranInFrame !== 1) window.__entree.notFirst = ++notFirst;
        if (last && now - last > 50 && !document.hidden) {
            gaps.push({ at: Math.round(last), ms: Math.round(now - last), stamp: Math.round(stamp - lastStamp), phase: window.__sim?.phase ?? '?', webgl: top(calls), js: top(jsCalls) });
        }
        last = now;
        lastStamp = stamp;
        calls = new Map();
        jsCalls = new Map();
    };
    window.__entree = { gaps, slowUses, notFirst: 0 };
    window.requestAnimationFrame(loop);
    document.addEventListener('visibilitychange', () => { last = 0; });
}

test.describe('entrée dans la carte', () => {
    test.use({ viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA });

    test('carte Mer depuis le menu, iPad, Moyen : à-coups du rapport = vrais trous, programmes compilés d\'avance', async ({ page, browserName }, testInfo) => {
        // (maxTouchPoints à 5 comme un vrai iPad ; WebKit : Web Audio factice, voir webkit-iphone.js)
        await page.addInitScript(iphoneInit);
        await page.addInitScript(probe);
        // (joueur qui revient, comme celui du rapport : pas d'écran de chargement sur le menu, voir menuCover)
        await page.addInitScript(() => localStorage.setItem('esme-menu-vu', '1'));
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
            // (programmes créés pendant une image du rendu : ceux que la compilation d'avance n'a pas couverts)
            const render = graphics.render;
            window.__entree.created = [];
            graphics.render = function (...args) {
                const before = new Set(renderer.info.programs), start = performance.now();
                try { return render.apply(this, args); } finally {
                    const fresh = renderer.info.programs.filter((p) => !before.has(p));
                    if (fresh.length) window.__entree.created.push({ at: Math.round(start), ms: Math.round(performance.now() - start), phase: window.__sim.phase, programmes: fresh.map((p) => `${p.name} [${String(p.cacheKey).slice(0, 60)}]`) });
                }
            };
        });
        // (Vol libre tout de suite, comme le joueur du rapport, 2 s après le menu : la première image du menu, retenue tant que
        // ses programmes ne sont pas prêts, n'est pas encore dessinée ; ensuite, la vidéo du choix de la carte couvre tout)
        await page.evaluate(() => document.querySelector('#mp-vol-libre').click());
        await waitPhase(page, 'carte');
        await page.evaluate(() => document.querySelector('#carte-liste button[data-carte="mer"]').click());
        await frames(10);
        const renderState = () => page.evaluate(() => {
            const { graphics, scene, renderer } = window.esmeDebug;
            return `éclairage ${graphics.lightingLevel}, environnement ${graphics.environment.level} ${graphics.environment.target ? graphics.environment.target.height : 'pas calculé'}, scene.environment ${scene.environment ? 'oui' : 'non'}, ${renderer.info.programs.length} programmes, préréglage ${window.__sim.preset}`;
        });
        const menuState = await renderState();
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
        const afterState = await renderState();
        const { gaps, created, slow, notFirst } = await page.evaluate(() => {
            const { gaps, created, slowUses, notFirst } = window.__entree;
            const programs = window.esmeDebug.renderer.info.programs;
            const slow = slowUses.map(({ at, ms, program }) => {
                const p = programs.find((candidate) => candidate.program === program);
                return { at, ms, name: p ? `${p.name} [${String(p.cacheKey).slice(0, 80)}]` : '(programme libéré)' };
            });
            return { gaps, created, slow, notFirst };
        });
        // (à-coups relevés par le jeu, ceux du rapport du joueur : at en secondes de performance.now, arrondi)
        const freezes = (await page.evaluate(() => window.esmeFreezes().aCoups)).filter((a) => a.at * 1000 >= from - 500 && a.at * 1000 <= to + 500);
        const during = gaps.filter((g) => g.at >= from - 50 && g.at <= to);
        const longest = Math.max(0, ...during.map((g) => g.ms));
        const lines = [`Entrée dans la carte Mer (${testInfo.project.name}${process.env.ESME_CPU_LENT ? `, processeur ÷${process.env.ESME_CPU_LENT}` : ''}) : ${Math.round(to - from)} ms, plus long trou entre deux images ${longest} ms`,
            `rendu au choix de la carte : ${menuState} ; au choix de l'aérodrome : ${afterState}`,
            `trous > 50 ms : ${during.map((g) => `${g.ms} ms (+${Math.round(g.at - from)} ms, ${g.phase}, horodatage ${g.stamp} ms)`).join(' ; ') || 'aucun'}`,
            ...during.map((g) => `  ${g.ms} ms : ${g.js || '-'} | WebGL : ${g.webgl || '-'}`),
            ...created.filter((c) => c.at >= from - 50 && c.at <= to).map((c) => `programmes créés au rendu (+${Math.round(c.at - from)} ms, ${c.ms} ms, ${c.phase}) : ${c.programmes.join(', ')}`),
            ...slow.filter((u) => u.at >= from - 50 && u.at <= to).map((u) => `premier usage lent (+${Math.round(u.at - from)} ms) : ${u.ms} ms ${u.name}`),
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
        // (mesure des vrais trous valable : la sonde a été le premier rappel de chaque image)
        expect(notFirst, `images où la sonde n'est pas le premier rappel\n${lines.join('\n')}`).toBe(0);
        // Chaque à-coup du jeu pendant l'entrée est un vrai trou : jamais la durée de tout l'écran de chargement. (at : fin de
        // l'à-coup, arrondie à la seconde ; comparé aux vrais trous qui finissent dans la même seconde, à 0,6 s près)
        for (const freeze of freezes) {
            const near = gaps.filter((g) => Math.abs(g.at + g.ms - freeze.at * 1000) <= 600).map((g) => g.ms);
            const real = Math.max(0, ...near);
            expect(freeze.horsImage, `à-coup du jeu « hors image » ${freeze.horsImage} ms (at ${freeze.at} s) : plus long vrai trou à ce moment ${real} ms\n${lines.join('\n')}`)
                .toBeLessThanOrEqual(real + MARGIN_MS);
        }
        // Aucun programme compilé pendant une image du préchauffage : au premier usage, il fige l'écran le temps de sa
        // compilation (et de celle de tous les programmes lancés avant lui)
        const inFrames = created.filter((c) => c.at >= from - 50 && c.at <= to);
        expect(inFrames.flatMap((c) => c.programmes), `programmes compilés pendant une image de l'entrée\n${lines.join('\n')}`).toEqual([]);
    });
});
