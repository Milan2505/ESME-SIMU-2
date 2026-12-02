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
const preset = option('preset') ?? 'ultra', viewName = option('vue') ?? 'nuages-sous';
// (vues propres à ce diagnostic : Provence au-dessus des nuages, cas signalé le 02/12/2026)
VIEWS['provence-dessus'] ??= { map: 'provence', cabin: false, place: { cloud: 'dessus' }, cover: 60 };
VIEWS['provence-cote'] ??= { map: 'provence', cabin: false, place: { cloud: 'cote' }, cover: 60 };
VIEWS['provence-dans'] ??= { map: 'provence', cabin: false, place: { cloud: 'dans' }, cover: 60 };
const view = VIEWS[viewName];
const cover = Number(option('couverture') ?? view.cover ?? 60), count = Number(option('images') ?? 60);
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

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
    'sans-ao': 'g.ao.enabled = false; g.final.uniforms.uAO.value = 0; g.taa.quad.material.uniforms.uAO.value = 0;',
    'sans-ombre-nuages': 'd.terrain.cloudShadowEnabled = false; d.terrain._cloudShadow.box.value.w = 0;',
    'sans-exposition': 'g.exposure.enabled = false; g.final.uniforms.uAutoExposure.value = 0;',
    'sans-ombres': 'd.renderer.shadowMap.enabled = false;',
};
const chosen = args.filter((a) => !a.startsWith('--'));
const list = chosen.length ? chosen : Object.keys(VARIANTS);
const FLY = args.includes('--vol');
// --vertical=A : en vol, montée et descente de ±A m autour de la hauteur de départ (période 24 s)
const VERTICAL = Number(option('vertical') ?? 5), PERIOD = Number(option('periode') ?? 24);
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
        await page.addInitScript(() => {
            const probe = window.__flick = { on: false, n: 0, sum: null, prev: null, first: null, last: null, frames: [] };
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
                if (probe.prev) {
                    probe.sum ??= new Float32Array(W * H);
                    for (let i = 0; i < l.length; i++) probe.sum[i] += Math.abs(l[i] - probe.prev[i]);
                    probe.n++;
                }
                if (!probe.first) probe.first = ctx.canvas.toDataURL('image/png');
                probe.prev = l;
                if (probe.frames.length < 8 && probe.n % Math.max(1, Math.floor((window.__flickCount ?? 60) / 8)) === 1) {
                    const full = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }).getContext('2d');
                    full.drawImage(view, 0, 0, 1280, 720);
                    probe.frames.push(full.canvas.toDataURL('image/png'));
                }
            });
        });
        await startFlight(page, server, view.map, preset, FLY ? { resolution: 'auto' } : {}, false, cover);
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
        if (FLY) await page.evaluate(({ vertical, period, turn }) => {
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
                st.x += fx * 51.4 * dt; st.z += fz * 51.4 * dt;
                const m = controls.model;
                m.object.position.set(st.x, st.y + vertical * Math.sin(st.t * 2 * Math.PI / period), st.z);
                m.object.rotation.set(0.04 * Math.sin(st.t * 1.3), st.yaw, -0.18, 'YXZ');
                m.velocity.set(fx * 51.4, 0, fz * 51.4);
                m.onGround = false;
            };
        }, { vertical: VERTICAL, period: PERIOD, turn: TURN });
        await page.waitForTimeout(3000);
        await page.evaluate((n) => { window.__flickCount = n; }, count);
        await page.evaluate(() => { Object.assign(window.__flick, { on: true, n: 0, sum: null, prev: null, frames: [] }); });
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
                rows, map: c.canvas.toDataURL('image/png'), frames: p.frames,
                ratio: window.esmeDebug.renderer.getPixelRatio(), camDelta: window.__camDelta, camCount: window.__camCount, size: [window.esmeDebug.renderer.domElement.width, window.esmeDebug.renderer.domElement.height],
            };
        });
        const tag = `${FLY ? 'vol-' : ''}${WEATHER ? `${WEATHER}-` : ''}${HEIGHT !== null ? `${HEIGHT}m-` : ''}${SLAB !== null ? `tranche${SLAB}-` : ''}`;
        const save = (file, url) => writeFileSync(resolve(OUT, file), Buffer.from(url.split(',')[1], 'base64'));
        save(`${viewName}-${tag}${name}-ecart.png`, r.map);
        r.frames.forEach((f, i) => save(`${viewName}-${tag}${name}-image${i}.png`, f));
        const top = r.rows.map((v, y) => [v, y]).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([v, y]) => `${y}:${v.toFixed(1)}`);
        // (profil vertical en 12 tranches : où, en hauteur d'écran, l'image bouge)
        const bands = Array.from({ length: 12 }, (_, k) => (r.rows.slice(k * 30, k * 30 + 30).reduce((a, b) => a + b, 0) / 30).toFixed(1));
        console.log(`${name.padEnd(24)} écart moyen ${r.mean.toFixed(2)}, 99e centile ${r.p99.toFixed(1)} | tranches (haut->bas) ${bands.join(' ')} | lignes ${top.join(' ')} | rendu ${r.size.join('×')} (ratio ${r.ratio.toFixed(2)})${r.camDelta !== undefined ? ` | caméra déplacée de ${r.camDelta} sur ${r.camCount} images` : ''}`);
        await page.close();
    }
} finally {
    await browser.close();
    server.close();
}
