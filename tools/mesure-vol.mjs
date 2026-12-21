// Mesure des images en vol sur la vraie carte graphique (lot 7 : la carte « Provence » doit tenir les i/s de la carte
// Campagne à ±10 %). Chromium de Playwright AVEC fenêtre (mesure-commun.mjs : ANGLE / Direct3D 11, --ignore-gpu-blocklist,
// --enable-gpu, --disable-features=CalculateNativeWinOcclusion, plafond d'images coupé), joueur ordinaire (pas de
// ?test=1 : arbres EZ-Tree servis en local à l'adresse du CDN, réseau coupé sauf le serveur local), qualité « Haut » avec
// deux réglages fixés pour comparer : images non plafonnées (fps 0) et résolution fixe à 100 % (la résolution
// « Automatique » s'adapte aux i/s et fausserait la comparaison).
//
// Trajectoire imposée, la même sur les deux cartes, dans le repère de la piste principale (runways[0]) : départ à 4 km
// avant le milieu de la piste, dans son axe, cap de la piste, à une hauteur fixe au-dessus de la plateforme, vitesse
// constante ; l'avion est replacé sur cette droite après chaque pas de physique (crochet afterTick de PlaneControls),
// ailes à plat. 5 s de mise en route, puis 30 s mesurées.
// Scénarios : c172-<carte>-cabine, c172-<carte>-exterieur (100 kt, 1 000 ft), f15-<carte> (cabine, 485 kt, 1 000 ft) ;
// carte : campagne ou provence.
//
// Relevés (30 s) : i/s moyen, 1 % low (i/s de la moyenne des 1 % d'images les plus longues), JS ms/image (temps passé dans
// les rappels requestAnimationFrame du jeu), GPU ms/image (EXT_disjoint_timer_query_webgl2 autour de ces rappels ; null
// si l'extension manque), appels de dessin par image (renderer.info, tous les rendus de l'image additionnés).
//
//   node tools/mesure-vol.mjs [scénario...] [--seconds=30] [--repeat=1] [--profil=N] [--objets] [--preset=nom] [--gpu=intel]
//                             [--distants=N]
// --preset=nom : préréglage de qualité de js/Settings.js (tresbas, bas, moyen, haut, ultra ; par défaut haut), toujours avec
// images non plafonnées et résolution fixe à 100 % ; --gpu=intel : carte graphique intégrée (--force_low_power_gpu), sinon
// la carte dédiée ; --distants=N : N Cessna d'autres joueurs en patrouille devant l'avion mesuré, 150 à 900 m, tous à
// l'écran (états injectés dans Multiplayer.players comme s'ils venaient du réseau).
// --profil=N : profil du processeur pendant la mesure (N fonctions au plus fort temps propre, puis temps total des
// fonctions du jeu) ; --objets : objets visibles de la scène par enfant direct (objets, maillages, matrices recalculées).
// --telephone (US-155, 16/12/2026) : profil iPhone 16 Pro dans Chromium (écran 874 × 402 en paysage, densité 3, tactile,
// agent utilisateur d'iPhone : le jeu prend ses chemins de téléphone, memoryLimitedPhone) ; --joueur : réglages que le jeu
// choisit lui-même (préréglage du poste, qualité et résolution automatiques, limite d'images), sans --preset ni --set.
// Relevés en plus : triangles par image, rapport de pixels et préréglage chaque seconde (résolution et qualité
// automatiques), anomalies « cadence-basse » notées pendant la mesure. --cpu-lent=N : processeur ralenti N fois (CDP
// Emulation.setCPUThrottlingRate, dès l'ouverture de la page) : JS d'un téléphone (15/12/2026, iPhone, carte Mer : 19 ms
// de JS par image au panneau P, ~4 fois celui de ce poste). --sans-sonde : sonde de l'image du diagnostic coupée pendant la
// mesure (OutputProbe.js : relecture getBufferSubData toutes les 4 images ; comparaison avec et sans elle).
// Relevés de la sonde pendant la mesure (US-157) : vignettes relues, images sautées, et avertissements de performance de
// WebGL écrits sur la console pendant la mesure (Chromium : relecture qui a attendu le processus GPU) ; --essai-relecture : durée de
// getBufferSubData selon la façon d'attendre la carte graphique (après la mesure, en vol).
// Sans scénario : les six. Sortie : test-results/mesure-vol/<date>.json et tableau sur la console. À lancer seul sur la
// machine (pas d'autre Playwright en même temps : verrou e2e des chantiers, voir CLAUDE.md).
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, waitLoaded, ROOT, LAUNCH, CONTEXT } from './mesure-commun.mjs';
import { PRESETS } from '../js/Settings.js';
import { IPHONE_UA } from '../tests/e2e/webkit-iphone.js';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const SECONDS = Number(option('seconds') ?? 30);
const WARMUP = 5;
const REPEAT = Number(option('repeat') ?? 1);
// --profil=N : profil du processeur (CDP) pendant la mesure, N fonctions les plus coûteuses (temps propre) affichées
const PROFILE = Number(option('profil') ?? 0);
// --objets : inventaire des objets visibles de la scène à la fin de la mesure (par enfant direct de la scène)
const OBJECTS = args.includes('--objets');
const KT = 0.514444, FT = 0.3048;
const SCENARIOS = {
    'c172-campagne-cabine': { map: 'campagne', aircraft: 'c172', cabin: true, speed: 100 * KT, height: 1000 * FT },
    'c172-provence-cabine': { map: 'provence', aircraft: 'c172', cabin: true, speed: 100 * KT, height: 1000 * FT },
    'c172-campagne-exterieur': { map: 'campagne', aircraft: 'c172', cabin: false, speed: 100 * KT, height: 1000 * FT },
    'c172-provence-exterieur': { map: 'provence', aircraft: 'c172', cabin: false, speed: 100 * KT, height: 1000 * FT },
    'f15-campagne': { map: 'campagne', aircraft: 'f15', cabin: true, speed: 485 * KT, height: 1000 * FT },
    'f15-provence': { map: 'provence', aircraft: 'f15', cabin: true, speed: 485 * KT, height: 1000 * FT },
};
const chosen = args.filter((a) => !a.startsWith('--'));
const list = chosen.length ? chosen : Object.keys(SCENARIOS);
for (const name of list) if (!SCENARIOS[name]) throw new Error(`scénario inconnu : ${name} (${Object.keys(SCENARIOS).join(', ')})`);

