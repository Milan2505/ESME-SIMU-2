// Occupation du sol de la carte Provence (js/LandCover.js, données data/provence/sol/ produites par
// tools/provence-osm.mjs depuis OpenStreetMap) : classes à des points connus, bâtiments, routes, lieux, poids
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { CLASS, CLASSES, LandCover, decodePng, localProjection, ORIGIN } from '../js/LandCover.js';

// Milieu de la piste 14/32 de LFMA (seuils relevés sur OSM : 43,5114 N 5,3614 E et 43,4994 N 5,3732 E)
const RUNWAY = { lat: 43.5054, lon: 5.3673 };
const DIR = new URL('../data/provence/sol/', import.meta.url);
const read = (f) => new Uint8Array(readFileSync(new URL(f, DIR)));
const index = JSON.parse(readFileSync(new URL('index.json', DIR), 'utf8'));
const sol = await LandCover.fromFiles(index, {
    grid: read(index.grid.file), buildings: read(index.buildings.file), lines: read(index.lines.file),
});

// Classe majoritaire autour d'un point WGS84 (rayon en mètres) : un point isolé peut tomber sur une route ou un jardin
function majority(lat, lon, radius) {
    const proj = localProjection();
    const [cx, cz] = proj.toLocal(lat, lon);
    const counts = new Map();
    for (let dx = -radius; dx <= radius; dx += 20) {
        for (let dz = -radius; dz <= radius; dz += 20) {
            if (dx * dx + dz * dz > radius * radius) continue;
            const k = sol.classKeyAt(cx + dx, cz + dz);
            counts.set(k, (counts.get(k) ?? 0) + 1);
        }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

test('licence et attribution OSM dans index.json, poids sous le budget de 8 Mo', () => {
    assert.match(index.attribution, /contributeurs d'OpenStreetMap/);
    assert.match(index.licence, /ODbL 1\.0/);
    assert.equal(sol.attribution, index.attribution);
    const total = ['index.json', index.grid.file, index.buildings.file, index.lines.file]
        .reduce((s, f) => s + statSync(new URL(f, DIR)).size, 0);
    assert.ok(total <= 8e6, `${(total / 1e6).toFixed(2)} Mo`);
    assert.equal(index.classes.length, CLASSES.length);
});

test("l'emprise couvre LFMA et la Sainte-Victoire (~40 × 40 km)", () => {
    const b = sol.bounds();
    assert.ok(b.minX < -20000 && b.maxX > 25000 && b.minZ < -18000 && b.maxZ > 18000, JSON.stringify(b));
    assert.ok(sol.contains(0, 0));
    assert.equal(sol.classAt(1e6, 0), -1, 'hors emprise');
    const [x] = localProjection().toLocal(43.532, 5.68);
    assert.ok(sol.contains(x, 0), 'Pic des Mouches, extrémité est de la Sainte-Victoire');
});

test("classes aux points connus : Aix, Sainte-Victoire, lac de Bimont, piste de LFMA", () => {
    assert.match(majority(43.5265, 5.4475, 150), /^urbain/, 'cours Mirabeau, centre d\'Aix');
    assert.match(majority(43.5325, 5.6020, 200), /^(roche|garrigue)$/, 'croix de Provence, Sainte-Victoire');
    assert.equal(majority(43.5440, 5.5420, 100), 'eau', 'lac de Bimont');
    // barre calcaire de la face sud (« bare_rock » / « scree » d'OSM) sur la crête, entre croix de Provence et pic des Mouches
    const [x0, z0] = localProjection().toLocal(43.5325, 5.6020), [x1] = localProjection().toLocal(43.5325, 5.6436);
    let rock = 0;
    for (let x = x0; x <= x1; x += 25) for (let dz = -1500; dz <= 1500; dz += 25) if (sol.classAt(x, z0 + dz) === CLASS.roche) rock++;
    assert.ok(rock > 200, `${rock} points de roche`);
    assert.equal(sol.classAtWgs84(RUNWAY.lat, RUNWAY.lon), CLASS.piste, 'milieu de la piste 14/32 de LFMA');
    // autour de la piste : herbe de l'aérodrome (surfaces « grass » d'OSM), aires et taxiways
    assert.match(majority(RUNWAY.lat, RUNWAY.lon, 250), /^(prairie|aerodrome|piste)$/, 'abords de la piste');
});

test('projection locale : aller-retour, origine à LFMA, x est et z sud', () => {
    const p = localProjection();
    assert.deepEqual(p.toLocal(ORIGIN.lat, ORIGIN.lon), [0, 0]);
    const [x, z] = p.toLocal(43.6, 5.5);
    assert.ok(x > 10000 && z < -10000, 'au nord-est : x > 0, z < 0');
    const [lat, lon] = p.toWgs84(x, z);
    assert.ok(Math.abs(lat - 43.6) < 1e-9 && Math.abs(lon - 5.5) < 1e-9);
    // 1° de latitude ≈ 111,1 km à 43,5° N
    assert.ok(Math.abs(p.toLocal(ORIGIN.lat + 1, ORIGIN.lon)[1] + 111100) < 300);
});

test('bâtiments : nombreux au centre d\'Aix, rares sur la Sainte-Victoire, attributs bornés', () => {
    assert.ok(sol.buildingTotal > 50000, `${sol.buildingTotal} bâtiments`);
    const [ax, az] = localProjection().toLocal(43.5265, 5.4475);
    assert.ok(sol.buildingCount(ax, az, 300) > 100, `centre d'Aix : ${sol.buildingCount(ax, az, 300)}`);
    const [sx, sz] = localProjection().toLocal(43.5325, 5.6020);
    assert.ok(sol.buildingCount(sx, sz, 300) < 5);
    let n = 0;
    for (const b of sol.buildings(ax - 500, az - 500, ax + 500, az + 500)) {
        assert.ok(b.x >= ax - 500 && b.x <= ax + 500 && b.z >= az - 500 && b.z <= az + 500);
        assert.ok(b.angle >= 0 && b.angle < Math.PI && b.size > 0 && typeof b.kind === 'string');
        n++;
    }
    assert.ok(n > 200);
});

test('routes et voies ferrées : A8 et A51 présentes, LGV Méditerranée, rivière Arc', () => {
    const refs = new Set([...sol.lines({ kinds: ['autoroute'] })].map((l) => l.ref));
    for (const r of ['A 8', 'A 51']) assert.ok([...refs].some((x) => x.split(';').includes(r)), `${r} : ${[...refs].join(', ')}`);
    assert.ok([...sol.lines({ kinds: ['lgv'] })].length > 0, 'LGV');
    assert.ok([...sol.lines({ kinds: ['riviere'] })].some((l) => l.name === "L'Arc" || l.name === 'Arc'), 'Arc');
    for (const l of sol.lines()) assert.ok(l.points.length >= 4 && l.points.length % 2 === 0);
});

test('villes et villages nommés, plans d\'eau', () => {
    const aix = sol.place('Aix-en-Provence');
    assert.ok(aix && aix.population > 100000, 'Aix-en-Provence');
    assert.ok(Math.hypot(aix.x - 6500, aix.z + 2400) < 2500, `Aix à ${aix.x.toFixed(0)}, ${aix.z.toFixed(0)}`);
    for (const name of ['Gardanne', 'Venelles', 'Meyreuil', 'Le Tholonet', 'Vauvenargues', 'Puyloubier', 'Luynes', 'Les Milles']) {
        assert.ok(sol.place(name), name);
    }
    assert.ok(sol.waterBodies().some((w) => /Bimont/.test(w.name)), 'lac de Bimont');
});

test('décodeur PNG : filtres de ligne 0 à 4', async () => {
    // image 3 × 2 en gris : ligne 0 filtre « haut », ligne 1 filtre « Paeth »
    const raw = Buffer.from([2, 10, 20, 30, 4, 5, 5, 5]);
    const z = deflateSync(raw);
    const chunk = (type, data) => {
        const b = Buffer.alloc(12 + data.length);
        b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
        return b;   // CRC non vérifié par le décodeur
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(3, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 0;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', Buffer.alloc(0))]);
    const img = await decodePng(new Uint8Array(png));
    assert.deepEqual([...img.data], [10, 20, 30, 15, 25, 35]);
});
