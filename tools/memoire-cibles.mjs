// Enquête US-183 (journal du rapport GitHub n° 9) : mémoire des cibles de rendu et des voix, poste par poste.
// Rien du jeu n'est modifié : un script injecté avant ceux de la page (addInitScript) note chaque allocation WebGL au
// niveau du prototype du contexte (texStorage2D, texImage2D, renderbufferStorage[Multisample], attachement à un
// framebuffer, suppression) avec sa taille, son format, ses échantillons et la pile d'appels du jeu qui l'a faite (raison
// de la cible). Les octets sont calculés par les fonctions de js/MemoryInventory.js (mêmes règles que le journal), et le
// total est comparé à __sim.memory() de l'instant (inventaire du jeu).
//
//   node tools/memoire-cibles.mjs [--profil=pc|iphone] [--preset=ultra] [--largeur=1707 --hauteur=1000 --densite=1.5]
//   node tools/memoire-cibles.mjs --voix [--modeles=fr_FR-tom-medium,fr_FR-siwis-medium,…]
//   node tools/memoire-cibles.mjs --voix-jeu [--copie=<dossier d'une autre copie>]
//
// --profil=pc (défaut) : Chromium sur la carte graphique (options de mesure-commun.mjs), mode test, préréglage --preset
//   (ultra par défaut), fenêtre --largeur x --hauteur en pixels CSS à la densité --densite (défaut 1707 x 1000 à 1,5 :
//   écran 2560 x 1600 à 150 %, rapport de pixels ~1,1 donné par la résolution automatique, PIXEL_BUDGET de Graphics.js).
// --profil=iphone : WebKit au profil iPhone 13 (tests/e2e/webkit-iphone.js), préréglage choisi par le jeu pour ce poste.
// Étapes relevées : menu (carte Campagne), vol (F-15, carte Provence, en l'air), menu après le vol (carte Provence).
// --voix : coût réel des modèles de voix Piper (js/VoiceWorker.js tel quel, dans un fil de calcul d'une page du serveur
//   local ; modèles téléchargés de Hugging Face, ONNX Runtime et phonétiseur de jsDelivr, comme chez un joueur) : mémoire
//   privée du processus de rendu de Chromium (Windows, Get-Process) avant, après chaque modèle préparé, après une phrase
//   par modèle, après l'arrêt du fil ; taille des fichiers .onnx (ce que l'inventaire du jeu comptait sous « voix »
//   jusqu'au 22/12/2026) ; à chaque étape, le poste « voix » que l'inventaire du jeu en donne (MemoryInventory.voiceModelBytes,
//   US-183 V4) et son écart à la mémoire privée mesurée (au-dessus de la page avec le fil de calcul seul : critère à 20 %).
// --voix-jeu : le vrai jeu SANS mode test (voix réalistes comme chez un joueur, réseau ouvert vers Hugging Face et
//   jsDelivr ; fenêtre 1707 x 1000 à la densité 1,5) : au menu 20 s après l'ouverture, 25 s après la sortie du menu (Vol
//   libre, même carte : choix de l'aérodrome), 10 s après le retour au menu ; à chaque étape, fils de calcul des voix (page.workers()),
//   mémoire privée des processus de rendu et poste « voix » du journal (esmeFreezes().journal.memoire). --copie : sert une
//   autre copie du dépôt (mesure avant / après : par exemple celle où main est extraite).
// Verrou de la carte graphique (tools/verrou-gpu.mjs) pris avant le navigateur, rendu à la sortie.
// Sortie : test-results/memoire-cibles/<profil>-<date>.json et tableau sur la console.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, LAUNCH, ROOT, verrouGpu } from './mesure-commun.mjs';
import { bytesPerTexel, storageBytes, MB, voiceModelBytes } from '../js/MemoryInventory.js';
import { iphoneInit, iphoneUse } from '../tests/e2e/webkit-iphone.js';
import { ouvrirPartieF15, volRealiste, texteResume } from '../tests/helpers/vol-realiste.js';

const require = createRequire(resolve(ROOT, 'package.json'));
const { chromium, webkit } = require('playwright');

