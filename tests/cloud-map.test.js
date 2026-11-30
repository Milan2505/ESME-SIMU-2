// Carte de couverture des nuages (js/CloudMap.js) : tirée du champ de la partie (même graine, même carte), elle couvre
// chaque nuage du jeu à son cœur, avec sa base et son épaisseur, et rien loin de tout nuage
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudField, densityAt, cloudBase, cloudThickness } from '../js/CloudField.js';
import { rasterizeClouds, mapAt, MAP_SIZE, ALT_MIN, ALT_RANGE, THICK_RANGE, COVER_SCALE } from '../js/CloudMap.js';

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

// Repères des tests ci-dessous : empreinte de la carte (demi-axes × COVER_SCALE), prolongée jusqu'à 1,5 fois
// (DILATE de CloudMap.js, interne : recopié ici), distances prises sur le pavage
const DILATE = 1.5;
const wrapper = (field) => { const span = 2 * field.radius; return (d) => d - Math.round(d / span) * span; };
// Rayon réduit du point (x, z) dans l'empreinte du nuage c (1 = bord de la couverture)
const reach = (field, c, x, z) => {
    const wrap = wrapper(field);
    return Math.hypot(wrap(x - c.x) / (c.rx * COVER_SCALE), wrap(z - c.z) / (c.rz * COVER_SCALE));
};
// Nuages présents dont l'empreinte prolongée touche (x, z) (marge d'un texel et demi)
const touching = (field, coverage, x, z) => {
    const margin = 1.5 * 2 * field.radius / MAP_SIZE;
    const wrap = wrapper(field);
    return field.clouds.filter((c) => c.rank <= coverage && Math.hypot(
        wrap(x - c.x) / (c.rx * COVER_SCALE * DILATE + margin), wrap(z - c.z) / (c.rz * COVER_SCALE * DILATE + margin)) < 1);
};
// Centre du texel de la carte qui contient (x, z) : mapAt lit ce texel, dont le centre peut être à une demi-diagonale
// (15 m) du point demandé ; les distances aux nuages se prennent donc là où la carte a été calculée
const texelCenter = (field, x, z) => {
    const texel = 2 * field.radius / MAP_SIZE;
    const snap = (v) => (Math.floor((v + field.radius) / texel) + 0.5) * texel - field.radius;
    return [snap(x), snap(z)];
};
const isolated = (field, coverage) => field.clouds.filter((c) => c.rank < coverage
    && field.clouds.every((o) => o === c || o.rank > coverage
        || reach(field, o, c.x, c.z) > 2 * DILATE + 0.1 && reach(field, c, o.x, o.z) > 2 * DILATE + 0.1));

// L'épaisseur de la carte est celle du jeu pour la couverture (CloudField.cloudThickness, grow compris) : au cœur
// d'un nuage seul, à un pas de quantification près (8 bits sur THICK_RANGE)
test('épaisseur de la carte = cloudThickness(c, couverture) au cœur d\'un nuage isolé', () => {
    for (const coverage of [0.5, 1, 2]) {
        const field = createCloudField(11), map = rasterizeClouds(field, coverage);
        const alone = isolated(field, coverage);
        assert.ok(alone.length > 0, `couverture ${coverage} : un nuage isolé`);
        for (const c of alone) {
            const t = mapAt(map, c.x, c.z);
            const expected = cloudThickness(c, coverage);
            assert.ok(Math.abs(t.thickness - expected) <= THICK_RANGE / 255,
                `couverture ${coverage}, nuage ${c.index} : épaisseur ${t.thickness} au lieu de ${expected}`);
            assert.ok(Math.abs(t.base - cloudBase(c)) <= ALT_RANGE / 255, `nuage ${c.index} : base ${t.base}`);
        }
    }
});

