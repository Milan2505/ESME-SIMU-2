// Enquête US-182 (rapport n° 9) : le détecteur de scintillement du diagnostic en temps réel (OutputProbe.js ->
// AnomalyMonitor.output, seuil AnomalyThresholds.flicker) pendant une vraie partie de F-15, avec le pilote de mesure commun
// (tests/helpers/vol-realiste.js : plein gaz, postcombustion, virages serrés, tonneaux, boucles, passages bas ; demande de
// Milan du 22/12/2026 : « le F-15 ne doit pas rester en ligne droite »). Complète tools/scintillement-sonde.mjs (palier
// rectiligne et manœuvres posées, 21/12/2026), gardé pour comparaison.
//
// Vraie carte graphique (mesure-commun.mjs : verrou GPU, ANGLE / Direct3D 11, réseau coupé), synchronisation verticale
// gardée (MESURE_VSYNC=1 : cadence de l'écran du poste, comme chez le joueur), préréglage imposé (Ultra par défaut, réglage
// automatique coupé : la qualité ne bouge pas pendant la mesure), vue cabine, jour, temps réel (×1 : la cadence compte).
// Partie lancée par les vrais boutons (ouvrirPartieF15), départ en piste à LFMA, décollage par le pilote. Joueur ordinaire,
// hors mode test (?test=1 impose le préréglage Bas, 30 i/s, et retire les arbres du décor : premier essai du 22/12/2026,
// sans valeur pour le rapport n° 9) : window.__sim.setInput et setThrottle marchent hors mode test.
//
// Relevé, pour chaque image relue par la vraie sonde : le même calcul que le moniteur (écart d'une image à la moyenne de ses
// deux voisines, relatif à la luminance moyenne ; images consécutives et jugées ; porte de mouvement flicker.turn), plus la
// rotation complète de la caméra entre deux images (°, y compris le roulis autour de l'axe de visée, que la porte ne voit
// pas) ; phase du pilote au moment de l'image. Alertes : celles que le moniteur aurait levées (fenêtre de 24 images
// jugées, plus de la moitié au-dessus du seuil, remise à zéro après chaque alerte) et celles du vrai moniteur du jeu
// (anomalies.report, avec le temps simulé). À chaque alerte (3 premières) : trois images consécutives de l'écran.
//   node tools/scintillement-vol-realiste.mjs [--preset=ultra] [--resolution=1.1] [--secondes=360] [--graine=1]
//        [--depart=piste|vol] [--ecran=1920x1080] [--dpr=1.25] [--taa=1|0]
// Le verrou GPU est tenu pendant tout le lancement (chargement ~1 à 2 min + vol) : garder --secondes à 420 au plus
// (règle du chantier : 10 min d'affilée au plus).
// Sortie : test-results/US-182/vol-<horodatage>/ (resultats.json, alerte-<n>-image-a|b|c.png, alerte-<n>-ecart.png,
// carte-alertes.png).
process.env.MESURE_VSYNC ??= '1';
const { mkdirSync, writeFileSync } = await import('node:fs');
const { resolve } = await import('node:path');
const { serve, open, gamePage, waitLoaded, ROOT, CONTEXT } = await import('./mesure-commun.mjs');
const { THRESHOLDS } = await import('../js/AnomalyThresholds.js');
const { PRESETS } = await import('../js/Settings.js');
const { ouvrirPartieF15, volRealiste, texteResume } = await import('../tests/helpers/vol-realiste.js');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const PRESET = option('preset', 'ultra');
const RES = Number(option('resolution', '1.1'));
const SECONDS = Number(option('secondes', '360'));
const SEED = Number(option('graine', '1'));
const DEPART = option('depart', 'piste');
const TAA = option('taa', '1') !== '0';
const [W, H] = option('ecran', '1920x1080').split('x').map(Number);
if (!PRESETS[PRESET]) throw new Error(`préréglage inconnu : ${PRESET}`);
Object.assign(CONTEXT, { viewport: { width: W, height: H }, deviceScaleFactor: Number(option('dpr', '1.25')) });
const OUT = resolve(ROOT, 'test-results/US-182', `vol-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(OUT, { recursive: true });

const server = await serve(ROOT);
CONTEXT.baseURL = server.url;
const browser = await open();
const results = { quand: new Date().toISOString(), preset: PRESET, resolution: RES, taa: TAA, ecran: [W, H], graine: SEED, depart: DEPART, seuils: THRESHOLDS.flicker };
try {
    const page = await gamePage(browser.context);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Réglages du joueur (préréglage imposé, réglage automatique coupé)
    const values = { ...PRESETS[PRESET], resolution: RES };
    delete values.label;
    await page.addInitScript(({ values, preset }) => {
        try {
            localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 5, preset, auto: false, values }));
        } catch { /* stockage indisponible */ }
    }, { values, preset: PRESET });
    // Trois images consécutives de l'écran (après la passe finale), prises dans la même tâche que leur dessin
    await page.addInitScript(() => {
        const raf = window.requestAnimationFrame.bind(window);
        const grab = window.__grab = { want: 0, shots: [], sets: [] };
        window.requestAnimationFrame = (cb) => raf((t) => {
            const before = window.esmeDebug?.renderer?.info.render.frame ?? -1;
            cb(t);
            if (!grab.want || (window.esmeDebug?.renderer?.info.render.frame ?? -1) === before) return;
            const view = document.getElementById('ecran');
            const c = Object.assign(document.createElement('canvas'), { width: view.width, height: view.height });
            c.getContext('2d').drawImage(view, 0, 0);
            grab.shots.push(c);
            if (--grab.want === 0) { grab.sets.push({ t: window.__sim?.simTime ?? null, shots: grab.shots }); grab.shots = []; }
        });
    });
    await ouvrirPartieF15(page, { carte: 'provence', depart: DEPART, test: false });
    await waitLoaded(page);
    await page.evaluate((taa) => {
        const d = window.esmeDebug;
        d.setWeather('jour');
        if (d.chaseView()) d.toggleView();
        if (!taa) d.graphics.setTemporalAA(false);
    }, TAA);
    // Enregistreur : chaque image relue par la sonde, même calcul que AnomalyMonitor.output
    await page.evaluate(({ fl }) => {
        const d = window.esmeDebug, sim = window.__sim, probe = d.graphics.probe, original = probe.onFrame;
        // Rotation complète de la caméra d'une image à l'autre (°) : angle de R_avant^T R_après (axe de visée et roulis)
        const rotations = new Map();
        const turn0 = probe._turn.bind(probe);
        probe._turn = () => {
            const m = probe.camera?.matrixWorld.elements, p = probe._lastCamera.elements;
            if (m && probe._hasCamera) {
                const n = (e, i) => Math.hypot(e[i], e[i + 1], e[i + 2]) || 1;
                let tr = 0;
                for (const i of [0, 4, 8]) tr += (m[i] * p[i] + m[i + 1] * p[i + 1] + m[i + 2] * p[i + 2]) / (n(m, i) * n(p, i));
                rotations.set(probe.index, Math.acos(Math.min(1, Math.max(-1, (tr - 1) / 2))) * 180 / Math.PI);
            }
            return turn0();
        };
        const phaseNow = () => window.__volRealiste?.pilote.phase ?? null;
        const rec = window.__rec = {
            frames: [], chain: [], window: [], alerts: [], start: performance.now(), index0: probe.index,
            cellAlert: new Float64Array(32 * 18), cellAll: new Float64Array(32 * 18), nAlert: 0, nAll: 0, lumaAll: new Float64Array(32 * 18),
            monitor: [], window2: [], alerts2: [], horsPorteComplete: 0,
        };
        // Vrai moniteur : chaque alerte de scintillement, avec le temps simulé et la phase du pilote
        const report0 = d.anomalies.report.bind(d.anomalies);
        d.anomalies.report = (type, valeurs, ...rest) => {
            if (type === 'scintillement') rec.monitor.push({ t: sim.simTime, phase: phaseNow(), valeurs });
            return report0(type, valeurs, ...rest);
        };
        probe.onFrame = (f) => {
            original?.(f);
            const rot = rotations.get(f.index) ?? null;
            rotations.delete(f.index);
            const c = rec.chain;
            if (!f.judged || c.length && c[c.length - 1].index !== f.index - 1) c.length = 0;
            if (!f.judged) { rec.frames.push([sim.simTime, -1, f.turn, rot]); return; }
            c.push({ index: f.index, luma: Float32Array.from(f.luma), turn: f.turn, rot });
            if (c.length > 3) c.shift();
            if (c.length < 3) return;
            const [a, b, cc] = c;
            if (b.turn > fl.turn || cc.turn > fl.turn) { rec.frames.push([sim.simTime, -2, b.turn, b.rot]); return; }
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
            if (mean < fl.minLuma) { rec.frames.push([sim.simTime, -3, b.turn, b.rot]); return; }
            const score = diff / mean;
            rec.frames.push([sim.simTime, score, b.turn, b.rot, mean]);
            for (let i = 0; i < cell.length; i++) { rec.cellAll[i] += cell[i] / mean; rec.lumaAll[i] += b.luma[i]; }
            rec.nAll++;
            if (score > fl.score) { for (let i = 0; i < cell.length; i++) rec.cellAlert[i] += cell[i] / mean; rec.nAlert++; }
            rec.window.push(score > fl.score);
            if (rec.window.length > fl.frames) rec.window.shift();
            if (rec.window.length >= fl.frames && rec.window.filter(Boolean).length > fl.share * fl.frames) {
                rec.alerts.push({ t: sim.simTime, phase: phaseNow(), ecart: score, x: sim.state?.position?.x ?? null });
                rec.window.length = 0;
                if (rec.alerts.length <= 3) window.__grab.want = 3;
            }
            // Contre-épreuve : même fenêtre, mais la porte de mouvement prend la rotation complète de la caméra (roulis autour
            // de l'axe de visée compris) : images b et c tournant de plus de flicker.turn pas jugées, chaîne coupée comme dans
            // le moniteur. (Piste de l'enquête ; depuis la correction d'US-182, la porte du jeu, OutputProbe._turn, prend
            // elle aussi la rotation complète, avec le défilement du sol en plus : contre-épreuve et jeu concordent)
            const w2 = rec.window2;
            if ((b.rot ?? 0) > fl.turn || (cc.rot ?? 0) > fl.turn) { rec.horsPorteComplete++; return; }
            w2.push(score > fl.score);
            if (w2.length > fl.frames) w2.shift();
            if (w2.length >= fl.frames && w2.filter(Boolean).length > fl.share * fl.frames) {
                rec.alerts2.push({ t: sim.simTime, phase: phaseNow(), ecart: score });
                w2.length = 0;
            }
        };
    }, { fl: THRESHOLDS.flicker });

    const t0 = await page.evaluate(() => window.__sim.simTime);
    const vol = await volRealiste(page, { duree: SECONDS, vitesseTemps: 1, graine: SEED, log: (texte) => console.log(texte) });
    const rec = await page.evaluate(() => {
        const r = window.__rec, d = window.esmeDebug;
        return { frames: r.frames, alerts: r.alerts, alerts2: r.alerts2, horsPorteComplete: r.horsPorteComplete, monitor: r.monitor, secondes: (performance.now() - r.start) / 1000, images: d.graphics.probe.index - r.index0,
            cellAlert: Array.from(r.cellAlert, (v) => (r.nAlert ? v / r.nAlert : 0)), cellAll: Array.from(r.cellAll, (v) => v / Math.max(1, r.nAll)),
            nAlert: r.nAlert, nAll: r.nAll, pixelRatio: d.renderer.getPixelRatio(), image: [d.renderer.domElement.width, d.renderer.domElement.height],
            entrees: d.anomalies.entries.filter((e) => e.type === 'scintillement').map((e) => ({ fois: e.fois, valeurs: e.valeurs })) };
    });
    // Phase du pilote de chaque image (temps simulé)
    const phaseAt = (t) => {
        const rel = t - t0;
        const p = vol.phases.find((q) => rel >= q.debut && rel < (q.fin ?? Infinity));
        return p?.nom ?? 'hors-vol';
    };
    const q = (s, k) => (s.length ? s[Math.min(s.length - 1, Math.floor(k * s.length))] : null);
    const stats = (frames) => {
        const scored = frames.filter((f) => f[1] >= 0), s = scored.map((f) => f[1]).sort((a, b) => a - b);
        const rots = frames.map((f) => f[3]).filter((v) => v !== null).sort((a, b) => a - b);
        return {
            images: frames.length, ecarts: s.length, horsPorte: frames.filter((f) => f[1] === -2).length, nonJugees: frames.filter((f) => f[1] === -1).length,
            ecartMedian: q(s, 0.5), ecart90: q(s, 0.9), ecart99: q(s, 0.99), ecartMax: s[s.length - 1] ?? null,
            partAuDessus: s.length ? s.filter((v) => v > THRESHOLDS.flicker.score).length / s.length : null,
            rotationMediane: q(rots, 0.5), rotation90: q(rots, 0.9), rotationMax: rots[rots.length - 1] ?? null,
            // (rotation complète et porte de mouvement : images jugées dont la caméra tourne de plus de 0,6° sans que la porte le voie)
            rotationSousPorte: scored.filter((f) => f[3] !== null && f[3] > THRESHOLDS.flicker.turn).length,
        };
    };
    const byPhase = {};
    for (const f of rec.frames) (byPhase[phaseAt(f[0])] ??= []).push(f);
    results.vol = { resume: vol.resume, texte: texteResume(vol.resume), phases: vol.phases };
    results.cadence = { secondes: Math.round(rec.secondes), images: rec.images, ifs: Math.round(rec.images / rec.secondes) };
    results.tout = stats(rec.frames);
    results.parPhase = Object.fromEntries(Object.entries(byPhase).map(([k, v]) => [k, stats(v)]));
    results.alertesCalculees = rec.alerts.map((a) => ({ ...a, tVol: Math.round((a.t - t0) * 10) / 10, phase: a.phase ?? phaseAt(a.t), ecart: Math.round(a.ecart * 1000) / 1000 }));
    results.moniteur = rec.monitor.map((m) => ({ ...m, tVol: Math.round((m.t - t0) * 10) / 10 }));
    results.entrees = rec.entrees;
    // Images au-dessus du seuil : où (phase, rotation, porte)
    const above = rec.frames.filter((f) => f[1] > THRESHOLDS.flicker.score);
    results.porteComplete = { alertes: rec.alerts2.map((a) => ({ ...a, tVol: Math.round((a.t - t0) * 10) / 10, ecart: Math.round(a.ecart * 1000) / 1000 })),
        imagesEcartees: rec.horsPorteComplete };
    results.auDessus = {
        nombre: above.length,
        // (part des images au-dessus du seuil dont la caméra tourne de plus de flicker.turn, roulis compris)
        partRotationAuDela: above.length ? above.filter((f) => (f[3] ?? 0) > THRESHOLDS.flicker.turn).length / above.length : null,
        toutes: above.map((f) => [Math.round((f[0] - t0) * 100) / 100, phaseAt(f[0]), Math.round(f[1] * 1000) / 1000, Math.round(f[2] * 100) / 100, f[3] === null ? null : Math.round(f[3] * 100) / 100]),
        parPhase: Object.fromEntries(Object.entries(byPhase).map(([k, v]) => [k, v.filter((f) => f[1] > THRESHOLDS.flicker.score).length])),
        rotationMediane: q(above.map((f) => f[3] ?? 0).sort((a, b) => a - b), 0.5),
        porteMediane: q(above.map((f) => f[2]).sort((a, b) => a - b), 0.5),
        // (10 plus forts, temps du vol)
        plusForts: [...above].sort((a, b) => b[1] - a[1]).slice(0, 10).map((f) => ({ tVol: Math.round((f[0] - t0) * 10) / 10, phase: phaseAt(f[0]), ecart: Math.round(f[1] * 1000) / 1000,
            porte: Math.round(f[2] * 100) / 100, rotation: f[3] === null ? null : Math.round(f[3] * 100) / 100 })),
    };
    // Série par seconde de vol (écart médian et maxi, part au-dessus, rotation médiane), pour la note
    const perSecond = new Map();
    for (const f of rec.frames) {
        if (f[1] < 0) continue;
        const k = Math.floor(f[0] - t0);
        const e = perSecond.get(k) ?? perSecond.set(k, { s: [], r: [] }).get(k);
        e.s.push(f[1]);
        if (f[3] !== null) e.r.push(f[3]);
    }
    results.parSeconde = [...perSecond].map(([k, e]) => {
        e.s.sort((a, b) => a - b); e.r.sort((a, b) => a - b);
        return [k, phaseAt(t0 + k + 0.5), Math.round(q(e.s, 0.5) * 1000) / 1000, Math.round(e.s[e.s.length - 1] * 1000) / 1000,
            Math.round(100 * e.s.filter((v) => v > THRESHOLDS.flicker.score).length / e.s.length), Math.round((q(e.r, 0.5) ?? 0) * 100) / 100];
    });
    results.reglages = await page.evaluate(() => ({ ...window.esmeDebug.settings.values }));
    results.pixelRatio = rec.pixelRatio;
    results.image = rec.image;
    results.erreurs = errors;
    const f3 = (v) => (v === null ? '-' : v.toFixed(3));
    console.log(`vol : ${results.vol.texte}`);
    console.log(`réglages : ${JSON.stringify(results.reglages)}`);
    console.log(`cadence : ${results.cadence.ifs} i/s (${rec.images} images relues en ${results.cadence.secondes} s), rapport de pixels ${rec.pixelRatio}, image ${rec.image.join(' × ')}`);
    for (const [k, s] of [['TOUT', results.tout], ...Object.entries(results.parPhase)]) {
        console.log(`${k.padEnd(13)} ${String(s.ecarts).padStart(6)} écarts (${s.horsPorte} hors porte) : médian ${f3(s.ecartMedian)}, 90e ${f3(s.ecart90)}, 99e ${f3(s.ecart99)}, max ${f3(s.ecartMax)}, `
            + `au-dessus ${(100 * (s.partAuDessus ?? 0)).toFixed(1)} % ; rotation médiane ${f3(s.rotationMediane)}°, 90e ${f3(s.rotation90)}°, max ${f3(s.rotationMax)}° ; jugées malgré rotation > porte : ${s.rotationSousPorte}`);
    }
    console.log(`alertes calculées : ${JSON.stringify(results.alertesCalculees)}`);
    console.log(`moniteur du jeu : ${JSON.stringify(results.moniteur)}`);
    console.log(`au-dessus du seuil : ${above.length} images, dont ${(100 * (results.auDessus.partRotationAuDela ?? 0)).toFixed(0)} % avec une rotation de la caméra au-delà de ${THRESHOLDS.flicker.turn}°`);
    console.log(`contre-épreuve, porte sur la rotation complète : ${results.porteComplete.alertes.length} alertes ${JSON.stringify(results.porteComplete.alertes)} (${rec.horsPorteComplete} images écartées en plus)`);
    console.log(`plus forts :${JSON.stringify(results.auDessus.plusForts)}`);
    if (errors.length) console.log(`erreurs de la page : ${errors.slice(0, 5).join(' | ')}`);

    // Images des alertes et leur écart (|2b - a - c| / 2, niveaux de 8 bits, × 4)
    const sets = await page.evaluate(() => window.__grab.sets.map(({ t, shots }) => {
        const [a, b, c] = shots, w = a.width, h = a.height;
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
        return { t, a: a.toDataURL('image/png'), b: b.toDataURL('image/png'), c: c.toDataURL('image/png'), ecart: e.toDataURL('image/png'), ecartMoyen: sum / (w * h) };
    }));
    results.imagesAlertes = sets.map((s, n) => {
        for (const k of ['a', 'b', 'c']) writeFileSync(resolve(OUT, `alerte-${n + 1}-image-${k}.png`), Buffer.from(s[k].split(',')[1], 'base64'));
        writeFileSync(resolve(OUT, `alerte-${n + 1}-ecart.png`), Buffer.from(s.ecart.split(',')[1], 'base64'));
        return { n: n + 1, tVol: s.t === null ? null : Math.round((s.t - t0) * 10) / 10, ecartMoyenNiveaux: Math.round(s.ecartMoyen * 100) / 100 };
    });
    // Cartes 32 × 18 de l'écart relatif moyen par case (blanc : 0,5 et plus) : images au-dessus du seuil, toutes les images
    for (const [name, carte] of [['carte-alertes', rec.cellAlert], ['carte-toutes', rec.cellAll]]) {
        const png = await page.evaluate((carte) => {
            const c = Object.assign(document.createElement('canvas'), { width: 32 * 20, height: 18 * 20 }), ctx = c.getContext('2d');
            carte.forEach((v, i) => {
                const k = Math.min(255, Math.round(255 * v / 0.5));
                ctx.fillStyle = `rgb(${k},${k},${Math.round(k * 0.6)})`;
                ctx.fillRect((i % 32) * 20, (17 - Math.floor(i / 32)) * 20, 20, 20);   // (vignette : ligne 0 en bas)
            });
            return c.toDataURL('image/png');
        }, carte);
        writeFileSync(resolve(OUT, `${name}.png`), Buffer.from(png.split(',')[1], 'base64'));
    }
    results.cartes = { alertes: rec.cellAlert.map((v) => Math.round(v * 1000) / 1000), toutes: rec.cellAll.map((v) => Math.round(v * 1000) / 1000), nAlert: rec.nAlert, nAll: rec.nAll };
} finally {
    writeFileSync(resolve(OUT, 'resultats.json'), JSON.stringify(results));
    console.log(`Sortie : ${OUT}`);
    await browser.close();
    server.close();
}
