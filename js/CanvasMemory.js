// Safari (iPad, iPhone) plafonne la mémoire de tous les canvas d'une page réunis (quelques centaines de Mo selon
// l'appareil). Au-delà, getContext('2d') renvoie null et le canvas WebGL peut ne plus s'afficher : sur iPad, le
// panorama de l'accueil restait vide. Les grandes textures dessinées une seule fois (cadrans, sol des aérodromes,
// livrées : plus de 150 Mo de canvas) ne servent plus une fois envoyées à la carte graphique : leur canvas est
// alors réduit à 1 x 1 pixel, ce qui rend sa mémoire. La texture reste intacte dans la carte graphique.
// À ne pas utiliser pour une texture redessinée ensuite (needsUpdate) : elle serait renvoyée vide.
// Perte du contexte WebGL : le canvas d'une texture libérée n'a plus d'image, elle reviendrait unie.
// - Ordinateur (keepForRestore, appelé par simulator.js) : chaque texture libérée sait se redessiner (redraw : fonction
//   qui rend un canvas neuf, même dessin ; tableau de bord, sol des aérodromes, livrées, libérés comme avant le
//   29/11/2026 : même mémoire) ; une texture sans redraw garde son canvas (Ville : comme avant le 29/11/2026). Au retour
//   du contexte, restoreReleased les redessine et les renvoie à la carte graphique, puis libère de nouveau leur canvas :
//   le vol continue.
// - iPhone / iPad : toutes libérées, rien n'est redessiné (memoryLimited : rechargement propre vers le menu, journalisé,
//   voir simulator.js). unrestorableTextures() dit combien de textures ne reviendraient pas
const released = new Set();  // textures libérées encore en service
const tracked = new Set();   // toutes les textures confiées ici, encore en service (paintedTextures : tests)
const waiting = new Set();   // textures pas encore envoyées (leur canvas occupe encore la mémoire ; voir uploadWaiting)
let eager = false;
let keep = false;

// redraw (facultatif) : () => canvas neuf, même dessin que celui d'origine (retéléversé après une perte du contexte)
function releaseAfterUpload(texture, { redraw = null } = {}) {
    const previous = texture.onUpdate;
    if (redraw) texture.userData.redraw = redraw;
    tracked.add(texture);
    const forget = () => {
        if (texture.userData.restoring) return;   // (dispose de restoreReleased : la texture reste en service)
        texture.removeEventListener('dispose', forget);
        tracked.delete(texture);
        released.delete(texture);
        waiting.delete(texture);
    };
    texture.addEventListener('dispose', forget);
    if (eager) waiting.add(texture);
    texture.onUpdate = (t) => {
        previous?.(t);
        const canvas = texture.image;
        if (!canvas || texture.userData.canvasReleased) return;
        if (!(canvas instanceof HTMLCanvasElement || (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas))) return;
        waiting.delete(texture);
        // (ordinateur : sans moyen de la redessiner, la texture garde son canvas, pour revenir après une perte du contexte)
        if (keep && !texture.userData.redraw) return;
        texture.userData.canvasReleased = true;
        canvas.width = canvas.height = 1;
        released.add(texture);
    };
    return texture;
}

// Textures libérées encore en service
function releasedTextures() {
    return released.size;
}

// Textures libérées qu'on ne sait pas redessiner (iPhone / iPad : toutes) : leur retour exige un rechargement
function unrestorableTextures() {
    let count = 0;
    for (const texture of released) if (!keep || !texture.userData.redraw) count++;
    return count;
}

// Ordinateur : textures libérées redessinables, les autres gardées (voir plus haut). À appeler avant de créer ces textures
function keepForRestore() {
    keep = true;
}

// Après le retour du contexte WebGL (three.js a recréé son état) : chaque texture libérée est redessinée et renvoyée
// tout de suite à la carte graphique, une à la fois (un seul grand canvas en mémoire), puis son canvas est de nouveau
// libéré (onUpdate). Rend { redrawn, failed, error } : failed = textures non revenues (sans redraw, dessin vide, erreur
// WebGL à l'envoi), error = la première raison
function restoreReleased(renderer) {
    let redrawn = 0, failed = 0, lastError = '';
    for (const texture of [...released]) {
        const redraw = keep ? texture.userData.redraw : null;
        if (!redraw) { failed++; continue; }
        try {
            const canvas = redraw();
            if (!canvas?.width) throw new Error('dessin vide');
            released.delete(texture);
            // Texture peut-être déjà renvoyée en 1 x 1 depuis le retour du contexte (une image dessinée avant ce
            // rattrapage) : son stockage, de taille fixe (texStorage2D), refusait l'image entière (texture restée unie).
            // Libérée de la carte graphique d'abord, recréée à la bonne taille
            // (dispose prévient aussi l'état de three.js d'avant la perte, qui efface son objet WebGL du contexte perdu :
            // INVALID_OPERATION sans effet, oubliée ici pour que la vérification de simulator.js ne lise que les vraies)
            const gl = renderer.getContext();
            texture.userData.restoring = true;
            try { texture.dispose(); } finally { texture.userData.restoring = false; }
            gl.getError();
            texture.image = canvas;
            texture.userData.canvasReleased = false;
            texture.needsUpdate = true;
            renderer.initTexture(texture);   // (envoi immédiat : onUpdate libère de nouveau le canvas)
            const error = gl.getError();
            if (error !== gl.NO_ERROR) throw new Error(`erreur WebGL 0x${error.toString(16)}`);
            if (!texture.userData.canvasReleased) throw new Error('texture non envoyée');
            redrawn++;
        } catch (error) {
            failed++;
            lastError ||= `${texture.name || 'texture'} : ${error?.message ?? error}`;
        }
    }
    return { redrawn, failed, error: lastError };
}