// Base et épaisseur prolongées hors de l'empreinte : juste au-delà du bord (couverture nulle), le texel garde la base
// et l'épaisseur du nuage, pour que le filtrage bilinéaire ne mélange pas la base avec ALT_MIN (traînées verticales)
test('hors de l\'empreinte, juste autour d\'un nuage : couverture nulle, base et épaisseur du nuage', () => {
    const field = createCloudField(11), coverage = 1, map = rasterizeClouds(field, coverage);
    const alone = isolated(field, coverage);
    assert.ok(alone.length > 0);
    let checked = 0;
    for (const c of alone) {
        // Quatre points à 1,2 fois le rayon de l'empreinte (entre le bord, 1, et la fin du prolongement, 1,5)
        for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const [x, z] = texelCenter(field, c.x + ux * 1.2 * c.rx * COVER_SCALE, c.z + uz * 1.2 * c.rz * COVER_SCALE);
            // (le texel lu est bien entre le bord de l'empreinte et la fin du prolongement)
            const r = reach(field, c, x, z);
            assert.ok(r > 1 && r < DILATE, `nuage ${c.index} : texel à ${r} fois le rayon de l'empreinte`);
            if (touching(field, coverage, x, z).some((o) => o !== c)) continue;
            const t = mapAt(map, x, z);
            assert.equal(t.cover, 0, `nuage ${c.index} : couverture ${t.cover} hors de l'empreinte`);
            assert.ok(t.base > ALT_MIN + 10, `nuage ${c.index} : base tombée à ${t.base}`);
            assert.ok(Math.abs(t.base - cloudBase(c)) <= ALT_RANGE / 255, `nuage ${c.index} : base ${t.base} au lieu de ${cloudBase(c)}`);
            assert.ok(Math.abs(t.thickness - cloudThickness(c, coverage)) <= THICK_RANGE / 255,
                `nuage ${c.index} : épaisseur ${t.thickness}`);
            checked++;
        }
    }
    assert.ok(checked >= 4, `${checked} points vérifiés`);
});

// Deux nuages qui se chevauchent : base moyennée (pondérée par la couverture), donc comprise entre leurs deux bases,
// sans saut d'une base à l'autre (parois verticales)
test('nuages qui se chevauchent : base comprise entre les deux bases', () => {
    let checked = 0;
    for (const seed of [11, 3, 5, 7]) {
        const field = createCloudField(seed), coverage = 2, map = rasterizeClouds(field, coverage);
        const present = field.clouds.filter((c) => c.rank < coverage);
        const wrap = wrapper(field);
        for (const a of present) for (const b of present) {
            if (b.index <= a.index || Math.abs(cloudBase(a) - cloudBase(b)) < 20) continue;
            // Point du segment entre les centres où les deux nuages couvrent autant (rayons réduits égaux, < 0,7),
            // mesurés au centre du texel lu
            const dx = wrap(b.x - a.x), dz = wrap(b.z - a.z);
            let found = null;
            for (let s = 0.05; s < 1; s += 0.01) {
                const [x, z] = texelCenter(field, a.x + dx * s, a.z + dz * s);
                const ra = reach(field, a, x, z), rb = reach(field, b, x, z);
                if (ra < 0.7 && rb < 0.7 && Math.abs(ra - rb) < 0.05) { found = [x, z]; break; }
            }
            if (!found) continue;
            // (aucun troisième nuage dans le texel)
            if (touching(field, coverage, ...found).some((o) => o !== a && o !== b)) continue;
            const t = mapAt(map, ...found);
            const lo = Math.min(cloudBase(a), cloudBase(b)), hi = Math.max(cloudBase(a), cloudBase(b));
            const q = ALT_RANGE / 255;
            assert.ok(t.base > lo + q && t.base < hi - q,
                `graine ${seed}, nuages ${a.index} et ${b.index} : base ${t.base} hors de ]${lo}, ${hi}[`);
            checked++;
        }
    }
    assert.ok(checked >= 3, `${checked} chevauchements vérifiés`);
});