// Réglages : préréglage choisi (« Haut » par défaut), images non plafonnées, résolution 100 % (voir l'en-tête)
const PRESET = option('preset') ?? 'haut';
if (!PRESETS[PRESET]) throw new Error(`préréglage inconnu : ${PRESET} (${Object.keys(PRESETS).join(', ')})`);
const VALUES = { ...PRESETS[PRESET], fps: 0, resolution: 1 };
// --set=clé:valeur,clé:valeur : réglages forcés par-dessus le préréglage (coût d'un effet à chaque niveau, ex. --set=sky:leger)
for (const pair of (option('set') ?? '').split(',').filter(Boolean)) {
    const [key, raw] = pair.split(':');
    VALUES[key] = raw === 'true' ? true : raw === 'false' ? false : Number.isNaN(Number(raw)) ? raw : Number(raw);
}
const SET = option('set') ?? '';
delete VALUES.label;
if (option('gpu') === 'intel') LAUNCH.args.push('--force_low_power_gpu');
const DISTANTS = Number(option('distants') ?? 0);
// --telephone : iPhone 16 Pro (402 × 874 points, densité 3), en paysage ; --joueur : réglages du jeu (voir l'en-tête)
const PHONE = args.includes('--telephone');
const PLAYER = args.includes('--joueur');
const CPU_SLOW = Number(option('cpu-lent') ?? 1);
const NO_PROBE = args.includes('--sans-sonde');
const CONTEXT_OPTIONS = PHONE ? { viewport: { width: 874, height: 402 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: IPHONE_UA, serviceWorkers: 'block' } : CONTEXT;
// --copie=dossier : site mesuré pris ailleurs (ex. worktree d'un commit de référence), outils et EZ-Tree de ce dossier-ci
const COPY = resolve(option('copie') ?? ROOT);

async function measure(name) {
    const sc = SCENARIOS[name];
    const server = await serve(COPY);
    const browser = await open(undefined, CONTEXT_OPTIONS);
    try {
        const page = await gamePage(browser.context);
        // (téléphone : 5 points de contact, comme un vrai iPhone ; Device.js le lit)
        if (PHONE) await page.addInitScript(() => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }));
        if (CPU_SLOW > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOW });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // (US-157 : avertissements de performance de WebGL, ex. Chromium « READ-usage buffer was read back without waiting
        // on a fence. This caused a graphics pipeline stall » : relecture qui attend le processus GPU)
        const glWarnings = { on: false, count: 0, texts: new Set() };
        page.on('console', (m) => {
            if (!glWarnings.on) return;   // (pendant la mesure seulement : ni chargement ni --essai-relecture)
            if (!/performance warning|pipeline stall|GL_INVALID|WebGL/i.test(m.text())) return;
            glWarnings.count++;
            if (glWarnings.texts.size < 4) glWarnings.texts.add(m.text().slice(0, 200));
        });
        await page.addInitScript(({ values, preset, player }) => {
            if (!player) try { localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 6, preset, auto: false, values })); } catch { /* */ }
            // Rappels requestAnimationFrame du jeu chronométrés (JS) et entourés d'une requête de temps GPU
            const m = window.__bench = { on: false, frames: [], js: 0, gpu: [], calls: 0, pending: [], query: null };
            const raf = window.requestAnimationFrame.bind(window);
            let frameJs = 0, frameCalls = 0, lastT = null;
            window.requestAnimationFrame = (cb) => raf((t) => {
                const renderer = window.esmeDebug?.renderer;
                const gl = renderer?.getContext();
                const ext = gl && (m.ext ??= gl.getExtension('EXT_disjoint_timer_query_webgl2'));
                // Nouvelle image : la précédente est close
                if (t !== lastT) {
                    // (renderer.info : compté sur toute l'image, toutes passes, puis remis à zéro par le jeu à la fin de son
                    // image, updatePerf : relevé juste avant cette remise à zéro)
                    if (renderer && !renderer.info.__bench) {
                        const info = renderer.info, reset = info.reset.bind(info);
                        info.__bench = true;
                        info.reset = () => { m.lastCalls = info.render.calls; m.lastTris = info.render.triangles; reset(); };
                    }
                    frameCalls = m.lastCalls ?? 0;
                    if (m.on && lastT !== null) {
                        m.frames.push([lastT, frameJs, frameCalls, m.lastTris ?? 0]);
                    }
                    frameJs = 0;
                    frameCalls = 0;
                    lastT = t;
                }
                let query = null;
                if (m.on && ext && !m.query) {
                    query = m.query = gl.createQuery();
                    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
                }
                const t0 = performance.now();
                try { cb(t); } finally {
                    frameJs += performance.now() - t0;
                    if (query) {
                        gl.endQuery(ext.TIME_ELAPSED_EXT);
                        m.pending.push(query);
                        m.query = null;
                    }
                    // Requêtes rendues par la carte graphique (quelques images plus tard)
                    while (ext && m.pending.length && gl.getQueryParameter(m.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
                        const q = m.pending.shift();
                        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) m.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
                        gl.deleteQuery(q);
                    }
                }
            });
        }, { values: VALUES, preset: PRESET, player: PLAYER });
        await page.goto(`${server.url}?carte=${sc.map}`);
        await page.waitForFunction(() => window.esmeStarted === true && !document.getElementById('menu-principal')?.hidden, null, { timeout: 300_000, polling: 250 });
        await waitLoaded(page);
        const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
        await click('#mp-vol-libre');
        await click(`#carte-liste button[data-carte="${sc.map}"]`);
        await click('#carte-continuer');
        await page.waitForSelector('#aerodrome-liste button', { state: 'visible', timeout: 300_000 });
        await click('#aerodrome-liste button');
        await page.waitForSelector('#hangar-avions', { state: 'visible', timeout: 120_000 });
        await page.evaluate((type) => document.querySelector(`#hangar-avions [data-avion="${type}"]`)?.click(), sc.aircraft);
        await page.waitForFunction(() => !document.querySelector('#hangar-avions button:disabled'), null, { timeout: 120_000, polling: 250 });
        await click('#hangar-partir');
        await page.waitForSelector('#depart-liste button', { state: 'visible', timeout: 120_000 });
        await click('#depart-liste button');
        // Trajectoire imposée (repère de la piste principale)
        await page.evaluate(({ speed, height }) => {
            const d = window.esmeDebug, controls = d.controls, rw = d.airport.runways[0];
            const mid = { x: rw.threshold.x + rw.direction.x * rw.length / 2, z: rw.threshold.z + rw.direction.z * rw.length / 2 };
            const field = d.terrain.heightAt(rw.threshold.x, rw.threshold.z);
            const start = { x: mid.x - rw.direction.x * 4000, z: mid.z - rw.direction.z * 4000 };
            let t = 0;
            // Accident pendant la mesure : raison et position notées
            const model = controls.model;
            model.addEventListener?.('crash', (e) => {
                const p = model.object.position;
                window.__bench.crash = { reason: e.reason, t, same: model === controls.model, x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z), ground: Math.round(d.terrain.heightAt(p.x, p.z)), field: Math.round(field) };
            });
            // Départ en vol (comme les départs en vol du jeu : restart(false), train rentré), puis replacé à chaque pas
            const place = (m) => {
                const o = m.object;
                o.position.set(start.x + rw.direction.x * speed * t, field + height, start.z + rw.direction.z * speed * t);
                o.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -rw.heading * Math.PI / 180);
            };
            place(model);
            model.restart(false);
            const after = controls.afterTick;
            controls.afterTick = (dt) => {
                after?.(dt);
                t += dt;
                const m = controls.model;
                place(m);
                m.onGround = false;
                m.velocity.set(rw.direction.x * speed, 0, rw.direction.z * speed);
                m._angularVelocity?.set(0, 0, 0);
                m.throttle = 0.7;
            };
        }, sc);
        // Avions distants : états injectés comme s'ils venaient du réseau, rafraîchis toutes les 100 ms (sinon retirés)
        if (DISTANTS) await injectRemotes(page, DISTANTS, sc.speed);
        // Vue : cabine ou extérieure (touche V)
        const inCabin = () => page.evaluate(() => !window.esmeDebug.chaseView());
        await page.waitForTimeout(1500);
        if ((await inCabin()) !== sc.cabin) {
            await page.evaluate(() => window.esmeDebug.toggleView());
            await page.waitForTimeout(500);
        }
        const cabin = await inCabin();
        if (NO_PROBE) await page.evaluate(() => { window.esmeDebug.graphics.probe.onFrame = null; });
        await page.waitForTimeout(WARMUP * 1000);
        const cdp = PROFILE ? await page.context().newCDPSession(page) : null;
        if (cdp) {
            await cdp.send('Profiler.enable');
            await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
            await cdp.send('Profiler.start');
        }
        glWarnings.on = true;
        await page.evaluate(() => {
            const m = window.__bench;
            const probe = window.esmeDebug.graphics.probe;
            m.probe0 = { reads: probe.reads, skipped: probe.skippedFrames ?? 0, errors: probe.errors, index: probe.index, frames: probe.framesRead ?? 0, wait: probe.readMs ?? 0 };
            m.frames = []; m.gpu = []; m.on = true; m.t0 = performance.now();
            // (chaque seconde : rapport de pixels, préréglage, qualité automatique ; i/s du panneau P)
            m.seconds = [];
            m.timer = setInterval(() => {
                const d = window.esmeDebug, s = d?.settings;
                m.seconds.push({ ratio: d?.renderer.getPixelRatio(), preset: s?.preset, auto: s?.auto, fps: Number(document.getElementById('perf')?.dataset.fps ?? NaN) });
            }, 1000);
        });
        await page.waitForTimeout(SECONDS * 1000);
        glWarnings.on = false;
        const profile = cdp ? topFunctions((await cdp.send('Profiler.stop')).profile, PROFILE) : null;
        // --objets : objets de la scène par enfant direct (nom ou type) : objets, maillages visibles, matrices recalculées
        // --essai-relecture (US-157) : en vol, après la mesure, durée de getBufferSubData sur un tampon de lecture de la
        // taille de la vignette, selon la façon d'attendre la carte graphique (15 essais par cas, médiane et plus long) :
        // barrière vue passée puis lecture à l'image suivante (comme OutputProbe.js), lecture dans la même tâche que la
        // barrière vue passée, sans barrière (lecture 3 images après readPixels)
        const essai = args.includes('--essai-relecture') ? await page.evaluate(async () => {
            const renderer = window.esmeDebug.renderer, gl = renderer.getContext(), target = window.esmeDebug.graphics.probe.target;
            const P = gl.PIXEL_PACK_BUFFER, BYTES = target.width * target.height * 4;
            const frame = () => new Promise((r) => requestAnimationFrame(r));
            const buffer = gl.createBuffer();
            const dst = new Uint8Array(BYTES);
            const write = () => {
                const previous = renderer.getRenderTarget();
                renderer.setRenderTarget(target);
                gl.bindBuffer(P, buffer);
                // (tampon redéfini avant chaque copie, comme OutputProbe.js : sinon Chromium 160 écrit « READ-usage buffer
                // was written, then fenced, but written again before being read back », 256 messages au plus par page)
                gl.bufferData(P, BYTES, gl.STREAM_READ);
                gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
                gl.bindBuffer(P, null);
                renderer.setRenderTarget(previous);
            };
            const read = () => {
                gl.bindBuffer(P, buffer);
                const t = performance.now();
                gl.getBufferSubData(P, 0, dst);
                const ms = performance.now() - t;
                gl.bindBuffer(P, null);
                return ms;
            };
            const cases = { barriereImageSuivante: [], barriereMemeTache: [], sansBarriere: [] };
            for (let i = 0; i < 15; i++) {
                for (const name of Object.keys(cases)) {
                    await frame();
                    write();
                    if (name === 'sansBarriere') {
                        for (let k = 0; k < 3; k++) await frame();
                        cases[name].push(read());
                        continue;
                    }
                    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                    await frame();
                    let n = 0;
                    while (gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED && n++ < 60) await frame();
                    if (name === 'barriereImageSuivante') await frame();
                    cases[name].push(read());
                    gl.deleteSync(sync);
                }
            }
            gl.deleteBuffer(buffer);
            const sum = (a) => { const b = [...a].sort((x, y) => x - y); return { mediane: b[b.length >> 1], max: b.at(-1) }; };
            return Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, sum(v)]));
        }) : null;
        if (essai) console.log(`essai de relecture (ms) : ${JSON.stringify(essai)}`);
        const objects = OBJECTS ? await page.evaluate(() => {
            const rows = [];
            for (const child of window.esmeDebug.scene.children) {
                let all = 0, meshes = 0, auto = 0;
                child.traverseVisible((o) => {
                    all++;
                    if (o.isMesh || o.isPoints || o.isLine || o.isSprite) meshes++;
                    if (o.matrixAutoUpdate) auto++;
                });
                if (all) rows.push({ name: child.name || child.type, all, meshes, auto });
            }
            return rows.sort((a, b) => b.all - a.all);
        }) : null;
        // --saccades : à-coups relevés par le jeu pendant la mesure (esmeFreezes : image longue, ce qui l'a occupée)
        if (args.includes('--saccades')) console.log(JSON.stringify(await page.evaluate(() => window.esmeFreezes().aCoups.slice(-12)), null, 1));
        const raw = await page.evaluate(() => {
            const m = window.__bench;
            m.on = false;
            clearInterval(m.timer);
            // (sonde de l'image pendant la mesure : vignettes relues, images sautées, relectures en échec, images sondées)
            const p = window.esmeDebug.graphics.probe, p0 = m.probe0;
            const probe = { lectures: p.reads - p0.reads, imagesSautees: (p.skippedFrames ?? 0) - p0.skipped, erreurs: p.errors - p0.errors, images: p.index - p0.index,
                imagesRelues: (p.framesRead ?? 0) - p0.frames, attenteMs: (p.readMs ?? 0) - p0.wait };
            const anomalies = (window.esmeDebug.anomalies?.entries ?? []).filter((e) => e.derniere * 1000 >= m.t0 && /cadence|chute|image-longue|gel/.test(e.type))
                .map((e) => ({ type: e.type, gravite: e.gravite, fois: e.fois, valeurs: e.valeurs }));
            return { probe, frames: m.frames, gpu: m.gpu, ext: Boolean(m.ext), crashed: window.esmeDebug.controls.isCrashed(), crash: m.crash ?? null,
                size: [window.esmeDebug.renderer.domElement.width, window.esmeDebug.renderer.domElement.height], seconds: m.seconds, anomalies,
                settings: { preset: window.esmeDebug.settings?.preset, auto: window.esmeDebug.settings?.auto, values: { ...window.esmeDebug.settings?.values } } };
        });
        const frames = raw.frames;
        const intervals = frames.slice(1).map((f, i) => f[0] - frames[i][0]).sort((a, b) => b - a);
        // Images longues (> 33 ms) : combien, et part du JS du jeu dans chacune (le reste : carte graphique, ramasse-miettes, tâches hors image)
        const longFrames = frames.slice(1).map((f, i) => [f[0] - frames[i][0], frames[i][1]]).filter(([dt]) => dt > 33);
        const duration = frames.at(-1)[0] - frames[0][0];
        const worst = intervals.slice(0, Math.max(1, Math.round(intervals.length / 100)));
        const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
        const extra = await page.evaluate(() => {
            const gl = window.esmeDebug.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
            const planes = [...(window.esmeDebug.remotePlayers?.planes?.values() ?? [])];
            return { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', remotesVisible: planes.filter((p) => p.group.visible).length };
        });
        const ratios = raw.seconds.map((x) => x.ratio).filter(Number.isFinite);
        return {
            preset: PLAYER ? `joueur:${raw.settings.preset}${raw.settings.auto ? '+auto' : ''}` : PRESET, set: SET, distants: DISTANTS, ...extra,
            telephone: PHONE, cpuLent: CPU_SLOW, sansSonde: NO_PROBE, settings: raw.settings, anomalies: raw.anomalies,
            sonde: raw.probe, avertissementsGl: { nombre: glWarnings.count, textes: [...glWarnings.texts] },
            triangles: mean(frames.map((f) => f[3] ?? 0)),
            ratio: { min: Math.min(...ratios), max: Math.max(...ratios), fin: ratios.at(-1) },
            presets: [...new Set(raw.seconds.map((x) => x.preset))], panelFps: raw.seconds.map((x) => x.fps),
            scenario: name, map: sc.map, aircraft: sc.aircraft, view: cabin ? 'cabine' : 'extérieure', canvas: raw.size,
            fps: (frames.length - 1) / (duration / 1000), low1: 1000 / mean(worst),
            long: { count: longFrames.length, ms: mean(longFrames.map((f) => f[0])), jsMs: mean(longFrames.map((f) => f[1])) },
            jsMs: mean(frames.map((f) => f[1])), gpuMs: raw.ext && raw.gpu.length ? mean(raw.gpu) : null,
            drawCalls: mean(frames.map((f) => f[2])), frames: frames.length, profile, objects, essaiRelecture: essai, crashed: raw.crashed, crash: raw.crash, errors,
        };
    } finally {
        await browser.close();
        server.close();
    }
}

