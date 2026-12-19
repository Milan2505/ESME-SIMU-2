// Chargement de la page jusqu'au menu principal, profil de l'iPad des rapports v725 et v767 (US-149, 16/12/2026) :
// à-coups de 220 et 189 ms « hors image » et image de 147 ms (« rendu 144 ms ») relevés sur l'iPad à 2, 4 et 7 s de
// l'ouverture de la page, avant le menu. Ce banc ouvre la page comme ce joueur (user agent de Safari sur iPadOS, écran
// tactile à 5 points : Device.js reconnaît l'iPad, memoryLimited ; 1180 × 788 en densité 2), en joueur ordinaire (pas de
// ?test=1, sauf --test), réseau coupé sauf le serveur local, et relève jusqu'à SECONDES après l'affichage du menu :
// - les à-coups du jeu (esmeFreezes().aCoups : ceux du rapport du joueur) et les étapes du journal ;
// - chaque trou de plus de 100 ms entre deux images, mesuré à performance.now au début du premier rappel de chaque image
//   (sonde inscrite avant les scripts du jeu, voir tests/e2e/entree-carte.spec.js), avec le temps où le fil principal
//   était vraiment occupé pendant le trou (battement MessageChannel, comme tools/mesure-page-vide.mjs : un trou sans fil
//   occupé vient du navigateur ou de la carte graphique) et l'écran affiché (écran du lancement, menu, choix de la carte) ;
// - le travail WebGL et les minuteries de chaque intervalle (sonde de tests/e2e/sonde-images.js : programmes,
//   état des programmes, textures, tampons, premiers dessins), appels lents nommés (programme, texture).
// Lancements d'une série : le premier sur un profil neuf (première visite : écran du lancement, cache vide), les
// suivants sur le même profil (joueur qui revient : marqueur « esme-menu-vu », cache HTTP plein ; serveur en en-têtes de
// GitHub Pages, ESME_NET_PAGES). Service worker bloqué (il irait chercher les fichiers du CDN sur le réseau).
//   node tools/mesure-chargement-ipad.mjs [--navigateur=webkit|chromium] [--lancements=3] [--secondes=10]
//        [--sans-parallele] [--test] [--clic-carte=2000] [--version=<réf git>] [--nom=etiquette]
// --version : page d'une autre version (ex. 618627f, la v725 du rapport), sondes de la copie de travail.
// --menu-vu : marqueur « esme-menu-vu » posé avant la page dès le premier lancement (joueur qui revient : pas d'écran
// du lancement, menu affiché tout de suite).
// --profil (Chromium) : profil du processeur du lancement, <nom>-<n>.cpuprofile (node tools/profil-blocages.mjs <fichier>).
// --clic-carte : ms après l'affichage du menu où le banc touche « Vol libre » (choix de la carte, vidéo en fond), comme
// le joueur du rapport v725 ; 0 : reste au menu.
// --sans-parallele : KHR_parallel_shader_compile caché (programme jugé prêt tout de suite par three.js : sa compilation
// est attendue au premier usage, comme sur un navigateur dont l'extension ne compile pas en parallèle).
// WebKit de Playwright sous Windows : ~10 images/s, contexte WebGL sans vraie carte graphique Apple : causes et rapports
// entre cas seulement, jamais les durées. Chromium : vraie carte graphique (options de tools/mesure-commun.mjs).
// Verrou commun de la carte graphique pris avant le premier navigateur (verrouGpu). Relevés :
// test-results/mesure-chargement-ipad/<nom>-<n>.json (non suivi par git).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT, LAUNCH, ezTree, serve, verrouGpu } from './mesure-commun.mjs';
import { frameProbeInit, longFrames, slowCallsIn } from '../tests/e2e/sonde-images.js';
import { iphoneInit } from '../tests/e2e/webkit-iphone.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const { webkit, chromium } = require('playwright');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const BROWSER = option('navigateur', 'webkit');
const RUNS = Number(option('lancements', 3));
const SECONDS = Number(option('secondes', 10));
const PARALLEL = !args.includes('--sans-parallele');
const TEST = args.includes('--test');
const CLICK_MS = Number(option('clic-carte', 2000));   // ms après le menu : clic sur Vol libre (0 : aucun)
const VERSION = option('version', null);
const MENU_SEEN = args.includes('--menu-vu');
const PROFILE = args.includes('--profil');
const NAME = option('nom', `${BROWSER}${PARALLEL ? '' : '-sans-parallele'}${TEST ? '-test' : ''}${MENU_SEEN ? '-menu-vu' : ''}${VERSION ? `-${VERSION}` : ''}`);
const OUT = resolve(ROOT, 'test-results/mesure-chargement-ipad');
mkdirSync(OUT, { recursive: true });

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const CONTEXT = { viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA, serviceWorkers: 'block' };

