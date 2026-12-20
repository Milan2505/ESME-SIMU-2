// US-166 : décomposition de la première image 3D du menu du joueur qui revient au profil iPad, sous Chromium (même
// parcours que tests/e2e/chargement-ipad.spec.js:255, US-149 : page chargée, menu, page rechargée, première image 3D du
// menu). Rien n'est changé dans le jeu : sondes posées avant ses scripts, comme dans le test.
// Relevé par lancement (mesures/us166/*.json, ignoré par git) :
//  - durée du rappel d'image qui dessine la première image 3D du menu (`ms`, mesure du test), avec la même sonde que le
//    test (chargementProbe) et, comme dans le test, la sonde des images (sonde-images.js) sauf variante sans-sonde ;
//  - dans cette image : Graphics.update, Graphics.render, Terrain.update, Airport.update, nuages (esmeDebug) ; appels de
//    dessin et appels WebGL (comptés seulement avec ESME_US166_COMPTE=1 : le compte lui-même coûte) ;
//  - les 20 images dessinées suivantes (régime établi du menu), l'image dessinée d'avant (s'il y en a) ;
//  - charge du processeur du poste (os.cpus, toutes les 100 ms) pendant la seconde qui précède l'image ;
//  - ESME_US166_PROFIL=1 : profil du processeur de la page (CDP Profiler, échantillon toutes les 100 µs) ; temps de
//    l'image réparti entre les fonctions appelées par drawFrame, par Graphics.render, et feuilles (ramasse-miettes,
//    (program) : travail natif hors JavaScript, appels WebGL) ; repère horaire posé par une fonction de la sonde
//    (__repereUs166) pour caler le profil sur performance.now.
// Lancement (verrou GPU pris par le globalSetup de la configuration de base) :
//   npx playwright test --config playwright.mesure-menu-ipad.config.js --repeat-each=10 --workers=1
//   ESME_US166_ETIQUETTE=charge … : étiquette du relevé (poste calme, npm test en parallèle…)
import { test } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { frameProbeInit } from '../tests/e2e/sonde-images.js';
import { iphoneInit } from '../tests/e2e/webkit-iphone.js';
import { otherBenches } from '../tests/e2e/poste-libre.js';

const OUT = join(import.meta.dirname, '..', 'mesures', 'us166');
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const IPAD = { viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA };
const PROFIL = process.env.ESME_US166_PROFIL === '1';
const COMPTE = process.env.ESME_US166_COMPTE === '1';
const ETIQUETTE = process.env.ESME_US166_ETIQUETTE ?? 'releve';
// Variantes (ESME_US166_VARIANTES, séparées par des virgules) : calme-sonde (le test tel quel), calme-sans-sonde (sans la
// sonde des images), charge-sonde, charge-sans-sonde : poste chargé pendant le lancement par la boucle de tests Node de
// tools/mesure-menu-ipad-charge.sh, lancée à côté, hors de Playwright (priorité normale, comme les tests des autres
// agents) ; elle tourne tant que le fichier CHARGE_FLAG existe
const VARIANTES = (process.env.ESME_US166_VARIANTES ?? 'calme-sonde').split(',').map((v) => v.trim()).filter(Boolean);
const CHARGE_FLAG = join(OUT, 'charge.flag');
const LOAD_MS = 240_000;

