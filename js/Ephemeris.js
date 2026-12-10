// Éphémérides de basse précision : temps sidéral, Soleil, Lune et sa phase, passage du repère équatorial au repère du
// monde (x = est, y = haut, z = sud : le nord est -z, comme worldOf de Provence.js). Module pur, sans three.js.
// Sources :
// - temps sidéral moyen de Greenwich : J. Meeus, Astronomical Algorithms (2e éd., 1998), formule 12.4, exemple 12.b ;
// - Soleil : Astronomical Almanac, section C, « Low precision formulas for the Sun » (précision 0,01° de 1950 à 2050) ;
// - Lune : Astronomical Almanac, section D, « Low precision formulae for geocentric coordinates of the Moon »
//   (précision 0,3° en longitude, 0,2° en latitude) ; arguments D, M, M' : Meeus 47.2 à 47.4 ; fraction éclairée :
//   Meeus 48.1 et 48.4 (exemple 48.a : 0,6786 le 12/04/1992 à 0 h TD).
// Écart TT - UT (~69 s en 2026) négligé : 0,01° pour la Lune.

const RAD = Math.PI / 180;
const norm360 = (deg) => ((deg % 360) + 360) % 360;

// Jour julien d'une date (temps universel)
export function julianDay(date) {
    return date.getTime() / 86400000 + 2440587.5;
}

// Temps sidéral moyen de Greenwich (degrés)
export function greenwichSiderealTime(jd) {
    const t = (jd - 2451545) / 36525;
    return norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t - t * t * t / 38710000);
}

// Obliquité moyenne de l'écliptique (degrés)
function obliquity(jd) {
    return 23.439 - 0.0000004 * (jd - 2451545);
}

// Écliptique -> équatorial (degrés)
function equatorialOf(longitude, latitude, epsilon) {
    const l = longitude * RAD, b = latitude * RAD, e = epsilon * RAD;
    const x = Math.cos(b) * Math.cos(l);
    const y = Math.cos(b) * Math.sin(l) * Math.cos(e) - Math.sin(b) * Math.sin(e);
    const z = Math.cos(b) * Math.sin(l) * Math.sin(e) + Math.sin(b) * Math.cos(e);
    return { ra: norm360(Math.atan2(y, x) / RAD), dec: Math.asin(z) / RAD };
}

// Soleil : longitude écliptique et coordonnées équatoriales (degrés)
export function sunPosition(jd) {
    const n = jd - 2451545;
    const L = 280.460 + 0.9856474 * n;
    const g = (357.528 + 0.9856003 * n) * RAD;
    const longitude = norm360(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
    return { longitude, ...equatorialOf(longitude, 0, obliquity(jd)) };
}

// Lune : longitude et latitude écliptiques, coordonnées équatoriales (degrés), fraction éclairée (0 à 1)
export function moonPosition(jd) {
    const t = (jd - 2451545) / 36525;
    const s = (a, b) => Math.sin((a + b * t) * RAD);
    const longitude = norm360(218.32 + 481267.881 * t
        + 6.29 * s(135.0, 477198.87) - 1.27 * s(259.3, -413335.36) + 0.66 * s(235.7, 890534.22)
        + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03));
    const latitude = 5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89)
        - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21);
    // Angle de phase i (Meeus 48.4) et fraction éclairée k = (1 + cos i) / 2 (48.1)
    const D = norm360(297.8501921 + 445267.1114034 * t) * RAD;
    const M = norm360(357.5291092 + 35999.0502909 * t) * RAD;
    const Mp = norm360(134.9633964 + 477198.8675055 * t) * RAD;
    const i = 180 - D / RAD - 6.289 * Math.sin(Mp) + 2.100 * Math.sin(M) - 1.274 * Math.sin(2 * D - Mp)
        - 0.658 * Math.sin(2 * D) - 0.214 * Math.sin(2 * Mp) - 0.110 * Math.sin(D);
    const illuminated = (1 + Math.cos(i * RAD)) / 2;
    return { longitude, latitude, illuminated, ...equatorialOf(longitude, latitude, obliquity(jd)) };
}

// Matrice (9 nombres, par lignes) qui passe d'un vecteur équatorial (X vers le point vernal, Z vers le pôle nord céleste)
// au repère du monde (x = est, y = haut, z = sud), pour le temps sidéral local lst et la latitude (degrés)
export function skyMatrix(lst, latitude) {
    const L = lst * RAD, phi = latitude * RAD;
    const cL = Math.cos(L), sL = Math.sin(L), cP = Math.cos(phi), sP = Math.sin(phi);
    // est = -X sin L + Y cos L ; nord = -sin φ (X cos L + Y sin L) + Z cos φ ; haut = cos φ (X cos L + Y sin L) + Z sin φ
    return [
        -sL, cL, 0,
        cP * cL, cP * sL, sP,
        sP * cL, sP * sL, -cP,
    ];
}

// Vecteur équatorial unitaire d'un astre (degrés)
export function equatorialVector(ra, dec) {
    const a = ra * RAD, d = dec * RAD;
    return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

export function applyMatrix(m, v) {
    return [
        m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
        m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
        m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
    ];
}

// Hauteur et azimut (degrés, azimut compté du nord vers l'est) d'une direction du monde
export function horizontalOf([x, y, z]) {
    return { elevation: Math.asin(Math.max(-1, Math.min(1, y))) / RAD, azimuth: norm360(Math.atan2(x, -z) / RAD) };
}

// Ciel d'un lieu à une date : matrice des étoiles, directions de la Lune et du Soleil (repère du monde), fraction éclairée
export function skyAt(date, { latitude, longitude }) {
    const jd = julianDay(date);
    const lst = norm360(greenwichSiderealTime(jd) + longitude);
    const matrix = skyMatrix(lst, latitude);
    const moon = moonPosition(jd);
    const sun = sunPosition(jd);
    const moonDirection = applyMatrix(matrix, equatorialVector(moon.ra, moon.dec));
    const sunDirection = applyMatrix(matrix, equatorialVector(sun.ra, sun.dec));
    return {
        matrix, lst,
        moon: { direction: moonDirection, illuminated: moon.illuminated, ...horizontalOf(moonDirection) },
        sun: { direction: sunDirection, ...horizontalOf(sunDirection) },
    };
}

// Date du ciel de nuit du jeu : la date du jour, à 22 h à Paris (21 h UTC, heure d'hiver ; 20 h UTC en été, de fin mars
// à fin octobre, approximation au jour près des dates du changement d'heure)
export function nightDate(now = new Date()) {
    const month = now.getUTCMonth();
    const summer = month > 2 && month < 10;
    return new Date(Date.UTC(now.getUTCFullYear(), month, now.getUTCDate(), summer ? 20 : 21));
}
