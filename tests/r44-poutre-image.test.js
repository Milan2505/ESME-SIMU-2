// US-153, étape 3 (image) : bout de la poutre du R44 arraché par les pales (js/R44Tailboom.js). Le modèle 3D n'est pas
// modifié : m0__fuselage (cabine et poutre d'un seul tenant) et m0__protection sont coupés au contact par le plan du bout
// des pales (moyeu + rayon, note docs/recherches/US-153-pales-poutre.md § 3.1). Géométries lues directement dans les GLB
// (ordinateur et téléphones), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3,
} from 'three';
import { R44Tailboom, splitAtZ, R44_BOOM_CUT_Z, R44_BOOM_SPLIT } from '../js/R44Tailboom.js';
import { R44_HELI } from '../js/HeliModel.js';
import { R44_LIGHT_LAYOUT } from '../js/R44Model.js';
import { AircraftLights } from '../js/AircraftLights.js';

// Extérieur du R44 lu dans un GLB : nœuds à plat, sans transformation (repère du modèle), une primitive chacun
function r44Exterior(file) {
    const glb = readFileSync(new URL(`../asset/r44/${file}`, import.meta.url));
    const jsonLength = glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
    const bin = glb.subarray(20 + jsonLength + 8);
    const read = (accessorIndex, Type, size) => {
        const accessor = json.accessors[accessorIndex];
        const view = json.bufferViews[accessor.bufferView];
        const bytes = Type.BYTES_PER_ELEMENT * size;
        assert.ok(!view.byteStride || view.byteStride === bytes, 'données serrées');
        const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
        return new Type(bin.buffer.slice(start, start + accessor.count * bytes));
    };
    const root = new Group();
    const materials = new Map();
    for (const index of json.scenes[0].nodes) {
        const node = json.nodes[index];
        if (node.mesh == null) continue;
        assert.ok(!node.translation && !node.rotation && !node.scale && !node.matrix && !node.children, `${node.name} à plat`);
        const [primitive, ...others] = json.meshes[node.mesh].primitives;
        assert.equal(others.length, 0, `${node.name} : une primitive`);
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(read(primitive.attributes.POSITION, Float32Array, 3), 3));
        if (primitive.attributes.NORMAL != null) geometry.setAttribute('normal', new BufferAttribute(read(primitive.attributes.NORMAL, Float32Array, 3), 3));
        if (primitive.attributes.TEXCOORD_0 != null) geometry.setAttribute('uv', new BufferAttribute(read(primitive.attributes.TEXCOORD_0, Float32Array, 2), 2));
        if (primitive.indices != null) {
            assert.equal(json.accessors[primitive.indices].componentType, 5123);
            geometry.setIndex(new BufferAttribute(read(primitive.indices, Uint16Array, 1), 1));
        }
        const name = json.materials[primitive.material]?.name ?? '';
        if (!materials.has(name)) materials.set(name, Object.assign(new MeshBasicMaterial(), { name }));
        const mesh = new Mesh(geometry, materials.get(name));
        mesh.name = node.name;
        root.add(mesh);
    }
    return root;
}

// Aire totale des triangles d'une géométrie (avec ou sans index)
function area(geometry) {
    const p = geometry.attributes.position, index = geometry.index;
    const count = index ? index.count : p.count;
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    let sum = 0;
    for (let t = 0; t + 2 < count; t += 3) {
        const [i, j, k] = [0, 1, 2].map((o) => (index ? index.getX(t + o) : t + o));
        a.fromBufferAttribute(p, i);
        b.fromBufferAttribute(p, j).sub(a);
        c.fromBufferAttribute(p, k).sub(a);
        sum += b.cross(c).length() / 2;
    }
    return sum;
}
function zRange(geometry) {
    const p = geometry.attributes.position;
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < p.count; i++) {
        min = Math.min(min, p.getZ(i));
        max = Math.max(max, p.getZ(i));
    }
    return { min, max };
}
// Sommet d'un maillage dans le repère du monde
function worldVertex(mesh, i) {
    mesh.updateWorldMatrix(true, false);
    return new Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i).applyMatrix4(mesh.matrixWorld);
}