const args = process.argv.slice(2);
const option = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const PROFIL = option('profil', 'pc');
const VOIX = args.includes('--voix');
const VOIX_JEU = args.includes('--voix-jeu');
const COPIE = option('copie', ROOT);
const OUT = resolve(ROOT, 'test-results/memoire-cibles');
const LOADING = 15 * 60_000;
// Vol réaliste : durée en s de temps simulé, vitesse du temps (1 : temps réel, comme une partie ; mémoire et géométries :
// 2 à 32 permis en mode test)
const DUREE_VOL = Number(option('duree', 180));
const VITESSE_VOL = Number(option('vitesse', 1));

// Noms des formats internes (constantes de la norme WebGL 2)
const FORMATS = {
    0x881A: 'RGBA16F', 0x8058: 'RGBA8', 0x8C43: 'SRGB8_A8', 0x81A6: 'DEPTH24', 0x88F0: 'DEPTH24_STENCIL8', 0x8CAC: 'DEPTH32F',
    0x8CAD: 'DEPTH32F_S8', 0x81A5: 'DEPTH16', 0x822F: 'RG16F', 0x822D: 'R16F', 0x8C3A: 'R11G11B10F', 0x8814: 'RGBA32F',
    0x822E: 'R32F', 0x8230: 'RG32F', 0x8229: 'R8', 0x822B: 'RG8', 0x1908: 'RGBA', 0x1907: 'RGB', 0x1902: 'DEPTH_COMPONENT',
    0x84F9: 'DEPTH_STENCIL', 0x8051: 'RGB8', 0x881B: 'RGB16F', 0x8D62: 'RGB565',
};
const fmt = (n) => FORMATS[n] ?? `0x${Number(n).toString(16)}`;

