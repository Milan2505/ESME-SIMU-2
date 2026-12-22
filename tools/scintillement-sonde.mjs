// Enquête US-182 (rapport n° 9, 21/12/2026) : ce que voit le détecteur de scintillement du diagnostic en temps réel
// (OutputProbe.js -> AnomalyMonitor.output, seuil AnomalyThresholds.flicker) dans un vol donné, et d'où vient son écart.
// Vraie carte graphique (mesure-commun.mjs : verrou GPU, ANGLE / Direct3D 11, réseau coupé), joueur ordinaire, synchronisation
// verticale gardée (MESURE_VSYNC=1 : cadence de l'écran du poste, comme chez le joueur), préréglage imposé, vue cabine.
// L'avion est tenu en palier rectiligne (position et vitesse posées à chaque pas, comme tools/scintillement.mjs --vol)
// depuis le point du rapport ; chaque phase repart du même point.
//
// Par phase : chaque image relue par la vraie sonde passe par le même calcul que le moniteur (écart d'une image à la
// moyenne de ses deux voisines, relatif à la luminance moyenne, images consécutives et jugées, rotation et défilement du
// sol sous flicker.turn) : écarts (médiane, 90e centile, part au-dessus du seuil), alertes que le moniteur aurait levées
// (24 dernières images jugées, plus de la moitié au-dessus du seuil ; remise à zéro après chaque alerte, sans délai de
// 60 s), carte 32 × 18 de l'écart moyen par case (où il naît), cadence (i/s) et défilement du sol par image.
// Phases :
//   cap-<°>        : point et vitesse du rapport, cap donné (le cap du rapport n'est pas connu : --caps)
//   sans-hud       : même chose, HUD du F-15 caché
//   sonde-dense    : vignette lue sur 16 × 16 points par case au lieu de 4 × 4 (moyenne de la case : bruit
//                    d'échantillonnage divisé par ~4 ; un vrai scintillement de l'image, lui, reste)
//   immobile       : avion arrêté au même point (caméra fixe)
//   sans-taa       : lissage temporel coupé
//   regime-test    : régime où le seuil a été réglé (tests/e2e/anomalies-vol.spec.js : 100 kt, 6 500 ft)
//   roulis-30|90|180, virage-60, tangage-15, soleil, soleil-palier : manœuvres (voir MOTIONS) ; <manœuvre>+dense : avec
//                    la sonde dense
//   secousse-03|08 : secousses de la caméra en cabine tenues (coup reçu, explosion proche) ; canon : canon tenu ;
//                    explosion-60, coup-recu : explosions proches et coups reçus répétés, par les événements du jeu
// Les variantes se font au cap où l'écart médian est le plus fort.
//   node tools/scintillement-sonde.mjs [--avion=f15] [--carte=provence] [--preset=ultra] [--resolution=1.1]
//        [--fps=0] [--ecran=1920x1080] [--dpr=1.25] [--x=-1357 --y=472 --z=490] [--vitesse=313 (kt)] [--caps=0,90,180,270] [--secondes=20]
//        [--phases=sans-hud,sonde-dense,immobile,sans-taa,regime-test] [--images=cap,<phase>…]
// Sortie : test-results/US-182/<horodatage>/ (resultats.json, carte-<phase>.png, image-a|b|c.png, ecart-image.png).
process.env.MESURE_VSYNC ??= '1';
const { mkdirSync, writeFileSync } = await import('node:fs');
const { resolve } = await import('node:path');
const { serve, open, gamePage, waitLoaded, ROOT, CONTEXT } = await import('./mesure-commun.mjs');
const { startFlight } = await import('./captures.mjs');
const { THRESHOLDS } = await import('../js/AnomalyThresholds.js');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const AIRCRAFT = option('avion', 'f15'), MAP = option('carte', 'provence'), PRESET = option('preset', 'ultra');
const RES = Number(option('resolution', '1.1'));
// --fps : limite d'images du joueur (réglage « Images par seconde » ; 0 : fréquence de l'écran, comme Ultra)
const FPS = Number(option('fps', '0'));
const [W, H] = option('ecran', '1920x1080').split('x').map(Number);
const START = { x: Number(option('x', '-1357')), y: Number(option('y', '472')), z: Number(option('z', '490')) };
const KT = 0.514444;
const SPEED = Number(option('vitesse', '313')) * KT;
const CAPS = option('caps', '0,90,180,270').split(',').map(Number);
const SECONDS = Number(option('secondes', '20'));
const PHASES = option('phases', 'sans-hud,sonde-dense,immobile,sans-taa,regime-test').split(',').filter(Boolean);
// --images=cap,soleil : trois images consécutives enregistrées à la fin de ces phases (cap : au cap retenu ; 0 : aucune)
const IMAGE_PHASES = option('images', 'cap').split(',');
// Manœuvres (phases en plus, au cap retenu) : roulis continu, virage serré tenu, tangage qui oscille ; « <manœuvre>+dense » :
// la même avec la sonde dense
const MOTIONS = {
    'roulis-30': { roll: 30 }, 'roulis-90': { roll: 90 }, 'roulis-180': { roll: 180 },
    'virage-60': { bank: 60, yaw: 6 }, 'tangage-15': { pitchAmp: 15, pitchPeriod: 4 },
    // (face au soleil : cap vers lui, nez levé à son élévation moins sunBelow degrés : soleil dans le haut de la verrière)
    soleil: { sun: true, sunBelow: 12 }, 'soleil-palier': { sun: true, level: true },
};
// --dpr : densité de l'écran (le rapport de pixels du jeu ne la dépasse pas)
Object.assign(CONTEXT, { viewport: { width: W, height: H }, deviceScaleFactor: Number(option('dpr', '1.25')) });
const OUT = resolve(ROOT, 'test-results/US-182', new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(OUT, { recursive: true });

const server = await serve(ROOT);
const browser = await open();
const results = { quand: new Date().toISOString(), avion: AIRCRAFT, carte: MAP, preset: PRESET, resolution: RES, fps: FPS, ecran: [W, H], depart: START, vitesseKt: SPEED / KT, seuils: THRESHOLDS.flicker, phases: [] };
try {
    const page = await gamePage(browser.context);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Trois images consécutives de l'écran (après la passe finale), prises dans la même tâche que leur dessin
    await page.addInitScript(() => {
        const raf = window.requestAnimationFrame.bind(window);
        const grab = window.__grab = { want: 0, shots: [] };
        window.requestAnimationFrame = (cb) => raf((t) => {
            const before = window.esmeDebug?.renderer?.info.render.frame ?? -1;
            cb(t);
            if (!grab.want || (window.esmeDebug?.renderer?.info.render.frame ?? -1) === before) return;
            const view = document.getElementById('ecran');
            const c = Object.assign(document.createElement('canvas'), { width: view.width, height: view.height });
            c.getContext('2d').drawImage(view, 0, 0);
            grab.shots.push(c);
            grab.want--;
        });
    });
    await startFlight(page, server, MAP, PRESET, { resolution: RES, ...(FPS ? { fps: FPS } : {}) }, false, 35, AIRCRAFT);
    await page.evaluate(() => window.esmeDebug.setWeather('jour'));
    // Enregistreur : chaque image relue par la sonde, même calcul que AnomalyMonitor.output
    await page.evaluate(({ fl }) => {
        const d = window.esmeDebug, probe = d.graphics.probe, original = probe.onFrame;
        const rec = window.__rec = { phase: null };
        rec.start = (name) => Object.assign(rec, {
            phase: name, t0: performance.now(), frames: 0, judged: 0, chain: [], scores: [], turns: [], window: [], alerts: 0,
            skippedTurn: 0, dark: 0, cellDiff: new Float64Array(32 * 18), cellLuma: new Float64Array(32 * 18), cellN: 0,
            index0: probe.index,
        });
        probe.onFrame = (f) => {
            original?.(f);
            if (!rec.phase) return;
            rec.frames++;
            const c = rec.chain;
            if (!f.judged || c.length && c[c.length - 1].index !== f.index - 1) c.length = 0;
            if (!f.judged) return;
            rec.judged++;
            c.push({ index: f.index, luma: Float32Array.from(f.luma), turn: f.turn });
            rec.turns.push(f.turn);
            if (c.length > 3) c.shift();
            if (c.length < 3) return;
            const [a, b, cc] = c;
            if (b.turn > fl.turn || cc.turn > fl.turn) { rec.skippedTurn++; return; }
            let mean = 0, diff = 0, n = 0;
            const cell = new Float64Array(b.luma.length);
            for (let i = 0; i < b.luma.length; i++) {
                const x = b.luma[i], y = a.luma[i], z = cc.luma[i];
                if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
                mean += x;
                cell[i] = Math.abs(2 * x - y - z) / 2;
                diff += cell[i];
                n++;
            }
            if (!n) return;
            mean /= n;
            diff /= n;
            if (mean < fl.minLuma) { rec.dark++; return; }
            const score = diff / mean;
            rec.scores.push(score);
            for (let i = 0; i < cell.length; i++) { rec.cellDiff[i] += cell[i]; rec.cellLuma[i] += b.luma[i]; }
            rec.cellN++;
            rec.window.push(score > fl.score);
            if (rec.window.length > fl.frames) rec.window.shift();
            if (rec.window.length >= fl.frames && rec.window.filter(Boolean).length > fl.share * fl.frames) {
                rec.alerts++;
                rec.window.length = 0;
            }
        };
        rec.stop = () => {
            const s = [...rec.scores].sort((p, q) => p - q), q = (k) => s.length ? s[Math.min(s.length - 1, Math.floor(k * s.length))] : null;
            const turns = [...rec.turns].sort((p, q2) => p - q2);
            const seconds = (performance.now() - rec.t0) / 1000;
            const out = {
                phase: rec.phase, secondes: Math.round(seconds * 10) / 10, ifs: Math.round((probe.index - rec.index0) / seconds),
                imagesRelues: rec.frames, jugees: rec.judged, ecartsCalcules: s.length, horsRotation: rec.skippedTurn, tropSombres: rec.dark,
                ecartMedian: q(0.5), ecart90: q(0.9), ecartMax: s[s.length - 1] ?? null,
                partAuDessus: s.length ? s.filter((v) => v > fl.score).length / s.length : null, alertes: rec.alerts,
                mouvementMedian: turns[Math.floor(turns.length / 2)] ?? null,
                carte: Array.from(rec.cellDiff, (v, i) => (rec.cellN ? { diff: v / rec.cellN, luma: rec.cellLuma[i] / rec.cellN } : null)),
                pixelRatio: d.renderer.getPixelRatio(), image: [d.renderer.domElement.width, d.renderer.domElement.height],
            };
            rec.phase = null;
            return out;
        };
        // Vol tenu : palier rectiligne depuis le point de départ, cap (°) et vitesse (m/s) donnés
        // (manœuvre : roll, roulis continu (°/s) ; bank, inclinaison tenue (°) et yaw, taux de virage (°/s) ; pitchAmp,
        // pitchPeriod : tangage qui oscille (°, s))
        window.__fly = ({ x, y, z, heading, speed, roll = 0, bank = 0, yaw = 0, pitchAmp = 0, pitchPeriod = 4, sun = false, sunBelow = 12, level = false }) => {
            let pitch = 0;
            if (sun) {
                const s = d.graphics.sunDirection;
                heading = Math.atan2(s.x, -s.z) * 180 / Math.PI;
                pitch = level ? 0 : Math.max(0, Math.asin(s.y) * 180 / Math.PI - sunBelow);
            }
            const controls = d.controls, after = controls.__us182After ??= controls.afterTick;
            const R = Math.PI / 180;
            const st = { x, z, t: 0, h: heading * R };
            const put = (m) => {
                const fx = Math.sin(st.h), fz = -Math.cos(st.h);
                m.object.position.set(st.x, y, st.z);
                m.object.rotation.set((pitch + pitchAmp * Math.sin(2 * Math.PI * st.t / pitchPeriod)) * R, -st.h, (bank + roll * st.t) * R, 'YXZ');
                m.velocity.set(fx * speed, 0, fz * speed);
                m._angularVelocity?.set(0, 0, 0);
                m.onGround = false;
            };
            put(controls.model);
            controls.afterTick = (dt) => {
                after?.(dt);
                st.t += dt;
                st.h += yaw * R * dt;
                st.x += Math.sin(st.h) * speed * dt;
                st.z += -Math.cos(st.h) * speed * dt;
                put(controls.model);
            };
            d.graphics.resetTemporal();
            return { sol: d.terrain.heightAt(x, z), cap: Math.round(heading), tangage: Math.round(pitch), soleil: Math.round(Math.asin(d.graphics.sunDirection.y) * 180 / Math.PI) };
        };
        // Variantes (appliquer, défaire)
        const hud = d.jetCockpit?.hud?.mesh;
        const fragment = probe.material.fragmentShader;
        const render = d.graphics.render;
        function repeatVariant(ms, fire) {
            let timer = null;
            return [() => { fire(); timer = setInterval(fire, ms); }, () => clearInterval(timer)];
        }
        function shakeVariant(shake) {
            return [() => {
                d.graphics.render = function (...a) {
                    const cam = d.camera, amount = shake * 0.3, t = performance.now() / 1000;
                    const o = [amount * 0.5 * (Math.sin(t * 31) + Math.sin(t * 17.3 + 1.1)) * 0.5, amount * 0.5 * (Math.sin(t * 37.7 + 2.3) + Math.sin(t * 13.1)) * 0.5,
                        amount * 0.5 * (Math.sin(t * 23.9 + 4.2) + Math.sin(t * 19.7 + 0.7)) * 0.5];
                    cam.position.x += o[0]; cam.position.y += o[1]; cam.position.z += o[2];
                    try { return render.apply(this, a); } finally { cam.position.x -= o[0]; cam.position.y -= o[1]; cam.position.z -= o[2]; }
                };
            }, () => { d.graphics.render = render; }];
        }
        window.__variant = {
            'sans-hud': [() => hud && Object.defineProperty(hud, 'visible', { get: () => false, set: () => {}, configurable: true }),
                () => { if (hud) { delete hud.visible; hud.visible = true; } }],
            'sonde-dense': [() => {
                probe.material.fragmentShader = fragment.replace('y < 4;', 'y < 16;').replace('x < 4;', 'x < 16;').replace('+ 0.5) / 4.0)', '+ 0.5) / 16.0)');
                if (probe.material.fragmentShader === fragment) throw new Error('sonde-dense : shader de la sonde changé, variante à revoir');
                probe.material.needsUpdate = true;
            }, () => { probe.material.fragmentShader = fragment; probe.material.needsUpdate = true; }],
            'sans-taa': [() => d.graphics.setTemporalAA(false), () => d.graphics.setTemporalAA(true)],
            // Secousses de la caméra tenues (js/sim/Camera.js, même formule, cabine : S.shake × 0,3 ; coup reçu : 0,3,
            // explosion à moins de 400 m : jusqu'à 0,8, amorties en exp(-4 t) dans le jeu, tenues ici) : position seule,
            // l'axe de visée ne tourne pas, la porte de mouvement de la sonde (rotation, défilement du sol) ne la voit pas
            'secousse-03': shakeVariant(0.3), 'secousse-08': shakeVariant(0.8),
            // Canon tenu (touche du canon, js/Weapons.js : traçants devant l'avion, ~100 coups/s, éclair de bouche tiré au
            // hasard à chaque image) ; surchauffe après ~4 s : rafales coupées par le refroidissement, comme en jeu
            canon: [() => { d.weapons.gunKey = true; }, () => { d.weapons.gunKey = false; }],
            // Événements du jeu, par le vrai chemin (js/sim/Combat.js) : explosion de missile air-air à 60 m devant (boule de
            // feu, secousse 0,8 × (1 - 60 / 400) = 0,68 amortie, sans dégâts : kind 'aa') toutes les 2 s ; coup reçu (écran
            // rouge, secousse 0,3 amortie, bruit) toutes les secondes
            'explosion-60': repeatVariant(2000, () => {
                const cam = d.camera, p = cam.getWorldPosition(cam.position.clone()), dir = cam.getWorldDirection(cam.position.clone());
                d.weapons.dispatchEvent(new CustomEvent('explosion', { detail: { position: p.addScaledVector(dir, 60), kind: 'aa', own: true } }));
            }),
            'coup-recu': repeatVariant(1000, () => d.damage.dispatchEvent(new CustomEvent('hit'))),
        };
    }, { fl: THRESHOLDS.flicker });
    // Une phase : point du rapport, vue cabine, variante appliquée puis défaite
    async function phase(name, { heading, speed, y = START.y, variant = null, motion = {} }) {
        const info = await page.evaluate((p) => window.__fly(p), { x: START.x, y, z: START.z, heading, speed, ...motion });
        if (await page.evaluate(() => window.esmeDebug.chaseView())) await page.evaluate(() => window.esmeDebug.toggleView());
        if (variant) await page.evaluate((v) => window.__variant[v][0](), variant);
        await page.waitForTimeout(3000);   // (historiques temporels refaits, relief du lieu construit)
        await page.evaluate((n) => window.__rec.start(n), name);
        await page.waitForTimeout(SECONDS * 1000);
        const r = await page.evaluate(() => window.__rec.stop());
        if (IMAGE_PHASES.includes(name)) await grab(name);
        if (variant) await page.evaluate((v) => window.__variant[v][1](), variant);
        Object.assign(r, { cap: info.cap, tangage: info.tangage, elevationSoleil: info.soleil, vitesseKt: Math.round(speed / KT), hauteurSol: Math.round(y - info.sol) });
        results.phases.push(r);
        const f = (v) => (v === null ? '-' : v.toFixed(3));
        // (luminance linéaire : moyenne de l'image et case la plus claire, en moyenne sur la phase)
        const cells = r.carte.filter(Boolean);
        r.lumaMoyenne = cells.reduce((s, v) => s + v.luma, 0) / Math.max(1, cells.length);
        r.lumaMaxCase = cells.reduce((m, v) => Math.max(m, v.luma), 0);
        console.log(`${name.padEnd(12)} cap ${String(r.cap).padStart(4)} tangage ${String(r.tangage).padStart(3)} ${String(r.vitesseKt).padStart(3)} kt ${String(r.hauteurSol).padStart(5)} m/sol : `
            + `${r.ifs} i/s, mouvement ${f(r.mouvementMedian)}°/image, luminance ${f(r.lumaMoyenne)} (case max ${f(r.lumaMaxCase)}), écart médian ${f(r.ecartMedian)}, 90e ${f(r.ecart90)}, `
            + `max ${f(r.ecartMax)}, au-dessus ${(100 * (r.partAuDessus ?? 0)).toFixed(0)} %, alertes ${r.alertes} (${r.ecartsCalcules} écarts, ${r.horsRotation} hors rotation)`);
        return r;
    }
    await waitLoaded(page);
    let best = null;
    for (const cap of CAPS) {
        const r = await phase(`cap-${cap}`, { heading: cap, speed: SPEED });
        if (!best || (r.ecartMedian ?? 0) > (best.ecartMedian ?? 0)) best = r;
    }
    const H0 = best.cap;
    if (IMAGE_PHASES.includes('cap')) {
        await page.evaluate((p) => window.__fly(p), { ...START, heading: H0, speed: SPEED });
        await page.waitForTimeout(3000);
        await grab(`cap-${H0}`);
    }
    for (const p of PHASES) {
        if (p === 'immobile') await phase(p, { heading: H0, speed: 0 });
        else if (MOTIONS[p]) await phase(p, { heading: H0, speed: SPEED, motion: MOTIONS[p] });
        else if (p.endsWith('+dense') && MOTIONS[p.slice(0, -6)]) await phase(p, { heading: H0, speed: SPEED, motion: MOTIONS[p.slice(0, -6)], variant: 'sonde-dense' });
        else if (p === 'regime-test') await phase(p, { heading: H0, speed: 100 * KT, y: 6500 * 0.3048 });
        else await phase(p, { heading: H0, speed: SPEED, variant: p });
    }
    // Trois images consécutives de l'écran (après la passe finale) et leur écart (|2b - a - c| / 2, niveaux de 8 bits, × 4)
    async function grab(name) {
        const shots = await page.evaluate(async () => {
            const g = window.__grab;
            g.shots = [];
            g.want = 3;
            while (g.want) await new Promise((r) => setTimeout(r, 20));
            const [a, b, c] = g.shots;
            const w = a.width, h = a.height;
            const da = a.getContext('2d').getImageData(0, 0, w, h).data, db = b.getContext('2d').getImageData(0, 0, w, h).data, dc = c.getContext('2d').getImageData(0, 0, w, h).data;
            const e = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = e.getContext('2d'), img = ctx.createImageData(w, h);
            let sum = 0;
            for (let i = 0; i < w * h; i++) {
                const L = (d) => 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
                const v = Math.abs(2 * L(db) - L(da) - L(dc)) / 2;
                sum += v;
                const k = Math.min(255, v * 4);
                img.data.set([k, k, k, 255], i * 4);
            }
            ctx.putImageData(img, 0, 0);
            return { a: a.toDataURL('image/png'), b: b.toDataURL('image/png'), c: c.toDataURL('image/png'), ecart: e.toDataURL('image/png'), ecartMoyen: sum / (w * h) };
        });
        for (const k of ['a', 'b', 'c']) writeFileSync(resolve(OUT, `${name}-image-${k}.png`), Buffer.from(shots[k].split(',')[1], 'base64'));
        writeFileSync(resolve(OUT, `${name}-ecart-image.png`), Buffer.from(shots.ecart.split(',')[1], 'base64'));
        (results.images ??= {})[name] = { ecartMoyenNiveaux: Math.round(shots.ecartMoyen * 100) / 100 };
        console.log(`images consécutives (${name}) : écart moyen ${shots.ecartMoyen.toFixed(2)} niveaux sur 255 (${name}-ecart-image.png : × 4)`);
    }
    // Cartes 32 × 18 : écart moyen par case rapporté à la luminance moyenne de l'image (blanc : 0,5 et plus)
    for (const r of results.phases) {
        const png = await page.evaluate((carte) => {
            const c = Object.assign(document.createElement('canvas'), { width: 32 * 20, height: 18 * 20 }), ctx = c.getContext('2d');
            const mean = carte.reduce((s, v) => s + (v?.luma ?? 0), 0) / carte.length || 1;
            carte.forEach((v, i) => {
                const k = Math.min(255, Math.round(255 * (v?.diff ?? 0) / mean / 0.5));
                ctx.fillStyle = `rgb(${k},${k},${Math.round(k * 0.6)})`;
                // (vignette : ligne 0 en bas de l'image)
                ctx.fillRect((i % 32) * 20, (17 - Math.floor(i / 32)) * 20, 20, 20);
            });
            return c.toDataURL('image/png');
        }, r.carte);
        writeFileSync(resolve(OUT, `carte-${r.phase}.png`), Buffer.from(png.split(',')[1], 'base64'));
    }
    results.moniteur = await page.evaluate(() => window.esmeDebug.anomalies.entries.filter((e) => e.type === 'scintillement').map((e) => ({ fois: e.fois, valeurs: e.valeurs })));
    results.erreurs = errors;
    console.log(`moniteur du jeu : ${JSON.stringify(results.moniteur)}`);
    if (errors.length) console.log(`erreurs de la page : ${errors.slice(0, 5).join(' | ')}`);
} finally {
    writeFileSync(resolve(OUT, 'resultats.json'), JSON.stringify(results, null, 1));
    console.log(`Sortie : ${OUT}`);
    await browser.close();
    server.close();
}