// Sonde du test (chargementProbe de tests/e2e/chargement-ipad.spec.js), plus : durées de Graphics.update / render et de
// quelques mises à jour du monde dans chaque rappel, images dessinées gardées (première du menu, suivantes, précédente)
function probe({ compte, differe }) {
    const m = window.__chargement = { firstUpdate: null, firstMenuRender: null, transmittance: [], drawn: [], cfsHors: [] };
    let current = null;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((ts) => {
        const rec = { debut: performance.now(), uploads: [], created: 0, firstUses: 0, parts: {}, draws: 0, gl: 0, menu: false };
        const previous = current;
        current = rec;
        try { return callback(ts); } finally {
            rec.fin = performance.now();
            rec.ms = Math.round((rec.fin - rec.debut) * 10) / 10;
            current = previous;
            if (rec.parts['Graphics.render'] !== undefined) {
                for (const k of Object.keys(rec.parts)) rec.parts[k] = Math.round(rec.parts[k] * 10) / 10;
                m.drawn.push(rec);
                if (m.drawn.length > 400) m.drawn.splice(0, 100);
            }
        }
    });
    const shown = (id) => { const el = document.getElementById(id); return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none'); };
    const timed = (object, name, label) => {
        const native = object?.[name];
        if (typeof native !== 'function') return;
        object[name] = function (...args) {
            const t = performance.now();
            try { return native.apply(this, args); } finally {
                if (current) current.parts[label] = (current.parts[label] ?? 0) + performance.now() - t;
            }
        };
    };
    let debug;
    Object.defineProperty(window, 'esmeDebug', {
        configurable: true,
        get: () => debug,
        set(value) {
            debug = value;
            const graphics = value?.graphics;
            if (!graphics) return;
            const update = graphics.update, render = graphics.render;
            graphics.update = function (...args) {
                if (current && !m.firstUpdate) m.firstUpdate = current;
                const t = performance.now();
                try { return update.apply(this, args); } finally { if (current) current.parts['Graphics.update'] = (current.parts['Graphics.update'] ?? 0) + performance.now() - t; }
            };
            graphics.render = function (...args) {
                if (current && !m.firstMenuRender && shown('menu-principal') && !shown('chargement')) { m.firstMenuRender = current; current.menu = true; }
                const t = performance.now();
                try { return render.apply(this, args); } finally { if (current) current.parts['Graphics.render'] = (current.parts['Graphics.render'] ?? 0) + performance.now() - t; }
            };
            // (variante -differe, expérience du banc seulement : vérification de la cible de la scène (checkFramebufferStatus) faite
            // hors de l'image, par une minuterie ; m.differe : sa durée)
            if (differe && typeof graphics._checkSceneTarget === 'function') {
                const check = graphics._checkSceneTarget;
                m.differe = [];
                graphics._checkSceneTarget = function () {
                    setTimeout(() => { const t = performance.now(); check.call(this); m.differe.push(Math.round((performance.now() - t) * 10) / 10); }, 0);
                };
            }
            timed(value.terrain, 'update', 'Terrain.update');
            timed(value.airport, 'update', 'Airport.update');
            timed(value.clouds, 'update', 'nuages (clouds.update)');
            timed(value.cloudLayer, 'update', 'nuages (cloudLayer.update)');
        },
    });
    for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean)) {
        for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D']) {
            const native = proto[name];
            if (typeof native !== 'function') continue;
            proto[name] = function (...args) {
                const source = args.at(-1);
                if (current && source && typeof source === 'object') current.uploads.push(`${name} ${source.constructor?.name ?? 'objet'} ${source.width ?? ''}×${source.height ?? ''}`);
                return native.apply(this, args);
            };
        }
        const createProgram = proto.createProgram;
        proto.createProgram = function (...args) {
            if (current) current.created++;
            return createProgram.apply(this, args);
        };
        const infoLog = proto.getProgramInfoLog;
        proto.getProgramInfoLog = function (program) {
            if (current) current.firstUses++;
            return infoLog.call(this, program);
        };
        // (appels rares, chronométrés : attente du fil de la carte graphique, géométries envoyées)
        for (const name of ['checkFramebufferStatus', 'bufferData', 'getError', 'readPixels', 'getBufferSubData', 'clientWaitSync', 'finish']) {
            const native = proto[name];
            if (typeof native !== 'function') continue;
            proto[name] = function (...args) {
                const t = performance.now();
                try { return native.apply(this, args); } finally {
                    if (current) current.parts[`gl.${name}`] = (current.parts[`gl.${name}`] ?? 0) + performance.now() - t;
                    // (checkFramebufferStatus hors image : vérification de la cible faite hors de l'image par le jeu, US-166)
                    else if (name === 'checkFramebufferStatus') m.cfsHors.push({ at: t, ms: Math.round((performance.now() - t) * 10) / 10 });
                }
            };
        }
        if (compte) {
            for (const name of Object.getOwnPropertyNames(proto)) {
                const d = Object.getOwnPropertyDescriptor(proto, name);
                if (typeof d.value !== 'function' || name === 'constructor') continue;
                const native = proto[name];
                const draw = /^draw/.test(name);
                proto[name] = function (...args) {
                    if (current) { current.gl++; if (draw) current.draws++; }
                    return native.apply(this, args);
                };
            }
        }
    }
    // Repère horaire du profil : 3 ms de travail dans une fonction nommée, instant de début (performance.now)
    window.__repereUs166 = function __repereUs166() {
        const t = performance.now();
        while (performance.now() - t < 3) { /* repère */ }
        return t;
    };
}

