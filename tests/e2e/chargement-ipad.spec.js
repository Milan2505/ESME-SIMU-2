// US-149 (critères relus par Milan le 19/12/2026, docs/backlog.md) : à-coups au chargement de la page, avant le menu,
// au profil de l'iPad des rapports v725 et v767 (user agent de Safari sur iPadOS, écran tactile à 5 points : Device.js
// reconnaît l'iPad, memoryLimited ; 1180 × 788 en densité 2), joueur ordinaire (sans ?test=1), aucun réseau hors du
// serveur local. Même parcours que le banc tools/mesure-chargement-ipad.mjs (docs/recherches/US-149-acoups-chargement.md).
// - Piste 1 (WebKit) : chaque à-coup « hors image » de plus de 100 ms noté par le jeu nomme dans ses `parts` le travail
//   du jeu qui l'a rempli quand il en a chronométré un de plus de 50 ms (esmeFreezes().travaux : minuterie du journal,
//   son, préchauffage, chargeur) ; la minuterie du journal vue par la sonde à plus de 50 ms dans un tel trou est nommée ;
//   le corps du rapport envoyé (ReportRelay.relayBody) garde ces `parts`.
// - Piste 2 : canvas du tableau (tableau-*) envoyés par la minuterie du journal hors de tout trou de plus de 100 ms entre
//   deux images (sonde de tests/e2e/sonde-images.js), tous envoyés et rendus (WebKit et Chromium) ; table du ciel
//   (programme tTransmittance) compilée hors de toute image, première image du jeu sous 100 ms (Chromium, navigateur
//   neuf : cache des programmes froid) ; première image 3D du menu du joueur qui revient sans texture envoyée ni
//   programme utilisé pour la première fois, sous 100 ms (Chromium).
// Durées jugées sous Chromium seulement (vraie carte graphique) : WebKit de Playwright sous Windows dessine 3 à 5 images
// par seconde (rendu dans le fil de la page), ses durées ne disent rien de l'iPad.
import { test, expect, chromium } from '@playwright/test';
import { frameProbeInit, longFrames, slowCallsIn } from './sonde-images.js';
import { iphoneInit } from './webkit-iphone.js';

const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const IPAD = { viewport: { width: 1180, height: 788 }, deviceScaleFactor: 2, hasTouch: true, isMobile: false, userAgent: IPAD_UA };
const FREEZE_MS = 100;   // à-coup noté par le jeu (FreezeRecorder.FREEZE_MS)
const WORK_MS = 50;      // travail du jeu chronométré et nommé (OffFrameWork.WORK_MS)
const SKY_WORK = 'préchauffage table du ciel';   // premier usage du programme de la table du ciel (AtmosphereRenderer.PREPARE_WORK)
const LOAD_MS = 240_000; // menu affiché au plus tard (WebKit de ce poste : écran du lancement jusqu'à 8 s, images lentes)

