// Relief réel de la carte « Provence » (js/ReliefTiles.js, tuiles data/provence/relief/ faites par
// tools/provence-relief.mjs) : projection locale, codage des tuiles, interpolation, et altitudes de contrôle lues dans
// les vraies tuiles du dépôt, comparées à des valeurs de référence indépendantes du WMS qui a servi à les fabriquer
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createProjection, decodeTile, decodeTileFile, encodeTile, fromWorld, ReliefSet, sampleTile, tileHeights, toWorld } from '../js/ReliefTiles.js';

const DIR = new URL('../data/provence/relief/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const dms = (d, m, s) => d + m / 60 + s / 3600;
// ARP de LFMA, AIP France AD 2 LFMA (AIRAC 26/11/2026)
const ARP = { lat: dms(43, 30, 19), lon: dms(5, 22, 2) };

test('projection locale : origine à l\'ARP de LFMA, aller-retour au millimètre, distances et convergence', () => {
    assert.ok(Math.abs(index.projection.lat0 - ARP.lat) < 1e-9 && Math.abs(index.projection.lon0 - ARP.lon) < 1e-9);
    const p = createProjection(index.projection);
    const o = p.toLocal(ARP.lat, ARP.lon);
    assert.ok(Math.hypot(o.x, o.y) < 1e-6);
    for (const [x, y] of [[0, 0], [-20000, -20000], [30000, 20000], [12345.6, -7890.1], [30000, -20000]]) {
        const g = p.toWgs84(x, y), back = p.toLocal(g.lat, g.lon);
        assert.ok(Math.hypot(back.x - x, back.y - y) < 1e-3, `aller-retour (${x}, ${y})`);
    }
    // 0,1° de latitude sur le méridien de l'ARP : arc de 11 110 m (rayon de courbure méridien à 43,55° : 6 366 km) ;
    // 0,1° de longitude sur le parallèle de l'ARP (échelle 1) : 8 087 m (N cos φ0 = 6 388 km × 0,7253)
    const north = p.toLocal(ARP.lat + 0.1, ARP.lon), east = p.toLocal(ARP.lat, ARP.lon + 0.1);
    assert.ok(Math.abs(north.x) < 1e-6 && Math.abs(north.y - 11110.4) < 1, `nord : ${north.y}`);
    assert.ok(Math.abs(east.x - 8087) < 1, `est : ${east.x}`);
    // Nord de la grille tourné vers l'est à l'est de l'ARP : un point plein nord (vrai) y dérive vers l'ouest de la grille
    assert.ok(p.convergence(ARP.lon + 0.25) > 0.17 && p.convergence(ARP.lon + 0.25) < 0.18);
    const far = p.toLocal(ARP.lat, ARP.lon + 0.25), farNorth = p.toLocal(ARP.lat + 0.05, ARP.lon + 0.25);
    const drift = Math.atan2(farNorth.x - far.x, farNorth.y - far.y) * 180 / Math.PI;
    assert.ok(Math.abs(drift + p.convergence(ARP.lon + 0.25)) < 0.01, `convergence : ${drift}`);
    // Monde three.js : nord = -z
    assert.deepEqual(toWorld(100, 200), { x: 100, z: -200 });
    assert.deepEqual(fromWorld(100, -200), { x: 100, y: 200 });
});

test('tuile : codage et décodage exacts au pas de l\'unité, gzip ou non, bords et pentes raides', async () => {
    const width = 37, height = 23, heights = new Float32Array(width * height);
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) heights[j * width + i] = 300 + 40 * Math.sin(i / 3) * Math.cos(j / 5) + (i === 20 ? 250 : 0) - (j === 0 ? 310 : 0);
    }
    const raw = encodeTile(heights, width, height, { unit: 0.1, offset: 0 });
    for (const tile of [decodeTile(raw), await decodeTileFile(gzipSync(raw)), await decodeTileFile(raw.buffer)]) {
        assert.equal(tile.width, width);
        assert.equal(tile.height, height);
        const back = tileHeights(tile);
        for (let k = 0; k < back.length; k++) assert.ok(Math.abs(back[k] - heights[k]) <= 0.05 + 1e-4, `point ${k}`);
    }
    assert.throws(() => encodeTile([1, 2, 3], 2, 2), /hauteurs/);
    assert.throws(() => encodeTile([0, 0, 0, 4000], 2, 2, { unit: 0.1 }), /16 bits/);
    assert.throws(() => decodeTile(new Uint8Array(32)), /ERT1/);
});

test('interpolation bilinéaire : plan reproduit exactement, bornée à la tuile', () => {
    const width = 5, height = 4, heights = [];
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) heights.push(100 + 2 * i + 3 * j);
    const tile = decodeTile(encodeTile(heights, width, height, { unit: 0.5, offset: 0 }));
    for (const [u, v] of [[0, 0], [1.25, 2.5], [3.9, 0.1], [4, 3]]) assert.ok(Math.abs(sampleTile(tile, u, v) - (100 + 2 * u + 3 * v)) < 1e-9);
    assert.equal(sampleTile(tile, -3, -1), 100);
    assert.equal(sampleTile(tile, 10, 10), 100 + 8 + 9);
    // Milieu d'une maille : moyenne des quatre coins
    const bump = decodeTile(encodeTile([0, 0, 0, 10], 2, 2, { unit: 1 }));
    assert.equal(sampleTile(bump, 0.5, 0.5), 2.5);
});

// Tuiles du dépôt
const levels = [...index.levels].sort((a, b) => a.step - b.step);
async function loadAll(level) {
    const set = new ReliefSet(index);
    for (const key of level.tiles) set.add(level.level, key, await decodeTileFile(readFileSync(new URL(`${level.level}/${key}.bin.gz`, DIR))));
    return set;
}

