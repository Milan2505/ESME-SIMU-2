// Matrices du graphe de scène sans recalcul à chaque image (lot 6 de l'optimisation, js/StaticMatrices.js) : racine de
// la scène figée (plus de cascade forcée) et conteneurs fixes qui ne sont plus parcourus. Ici, une scène réduite faite
// comme celle du jeu (relief, Ville, décor ajouté pendant le vol, avion qui bouge avec des pièces animées, matrices
// écrites à la main et marquées comme FGAnimator et NightSky) est construite deux fois : l'une mise à jour comme avant
// (three.js tel quel), l'autre avec le lot 6. Après chaque image, toutes les matrices (matrix et matrixWorld) doivent
// être les mêmes au bit près. Le garde-fou du mode test ne signale rien sur la scène juste, et signale un objet figé
// déplacé sans le dire. Dans le vrai jeu : tests/e2e/matrices-figees.spec.js (garde-fou sur les 4 cartes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Matrix4, Mesh, Object3D, Scene } from 'three';
import { freezeRoot, freezeStatic, compareWithFullUpdate, installMatrixGuard } from '../js/StaticMatrices.js';

// Scène de test : rend { scene, step(frame) } ; lot6 : racine et conteneurs figés
function build(lot6) {
    const scene = new Scene();
    if (lot6) freezeRoot(scene);
    // Relief : groupe de dalles à l'identité (matrixAutoUpdate = false), eau
    const terrain = new Group();
    terrain.name = 'terrain';
    for (let i = 0; i < 20; i++) {
        const tile = new Mesh();
        tile.matrixAutoUpdate = false;
        tile.visible = i % 3 === 0;
        terrain.add(tile);
    }
    scene.add(terrain);
    // Ville : construite puis calculée (City.build), posée ensuite ; maillages fixes et instanciés automatiques
    const city = new Group();
    city.name = 'ville';
    for (let i = 0; i < 5; i++) {
        const mesh = new Mesh();
        mesh.matrixAutoUpdate = i % 2 === 0;
        city.add(mesh);
    }
    city.updateMatrixWorld(true);
    // Conteneur fixe hors de l'origine (comme un aérodrome) : sa propre matrice compte
    const placed = new Group();
    placed.position.set(1234.5, 17.25, -987.125);
    placed.rotation.set(0.1, 1.3, -0.05);
    placed.scale.setScalar(1.7);
    const inner = new Object3D();
    inner.position.set(3, 4, 5);
    inner.rotation.y = 0.7;
    placed.add(inner);
    inner.add(new Mesh());
    // Décor réaliste : vide au départ, rempli pendant le vol (enfants directs)
    const decor = new Group();
    decor.name = 'decor-realiste';
    scene.add(decor);
    if (lot6) {
        freezeStatic(terrain);
        freezeStatic(city);
        freezeStatic(placed);
        freezeStatic(decor);
    }
    scene.add(city, placed);
    // Avion : bouge, pièces animées, matrice écrite à la main et marquée (FGAnimator)
    const aircraft = new Group();
    const rudder = new Object3D();
    rudder.position.set(0, 1, 4);
    aircraft.add(rudder);
    const animated = new Object3D();
    animated.matrixAutoUpdate = false;
    aircraft.add(animated);
    const fixedPart = new Mesh();
    fixedPart.matrixAutoUpdate = false;
    fixedPart.matrix.makeTranslation(0.5, -0.25, 2);
    fixedPart.matrixWorldNeedsUpdate = true;
    aircraft.add(fixedPart);
    scene.add(aircraft);
    // Ciel de nuit : suit la caméra ; voûte tournée à la main et marquée (NightSky.setSky)
    const sky = new Group();
    const vault = new Group();
    vault.matrixAutoUpdate = false;
    sky.add(vault);
    scene.add(sky);
    // Objet fixe posé directement dans la scène (GroundLights) : identité, matrixAutoUpdate = false
    const lights = new Object3D();
    lights.matrixAutoUpdate = false;
    scene.add(lights);
    const step = (frame) => {
        const t = frame * 0.016;
        aircraft.position.set(100 + 51.4 * t, 300 + Math.sin(t), -20 * t);
        aircraft.rotation.set(0.05 * Math.sin(t), 0.3 * t, 0.2 * Math.cos(t));
        rudder.rotation.y = 0.3 * Math.sin(3 * t);
        animated.matrix.makeRotationX(t).setPosition(1, 2, 3);
        animated.matrixWorldNeedsUpdate = true;
        sky.position.set(aircraft.position.x, 0, aircraft.position.z);
        if (frame % 7 === 0) {
            vault.matrix.makeRotationY(0.001 * frame);
            vault.matrixWorldNeedsUpdate = true;
        }
        // Décor ajouté pendant le vol : automatique à l'identité, fixe à l'identité, et un enfant direct déplacé avant ajout
        if (frame === 3 || frame === 9) {
            const a = new Mesh();
            decor.add(a);
            const b = new Mesh();
            b.matrixAutoUpdate = false;
            decor.add(b);
            const c = new Mesh();
            c.position.set(frame, 2, -frame);
            decor.add(c);
        }
        for (const [i, tile] of terrain.children.entries()) tile.visible = (i + frame) % 4 === 0;
    };
    return { scene, step };
}

