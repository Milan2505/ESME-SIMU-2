// Bouffées de nuages (Clouds.js, préréglage Bas des téléphones), lot 10 de l'optimisation (11/12/2026) : envoi limité
// aux bouffées dessinées, tri repris de l'ordre précédent, bouffées hors de la zone des nuages (au-delà de uWrap +
// marge) écartées de l'envoi. Règle : aucune image changée. Vérifié ici contre l'ancien tri (recopié tel quel
// ci-dessous) : même ordre des bouffées visibles ; tableaux envoyés = ceux de l'ancien tri, mêmes valeurs dans le même
// ordre, moins des bouffées qui, à la caméra de chaque image, sont au-delà de uWrap (opacité exactement nulle dans le
// vertex shader, l.64 : rien dessiné)
import { test } from 'node:test';
import assert from 'node:assert/strict';

// (texture des bouffées : jamais chargée ici, l'image attend sans fin)
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
const { Clouds } = await import('../js/Clouds.js');
const { createCloudField } = await import('../js/CloudField.js');

const SEED = 12345;
const NAMES = ['aOffset', 'aSize', 'aShade', 'aTile', 'aRotation', 'aRank', 'aLod', 'aLight', 'aOpacity'];

// Ancien Clouds._sort (avant le lot 10), recopié à l'identique, sur son propre champ de nuages (même graine) : rend la
// liste des bouffées dessinées, chacune avec ses 11 flottants comme dans les tableaux envoyés (arrondis en 32 bits)
function oldSort(state, cx, cy, cz) {
    const { puffs, clouds, radius, coverage, detail, sun: s } = state;
    const order = [], distances = new Float32Array(puffs.length);
    const span = 2 * radius;
    for (const c of clouds) {
        c.sx = Math.round((cx - c.x) / span) * span;
        c.sz = Math.round((cz - c.z) / span) * span;
    }
    for (let i = 0; i < puffs.length; i++) {
        const p = puffs[i];
        if (p.cloud.rank > coverage || p.lod > detail) continue;
        const c = p.cloud;
        distances[i] = (c.x + p.dx + c.sx - cx) ** 2 + (c.y + p.dy - cy) ** 2 + (c.z + p.dz + c.sz - cz) ** 2;
        order.push(i);
    }
    order.sort((a, b) => distances[b] - distances[a]);
    const f = Math.fround;
    const rows = order.map((index) => {
        const p = puffs[index], c = p.cloud;
        const nx = p.dx / c.rx, ny = (p.dy - c.ry * 0.4) / c.ry, nz = p.dz / c.rz, nl = Math.hypot(nx, ny, nz) || 1;
        const light = Math.pow(Math.max(0, 0.5 + 0.5 * (nx * s.x + ny * s.y + nz * s.z) / nl), 1.5);
        return [c.x + p.dx + c.sx, c.y + p.dy, c.z + p.dz + c.sz, p.size, p.shade, p.tile, p.rotation, p.cloud.rank, p.lod,
            light, c.opacity].map(f);
    });
    return { order, rows };
}

// Bouffées envoyées par le nouveau code : [0, instanceCount) de chaque tableau
function sentRows(clouds) {
    const geometry = clouds.mesh.geometry, attr = geometry.attributes, rows = [];
    for (let i = 0; i < geometry.instanceCount; i++) {
        const o = attr.aOffset.array;
        rows.push([o[i * 3], o[i * 3 + 1], o[i * 3 + 2], ...NAMES.slice(1).map((name) => attr[name].array[i])]);
    }
    return rows;
}

// Tableaux envoyés = ancien tri moins des bouffées sans effet sur l'image : à plus de uWrap (+ 50 m, au-delà des arrondis
// en 32 bits de la carte graphique) à l'horizontale de la caméra de l'image
function assertSameImage(clouds, reference, camera, label) {
    const sent = sentRows(clouds), wrap = clouds.material.uniforms.uWrap.value;
    let k = 0, dropped = 0;
    for (const row of reference.rows) {
        if (k < sent.length && row.every((v, j) => Object.is(v, sent[k][j]))) {
            k++;
            continue;
        }
        const d = Math.hypot(row[0] - camera.x, row[2] - camera.z);
        assert.ok(d > wrap + 50, `${label} : bouffée manquante à ${d.toFixed(1)} m (zone des nuages : ${wrap} m)`);
        dropped++;
    }
    assert.equal(k, sent.length, `${label} : bouffées envoyées absentes de l'ancien tri, ou dans un autre ordre`);
    return dropped;
}

// Plages d'envoi : seulement les bouffées dessinées, une plage par tableau
function assertRanges(clouds, label) {
    const geometry = clouds.mesh.geometry;
    for (const name of NAMES) {
        const attribute = geometry.attributes[name];
        assert.deepEqual(attribute.updateRanges, [{ start: 0, count: geometry.instanceCount * attribute.itemSize }], `${label} : ${name}`);
    }
}

function setup({ coverage = 1, detail = 0.5 } = {}) {
    const clouds = new Clouds({ seed: SEED });
    const field = createCloudField(SEED);
    const state = { puffs: field.puffs, clouds: field.clouds, radius: clouds.radius, coverage, detail, sun: { x: 0, y: 1, z: 0 } };
    clouds.setDetail(detail);
    clouds.setWeather({ coverage, light: 0xffffff, dark: 0x8f9bb0 });
    return { clouds, state };
}

