// Safari (iPad, iPhone) plafonne la mémoire de tous les canvas d'une page réunis (quelques centaines de Mo selon
// l'appareil). Au-delà, getContext('2d') renvoie null et le canvas WebGL peut ne plus s'afficher : sur iPad, le
// panorama de l'accueil restait vide. Les grandes textures dessinées une seule fois (cadrans, sol des aérodromes,
// livrées : plus de 150 Mo de canvas) ne servent plus une fois envoyées à la carte graphique : leur canvas est
// alors réduit à 1 x 1 pixel, ce qui rend sa mémoire. La texture reste intacte dans la carte graphique.
// À ne pas utiliser pour une texture redessinée ensuite (needsUpdate) : elle serait renvoyée vide.
// Perte du contexte WebGL : ces textures reviennent vides (leur canvas n'a plus d'image). releasedTextures() dit
// combien sont encore en service : simulator.js recharge alors proprement la page au retour du contexte (journalisé),
// au lieu de continuer avec un tableau de bord, un sol ou une livrée unis
let liveReleased = 0;
const waiting = new Set();   // textures pas encore envoyées (leur canvas occupe encore la mémoire ; voir uploadWaiting)
let eager = false;

function releaseAfterUpload(texture) {
    const previous = texture.onUpdate;
    if (eager) {
        waiting.add(texture);
        texture.addEventListener('dispose', () => waiting.delete(texture), { once: true });
    }
    texture.onUpdate = (t) => {
        previous?.(t);
        const canvas = texture.image;
        if (!canvas || texture.userData.canvasReleased) return;
        if (!(canvas instanceof HTMLCanvasElement || (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas))) return;
        texture.userData.canvasReleased = true;
        waiting.delete(texture);
        canvas.width = canvas.height = 1;
        liveReleased++;
        texture.addEventListener('dispose', () => { liveReleased--; }, { once: true });
    };
    return texture;
}

function releasedTextures() {
    return liveReleased;
}

// Appareils à mémoire comptée (iPhone, iPad) : textures en attente envoyées tout de suite à la carte graphique, ce qui
// rend leur canvas aussitôt (sinon, cadrans et livrées attendaient leur première image, en vol : ~60 Mo de canvas au menu,
// ajoutés aux textures déjà envoyées). Même mémoire graphique au bout du compte, seulement plus tôt. enableEagerUpload :
// à appeler avant de créer ces textures (simulator.js, au lancement) ; uploadWaiting : régulièrement (chaque seconde)
function enableEagerUpload() {
    eager = true;
}

function uploadWaiting(renderer) {
    if (!waiting.size || renderer.getContext().isContextLost()) return;
    for (const texture of [...waiting]) {
        waiting.delete(texture);
        if (texture.userData.canvasReleased || !texture.image?.width) continue;
        try { renderer.initTexture(texture); } catch { /* réessayé à sa première image */ }
    }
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
    for (const image of resized.keys()) image.close?.();
    return count;
}

export { releaseAfterUpload, releasedTextures, enableEagerUpload, uploadWaiting, shrinkCanvas, capTextureSize };