// N avions distants (Cessna) devant l'avion mesuré : patrouille à sa vitesse, 150 à 900 m devant, dans le champ
async function injectRemotes(page, count, speed) {
    await page.evaluate(({ count, speed }) => {
        const d = window.esmeDebug, mp = d.multiplayer, rw = d.airport.runways[0];
        const liveries = ['origine', 'bleu', 'vert', 'jaune', 'orange', 'violet', 'noir'];
        const ids = Array.from({ length: count }, (_, i) => `bench${String(i).padStart(4, '0')}`);
        const tick = () => {
            const own = d.controls.model.object, p = own.position, q = own.quaternion.toArray();
            let added = false;
            ids.forEach((id, i) => {
                const ahead = 150 + i * 75, side = (i % 2 ? 1 : -1) * (20 + 12 * i), up = ((i % 3) - 1) * 15;
                const previous = mp.players.get(id);
                added ||= !previous;
                mp.players.set(id, { ...(previous ?? { name: `Distant ${i + 1}`, t: 0.7, rpm: 2300, weather: 'jour', aircraft: 'c172', jet: null,
                    livery: liveries[i % liveries.length], registration: '', crashes: 0, crashed: false, spawns: 1, away: false, owner: false,
                    lights: { land: false, nav: true, beacon: true, strobe: true }, firing: false, damage: 0, burning: false, lockOn: null,
                    lockOnLocked: false, shield: 0, score: { kills: 0, deaths: 0 }, mode: 'libre', troll: false, map: mp.map,
                    carrierRules: 'arcade', team: null, capture: null }),
                p: [p.x + rw.direction.x * ahead - rw.direction.z * side, p.y + up, p.z + rw.direction.z * ahead + rw.direction.x * side],
                q, v: [rw.direction.x * speed, 0, rw.direction.z * speed], age: 0, receivedAt: performance.now() });
            });
            if (added) mp.dispatchEvent(new CustomEvent('players', { detail: [...mp.players.keys()] }));
        };
        tick();
        setInterval(tick, 100);
    }, { count, speed });
    await page.waitForTimeout(4000);   // modèles des avions distants chargés et compilés
}

