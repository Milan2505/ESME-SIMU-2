// Carte de couverture des nuages (js/CloudMap.js) : tirée du champ de la partie (même graine, même carte), elle couvre
// chaque nuage du jeu à son cœur, avec sa base et son épaisseur, et rien loin de tout nuage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudField, densityAt } from '../js/CloudField.js';
import { rasterizeClouds, mapAt } from '../js/CloudMap.js';

test('même graine et même couverture : même carte', () => {
    const a = rasterizeClouds(createCloudField(3), 1), b = rasterizeClouds(createCloudField(3), 1);
    assert.deepEqual(a.data, b.data);
});

test('cœur de chaque nuage du jeu couvert, base et épaisseur du nuage', () => {
    const field = createCloudField(11), coverage = 1;
    const map = rasterizeClouds(field, coverage);
    for (const c of field.clouds.filter((cl) => cl.rank < coverage)) {
        const t = mapAt(map, c.x, c.z);
        assert.ok(t.cover > 0.5, `nuage ${c.index} : couverture ${t.cover}`);
        // (nuages qui se chevauchent : base et épaisseur moyennées ; le cœur de ce nuage-ci reste dans la tranche du texel)
        const core = c.y + c.ry * 0.4;
        assert.ok(core > t.base - 60 && core < t.base + t.thickness + 60, `nuage ${c.index} : cœur ${core} hors de ${t.base} + ${t.thickness}`);
        assert.ok(densityAt(field, coverage, c.x, core, c.z) > 0.5);
    }
    // Loin de tout nuage (au-dessus d'un point où le jeu n'a aucune densité sur toute la hauteur) : rien
    let empty = 0;
    for (let x = -2800; x < 2800; x += 97) {
        const z = 1234;
        let game = 0;
        for (let y = 150; y < 1100; y += 25) game = Math.max(game, densityAt(field, coverage, x, y, z));
        if (game === 0 && mapAt(map, x, z).cover === 0) empty++;
    }
    assert.ok(empty > 5, 'des zones sans nuage restent vides');
});

test('couverture plus faible : moins de ciel couvert', () => {
    const field = createCloudField(5);
    const filled = (m) => { let k = 0; for (let i = 0; i < m.data.length; i += 4) if (m.data[i]) k++; return k; };
    assert.ok(filled(rasterizeClouds(field, 2)) > 3 * filled(rasterizeClouds(field, 0.2)));
});
