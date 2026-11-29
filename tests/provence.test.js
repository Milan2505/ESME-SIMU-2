// Carte « Provence » (lot 7) : js/Provence.js contre ses sources. Aérodrome du jeu (position, cap, longueur, altitude,
// fréquences, balises) contre data/provence/lfma.json (AIP France, AD 2 LFMA) ; relief et occupation du sol chargés comme
// dans le jeu (loadProvence, fichiers publiés lus sur le disque) : altitudes à LFMA et sur la Sainte-Victoire, eau de
// l'étang de Berre et de la mer, Aix en ville ; poids publié de la carte et poids téléchargé à son chargement (≤ 30 Mo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLASS } from '../js/LandCover.js';
import { lfmaAirportConfig, loadProvence, worldOf, wgs84Of, RUNWAY, RUNWAY_ENDS, RUNWAY_LENGTH, ELEVATION, EXTENT, LANDMARKS, COVER_LOOK, PROVENCE_BASE } from '../js/Provence.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const lfma = JSON.parse(readFileSync(join(ROOT, 'data/provence/lfma.json'), 'utf8'));
const dms = (text) => {
    const [, d, m, s, h] = /(\d+)°(\d+)'([\d.]+)"([NSEW])/.exec(text);
    return (Number(d) + Number(m) / 60 + Number(s) / 3600) * (h === 'S' || h === 'W' ? -1 : 1);
};

// Fichiers lus sur le disque comme fetch les rendrait ; octets lus comptés (poids téléchargé)
const read = { bytes: 0, files: 0 };
const diskFetch = async (url) => {
    const data = readFileSync(join(ROOT, url));
    read.bytes += data.length;
    read.files++;
    return { ok: true, status: 200, json: async () => JSON.parse(data.toString('utf8')), arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
};
const ground = await loadProvence({ fetch: diskFetch });

test('LFMA : piste réelle (bouts, cap vrai 145,65°, 1 604 m) et altitude de la plateforme entre celles des seuils', () => {
    const runway = lfma.pistes[0];
    assert.equal(RUNWAY_LENGTH, runway.longueur_m);
    assert.deepEqual(RUNWAY_ENDS, { nw: { lat: runway.bouts_calcules.nw.lat, lon: runway.bouts_calcules.nw.lon }, se: { lat: runway.bouts_calcules.se.lat, lon: runway.bouts_calcules.se.lon } });
    assert.ok(Math.abs(RUNWAY.heading - 145.65) < 0.02, `cap ${RUNWAY.heading}`);
    assert.ok(Math.abs(RUNWAY.length - RUNWAY_LENGTH) < 1.5, `longueur ${RUNWAY.length}`);
    // Seuils de l'AIP : 14 à 341 ft, 32 à 360 ft
    const [t14, t32] = runway.seuils.map((s) => s.altitude_ft * 0.3048);
    assert.ok(ELEVATION > t14 && ELEVATION < t32, `plateforme à ${ELEVATION} m`);
    assert.deepEqual(runway.seuils.map((s) => s.orientation_vraie), [145.65, 325.65]);
    // Plan du jeu : milieu de la piste (x = 220 du repère de l'aérodrome) au milieu de la piste réelle
    const config = lfmaAirportConfig();
    const c = Math.cos(config.rotation), s = Math.sin(config.rotation);
    const mid = { x: config.position.x + 220 * c, z: config.position.z - 220 * s };
    assert.ok(Math.hypot(mid.x - RUNWAY.center.x, mid.z - RUNWAY.center.z) < 0.01);
    // Cap des pistes du plan (piste locale 180 : 14 ; 0 : 32, noms imposés de l'AIP) = cap local - rotation
    const deg = config.rotation * 180 / Math.PI;
    assert.ok(Math.abs((180 - deg) - 145.65) < 0.02 && Math.abs((360 - deg) - 325.65) < 0.02);
    assert.equal(config.runwayLength, 1604);
    assert.equal(config.elevation, ELEVATION);
});

test('LFMA : fréquences, NDB ALM et VOR MRM de l\'AIP ; pas d\'ILS', () => {
    const config = lfmaAirportConfig();
    const mhz = (service) => lfma.frequences.find((f) => f.service === service).mhz;
    assert.equal(config.aerodrome.frequencies.ground, mhz('sol'));
    assert.equal(config.aerodrome.frequencies.tower, mhz('tour'));
    assert.equal(config.aerodrome.frequencies.atis, mhz('atis'));
    assert.equal(config.ils, null);
    const ndb = lfma.radionav.find((n) => n.ident === 'ALM'), mrm = lfma.radionav.find((n) => n.ident === 'MRM');
    assert.equal(config.ndb.khz, ndb.khz);
    const at = worldOf(ndb.lat, ndb.lon);
    assert.ok(Math.hypot(at.x - config.ndb.world.x, at.z - config.ndb.world.z) < 3);
    assert.equal(config.vor.frequency, mrm.mhz);
    const v = worldOf(mrm.lat, mrm.lon);
    assert.ok(Math.hypot(v.x - config.vor.world.x, v.z - config.vor.world.z) < 3);
    // Tour de piste à l'est (VAC) : côté des bâtiments du plan
    assert.equal(lfma.tour_de_piste.cote, 'est');
    assert.equal(config.circuitSide, 1);
    // Aller-retour monde <-> WGS 84 au millimètre
    const p = wgs84Of(1234.5, -6789.25), back = worldOf(p.lat, p.lon);
    assert.ok(Math.hypot(back.x - 1234.5, back.z + 6789.25) < 1e-3);
});

test('relief chargé comme dans le jeu : LFMA, Aix, Sainte-Victoire (IGN), mer à 0 m', () => {
    assert.equal(ground.relief.loaded, ground.relief.tileCount);
    const h = (lat, lon) => { const p = worldOf(lat, lon); return ground.relief.heightAt(p.x, p.z); };
    // Seuils de l'AIP : 14 à 103,9 m, 32 à 109,7 m (IGN 110,75)
    assert.ok(Math.abs(h(dms('43°30\'37.56"N'), dms('005°21\'45.33"E')) - 103.9) < 1.5);
    assert.ok(Math.abs(h(dms('43°30\'04.16"N'), dms('005°22\'16.69"E')) - 110.7) < 1.5);
    assert.ok(Math.abs(h(43.5265, 5.4474) - 186.8) < 3, 'Aix, cours Mirabeau (IGN 186,81 m)');
    const pic = h(LANDMARKS.picDesMouches.lat, LANDMARKS.picDesMouches.lon);
    assert.ok(pic > 990 && pic < 1012, `Pic des Mouches ${pic}`);
    const croix = h(LANDMARKS.croixDeProvence.lat, LANDMARKS.croixDeProvence.lon);
    assert.ok(croix > 880 && croix < 946, `Croix de Provence ${croix}`);
    // Point le plus haut de la crête, le long de la Sainte-Victoire : au-dessus de 990 m (Baou de Vespres, 1 010 m)
    let top = 0;
    const a = worldOf(43.53, 5.56), b = worldOf(43.545, 5.68);
    for (let t = 0; t <= 1; t += 0.002) {
        for (let d = -800; d <= 800; d += 25) top = Math.max(top, ground.relief.heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t + d));
    }
    assert.ok(top > 990 && top < 1012, `crête ${top}`);
    assert.equal(h(43.33, 5.30), 0);   // mer (rade de Marseille)
    // Hors de l'emprise : altitude du bord le plus proche (Terrain.js l'adoucit ensuite)
    assert.equal(ground.relief.heightAt(EXTENT.maxX + 3000, 0), ground.relief.heightAt(EXTENT.maxX, 0));
    assert.ok(ground.relief.outside(EXTENT.maxX + 3000, 0) > 2999 && ground.relief.outside(0, 0) === 0);
});

