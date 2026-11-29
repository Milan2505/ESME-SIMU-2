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
//   node tools/mesure-vol.mjs [scénario...] [--seconds=30] [--repeat=1] [--profil=N] [--objets]
// --profil=N : profil du processeur pendant la mesure (N fonctions au plus fort temps propre, puis temps total des
// fonctions du jeu) ; --objets : objets visibles de la scène par enfant direct (objets, maillages, matrices recalculées).
// Sans scénario : les six. Sortie : test-results/mesure-vol/<date>.json et tableau sur la console. À lancer seul sur la
// machine (pas d'autre Playwright en même temps : verrou e2e des chantiers, voir CLAUDE.md).
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, waitLoaded, ROOT } from './mesure-commun.mjs';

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

// Réglages : « Haut », images non plafonnées, résolution 100 % (voir l'en-tête)
const HAUT = { fps: 0, resolution: 1, antialias: 4, shadows: 2048, clouds: 1, cloudLayer: true, terrain: 384, visibility: 6000, decor: 1, decorStyle: 'realiste', bloom: true };

async function measure(name) {
    const sc = SCENARIOS[name];
    const server = await serve(ROOT);
    const browser = await open();
    try {
        const page = await gamePage(browser.context);
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.addInitScript(({ values }) => {
            try { localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 5, preset: 'haut', values })); } catch { /* */ }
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
                        info.reset = () => { m.lastCalls = info.render.calls; reset(); };
                    }
                    frameCalls = m.lastCalls ?? 0;
                    if (m.on && lastT !== null) {
                        m.frames.push([lastT, frameJs, frameCalls]);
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
        }, { values: HAUT });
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
        // Vue : cabine ou extérieure (touche V)
        const inCabin = () => page.evaluate(() => !window.esmeDebug.chaseView());
        await page.waitForTimeout(1500);
        if ((await inCabin()) !== sc.cabin) {
            await page.evaluate(() => window.esmeDebug.toggleView());
            await page.waitForTimeout(500);
        }
        const cabin = await inCabin();
        await page.waitForTimeout(WARMUP * 1000);
        const cdp = PROFILE ? await page.context().newCDPSession(page) : null;
        if (cdp) {
            await cdp.send('Profiler.enable');
            await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
            await cdp.send('Profiler.start');
        }
        await page.evaluate(() => { const m = window.__bench; m.frames = []; m.gpu = []; m.on = true; });
        await page.waitForTimeout(SECONDS * 1000);
        const profile = cdp ? topFunctions((await cdp.send('Profiler.stop')).profile, PROFILE) : null;
        // --objets : objets de la scène par enfant direct (nom ou type) : objets, maillages visibles, matrices recalculées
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
        const raw = await page.evaluate(() => {
            const m = window.__bench;
            m.on = false;
            return { frames: m.frames, gpu: m.gpu, ext: Boolean(m.ext), crashed: window.esmeDebug.controls.isCrashed(), crash: m.crash ?? null,
                size: [window.esmeDebug.renderer.domElement.width, window.esmeDebug.renderer.domElement.height] };
        });
        const frames = raw.frames;
        const intervals = frames.slice(1).map((f, i) => f[0] - frames[i][0]).sort((a, b) => b - a);
        const duration = frames.at(-1)[0] - frames[0][0];
        const worst = intervals.slice(0, Math.max(1, Math.round(intervals.length / 100)));
        const mean = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
        return {
            scenario: name, map: sc.map, aircraft: sc.aircraft, view: cabin ? 'cabine' : 'extérieure', canvas: raw.size,
            fps: (frames.length - 1) / (duration / 1000), low1: 1000 / mean(worst),
            jsMs: mean(frames.map((f) => f[1])), gpuMs: raw.ext && raw.gpu.length ? mean(raw.gpu) : null,
            drawCalls: mean(frames.map((f) => f[2])), frames: frames.length, profile, objects, crashed: raw.crashed, crash: raw.crash, errors,
        };
    } finally {
        await browser.close();
        server.close();
    }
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
        if (res.profile) console.log(res.profile.map((p) => `  ${p.ms.toFixed(0).padStart(6)} ms  ${p.name}`).join('\n'));
        console.log(`${res.scenario.padEnd(26)} ${res.fps.toFixed(1).padStart(6)} i/s  1 % low ${res.low1.toFixed(1).padStart(6)}  JS ${res.jsMs.toFixed(2)} ms  GPU ${res.gpuMs?.toFixed(2) ?? '—'} ms  ${res.drawCalls.toFixed(0)} appels  (${res.view}${res.crashed ? `, CRASH ${JSON.stringify(res.crash)}` : ''}${res.errors.length ? `, ${res.errors.length} erreurs` : ''})`);
    }
}
const dir = resolve(ROOT, 'test-results/mesure-vol');
mkdirSync(dir, { recursive: true });
const file = resolve(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify(results, null, 1));
console.log(`Résultats : ${file}`);