function matrices(scene) {
    const out = [];
    scene.traverse((o) => out.push([...o.matrix.elements], [...o.matrixWorld.elements]));
    return out;
}

test('lot 6 : mêmes matrices au bit près qu\'une mise à jour complète, image après image', () => {
    const before = build(false), after = build(true);
    for (let frame = 0; frame < 40; frame++) {
        before.step(frame);
        after.step(frame);
        before.scene.updateMatrixWorld();
        after.scene.updateMatrixWorld();
        const a = matrices(before.scene), b = matrices(after.scene);
        assert.equal(b.length, a.length);
        for (let i = 0; i < a.length; i++) {
            for (let k = 0; k < 16; k++) assert.ok(Object.is(a[i][k], b[i][k]), `image ${frame}, matrice ${i}, élément ${k}`);
        }
        assert.deepEqual(compareWithFullUpdate(after.scene).found, [], `image ${frame} : garde-fou`);
    }
});

test('lot 6 : conteneurs figés plus parcourus, enfants ajoutés calculés une fois', () => {
    const { scene, step } = build(true);
    let visits = 0;
    const terrain = scene.getObjectByName('terrain');
    for (const tile of terrain.children) {
        const update = tile.updateMatrixWorld;
        tile.updateMatrixWorld = function (force) { visits++; update.call(this, force); };
    }
    step(0);
    scene.updateMatrixWorld();
    assert.equal(visits, 20, 'premier passage : sous-arbre calculé');
    for (let frame = 1; frame < 10; frame++) {
        step(frame);
        scene.updateMatrixWorld();
    }
    assert.equal(visits, 20, 'ensuite : plus aucune visite des dalles');
    // Forcé (prepareForDisplay, updateMatrixWorld(true)) : tout est recalculé, comme avant
    scene.updateMatrixWorld(true);
    assert.equal(visits, 40);
});

test('garde-fou : objet figé déplacé sans le dire, signalé', () => {
    const { scene, step } = build(true);
    step(0);
    scene.updateMatrixWorld();
    const city = scene.getObjectByName('ville');
    // Pièce automatique déplacée dans un conteneur figé : sa matrice n'est plus recomposée
    city.children[0].position.x += 1;
    scene.updateMatrixWorld();
    const moved = compareWithFullUpdate(scene).found;
    assert.equal(moved.length, 1);
    assert.equal(moved[0].what, 'matrix');
    assert.match(moved[0].path, /ville/);
    city.children[0].position.x -= 1;
    // Matrice écrite à la main sans matrixWorldNeedsUpdate (fixe, dans un conteneur figé)
    city.children[1].matrix.makeTranslation(0, 1, 0);
    scene.updateMatrixWorld();
    const written = compareWithFullUpdate(scene).found;
    assert.equal(written.length, 1);
    assert.equal(written[0].what, 'matrixWorld');
    // Conteneur figé lui-même déplacé
    city.children[1].matrix.identity();
    scene.getObjectByName('terrain').position.y = 1;
    assert.equal(compareWithFullUpdate(scene).found[0].what, 'matrix');
});

test('garde-fou installé : un passage sur 120 comparé, écart écrit dans la console', () => {
    const { scene, step } = build(true);
    const logged = [];
    const state = installMatrixGuard(scene, { every: 120, log: { error: (m) => logged.push(m) } });
    const checks = state.checks;
    for (let frame = 0; frame < 240; frame++) {
        step(frame);
        scene.updateMatrixWorld();
    }
    assert.equal(state.checks - checks, 2);
    assert.deepEqual(logged, []);
    scene.getObjectByName('ville').children[0].position.z = 5;
    for (let frame = 240; frame < 360; frame++) {
        step(frame);
        scene.updateMatrixWorld();
    }
    assert.equal(logged.length, 1);
    assert.match(logged[0], /Garde-fou des matrices/);
    assert.ok(state.errors.length >= 1);
});

test('racine figée : identité, comme la matrice recomposée d\'une scène jamais déplacée', () => {
    const scene = new Scene();
    freezeRoot(scene);
    scene.updateMatrixWorld();
    assert.deepEqual(scene.matrix.elements, new Matrix4().elements);
    assert.deepEqual(scene.matrixWorld.elements, new Matrix4().elements);
    assert.equal(scene.matrixAutoUpdate, false);
});
