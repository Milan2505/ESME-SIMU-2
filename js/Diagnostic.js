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
import { DataUtils, HalfFloatType } from 'three';
import { VERSION, VERSION_DATE } from './Version.js';

export const DURATION = 8;   // s

let running = false;
export const diagnosticRunning = () => running;

// Cible de rendu -> image PNG (data:) : couleur (demi-flottants ramenés en 8 bits, gamma 2,2) et, à part, canal alpha
function targetImages(renderer, target) {
    const w = target.width, h = target.height;
    const half = target.texture.type === HalfFloatType;
    const raw = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, raw);
    const value = half ? (i) => DataUtils.fromHalfFloat(raw[i]) : (i) => raw[i] / 255;
    const make = (pick) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        const image = ctx.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const src = ((h - 1 - y) * w + x) * 4, dst = (y * w + x) * 4;   // (lignes de WebGL de bas en haut)
            const [r, g, b] = pick(src);
            image.data[dst] = r; image.data[dst + 1] = g; image.data[dst + 2] = b; image.data[dst + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        return canvas.toDataURL('image/png');
    };
    const tone = (v) => Math.round(255 * Math.min(1, Math.max(0, v / (1 + v))) ** (1 / 2.2));
    return {
        size: [w, h],
        color: make((i) => [tone(value(i)), tone(value(i + 1)), tone(value(i + 2))]),
        alpha: make((i) => { const a = Math.round(255 * Math.min(1, Math.max(0, value(i + 3)))); return [a, a, a]; }),
    };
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
        reglages: { preset: ctx.settings.preset, auto: ctx.settings.auto ?? null, valeurs: { ...ctx.settings.values } },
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

export function posteInfo(renderer, graphics) {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return {
        userAgent: navigator.userAgent, platform: navigator.platform, memoireGo: navigator.deviceMemory ?? null, coeurs: navigator.hardwareConcurrency ?? null,
        ecran: { largeur: screen.width, hauteur: screen.height, densite: devicePixelRatio },
        fenetre: { largeur: innerWidth, hauteur: innerHeight }, pleinEcran: Boolean(document.fullscreenElement),
        zoomNavigateur: Math.round((outerWidth / innerWidth) * 100) / 100,
        carteGraphique: gpuName(renderer),
        vendeur: info ? gl.getParameter(info.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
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
// image, pris juste après son dessin (même tâche : le canvas WebGL n'est pas encore effacé) ; images brutes comprises
// (image du jeu, cibles de la passe des nuages). Gardé en mémoire et joint au rapport (« Envoyer le rapport »), jamais
// envoyé sur le réseau (trop gros, et l'image du jeu montre le pseudo des autres joueurs)
export function instantSnapshot({ renderer, graphics, settings }, entry, frames = []) {
    const started = performance.now();
    const shot = { image: renderer.domElement.toDataURL('image/png') };
    try {
        const clouds = graphics.clouds3d;
        if (clouds?.enabled) shot.clouds = { march: targetImages(renderer, clouds.current), resolved: targetImages(renderer, clouds.targets[clouds._index]) };
    } catch (error) { shot.cloudsError = String(error); }
    return {
        anomalie: entry, date: new Date().toISOString(), version: VERSION,
        poste: posteInfo(renderer, graphics), reglages: { preset: settings.preset, auto: settings.auto ?? null, valeurs: { ...settings.values } },
        rendu: renderInfo(renderer, graphics), images: frames, capture: shot, ms: Math.round(performance.now() - started),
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
