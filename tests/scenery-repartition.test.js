// Répartition des arbres refaite en vol tous les 35 m (js/Scenery.js, _layoutTrees) : même résultat que la règle
// d'origine (arbres complets les plus proches, imposteurs tournés et penchés vers la caméra du plus proche au plus loin,
// ombres près du centre de la zone d'ombres), sans trigonométrie ni objet par arbre (relevé du 10/12/2026 : une
// répartition de ~21 000 arbres par seconde de vol, jamais jouée par le banc des images, qui vole sans arbres)
// ; rochers et fleurs (js/Nature.js, layout) ; envoi à la carte graphique des seules instances dessinées (11/12/2026),
// vérifié sur le vrai WebGLAttributes de three.js : la carte graphique dessine exactement les instances réparties
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';

globalThis.document ??= { hidden: false, baseURI: 'http://localhost/', createElement: () => ({ getContext: () => ({}) }) };
const { Scenery, billboardInto } = await import('../js/Scenery.js');
const { Nature } = await import('../js/Nature.js');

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

// Carte graphique simulée : le vrai WebGLAttributes de three.js 0.174 (celui qui envoie les tampons : tableau entier sans
// plage, sinon les plages seules) sur un contexte WebGL factice qui garde une copie de chaque tampon et compte les octets
// envoyés. draw(lots) : une image, comme WebGLObjects.update (tampons d'instances de chaque lot visible mis à jour), puis
// vérifie que ce que dessine la carte graphique (les count premières instances, matrices et couleurs) est exactement le
// tableau écrit par la répartition. Avant le 11/12/2026 tout le tableau partait à chaque répartition : la carte graphique
// en avait donc une copie exacte ; mêmes instances dessinées = même image
function gpu() {
    let bound = null;
    const gl = {
        ARRAY_BUFFER: 34962, FLOAT: 5126, sent: 0,
        createBuffer: () => ({ data: null }),
        bindBuffer: (target, buffer) => { bound = buffer; },
        bufferData(target, array) {
            bound.data = array.slice();
            this.sent += array.byteLength;
        },
        // (WebGL 2 : longueur 0 = jusqu'au bout du tableau)
        bufferSubData(target, offset, array, start = 0, length = 0) {
            const n = length || array.length - start;
            bound.data.set(array.subarray(start, start + n), offset / array.BYTES_PER_ELEMENT);
            this.sent += n * array.BYTES_PER_ELEMENT;
        }
    };
    const attributes = new WebGLAttributes(gl);
    let frame = 0;
    return {
        gl,
        draw(meshes) {
            frame++;
            for (const mesh of meshes) {
                if (!mesh.visible) continue;
                for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
                    if (!attribute) continue;
                    attributes.update(attribute, gl.ARRAY_BUFFER);
                    const n = mesh.count * attribute.itemSize, sent = attributes.get(attribute).buffer.data;
                    for (let i = 0; i < n; i++) {
                        if (sent[i] !== attribute.array[i]) assert.fail(`image ${frame} : élément ${i} sur ${n} différent du tableau`);
                    }
                }
            }
        }
    };
}
const lots = (s) => s.species.flatMap((sp) => [...sp.full, sp.impostor, sp.shadow]);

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
    const s = scenery(6000), card = gpu();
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
        }
        // (instances dessinées envoyées à la carte graphique : voir gpu)
        card.draw(lots(s));
    }
});

