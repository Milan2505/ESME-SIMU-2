// Carte des nuages (js/CloudMap.js) : les nuages dessinés suivent les nuages du jeu (CloudField) : même densité à la
// précision de la carte près, partout (pavage compris), et rien là où le jeu n'a pas de nuage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudField } from '../js/CloudField.js';
import { rasterizeClouds, mapDensity, gameDensity } from '../js/CloudMap.js';

test('densité de la carte = densité du jeu (écart moyen < 0,05, cœurs et vides identiques)', () => {
    const field = createCloudField(11), coverage = 1;
    const map = rasterizeClouds(field, coverage);
    let sum = 0, n = 0, worstCore = 0;
    for (const c of field.clouds.filter((cl) => cl.rank < coverage).slice(0, 40)) {
        for (let k = 0; k < 30; k++) {
            const a = (k / 30) * Math.PI * 2, r = (k % 5) / 5;
            const x = c.x + Math.cos(a) * c.rx * r, z = c.z + Math.sin(a) * c.rz * r, y = c.y + c.ry * (0.1 + 0.6 * (k % 3) / 2);
            const g = gameDensity(field, coverage, x, y, z), m = mapDensity(map, x, y, z);
            sum += Math.abs(g - m);
            n++;
        }
        const core = [c.x, c.y + c.ry * 0.4, c.z];
        worstCore = Math.max(worstCore, Math.abs(gameDensity(field, coverage, ...core) - mapDensity(map, ...core)));
    }
    assert.ok(sum / n < 0.05, `écart moyen ${sum / n}`);
    assert.ok(worstCore < 0.15, `écart au cœur ${worstCore}`);
    // Pavage : un côté plus loin, même densité
    const c = field.clouds.find((cl) => cl.rank < coverage);
    const span = 2 * field.radius;
    assert.equal(mapDensity(map, c.x + span, c.y + c.ry * 0.4, c.z - span), mapDensity(map, c.x, c.y + c.ry * 0.4, c.z));
    // Au-dessus de tous les nuages : rien
    assert.equal(mapDensity(map, c.x, 3000, c.z), 0);
});

test('couverture plus faible : nuages de rang plus élevé absents de la carte', () => {
    const field = createCloudField(5);
    const low = rasterizeClouds(field, 0.2), high = rasterizeClouds(field, 2);
    const filled = (m) => { let k = 0; for (let i = 0; i < m.data.length; i += 4) if (m.data[i]) k++; return k; };
    assert.ok(filled(high) > 3 * filled(low));
});