// --- Crochets dans la page (avant tout script du jeu) ----------------------------------------------------------------
function glHooksInit() {
    const records = new Map();   // objet WebGL -> enregistrement
    const states = new WeakMap(); // contexte -> { unit, textures, renderbuffer }
    let lastGl = null;
    const state = (gl) => {
        let s = states.get(gl);
        if (!s) states.set(gl, s = { unit: 0, textures: new Map(), renderbuffer: null });
        lastGl = gl;
        return s;
    };
    // Pile du jeu : fichiers du site hors bibliothèques (three, mqtt dans node_modules), plus la première fonction de three
    const stack = () => {
        const lines = String(new Error().stack ?? '').split('\n');
        const game = [], lib = [];
        for (const line of lines) {
            const m = line.match(/https?:\/\/[^/]+\/([^?:)\s]+\.m?js)(?:\?[^:)\s]*)?:(\d+)/);
            if (!m) continue;
            const fn = line.match(/at (?:new )?([\w$.<>]+) \(/)?.[1] ?? line.match(/^([\w$.<>]+)@/)?.[1] ?? '';
            const where = `${m[1].split('/').pop()}:${m[2]}${fn ? ` ${fn}` : ''}`;
            if (/MemoryInventory\.js|MemoryWatch\.js/.test(m[1])) continue;   // (crochets de l'inventaire du jeu)
            if (/(^|\/)(node_modules|lib)\//.test(m[1])) {
                if (lib.length < 3 && !game.length) lib.push(fn || where);
            } else if (game.length < 4) game.push(where);
        }
        return { game, lib };
    };
    const CUBE_X = 0x8515;
    const texTarget = (t) => (t >= CUBE_X && t < CUBE_X + 6 ? 0x8513 : t);
    for (const Ctx of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
        const proto = Ctx?.prototype;
        if (!proto) continue;
        const wrap = (name, before) => {
            const original = proto[name];
            if (typeof original !== 'function') return;
            proto[name] = function (...a) {
                try { before(this, a); } catch { /* jamais bloquer le jeu */ }
                return original.apply(this, a);
            };
        };
        wrap('activeTexture', (gl, [unit]) => { state(gl).unit = unit - 0x84C0; });
        wrap('bindTexture', (gl, [target, tex]) => { state(gl).textures.set(state(gl).unit * 0x10000 + target, tex); });
        wrap('bindRenderbuffer', (gl, [, rb]) => { state(gl).renderbuffer = rb; });
        const bound = (gl, target) => state(gl).textures.get(state(gl).unit * 0x10000 + texTarget(target));
        wrap('texStorage2D', (gl, [target, levels, internal, w, h]) => {
            const tex = bound(gl, target);
            if (tex) records.set(tex, { kind: 'tex', ...(records.get(tex) ?? {}), target, levels, internal, w, h, d: 1, faces: target === 0x8513 ? 6 : 1, storage: true, ...stack() });
        });
        wrap('texStorage3D', (gl, [target, levels, internal, w, h, d]) => {
            const tex = bound(gl, target);
            if (tex) records.set(tex, { kind: 'tex', ...(records.get(tex) ?? {}), target, levels, internal, w, h, d, faces: 1, storage: true, three: target === 0x806F, ...stack() });
        });
        wrap('texImage2D', (gl, a) => {
            const [target, level, internal] = a;
            if (level !== 0) return;
            const tex = bound(gl, target);
            if (!tex) return;
            let w, h, format, type;
            if (a.length >= 8) [, , , w, h, , format, type] = a;
            else {
                [, , , format, type] = a;
                const src = a[5];
                w = src?.naturalWidth || src?.videoWidth || src?.width || 0;
                h = src?.naturalHeight || src?.videoHeight || src?.height || 0;
            }
            const prev = records.get(tex);
            const faces = target >= CUBE_X && target < CUBE_X + 6 ? new Set([...(prev?.cubeFaces ?? []), target]) : null;
            records.set(tex, { kind: 'tex', ...(prev ?? {}), target: texTarget(target), levels: 1, internal, format, type, w, h, d: 1,
                faces: faces ? faces.size : 1, cubeFaces: faces ? [...faces] : undefined, storage: false, ...(prev?.game ? {} : stack()) });
        });
        wrap('generateMipmap', (gl, [target]) => { const r = records.get(bound(gl, target)); if (r && !r.storage) r.mip = true; });
        wrap('renderbufferStorage', (gl, [, internal, w, h]) => {
            const rb = state(gl).renderbuffer;
            if (rb) records.set(rb, { kind: 'rb', ...(records.get(rb) ?? {}), internal, w, h, samples: 0, ...stack() });
        });
        wrap('renderbufferStorageMultisample', (gl, [, samples, internal, w, h]) => {
            const rb = state(gl).renderbuffer;
            if (rb) records.set(rb, { kind: 'rb', ...(records.get(rb) ?? {}), internal, w, h, samples, ...stack() });
        });
        wrap('framebufferTexture2D', (gl, [, attachment, , tex]) => { const r = tex && records.get(tex); if (r) { r.rt = true; r.attachment = attachment; } else if (tex) records.set(tex, { kind: 'tex', rt: true, attachment }); });
        wrap('framebufferTextureLayer', (gl, [, attachment, tex]) => { const r = tex && records.get(tex); if (r) { r.rt = true; r.attachment = attachment; } });
        wrap('framebufferRenderbuffer', (gl, [, attachment, , rb]) => { const r = rb && records.get(rb); if (r) { r.rt = true; r.attachment = attachment; } });
        wrap('deleteTexture', (gl, [tex]) => { records.delete(tex); });
        wrap('deleteRenderbuffer', (gl, [rb]) => { records.delete(rb); });
    }
    window.__glAlloc = {
        list: () => [...records.values()].map(({ cubeFaces, ...r }) => r),
        drawingBuffer: () => (lastGl ? { width: lastGl.drawingBufferWidth, height: lastGl.drawingBufferHeight } : null),
    };
}

// Octets d'un enregistrement (règles de MemoryInventory.js)
function bytesOf(r) {
    if (r.kind === 'rb') return Math.floor(r.w) * Math.floor(r.h) * bytesPerTexel(r.internal) * Math.max(1, r.samples);
    if (!r.w) return 0;
    const bpt = bytesPerTexel(r.internal, r.format, r.type);
    if (r.storage) return storageBytes(r.levels, r.w, r.h, r.d ?? 1, bpt, r.faces ?? 1, r.three);
    return r.w * r.h * (r.d ?? 1) * bpt * (r.faces ?? 1) * (r.mip ? 4 / 3 : 1);
}

// Raison d'une cible : premier fichier du jeu de la pile (et la fonction de three.js appelée de là)
function reason(r) {
    const first = r.game?.[0] ?? '?';
    const lib = r.lib?.length ? ` <- ${r.lib.join(' <- ')}` : '';
    return `${first}${lib}`;
}

