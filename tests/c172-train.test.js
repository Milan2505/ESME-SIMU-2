// Train du Cessna (12/12/2026, docs/hangar-enquete.md, cause 3) : dans asset/c172p.glb, la roulette de nez descend 4,2 cm
// (5 cm agrandi) plus bas que les roues principales ; GROUND_Y et le modèle de vol posent l'avion sur les roues
// principales : pneu avant enfoncé de 5 cm dans le sol (hangar, piste, avions garés, autres joueurs ; relevé du
// 12/12/2026, tools/mesure-hangar.mjs : -4,9 cm, NoseWheel). buildGear (js/C172Model.js) remonte la jambe de nez entière.
// Géométries lues directement dans les GLB (sommets de position, sans textures : pas de navigateur), sur le modèle
// d'ordinateur et celui des tablettes et téléphones
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Vector3 } from 'three';
import { buildGear, GROUND_Y, AIRCRAFT_SCALE } from '../js/C172Model.js';

const GEAR_PARTS = ['NoseWheelStrut', 'NoseWheel', 'Axle', 'fairing1', 'LeftWheel', 'RightWheel', 'TopLink', 'BottomLink'];

// Maillages du train lus dans un GLB : nœuds sans transformation (repère du modèle), une primitive, sommets en float32
function gearMeshes(file) {
    const glb = readFileSync(new URL(`../asset/${file}`, import.meta.url));
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
    const bin = glb.subarray(20 + jsonLength + 8);
    const scene = new Group();
    const meshes = {};
    for (const node of json.nodes) {
        if (!GEAR_PARTS.includes(node.name) || node.mesh == null) continue;
        assert.ok(!node.translation && !node.rotation && !node.scale && !node.matrix, `${file} : ${node.name} sans transformation`);
        const [primitive, ...others] = json.meshes[node.mesh].primitives;
        assert.equal(others.length, 0, `${file} : ${node.name} en une primitive`);
        const accessor = json.accessors[primitive.attributes.POSITION];
        const view = json.bufferViews[accessor.bufferView];
        assert.equal(accessor.componentType, 5126, 'sommets en float32');
        assert.ok(!view.byteStride || view.byteStride === 12, 'sommets serrés');
        const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
        const values = new Float32Array(bin.buffer.slice(bin.byteOffset + start, bin.byteOffset + start + accessor.count * 12));
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(values, 3));
        const mesh = new Mesh(geometry);
        mesh.name = node.name;
        scene.add(mesh);
        meshes[node.name] = mesh;
    }
    return { scene, meshes };
}

// Point le plus bas (repère du modèle) des sommets d'un maillage placé dans la scène
function lowest(mesh, scene) {
    scene.updateMatrixWorld(true);
    const position = mesh.geometry.attributes.position, v = new Vector3();
    let min = Infinity;
    for (let i = 0; i < position.count; i++) min = Math.min(min, v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).y);
    return min;
}

for (const file of ['c172p.glb', 'c172p-mobile.glb']) {
    test(`${file} : roulette de nez au niveau des roues principales, sur le sol de GROUND_Y`, () => {
        const { scene, meshes } = gearMeshes(file);
        for (const name of ['NoseWheelStrut', 'NoseWheel', 'LeftWheel', 'RightWheel']) assert.ok(meshes[name], `${file} : ${name} présent`);
        const noseBefore = lowest(meshes.NoseWheel, scene);
        const mainBefore = Math.min(lowest(meshes.LeftWheel, scene), lowest(meshes.RightWheel, scene));
        // (constat d'origine : 4,2 cm plus bas dans le modèle ; s'il change, le modèle 3D a changé : revoir ce test)
        assert.ok(mainBefore - noseBefore > 0.04 && mainBefore - noseBefore < 0.045, `écart d'origine ${(mainBefore - noseBefore).toFixed(4)} m`);
        const linkBefore = meshes.BottomLink ? lowest(meshes.BottomLink, scene) : null;
        const gear = buildGear(meshes, scene);
        assert.ok(gear, 'train construit');
        const nose = lowest(meshes.NoseWheel, scene);
        const main = Math.min(lowest(meshes.LeftWheel, scene), lowest(meshes.RightWheel, scene));
        assert.ok(Math.abs(nose - main) < 0.0005, `roulette ${nose.toFixed(4)} m, roues principales ${main.toFixed(4)} m`);
        assert.ok(Math.abs(gear.lift - (mainBefore - noseBefore)) < 1e-6, 'remontée rendue');
        // Avion posé (repère avion, agrandi, décalé de MODEL_OFFSET.y) : roues principales et roulette sur le sol de GROUND_Y
        // (MODEL_OFFSET.y : GROUND_Y = (-1,326 + MODEL_OFFSET.y) × AIRCRAFT_SCALE)
        const offsetY = GROUND_Y / AIRCRAFT_SCALE + 1.326;
        assert.ok(Math.abs((nose + offsetY) * AIRCRAFT_SCALE - GROUND_Y) < 0.002, `roulette à ${((nose + offsetY) * AIRCRAFT_SCALE - GROUND_Y).toFixed(4)} m du sol`);
        // Biellettes du compas remontées avec la jambe
        if (linkBefore != null) assert.ok(Math.abs(lowest(meshes.BottomLink, scene) - linkBefore - gear.lift) < 1e-6, 'biellette basse remontée');
        // Braquage de la roulette (jusqu'à 30°, ControlSurfaces.js) : le pneu ne repasse pas sous le sol de plus de 2 mm
        const steer = gear.steer;
        for (const degrees of [-30, -15, 15, 30]) {
            steer.quaternion.setFromAxisAngle(steer.userData.axis, degrees * Math.PI / 180);
            const steered = lowest(meshes.NoseWheel, scene);
            assert.ok(steered > main - 0.002, `braquage ${degrees}° : roulette à ${((steered - main) * 100).toFixed(2)} cm des roues principales`);
        }
    });
}
