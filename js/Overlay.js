// Objets dessinés APRÈS les nuages volumiques (audit du 30/11/2026) : étiquettes des autres joueurs, croix de visée,
// repères des leçons, halos et faisceaux des feux, fumées, feux, éclairs et traînées des armes. Transparents sans écriture
// de profondeur, ils manquent dans la profondeur de la scène que lit la passe des nuages : celle-ci les recouvrait comme
// s'ils étaient au fond (devant un nuage, l'étiquette d'un avion ou la fumée d'un missile disparaissait). Rangés sur leur
// propre calque, ils sont dessinés par Graphics (OverlayPass) après les nuages, avec le test de profondeur de la scène.
// Ceux qui sont réellement derrière un nuage passent devant lui : rare (ils sont presque toujours proches), et moins
// gênant que l'inverse. Les effets posés au sol (feux de piste) n'en ont pas besoin : le sol derrière eux est à la même
// distance, la passe des nuages les traite déjà bien.
export const OVERLAY_LAYER = 5;
const HELD_LAYER = 31;   // (calque des objets retenus tant que leurs shaders ne sont pas prêts : voir holdMesh, simulator.js)

const roots = new Set();
const inScene = new WeakSet();   // objets déjà vus dans la scène

function setLayer(object) {
    object.traverse((child) => {
        if (child.layers.mask !== 1 << HELD_LAYER) child.layers.set(OVERLAY_LAYER);
    });
}

// Objet (et ses enfants, y compris ceux ajoutés plus tard) dessiné après les nuages
export function markOverlay(object) {
    roots.add(object);
    setLayer(object);
    return object;
}

// Objet de nouveau dessiné avec la scène, avant les nuages (marque retirée ; voir simulator.js : vitres des cabines,
// après les nuages en vue cabine seulement)
export function unmarkOverlay(object) {
    roots.delete(object);
    object.traverse((child) => { if (child.layers.mask === 1 << OVERLAY_LAYER) child.layers.set(0); });
    return object;
}

// Objet marqué (lui-même : markOverlay)
export const isOverlay = (object) => roots.has(object);

// Objets marqués visibles dans la scène (eux et tous leurs parents) ; oubli de ceux qui n'ont plus de parent
export function overlayRoots(scene) {
    const shown = [];
    for (const object of roots) {
        let node = object, visible = true;
        while (node && node !== scene) {
            if (!node.visible) visible = false;
            node = node.parent;
        }
        if (node !== scene) {
            // (sorti de la scène après y avoir été : oublié, rendu au calque ordinaire ; remis plus tard, il reste dessiné,
            // avant les nuages comme avant, au lieu de rester sur un calque que plus personne ne dessine. Pas encore
            // ajouté : gardé, marqué avant son arrivée)
            if (inScene.has(object)) {
                roots.delete(object);
                object.traverse((child) => { if (child.layers.mask === 1 << OVERLAY_LAYER) child.layers.set(0); });
            }
            continue;
        }
        inScene.add(object);
        if (!visible) continue;
        setLayer(object);
        shown.push(object);
    }
    return shown;
}
