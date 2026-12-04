// Diagnostic du scintillement et des bandes horizontales (02/12/2026) : caméra immobile (avion posé en l'air), N images
// consécutives relevées dans la page à 640 × 360 ; carte de l'écart moyen d'une image à la suivante, pixel par pixel
// (tout ce qui bouge sur une vue fixe est du scintillement), et de l'écart ligne par ligne (bandes horizontales). Effets
// coupés un par un dans la même page (variantes), sur la vraie carte graphique (mesure-commun.mjs).
//   node tools/scintillement.mjs [--preset=ultra] [--vue=nuages-sous] [--couverture=60] [--images=60] [--vol] [variante...]
// --vol : avion en mouvement (100 kt, virage de 3°/s, tangage qui oscille), résolution automatique comme un joueur : les
// écarts mesurent alors aussi le mouvement, regarder les images (image0..3, à 0,5 s d'intervalle)
// --vue : vue de captures.mjs, ou provence-dessus / provence-cote / provence-dans (Provence, nuages) ; --tranche=dz :
// caméra à dz m au-dessus du haut de la tranche des nuages volumiques ; --vertical, --periode, --virage : voir plus bas.
// Variantes TAA (taa-*) : essais du 02/12/2026 (demi-décalage et netteté, retenus dans TemporalAA.js).
// Sortie : test-results/scintillement/<vue>-<variante>-{image,ecart}.png et un résumé (écart moyen, 99e centile, lignes
// les plus agitées).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { startFlight, shoot, VIEWS } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
// --matrice=<lot> : scénarios du chantier « nuages zéro défaut » joués par le banc (tools/nuages/banc.mjs, mêmes options)
if (option('matrice') !== undefined) process.exit(await (await import('./nuages/banc.mjs')).principal(args));
const preset = option('preset') ?? 'ultra', viewName = option('vue') ?? 'nuages-sous';
// (vues propres à ce diagnostic : Provence au-dessus des nuages, cas signalé le 02/12/2026)
VIEWS['provence-dessus'] ??= { map: 'provence', cabin: false, place: { cloud: 'dessus' }, cover: 60 };
VIEWS['provence-cote'] ??= { map: 'provence', cabin: false, place: { cloud: 'cote' }, cover: 60 };
VIEWS['provence-dans-cabine'] ??= { map: 'provence', cabin: true, place: { cloud: 'dans' }, cover: 60 };
VIEWS['provence-dessus-max'] ??= { map: 'provence', cabin: false, place: { cloud: 'dessus' }, cover: 100 };
VIEWS['provence-cote-cabine'] ??= { map: 'provence', cabin: true, place: { cloud: 'cote' }, cover: 60 };
VIEWS['provence-dans'] ??= { map: 'provence', cabin: false, place: { cloud: 'dans' }, cover: 60 };
const view = VIEWS[viewName];
const cover = Number(option('couverture') ?? view.cover ?? 60), count = Number(option('images') ?? 60);
// --dpr=1.5 : densité de l'écran (écran de portable), avec --resolution=1 : image calculée à 1 pixel par pixel CSS
// --ecran=1707x1067 : taille de la fenêtre en pixels CSS (plein écran d'un portable 2560 × 1600 à 150 %)
const [SCREEN_W, SCREEN_H] = (option('ecran') ?? '1280x720').split('x').map(Number);
Object.assign(CONTEXT, { viewport: { width: SCREEN_W, height: SCREEN_H }, deviceScaleFactor: Number(option('dpr') ?? 1) });
// --iphone : Chromium (vraie carte graphique) qui se présente comme un iPhone 13 à l'horizontale (user agent d'iOS, écran
// tactile, 844 × 390 en densité 3) : Device.js le reconnaît, le jeu prend les réglages d'iPhone (memoryLimited : pas de
// lissage temporel, MSAA 2x, ombres 1024…). Pas le GPU d'un iPhone : ses réglages, sur la carte graphique du PC
const IPHONE = args.includes('--iphone');
if (IPHONE) {
    const { IPHONE_UA } = await import('../tests/e2e/webkit-iphone.js');
    Object.assign(CONTEXT, { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, userAgent: IPHONE_UA });
}