// Sonde des trous (avant les scripts du jeu) : performance.now au début du premier rappel de chaque image, battement du
// fil principal, écran affiché
function gapProbe() {
    let seen = null;
    try { seen = localStorage.getItem('esme-menu-vu'); } catch { /* stockage indisponible */ }
    const m = window.__trous = { frames: [], beats: [], phases: [], notFirst: 0, menuVu: seen };
    const raf = window.requestAnimationFrame.bind(window);
    let stamp = -1, rank = 0;
    window.requestAnimationFrame = (callback) => raf((ts) => {
        if (ts !== stamp) { stamp = ts; rank = 0; }
        rank++;
        return callback(ts);
    });
    const visible = (id) => {
        const el = document.getElementById(id);
        return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none');
    };
    let phase = '';
    const loop = () => {
        const now = performance.now();
        window.requestAnimationFrame(loop);   // (premier rappel de l'image suivante aussi)
        if (rank !== 1) m.notFirst++;
        m.frames.push(now);
        let p = 'page';
        try {
            p = visible('chargement') ? 'écran du lancement' : visible('carte-panneau') ? 'carte' : visible('menu-principal') ? 'menu' : 'page';
        } catch { /* page en cours de lecture */ }
        if (p !== phase) {
            phase = p;
            m.phases.push([now, p]);
        }
    };
    window.requestAnimationFrame(loop);
    let last = performance.now();
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
        const now = performance.now();
        if (now - last > 30) m.beats.push([last, now - last]);
        last = now;
        setTimeout(() => channel.port2.postMessage(0), 4);
    };
    channel.port2.postMessage(0);
}