// Textures confiées ici, encore en service (tests : contenu relu après une perte du contexte)
function paintedTextures() {
    return [...tracked];
}

// Appareils à mémoire comptée (iPhone, iPad) : textures en attente envoyées tout de suite à la carte graphique, ce qui
// rend leur canvas aussitôt (sinon, cadrans et livrées attendaient leur première image, en vol : ~60 Mo de canvas au menu,
// ajoutés aux textures déjà envoyées). Même mémoire graphique au bout du compte, seulement plus tôt. enableEagerUpload :
// à appeler avant de créer ces textures (simulator.js, au lancement) ; uploadWaiting : régulièrement (chaque seconde)
function enableEagerUpload() {
    eager = true;
}

// Envoie les textures en attente, dans l'ordre de leur création. budgetMs (US-149) : arrêt dès que l'envoi a duré plus
// longtemps (le budget d'une tranche de FrameBudget, SLICE_MS, pour la minuterie du journal) ; une texture au moins
// est envoyée, les autres attendent l'appel suivant. Sans budget : toutes (comme avant). Rend le nombre envoyé
function uploadWaiting(renderer, { budgetMs = Infinity, now = () => performance.now() } = {}) {
    if (!waiting.size || renderer.getContext().isContextLost()) return 0;
    const start = now();
    let sent = 0;
    for (const texture of [...waiting]) {
        if (sent && now() - start > budgetMs) break;
        waiting.delete(texture);
        if (texture.userData.canvasReleased || !texture.image?.width) continue;
        try { renderer.initTexture(texture); } catch { /* réessayé à sa première image */ }
        sent++;
    }
    return sent;
}

// Textures en attente d'envoi (canvas encore en mémoire)
function waitingTextures() {
    return waiting.size;
}

// Copie réduite d'un canvas (scale < 1), le grand canvas étant rendu aussitôt (réduit à 1 x 1) : appareils à mémoire
// comptée seulement (voir Panel172). Coordonnées de texture inchangées (relatives à la taille)
function shrinkCanvas(canvas, scale) {
    if (!(scale > 0 && scale < 1)) return canvas;
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(canvas.width * scale));
    small.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = small.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, small.width, small.height);
    canvas.width = canvas.height = 1;
    return small;
}

// Textures d'images (GLB) plus grandes que max px : réduites avant leur premier envoi à la carte graphique (téléphone :
// cockpit du F-15 en 2048 -> 1024, 21 Mo -> 5 Mo). Image d'origine rendue (ImageBitmap.close). À appeler sur un objet
// chargé et pas encore dessiné. Rend le nombre de textures réduites
async function capTextureSize(root, max) {
    if (typeof createImageBitmap !== 'function') return 0;
    const textures = new Set();
    root.traverse((object) => {
        for (const material of [object.material].flat()) {
            if (!material) continue;
            for (const value of Object.values(material)) if (value?.isTexture && !value.isCanvasTexture) textures.add(value);
        }
    });
    const resized = new Map();   // image d'origine -> réduite (textures qui partagent leur image)
    let count = 0;
    for (const texture of textures) {
        const image = texture.image;
        const width = image?.naturalWidth || image?.width || 0, height = image?.naturalHeight || image?.height || 0;
        if (Math.max(width, height) <= max) continue;
        if (!resized.has(image)) {
            const scale = max / Math.max(width, height);
            const options = { resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale), resizeQuality: 'high' };
            if (texture.flipY) options.imageOrientation = 'flipY';
            resized.set(image, createImageBitmap(image, options).catch(() => null));
        }
        const small = await resized.get(image);
        if (!small) continue;
        texture.image = small;
        texture.flipY = false;   // (déjà retournée par createImageBitmap si elle devait l'être)
        texture.needsUpdate = true;
        count++;
    }
    // (seulement les images remplacées : une réduction ratée garde son image, avant le 01/12/2026 fermée : texture noire)
    for (const [image, promise] of resized) if (await promise) image.close?.();
    return count;
}

export { releaseAfterUpload, releasedTextures, unrestorableTextures, keepForRestore, restoreReleased, paintedTextures,
    enableEagerUpload, uploadWaiting, waitingTextures, shrinkCanvas, capTextureSize };