// Sonde du chargement (avant les scripts du jeu) : chaque rappel d'image chronométré ; premier rappel où le jeu met à jour
// la scène (graphics.update : première image du jeu) et premier où il la dessine menu affiché (graphics.render : première
// image 3D du menu), avec ce qui s'y passe : textures envoyées (appel d'envoi avec une source : image, canvas, données ;
// pas les cibles de rendu, sans source), programmes créés, premiers usages (getProgramInfoLog : three.js le lit au premier
// usage d'un programme, onFirstUse) ; getProgramInfoLog du programme de la table du ciel (uniforme tTransmittance), dans
// une image ou hors image ; checkFramebufferStatus (vérification de la cible de la scène, Graphics._checkSceneTarget,
// US-166) : comptés dans chaque image (`cfs`, m.cfsDansImage) ou notés hors image (m.cfsHorsImage : instant, durée).
function chargementProbe() {
    const m = window.__chargement = { firstUpdate: null, firstMenuRender: null, transmittance: [], cfsDansImage: 0, cfsHorsImage: [] };
    let current = null;   // rappel d'image en cours
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((ts) => {
        const rec = { debut: performance.now(), uploads: [], created: 0, firstUses: 0, cfs: 0 };
        const previous = current;
        current = rec;
        try { return callback(ts); } finally {
            rec.fin = performance.now();
            rec.ms = Math.round((rec.fin - rec.debut) * 10) / 10;
            current = previous;
        }
    });
    const shown = (id) => { const el = document.getElementById(id); return Boolean(el && !el.hidden && getComputedStyle(el).display !== 'none'); };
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
                return update.apply(this, args);
            };
            graphics.render = function (...args) {
                if (current && !m.firstMenuRender && shown('menu-principal') && !shown('chargement')) m.firstMenuRender = current;
                return render.apply(this, args);
            };
        },
    });
    for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean)) {
        for (const name of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'compressedTexImage2D', 'compressedTexSubImage2D']) {
            const native = proto[name];
            if (typeof native !== 'function') continue;
            proto[name] = function (...args) {
                const source = args.at(-1);
                if (current && source && typeof source === 'object') {
                    current.uploads.push(`${name} ${source.constructor?.name ?? 'objet'} ${source.width ?? ''}×${source.height ?? ''}`);
                }
                return native.apply(this, args);
            };
        }
        const createProgram = proto.createProgram;
        proto.createProgram = function (...args) {
            if (current) current.created++;
            return createProgram.apply(this, args);
        };
        const checkStatus = proto.checkFramebufferStatus;
        proto.checkFramebufferStatus = function (...args) {
            const start = performance.now();
            try { return checkStatus.apply(this, args); } finally {
                if (current) { current.cfs++; m.cfsDansImage++; } else m.cfsHorsImage.push({ at: Math.round(start), ms: Math.round((performance.now() - start) * 10) / 10 });
            }
        };
        const infoLog = proto.getProgramInfoLog;
        proto.getProgramInfoLog = function (program) {
            const start = performance.now();
            try { return infoLog.call(this, program); } finally {
                if (current) current.firstUses++;
                let sky = false;
                try { sky = (this.getAttachedShaders(program) ?? []).some((s) => (this.getShaderSource(s) ?? '').includes('tTransmittance')); } catch { /* programme effacé */ }
                if (sky) m.transmittance.push({ at: Math.round(start), ms: Math.round((performance.now() - start) * 10) / 10, dansImage: Boolean(current) });
            }
        };
    }
}

// Page de l'iPad : sondes, aucun réseau hors du serveur local ; menuVu : joueur qui revient (pas d'écran du lancement)
async function openIpad(page, { menuVu = false } = {}) {
    await page.addInitScript(iphoneInit);
    await page.addInitScript(frameProbeInit, { parallel: true });
    await page.addInitScript(chargementProbe);
    if (menuVu) await page.addInitScript(() => { try { localStorage.setItem('esme-menu-vu', '1'); } catch { /* stockage indisponible */ } });
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    return errors;
}

// Menu principal affiché, écran du lancement fini : instant (performance.now)
function menuShown(page) {
    return page.waitForFunction(() => {
        const shown = (id) => { const el = document.getElementById(id); return el && !el.hidden && getComputedStyle(el).display !== 'none'; };
        return shown('menu-principal') && !shown('chargement') ? performance.now() : false;
    }, null, { timeout: LOAD_MS, polling: 100 }).then((handle) => handle.jsonValue());
}