// Copie servie : la copie de travail, ou une version git (--version=<réf> : extraite par git archive dans
// test-results/mesure-chargement-ipad/copies/<réf>, node_modules relié par une jonction, comme tools/mesure-menu-serie.mjs)
function copyOf(ref) {
    if (!ref) return ROOT;
    const dir = resolve(OUT, 'copies', ref.replace(/[^\w.-]/g, '_'));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const archive = `${dir}.tar`;
    execFileSync('git', ['-C', ROOT, 'archive', '--format=tar', '-o', archive, ref]);
    // (Windows : tar du système ; celui de Git Bash prend « C: » pour un hôte distant)
    const tar = process.platform === 'win32' ? resolve(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar';
    execFileSync(tar, ['-xf', archive.replace(/\\/g, '/'), '-C', dir.replace(/\\/g, '/')], { shell: false });
    rmSync(archive);
    symlinkSync(resolve(ROOT, 'node_modules'), resolve(dir, 'node_modules'), 'junction');
    return dir;
}
const server = await (async () => {
    process.env.ESME_NET_PAGES = '1';   // (en-têtes de cache de GitHub Pages : cache HTTP plein aux lancements suivants)
    return serve(copyOf(VERSION));
})();
const EZ = await ezTree();
await verrouGpu();
const profile = mkdtempSync(resolve(tmpdir(), 'esme-chargement-ipad-'));
const summaries = [];
try {
    for (let run = 1; run <= RUNS; run++) {
        const engine = BROWSER === 'chromium' ? chromium : webkit;
        const launch = BROWSER === 'chromium' ? { ...LAUNCH, args: LAUNCH.args.filter((a) => !a.startsWith('--window-size')).concat('--window-size=1200,930') } : { headless: true };
        const context = await engine.launchPersistentContext(profile, { ...launch, ...CONTEXT });
        try {
            const page = context.pages()[0] ?? await context.newPage();
            await page.route('**/*', (route) => {
                const url = new URL(route.request().url());
                if (!url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue();
                if (url.pathname.endsWith('/ez-tree.es.js')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: EZ });
                return route.abort();
            });
            // (--menu-vu : joueur qui revient dès le premier lancement ; sous WebKit de ce poste, l'écran du lancement finit
            // toujours au délai maximal, sans poser le marqueur : voir menuCover dans simulator.js)
            if (MENU_SEEN) await page.addInitScript(() => { try { localStorage.setItem('esme-menu-vu', '1'); } catch { /* stockage indisponible */ } });
            await page.addInitScript(gapProbe);
            await page.addInitScript(iphoneInit);
            await page.addInitScript(frameProbeInit, { parallel: PARALLEL });
            await page.addInitScript(() => { try { localStorage.setItem('atc-voix-type', 'system'); } catch { /* stockage indisponible */ } });
            const errors = [];
            page.on('pageerror', (e) => errors.push(e.message));
            // (--profil, Chromium : profil du processeur de tout le lancement, pour nommer le travail des trous « hors image »
            // qui ne sont ni des minuteries ni des appels WebGL : suites de promesses, chargeurs ; tools/profil-blocages.mjs)
            const cdp = PROFILE && BROWSER === 'chromium' ? await context.newCDPSession(page) : null;
            if (cdp) {
                await cdp.send('Profiler.enable');
                await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
                await cdp.send('Profiler.start');
            }
            await page.goto(`${server.url}${TEST ? '?test=1&qualite=moyen' : ''}`);
            const menuVu = await page.evaluate(() => window.__trous.menuVu);
            // Menu affiché : menu principal visible, écran du lancement caché
            const menuAt = await page.waitForFunction(() => {
                const shown = (id) => { const el = document.getElementById(id); return el && !el.hidden && getComputedStyle(el).display !== 'none'; };
                return shown('menu-principal') && !shown('chargement') ? performance.now() : false;
            }, null, { timeout: 180_000, polling: 100 }).then((h) => h.jsonValue());
            // (joueur du rapport v725 : Vol libre 2 s après le menu, puis choix de la carte, vidéo en fond)
            let clickAt = null;
            if (CLICK_MS > 0) {
                await page.waitForTimeout(CLICK_MS);
                clickAt = await page.evaluate(() => { document.getElementById('mp-vol-libre').click(); return Math.round(performance.now()); });
            }
            await page.waitForTimeout(Math.max(0, SECONDS * 1000 - CLICK_MS));
            const data = await page.evaluate(() => {
                const t = window.__trous, images = window.__images;
                const gl = window.esmeDebug?.renderer?.getContext();
                const parallel = Boolean(gl?.getExtension('KHR_parallel_shader_compile'));
                const freezes = window.esmeFreezes?.();
                return { frames: t.frames, beats: t.beats, phases: t.phases, notFirst: t.notFirst, probeFrames: images.frames, lents: images.lents,
                    parallel, aCoups: freezes?.aCoups ?? [], travaux: freezes?.travaux ?? null, journal: freezes?.journal?.enCours ?? null,
                    menuCover: window.esmeDebug?.menuCover?.() ?? null, warm: window.esmeDebug?.menuWarm?.() ?? [],
                    programmes: window.esmeDebug?.renderer?.info.programs.length ?? null, preset: document.documentElement.className };
            });
            const phaseAt = (time) => [...data.phases].reverse().find(([at]) => at <= time)?.[1] ?? 'page';
            // Trous de plus de 100 ms (seuil des à-coups du jeu), avec le fil principal occupé et le travail de la sonde
            const gaps = [];
            for (let i = 1; i < data.frames.length; i++) {
                const from = data.frames[i - 1], to = data.frames[i], ms = to - from;
                if (ms <= 100) continue;
                const busy = data.beats.reduce((sum, [s, g]) => sum + Math.max(0, Math.min(to, s + g) - Math.max(from, s)), 0);
                gaps.push({ at: Math.round(from), ms: Math.round(ms), filOccupe: Math.round(busy), ecran: phaseAt(to) });
            }
            // Travail de chaque intervalle long vu par la sonde des images (horodatages de requestAnimationFrame)
            const long = longFrames(data.probeFrames, 100);
            const names = await page.evaluate((indices) => window.__images.nommer(indices), [...new Set(long.flatMap((f) => slowCallsIn(data.lents, f).map((c) => c.ref)))]);
            const nameOf = new Map([...new Set(long.flatMap((f) => slowCallsIn(data.lents, f).map((c) => c.ref)))].map((ref, k) => [ref, names[k]]));
            const work = long.map((f) => ({ t: Math.round(f.t), ms: Math.round(f.ms), ecran: phaseAt(f.t), cause: f.cause, travail: f.travail, gl: f.gl,
                lents: slowCallsIn(data.lents, f).sort((a, b) => b.ms - a.ms).slice(0, 6).map((c) => `${c.cat} ${c.ms} ms ${c.info ?? ''} ${nameOf.get(c.ref) ?? ''}`.trim()) }));
            const result = { run, navigateur: BROWSER, parallele: PARALLEL, extensionParallele: data.parallel, test: TEST, menuVuAvant: menuVu, menuAt: Math.round(menuAt), clicCarte: clickAt,
                phases: data.phases.map(([at, p]) => [Math.round(at), p]), menuCover: data.menuCover, notFirst: data.notFirst,
                images: data.frames.length, aCoups: data.aCoups, travaux: data.travaux, journal: data.journal, gaps, work, warm: data.warm, programmes: data.programmes, erreurs: errors };
            if (cdp) {
                const { profile: cpu } = await cdp.send('Profiler.stop');
                // (origine du profil : horloge du processus, pas performance.now ; décalage noté pour recaler les trous)
                result.profil = resolve(OUT, `${NAME}-${run}.cpuprofile`);
                result.profilDebutPerf = await page.evaluate(() => performance.timeOrigin);
                writeFileSync(result.profil, JSON.stringify(cpu));
            }
            const file = resolve(OUT, `${NAME}-${run}.json`);
            writeFileSync(file, JSON.stringify(result, null, 1));
            summaries.push(result);
            const before = (at) => at <= menuAt + SECONDS * 1000;
            console.log(`\n=== ${NAME} lancement ${run} (${menuVu ? 'joueur qui revient' : 'première visite'}) : menu à ${Math.round(menuAt)} ms, ${data.frames.length} images, extension parallèle ${data.parallel ? 'oui' : 'non'}, ${data.programmes} programmes, sonde pas première ${data.notFirst} fois`);
            console.log(`écrans : ${result.phases.map(([at, p]) => `${p} ${at}`).join(' > ')} ; couverture : ${JSON.stringify(data.menuCover && { fin: Math.round(data.menuCover.end ?? 0), raison: data.menuCover.reason, premiere: Math.round(data.menuCover.firstDraw ?? 0) })}`);
            console.log(`à-coups du jeu : ${data.aCoups.map((a) => `${a.at} s image ${a.image} hors ${a.horsImage} (${a.parts.join(', ') || '-'})`).join(' ; ') || 'aucun'}`);
            // (US-149 : travail du jeu de 50 ms ou plus chronométré hors des images, esmeFreezes().travaux)
            console.log(`travaux du jeu : ${(data.travaux ?? []).map((w) => `${w.nom} ${w.ms} ms à ${w.debut}`).join(' ; ') || (data.travaux ? 'aucun' : 'non relevés (avant US-149)')}`);
            console.log(`trous > 100 ms (sonde) : ${gaps.filter((g) => before(g.at)).length} ; 10 plus longs :`);
            for (const g of [...gaps].sort((a, b) => b.ms - a.ms).slice(0, 10)) console.log(`  ${g.at} ms : ${g.ms} ms, fil occupé ${g.filOccupe} ms, ${g.ecran}`);
            console.log('intervalles longs (sonde des images), 10 plus longs :');
            for (const w of [...work].sort((a, b) => b.ms - a.ms).slice(0, 10)) console.log(`  ${w.t} : ${w.ms} ms, ${w.ecran}, cause ${w.cause}, travail ${w.travail} ms, ${JSON.stringify(w.gl)}\n    ${w.lents.join('\n    ')}`);
            if (errors.length) console.log(`erreurs de page : ${errors.join(' | ')}`);
        } finally {
            await context.close();
        }
    }
} finally {
    server.close();
    rmSync(profile, { recursive: true, force: true });
}
