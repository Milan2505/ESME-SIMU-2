// Répartition des arbres refaite en vol tous les 35 m (js/Scenery.js, _layoutTrees) : même résultat que la règle
// d'origine (arbres complets les plus proches, imposteurs tournés et penchés vers la caméra du plus proche au plus loin,
// ombres près du centre de la zone d'ombres), sans trigonométrie ni objet par arbre (relevé du 10/12/2026 : une
// répartition de ~21 000 arbres par seconde de vol, jamais jouée par le banc des images, qui vole sans arbres)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three';

globalThis.document ??= { hidden: false, baseURI: 'http://localhost/', createElement: () => ({ getContext: () => ({}) }) };
const { Scenery, billboardInto } = await import('../js/Scenery.js');

const NEAR = 100, NEAR_MAX = 12, SHADOW_RANGE = 140, SHADOW_MAX = 400, MAX_TILT = 0.7, FAR = 3600;   // (voir Scenery.js)
const UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0);

function random(seed = 1) {
    return () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

// Panneau d'origine : lacet vers la caméra autour de la verticale, puis inclinaison vers elle (MAX_TILT au plus)
function billboardReference(p, s, camera) {
    const dx = camera.x - p.x, dz = camera.z - p.z;
    const yaw = new Quaternion().setFromAxisAngle(UP, Math.atan2(dx, dz));
    const tilt = new Quaternion().setFromAxisAngle(X, -Math.min(MAX_TILT, Math.max(0, Math.atan2(camera.y - p.y, Math.hypot(dx, dz)))));
    return new Matrix4().compose(p, yaw.multiply(tilt), new Vector3(s, s, s)).elements;
}

// Décor réduit à ce que lit la répartition : 5 espèces, arbres semés sur deux zones (comme la carte Campagne)
function scenery(total, rnd = random()) {
    const s = Object.create(Scenery.prototype);
    const centers = [{ x: 0, z: 0 }, { x: 4000, z: 3000 }];
    const each = Math.round(total / 5);
    const mesh = (count) => new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), count);
    const species = [];
    for (let k = 0; k < 5; k++) {
        const matrices = [];
        for (let i = 0; i < each; i++) {
            const c = centers[i % centers.length], size = 0.5 + rnd();
            matrices.push(new Matrix4().compose(new Vector3(c.x + (rnd() * 2 - 1) * 2600, 10 + rnd() * 30, c.z + (rnd() * 2 - 1) * 2600),
                new Quaternion().setFromAxisAngle(UP, rnd() * 6.28), new Vector3(size, size, size)));
        }
        species.push({ source: { update() {} }, trees: matrices, matrices, full: [mesh(NEAR_MAX), mesh(NEAR_MAX)], impostor: mesh(each), shadow: mesh(SHADOW_MAX) });
    }
    Object.assign(s, { ready: true, group: { visible: true }, species, villages: [], scene: { fog: { far: 6000 } }, density: 1, nature: null, _lastLayout: null });
    return s;
}

// Règle d'origine, pour une espèce : indices des arbres complets, des imposteurs (dans l'ordre) et des ombres
function expected(sp, camera, shadowCenter, farthest, shown) {
    const close = [], far = [], shadow = [];
    const p = new Vector3();
    for (let i = 0; i < shown; i++) {
        p.setFromMatrixPosition(sp.matrices[i]);
        const d2 = p.distanceToSquared(camera);
        if (d2 > farthest * farthest) continue;
        if ((p.x - shadowCenter.x) ** 2 + (p.z - shadowCenter.z) ** 2 < SHADOW_RANGE ** 2 && shadow.length < SHADOW_MAX) shadow.push(i);
        (d2 < NEAR * NEAR ? close : far).push({ i, d2 });
    }
    close.sort((a, b) => a.d2 - b.d2);
    const full = close.slice(0, NEAR_MAX);
    return { full, impostors: close.slice(NEAR_MAX).concat(far.sort((a, b) => a.d2 - b.d2)), shadow };
}

const position = (array, k) => new Vector3(array[k * 16 + 12], array[k * 16 + 13], array[k * 16 + 14]);

test('panneau d\'un imposteur : même matrice que lacet puis inclinaison vers la caméra', () => {
    const rnd = random(7);
    const out = new Float32Array(32);
    let worst = 0;
    const check = (p, s, camera) => {
        billboardInto(out, 16, p.x, p.y, p.z, s, camera.x, camera.y, camera.z);
        const reference = billboardReference(p, s, camera);
        for (let e = 0; e < 16; e++) worst = Math.max(worst, Math.abs(out[16 + e] - reference[e]));
    };
    for (let n = 0; n < 5000; n++) {
        const p = new Vector3((rnd() - 0.5) * 6000, rnd() * 400, (rnd() - 0.5) * 6000);
        // (caméra au-dessous, à peine au-dessus, et bien au-dessus : inclinaison nulle, libre, puis bornée)
        check(p, 0.4 + rnd() * 1.5, new Vector3((rnd() - 0.5) * 6000, p.y + (rnd() - 0.3) * 3000 * rnd() ** 3, (rnd() - 0.5) * 6000));
    }
    // Caméra à la verticale de l'arbre, et à sa hauteur exacte
    check(new Vector3(10, 5, -20), 1, new Vector3(10, 300, -20));
    check(new Vector3(10, 5, -20), 1, new Vector3(250, 5, 90));
    // (tampon en simple précision : positions de quelques km à 2,5e-4 m près)
    assert.ok(worst < 5e-4, `écart de ${worst}`);
    assert.deepEqual([...out.subarray(0, 16)], new Array(16).fill(0), 'rien d\'écrit avant l\'indice donné');
});