async function relever(page, etape) {
    const raw = await page.evaluate(() => ({
        list: window.__glAlloc.list(), drawingBuffer: window.__glAlloc.drawingBuffer(), memory: window.__sim.memory(),
        detail: window.__sim.memoryDetail(12), caps: window.__sim.graphicsCaps(), preset: window.__sim.preset, phase: window.__sim.phase,
        dpr: window.devicePixelRatio, css: { width: innerWidth, height: innerHeight },
    }));
    const cibles = raw.list.filter((r) => r.rt).map((r) => ({
        type: r.kind === 'rb' ? 'renderbuffer' : (r.faces === 6 ? 'cube' : r.d > 1 ? 'texture 3D/tableau' : 'texture'),
        taille: `${Math.floor(r.w)}x${Math.floor(r.h)}${r.d > 1 ? `x${r.d}` : ''}${r.faces === 6 ? 'x6' : ''}`, format: fmt(r.internal),
        echantillons: r.samples ?? 0, niveaux: r.levels ?? 1, mo: Math.round(bytesOf(r) / MB * 10) / 10, raison: reason(r), pile: r.game,
    })).sort((a, b) => b.mo - a.mo);
    const parRaison = {};
    for (const c of cibles) parRaison[c.raison] = Math.round(((parRaison[c.raison] ?? 0) + c.mo) * 10) / 10;
    const totalCibles = Math.round(cibles.reduce((s, c) => s + c.mo, 0) * 10) / 10;
    const mbJeu = Object.fromEntries(Object.entries(raw.memory).map(([k, v]) => [k, Math.round(v / MB * 10) / 10]));
    return { etape, phase: raw.phase, preset: raw.preset, dpr: raw.dpr, css: raw.css, rapportPixels: raw.caps.pixelRatio,
        tamponAffichage: raw.drawingBuffer, caps: raw.caps, inventaireJeu: mbJeu, totalCiblesOutil: totalCibles, parRaison, cibles, plusGros: raw.detail };
}

function afficher(r) {
    console.log(`\n== ${r.etape} (${r.phase}, ${r.preset}, densité ${r.dpr}, rapport de pixels ${r.rapportPixels}, tampon ${r.tamponAffichage?.width}x${r.tamponAffichage?.height})`);
    console.log(`inventaire du jeu (Mo) : ${JSON.stringify(r.inventaireJeu)}`);
    console.log(`cibles relevées par l'outil : ${r.totalCiblesOutil} Mo`);
    for (const c of r.cibles.filter((x) => x.mo >= 0.5)) {
        console.log(`  ${String(c.mo).padStart(7)} Mo  ${c.type.padEnd(12)} ${c.taille.padEnd(14)} ${c.format.padEnd(16)} x${c.echantillons}  ${c.raison}`);
    }
}

