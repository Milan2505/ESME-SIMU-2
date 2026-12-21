// Relevé de diagnostic (touche F9, 02/12/2026) : pendant DURATION secondes, tout ce qu'il faut pour comprendre un défaut
// d'image vu par un joueur, sans rien lui demander d'autre que la touche ; enregistré dans un fichier
// esme-diagnostic-<version>-<date>.json (dossier Téléchargements du navigateur). Rien n'est envoyé sur le réseau.
// Contenu :
//  - poste : écran (taille, densité), fenêtre, plein écran, navigateur, carte graphique vue par WebGL et capacités ;
//  - réglages enregistrés et préréglage ; état réel du rendu : rapport de pixels, taille de l'image calculée, lissage
//    temporel, passe des nuages (taille de sa cible, part de l'image), occlusion ambiante, préréglage automatique ;
//  - image par image : durée, rapport de pixels, vitesse, altitude, cap, vue ;
//  - captures : image du jeu juste après son dessin (début, milieu, fin) et cibles brutes de la passe des nuages (marche
//    et résolution temporelle, à leur taille réelle : leurs points et leurs bords sans agrandissement) ;
//  - journaux : journal du jeu (Journal.js), réseau (Net.js), éléments de chargement en attente.
import { HalfFloatType, UnsignedByteType } from 'three';
import { VERSION, VERSION_DATE } from './Version.js';
import { targetRows } from './SnapshotPixels.js';
import { frameBudget, SLICE_MS } from './FrameBudget.js';
import { SnapshotChannel } from './SnapshotChannel.js';

export const DURATION = 8;   // s

let running = false;
export const diagnosticRunning = () => running;

// Cible de rendu -> image PNG (data:) : couleur (demi-flottants ramenés en 8 bits, gamma 2,2) et, à part, canal alpha
// (relevé F9 seulement : relecture et encodage synchrones, à la demande du joueur ; conversion : SnapshotPixels.js)
function targetImages(renderer, target) {
    const w = target.width, h = target.height;
    const half = target.texture.type === HalfFloatType;
    const raw = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, raw);
    const color = new ImageData(w, h), alpha = new ImageData(w, h);
    targetRows(raw, w, h, half, color.data, alpha.data);
    const make = (image) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').putImageData(image, 0, 0);
        return canvas.toDataURL('image/png');
    };
    return { size: [w, h], color: make(color), alpha: make(alpha) };
}

// Lance un relevé ; ctx : { renderer, graphics, settings, journal, state(), extra() } ; onMessage(texte) ; rend le nom
// du fichier enregistré
export async function captureDiagnostic(ctx, onMessage = () => {}) {
    if (running) return null;
    running = true;
    const { renderer, graphics } = ctx;
    const frames = [], shots = [];
    const started = performance.now();
    let last = started, shotAt = [0.5, DURATION / 2, DURATION - 0.5];
    const render = graphics.render;
    onMessage(`Relevé de diagnostic (${DURATION} s) : continuez à voler comme quand le défaut se voit`);
    try {
        await new Promise((resolve) => {
            graphics.render = function (...args) {
                const result = render.apply(this, args);
                const now = performance.now(), t = (now - started) / 1000;
                const canvas = renderer.domElement;
                frames.push({ t: +t.toFixed(3), ms: +(now - last).toFixed(1), ratio: renderer.getPixelRatio(), w: canvas.width, h: canvas.height, ...ctx.state() });
                last = now;
                if (shotAt.length && t >= shotAt[0]) {
                    shotAt.shift();
                    // (juste après le dessin, dans la même tâche : le canvas WebGL n'est pas encore effacé)
                    const shot = { t: +t.toFixed(2), image: canvas.toDataURL('image/png') };
                    try {
                        const clouds = graphics.clouds3d;
                        if (clouds?.enabled) shot.clouds = { march: targetImages(renderer, clouds.current), resolved: targetImages(renderer, clouds.targets[clouds._index]) };
                    } catch (error) { shot.cloudsError = String(error); }
                    shots.push(shot);
                }
                if (t >= DURATION) resolve();
                return result;
            };
        });
    } finally {
        graphics.render = render;
        running = false;
    }
    const ms = frames.map((f) => f.ms).sort((a, b) => a - b);
    const report = {
        version: VERSION, versionDate: VERSION_DATE, date: new Date().toISOString(),
        poste: posteInfo(renderer, graphics),
        reglages: { qualite: ctx.settings.qualityText?.() ?? null, preset: ctx.settings.preset, auto: ctx.settings.auto ?? null, valeurs: { ...ctx.settings.values } },
        rendu: renderInfo(renderer, graphics),
        images: { nombre: frames.length, msMediane: ms[ms.length >> 1] ?? null, ms95: ms[Math.floor(ms.length * 0.95)] ?? null, msMax: ms.at(-1) ?? null },
        frames,
        journal: ctx.journal?.report?.() ?? null,
        ...ctx.extra?.(),
        captures: shots,
    };
    const name = downloadJson(`esme-diagnostic-${VERSION}-${report.date.slice(0, 19).replace(/[:T]/g, '-')}.json`, report);
    onMessage(`Relevé enregistré : ${name} (dossier Téléchargements)`);
    return name;
}