// Charge du processeur du poste : parts occupées des cœurs entre deux relevés, toutes les 100 ms
function cpuSampler() {
    const samples = [];
    let prev = cpus();
    const timer = setInterval(() => {
        const cur = cpus();
        let busy = 0, total = 0;
        cur.forEach((c, i) => {
            const p = prev[i].times, n = c.times;
            const t = (n.user - p.user) + (n.nice - p.nice) + (n.sys - p.sys) + (n.irq - p.irq) + (n.idle - p.idle);
            total += t;
            busy += t - (n.idle - p.idle);
        });
        prev = cur;
        samples.push({ at: Date.now(), busy: total ? busy / total : 0 });
    }, 100);
    return { stop: () => clearInterval(timer), samples };
}

// Profil : temps de l'image réparti (fonctions appelées par drawFrame, par Graphics.render, feuilles)
function analyseProfile(profile, from, to, offsetUs) {
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const name = (n) => `${n.callFrame.functionName || '(anonyme)'} ${n.callFrame.url.split('/').pop().replace(/\?.*$/, '')}:${n.callFrame.lineNumber + 1}`;
    let t = profile.startTime;
    const leaves = {}, underDraw = {}, underRender = {}, roots = {};
    let n = 0, dt = 0;
    for (let i = 0; i < profile.samples.length; i++) {
        t += profile.timeDeltas[i];
        const at = (t - offsetUs) / 1000;   // ms, horloge de performance.now
        if (at < from || at > to) continue;
        const step = (profile.timeDeltas[i + 1] ?? 100) / 1000;
        n++;
        dt += step;
        const stack = [];
        for (let id = profile.samples[i]; id !== undefined; id = parent.get(id)) stack.push(byId.get(id));
        const leaf = stack[0];
        const leafName = leaf.callFrame.url ? name(leaf) : leaf.callFrame.functionName;
        leaves[leafName] = (leaves[leafName] ?? 0) + step;
        const iDraw = stack.findIndex((s) => s.callFrame.functionName === 'drawFrame');
        if (iDraw > 0) underDraw[name(stack[iDraw - 1])] = (underDraw[name(stack[iDraw - 1])] ?? 0) + step;
        else if (iDraw === 0) underDraw['drawFrame (propre)'] = (underDraw['drawFrame (propre)'] ?? 0) + step;
        else roots[stack.length > 1 ? name(stack.at(-2)) : leafName] = (roots[stack.length > 1 ? name(stack.at(-2)) : leafName] ?? 0) + step;
        const iRender = stack.findIndex((s) => s.callFrame.functionName === 'render' && /Graphics\.js/.test(s.callFrame.url));
        if (iRender > 0) underRender[name(stack[iRender - 1])] = (underRender[name(stack[iRender - 1])] ?? 0) + step;
    }
    const top = (o, k = 15) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([key, ms]) => [key, Math.round(ms * 10) / 10]);
    return { echantillons: n, ms: Math.round(dt * 10) / 10, feuilles: top(leaves, 25), sousDrawFrame: top(underDraw, 25), sousRender: top(underRender, 20), horsDrawFrame: top(roots, 10) };
}

test.use(IPAD);

