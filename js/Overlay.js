// Objets dessinés APRÈS les nuages volumiques (audit du 30/11/2026) : étiquettes des autres joueurs, croix de visée,
// repères des leçons, halos et faisceaux des feux, fumées, feux, éclairs et traînées des armes. Transparents sans écriture
// de profondeur, ils manquent dans la profondeur de la scène que lit la passe des nuages : celle-ci les recouvrait comme
// s'ils étaient au fond (devant un nuage, l'étiquette d'un avion ou la fumée d'un missile disparaissait). Rangés sur leur
// propre calque, ils sont dessinés par Graphics (OverlayPass) après les nuages, avec le test de profondeur de la scène.
// Ceux qui sont réellement derrière un nuage passent devant lui : rare (ils sont presque toujours proches), et moins
// gênant que l'inverse. Les effets posés au sol (feux de piste) n'en ont pas besoin : le sol derrière eux est à la même
// distance, la passe des nuages les traite déjà bien.
//
// Symbologie du HUD du F-15 (11/12/2026, chantier « nuages zéro défaut ») : à part, sur son propre calque (markHud), dessinée
// par Graphics (HudPass) APRÈS le lissage temporel et l'exposition, avec la caméra sans décalage. Dans OverlayPass, avant
// le TAA, sans écrire sa profondeur, elle était décalée de ±0,25 px d'une image à l'autre, mêlée à l'historique et
// reprojetée à la profondeur du décor derrière elle : HUD flou, traînée sur l'horizon en virage. Occlusion par la cabine
// (montants) gardée : chaque fragment est comparé à la profondeur de la scène (HUD_DEPTH, lue par le shader : la cible
// du HUD n'a pas de profondeur à elle).
import { Vector2 } from 'three';

export const OVERLAY_LAYER = 5;
export const HUD_LAYER = 6;
const HELD_LAYER = 31;   // (calque des objets retenus tant que leurs shaders ne sont pas prêts : voir holdMesh, simulator.js)

// Objets marqués d'un calque à part, dessinés par une passe de Graphics
function registry(layer, skip = () => false) {
    const roots = new Set();
    const inScene = new WeakSet();   // objets déjà vus dans la scène
    const setLayer = (object) => {
        object.traverse((child) => {
            if (child.layers.mask !== 1 << HELD_LAYER && !skip(child)) child.layers.set(layer);
        });
    };
    const unmark = (object) => {
        roots.delete(object);
        object.traverse((child) => { if (child.layers.mask === 1 << layer) child.layers.set(0); });
        return object;
    };
    return {
        mark(object) {
            roots.add(object);
            setLayer(object);
            return object;
        },
        unmark,
        has: (object) => roots.has(object),
        // Objets marqués visibles dans la scène (eux et tous leurs parents) ; oubli de ceux qui n'ont plus de parent
        shown(scene) {
            const shown = [];
            for (const object of roots) {
                let node = object, visible = true;
                while (node && node !== scene) {
                    if (!node.visible) visible = false;
                    node = node.parent;
                }
                if (node !== scene) {
                    // (sorti de la scène après y avoir été : oublié, rendu au calque ordinaire ; remis plus tard, il reste
                    // dessiné, avant les nuages comme avant, au lieu de rester sur un calque que plus personne ne dessine. Pas
                    // encore ajouté : gardé, marqué avant son arrivée)
                    if (inScene.has(object)) unmark(object);
                    continue;
                }
                inScene.add(object);
                if (!visible) continue;
                setLayer(object);
                shown.push(object);
            }
            return shown;
        },
    };
}

const hud = registry(HUD_LAYER);
// (un objet du HUD sous un objet marqué « après les nuages » garde son calque)
const overlay = registry(OVERLAY_LAYER, (child) => hud.has(child));

// Objet (et ses enfants, y compris ceux ajoutés plus tard) dessiné après les nuages
export const markOverlay = (object) => overlay.mark(object);

// Objet de nouveau dessiné avec la scène, avant les nuages (marque retirée ; voir simulator.js : vitres des cabines,
// après les nuages en vue cabine seulement)
export const unmarkOverlay = (object) => overlay.unmark(object);

// Objet marqué (lui-même : markOverlay)
export const isOverlay = (object) => overlay.has(object);

// Objets marqués visibles dans la scène (eux et tous leurs parents) ; oubli de ceux qui n'ont plus de parent
export const overlayRoots = (scene) => overlay.shown(scene);

// Profondeur de la scène lue par les matières du HUD (Graphics, HudPass) : texture de profondeur de la cible de la scène,
// taille d'un pixel, 1 si elle est là (sinon, pas d'occlusion)
export const HUD_DEPTH = {
    tHudSceneDepth: { value: null },
    uHudSceneTexel: { value: new Vector2(1, 1) },
    uHudSceneDepth: { value: 0 },
};
const HUD_DEPTH_GLSL = /* glsl */`
    uniform sampler2D tHudSceneDepth;
    uniform vec2 uHudSceneTexel;
    uniform float uHudSceneDepth;`;
// (fragment derrière la scène, montant de la cabine devant le verre : effacé ; même test que celui du tampon de profondeur)
const HUD_OCCLUSION_GLSL = /* glsl */`
    if (uHudSceneDepth > 0.5 && texture2D(tHudSceneDepth, gl_FragCoord.xy * uHudSceneTexel).r < gl_FragCoord.z) discard;`;
const hudDepthTest = (material) => {
    if (material.userData.hudDepth) return;
    material.userData.hudDepth = true;
    const previous = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer);
        Object.assign(shader.uniforms, HUD_DEPTH);
        shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', `${HUD_DEPTH_GLSL}\nvoid main() {${HUD_OCCLUSION_GLSL}`);
    };
    material.customProgramCacheKey = () => 'esme-hud-depth';
    material.needsUpdate = true;
};

// Symbologie du HUD : objet (et ses enfants) dessiné après le lissage temporel et l'exposition, sans décalage, sans
// historique (Graphics, HudPass) ; matières qui lisent la profondeur de la scène (occlusion par la cabine)
export function markHud(object) {
    object.traverse((child) => {
        for (const material of [child.material ?? []].flat()) hudDepthTest(material);
    });
    return hud.mark(object);
}

// Objet de la symbologie du HUD (lui-même : markHud)
export const isHud = (object) => hud.has(object);

// Objets du HUD visibles dans la scène
export const hudRoots = (scene) => hud.shown(scene);