test('répartition : mêmes arbres complets, imposteurs dans le même ordre, mêmes ombres que la règle d\'origine', () => {
    const s = scenery(6000);
    const camera = new Vector3(-300, 30, 100), shadowCenter = new Vector3();
    for (let step = 0; step < 12; step++) {
        camera.x += 60;
        camera.y = 30 + step * 25;
        shadowCenter.set(camera.x + 20, 12, camera.z - 15);
        s.density = step < 8 ? 1 : 0.5;
        s._lastLayout = null;
        s.update(camera, step, shadowCenter);
        for (const sp of s.species) {
            const want = expected(sp, camera, shadowCenter, FAR, Math.round(sp.trees.length * s.density));
            const [branches, leaves] = sp.full;
            assert.equal(branches.count, want.full.length);
            assert.equal(leaves.count, want.full.length);
            assert.equal(sp.impostor.count, want.impostors.length);
            assert.equal(sp.shadow.count, want.shadow.length);
            assert.ok(step > 0 || want.full.length > 0 || want.impostors.length > 100, 'cas d\'essai trop pauvre');
            // Complets : les mêmes matrices, du plus proche au plus loin, pour les branches et le feuillage
            want.full.forEach(({ i }, k) => {
                const m = sp.matrices[i].elements;
                for (const mesh of [branches, leaves]) assert.deepEqual([...mesh.instanceMatrix.array.subarray(k * 16, k * 16 + 16)], m.map(Math.fround));
            });
            // Imposteurs : du plus proche au plus loin (ex æquo au 1/16 m² : ordre libre), chacun tourné vers la caméra
            const drawn = sp.impostor.instanceMatrix.array;
            const byPlace = new Map(want.impostors.map(({ i, d2 }) => [position(sp.matrices[i].elements.map(Math.fround), 0).toArray().join(), { i, d2 }]));
            let last = -Infinity;
            for (let k = 0; k < sp.impostor.count; k++) {
                const tree = byPlace.get(position(drawn, k).toArray().join());
                assert.ok(tree, `imposteur ${k} : arbre inattendu`);
                byPlace.delete(position(drawn, k).toArray().join());
                assert.ok(tree.d2 >= last - 1 / 16, `imposteur ${k} : plus proche que le précédent`);
                last = tree.d2;
                const p = new Vector3().setFromMatrixPosition(sp.matrices[tree.i]);
                const reference = billboardReference(p, new Vector3().setFromMatrixScale(sp.matrices[tree.i]).x, camera);
                for (let e = 0; e < 16; e++) assert.ok(Math.abs(drawn[k * 16 + e] - reference[e]) < 5e-4, `imposteur ${k}, élément ${e}`);
            }
            assert.equal(byPlace.size, 0, 'tous les arbres attendus sont dessinés');
            want.shadow.forEach((i, k) => {
                assert.deepEqual([...sp.shadow.instanceMatrix.array.subarray(k * 16, k * 16 + 16)], sp.matrices[i].elements.map(Math.fround));
            });
            for (const mesh of [branches, leaves, sp.impostor, sp.shadow]) assert.ok(mesh.instanceMatrix.version > 0, 'tampon à renvoyer à la carte graphique');
        }
    }
});

test('répartition : ni angle calculé ni objet par arbre (21 000 arbres, une fois par seconde de vol)', () => {
    const s = scenery(21000);
    const camera = new Vector3(0, 60, 0);
    s.update(camera, 0, camera);   // (première fois : tableaux des positions faits)
    const { atan2 } = Math, { sort } = Array.prototype;
    let angles = 0, sorts = 0;
    Math.atan2 = (...args) => (angles++, atan2(...args));
    Array.prototype.sort = function (...args) { sorts++; return sort.apply(this, args); };
    try {
        camera.x += 40;
        s.update(camera, 1, camera);
    } finally {
        Math.atan2 = atan2;
        Array.prototype.sort = sort;
    }
    assert.ok(s.species.every((sp) => sp.impostor.count > 1000), 'des milliers d\'imposteurs en vue');
    assert.equal(angles, 0, 'atan2 par arbre');
    assert.equal(sorts, 0, 'tri de tableaux d\'objets');
});

test('répartition : pas refaite tant que la caméra n\'a pas bougé de 35 m, refaite quand la densité change', () => {
    const s = scenery(3000);
    const camera = new Vector3(0, 60, 0);
    s.update(camera, 0, camera);
    const version = () => s.species[0].impostor.instanceMatrix.version;
    const before = version();
    s.update(new Vector3(20, 60, 0), 1, new Vector3(20, 60, 0));
    assert.equal(version(), before);
    s.update(new Vector3(40, 60, 0), 2, new Vector3(40, 60, 0));
    assert.ok(version() > before);
    const count = s.species[0].impostor.count;
    s.obstacles = [];
    s.species.forEach((sp) => { sp.obstacles = []; });
    s.setDensity(0.5);
    s.update(new Vector3(40, 60, 0), 3, new Vector3(40, 60, 0));
    assert.ok(s.species[0].impostor.count < count * 0.7, 'moitié des arbres');
});