// Envoi des instances (11/12/2026) : seulement les count premières de chaque lot (plage d'envoi), rien pour un lot vide.
// Avant : tout le tableau de chaque lot à chaque répartition (imposteurs : tous les arbres de l'espèce), ~3 Mo par
// répartition, ~20 Mo/s au F-15, même à 5 000 m sans un arbre à portée
test('envoi des instances : la carte graphique dessine exactement les instances réparties, sans envoyer le reste', () => {
    const s = scenery(6000), card = gpu();
    const all = lots(s);
    const whole = all.reduce((sum, mesh) => sum + mesh.instanceMatrix.array.byteLength, 0);
    const camera = new Vector3();
    const layout = (x, y, z) => {
        camera.set(x, y, z);
        s._lastLayout = null;
        s.update(camera, 0, camera);
    };
    layout(0, 40, 0);
    card.draw(all);   // (premier dessin : tampons créés, envoyés en entier, comme avant)
    const created = card.gl.sent;
    assert.equal(created, whole);
    // Vol : une répartition par image, ou deux entre deux images ; lots qui se vident (5 000 m : aucun arbre à portée) puis
    // se remplissent de nouveau ; densité changée
    const path = [[60, 40, 0], [120, 60, 20], [180, 300, 40], [240, 5000, 60], [300, 5000, 80], [360, 80, 100], [420, 40, 120],
        [4000, 40, 3000], [4060, 900, 3000], [0, 40, 0]];
    let before = 0;
    for (const [k, [x, y, z]] of path.entries()) {
        if (k === 6) s.density = 0.5;
        layout(x, y, z);
        if (k === 3) {
            const sent = card.gl.sent;
            card.draw(all);
            assert.ok(all.every((mesh) => mesh.count === 0));
            assert.equal(card.gl.sent, sent, '5 000 m : aucun arbre à portée, rien d\'envoyé');
            continue;
        }
        if (k % 4 === 1) continue;   // (deux répartitions avant la prochaine image)
        card.draw(all);
        before += whole;
    }
    const sent = card.gl.sent - created;
    // (ici, des arbres en vue presque partout, tous à moins de 3 600 m : un quart ; à 5 000 m, rien)
    assert.ok(sent < before / 2, `${sent} octets envoyés, ${before} avant`);
    // Lots remplis puis vidés avant l'image suivante (plage en attente envoyée telle quelle, rien de dessiné), puis
    // remplis de nouveau ; et remplis, vidés, remplis sans image entre deux
    layout(100, 40, 0);
    layout(100, 5000, 0);
    card.draw(all);
    layout(140, 40, 0);
    card.draw(all);
    layout(180, 40, 0);
    layout(180, 5000, 0);
    layout(220, 60, 0);
    card.draw(all);
    assert.ok(all.some((mesh) => mesh.count > 0));
});

// Rochers (deux niveaux de détail, avec couleurs) et fleurs de Nature.layout : mêmes instances que la règle d'origine,
// envoyées à la carte graphique sans le reste du tableau
const ROCK_NEAR = 260, ROCK_FAR = 2200, FLOWER_FAR = 230;   // (voir Nature.js)
function nature(rnd = random(3)) {
    const n = Object.create(Nature.prototype);
    const material = new MeshBasicMaterial(), place = (x, z) => new Vector3(x, 5 + rnd() * 50, z);
    const rocks = [], clumps = [];
    for (let i = 0; i < 4000; i++) {
        const position = place((rnd() * 2 - 1) * 3000, (rnd() * 2 - 1) * 3000);
        rocks.push({ shape: i % 6, position, color: new Color().setScalar(0.6 + rnd() * 0.4),
            matrix: new Matrix4().compose(position, new Quaternion().setFromAxisAngle(UP, rnd() * 6), new Vector3(1 + rnd(), 1, 1)) });
    }
    for (let i = 0; i < 3000; i++) {
        const position = place((rnd() * 2 - 1) * 500, (rnd() * 2 - 1) * 500);
        clumps.push({ shape: i % 10, position, matrix: new Matrix4().compose(position, new Quaternion(), new Vector3(1, 1, 1)) });
    }
    const rockMeshes = [...Array(6).keys()].map((shape) => [0, 1].map(() => {
        const mesh = new InstancedMesh(new BufferGeometry(), material, rocks.filter((r) => r.shape === shape).length);
        mesh.count = 0;
        mesh.setColorAt(0, new Color(1, 1, 1));
        return mesh;
    }));
    // (capacité des fleurs plus petite que le nombre de touffes d'une forme : le surplus n'est pas dessiné)
    const flowerMeshes = [...Array(10).keys()].map(() => Object.assign(new InstancedMesh(new BufferGeometry(), material, 200), { count: 0 }));
    return Object.assign(n, { rocks, clumps, rockMeshes, flowerMeshes, density: 1 });
}

