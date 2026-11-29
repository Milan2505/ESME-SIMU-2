// Mesure de l'arrivée au menu principal (chantier « images du menu », 29/11/2026) : chaque image de plus de 50 ms des
// 30 premières secondes une fois le menu affiché, sur la vraie carte graphique (voir mesure-commun.mjs).
//   node tools/mesure-menu.mjs <copie> <étiquette> [--trace] [--seconds=30] [--profile=dossier] [--preset=bas]
// <copie> : dossier du site mesuré (. pour la copie de travail). --trace : enregistrement Performance de Chrome (CDP
// Tracing : devtools.timeline, v8 et son profileur, gpu, blink.user_timing...) analysé ensuite par
// tools/mesure-menu-analyse.mjs. --profile : profil du navigateur gardé (joueur qui revient) ; sans : profil neuf.
// --port : port du serveur imposé (avec --profile : même origine qu'au lancement précédent, localStorage compris).
// Menu affiché : première image où la page du menu est à l'écran (phase « menu », #menu-principal visible : après
// l'écran de chargement du lancement, voir menuCover dans simulator.js) ; le décompte des 30 s part de là (avant ce
// chantier, l'image 3D derrière lui arrivait après : firstImageAfterMenuMs ; framesAtMenu : images 3D déjà dessinées
// à l'affichage du menu ; cover : relevé de l'écran du lancement, esmeDebug.menuCover).
// Chaque image longue porte « main » : plus long arrêt du fil principal de la page pendant elle (battement toutes les
// ~4 ms) ; un trou d'image sans arrêt du fil principal vient d'ailleurs (présentation de la fenêtre, processus GPU : voir
// tools/mesure-page-vide.mjs, même mesure sur une page WebGL vide).
// MESURE_GPU=1 : catégories du processus GPU en plus dans la trace (ANGLE, décodeur, service). Relevé du jeu : lots
// d’objets du menu remis en place après préparation de leurs programmes (esmeDebug.menuWarm, champ warm).
// Sortie : test-results/mesure-menu/results/<étiquette>.json (+ traces/<étiquette>.json), résumé sur une ligne.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, tracer, out } from './mesure-commun.mjs';

const [copyArg, tag, ...rest] = process.argv.slice(2);
if (!copyArg || !tag) throw new Error('usage : node tools/mesure-menu.mjs <copie> <étiquette> [--trace] [--seconds=30] [--profile=dossier] [--port=n] [--preset=bas]');
const option = (name) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const TRACE = rest.includes('--trace');
const SECONDS = Number(option('seconds') ?? 30);
const PRESET = option('preset');
const copy = resolve(copyArg);
const CATEGORIES = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame',
    'v8', 'v8.execute', 'disabled-by-default-v8.cpu_profiler', 'gpu', 'blink.user_timing', 'toplevel', 'loading',
    'disabled-by-default-v8.gc', 'blink.console', 'disabled-by-default-devtools.timeline.stack', 'media',
    ...(process.env.MESURE_GPU ? ['gpu.angle', 'disabled-by-default-gpu.service', 'disabled-by-default-gpu.decoder', 'disabled-by-default-gpu.device'] : [])];