// Carte graphique et capacités (GPU : chaîne du pilote, technique ; ni nom ni adresse du joueur)
export function gpuName(renderer) {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}

// (carte graphique et vendeur lus une fois par contexte : chaque gl.getParameter attend que le processus de la carte
// graphique ait traité tout ce qui précède, jusqu'à 35 ms en vol sous Chromium le 19/12/2026 ; US-155, instantané)
const gpuStrings = new WeakMap();
export function posteInfo(renderer, graphics) {
    const gl = renderer.getContext();
    let strings = gpuStrings.get(gl);
    if (!strings) {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        strings = { carteGraphique: gpuName(renderer), vendeur: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) };
        if (strings.carteGraphique) gpuStrings.set(gl, strings);
    }
    return {
        userAgent: navigator.userAgent, platform: navigator.platform, memoireGo: navigator.deviceMemory ?? null, coeurs: navigator.hardwareConcurrency ?? null,
        ecran: { largeur: screen.width, hauteur: screen.height, densite: devicePixelRatio },
        fenetre: { largeur: innerWidth, hauteur: innerHeight }, pleinEcran: Boolean(document.fullscreenElement),
        zoomNavigateur: Math.round((outerWidth / innerWidth) * 100) / 100,
        carteGraphique: strings.carteGraphique, vendeur: strings.vendeur,
        webgl2: renderer.capabilities.isWebGL2, maxTexture: renderer.capabilities.maxTextureSize, maxSamples: graphics.maxSamples, demiFlottants: graphics.halfFloat,
    };
}

export function renderInfo(renderer, graphics) {
    const clouds = graphics.clouds3d;
    return {
        rapportPixels: renderer.getPixelRatio(), image: [renderer.domElement.width, renderer.domElement.height],
        resolutionAuto: graphics.autoResolution, ifsVisees: graphics.targetFps, budgetPixels: graphics.pixelBudget ?? null,
        taa: graphics.taa?.enabled ?? null, occlusion: graphics.ao?.enabled ?? null,
        nuages: clouds ? { actifs: clouds.enabled, part: clouds.scale ?? null, cible: [clouds.current.width, clouds.current.height], historique: clouds._historyValid } : null,
    };
}

