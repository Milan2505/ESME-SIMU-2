// Champ de nuages de la partie (js/CloudField.js) : même graine, mêmes nuages ; densité et visibilité de jeu
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudField, densityAt, transmittance, VISIBLE, FIELD, grow, cloudBase, cloudThickness } from '../js/CloudField.js';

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

// Largeurs : loi de puissance tronquée N(D) ~ D^-2 sur [minWidth, maxWidth] (cumulus de beau temps : beaucoup de
// petits, peu de grands). Médiane théorique 2 / (1/300 + 1/1500) = 500 m, part au-dessus de 1 km 12,5 %, part sous
// 600 m 62,5 %. Bornes à 4 écarts types environ du tirage de 288 nuages par graine (médiane : σ ≈ 20 m, d'où 420 à
// 580 m ; au-dessus de 1 km : σ ≈ 2 %, d'où au moins 5 % ; sous 600 m : σ ≈ 3 %, d'où plus de 50 %) : une loi
// uniforme (médiane 900 m) ou en D^-1 (médiane 671 m) échoue
test('largeurs : toutes dans [minWidth, maxWidth], beaucoup de petits et peu de grands, sur plusieurs graines', () => {
    for (const seed of [1, 2, 3, 7, 42, 99]) {
        const widths = createCloudField(seed).clouds.map((c) => c.width).sort((a, b) => a - b);
        for (const w of widths) assert.ok(w >= FIELD.minWidth && w <= FIELD.maxWidth, `graine ${seed} : largeur ${w}`);
        const median = widths[Math.floor(widths.length / 2)];
        assert.ok(median > 420 && median < 580, `graine ${seed} : médiane ${median}`);
        const big = widths.filter((w) => w > 1000).length / widths.length;
        assert.ok(big >= 0.05, `graine ${seed} : ${(big * 100).toFixed(1)} % au-dessus de 1 km`);
        // (beaucoup de petits : plus de la moitié sous 600 m, bien moins d'un quart au-dessus de 1 km)
        assert.ok(widths.filter((w) => w < 600).length / widths.length > 0.5, `graine ${seed} : trop peu de petits`);
        assert.ok(big < 0.25, `graine ${seed} : trop de grands (${big})`);
    }
});

// Base commune par graine (niveau de condensation : bases alignées des cumulus), à baseJitter près ; d'une graine à
// l'autre, une autre base, tirée dans [minBase, maxBase] (250 m) : que six bases tiennent dans 2 × baseJitter = 50 m
// n'a qu'une chance sur 600 environ (graines fixes : tirage déterministe, pas de graine choisie). Une base tirée nuage
// par nuage dans [minBase, maxBase] donnerait près de 250 m d'écart dans une graine et échouerait
test('base commune par graine, à baseJitter près, différente d\'une graine à l\'autre', () => {
    const range = (seed) => {
        const bases = createCloudField(seed).clouds.map(cloudBase);
        return [Math.min(...bases), Math.max(...bases)];
    };
    const ranges = [1, 2, 3, 7, 42, 99].map(range);
    for (const [lo, hi] of ranges) {
        assert.ok(hi - lo <= 2 * FIELD.baseJitter + 1e-9, `écart des bases ${hi - lo} m`);
        assert.ok(lo >= FIELD.minBase - FIELD.baseJitter - 1e-9 && hi <= FIELD.maxBase + FIELD.baseJitter + 1e-9);
    }
    const middles = ranges.map(([lo, hi]) => (lo + hi) / 2);
    assert.ok(Math.max(...middles) - Math.min(...middles) > 2 * FIELD.baseJitter, `bases des graines ${middles}`);
});

// Forme : épaisseur / largeur dans [minAspect, maxAspect] à une couverture de 1 (grow(1) = 1)
test('épaisseur / largeur entre minAspect et maxAspect à la couverture 1', () => {
    for (const c of createCloudField(42).clouds) {
        const aspect = cloudThickness(c, 1) / c.width;
        assert.ok(aspect >= FIELD.minAspect - 1e-9 && aspect <= FIELD.maxAspect + 1e-9, `nuage ${c.index} : ${aspect}`);
    }
});