const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
const waitPhase = (page, name) => page.waitForFunction((n) => window.__sim?.phase === n, name, { timeout: LOADING, polling: 250 });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function parcours(page, base, preset, log) {
    const query = (carte) => `${base}?test=1&carte=${carte}${preset ? `&qualite=${preset}` : ''}`;
    const resultats = [];
    await page.goto(query('campagne'));
    await page.waitForFunction(() => window.__sim?.loadingDone && window.__sim.phase === 'menu', null, { timeout: LOADING, polling: 500 });
    await pause(8000);   // (menu dessiné quelques secondes : cibles créées à leur premier dessin)
    resultats.push(await relever(page, 'menu-campagne'));
    log(resultats.at(-1));
    // Partie F-15 Provence par les vrais boutons (Vol libre, carte, aérodrome, hangar, départ en piste à LFMA), puis vol
    // réaliste (pilote commun des mesures en vol, tests/helpers/vol-realiste.js, demande de Milan du 22/12/2026 : plein
    // gaz, figures, décor balayé) au lieu de l'ancienne ligne droite (placeInFlight à 3 000 ft, 350 kt, cap 140, 15 s :
    // relevés du 21/12/2026 gardés en comparaison dans docs/recherches/US-183-memoire-pc.md).
    await ouvrirPartieF15(page, { carte: 'provence', depart: 'piste', qualite: preset });
    // Inventaire du jeu toutes les 15 s de vol (pics des postes, où le relevé est pris), cibles une par une à mi-vol
    let releveCibles = null;
    const vol = await volRealiste(page, {
        duree: DUREE_VOL, vitesseTemps: VITESSE_VOL, graine: 1, intervalleReleve: 15,
        releve: async (p, ligne) => {
            if (!releveCibles && ligne.t >= DUREE_VOL / 2) releveCibles = await relever(p, `vol-f15-provence-mi-vol (${ligne.phase}, ${Math.round(ligne.agl)} m sol)`);
            const mem = await p.evaluate(() => window.__sim.memory());
            return Object.fromEntries(Object.entries(mem).map(([k, v]) => [k, Math.round(v / MB * 10) / 10]));
        },
        log: (texte) => console.log(texte),
    });
    if (releveCibles) { resultats.push(releveCibles); log(releveCibles); }
    const pics = {};
    for (const r of vol.releves) for (const [k, v] of Object.entries(r.valeur)) pics[k] = Math.max(pics[k] ?? 0, v);
    console.log(`\nvol réaliste : ${texteResume(vol.resume)}`);
    console.log(`inventaire du jeu, pics en vol (Mo) : ${JSON.stringify(pics)}`);
    for (const r of vol.releves) console.log(`  t ${r.t.toFixed(0).padStart(4)} s ${r.phase.padEnd(13)} ${String(Math.round(r.agl)).padStart(5)} m sol : ${JSON.stringify(r.valeur)}`);
    const vue = () => page.evaluate(() => (window.__sim.cameras.info().chaseView ? 'vue extérieure' : 'vue cabine'));
    resultats.push(await relever(page, `vol-f15-provence-fin (${await vue()})`));
    log(resultats.at(-1));
    await page.evaluate(() => window.esmeDebug?.toggleView?.());
    await pause(5000);
    resultats.push(await relever(page, `vol-f15-provence-fin (${await vue()})`));
    log(resultats.at(-1));
    resultats.vol = { resume: vol.resume, phases: vol.phases, releves: vol.releves, pics };
    page.once('dialog', (d) => d.accept());
    await click(page, '#quitter-partie');
    await waitPhase(page, 'menu');
    await pause(8000);
    resultats.push(await relever(page, 'menu-apres-vol'));
    log(resultats.at(-1));
    return resultats;
}

// --- Voix : mémoire réelle des modèles Piper ---------------------------------------------------------------------------
function privateMB(pids) {
    if (!pids.length) return null;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        `(Get-Process -Id ${pids.join(',')} -ErrorAction SilentlyContinue | Measure-Object -Property PrivateMemorySize64 -Sum).Sum`], { encoding: 'utf8' });
    return Math.round(Number(out.trim()) / MB);
}

async function rendererPids(browser) {
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    await cdp.detach();
    return processInfo.filter((p) => p.type === 'renderer').map((p) => p.id);
}