test('US-153 : plan de coupe de la poutre au bout des pales (moyeu + rayon du rotor, z = 2,81 m)', () => {
    assert.ok(Math.abs(R44_BOOM_CUT_Z - (R44_HELI.hub.z + R44_HELI.radius)) < 1e-9);
    assert.ok(Math.abs(R44_BOOM_CUT_Z - 2.812) < 0.005, `plan à ${R44_BOOM_CUT_Z.toFixed(3)} m`);
    // Feu anticollision (2,16 m) sur l'appareil ; feu blanc de queue (3,7 m) sur le morceau
    const beacon = R44_LIGHT_LAYOUT.lights.find((l) => l.kind === 'beacon');
    const tail = R44_LIGHT_LAYOUT.lights.find((l) => l.kind === 'nav' && l.color === 0xffffff);
    assert.ok(beacon.position[2] < R44_BOOM_CUT_Z && tail.position[2] > R44_BOOM_CUT_Z);
});

test('US-153 : coupe d\'une géométrie, aire conservée, chaque moitié de son côté, mêmes attributs', () => {
    for (const geometry of [new BoxGeometry(1, 1, 4, 3, 3, 7), new CylinderGeometry(0.3, 0.2, 5, 16, 9).rotateX(Math.PI / 2)]) {
        const cut = 0.37;
        const { front, rear } = splitAtZ(geometry, cut);
        assert.ok(Math.abs(area(front) + area(rear) - area(geometry)) < 1e-4 * area(geometry), 'aire conservée');
        assert.ok(zRange(front).max <= cut + 1e-6 && zRange(rear).min >= cut - 1e-6, 'moitiés de part et d\'autre du plan');
        assert.ok(area(front) > 0 && area(rear) > 0);
        for (const half of [front, rear]) {
            assert.deepEqual(Object.keys(half.attributes).sort(), Object.keys(geometry.attributes).sort());
            for (const name of Object.keys(geometry.attributes)) assert.equal(half.attributes[name].itemSize, geometry.attributes[name].itemSize);
            const n = half.attributes.normal;
            for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5, 'normales unitaires');
            assert.ok(half.attributes.position.array.every(Number.isFinite) && half.attributes.uv.array.every(Number.isFinite));
        }
    }
    // Sens des faces gardé : normale géométrique du morceau = celle du triangle d'origine
    const tri = new BufferGeometry();
    tri.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -1, 1, 0, 1, 0, 1, 1]), 3));
    tri.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    tri.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 1, 0, 1]), 2));
    const { front, rear } = splitAtZ(tri, 0);
    const facing = (g) => {
        const p = g.attributes.position, a = new Vector3().fromBufferAttribute(p, 0);
        const b = new Vector3().fromBufferAttribute(p, 1).sub(a), c = new Vector3().fromBufferAttribute(p, 2).sub(a);
        return b.cross(c).normalize();
    };
    const original = facing(tri);
    for (const half of [front, rear]) assert.ok(facing(half).dot(original) > 0.999);
    // Coordonnées de texture interpolées : milieu de l'arête (0,0,-1)-(1,0,1) en z = 0 -> uv (0,5 ; 0,5)
    const uv = front.attributes.uv, p = front.attributes.position;
    let found = false;
    for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getX(i) - 0.5) < 1e-6 && Math.abs(p.getZ(i)) < 1e-6) {
            assert.ok(Math.abs(uv.getX(i) - 0.5) < 1e-6 && Math.abs(uv.getY(i) - 0.5) < 1e-6);
            found = true;
        }
    }
    assert.ok(found);
});

