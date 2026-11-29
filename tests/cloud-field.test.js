// Champ de nuages de la partie (js/CloudField.js) : même graine, mêmes nuages ; densité et visibilité de jeu
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudField, densityAt, transmittance, VISIBLE, FIELD } from '../js/CloudField.js';

test('même graine : mêmes nuages et mêmes bouffées ; autre graine : autres nuages', () => {
    const a = createCloudField(42), b = createCloudField(42), c = createCloudField(43);
    assert.equal(a.clouds.length, FIELD.count * FIELD.maxCoverage);
    const strip = (f) => JSON.stringify(f.puffs.map(({ cloud, ...p }) => ({ ...p, cloud: cloud.index })));
    assert.deepEqual(a.clouds.map(({ index, x, y, z, rx, ry, rz, rank, opacity }) => [index, x, y, z, rx, ry, rz, rank, opacity]),
        b.clouds.map(({ index, x, y, z, rx, ry, rz, rank, opacity }) => [index, x, y, z, rx, ry, rz, rank, opacity]));
    assert.equal(strip(a), strip(b));
    assert.notEqual(a.clouds[0].x, c.clouds[0].x);
});

test('densité : forte au cœur d\'un nuage présent, nulle loin de tout nuage et pour un nuage absent', () => {
    const field = createCloudField(7);
    const cloud = field.clouds.find((c) => c.rank < 1);
    const core = [cloud.x, cloud.y + cloud.ry * 0.4, cloud.z];
    assert.ok(densityAt(field, 1, ...core) > 0.8);
    assert.equal(densityAt(field, 1, cloud.x, 3000, cloud.z), 0);
    assert.equal(densityAt(field, cloud.rank - 0.01, ...core) < densityAt(field, 1, ...core), true);
    // Pavage : même nuage un côté plus loin
    const span = 2 * field.radius;
    assert.equal(densityAt(field, 1, core[0] + span, core[1], core[2] - span), densityAt(field, 1, ...core));
});

test('visibilité : cible cachée derrière un nuage, dégagée au-dessus, brume selon la visibilité météo', () => {
    const field = createCloudField(7);
    const cloud = field.clouds.filter((c) => c.rank < 1).sort((a, b) => b.rx - a.rx)[0];
    const y = cloud.y + cloud.ry * 0.4;
    assert.ok(transmittance(field, 1, { x: cloud.x - 600, y, z: cloud.z }, { x: cloud.x + 600, y, z: cloud.z }) < VISIBLE);
    assert.equal(transmittance(field, 1, { x: 0, y: 2500, z: 0 }, { x: 1000, y: 2500, z: 0 }), 1);
    // Koschmieder : à la distance de visibilité, transmittance 2 % (contraste résiduel)
    const t = transmittance(null, 0, { x: 0, y: 0, z: 0 }, { x: 5000, y: 0, z: 0 }, { visibility: 5000 });
    assert.ok(Math.abs(t - 0.02) < 0.001, `transmittance ${t}`);
    // Densité supplémentaire (nappe) : une tranche pleine de 100 m suffit à cacher
    const slab = (x, yy) => (yy > 300 && yy < 400 ? 1 : 0);
    assert.ok(transmittance(null, 0, { x: 0, y: 100, z: 0 }, { x: 0, y: 700, z: 0 }, { extra: slab }) < VISIBLE);
});