async function voix(base) {
    const MODELS = {
        'fr_FR-tom-medium': 'fr/fr_FR/tom/medium/fr_FR-tom-medium',
        'fr_FR-siwis-medium': 'fr/fr_FR/siwis/medium/fr_FR-siwis-medium',
        'fr_FR-upmc-medium': 'fr/fr_FR/upmc/medium/fr_FR-upmc-medium',
        'en_GB-jenny_dioco-medium': 'en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium',
    };
    const URL_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/';
    const noms = option('modeles', Object.keys(MODELS).join(',')).split(',');
    await verrouGpu();
    const browser = await chromium.launch({ ...LAUNCH, args: [...LAUNCH.args.filter((a) => a !== '--in-process-gpu'), '--js-flags=--expose-gc'] });
    try {
        const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
        const page = await context.newPage();
        await page.route(`${base}__voix.html`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!DOCTYPE html><title>voix</title>' }));
        await page.goto(`${base}__voix.html`);
        await page.evaluate(() => {
            window.__sizes = {};
            window.__start = () => {
                window.__w = new Worker('/js/VoiceWorker.js', { type: 'module' });
                window.__w.addEventListener('message', ({ data }) => { if (data.type === 'progress' && data.total) window.__sizes[data.model] = data.total; });
            };
            window.__ask = (msg) => new Promise((done, fail) => {
                const id = Math.random(), t0 = performance.now();
                const on = ({ data }) => {
                    if (data.id !== id) return;
                    window.__w.removeEventListener('message', on);
                    const ms = Math.round(performance.now() - t0);
                    if (data.type === 'error') fail(new Error(data.message));
                    else done(data.type === 'audio' ? { n: data.samples.length, rate: data.sampleRate, ms } : { ms });
                };
                window.__w.addEventListener('message', on);
                window.__w.postMessage({ ...msg, id });
            });
            window.__start();
        });
        const pids = await rendererPids(browser);
        const gc = () => page.evaluate(() => window.gc?.());
        const mesures = [];
        // État du fil de calcul pour l'inventaire du jeu (V4) : modèles préparés (taille de leur fichier), phrase calculée
        let prepared = [], spoken = false, baseMo = null;
        const note = async (etape, ms = null) => {
            await gc();
            await pause(1500);
            const mo = privateMB(pids);
            baseMo ??= mo;   // (première étape : page avec le fil de calcul seul)
            const sizes = await page.evaluate(() => window.__sizes);
            const inventaireMo = Math.round(voiceModelBytes({ files: prepared.map((m) => sizes[m] ?? 70e6), spoken }) / MB);
            const voixMo = mo - baseMo, ecart = voixMo > 0 ? Math.round((inventaireMo / voixMo - 1) * 100) : null;
            mesures.push({ etape, privéeMo: mo, voixMo, inventaireMo, ecartPourcent: ecart, ms });
            console.log(`${etape} : ${mo} Mo privés (processus de rendu ${pids.join(',')})${ms !== null ? `, ${ms} ms` : ''} ; voix ${voixMo} Mo, inventaire du jeu ${inventaireMo} Mo${ecart !== null ? ` (${ecart >= 0 ? '+' : ''}${ecart} %)` : ''}`);
        };
        const load = (nom) => page.evaluate(({ model, base }) => window.__ask({ type: 'load', model, base }), { model: nom, base: URL_BASE + MODELS[nom] });
        const say = (nom) => page.evaluate(({ model, base, text }) => window.__ask({ type: 'synth', model, base, text, speaker: 0, lengthScale: 1 }),
            { model: nom, base: URL_BASE + MODELS[nom], text: nom.startsWith('fr') ? 'Aix Tour, Fox Alpha Bravo, au point d\'attente piste un quatre, prêt au départ.' : 'Pull up. Pull up.' });
        await note('page seule, fil de calcul créé');
        for (const nom of noms) { const r = await load(nom); prepared.push(nom); await note(`+ ${nom} téléchargé et préparé`, r.ms); }
        for (const nom of noms) {
            const r = await say(nom);
            spoken = true;
            await note(`+ une phrase ${nom} (${(r.n / r.rate).toFixed(1)} s à ${r.rate} Hz)`, r.ms);
        }
        await page.evaluate(() => window.__w.terminate());
        await pause(3000);
        prepared = []; spoken = false;
        await note('fil de calcul arrêté');
        baseMo = mesures.at(-1).privéeMo;   // (nouveau fil : comparé à la page après l'arrêt du premier)
        // Préparation à la demande (correction proposée) : nouveau fil, modèle relu depuis le cache du navigateur
        await page.evaluate(() => window.__start());
        { const r0 = await load(noms[0]); prepared = [noms[0]]; await note(`nouveau fil : ${noms[0]} relu du cache et préparé`, r0.ms); }
        const r = await say(noms[0]);
        spoken = true;
        await note(`nouveau fil : première phrase ${noms[0]} (${(r.n / r.rate).toFixed(1)} s)`, r.ms);
        await page.evaluate(() => window.__w.terminate());
        const tailles = await page.evaluate(() => window.__sizes);
        return { mesures, fichiersOnnxMo: Object.fromEntries(Object.entries(tailles).map(([k, v]) => [k, Math.round(v / MB * 10) / 10])) };
    } finally {
        await browser.close();
    }
}

// --- Voix dans le vrai jeu (V2) : fils de calcul et mémoire au menu, hors du menu, au retour au menu -------------------
async function voixJeu(base) {
    await verrouGpu();
    const width = 1707, height = 1000;
    const browser = await chromium.launch({ ...LAUNCH, args: LAUNCH.args.map((a) => (a.startsWith('--window-size=') ? `--window-size=${width + 20},${height + 140}` : a)) });
    try {
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.5, serviceWorkers: 'block' });
        const page = await context.newPage();
        page.on('pageerror', (e) => console.log(`pageerror : ${e.message}`));
        await page.goto(base);   // (sans ?test=1 : voix réalistes par défaut sur ordinateur, comme chez un joueur)
        await page.waitForFunction(() => { const b = document.querySelector('#mp-vol-libre'); return b?.offsetParent && !document.getElementById('menu-principal')?.hidden && window.esmeFreezes; },
            null, { timeout: LOADING, polling: 500 });
        const pids = await rendererPids(browser);
        const mesures = [];
        const note = async (etape) => {
            const workers = page.workers().filter((w) => /VoiceWorker/.test(w.url())).length;
            const voix = await page.evaluate(() => window.esmeFreezes?.().journal.memoire.voices ?? null);
            const mo = privateMB(pids);
            mesures.push({ etape, filsVoix: workers, privéeMo: mo, inventaireVoixMo: voix });
            console.log(`${etape} : ${workers} fil(s) de calcul des voix, ${mo} Mo privés (processus de rendu), poste « voix » du journal ${voix} Mo`);
        };
        await pause(20_000);
        await note('menu, 20 s après l\'ouverture');
        // (Vol libre ouvre le choix de la carte, encore dans le menu ; Continuer sur la même carte en sort : choix de
        // l'aérodrome, closeMainMenu)
        await click(page, '#mp-vol-libre');
        await pause(2000);
        await click(page, '#carte-continuer');
        await pause(25_000);
        await note('sortie du menu (Vol libre, même carte, choix de l\'aérodrome), 25 s');
        await click(page, '#aerodrome-menu');
        await pause(10_000);
        await note('retour au menu, 10 s');
        return { copie: COPIE, mesures };
    } finally {
        await browser.close();
    }
}

