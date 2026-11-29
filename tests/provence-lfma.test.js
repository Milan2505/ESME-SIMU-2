// Cohérence des données réelles d'Aix-les-Milles (data/provence/lfma.json, relevées dans l'AIP du SIA : voir
// docs/provence-sources.md) : QFU opposés, orientations vraie et magnétique, longueurs et distances déclarées contre la
// distance des seuils, altitudes, fréquences au format (canaux de 8,33 kHz), points VFR contre leur relèvement MRM de la
// VAC, sources présentes. Une erreur de recopie de l'AIP (chiffre inversé, minute pour seconde) fait échouer ce test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lfma = JSON.parse(readFileSync(new URL('../data/provence/lfma.json', import.meta.url), 'utf8'));
const R = 6371008.8;   // rayon moyen de la Terre (m) : à l'échelle d'un aérodrome, l'écart à l'ellipsoïde est négligeable ici
const NM = 1852;
const rad = Math.PI / 180;
const [runway] = lfma.pistes;
const [thr14, thr32] = runway.seuils;
const variation = lfma.variation_magnetique.deg_est;

// Distance (m) et route vraie (degrés) de a vers b, sur la sphère
function inverse(a, b) {
    const f1 = a.lat * rad, f2 = b.lat * rad, dl = (b.lon - a.lon) * rad;
    const h = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
    const y = Math.sin(dl) * Math.cos(f2), x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
    return { distance: 2 * R * Math.asin(Math.sqrt(h)), bearing: (Math.atan2(y, x) / rad + 360) % 360 };
}
const angle = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const dms = (text) => {
    const [lat, lon] = [...text.matchAll(/(\d+)°(\d+)'([\d.]+)"([NSEW])/g)]
        .map(([, d, m, s, h]) => (Number(d) + Number(m) / 60 + Number(s) / 3600) * (h === 'S' || h === 'W' ? -1 : 1));
    return { lat, lon };
};

test('LFMA : QFU opposés, orientation vraie = magnétique + variation, nom de piste = orientation magnétique', () => {
    assert.equal(runway.nom, `${thr14.qfu}/${thr32.qfu}`);
    assert.equal(Math.abs(Number(thr32.qfu) - Number(thr14.qfu)), 18);
    assert.ok(Math.abs(angle(thr14.orientation_vraie, thr32.orientation_vraie) - 180) < 0.01, 'orientations vraies opposées');
    assert.equal(angle(thr14.orientation_mag, thr32.orientation_mag), 180);
    for (const t of runway.seuils) {
        assert.ok(angle(t.orientation_vraie - variation, t.orientation_mag) < 0.6, `QFU ${t.qfu} : vraie - variation ≈ magnétique`);
        assert.equal(String(Math.round(t.orientation_mag / 10)).padStart(2, '0'), t.qfu, `nom de la piste ${t.qfu}`);
    }
    assert.ok(variation > 1 && variation < 4, 'variation magnétique en Provence : quelques degrés est');
});

test('LFMA : seuils alignés sur l\'orientation publiée, distances déclarées égales aux distances entre seuils', () => {
    const between = inverse(thr14, thr32);
    assert.ok(angle(between.bearing, thr14.orientation_vraie) < 0.3, `route THR 14 -> THR 32 ${between.bearing.toFixed(2)}°`);
    // LDA 14 : du seuil 14 au seuil 32 ; LDA 32 : du seuil décalé 32 au seuil 14 (AD 2 LFMA.13)
    assert.ok(Math.abs(between.distance - thr14.distances_declarees_m.lda) < 5, `THR 14 - THR 32 : ${between.distance.toFixed(0)} m`);
    const displaced = inverse(thr32.seuil_decale, thr14);
    assert.ok(Math.abs(displaced.distance - thr32.distances_declarees_m.lda) < 5, `DTHR 32 - THR 14 : ${displaced.distance.toFixed(0)} m`);
    assert.ok(angle(displaced.bearing, thr32.orientation_vraie) < 0.3, 'seuil décalé sur l\'axe');
    // Longueur physique : 123 m avant le seuil 14, 1248 m entre les seuils, 232 m après le seuil 32 (TORA)
    const before14 = runway.longueur_m - thr32.distances_declarees_m.tora;
    const after32 = runway.longueur_m - thr14.distances_declarees_m.tora;
    assert.ok(Math.abs(before14 + between.distance + after32 - runway.longueur_m) < 5, 'longueur = somme des tronçons');
    const ends = inverse(runway.bouts_calcules.nw, runway.bouts_calcules.se);
    assert.ok(Math.abs(ends.distance - runway.longueur_m) < 5, `bouts de piste : ${ends.distance.toFixed(0)} m`);
    // Aucune distance déclarée ne dépasse la piste plus son prolongement d'arrêt
    for (const t of runway.seuils) {
        for (const [name, value] of Object.entries(t.distances_declarees_m)) {
            assert.ok(value <= runway.longueur_m + (t.prolongement_arret_m ?? 0), `${name} ${t.qfu}`);
        }
        assert.ok(t.distances_declarees_m.lda <= t.distances_declarees_m.tora, `LDA ≤ TORA (${t.qfu})`);
    }
    assert.ok(runway.largeur_m === 30 && runway.longueur_m > 1000 && runway.longueur_m < 2500);
});

test('LFMA : coordonnées décimales = coordonnées de l\'AIP, ARP sur l\'aérodrome', () => {
    const points = [lfma.arp, thr14, thr32, thr32.seuil_decale, ...lfma.points_vfr, ...lfma.radionav];
    for (const p of points) {
        const parsed = dms(p.dms);
        assert.ok(inverse(p, parsed).distance < 1, `${p.dms} : décimales recopiées`);
    }
    const middle = { lat: (thr14.lat + thr32.lat) / 2, lon: (thr14.lon + thr32.lon) / 2 };
    assert.ok(inverse(lfma.arp, middle).distance < 500, 'ARP près du milieu de la piste');
    const ndb = lfma.radionav.find((n) => n.ident === 'ALM');
    const fromThr = inverse(thr14, ndb);
    assert.ok(Math.abs(fromThr.distance - 454) < 10 && angle(fromThr.bearing, 128) < 5, 'NDB ALM : 128°/454 m du seuil 14');
});

test('LFMA : altitudes de l\'aérodrome et des seuils cohérentes', () => {
    const elevation = lfma.altitude_ft.valeur;
    assert.ok(elevation > 300 && elevation < 450, 'Aix-les-Milles, plaine de l\'Arc : vers 370 ft');
    for (const z of [thr14.altitude_ft, thr32.altitude_ft, thr32.seuil_decale.altitude_ft]) {
        assert.ok(z <= elevation && elevation - z < 50, `seuil à ${z} ft, sous l'altitude de l'aérodrome`);
    }
    // Pente moyenne entre les seuils (moins de 2 % sur une piste revêtue)
    const slope = Math.abs(thr32.altitude_ft - thr14.altitude_ft) * 0.3048 / inverse(thr14, thr32).distance;
    assert.ok(slope < 0.02, `pente ${(slope * 100).toFixed(2)} %`);
    const circuit = lfma.tour_de_piste;
    assert.equal(circuit.altitude_ft - circuit.hauteur_ft, 400, 'circuit 1500 ft AMSL (1100) : arrondi de 368 ft');
    assert.ok(circuit.altitude_ft < lfma.espaces.find((e) => e.nom === 'CTR AIX').plafond_ft_amsl, 'circuit sous le plafond de la CTR');
});

test('LFMA : tour de piste à l\'est, main gauche en 14, main droite en 32', () => {
    assert.equal(lfma.tour_de_piste.cote, 'est');
    for (const t of runway.seuils) {
        // L'est (90°) est à droite de l'avion si 90° - cap est entre 0 et 180°
        const eastOnRight = ((90 - t.orientation_vraie) % 360 + 360) % 360 < 180;
        assert.equal(t.tour_de_piste, eastOnRight ? 'droite' : 'gauche', `piste ${t.qfu}`);
    }
});

test('LFMA : fréquences au format (VHF aviation, canaux de 8,33 kHz), NDB et VOR dans leurs bandes', () => {
    // Canaux de 8,33 kHz (OACI Annexe 10 vol. V, tableau 4-1) : nom à 3 décimales dont les deux dernières ne sont
    // jamais 20, 45, 70, 95
    const channel = /^1(1[89]|2\d|3[0-6])\.\d(00|05|10|15|25|30|35|40|50|55|60|65|75|80|85|90)$/;
    for (const f of lfma.frequences) {
        assert.match(f.mhz, channel, `${f.service} ${f.mhz}`);
        assert.ok(f.indicatif.fr && f.source, `${f.service} : indicatif et source`);
    }
    const byService = Object.fromEntries(lfma.frequences.map((f) => [f.service, f.mhz]));
    assert.equal(byService['auto-information'], byService.tour, 'A/A sur la fréquence de la tour hors horaires');
    for (const n of lfma.radionav) {
        if (n.type === 'NDB') assert.ok(n.khz >= 190 && n.khz <= 1750, `${n.ident} ${n.khz} kHz`);
        else assert.match(n.mhz, /^1(0[89]|1[0-7])\.\d[05]$/, `${n.ident} ${n.mhz} MHz`);
    }
});

test('LFMA : points VFR à leur relèvement et distance MRM de la VAC, à moins de 8 NM du terrain', () => {
    const mrm = lfma.radionav.find((n) => n.ident === 'MRM');
    for (const p of lfma.points_vfr) {
        const [, bearing, distance] = p.mrm.match(/^(\d{3})° ([\d.]+) NM$/);
        const fromMrm = inverse(mrm, p);
        assert.ok(angle(fromMrm.bearing - variation, Number(bearing)) < 1.5, `${p.id} : radial ${bearing}`);
        assert.ok(Math.abs(fromMrm.distance / NM - Number(distance)) < 0.5, `${p.id} : ${distance} NM`);
        assert.ok(inverse(lfma.arp, p).distance / NM < 8, `${p.id} : à moins de 8 NM du terrain`);
    }
});

test('LFMA : chaque valeur relevée porte sa source ; sol issu d\'OpenStreetMap avec sa licence', () => {
    const sourced = [lfma.indicatif, lfma.arp, lfma.altitude_ft, lfma.ondulation_geoide_ft, lfma.variation_magnetique, runway,
        runway.bouts_calcules, ...runway.seuils, ...lfma.frequences, lfma.horaires_ats, lfma.tour_de_piste, ...lfma.espaces,
        ...lfma.radionav];
    for (const o of sourced) assert.ok(typeof o.source === 'string' && o.source.length > 5, JSON.stringify(o).slice(0, 80));
    assert.ok(lfma.points_vfr_source && lfma.avertissement.includes('navigation'));
    assert.equal(lfma.sol.licence, 'ODbL-1.0');
    assert.match(lfma.sol.source, /OpenStreetMap/);
    // Plan OSM près de la piste de l'AIP : son axe à moins de 60 m des seuils, points d'attente à moins de 400 m de l'axe
    const [osm] = lfma.sol.piste_osm;
    // (distance au tracé, plan local en mètres autour du point)
    const near = (p) => {
        const xy = ([lat, lon]) => [(lon - p.lon) * rad * R * Math.cos(p.lat * rad), (lat - p.lat) * rad * R];
        let best = Infinity;
        for (let i = 1; i < osm.axe.length; i++) {
            const [ax, ay] = xy(osm.axe[i - 1]), [bx, by] = xy(osm.axe[i]);
            const t = Math.max(0, Math.min(1, -(ax * (bx - ax) + ay * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
            best = Math.min(best, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
        }
        return best;
    };
    assert.ok(near(thr14) < 60 && near(thr32) < 60, `axe OSM sur les seuils de l'AIP (${near(thr14).toFixed(0)}, ${near(thr32).toFixed(0)} m)`);
    assert.ok(lfma.sol.points_attente.length >= 4);
    for (const h of lfma.sol.points_attente) assert.ok(near(h) < 400, `point d'attente ${h.ref}`);
});