// Profil CDP -> fonctions les plus coûteuses (ms sur la mesure), « nom fichier:ligne » : temps propre de toutes les
// fonctions, puis temps total (appelées comprises) des fonctions du jeu (ni three.js ni le navigateur)
function topFunctions(profile, n) {
    const byId = new Map(profile.nodes.map((node) => [node.id, node]));
    const parent = new Map();
    for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
    const name = (f) => `${f.functionName || '(anonyme)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    const game = (f) => f.url && !/three|node_modules|^chrome|^extensions/.test(f.url) && !/\/(three|jsm)\//.test(f.url);
    const self = new Map(), total = new Map();
    const dt = profile.timeDeltas;
    profile.samples.forEach((id, i) => {
        const ms = (dt[i + 1] ?? 0) / 1000;
        const key = name(byId.get(id).callFrame);
        self.set(key, (self.get(key) ?? 0) + ms);
        const seen = new Set();
        for (let node = id; node !== undefined; node = parent.get(node)) {
            const f = byId.get(node).callFrame;
            if (!game(f)) continue;
            const k = name(f);
            if (seen.has(k)) continue;
            seen.add(k);
            total.set(k, (total.get(k) ?? 0) + ms);
        }
    });
    const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([key, ms]) => ({ name: key, ms }));
    return [...top(self), { name: '--- temps total, fonctions du jeu ---', ms: 0 }, ...top(total)];
}

const results = [];
for (let r = 0; r < REPEAT; r++) {
    for (const name of list) {
        const res = await measure(name);
        results.push(res);
        if (res.objects) console.log(res.objects.map((o) => `  ${String(o.all).padStart(6)} objets ${String(o.meshes).padStart(6)} maillages ${String(o.auto).padStart(6)} auto  ${o.name}`).join('\n'));
        if (res.avertissementsGl.nombre) console.log(`  avertissements WebGL : ${res.avertissementsGl.textes.join(' | ')}`);
        if (res.profile) console.log(res.profile.map((p) => `  ${p.ms.toFixed(0).padStart(6)} ms  ${p.name}`).join('\n'));
        const card = res.gpu.includes('Intel') ? 'Intel' : res.gpu.includes('NVIDIA') ? 'NVIDIA' : res.gpu;
        console.log(`[${res.preset}${res.set ? ` ${res.set}` : ''}${res.cpuLent > 1 ? ` cpu ÷${res.cpuLent}` : ''}${res.sansSonde ? ' sans sonde' : ''}, ${card}${res.distants ? `, ${res.remotesVisible}/${res.distants} distants` : ''}] ${res.scenario.padEnd(26)} ${res.fps.toFixed(1).padStart(6)} i/s  1 % low ${res.low1.toFixed(1).padStart(6)}  JS ${res.jsMs.toFixed(2)} ms  GPU ${res.gpuMs?.toFixed(2) ?? '—'} ms  ${res.drawCalls.toFixed(0)} appels  ${(res.triangles / 1000).toFixed(0)} k tri  ×${res.ratio.min.toFixed(2)}-${res.ratio.max.toFixed(2)} ${res.canvas.join('x')}  ${res.presets.join('>')}  ${res.long.count} img > 33 ms (${res.long.ms.toFixed(0)} ms dont JS ${res.long.jsMs.toFixed(0)})  sonde ${res.sonde.lectures} lectures (${res.sonde.imagesRelues || '?'} images, attente ${res.sonde.lectures && res.sonde.attenteMs ? (res.sonde.attenteMs / res.sonde.lectures).toFixed(2) : '?'} ms/lecture) ${res.sonde.imagesSautees} images sautées  avert. GL ${res.avertissementsGl.nombre}  (${res.view}${res.crashed ? `, CRASH ${JSON.stringify(res.crash)}` : ''}${res.errors.length ? `, ${res.errors.length} erreurs` : ''})`);
    }
}
const dir = resolve(ROOT, 'test-results/mesure-vol');
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(results, null, 1));
console.log(`Résultats : ${file}`);