test.describe('US-149 : chargement de la page au profil iPad', () => {
    test.use(IPAD);

    test('US-149 : à-coups hors image du chargement nommés par le travail du jeu, gardés dans le rapport (WebKit)', async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'webkit', 'piste 1 : profil iPad du banc sous WebKit');
        const errors = await openIpad(page);
        await page.goto('/');
        await menuShown(page);
        // (joueur du rapport v725 : Vol libre 2 s après le menu, puis choix de la carte)
        await page.waitForTimeout(2000);
        await page.evaluate(() => document.getElementById('mp-vol-libre').click());
        await page.waitForFunction(() => !document.getElementById('carte-panneau').hidden, null, { timeout: LOAD_MS });
        await page.waitForTimeout(1000);
        const data = await page.evaluate(async () => {
            const freezes = window.esmeFreezes();
            const { relayBody } = await import('/js/ReportRelay.js');
            const sent = JSON.parse(relayBody({ version: 0, aCoups: freezes.aCoups }));
            // (minuterie du journal vue par la sonde : rappel de setInterval de plus de 50 ms, instant de l'image qui suit)
            const timers = window.__images.lents.filter((c) => c.cat === 'minuteries' && c.ms >= 50 && /^setInterval/.test(c.info ?? ''));
            return { aCoups: freezes.aCoups, travaux: freezes.travaux ?? null, sent: sent.aCoups ?? [], timers };
        });
        const lines = [`à-coups du jeu : ${data.aCoups.map((a) => `${a.at} s image ${a.image} hors ${a.horsImage} (${a.parts.join(', ') || '-'})`).join(' ; ') || 'aucun'}`,
            `travaux chronométrés : ${(data.travaux ?? []).map((w) => `${w.nom} ${Math.round(w.ms)} ms à ${Math.round(w.debut)}`).join(' ; ') || (data.travaux ? 'aucun' : 'non relevés')}`,
            `minuterie du journal (sonde) : ${data.timers.map((c) => `${c.ms} ms (image ${c.t})`).join(' ; ') || 'aucune de plus de 50 ms'}`];
        console.log(lines.join('\n'));
        await testInfo.attach('chargement-ipad-piste1', { body: JSON.stringify(data, null, 1), contentType: 'application/json' });
        expect(errors, 'aucune erreur de page').toEqual([]);
        // Trou de chaque à-coup : de la fin de l'image d'avant au début de la sienne (fin : instant de la fin de son image) ;
        // sans `fin` (avant US-149), à la seconde près
        const windowOf = (a) => (Number.isFinite(a.fin) ? [a.fin - a.image - a.horsImage, a.fin - a.image] : [a.at * 1000 - 1000, a.at * 1000 + 1000]);
        const gaps = data.aCoups.filter((a) => a.horsImage >= FREEZE_MS);
        const missing = [];
        for (const a of gaps) {
            const [from, to] = windowOf(a);
            for (const w of (data.travaux ?? []).filter((w) => w.ms >= WORK_MS && w.debut >= from + 2 && w.fin <= to - 2)) {
                if (!a.parts.some((p) => p.startsWith(`${w.nom} `))) missing.push(`à-coup ${a.at} s (${a.horsImage} ms hors image) : « ${w.nom} » ${Math.round(w.ms)} ms non nommé`);
            }
        }
        // Minuterie du journal de plus de 50 ms (sonde) dans un trou noté : nommée par le jeu
        for (const timer of data.timers) {
            const a = gaps.find((g) => { const [from, to] = windowOf(g); return timer.t > from && timer.t <= to + 20; });
            if (a && !a.parts.some((p) => p.startsWith('minuterie du journal'))) missing.push(`à-coup ${a.at} s (${a.horsImage} ms hors image) : minuterie du journal de ${timer.ms} ms (sonde) non nommée`);
        }
        expect(missing, 'travail du jeu de plus de 50 ms nommé dans chaque à-coup hors image').toEqual([]);
        // Rapport envoyé (corps du relais) : mêmes à-coups, mêmes parts
        expect(data.sent.map((a) => a.parts), 'parts gardées dans le rapport envoyé').toEqual(data.aCoups.map((a) => a.parts));
    });

    test('US-149 : canvas du tableau envoyés par la minuterie du journal hors des trous de plus de 100 ms', async ({ page }, testInfo) => {
        const errors = await openIpad(page, { menuVu: true });
        await page.goto('/');
        const menuAt = await menuShown(page);
        // Toutes les textures dessinées sur canvas envoyées (CanvasMemory : aucune en attente) ; avant US-149 (pas de
        // compte des attentes) : 10 s de menu
        let drained = null;
        const counted = await page.evaluate(async () => typeof (await import('/js/CanvasMemory.js')).waitingTextures === 'function');
        if (counted) {
            // (relu par page.evaluate : waitForFunction prendrait la promesse d'une fonction async pour une réponse vraie)
            await expect.poll(() => page.evaluate(async () => {
                const memory = await import('/js/CanvasMemory.js');
                return memory.paintedTextures().length > 0 && memory.waitingTextures() === 0;
            }), { timeout: LOAD_MS, intervals: [500] }).toBe(true);
            drained = await page.evaluate(() => performance.now());
        } else await page.waitForTimeout(10_000);
        // (relevé 1,5 s plus tard ; des canvas créés entre-temps, livrée par exemple : relevé repris une fois tous envoyés)
        let data = null;
        for (const end = Date.now() + LOAD_MS; !data || (data.waiting && Date.now() < end);) {
            await page.waitForTimeout(1500);
            data = await page.evaluate(async () => {
                const memory = await import('/js/CanvasMemory.js');
                return { frames: window.__images.frames, lents: window.__images.lents, painted: memory.paintedTextures().length,
                    released: memory.releasedTextures(), waiting: memory.waitingTextures?.() ?? null };
            });
            if (!counted) break;
        }
        const long = longFrames(data.frames, FREEZE_MS);
        const refs = [...new Set(long.flatMap((f) => slowCallsIn(data.lents, f).map((c) => c.ref)))];
        const names = await page.evaluate((indices) => window.__images.nommer(indices), refs);
        const nameOf = new Map(refs.map((ref, k) => [ref, names[k] ?? '']));
        const panel = [];
        for (const f of long) {
            for (const c of slowCallsIn(data.lents, f).filter((c) => c.cat === 'textures' && /^tableau-/.test(nameOf.get(c.ref)))) {
                panel.push(`trou de ${Math.round(f.ms)} ms à ${Math.round(f.t - menuAt)} ms du menu : ${c.info} ${c.ms} ms ${nameOf.get(c.ref)}`);
                // (ce qui a rempli le reste du trou : travail de la sonde, appels lents)
                console.log(`  trou de ${Math.round(f.ms)} ms : cause ${f.cause}, travail ${f.travail} ms, ${JSON.stringify(f.gl)}\n    ${slowCallsIn(data.lents, f).sort((x, y) => y.ms - x.ms).slice(0, 8).map((x) => `${x.cat} ${x.ms} ms ${x.info ?? ''} ${nameOf.get(x.ref) ?? ''}`).join('\n    ')}`);
            }
        }
        console.log(`canvas : ${data.painted} confiés${drained ? `, tous envoyés à ${Math.round(drained - menuAt)} ms du menu` : ''}, ${data.released} rendus, ${data.waiting ?? '?'} en attente ; trous > 100 ms : ${long.length} ; avec un canvas du tableau : ${panel.length}\n  ${panel.join('\n  ')}`);
        await testInfo.attach('chargement-ipad-canvas', { body: JSON.stringify({ menuAt, long: long.map((f) => ({ t: f.t, ms: f.ms, cause: f.cause, gl: f.gl })), panel }, null, 1), contentType: 'application/json' });
        expect(errors, 'aucune erreur de page').toEqual([]);
        expect(panel, 'aucun trou de plus de 100 ms avec l\'envoi d\'un canvas du tableau').toEqual([]);
        expect(data.waiting, 'tous les canvas envoyés').toBe(0);
        expect(data.released, 'canvas rendus après envoi (mémoire)').toBeGreaterThan(0);
    });

    test('US-149 : table du ciel compilée hors des images, première image du jeu sous 100 ms (Chromium, navigateur neuf)', async ({ browserName }, testInfo) => {
        test.skip(browserName !== 'chromium', 'durées jugées sous Chromium (vraie carte graphique)');
        // (navigateur lancé pour ce test : profil neuf, cache des programmes froid ; celui des autres tests est déjà chaud)
        const browser = await chromium.launch(testInfo.project.use.launchOptions);
        try {
            const context = await browser.newContext({ ...IPAD, baseURL: testInfo.project.use.baseURL });
            const page = await context.newPage();
            const errors = await openIpad(page);
            await page.goto('/');
            await menuShown(page);
            await page.waitForTimeout(3000);
            const m = await page.evaluate(() => window.__chargement);
            const freezes = await page.evaluate(() => { const f = window.esmeFreezes(); return { aCoups: f.aCoups, travaux: f.travaux ?? [] }; });
            console.log(`première image du jeu : ${m.firstUpdate?.ms} ms (${m.firstUpdate?.firstUses} premiers usages, ${m.firstUpdate?.created} programmes créés) ; `
                + `table du ciel, getProgramInfoLog : ${m.transmittance.map((t) => `${t.ms} ms ${t.dansImage ? 'dans une image' : 'hors image'}`).join(', ') || 'aucun'} ; `
                + `travaux « ${SKY_WORK} » : ${freezes.travaux.filter((w) => w.nom === SKY_WORK).map((w) => `${w.ms} ms à ${w.debut}`).join(', ') || 'aucun'}`);
            await testInfo.attach('chargement-ipad-ciel', { body: JSON.stringify({ premiere: m.firstUpdate, transmittance: m.transmittance, ...freezes }, null, 1), contentType: 'application/json' });
            // Préparation hors image de la table du ciel chronométrée et nommée (relecture d'US-149 : getProgramInfoLog de
            // ~1 s hors image, à-coup anonyme) : chaque getProgramInfoLog hors image de WORK_MS ou plus est dans le travail
            // « préchauffage table du ciel », et l'à-coup hors image dont le trou le contient le nomme
            const anonymous = [];
            for (const t of m.transmittance.filter((t) => !t.dansImage && t.ms >= WORK_MS)) {
                const end = t.at + t.ms;
                if (!freezes.travaux.some((w) => w.nom === SKY_WORK && w.debut <= t.at + 1 && w.fin >= end - 1)) anonymous.push(`getProgramInfoLog de ${t.ms} ms à ${t.at} : hors du travail « ${SKY_WORK} »`);
                for (const a of freezes.aCoups.filter((a) => a.horsImage >= FREEZE_MS && Number.isFinite(a.fin))) {
                    const from = a.fin - a.image - a.horsImage, to = a.fin - a.image;
                    if (t.at >= from && end <= to && !a.parts.some((p) => p.startsWith(`${SKY_WORK} `))) anonymous.push(`à-coup ${a.at} s (${a.horsImage} ms hors image) : table du ciel non nommée (${a.parts.join(', ') || '-'})`);
                }
            }
            expect(errors, 'aucune erreur de page').toEqual([]);
            expect(m.transmittance.length, 'programme de la table du ciel compilé').toBeGreaterThan(0);
            expect(m.transmittance.filter((t) => t.dansImage), 'aucun getProgramInfoLog de la table du ciel pendant une image').toEqual([]);
            expect(anonymous, 'préparation hors image de la table du ciel chronométrée et nommée').toEqual([]);
            expect(m.firstUpdate, 'première image du jeu relevée').toBeTruthy();
            expect(m.firstUpdate.ms, 'première image du jeu sous 100 ms').toBeLessThanOrEqual(FREEZE_MS);
        } finally {
            await browser.close();
        }
    });

    test('US-149 : première image 3D du menu du joueur qui revient, sans envoi ni premier usage, sous 100 ms', async ({ page, browserName }, testInfo) => {
        const errors = await openIpad(page, { menuVu: true });
        const firstMenuImage = () => page.waitForFunction(() => window.__chargement.firstMenuRender?.fin ? window.__chargement.firstMenuRender : false,
            null, { timeout: LOAD_MS, polling: 200 }).then((h) => h.jsonValue());
        // Première visite de ce profil (caches remplis), puis le joueur revient : page rechargée
        await page.goto('/');
        await menuShown(page);
        await firstMenuImage();
        await page.reload();
        await menuShown(page);
        const image = await firstMenuImage();
        // US-166 (critère 1 relu par Milan le 20/12/2026) : vérification de la cible multi-échantillonnée de la scène
        // (checkFramebufferStatus, Graphics._checkSceneTarget) faite hors de tout rappel d'image ; attendue hors image
        // après la première image tant que la cible est multi-échantillonnée (10 s au plus)
        const check = await page.waitForFunction(() => {
            const m = window.__chargement, samples = window.esmeDebug?.graphics?.composer.renderTarget1.samples ?? 0;
            return m.cfsHorsImage.length || !samples ? { samples, horsImage: m.cfsHorsImage, dansImage: m.cfsDansImage } : false;
        }, null, { timeout: 10_000, polling: 100 }).then((h) => h.jsonValue()).catch(() => page.evaluate(() => ({ samples: null, horsImage: window.__chargement.cfsHorsImage, dansImage: window.__chargement.cfsDansImage })));
        console.log(`première image 3D du menu (${browserName}) : ${image.ms} ms, textures envoyées : ${image.uploads.join(', ') || 'aucune'}, `
            + `premiers usages : ${image.firstUses}, programmes créés : ${image.created}, checkFramebufferStatus dans l'image : ${image.cfs}, `
            + `hors image : ${check.horsImage.map((c) => `${c.ms} ms`).join(', ') || 'aucun'} (MSAA ${check.samples ?? '?'})`);
        await testInfo.attach('chargement-ipad-menu', { body: JSON.stringify({ ...image, verification: check }, null, 1), contentType: 'application/json' });
        expect(errors, 'aucune erreur de page').toEqual([]);
        expect(image.uploads, 'aucune texture envoyée dans la première image 3D du menu').toEqual([]);
        expect(image.created, 'aucun programme créé dans cette image').toBe(0);
        expect(image.firstUses, 'aucun programme utilisé pour la première fois dans cette image').toBe(0);
        expect(image.cfs, 'aucun checkFramebufferStatus dans la première image 3D du menu (US-166)').toBe(0);
        expect(check.dansImage, 'aucun checkFramebufferStatus dans un rappel d\'image (US-166)').toBe(0);
        if (check.samples) expect(check.horsImage.length, 'cible multi-échantillonnée vérifiée hors image (US-166)').toBeGreaterThan(0);
        else expect(check.samples, 'cible de la scène sans multi-échantillonnage, ou vérification hors image relevée en 10 s').toBe(0);
        if (browserName === 'chromium') expect(image.ms, 'première image 3D du menu sous 100 ms').toBeLessThanOrEqual(FREEZE_MS);
    });
});
