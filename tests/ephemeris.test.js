// Éphémérides (js/Ephemeris.js) : exemples publiés de Meeus, Astronomical Algorithms (2e éd., 1998), et géométrie du ciel
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    julianDay, greenwichSiderealTime, moonPosition, sunPosition, skyMatrix, equatorialVector, applyMatrix,
    horizontalOf, skyAt, nightDate,
} from '../js/Ephemeris.js';
import { STARS, STAR_FIELDS } from '../js/data/Stars.js';

const near = (actual, expected, tolerance, label) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label} : ${actual} au lieu de ${expected} ± ${tolerance}`);
const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('temps sidéral de Greenwich : exemple 12.b de Meeus (10/04/1987 19 h 21 UT : 128,7378734°)', () => {
    const jd = julianDay(new Date(Date.UTC(1987, 3, 10, 19, 21, 0)));
    near(jd, 2446896.30625, 1e-5, 'jour julien');
    near(greenwichSiderealTime(jd), 128.7378734, 1e-4, 'temps sidéral');
});

test('Lune : exemple 47.a de Meeus (12/04/1992 0 h, AD 134,688°, D 13,768°), à la précision des formules (0,3°)', () => {
    const moon = moonPosition(julianDay(new Date(Date.UTC(1992, 3, 12))));
    near(angleGap(moon.longitude, 133.162655), 0, 0.3, 'longitude');
    near(moon.latitude, -3.229126, 0.2, 'latitude');
    near(angleGap(moon.ra, 134.688470), 0, 0.35, 'ascension droite');
    near(moon.dec, 13.768368, 0.25, 'déclinaison');
    // Exemple 48.a : fraction éclairée 0,6786 (formule approchée 48.4 de l'angle de phase)
    near(moon.illuminated, 0.6786, 0.01, 'fraction éclairée');
});

test('Soleil : exemple 25.a de Meeus (13/10/1992 0 h, AD 198,38°, D -7,79°)', () => {
    const sun = sunPosition(julianDay(new Date(Date.UTC(1992, 9, 13))));
    near(angleGap(sun.ra, 198.38083), 0, 0.02, 'ascension droite');
    near(sun.dec, -7.78507, 0.02, 'déclinaison');
});

test('repère du monde : pôle céleste au nord à la hauteur de la latitude, équateur au méridien au sud', () => {
    const latitude = 43.5;
    for (const lst of [0, 77, 200]) {
        const m = skyMatrix(lst, latitude);
        const pole = horizontalOf(applyMatrix(m, [0, 0, 1]));
        near(pole.elevation, latitude, 1e-9, 'hauteur du pôle');
        near(angleGap(pole.azimuth, 0), 0, 1e-6, 'azimut du pôle');
        // Astre de l'équateur au méridien (AD = temps sidéral local) : plein sud, à 90° - latitude
        const meridian = horizontalOf(applyMatrix(m, equatorialVector(lst, 0)));
        near(meridian.elevation, 90 - latitude, 1e-9, 'hauteur au méridien');
        near(meridian.azimuth, 180, 1e-6, 'azimut au méridien');
        // Six heures plus tard (AD = TSL - 90°) : couché à l'ouest
        const west = horizontalOf(applyMatrix(m, equatorialVector(lst - 90, 0)));
        near(west.elevation, 0, 1e-9, 'hauteur à l\'ouest');
        near(west.azimuth, 270, 1e-6, 'azimut à l\'ouest');
        // Matrice de rotation : orthonormée
        const det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
        near(det, 1, 1e-12, 'déterminant');
    }
});

test('ciel du jeu : Polaire au nord à la latitude d\'Aix, Lune et Soleil cohérents, nuit à 22 h', () => {
    const aix = { latitude: 43.5, longitude: 5.37 };
    const date = nightDate(new Date(Date.UTC(2026, 11, 10, 15)));
    assert.equal(date.toISOString(), '2026-12-10T21:00:00.000Z');
    assert.equal(nightDate(new Date(Date.UTC(2026, 6, 14, 9))).toISOString(), '2026-07-14T20:00:00.000Z');
    const sky = skyAt(date, aix);
    // Polaire (HR 424 : AD 37,95°, D +89,26°) : à moins de 0,8° du pôle
    const polaris = horizontalOf(applyMatrix(sky.matrix, equatorialVector(37.95, 89.26)));
    near(polaris.elevation, 43.5, 0.8, 'hauteur de la Polaire');
    assert.ok(angleGap(polaris.azimuth, 0) < 1.2, `azimut de la Polaire : ${polaris.azimuth}`);
    // Soleil couché à 22 h en hiver (sous -18° : nuit astronomique)
    assert.ok(sky.sun.elevation < -18, `Soleil à ${sky.sun.elevation}°`);
    assert.ok(sky.moon.illuminated >= 0 && sky.moon.illuminated <= 1);
    // Directions unitaires
    for (const v of [sky.moon.direction, sky.sun.direction]) near(Math.hypot(...v), 1, 1e-9, 'norme');
});

test('catalogue d\'étoiles : Sirius en tête, magnitudes croissantes jusqu\'à 4,5', () => {
    const count = STARS.length / STAR_FIELDS;
    assert.ok(count > 800 && count < 1000, `${count} étoiles`);
    near(STARS[0], 101.29, 0.01, 'AD de Sirius');
    near(STARS[1], -16.72, 0.01, 'D de Sirius');
    near(STARS[2], -1.46, 0.01, 'magnitude de Sirius');
    for (let i = 1; i < count; i++) assert.ok(STARS[i * STAR_FIELDS + 2] >= STARS[(i - 1) * STAR_FIELDS + 2] - 1e-6);
    assert.ok(STARS[(count - 1) * STAR_FIELDS + 2] <= 4.5 + 1e-6);
});