// Instantané d'une anomalie grave (diagnostic en temps réel, AnomalyMonitor.js) : comme un relevé F9, mais d'une seule
// image ; images brutes comprises (image du jeu, cibles de la passe des nuages). Gardé en mémoire et joint au rapport
// (« Envoyer le rapport »), jamais envoyé sur le réseau (trop gros, et l'image du jeu montre le pseudo des autres joueurs).
// Sans figer l'image (US-155, constat du 19/12/2026 : tests/e2e/instantane-ipad.spec.js) : avant, tout était fait d'un
// bloc dans l'image (toDataURL de l'image du jeu en pleine taille, cibles des nuages relues de façon synchrone,
// converties point par point puis encodées) : 531 ms d'un bloc (image du jeu 129 ms, nuages 401 ms), image de 544 ms,
// iPad sous Chromium, RTX 5070 Ti, lancé seul ; 2 384 ms sous charge (check:full). Maintenant, dans l'image, juste après son
// dessin (même tâche : le canvas WebGL n'est pas encore effacé) : copie de l'image (createImageBitmap) et relecture
// asynchrone des deux cibles des nuages lancée (tampon de lecture et barrière, WebGL 2) ; ensuite, hors de l'image :
// contexte (poste, réglages, rendu) dans la tâche suivante, pixels lus par morceaux quand la carte graphique a fini,
// conversion et encodage PNG dans un fil de calcul (SnapshotWorker.js, créé une fois au chargement : rien n'est demandé au
// réseau pendant l'instantané) ; sans OffscreenCanvas (navigateurs plus vieux que ceux que le jeu admet ; WebKit de
// Playwright sous Windows) ou fil de calcul en échec : sur le fil principal, conversion par tranches entre les
// images (FrameBudget), PNG par canvas.toBlob (encodage synchrone sous WebKit). Même contenu qu'avant (adresses data: en PNG). Rend une promesse de l'instantané, avec : ms (travail
// sur le fil principal, toutes tranches), tranche (la plus longue, ms), duree (de la copie à la fin de l'encodage, ms),
// debut et fin (performance.now), encodage ('fil de calcul', 'fil principal', ou les deux après un repli), repli (raison,
// ou null), parties (ms par étape). Partie en échec (image, nuages) : instantané gardé, erreur dans capture.imageError
// ou capture.cloudsError. Lève une erreur si la copie de l'image ne peut même pas être lancée.
export function instantSnapshot({ renderer, graphics, settings }, entry, frames = []) {
    const debut = performance.now(), clock = sliceClock();
    const shot = {};
    // (dans l'image : une seule tranche, ses parties relevées à part ; contexte du poste et du rendu dans la tâche
    // suivante : ses lectures d'état de WebGL (gl.getParameter) attendaient que la carte graphique ait fini l'image,
    // 22 ms sous Chromium le 19/12/2026)
    const capture = clock.run('image', () => {
        const image = clock.part('copie', () => createImageBitmap(renderer.domElement));
        let clouds = null;
        try {
            const c = graphics.clouds3d;
            if (c?.enabled) clouds = clock.part('relecture', () => [readTargetAsync(renderer, c.current, clock), readTargetAsync(renderer, c.targets[c._index], clock)]);
        } catch (error) { shot.cloudsError = String(error?.message ?? error); }
        return { image, clouds };
    });
    // (échecs traités plus loin, après la tâche suivante : pas d'« unhandledrejection » d'ici là, que le diagnostic noterait)
    for (const job of [capture.image, ...(capture.clouds ?? [])]) job.catch(() => {});
    const reglages = { qualite: settings.qualityText?.() ?? null, preset: settings.preset, auto: settings.auto ?? null, valeurs: { ...settings.values } }, date = new Date().toISOString();
    return (async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const base = clock.run('contexte', () => ({ anomalie: entry, date, version: VERSION, poste: posteInfo(renderer, graphics), reglages,
            rendu: renderInfo(renderer, graphics), images: frames }));
        const encoder = snapshotEncoder(clock);
        // (une partie en échec n'emporte pas les autres : instantané gardé avec son erreur)
        const image = capture.image.then((bitmap) => encoder.run({ kind: 'image', bitmap }, [bitmap]))
            .then((url) => { shot.image = url; }, (error) => { shot.imageError = String(error?.message ?? error); });
        const clouds = capture.clouds && Promise.all(capture.clouds.map((read) => read.then((t) => encoder.run({ kind: 'cible', ...t }, [t.raw.buffer]))))
            .then(([march, resolved]) => { shot.clouds = { march, resolved }; }, (error) => { shot.cloudsError = String(error?.message ?? error); });
        await Promise.all([image, clouds]);
        const fin = performance.now();
        return { ...base, capture: shot, ms: Math.round(clock.ms), tranche: Math.round(clock.max * 10) / 10, duree: Math.round(fin - debut),
            debut: Math.round(debut), fin: Math.round(fin), encodage: encoder.mode, repli: encoder.repli,
            parties: Object.fromEntries(Object.entries(clock.parts).map(([k, v]) => [k, Math.round(v * 10) / 10])),
            // (image fautive relevée après coup, sonde de l'image lue par groupes : US-157 ; l'image capturée est celle de
            // la lecture, l'entrée garde l'instant et le contexte de l'image fautive)
            ...(entry?.imagesApres > 0 ? { note: `image relevée ${entry.imagesApres} images après l'image fautive (sonde de l'image lue par groupes)` } : {}) };
    })();
}