test('index.json : emprise, source, licence et attribution ; toutes les tuiles présentes ; poids publié', () => {
    assert.deepEqual(index.extent, { xmin: -20000, xmax: 30000, ymin: -20000, ymax: 20000 });
    assert.equal(index.source.licence, 'Licence Ouverte Etalab 2.0');
    assert.equal(index.source.attribution, '© IGN – RGE ALTI®, Licence Ouverte Etalab 2.0');
    assert.deepEqual(levels.map((l) => l.step), [12.5, 25, 50, 100]);
    let total = 0;
    for (const level of levels) {
        const files = readdirSync(new URL(`${level.level}/`, DIR)).filter((f) => f.endsWith('.bin.gz'));
        assert.deepEqual(files.map((f) => f.replace('.bin.gz', '')).sort(), [...level.tiles].sort(), `niveau ${level.level}`);
        // Toute l'emprise est couverte, à chaque niveau
        assert.equal(level.tiles.length, level.cols * level.rows);
        assert.equal(level.cols, Math.ceil(50000 / level.tileSize));
        for (const f of files) total += statSync(new URL(`${level.level}/${f}`, DIR)).size;
    }
    assert.equal(total, index.bytes);
    // Budget du relief : 18 Mo au plus (carte entière : 30 Mo)
    assert.ok(total <= 18e6, `${total} octets`);
});

test('tuiles voisines : rangées de bord identiques ; niveaux cohérents entre eux en plaine', async () => {
    const fine = levels[0];
    const set = await loadAll(fine);
    const lvl = set.level(fine.level);
    const tile = (tx, ty) => lvl.loaded.get(`${tx}_${ty}`);
    const a = tile(10, 10), east = tile(11, 10), north = tile(10, 11);
    for (let j = 0; j < a.height; j++) assert.equal(a.values[j * a.width + a.width - 1], east.values[j * east.width]);
    for (let i = 0; i < a.width; i++) assert.equal(a.values[(a.height - 1) * a.width + i], north.values[i]);
    // Bord de l'emprise : tuiles tronquées (50 km = 25 tuiles de 2 km, juste ; 100 m : 50 km sur 16 km -> 2 km de reste)
    const coarse = levels[3], c = await decodeTileFile(readFileSync(new URL(`${coarse.level}/3_2.bin.gz`, DIR)));
    assert.equal(c.width, 2000 / 100 + 1);
    assert.equal(c.height, 8000 / 100 + 1);
    // Plaine des Milles (autour de l'ARP) : 100 m et 12,5 m à 2 m près
    const set100 = await loadAll(coarse);
    for (const [x, y] of [[0, 0], [800, -600], [-1500, 1200]]) {
        assert.ok(Math.abs(set.heightAt(x, y) - set100.heightAt(x, y)) < 2, `(${x}, ${y})`);
    }
});

// Altitudes de contrôle. Références : AIP France AD 2 LFMA (AIRAC 26/11/2026 : seuils), service d'altimétrie de la
// Géoplateforme IGN (calcul/alti, ressource ign_rge_alti_wld, relevé le 29/11/2026), altitudes des cartes IGN / OSM
// des sommets (natural=peak). Positions des sommets : point le plus haut du MNT près du nœud OSM (tools/provence-relief.mjs).
const CONTROLS = [
    // nom, lat, lon, altitude de référence (m), écart toléré au niveau 12,5 m (m)
    ['LFMA, seuil 14 (AIP 341 ft)', dms(43, 30, 37.56), dms(5, 21, 45.33), 103.9, 1],
    ['LFMA, seuil 32 (AIP 360 ft ; IGN 110,75 m)', dms(43, 30, 4.16), dms(5, 22, 16.69), 109.7, 1.5],
    ['LFMA, ARP (IGN 106,54 m ; AIP 368 ft = point le plus haut de l\'aire)', ARP.lat, ARP.lon, 106.54, 0.5],
    ['Aix-en-Provence, cours Mirabeau (IGN)', 43.5265, 5.4474, 186.81, 1],
    ['Étang de Berre (IGN -0,05 m)', 43.45, 5.16, 0, 0.5],
    ['Pic des Mouches (1011 m ; IGN 1008,85 m au point)', 43.53908, 5.645574, 1011, 5],
    ['Baou de Vespres (1010 m)', 43.53208, 5.616621, 1010, 2],
    ['Croix de Provence (946 m)', 43.53089, 5.58004, 946, 5],
];

test('altitudes de contrôle lues dans les tuiles du dépôt (niveau 12,5 m ; niveaux plus grossiers à part)', async () => {
    const set = await loadAll(levels[0]);
    const coarse = await loadAll(levels[1]);
    const p = set.projection;
    for (const [name, lat, lon, expected, tolerance] of CONTROLS) {
        const { x, y } = p.toLocal(lat, lon);
        const h = set.heightAt(x, y);
        assert.ok(Math.abs(h - expected) <= tolerance, `${name} : ${h.toFixed(2)} m au lieu de ${expected} m (± ${tolerance})`);
        // 25 m : sommets arrondis par la moyenne sur la maille (Croix de Provence : 933 m), le reste au mètre
        assert.ok(Math.abs(coarse.heightAt(x, y) - expected) <= (expected > 500 ? 15 : 1.5), `${name}, 25 m`);
    }
    // Sainte-Victoire entièrement dans l'emprise : sa crête retombe sous 650 m avant le bord est (x = 30 km)
    let ridge = 0;
    for (let y = 0; y <= 9000; y += 25) ridge = Math.max(ridge, set.heightAt(27000, y));
    assert.ok(ridge < 650, `crête à x = 27 km : ${ridge}`);
    assert.ok(index.altitude.max > 1005 && index.altitude.max < 1012);
});