test('bouffées : même ordre et mêmes valeurs que l\'ancien tri le long d\'un vol (Bas, couverture 1), envoi borné', () => {
    const { clouds, state } = setup();
    const camera = { position: { x: 0, y: 1200, z: 0 } };
    let sortCamera = { x: 0, y: 0, z: 0 }, frame = 0, dropped = 0, sentTotal = 0, refTotal = 0, images = 0;
    const fly = (vx, vz, frames, dt) => {
        for (let i = 0; i < frames; i++, frame++) {
            const p = camera.position;
            p.x += vx * dt;
            p.z += vz * dt;
            p.y = 1200 + 300 * Math.sin(frame / 50);
            clouds.update(camera);
            if (frame % 10 === 0) sortCamera = { ...p };
            const reference = oldSort(state, sortCamera.x, sortCamera.y, sortCamera.z);
            assert.deepEqual(clouds._order, reference.order, `image ${frame} : ordre du tri`);
            dropped += assertSameImage(clouds, reference, p, `image ${frame}`);
            assertRanges(clouds, `image ${frame}`);
            sentTotal += clouds.mesh.geometry.instanceCount;
            refTotal += reference.rows.length;
            images++;
        }
    };
    fly(70, 20, 120, 1 / 60);        // Cessna, 60 i/s
    fly(-250, 180, 120, 1 / 30);     // F-15, 30 i/s
    fly(700, -100, 80, 1 / 10);      // F-15 très vite, 10 i/s : 70 m par image, nouvelle écriture entre deux tris
    // Saut de caméra (nouveau départ) : la caméra de l'image est loin de celle du tri précédent
    camera.position.x += 9000;
    camera.position.z -= 4000;
    fly(30, 30, 30, 1 / 60);
    // Météo, qualité et soleil changés en vol (_resort : caméra du dernier tri, comme avant)
    clouds.setWeather({ coverage: 0.6, light: 0xffffff, dark: 0x8f9bb0 });
    state.coverage = 0.6;
    fly(50, 0, 20, 1 / 60);
    clouds.setDetail(1);
    state.detail = 1;
    fly(0, 60, 20, 1 / 60);
    const sun = { x: 0.6, y: 0.5, z: -0.62 };
    clouds.setLighting(sun, { x: 1, y: 1, z: 1 }, { x: 0.4, y: 0.5, z: 0.6 }, { x: 0.2, y: 0.2, z: 0.2 });
    state.sun = sun;
    fly(80, -40, 40, 1 / 60);
    // (part des bouffées écartées : environ 17 % au préréglage Bas, mesurée lors de l'audit)
    assert.ok(dropped > 0.05 * refTotal, `${dropped} bouffées écartées sur ${refTotal}`);
    assert.ok(sentTotal < refTotal && images === 430);
});

test('tri repris de l\'ordre précédent : même résultat quel que soit l\'ordre de départ, égalités de distance comprises', () => {
    const { clouds, state } = setup({ coverage: 1, detail: 1 });
    // Deux bouffées d'un même nuage au même endroit (dans les deux champs) : distances égales, départagées par l'indice
    // comme le faisait l'ancien tri stable
    const visible = clouds._order;
    const a = visible[5], cloud = clouds.puffs[a].cloud;
    const b = clouds.puffs.findIndex((p, i) => i !== a && p.cloud === cloud && visible.includes(i));
    for (const puffs of [clouds.puffs, state.puffs]) Object.assign(puffs[b], { dx: puffs[a].dx, dy: puffs[a].dy, dz: puffs[a].dz });
    const camera = { position: { x: 1500, y: 900, z: -2500 } };
    clouds._frame = 0;
    clouds.update(camera);
    const reference = oldSort(state, 1500, 900, -2500);
    assert.deepEqual(clouds._order, reference.order);
    assert.equal(reference.order.indexOf(Math.min(a, b)) + 1, reference.order.indexOf(Math.max(a, b)), 'égalité : indice croissant');
    // Ordre de départ mélangé : même tri
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = clouds._order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [clouds._order[i], clouds._order[j]] = [clouds._order[j], clouds._order[i]];
    }
    clouds._frame = 0;
    clouds.update(camera);
    assert.deepEqual(clouds._order, reference.order);
    assertSameImage(clouds, reference, camera.position, 'ordre mélangé');
});

test('aucune bouffée dessinée : aucune plage vide (elle enverrait tout le tableau)', () => {
    const { clouds } = setup();
    clouds.setWeather({ coverage: -1, light: 0xffffff, dark: 0x8f9bb0 });
    clouds.update({ position: { x: 0, y: 1000, z: 0 } });
    assert.equal(clouds.mesh.geometry.instanceCount, 0);
    for (const name of NAMES) {
        for (const range of clouds.mesh.geometry.attributes[name].updateRanges) assert.ok(range.count > 0, name);
    }
});

test('vertex shader : bouffée sous la moitié du seuil d\'alpha du fragment placée hors de l\'écran', () => {
    const { clouds } = setup();
    const { vertexShader, fragmentShader } = clouds.material;
    // (seuil du fragment inchangé : 0,01 ; sortie du vertex à 0,005, alpha du fragment <= vAlpha·uOpacity)
    assert.match(fragmentShader, /if \(alpha < 0\.01\) discard;/);
    assert.match(fragmentShader, /float alpha = \(1\.0 - \(1\.0 - a\) \* \(1\.0 - a\)\) \* vAlpha \* uOpacity;/);
    assert.match(vertexShader, /uniform float uOpacity;/);
    assert.match(vertexShader, /if \(vAlpha \* uOpacity < 0\.005\) \{\s*gl_Position = vec4\(0\.0, 0\.0, 2\.0, 1\.0\);\s*return;\s*\}\s*gl_Position = projectionMatrix \* mvPosition;/);
});