for (const file of ['r44.glb', 'r44-mobile.glb']) {
    test(`US-153 : ${file}, poutre coupée au bout des pales, morceau arrière, rotor principal sur l'appareil`, () => {
        const root = r44Exterior(file);
        const tailboom = new R44Tailboom(root);
        assert.deepEqual(tailboom.split.map((s) => s.mesh.name).sort(), [...R44_BOOM_SPLIT].sort());
        const whole = tailboom.whole.map((w) => w.mesh.name).sort();
        for (const name of ['m0__derive', 'm0__pate', 'm71__rotortail', 'm72__blade', 'm73__blade']) assert.ok(whole.includes(name), `${name} part avec la poutre`);
        assert.ok(whole.every((name) => /^m0__|^m7[123]__/.test(name)), `pièces du morceau : ${whole.join(', ')}`);
        for (const s of tailboom.split) {
            const { front, rear } = splitAtZ(s.original, R44_BOOM_CUT_Z);
            assert.ok(Math.abs(area(front) + area(rear) - area(s.original)) < 1e-4 * area(s.original), `${s.mesh.name} : aire conservée`);
            assert.ok(zRange(front).max <= R44_BOOM_CUT_Z + 1e-5 && zRange(rear).min >= R44_BOOM_CUT_Z - 1e-5);
            assert.ok(area(rear) > 0.05, `${s.mesh.name} : morceau arrière non vide`);
        }
        // Cabine et poutre : l'essentiel reste sur l'appareil
        const fuselage = tailboom.split.find((s) => s.mesh.name === 'm0__fuselage').original;
        assert.ok(area(splitAtZ(fuselage, R44_BOOM_CUT_Z).front) > 3 * area(splitAtZ(fuselage, R44_BOOM_CUT_Z).rear));
        // Rien n'est touché avant le contact (même géométrie, même parent)
        for (const s of tailboom.split) assert.equal(s.mesh.geometry, s.original);
        for (const w of tailboom.whole) assert.equal(w.mesh.parent, root);
    });
}

test('US-153 : le morceau se détache sans saut, tombe, se pose au sol ; tout remis en place au départ suivant', () => {
    const world = new Group();
    const frame = new Group();
    frame.position.set(100, 300, -50);
    frame.rotation.set(0.1, 0.7, -0.2);
    world.add(frame);
    const root = r44Exterior('r44.glb');
    frame.add(root);
    const tailboom = new R44Tailboom(root);
    const fuselage = tailboom.split.find((s) => s.mesh.name === 'm0__fuselage');
    const derive = tailboom.whole.find((w) => w.mesh.name === 'm0__derive').mesh;
    const before = worldVertex(derive, 0);
    const childrenBefore = root.children.length;
    const ground = 10;
    const velocity = new Vector3(40, -5, 10);
    tailboom.sync(true, { world, velocity, delta: 0, groundAt: () => ground });
    assert.ok(tailboom.detached);
    assert.equal(tailboom.pivot.parent, world);
    assert.equal(derive.parent, tailboom.inner);
    assert.notEqual(fuselage.mesh.geometry, fuselage.original, 'avant de la poutre seulement sur l\'appareil');
    assert.equal(fuselage.mesh.material, fuselage.rearMesh.material, 'même matériau (livrée, programme de rendu)');
    assert.ok(worldVertex(derive, 0).distanceTo(before) < 1e-4, 'pas de saut au détachement');
    assert.ok(zRange(fuselage.mesh.geometry).max <= R44_BOOM_CUT_Z + 1e-5);
    // Chute : part à la vitesse de l'appareil, accélère vers le bas, tourne ; se pose sur le sol (coin le plus bas)
    const start = tailboom.pivot.position.clone();
    const q0 = tailboom.pivot.quaternion.clone();
    tailboom.sync(true, { world, velocity, delta: 0.5, groundAt: () => ground });
    const moved = tailboom.pivot.position.clone().sub(start);
    assert.ok(moved.x > 15 && moved.x < 25, `avance avec l'appareil (${moved.x.toFixed(1)} m)`);
    assert.ok(moved.y < -3, `tombe (${moved.y.toFixed(1)} m)`);
    assert.ok(tailboom.pivot.quaternion.angleTo(q0) > 0.5, 'bascule');
    for (let i = 0; i < 600 && !tailboom.landed; i++) tailboom.sync(true, { world, velocity, delta: 1 / 30, groundAt: () => ground });
    assert.ok(tailboom.landed, 'posé au sol');
    assert.ok(Math.abs(tailboom.lowest() - ground) < 1e-6, 'sur le sol, pas dedans');
    const rest = tailboom.pivot.position.clone();
    tailboom.sync(true, { world, velocity, delta: 1, groundAt: () => ground });
    assert.ok(tailboom.pivot.position.equals(rest), 'immobile une fois posé');
    tailboom.sync(true, { world, velocity, delta: 0, groundAt: () => ground, visible: false });
    assert.equal(tailboom.pivot.visible, false, 'caché avec l\'appareil (menu, choix du départ)');
    // Nouveau départ : poutre entière, morceau retiré du monde
    tailboom.sync(false, { world, velocity, delta: 0, groundAt: () => ground });
    assert.ok(!tailboom.detached);
    assert.equal(tailboom.pivot.parent, null);
    assert.equal(fuselage.mesh.geometry, fuselage.original);
    assert.equal(derive.parent, root);
    assert.equal(root.children.length, childrenBefore);
    assert.ok(worldVertex(derive, 0).distanceTo(before) < 1e-4, 'remis à sa place');
    // Deuxième contact : mêmes géométries coupées (calculées une fois)
    const front = fuselage.front;
    tailboom.sync(true, { world, velocity, delta: 0, groundAt: () => ground });
    assert.equal(fuselage.mesh.geometry, front);
    tailboom.restore();
});

