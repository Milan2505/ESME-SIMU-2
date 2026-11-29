// Carte de couverture des nuages (chantier « rendu réaliste », effet 3) : le champ de nuages de la partie (CloudField.js,
// graine partagée : les mêmes nuages pour tous les joueurs) rastérisé dans une texture périodique (le champ est un carré
// de 2 × radius répété comme un pavage). Elle ne donne plus la forme (des ellipsoïdes remplis donnaient des « boules ») :
// seulement où il y a des nuages, avec quelle couverture, leur base et leur épaisseur. La forme vient du bruit de
// Perlin-Worley 3D du shader (VolumetricClouds.js : base plate, sommets bourgeonnants, bords érodés).
//  R : couverture (0 à 1), empreinte en dôme de chaque nuage (pleine au centre seulement, sans plateau : un plateau
//      donnait un sommet plat et des flancs verticaux, des « cubes »), agrandie de COVER_SCALE pour que le bruit ait de
//      quoi creuser ; nuages qui se chevauchent : la plus forte ;
//  G : altitude de la base (bas de l'ellipsoïde du jeu : base - 0,3 ry), codée sur [ALT_MIN, ALT_MIN + ALT_RANGE] ;
//  B : épaisseur (1,4 ry, celle de l'ellipsoïde du jeu), codée sur [0, THICK_RANGE] ;
//  A : opacité du nuage (0,85 à 1).
// G, B, A : moyennes pondérées par la couverture (pas de saut entre deux nuages qui se chevauchent : parois), étendues
// au-delà de l'empreinte (DILATE) : le filtrage bilinéaire ne mélange jamais une base avec le zéro d'un texel vide
// (base tombée à ALT_MIN : traînées verticales sous les nuages).
// Le jeu (jour blanc, visibilité) garde la densité de CloudField.js ; la carte couvre chaque cœur de nuage du jeu
// (tests/cloud-map.test.js). Module pur.
export const MAP_SIZE = 512;
import { cloudBase, cloudThickness } from './CloudField.js';
export const ALT_MIN = 150, ALT_RANGE = 1000, THICK_RANGE = 1600;
export const COVER_SCALE = 1.4;
const DILATE = 1.5;

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Carte du champ pour une couverture météo (nuages de rang < couverture) -> { size, radius, data (Uint8Array RGBA) }
export function rasterizeClouds(field, coverage, size = MAP_SIZE) {
    const data = new Uint8Array(size * size * 4);
    const span = 2 * field.radius, texel = span / size;
    const cover = new Float32Array(size * size), weight = new Float32Array(size * size);
    const sums = new Float32Array(size * size * 3);
    for (const c of field.clouds) {
        if (c.rank > coverage) continue;
        const rx = c.rx * COVER_SCALE, rz = c.rz * COVER_SCALE;
        // (épaisseur selon la couverture : CloudField.grow)
        const base = cloudBase(c), thickness = cloudThickness(c, coverage);
        const ex = rx * DILATE, ez = rz * DILATE;
        const i0 = Math.floor((c.x - ex + field.radius) / texel), i1 = Math.ceil((c.x + ex + field.radius) / texel);
        const j0 = Math.floor((c.z - ez + field.radius) / texel), j1 = Math.ceil((c.z + ez + field.radius) / texel);
        for (let j = j0; j <= j1; j++) {
            const dz = ((j + 0.5) * texel - field.radius - c.z) / rz;
            for (let i = i0; i <= i1; i++) {
                const dx = ((i + 0.5) * texel - field.radius - c.x) / rx;
                const r = Math.sqrt(dx * dx + dz * dz);
                if (r >= DILATE) continue;
                // Dôme : pleine au centre seulement, nulle au bord agrandi
                const f = r < 1 ? smoothstep(1, 0, r) : 0;
                const k = (((j % size) + size) % size) * size + (((i % size) + size) % size);
                cover[k] = Math.max(cover[k], f);
                // (hors de l'empreinte : poids faible, décroissant, pour prolonger base et épaisseur)
                const w = f + 1e-3 * (DILATE - r);
                weight[k] += w;
                sums[k * 3] += w * base;
                sums[k * 3 + 1] += w * thickness;
                sums[k * 3 + 2] += w * c.opacity;
            }
        }
    }
    for (let k = 0; k < size * size; k++) {
        if (!weight[k]) continue;
        const w = weight[k];
        data[k * 4] = Math.round(cover[k] * 255);
        data[k * 4 + 1] = Math.round(Math.min(1, Math.max(0, (sums[k * 3] / w - ALT_MIN) / ALT_RANGE)) * 255);
        data[k * 4 + 2] = Math.round(Math.min(1, sums[k * 3 + 1] / w / THICK_RANGE) * 255);
        data[k * 4 + 3] = Math.round(sums[k * 3 + 2] / w * 255);
    }
    return { size, radius: field.radius, data };
}

// Texel de la carte au point (x, z) -> { cover, base, thickness, opacity } (tests)
export function mapAt(map, x, z) {
    const span = 2 * map.radius;
    const u = (((x + map.radius) / span) % 1 + 1) % 1, v = (((z + map.radius) / span) % 1 + 1) % 1;
    const k = (Math.floor(v * map.size) * map.size + Math.floor(u * map.size)) * 4;
    return { cover: map.data[k] / 255, base: ALT_MIN + map.data[k + 1] / 255 * ALT_RANGE,
        thickness: map.data[k + 2] / 255 * THICK_RANGE, opacity: map.data[k + 3] / 255 };
}