test('occupation du sol dans le repère du relief : eau (Berre, mer, Bimont), ville, aérodrome, bois de la Sainte-Victoire', () => {
    const at = (lat, lon) => { const p = worldOf(lat, lon); return { cls: ground.cover.classAt(p.x, p.z), water: ground.cover.waterAt(p.x, p.z) }; };
    assert.equal(at(43.45, 5.16).cls, CLASS.eau);           // étang de Berre (plan d'eau dans OSM)
    assert.equal(at(43.45, 5.16).water, 1);
    assert.equal(at(43.33, 5.30).cls, CLASS.mer);
    assert.ok(at(43.5440, 5.5420).water > 0.5, 'lac de Bimont');
    assert.ok([CLASS.urbain_dense, CLASS.urbain].includes(at(43.5265, 5.4474).cls), 'Aix en ville (cours Mirabeau)');
    assert.equal(at(43.5054, 5.3673).water, 0);
    assert.ok([CLASS.piste, CLASS.aerodrome].includes(at(43.5054, 5.3673).cls), 'milieu de la piste');
    // Bois et garrigue sur la Sainte-Victoire et autour : des arbres à placer
    let wooded = 0, total = 0;
    const c = worldOf(43.53, 5.56);
    for (let dx = -3000; dx <= 3000; dx += 100) {
        for (let dz = -3000; dz <= 3000; dz += 100) {
            total++;
            if (COVER_LOOK[ground.cover.classAt(c.x + dx, c.z + dz)]?.trees) wooded++;
        }
    }
    assert.ok(wooded / total > 0.3, `bois et garrigue : ${(100 * wooded / total).toFixed(0)} %`);
    for (const look of COVER_LOOK) assert.equal(look.tint.length, 3);
    assert.equal(COVER_LOOK.length, 20);
});

test('poids : carte publiée ≤ 30 Mo, téléchargée au chargement ≤ 30 Mo (iPhone compris : même niveau de relief)', () => {
    const size = (dir) => readdirSync(dir).reduce((sum, name) => {
        const path = join(dir, name), stat = statSync(path);
        return sum + (stat.isDirectory() ? size(path) : stat.size);
    }, 0);
    const published = size(join(ROOT, PROVENCE_BASE));
    console.log(`Carte « Provence » : ${(published / 1048576).toFixed(2)} Mo publiés, ${(read.bytes / 1048576).toFixed(2)} Mo téléchargés (${read.files} fichiers)`);
    assert.ok(published < 30 * 1048576, `publié : ${published}`);
    assert.ok(read.bytes < 30 * 1048576, `téléchargé : ${read.bytes}`);
});