test('US-153 : feu blanc de queue perdu avec la poutre, rendu au départ suivant', () => {
    // (texture du halo dessinée sur un canevas : simulé hors navigateur)
    const context = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => ((t[k] = v), true) });
    globalThis.document ??= { createElement: () => ({ getContext: () => context }) };
    const lights = new AircraftLights(new Group(), { layout: R44_LIGHT_LAYOUT });
    const tail = lights.lights.find((l) => l.kind === 'nav' && l.base.z > R44_BOOM_CUT_Z);
    assert.ok(tail);
    lights.setLost((light) => light.base.z > R44_BOOM_CUT_Z, true);
    assert.deepEqual(lights.lights.filter((l) => l.lost), [tail]);
    const camera = { position: new Vector3(0, 2, 30) };   // (derrière l'appareil : dans le secteur du feu blanc)
    lights.update(camera, 1);
    assert.equal(tail.flare.visible, false);
    lights.setLost(() => true, false);
    lights.update(camera, 2);
    assert.equal(tail.flare.visible, true);
});

test('US-153 : rotor anticouple du modèle 3D ralenti seul après la coupure (arbre coupé)', async () => {
    const source = readFileSync(new URL('../js/R44Model.js', import.meta.url), 'utf8');
    assert.match(source, /'rotors\/tail\/rpm': this\._tailRpm = heli\.tailboomCut \? this\._tailRpm \* Math\.exp\(-delta \/ 3\)/);
    const hud = readFileSync(new URL('../js/sim/HudState.js', import.meta.url), 'utf8');
    assert.match(hud, /tailboomCut: !S\.replay && S\.heliModel\.tailboomCut/);
    const sim = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(sim, /tailboom\.sync\(cut, \{/);
    assert.match(sim, /heliCockpit\.tailboom\.restore\(\)/);
});

// R44 des autres joueurs (js/RemotePlayers.js) : copiés à la demande sur l'extérieur du R44 local (setHeliTemplate,
// R44Model.cloneR44). Relecture du 19/12/2026 : une copie faite pendant que la poutre locale est coupée héritait du
// fuselage coupé, sans dérive, patin de queue ni rotor anticouple (pièces alors sous le morceau, dans le monde), pour toute
// la partie ; et la liste des ressources partagées avec le modèle local, remplie au premier départ d'un R44 distant, ne
// contenait plus, si ce départ tombait pendant la coupe, ni la géométrie d'origine du fuselage ni les pièces emportées :
// chaque départ suivant les libérait alors que le R44 local s'en sert. Copie faite sur la poutre entière, liste remplie
// dès setHeliTemplate
test('US-153 : R44 d\'un autre joueur copié pendant la coupe de la poutre locale : entier ; son départ ne libère rien du R44 local', async () => {
    const { RemotePlayers } = await import('../js/RemotePlayers.js');
    const { cloneR44, wireR44Data } = await import('../js/R44Model.js');
    const data = wireR44Data(JSON.parse(readFileSync(new URL('../asset/r44/r44-anim.json', import.meta.url), 'utf8')));
    for (const file of ['r44.glb', 'r44-mobile.glb']) {
        const world = new Group();
        const root = r44Exterior(file);
        world.add(root);
        const meshNames = (object) => {
            const names = [];
            object.traverse((o) => { if (o.isMesh) names.push(o.name); });
            return names.sort();
        };
        const intact = meshNames(root);
        // (géométries et matériaux du R44 local, avant toute coupe)
        const local = new Map();   // ressource -> nom
        root.traverse((o) => {
            if (o.geometry) local.set(o.geometry, `géométrie de ${o.name}`);
            for (const m of [o.material].flat()) if (m) local.set(m, `matériau ${m.name}`);
        });
        const tailboom = new R44Tailboom(root);
        const remote = new RemotePlayers(new Group(), { addEventListener() {}, players: new Map() });
        remote.setHeliTemplate(root, (group) => cloneR44(group, data));
        tailboom.sync(true, { world, velocity: new Vector3(), delta: 0, groundAt: () => -1e4 });
        assert.ok(tailboom.detached);
        const fuselage = tailboom.split.find((s) => s.mesh.name === 'm0__fuselage');

        // Copie faite pendant la coupe : toutes les pièces, poutre entière
        const copy = remote.heliClone(remote.heliTemplate);
        assert.deepEqual(meshNames(copy.group), intact, `${file} : pièces de la copie`);
        for (const name of ['m0__derive', 'm0__pate', 'm71__rotortail', 'm72__blade', 'm73__blade']) {
            assert.ok(copy.group.getObjectByName(name), `${file} : ${name} absent de la copie`);
        }
        assert.equal(copy.group.getObjectByName('m0__fuselage').geometry, fuselage.original, `${file} : fuselage de la copie coupé`);
        assert.equal(copy.group.getObjectByName('m0__protection').geometry, tailboom.split.find((s) => s.mesh.name === 'm0__protection').original);
        // (R44 local toujours coupé, morceau toujours dans le monde)
        assert.notEqual(fuselage.mesh.geometry, fuselage.original, `${file} : R44 local recollé par la copie`);
        assert.equal(root.getObjectByName('m0__derive'), undefined, `${file} : dérive revenue sur le R44 local`);
        assert.equal(tailboom.pivot.parent, world);

        // Départ de ce joueur pendant la coupe (premier départ d'un R44 distant) : rien du R44 local n'est libéré
        // (géométries d'origine, morceaux coupés), seulement ce qui est propre à la copie
        const disposed = [];
        const spy = (resource, name) => { resource.dispose = () => disposed.push(name); };
        for (const [resource, name] of local) spy(resource, name);
        for (const s of tailboom.split) { spy(s.front, `${s.mesh.name} coupé, avant`); spy(s.rearMesh.geometry, `${s.mesh.name} coupé, arrière`); }
        const group = new Group();
        group.add(copy.group);
        remote._release({ type: 'r44', group, model: copy.group });
        assert.deepEqual(disposed, [], `${file} : ressources du R44 local libérées`);
        tailboom.restore();
    }
});