const server = await serve(copy, option('port') && Number(option('port')));
const browser = await open(option('profile') && resolve(option('profile')));
let result;
try {
    const page = await gamePage(browser.context);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript((preset) => {
        if (preset) {
            try { localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 5, preset, auto: false, values: {} })); } catch { /* */ }
        }
        const m = window.__m = { raf: [], menuAt: null, longTasks: [], beat: [], vis: [] };
        try { new PerformanceObserver((list) => { for (const e of list.getEntries()) m.longTasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* */ }
        const loop = () => {
            const now = performance.now();
            const r = window.esmeDebug?.renderer?.info.render.frame ?? -1;
            m.raf.push([now, r]);
            if (m.menuAt === null && window.__sim?.phase === 'menu' && !document.getElementById('menu-principal')?.hidden) {
                m.menuAt = now;
                m.r0 = r;
                performance.mark('esme-menu');
            }
            if (m.firstImage === undefined && m.menuAt !== null && r > m.r0) m.firstImage = now;
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
        document.addEventListener('visibilitychange', () => m.vis.push([performance.now(), document.visibilityState]));
        let last = performance.now();
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { const now = performance.now(); if (now - last > 30) m.beat.push([last, now - last]); last = now; setTimeout(() => ch.port2.postMessage(0), 4); };
        ch.port2.postMessage(0);
    }, PRESET ?? null);
    const stop = TRACE ? await tracer(browser.context, page, CATEGORIES) : null;
    const t0 = Date.now();
    await page.goto(server.url);
    await page.waitForFunction(() => window.__m.menuAt !== null, null, { timeout: 300_000, polling: 100 });
    await page.evaluate(() => {
        import('/js/Loading.js').then(({ summary }) => {
            const check = () => { if (summary().pending.length === 0) window.__m.loadedAt = performance.now(); else setTimeout(check, 100); };
            check();
        });
    });
    await page.waitForFunction((s) => performance.now() > window.__m.menuAt + s * 1000, SECONDS, { timeout: 300_000, polling: 200 });
    const raw = await page.evaluate(() => {
        const m = window.__m;
        let gpu = '';
        try { const gl = window.esmeDebug.renderer.getContext(), d = gl.getExtension('WEBGL_debug_renderer_info'); gpu = d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : ''; } catch { /* */ }
        const freezes = window.esmeFreezes?.();
        const cover = window.esmeDebug.menuCover?.();
        return { firstImage: m.firstImage, r0: m.r0, cover: cover && { reason: cover.reason, firstDraw: cover.firstDraw && Math.round(cover.firstDraw), end: cover.end && Math.round(cover.end), resets: cover.resets },
            beat: m.beat, vis: m.vis, raf: m.raf, menuAt: m.menuAt, loadedAt: m.loadedAt, longTasks: m.longTasks, gpu,
            settings: JSON.parse(localStorage.getItem('esme-fs-reglages') ?? 'null')?.preset ?? 'défaut',
            programs: window.esmeDebug.renderer.info.programs.length, dpr: devicePixelRatio, errorList: freezes?.erreurs ?? [],
            heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6),
            tiles: window.esmeDebug.terrain?._tiles?.reduce((n, t) => n + t.cache.size, 0) ?? null,
            warm: window.esmeDebug.menuWarm?.().map((w) => ({ ...w, at: Math.round(w.at - m.menuAt) })) ?? null };
    });
    let traceFile = null;
    if (stop) {
        traceFile = out('traces', `${tag}.json`);
        await stop(traceFile);
    }
    const menuAt = raw.menuAt, end = menuAt + SECONDS * 1000;
    const raf = raw.raf.filter(([t]) => t >= menuAt - 1 && t <= end);
    const long = [];
    for (let i = 1; i < raf.length; i++) {
        const a = raf[i - 1][0], b = raf[i][0];
        if (b - a <= 50) continue;
        const blocked = Math.max(0, ...raw.beat.filter(([s, g]) => s < b && s + g > a).map(([s, g]) => Math.min(b, s + g) - Math.max(a, s)));
        long.push({ at: Math.round(a - menuAt), ms: Math.round(b - a), main: Math.round(blocked), start: a, end: b });
    }
    // Images dessinées par le jeu (compteur de rendu changé) : écart entre deux images du jeu (dessin suspendu)
    const drawn = raf.filter((x, i) => i > 0 && x[1] !== raf[i - 1][1]);
    const drawnLong = [];
    for (let i = 1; i < drawn.length; i++) {
        const d = drawn[i][0] - drawn[i - 1][0];
        if (d > 50) drawnLong.push({ at: Math.round(drawn[i - 1][0] - menuAt), ms: Math.round(d) });
    }
    const intervals = raf.slice(1).map((x, i) => x[0] - raf[i][0]).sort((x, y) => x - y);
    result = {
        tag, copy, preset: PRESET ?? 'défaut', settings: raw.settings, gpu: raw.gpu, dpr: raw.dpr,
        menuShownMs: Math.round(menuAt), framesAtMenu: raw.r0, cover: raw.cover, firstImageMs: Math.round(raw.firstImage), firstImageAfterMenuMs: Math.round(raw.firstImage - menuAt),
        loadedMs: raw.loadedAt ? Math.round(raw.loadedAt) : null, loadAfterMenuMs: raw.loadedAt ? Math.round(raw.loadedAt - menuAt) : null,
        vis: raw.vis, rafFrames: raf.length, medianFrameMs: +(intervals[intervals.length >> 1] ?? 0).toFixed(1),
        over50: long.length, worst: Math.max(0, ...long.map((l) => l.ms)), long,
        drawnFrames: drawn.length, drawnOver50: drawnLong.length, drawnWorst: Math.max(0, ...drawnLong.map((l) => l.ms)), drawnLong,
        longTasks: raw.longTasks.filter(([s]) => s >= menuAt && s <= end).map(([s, d]) => [Math.round(s - menuAt), Math.round(d)]),
        programs: raw.programs, heapMB: raw.heapMB, tiles: raw.tiles, warm: raw.warm, pageErrors, errorList: raw.errorList, traceFile, wall: Date.now() - t0,
    };
} finally {
    await browser.close();
    server.close();
}
writeFileSync(out('results', `${tag}.json`), JSON.stringify(result, null, 1));
const { long, drawnLong, errorList, vis, warm, ...brief } = result;
console.log(JSON.stringify({ ...brief, errors: errorList.length + result.pageErrors.length, long: long.map((l) => `${l.at}:${l.ms}/${l.main}`).join(' '),
    drawnLong: drawnLong.map((l) => `${l.at}:${l.ms}`).join(' ') }));