const VARIANTS = {
    tout: '',
    'sans-taa': 'g.setTemporalAA(false);',
    'sans-volumiques': "g.clouds3d.enabled = false; g.clouds3d.onOutput?.(null);",
    'sans-historique-nuages': 'g.clouds3d.reset(); const r = g.clouds3d.render.bind(g.clouds3d); g.clouds3d.render = (...a) => { g.clouds3d._historyValid = false; return r(...a); };',
    // TAA : candidat « décor immobile » seul (pas de point lié à l'avion)
    'taa-monde-seul': "const m = g.taa.quad.material; m.fragmentShader = m.fragmentShader.replace(/bool useB = [^;]*;/, 'bool useB = false;'); m.needsUpdate = true;",
    // TAA : sans le mélange plus rapide en mouvement et historique gardé à 1/10
    'taa-sans-boite': "const m = g.taa.quad.material; m.fragmentShader = m.fragmentShader.replace('if (k > 1.0) history = m1 + d / k;', ''); m.needsUpdate = true;",
    // Relevé : caméra déplacée entre jitterCamera et la passe TAA ? (window.__camDelta : plus grand écart, m)
    'releve-camera': "const t = g.taa, cam = t.camera; let p0 = null; window.__camDelta = 0; window.__camCount = 0; const j = t.jitterCamera.bind(t); t.jitterCamera = () => { cam.updateMatrixWorld(); p0 = cam.matrixWorld.clone(); j(); }; const r = t.render.bind(t); t.render = (...a) => { cam.updateMatrixWorld(); if (p0) { let m = 0; for (let i = 0; i < 16; i++) m = Math.max(m, Math.abs(cam.matrixWorld.elements[i] - p0.elements[i])); window.__camDelta = Math.max(window.__camDelta, m); window.__camCount++; } return r(...a); };",
    // TAA : décalage de la caméra deux fois plus petit (taille vue par jitterProjection doublée)
    'taa-demi-decalage': "const t = g.taa; const ss = t.setSize.bind(t); t.setSize = (w, h) => { ss(w, h); t._size.multiplyScalar(2); }; t._size.multiplyScalar(2);",
    // TAA : image courante renforcée (netteté) avant le mélange
    'taa-nettete': "const m = g.taa.quad.material; m.fragmentShader = m.fragmentShader.replace('vec3 result = current;', 'current.x = max(current.x + 0.5 * (current.x - m1.x), 0.0); vec3 result = current;'); m.needsUpdate = true;",
    'taa-demi-nettete': "const t = g.taa; const ss = t.setSize.bind(t); t.setSize = (w, h) => { ss(w, h); t._size.multiplyScalar(2); }; t._size.multiplyScalar(2); const m = t.quad.material; m.fragmentShader = m.fragmentShader.replace('vec3 result = current;', 'current.x = max(current.x + 0.5 * (current.x - m1.x), 0.0); vec3 result = current;'); m.needsUpdate = true;",
    // Passe finale sans tramage (tableau nul : a - b = 0), pour comparer dans les mêmes conditions
    'sans-tramage': "const t = g.final.uniforms.tDither.value; const z = new t.constructor(new Uint8Array(t.image.data.length), t.image.width, t.image.height, t.format, t.type); Object.assign(z, { wrapS: t.wrapS, wrapT: t.wrapT, magFilter: t.magFilter, minFilter: t.minFilter, generateMipmaps: false, needsUpdate: true }); g.final.uniforms.tDither.value = z;",
    // Relevé du pas fixe : nombre de pas de physique par image et durée des images (window.__ticks)
    'releve-pas': "const c = d.controls, u = c.update.bind(c); window.__ticks = []; c.update = (dt) => { const n = u(dt); if (window.__flick?.on) window.__ticks.push([n, Math.round(dt * 1000 * 10) / 10]); return n; };",
    // Avion montré à l'état du dernier pas de calcul (comme avant le 02/12/2026), pour comparer
    'sans-interpolation': 'd.controls.interpolate = false;',
    // HUD du F-15 et verre du collimateur remis avant les nuages (comme avant le 02/12/2026), pour comparer
    'hud-avant-nuages': "const c = d.jetCockpit; c.hud.mesh.traverse((o) => o.layers.set(0)); c.group.traverse((o) => { if (o.renderOrder === 5) o.layers.set(0); });",
    // Nuages : décalage de la marche fixe d'une image à l'autre (bruit bleu sans rotation : pas de grain qui change)
    'nuages-bruit-fixe': "Object.defineProperty(g.clouds3d.march.material.uniforms.uFrame, 'value', { get: () => 0, set: () => {} });",
    // Nuages : image courante plus lissée par la moyenne du voisinage dans la résolution temporelle (60 % au lieu de 25 %)
    'nuages-lisses': "const m = g.clouds3d.resolve.material; m.fragmentShader = m.fragmentShader.replace('mean / max(count, 1.0), 0.25)', 'mean / max(count, 1.0), 0.6)'); m.needsUpdate = true;",
    // Résolution automatique qui baisse (i/s visées hors d'atteinte), et relevé : cibles des nuages refaites, historique
    // des nuages effacé, rapports de pixels vus (window.__cloudLog)
    'baisse-resolution': "g.targetFps = 100000; const p = g.clouds3d, t = p.current, ss = t.setSize.bind(t); const log = window.__cloudLog = { resized: 0, ratios: [] }; t.setSize = (w, h) => { log.resized++; return ss(w, h); }; setInterval(() => { const r = d.renderer.getPixelRatio(); if (log.ratios[log.ratios.length - 1] !== r) log.ratios.push(r); }, 200);",
    'sans-ao': 'g.ao.enabled = false; g.final.uniforms.uAO.value = 0; g.taa.quad.material.uniforms.uAO.value = 0;',
    'sans-ombre-nuages': 'd.terrain.cloudShadowEnabled = false; d.terrain._cloudShadow.box.value.w = 0;',
    'sans-exposition': 'g.exposure.enabled = false; g.final.uniforms.uAutoExposure.value = 0;',
    'sans-ombres': 'd.renderer.shadowMap.enabled = false;',
};
const chosen = args.filter((a) => !a.startsWith('--'));
const list = chosen.length ? chosen : Object.keys(VARIANTS);
const FLY = args.includes('--vol');
// --ciel=y0,y1 (part de la hauteur, zone des dégradés du ciel et de la brume ; 0.03,0.4 par défaut) ; --sol=x0,y0,x1,y1
// (part de l'image, zone de netteté ; 0,0.63,0.31,0.97 par défaut)
const ZONES = { sky: (option('ciel') ?? '0.03,0.4').split(',').map(Number), ground: (option('sol') ?? '0,0.63,0.31,0.97').split(',').map(Number) };
// --vertical=A : en vol, montée et descente de ±A m autour de la hauteur de départ (période 24 s)
const VERTICAL = Number(option('vertical') ?? 5), PERIOD = Number(option('periode') ?? 24);
// --montee=m/s : montée régulière (à la place de l'oscillation) ; --depart=dz : départ à dz m sous le haut de la tranche des nuages
const CLIMB = option('montee') === undefined ? null : Number(option('montee'));
// --avion=f15 (c172 par défaut) ; --vitesse=m/s (51,4 : 100 kt) ; --tangage=° (assiette, négative : nez vers le bas)
const AIRCRAFT = option('avion') ?? 'c172', SPEED = Number(option('vitesse') ?? 51.4), PITCH = Number(option('tangage') ?? 0) * Math.PI / 180;
// --virage=°/s (3 par défaut)
const TURN = Number(option('virage') ?? 3);
// --meteo=nuageux : météo posée après la mise en place (jour sinon) ; --hauteur=m : hauteur au-dessus de la piste
// --tranche=dz : caméra à dz m au-dessus du haut de la tranche des nuages volumiques (uMap.z)
const SLAB = option('tranche') === undefined ? null : Number(option('tranche'));
const WEATHER = option('meteo') ?? null, HEIGHT = option('hauteur') === undefined ? null : Number(option('hauteur'));
const OUT = resolve(ROOT, 'test-results/scintillement');
mkdirSync(OUT, { recursive: true });

