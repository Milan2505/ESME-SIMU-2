// Matrices du graphe de scène tenues à jour sans les recalculer à chaque image (lot 6 de l'optimisation, 11/12/2026).
// three.js 0.174 : renderer.render appelle scene.updateMatrixWorld() ; la scène gardait matrixAutoUpdate = true, sa
// matrice était donc recomposée et marquée « à refaire » à chaque image, et ce marquage (force) descendait à TOUS les
// objets : chacun refaisait matrixWorld = parent × matrix, même ceux réglés matrixAutoUpdate = false (dalles du relief,
// Ville, routes, maisons) et les objets cachés. updateMatrixWorld était en tête du profil sous processeur ralenti ×3
// (~5,8 ms par image, feuille de route : enquête v653).
// - freezeRoot(scene) : la scène n'est jamais déplacée (aucune écriture de sa position, rotation ou échelle) ; sa matrice
//   reste l'identité, plus de cascade forcée. Les objets automatiques (matrixAutoUpdate = true) se recalculent toujours.
// - freezeStatic(conteneur) : conteneur dont rien ne bouge dans le sous-arbre (relief, Ville, routes, décor réaliste) :
//   calculé entièrement au passage suivant, puis plus parcouru du tout ; un enfant direct ajouté plus tard est calculé
//   au passage suivant (three.js add ne marque rien). Recalcul complet si on le force (updateMatrixWorld(true)) ou si sa
//   propre matrice est marquée.
// Mêmes valeurs écrites qu'avant : un objet non recalculé garde la matrice calculée par les mêmes opérations sur les
// mêmes données. Ce qui le garantit : tests/matrices-figees.test.js (scène réduite, ancien et nouveau calcul comparés au
// bit près) et, dans le vrai jeu, le garde-fou du mode test (installMatrixGuard : un passage sur 120 comparé à une mise à
// jour complète ; tests/e2e/matrices-figees.spec.js sur les 4 cartes).
import { Matrix4 } from 'three';

// Conteneurs figés (et la racine) : matrice locale à recomposer dans le garde-fou (ils étaient automatiques avant)
const frozen = new WeakSet();
// Objets volontairement non recalculés quand ils sont cachés (simulator.js : skipWhenHidden, avion caché) : sautés par le
// garde-fou tant qu'ils sont cachés (ils le sont déjà depuis le 26/11/2026, redevenus visibles ils sont recalculés)
const hiddenSkips = new WeakSet();

function freezeRoot(scene) {
    scene.updateMatrix();   // (identité : position, rotation et échelle d'origine)
    scene.matrixAutoUpdate = false;
    frozen.add(scene);
}

function freezeStatic(object) {
    object.updateMatrix();   // (sa matrice d'après sa position ; marquée : tout le sous-arbre est calculé au passage suivant)
    object.matrixAutoUpdate = false;
    frozen.add(object);
    const added = [];
    object.addEventListener('childadded', (event) => added.push(event.child));
    const update = object.updateMatrixWorld;
    object.updateMatrixWorld = function (force) {
        if (force || this.matrixWorldNeedsUpdate) {
            added.length = 0;
            update.call(this, force);
            return;
        }
        // Enfants arrivés depuis le dernier passage : calculés comme le ferait la cascade (parent × matrice)
        for (const child of added) if (child.parent === this) child.updateMatrixWorld(true);
        added.length = 0;
    };
    return object;
}

function skipWhenHiddenInGuard(object) {
    hiddenSkips.add(object);
}

// --- Garde-fou du mode test ----------------------------------------------------------------------------------------
// Matrices attendues d'une mise à jour complète (comme avant ce lot : la racine et les conteneurs figés recomposés,
// cascade forcée partout), calculées à côté sans rien écrire dans la scène, et comparées au bit près à celles que le jeu
// a laissées : un objet figé déplacé sans le dire (position changée, matrice écrite sans matrixWorldNeedsUpdate, enfant
// ajouté plus bas qu'un enfant direct) est signalé.
const _pool = [];
function poolMatrix(i) {
    return (_pool[i] ??= new Matrix4());
}
function sameMatrix(a, b) {
    const x = a.elements, y = b.elements;
    for (let i = 0; i < 16; i++) if (x[i] !== y[i] && !(x[i] !== x[i] && y[i] !== y[i])) return false;
    return true;
}
function pathOf(object) {
    const names = [];
    for (let o = object; o; o = o.parent) names.push(o.name || o.type);
    return names.reverse().join(' > ');
}

// Compare tout le sous-arbre de root ; rend la liste des écarts ({ path, what })
function compareWithFullUpdate(root, { limit = 20 } = {}) {
    const found = [];
    let objects = 0;
    const visit = (object, parentWorld, depth) => {
        if (hiddenSkips.has(object) && !object.visible) return;
        objects++;
        const local = poolMatrix(depth * 2), world = poolMatrix(depth * 2 + 1);
        const recompose = object.matrixAutoUpdate || frozen.has(object);
        if (recompose) local.compose(object.position, object.quaternion, object.scale);
        else local.copy(object.matrix);
        if (object.matrixWorldAutoUpdate === true) {
            if (parentWorld) world.multiplyMatrices(parentWorld, local);
            else world.copy(local);
        } else world.copy(object.matrixWorld);
        if (recompose && !sameMatrix(local, object.matrix)) found.push({ path: pathOf(object), what: 'matrix' });
        else if (!sameMatrix(world, object.matrixWorld)) found.push({ path: pathOf(object), what: 'matrixWorld' });
        if (found.length >= limit) return;
        for (const child of object.children) {
            visit(child, world, depth + 1);
            if (found.length >= limit) return;
        }
    };
    visit(root, root.parent ? root.parent.matrixWorld : null, 0);
    return { objects, found };
}

const guardState = { checks: 0, objects: 0, errors: [] };

// scene.updateMatrixWorld enveloppé : un passage sur every (le premier compris) suivi de la comparaison. Écarts :
// console.error (relevée par les tests e2e) et guardState.errors (window.__sim.matrixGuard)
function installMatrixGuard(scene, { every = 120, log = console } = {}) {
    const update = scene.updateMatrixWorld;
    let calls = 0;
    scene.updateMatrixWorld = function (force) {
        update.call(this, force);
        if (calls++ % every !== 0) return;
        const { objects, found } = compareWithFullUpdate(this);
        guardState.checks++;
        guardState.objects = objects;
        if (!found.length) return;
        for (const error of found) if (guardState.errors.length < 50) guardState.errors.push(error);
        log.error(`Garde-fou des matrices : ${found.length} objet(s) loin d'une mise à jour complète : `
            + found.slice(0, 5).map((e) => `${e.path} (${e.what})`).join(' ; '));
    };
    return guardState;
}

function matrixGuardState() {
    return guardState;
}

export { freezeRoot, freezeStatic, skipWhenHiddenInGuard, compareWithFullUpdate, installMatrixGuard, matrixGuardState };