// Tranches de travail sur le fil principal : total et plus longue (ms) ; parts : ms par nom (tranches et parties d'une
// tranche, part)
function sliceClock() {
    const clock = {
        ms: 0, max: 0, parts: {},
        part(name, fn) {
            const start = performance.now();
            try { return fn(); } finally { clock.parts[name] = (clock.parts[name] ?? 0) + performance.now() - start; }
        },
        run(name, fn) {
            const start = performance.now();
            try { return clock.part(name, fn); } finally {
                const ms = performance.now() - start;
                clock.ms += ms;
                clock.max = Math.max(clock.max, ms);
            }
        },
    };
    return clock;
}

// Octets relus d'affilée au plus (relecture des cibles des nuages), chaque morceau lu carte graphique au repos (gpuIdle).
// Mesures du 19/12/2026 (iPad sous Chromium, RTX 5070 Ti, lancé seul, 4 instantanés par variante, alternées dans le même
// vol : tests/e2e/instantane-ipad.spec.js ESME_INSTANTANE_MESURE) :
//  - lu juste après l'image du jeu (reprise de FrameBudget) : plus longue tranche 8 à 17 ms en 1 Mo (27,7 ms vu par la
//    relecture du 19/12/2026), 8,3 à 14,7 ms en 512 Ko, 8,9 à 14,8 ms en 256 Ko, 9,2 à 14,8 ms en 128 Ko, 12 à 15 ms en
//    64 Ko (et 31,5 ms en 512 Ko, une fois sur cinq lancements seuls) : chaque getBufferSubData attend que le processus de
//    la carte graphique ait traité l'image qui vient d'être envoyée, coût fixe que des morceaux plus petits ne réduisent
//    pas (lecture au total 36 à 70 ms en 1 Mo, 302 à 566 ms en 64 Ko) ;
//  - lu carte graphique au repos : 2,6 à 5,1 ms en 2 Mo, 1,5 à 2,1 ms en 1 Mo (13 ms une fois, après 3,2 s d'essais),
//    1,6 à 4,4 ms en 512 Ko ; lecture au total ~20 ms en 1 Mo ; instantané fini en 0,4 s.
let READ_BYTES = 1 << 20;
let READ_IDLE = true;   // (morceau lu seulement carte graphique au repos : voir gpuIdle)
// (mode test : taille des morceaux et attente du repos changées pour la mesure, tests/e2e/instantane-ipad.spec.js
// ESME_INSTANTANE_MESURE)
export function setSnapshotRead({ bytes = READ_BYTES, idle = READ_IDLE } = {}) {
    READ_BYTES = Math.max(4096, bytes | 0);
    READ_IDLE = Boolean(idle);
}

// Attente du repos de la carte graphique avant de lire un morceau : barrière posée maintenant (après tout ce qui a été
// envoyé, image du jeu comprise), attendue sans bloquer, et aucune image commencée depuis ; sinon, nouvelle barrière
// (4 essais au plus, puis lecture quand même). Un getBufferSubData attend que le processus de la carte graphique ait
// traité tout ce qui le précède : lu juste après l'image du jeu (FrameBudget reprend après le dessin), il en payait le
// traitement, 8 à 31,5 ms quelle que soit la taille du morceau (mesure du 19/12/2026, voir READ_BYTES)
async function gpuIdle(gl, alive, clock) {
    for (let tries = 0; tries < 4; tries++) {
        await frameBudget.nextSlice();
        const frames = frameBudget.frames;
        const fence = clock.run('barriere', () => {
            alive();
            const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            return f;
        });
        for (;;) {
            await new Promise((resolve) => setTimeout(resolve, 1));
            const status = clock.run('barriere', () => {
                alive();
                return gl.clientWaitSync(fence, 0, 0);
            });
            if (status === gl.WAIT_FAILED) throw new Error('relecture des nuages impossible');
            if (status !== gl.TIMEOUT_EXPIRED) break;
        }
        clock.run('barriere', () => {
            alive();
            gl.deleteSync(fence);
        });
        if (frameBudget.frames === frames) return;
    }
}