async function main() {
    mkdirSync(OUT, { recursive: true });
    const server = await serve(COPIE);
    const date = new Date().toISOString().replace(/[:.]/g, '-');
    try {
        if (VOIX_JEU) {
            const r = await voixJeu(server.url);
            const file = resolve(OUT, `voix-jeu-${date}.json`);
            writeFileSync(file, JSON.stringify(r, null, 2));
            console.log('->', file);
            return;
        }
        if (VOIX) {
            const r = await voix(server.url);
            const file = resolve(OUT, `voix-${date}.json`);
            writeFileSync(file, JSON.stringify(r, null, 2));
            console.log(JSON.stringify(r.fichiersOnnxMo), '\n->', file);
            return;
        }
        await verrouGpu();
        let browser, context, preset;
        if (PROFIL === 'iphone') {
            browser = await webkit.launch();
            const { browserName: _nom, defaultBrowserType: _type, ...use } = iphoneUse;   // (options d'un lancement, pas d'un contexte)
            context = await browser.newContext({ ...use, baseURL: server.url });
            await context.addInitScript(iphoneInit);
            const probe = await context.newPage();
            await probe.goto(`${server.url}__page-vide`);
            preset = await probe.evaluate(async () => {
                const { pickPreset } = await import('/js/QualityAuto.js');
                const { isPhone, isTablet } = await import('/js/Device.js');
                const gl = document.createElement('canvas').getContext('webgl2');
                const ext = gl?.getExtension('WEBGL_debug_renderer_info');
                const renderer = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '') : '';
                return pickPreset({ renderer, phone: isPhone(), tablet: isTablet(), memoryGB: navigator.deviceMemory });
            });
            await probe.close();
            preset = option('preset', preset);   // (--preset : réglage choisi par le joueur sur l'iPhone)
        } else {
            const width = Number(option('largeur', 1707)), height = Number(option('hauteur', 1000)), dpr = Number(option('densite', 1.5));
            browser = await chromium.launch({ ...LAUNCH, args: LAUNCH.args.map((a) => (a.startsWith('--window-size=') ? `--window-size=${width + 20},${height + 140}` : a)) });
            context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, serviceWorkers: 'block', baseURL: server.url });
            preset = option('preset', 'ultra');
        }
        await context.addInitScript(glHooksInit);
        const page = await context.newPage();
        await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return !url.protocol.startsWith('http') || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? route.continue() : route.abort();
        });
        page.on('pageerror', (e) => console.log(`pageerror : ${e.message}`));
        try {
            const resultats = await parcours(page, server.url, preset, afficher);
            const file = resolve(OUT, `${PROFIL}-${preset}-${date}.json`);
            writeFileSync(file, JSON.stringify({ profil: PROFIL, preset, resultats, vol: resultats.vol }, null, 2));
            console.log(`\n-> ${file}`);
        } finally {
            await browser.close();
        }
    } finally {
        server.close();
    }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