const server = await serve(ROOT);
const browser = await open();
try {
    for (const name of list) {
        const page = await gamePage(browser.context);
        if (IPHONE) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
        // (erreurs de la page et de compilation des shaders : affichées à la fin)
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error' && /shader|program|ERROR/i.test(m.text())) errors.push(String(m.text().split('\n').filter((l) => /ERROR|error/.test(l)).slice(0, 6).join(' / ').slice(0, 800)) || m.text().slice(0, 200)); });
        await page.addInitScript(() => {
            const probe = window.__flick = { on: false, n: 0, sum: null, prev: null, first: null, last: null, frames: [], metrics: [] };
            // Mesures d'une image (pleine résolution, canal vert, niveaux 8 bits) :
            //  - marches : zone du ciel (sky : [y0, y1] en part de la hauteur), lignes de niveau d'un dégradé arrondi en 8 bits.
            //    Une marche est une transition de niveau (pixel différent de celui du dessus) qui se prolonge dans la colonne
            //    voisine ; avec un tramage, les transitions tombent au hasard. Cohérence = P(transition à côté | transition)
            //    - P(transition) : 0 sans aucune marche, jusqu'à ~0,9 pour des bandes nettes. Et longueur des paliers de même
            //    valeur le long d'une colonne (px, moyenne et 95e centile)
            //  - netteté : zone du sol (ground : [x0, y0, x1, y1] en part de l'image), laplacien moyen sur l'image réduite de
            //    moitié (2 × 2 : le grain d'un tramage n'y compte presque plus)
            window.__imageMetrics = (ctx, { sky, ground }) => {
                const W = ctx.canvas.width, H = ctx.canvas.height, d = ctx.getImageData(0, 0, W, H).data;
                const G = (x, y) => d[(y * W + x) * 4 + 1];
                const y0 = Math.round(sky[0] * H), y1 = Math.round(sky[1] * H);
                let res = 0, n = 0, runs = 0, runCount = 0;
                const STRIP = 256, allRuns = [];
                // (transition de niveau entre une ligne et la précédente ; cohérence : probabilité qu'une transition se
                // prolonge dans la colonne voisine, moins la probabilité d'une transition quelconque)
                let both = 0, one = 0, all = 0;
                for (let y = Math.max(1, y0); y < y1; y++) for (let x = 0; x < W - 1; x++) {
                    const t0 = G(x, y) !== G(x, y - 1), t1 = G(x + 1, y) !== G(x + 1, y - 1);
                    all++;
                    if (t0) { one++; if (t1) both++; }
                }
                res = one ? both / one - one / all : 0;
                n = 1;
                for (let x0 = 0; x0 + STRIP <= W; x0 += STRIP) {
                    for (let x = x0 + 8; x < x0 + STRIP; x += 16) {
                        let run = 1;
                        for (let y = y0 + 1; y < y1; y++) {
                            if (G(x, y) === G(x, y - 1)) run++;
                            else { runs += run; runCount++; allRuns.push(run); run = 1; }
                        }
                        runs += run; runCount++; allRuns.push(run);
                    }
                }
                allRuns.sort((a, b) => a - b);
                const [gx0, gy0, gx1, gy1] = [ground[0] * W, ground[1] * H, ground[2] * W, ground[3] * H].map((v) => Math.floor(v / 2));
                const L = (x, y) => (G(2 * x, 2 * y) + G(2 * x + 1, 2 * y) + G(2 * x, 2 * y + 1) + G(2 * x + 1, 2 * y + 1)) / 4;
                let lap = 0, ln = 0;
                for (let y = gy0 + 1; y < gy1 - 1; y++) for (let x = gx0 + 1; x < gx1 - 1; x++) { lap += Math.abs(4 * L(x, y) - L(x - 1, y) - L(x + 1, y) - L(x, y - 1) - L(x, y + 1)); ln++; }
                // Grain des nuages : laplacien moyen (canal vert, pleine résolution) sur les pixels clairs (nuages : vert > 200)
                // et leurs voisins clairs ; du bruit ou des tranches de la marche dans un nuage le font monter
                let grain = 0, gn = 0;
                for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
                    const c = G(x, y);
                    if (c < 200 || G(x - 1, y) < 200 || G(x + 1, y) < 200 || G(x, y - 1) < 200 || G(x, y + 1) < 200) continue;
                    grain += Math.abs(4 * c - G(x - 1, y) - G(x + 1, y) - G(x, y - 1) - G(x, y + 1));
                    gn++;
                }
                return { grain: gn ? grain / gn : 0, grainPixels: gn, marches: res, paliers: runs / Math.max(1, runCount), paliers95: allRuns[Math.floor(allRuns.length * 0.95)] ?? 0, nettete: lap / Math.max(1, ln) };
            };
            const raf = window.requestAnimationFrame.bind(window);
            const W = 640, H = 360;
            let ctx = null;
            const drawn = () => window.esmeDebug?.renderer?.info.render.frame ?? -1;
            window.requestAnimationFrame = (cb) => raf((t) => {
                const before = drawn();
                cb(t);
                if (!probe.on || drawn() === before) return;
                const view = document.getElementById('ecran');
                ctx ??= Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
                ctx.drawImage(view, 0, 0, W, H);
                const d = ctx.getImageData(0, 0, W, H).data, l = new Float32Array(W * H);
                for (let i = 0; i < W * H; i++) l[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
                {
                    // (durée de l'image donnée au jeu : celle que l'écran montre, à la synchronisation verticale près)
                    const cam = window.esmeDebug.camera, p = cam.getWorldPosition(cam.position.clone()), now = performance.now();
                    if (probe.lastCam) probe.motion.push([p.distanceTo(probe.lastCam), window.__gameDelta ?? (now - probe.lastTime) / 1000]);
                    probe.lastCam = p;
                    probe.lastTime = now;
                }
                if (probe.prev) {
                    probe.sum ??= new Float32Array(W * H);
                    for (let i = 0; i < l.length; i++) probe.sum[i] += Math.abs(l[i] - probe.prev[i]);
                    probe.n++;
                }
                if (!probe.first) probe.first = ctx.canvas.toDataURL('image/png');
                probe.prev = l;
                if (probe.frames.length < 8 && (probe.n - 1) % Math.max(1, Math.floor((window.__flickCount ?? 60) / 8)) === 0) {
                    const full = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }).getContext('2d', { willReadFrequently: true });
                    // (taille réelle du canvas, sans mise à l'échelle : un rééchantillonnage lisserait marches et tramage)
                    full.canvas.width = view.width;
                    full.canvas.height = view.height;
                    full.drawImage(view, 0, 0);
                    probe.frames.push(full.canvas.toDataURL('image/png'));
                    probe.metrics.push(window.__imageMetrics(full, window.__zones));
                }
            });
        });
        // (--resolution=r : rapport de pixels imposé, ex. 1 : le plus bas de la résolution automatique)
        const RES = option('resolution');
        await startFlight(page, server, view.map, preset, RES ? { resolution: RES === 'auto' ? 'auto' : Number(RES) } : FLY ? { resolution: 'auto' } : {}, false, cover, AIRCRAFT);
        await shoot(page, viewName, view, resolve(OUT, `${viewName}-${name}-vue.jpg`));
        await page.evaluate(({ weather, height, slab }) => {
            const d = window.esmeDebug;
            // (avion posé en l'air, vitesse nulle : l'alarme de décrochage teinterait les bords en rouge, en pulsant)
            Object.defineProperty(d.graphics.final.uniforms.uAlarm, 'value', { get: () => 0, set: () => {} });
            if (weather) d.setWeather(weather);
            if (height !== null) {
                const m = d.controls.model.object, rw = d.airport.runways[0];
                const y = d.terrain.heightAt(rw.threshold.x, rw.threshold.z) + height;
                const after = d.controls.__captureAfter;
                const x = m.position.x, z = m.position.z, q = m.quaternion.clone();
                d.controls.afterTick = (dt) => { after?.(dt); m.position.set(x, y, z); m.quaternion.copy(q); };
            }
            if (slab !== null) {
                const m = d.controls.model.object, top = d.graphics.clouds3d.march.material.uniforms.uMap.value.z;
                const after = d.controls.__captureAfter;
                const x = m.position.x, z = m.position.z, q = m.quaternion.clone();
                window.__slabTop = top;
                window.__slabDz = slab;
                d.controls.afterTick = (dt) => { after?.(dt); m.position.set(x, top + slab, z); m.quaternion.copy(q); };
            }
        }, { weather: WEATHER, height: HEIGHT, slab: SLAB });
        await page.evaluate((code) => { const d = window.esmeDebug, g = d.graphics; new Function('d', 'g', code)(d, g); }, VARIANTS[name]);
        if (FLY) await page.evaluate(({ vertical, period, turn, climb, speed, pitch }) => {
            const d = window.esmeDebug, controls = d.controls, m0 = controls.model.object;
            const st = { t: 0, x: m0.position.x, y: window.__slabTop !== undefined ? window.__slabTop + window.__slabDz : m0.position.y, z: m0.position.z, yaw: 0 };
            const e = { y: 0 };
            { const q = m0.quaternion; e.y = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x)); }
            st.yaw = e.y;
            const after = controls.__captureAfter;
            controls.afterTick = (dt) => {
                after?.(dt);
                st.t += dt;
                st.yaw += dt * turn * Math.PI / 180;
                const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw);
                st.x += fx * speed * Math.cos(pitch) * dt; st.z += fz * speed * Math.cos(pitch) * dt;
                const m = controls.model;
                m.object.position.set(st.x, st.y + (climb !== null ? climb * st.t : vertical * Math.sin(st.t * 2 * Math.PI / period)), st.z);
                m.object.rotation.set(pitch + 0.04 * Math.sin(st.t * 1.3), st.yaw, -0.18, 'YXZ');
                m.velocity.set(fx * speed, 0, fz * speed);
                m.onGround = false;
            };
        }, { vertical: VERTICAL, period: PERIOD, turn: TURN, climb: CLIMB, speed: SPEED, pitch: PITCH });
        await page.waitForTimeout(3000);
        await page.evaluate((n) => { window.__flickCount = n; const c = window.esmeDebug.controls, u = c.update.bind(c); c.update = (dt) => { window.__gameDelta = dt; return u(dt); }; }, count);
        await page.evaluate((zones) => { window.__zones = zones; Object.assign(window.__flick, { on: true, n: 0, sum: null, prev: null, frames: [], metrics: [], motion: [], lastCam: null }); }, ZONES);
        await page.waitForFunction((n) => window.__flick.n >= n, count, { timeout: 120_000, polling: 100 });
        const r = await page.evaluate(() => {
            const p = window.__flick, W = 640, H = 360;
            p.on = false;
            const mean = Array.from(p.sum, (v) => v / p.n);
            const sorted = [...mean].sort((a, b) => a - b);
            const rows = [];
            for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) s += mean[y * W + x]; rows.push(s / W); }
            // Carte de l'écart : noir 0, blanc à 20 niveaux de gris et plus
            const c = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d');
            const img = c.createImageData(W, H);
            for (let i = 0; i < W * H; i++) { const v = Math.min(255, mean[i] * 255 / 20); img.data.set([v, v, v * 0.6, 255], i * 4); }
            c.putImageData(img, 0, 0);
            return {
                mean: mean.reduce((a, b) => a + b, 0) / mean.length, p99: sorted[Math.floor(sorted.length * 0.99)],
                rows, map: c.canvas.toDataURL('image/png'), frames: p.frames, metrics: p.metrics, motion: p.motion,
                ratio: window.esmeDebug.renderer.getPixelRatio(), camDelta: window.__camDelta, cloudLog: window.__cloudLog, ticks: window.__ticks, camCount: window.__camCount, size: [window.esmeDebug.renderer.domElement.width, window.esmeDebug.renderer.domElement.height],
            };
        });
        const tag = `${IPHONE ? 'iphone-' : ''}${AIRCRAFT !== 'c172' ? `${AIRCRAFT}-` : ''}${FLY ? 'vol-' : ''}${WEATHER ? `${WEATHER}-` : ''}${HEIGHT !== null ? `${HEIGHT}m-` : ''}${SLAB !== null ? `tranche${SLAB}-` : ''}`;
        const save = (file, url) => writeFileSync(resolve(OUT, file), Buffer.from(url.split(',')[1], 'base64'));
        save(`${viewName}-${tag}${name}-ecart.png`, r.map);
        r.frames.forEach((f, i) => save(`${viewName}-${tag}${name}-image${i}.png`, f));
        const avg = (k) => r.metrics.reduce((a, m) => a + m[k], 0) / Math.max(1, r.metrics.length);
        const top = r.rows.map((v, y) => [v, y]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([v, y]) => `${y}:${v.toFixed(1)}`);
        // (profil vertical en 12 tranches : où, en hauteur d'écran, l'image bouge)
        const bands = Array.from({ length: 12 }, (_, k) => (r.rows.slice(k * 30, k * 30 + 30).reduce((a, b) => a + b, 0) / 30).toFixed(1));
        console.log(`${name.padEnd(24)} écart moyen ${r.mean.toFixed(2)}, 99e centile ${r.p99.toFixed(1)} | tranches (haut->bas) ${bands.join(' ')} | lignes ${top.join(' ')} | rendu ${r.size.join('×')} (ratio ${r.ratio.toFixed(2)})${r.camDelta !== undefined ? ` | caméra déplacée de ${r.camDelta} sur ${r.camCount} images` : ''}`);
        console.log(`   ${name} : marches du ciel (cohérence) ${avg('marches').toFixed(3)}, paliers ${avg('paliers').toFixed(1)} px (95e centile ${avg('paliers95').toFixed(1)}), netteté du sol ${avg('nettete').toFixed(2)}, grain des nuages ${avg('grain').toFixed(2)} (${Math.round(avg('grainPixels'))} px) (${r.metrics.length} images)`);
        if (FLY && r.motion?.length > 10) {
            // (régularité : vitesse de la caméra vue d'une image à l'autre, écart type relatif ; images où elle ne bouge pas)
            const v = r.motion.filter(([, dt]) => dt > 0).map(([m, dt]) => m / dt), mean = v.reduce((a, b) => a + b, 0) / v.length;
            const cv = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) / mean;
            console.log(`   ${name} : mouvement de la caméra, irrégularité ${(cv * 100).toFixed(1)} % (vitesse moyenne ${mean.toFixed(1)} m/s), images immobiles ${r.motion.filter(([m]) => m < 1e-4).length}/${r.motion.length}`);
        }
        if (r.cloudLog) console.log(`   rapports de pixels ${r.cloudLog.ratios.join(' → ')} ; cibles des nuages refaites ${r.cloudLog.resized} fois`);
        if (r.ticks?.length) {
            const h = {};
            for (const [n] of r.ticks) h[n] = (h[n] ?? 0) + 1;
            const dts = r.ticks.map((t) => t[1]).sort((a, b) => a - b);
            console.log(`   pas par image : ${JSON.stringify(h)} ; durée des images (ms) : médiane ${dts[dts.length >> 1]}, min ${dts[0]}, max ${dts[dts.length - 1]} ; suite : ${r.ticks.slice(0, 40).map((t) => t[0]).join('')}`);
        }
        // (--page : capture de la page entière, à la densité de l'écran, comme une capture d'écran du joueur)
        if (args.includes('--page')) await page.screenshot({ path: resolve(OUT, `${viewName}-${tag}${name}-page.png`) });
        if (errors.length) console.log(`   erreurs : ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
        await page.close();
    }
} finally {
    await browser.close();
    server.close();
}
