// Normales nulles réparées au chargement (js/Normals.js) : un sommet à normale nulle donne un point NaN à l'image quand un
// point tombe dessus (nervures d'emplanture du Cessna, pôles des verres de strobe, extrusions à coins arrondis du tableau)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, BufferAttribute, SphereGeometry, Mesh, Group } from 'three';
import { repairZeroNormals, repairObjectNormals } from '../js/Normals.js';

const zeros = (geometry) => {
    const n = geometry.attributes.normal;
    let count = 0;
    for (let i = 0; i < n.count; i++) if (n.getX(i) === 0 && n.getY(i) === 0 && n.getZ(i) === 0) count++;
    return count;
};
const unit = (geometry) => {
    const n = geometry.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-6, `sommet ${i}`);
};

test('sphère déformée puis computeVertexNormals : pôles à normale nulle, réparés vers l\'extérieur', () => {
    const geometry = new SphereGeometry(1, 28, 16);
    geometry.computeVertexNormals();   // (triangles plats aux pôles)
    const before = zeros(geometry);
    assert.ok(before > 0, 'cas de départ : normales nulles');
    assert.equal(repairZeroNormals(geometry), before);
    assert.equal(zeros(geometry), 0);
    unit(geometry);
    // Pôle nord : normale vers le haut
    const p = geometry.attributes.position, n = geometry.attributes.normal;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.9999) assert.ok(n.getY(i) > 0.9, `pôle ${i}`);
});

test('triangle seul de trois points presque alignés : normale du triangle ; aucun voisin, aucune aire : vers le haut', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 2, 1e-6, 0, 5, 5, 5, 6, 6, 6, 7, 7, 7]), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(18), 3));
    assert.equal(repairZeroNormals(geometry), 6);
    const n = geometry.attributes.normal;
    assert.ok(Math.abs(n.getZ(0)) > 0.999, 'normale du triangle presque plat (z)');
    assert.deepEqual([n.getX(3), n.getY(3), n.getZ(3)], [0, 1, 0]);
    unit(geometry);
});

test('géométrie saine inchangée ; géométrie partagée réparée une fois', () => {
    const healthy = new SphereGeometry(1, 8, 6);
    const copy = healthy.attributes.normal.array.slice();
    assert.equal(repairZeroNormals(healthy), 0);
    assert.deepEqual(healthy.attributes.normal.array, copy);
    const shared = new SphereGeometry(1, 12, 8);
    shared.computeVertexNormals();
    const broken = zeros(shared);
    assert.ok(broken > 0);
    const group = new Group();
    group.add(new Mesh(shared), new Mesh(shared), new Mesh(healthy));
    assert.equal(repairObjectNormals(group), broken, 'géométrie partagée comptée une fois');
    assert.equal(repairObjectNormals(group), 0, 'déjà réparée');
});