// Relecture asynchrone d'une cible (WebGL 2 : tampon de lecture et barrière, comme readRenderTargetPixelsAsync de three.js,
// mais tampon délié tout de suite et lecture comptée dans les tranches) : lancée dans l'image (contenu de cette image),
// pixels lus quand la carte graphique a fini ; rend { w, h, half, raw }. Contexte perdu pendant la relecture (même rendu
// depuis : tampon et barrière sont des objets de l'ancien contexte, que plus aucun appel ne doit toucher, ni pour les
// libérer : INVALID_OPERATION « object does not belong to this context », relevée par le diagnostic ; relecture du
// 19/12/2026) : relecture abandonnée
export function readTargetAsync(renderer, target, clock) {
    const gl = renderer.getContext();
    const w = target.width, h = target.height, type = target.texture.type, half = type === HalfFloatType;
    // (lisible : 8 bits, ou demi-flottants avec l'extension qui les rend dessinables ; pas capabilities.textureTypeReadable
    // de three.js : son gl.getParameter attend la fin de l'image)
    const ext = renderer.extensions;
    if (!(type === UnsignedByteType || (half && (ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float'))))) throw new Error(`cible illisible (type ${type})`);
    const raw = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
    const framebuffer = renderer.properties.get(target).__webglFramebuffer;
    if (!framebuffer) throw new Error('cible sans tampon');
    const current = renderer.getRenderTarget();
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, raw.byteLength, gl.STREAM_READ);
    gl.readPixels(0, 0, w, h, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, current ? renderer.properties.get(current).__webglFramebuffer : null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const canvas = renderer.domElement;
    let lost = false;
    const onLost = () => { lost = true; };
    canvas?.addEventListener?.('webglcontextlost', onLost);
    const alive = () => {
        if (lost || gl.isContextLost()) {
            lost = true;
            throw new Error('contexte perdu pendant la relecture');
        }
    };
    return (async () => {
        try {
            // (barrière : la carte graphique a fini la copie)
            for (;;) {
                await new Promise((resolve) => setTimeout(resolve, 4));
                const status = clock.run('lecture', () => {
                    alive();
                    return gl.clientWaitSync(sync, 0, 0);
                });
                if (status === gl.WAIT_FAILED) throw new Error('relecture des nuages impossible');
                if (status !== gl.TIMEOUT_EXPIRED) break;
            }
            // (pixels lus par morceaux de READ_BYTES au plus, chacun dans sa tâche, l'image suivante d'abord si elle est
            // due : un getBufferSubData de toute la cible, 7,4 Mo, prenait jusqu'à 36 ms d'affilée sous Chromium ; taille : READ_BYTES)
            const bytes = raw.BYTES_PER_ELEMENT, rows = Math.max(1, Math.floor(READ_BYTES / (w * 4 * bytes)));
            for (let y = 0; y < h; y += rows) {
                if (READ_IDLE) await gpuIdle(gl, alive, clock);
                else await frameBudget.nextSlice();
                clock.run('lecture', () => {
                    alive();
                    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
                    try { gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, y * w * 4 * bytes, raw, y * w * 4, Math.min(rows, h - y) * w * 4); } finally {
                        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
                    }
                });
            }
            return { w, h, half, raw };
        } finally {
            canvas?.removeEventListener?.('webglcontextlost', onLost);
            if (!lost && !gl.isContextLost()) {
                gl.deleteBuffer(buffer);
                gl.deleteSync(sync);
            }
        }
    })();
}

// Encodage des images de l'instantané : fil de calcul (SnapshotWorker.js), créé une seule fois au chargement de la page
// (prepareSnapshotWorker, SnapshotChannel.js) ; fil pas prêt (essai en cours après WORKER_WAIT_MS, ou en échec :
// création refusée, script illisible, onerror, contexte 2D refusé dans OffscreenCanvas) ou réponse d'erreur (données
// rendues par le fil) : repli sur le fil principal, par tranches entre les images (mainEncoder), sans rien perdre ; sans
// OffscreenCanvas (Safari avant 16.4, WebKit de Playwright sous Windows) : fil principal. mode : où les images ont été
// encodées ; repli : raison du repli (null sans repli)
const WORKER_WAIT_MS = 2000;
let snapshotChannel = null;
const offscreenPng = () => typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && 'convertToBlob' in OffscreenCanvas.prototype;

// Fil de calcul des instantanés, créé une fois, au chargement de la page (js/sim/Diagnostic.js) : son script et
// SnapshotPixels.js sont chargés tant que le réseau est là (relecture du 19/12/2026 : créé à chaque anomalie, il ne se
// chargeait pas hors ligne)
export function prepareSnapshotWorker() {
    if (!snapshotChannel && offscreenPng()) {
        snapshotChannel = new SnapshotChannel(() => new Worker(new URL('./SnapshotWorker.js', import.meta.url), { type: 'module' }));
    }
    return snapshotChannel;
}
// État du fil (mode test) : { etat : attente, pret, echec ; raison } ; null sans fil (sans OffscreenCanvas)
export const snapshotWorkerState = () => (snapshotChannel ? { etat: snapshotChannel.state, raison: snapshotChannel.reason } : null);

function snapshotEncoder(clock) {
    const main = mainEncoder(clock), channel = snapshotChannel;
    const used = new Set();
    let repli = null;
    return {
        async run(message, transfer) {
            if (channel && await channel.usable(WORKER_WAIT_MS)) {
                try {
                    const result = await clock.run('envoi', () => channel.run(message, transfer));
                    used.add('fil de calcul');
                    return result;
                } catch (error) {
                    repli ??= String(error?.message ?? error);
                    if (!error?.back) throw error;
                    message = { ...message, ...error.back };
                }
            } else if (channel) repli ??= `fil de calcul des instantanés : ${channel.reason ?? 'pas prêt'}`;
            used.add('fil principal');
            return main.run(message);
        },
        get mode() { return used.size ? [...used].join(' et ') : channel?.state === 'pret' ? 'fil de calcul' : 'fil principal'; },
        get repli() { return repli; },
    };
}

function mainEncoder(clock) {
    const dataUrl = (canvas) => new Promise((resolve, reject) => clock.run('png', () => canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('encodage PNG impossible'));
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    }, 'image/png')));
    const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    return {
        async run(message) {
            if (message.kind === 'image') {
                const { bitmap } = message;
                const canvas = clock.run('dessin', () => {
                    const c = canvasOf(bitmap.width, bitmap.height);
                    c.getContext('2d').drawImage(bitmap, 0, 0);
                    bitmap.close();
                    return c;
                });
                return dataUrl(canvas);
            }
            const { w, h, half, raw } = message;
            const color = new ImageData(w, h), alpha = new ImageData(w, h);
            for (let y = 0; y < h;) {
                // (lignes converties par tranches de SLICE_MS au plus, reprises entre les images)
                clock.run('conversion', () => {
                    const start = performance.now();
                    while (y < h && performance.now() - start < SLICE_MS) {
                        const end = Math.min(h, y + 16);
                        targetRows(raw, w, h, half, color.data, alpha.data, y, end);
                        y = end;
                    }
                });
                await frameBudget.nextSlice();
            }
            const make = (image) => clock.run('conversion', () => {
                const c = canvasOf(w, h);
                c.getContext('2d').putImageData(image, 0, 0);
                return c;
            });
            return { size: [w, h], color: await dataUrl(make(color)), alpha: await dataUrl(make(alpha)) };
        },
    };
}

// Fichier JSON enregistré par le navigateur (dossier Téléchargements) ; rend son nom
export function downloadJson(name, data) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return name;
}