for (const variante of VARIANTES) test(`US-166 : première image 3D du menu du joueur qui revient (profil iPad), ${variante}`, async ({ page, browserName }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Chromium seulement');
    const SONDE = !/sans-sonde/.test(variante), CHARGE = /^charge/.test(variante);
    await page.addInitScript(iphoneInit);
    if (SONDE) await page.addInitScript(frameProbeInit, { parallel: true });
    await page.addInitScript(probe, { compte: COMPTE, differe: /differe/.test(variante) });
    await page.addInitScript(() => { try { localStorage.setItem('esme-menu-vu', '1'); } catch { /* stockage indisponible */ } });
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const menuShown = () => page.waitForFunction(() => {
        const shown = (id) => { const el = document.getElementById(id); return el && !el.hidden && getComputedStyle(el).display !== 'none'; };
        return shown('menu-principal') && !shown('chargement') ? performance.now() : false;
    }, null, { timeout: LOAD_MS, polling: 100 });
    const firstMenuImage = () => page.waitForFunction(() => window.__chargement.firstMenuRender?.fin ? true : false, null, { timeout: LOAD_MS, polling: 200 });

    await page.goto('/');
    await menuShown();
    await firstMenuImage();
    const cdp = PROFIL ? await page.context().newCDPSession(page) : null;
    if (cdp) {
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
        await cdp.send('Profiler.start');
    }
    mkdirSync(OUT, { recursive: true });
    if (CHARGE) {
        writeFileSync(CHARGE_FLAG, String(Date.now()));
        await page.waitForTimeout(4000);   // (boucle de charge lancée)
    } else rmSync(CHARGE_FLAG, { force: true });
    const autresBancs = otherBenches();   // (autres bancs sous navigateur pendant la mesure : poste non calme)
    const cpu = cpuSampler();
    const reloadAt = Date.now();
    await page.reload();
    await menuShown();
    await firstMenuImage();
    // (20 images dessinées de plus : régime du menu, 30 i/s au plus)
    await page.waitForFunction(() => {
        const m = window.__chargement;
        const i = m.drawn.indexOf(m.firstMenuRender);
        return i >= 0 && m.drawn.length - i > 20;
    }, null, { timeout: LOAD_MS, polling: 200 });
    cpu.stop();
    if (CHARGE) rmSync(CHARGE_FLAG, { force: true });
    const repere = PROFIL ? await page.evaluate(() => window.__repereUs166()) : null;
    const profile = cdp ? (await cdp.send('Profiler.stop')).profile : null;
    const data = await page.evaluate(() => {
        const m = window.__chargement;
        const i = m.drawn.indexOf(m.firstMenuRender);
        const pick = (r) => r && { debut: Math.round(r.debut), ms: r.ms, parts: r.parts, draws: r.draws, gl: r.gl, uploads: r.uploads.length, created: r.created, firstUses: r.firstUses };
        const frames = window.__images?.frames ?? [];
        const sonde = frames.find((f) => Math.abs(f.t - m.firstMenuRender.debut) < 20 && f.t <= m.firstMenuRender.debut + 1) ?? null;
        return {
            premiere: pick(m.firstMenuRender), avant: pick(m.drawn[i - 1]), ecartApres: m.drawn[i + 1] ? Math.round(m.drawn[i + 1].debut - m.firstMenuRender.fin) : null,
            differeMs: (m.differe ?? []).filter((x) => x >= 1).slice(0, 5), suivantes: m.drawn.slice(i + 1, i + 21).map(pick),
            // (vérifications hors image entre la première image du menu et l'image dessinée suivante ; images suivantes
            // avec un checkFramebufferStatus : US-166)
            verifHors: m.cfsHors.filter((c) => c.at >= m.firstMenuRender.fin - 1 && (!m.drawn[i + 1] || c.at <= m.drawn[i + 1].debut + 1)).map((c) => c.ms),
            cfsSuivantes: m.drawn.slice(i + 1, i + 21).filter((r) => r.parts['gl.checkFramebufferStatus'] !== undefined).length,
            nowAtEval: performance.now(), timeOrigin: performance.timeOrigin,
            sonde: sonde && { dessins: sonde.dessins, pendant: sonde.pendant, taille: sonde.taille },
            canvas: `${window.esmeDebug?.renderer?.domElement.width}x${window.esmeDebug?.renderer?.domElement.height}`,
        };
    });
    // Charge du poste pendant la seconde qui précède la première image du menu (horloge murale : timeOrigin + debut)
    const imageWall = data.timeOrigin + data.premiere.debut;
    const window1s = cpu.samples.filter((s) => s.at > imageWall - 1000 && s.at <= imageWall + 200);
    const charge = window1s.length ? Math.round(100 * window1s.reduce((a, s) => a + s.busy, 0) / window1s.length) : null;
    const chargeRechargement = cpu.samples.filter((s) => s.at >= reloadAt).length
        ? Math.round(100 * cpu.samples.filter((s) => s.at >= reloadAt && s.at <= imageWall).reduce((a, s) => a + s.busy, 0) / Math.max(1, cpu.samples.filter((s) => s.at >= reloadAt && s.at <= imageWall).length)) : null;
    let profil = null;
    if (profile) {
        // Repère : échantillons dans __repereUs166, premier = instant `repere` (performance.now) -> décalage du profil
        const parent = new Map();
        for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
        const repereIds = new Set(profile.nodes.filter((n) => n.callFrame.functionName === '__repereUs166').map((n) => n.id));
        let t = profile.startTime, firstRepere = null;
        for (let i = 0; i < profile.samples.length && firstRepere === null; i++) {
            t += profile.timeDeltas[i];
            for (let id = profile.samples[i]; id !== undefined; id = parent.get(id)) if (repereIds.has(id)) { firstRepere = t; break; }
        }
        if (firstRepere !== null) {
            const offsetUs = firstRepere - repere * 1000;
            profil = analyseProfile(profile, data.premiere.debut, data.premiere.debut + data.premiere.ms, offsetUs);
            const suivante = data.suivantes[5];
            if (suivante) profil.suivante = analyseProfile(profile, suivante.debut, suivante.debut + suivante.ms, offsetUs);
        } else profil = { erreur: 'repère introuvable dans le profil' };
    }
    const record = { etiquette: ETIQUETTE, variante, sonde: SONDE, compte: COMPTE, profil: PROFIL, repeat: testInfo.repeatEachIndex, worker: testInfo.workerIndex,
        date: new Date().toISOString(), charge, chargeRechargement, autresBancs, errors, ...data, analyse: profil };
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${ETIQUETTE}-${variante}${PROFIL ? '-profil' : ''}${COMPTE ? '-compte' : ''}-${Date.now()}-${testInfo.workerIndex}.json`);
    writeFileSync(file, JSON.stringify(record, null, 1));
    const p = data.premiere;
    const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
    console.log(`[${ETIQUETTE} ${variante}] première image 3D du menu : ${p.ms} ms (render ${p.parts['Graphics.render']}, checkFramebufferStatus ${p.parts['gl.checkFramebufferStatus'] ?? '-'}, `
        + `bufferData ${p.parts['gl.bufferData'] ?? '-'}, hors render ${Math.round((p.ms - (p.parts['Graphics.render'] ?? 0)) * 10) / 10}${COMPTE ? `, ${p.draws} dessins, ${p.gl} appels WebGL` : ''}) ; `
        + `suivantes : médiane ${median(data.suivantes.map((s) => s.ms))} ms, max ${Math.max(...data.suivantes.map((s) => s.ms))} ms (render médian ${median(data.suivantes.map((s) => s.parts['Graphics.render']))}) ; `
        + `écart après ${data.ecartApres} ms, image suivante ${data.suivantes[0]?.ms} ms${data.differeMs.length ? `, vérification différée ${data.differeMs.join("/")} ms` : ""}${data.verifHors.length ? `, vérification hors image ${data.verifHors.join("/")} ms` : ""}, cFS dans les suivantes ${data.cfsSuivantes} ; charge du poste ${charge} % (rechargement ${chargeRechargement} %), autres bancs : ${autresBancs.length}${profil?.ms ? ` ; profil : ${profil.ms} ms échantillonnés` : ''}`);
    if (profil?.feuilles) console.log(`  feuilles : ${profil.feuilles.slice(0, 12).map(([k, v]) => `${k} ${v}`).join(' ; ')}\n  sous drawFrame : ${profil.sousDrawFrame.slice(0, 10).map(([k, v]) => `${k} ${v}`).join(' ; ')}\n  sous render : ${profil.sousRender.slice(0, 10).map(([k, v]) => `${k} ${v}`).join(' ; ')}`);
});