test('rochers et fleurs : mêmes instances que la règle d\'origine, seules les instances dessinées envoyées', () => {
    const n = nature(), card = gpu();
    const all = [...n.rockMeshes.flat(), ...n.flowerMeshes];
    const whole = all.reduce((sum, mesh) => sum + mesh.instanceMatrix.array.byteLength + (mesh.instanceColor?.array.byteLength ?? 0), 0);
    let before = 0, created = 0;
    const path = [[0, 20, 0, 6000], [100, 40, 50, 6000], [200, 400, 50, 6000], [300, 5000, 0, 6000], [400, 80, 100, 1000],
        [450, 60, 100, 150], [-2000, 30, 0, 6000], [-2100, 30, 30, 6000], [0, 20, 0, 6000]];
    for (const [k, [x, y, z, farthest]] of path.entries()) {
        const camera = new Vector3(x, y, z);
        if (k === 5) n.density = 0.4;
        n.layout(camera, farthest);
        // Règle d'origine : rochers dans l'ordre, détaillés en deçà de ROCK_NEAR ; fleurs à portée, dans la limite du lot
        const rockFar2 = Math.min(ROCK_FAR, farthest) ** 2, flowerFar2 = Math.min(FLOWER_FAR, farthest) ** 2;
        const rocks = n.rockMeshes.map(() => [[], []]), flowers = n.flowerMeshes.map(() => []);
        for (const r of n.rocks.slice(0, Math.round(n.rocks.length * n.density))) {
            const d2 = r.position.distanceToSquared(camera);
            if (d2 <= rockFar2) rocks[r.shape][d2 < ROCK_NEAR ** 2 ? 0 : 1].push(r);
        }
        for (const c of n.clumps.slice(0, Math.round(n.clumps.length * n.density))) {
            if (c.position.distanceToSquared(camera) <= flowerFar2 && flowers[c.shape].length < 200) flowers[c.shape].push(c);
        }
        n.rockMeshes.forEach((lods, shape) => lods.forEach((mesh, lod) => {
            const want = rocks[shape][lod];
            assert.equal(mesh.count, want.length);
            want.forEach((r, i) => {
                assert.deepEqual([...mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16)], r.matrix.elements.map(Math.fround));
                assert.deepEqual([...mesh.instanceColor.array.subarray(i * 3, i * 3 + 3)], [r.color.r, r.color.g, r.color.b].map(Math.fround));
            });
        }));
        n.flowerMeshes.forEach((mesh, shape) => {
            assert.equal(mesh.count, flowers[shape].length);
            flowers[shape].forEach((c, i) => assert.deepEqual([...mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16)], c.matrix.elements.map(Math.fround)));
        });
        assert.ok(k !== 0 || (all.some((mesh) => mesh.count > 0) && n.flowerMeshes.some((mesh) => mesh.count > 0)), 'cas d\'essai trop pauvre');
        if (k === 3) assert.ok(all.every((mesh) => mesh.count === 0), '5 000 m : rien à portée');
        if (k === 6) continue;   // (deux répartitions avant la prochaine image)
        const sent = card.gl.sent;
        card.draw(all);
        if (k === 0) created = card.gl.sent;
        else if (k !== 3) before += whole;
        if (k === 3) assert.equal(card.gl.sent, sent, '5 000 m : rien d\'envoyé');
    }
    assert.equal(created, whole);
    assert.ok(card.gl.sent - created < before / 4, `${card.gl.sent - created} octets envoyés, ${before} avant`);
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