// Épaisseur selon la météo : 0,8 par beau temps (couverture ≤ 0,3 : cumulus plats), 1 à une couverture de 1,
// croissante, plafonnée à 1,8 dès 2,5 (ciel instable : commentaire de CloudField.grow), sans saut (le sommet des
// nuages ne doit pas bondir quand la couverture de la météo change : moins de 0,01 d'écart pour 0,01 de couverture)
test('grow : 0,8 jusqu\'à 0,3, 1 à 1, croissante, plafonnée à 1,8', () => {
    for (const c of [0, 0.1, 0.2, 0.3]) assert.equal(grow(c), 0.8, `grow(${c})`);
    assert.ok(Math.abs(grow(1) - 1) < 1e-12);
    assert.ok(Math.abs(grow(2.5) - 1.8) < 1e-12, `grow(2,5) = ${grow(2.5)}`);
    assert.ok(grow(2.4) < 1.8 - 1e-3, 'plafond atteint à 2,5, pas avant');
    let previous = grow(0);
    for (let c = 0; c <= 6; c += 0.01) {
        const g = grow(c);
        assert.ok(g >= previous - 1e-12, `grow décroît à ${c}`);
        assert.ok(g - previous < 0.01, `saut de grow à ${c} : ${g - previous}`);
        assert.ok(g <= 1.8 + 1e-12, `grow(${c}) = ${g}`);
        previous = g;
    }
    assert.ok(Math.abs(grow(FIELD.maxCoverage) - 1.8) < 1e-12);
    assert.ok(Math.abs(grow(10) - 1.8) < 1e-12);
});

// La densité du jeu suit l'épaisseur de la couverture : au même point, le haut d'un nuage gonflé (couverture 4,
// grow 1,8) est dans le nuage, et vide quand le nuage est plat (couverture 0,3, grow 0,8) ; la base ne bouge pas
test('densité : le haut d\'un nuage suit l\'épaisseur de la couverture, la base reste', () => {
    const field = createCloudField(7);
    const span = 2 * field.radius;
    const wrap = (d) => d - Math.round(d / span) * span;
    // Nuage présent à 0,3 et seul au-dessus de son centre à la couverture 4
    const cloud = field.clouds.find((c) => c.rank < 0.3 && field.clouds.every((o) => o === c || o.rank > FIELD.maxCoverage
        || Math.abs(wrap(c.x - o.x)) > o.rx || Math.abs(wrap(c.z - o.z)) > o.rz));
    assert.ok(cloud, 'un nuage isolé présent à la couverture 0,3');
    const base = cloudBase(cloud);
    // Hauteur entre le sommet plat (1,4 ry × 0,8) et le sommet gonflé (1,4 ry × 1,8)
    const high = base + 1.4 * cloud.ry * 1.3;
    assert.ok(densityAt(field, 4, cloud.x, high, cloud.z) > 0.5, 'haut du nuage dense à la couverture 4');
    assert.equal(densityAt(field, 0.3, cloud.x, high, cloud.z), 0, 'même point vide à la couverture 0,3');
    // Base inchangée : premier mètre dense au même endroit aux deux couvertures
    const bottom = (coverage) => {
        for (let y = base - 30; y < base + 30; y += 0.5) if (densityAt(field, coverage, cloud.x, y, cloud.z) > 0) return y;
        return null;
    };
    assert.ok(bottom(0.3) !== null && Math.abs(bottom(0.3) - base) <= 1, `base ${bottom(0.3)} au lieu de ${base}`);
    assert.equal(bottom(4), bottom(0.3));
});

// Carte Provence (audit du 30/11/2026) : bases comptées depuis le terrain de référence (LFMA, 107 m)
test('décalage des bases : même champ, bases relevées de baseOffset', () => {
    const plain = createCloudField(7), raised = createCloudField(7, { baseOffset: 107 });
    assert.equal(plain.clouds.length, raised.clouds.length);
    for (let i = 0; i < plain.clouds.length; i += 9) {
        assert.ok(Math.abs(raised.clouds[i].y - plain.clouds[i].y - 107) < 1e-9);
        assert.equal(raised.clouds[i].x, plain.clouds[i].x);
    }
});
