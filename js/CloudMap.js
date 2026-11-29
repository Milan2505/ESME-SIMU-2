// Carte des nuages (chantier « rendu réaliste », effet 3) : le champ de nuages de la partie (CloudField.js) rastérisé dans
// une texture périodique (le champ est un carré de 2 × radius répété comme un pavage), lue par les nuages volumiques, les
// bouffées éclairées et l'ombre des nuages au sol. Chaque texel garde le nuage dominant à sa verticale :
//  R : q = 1 - r² (r : distance au centre du nuage, rapportée à ses demi-axes rx, rz) × 255 ; 0 hors de tout nuage ;
//  G : altitude du centre vertical du nuage (base + 0,4 ry), codée sur [ALT_MIN, ALT_MIN + ALT_RANGE] ;
//  B : demi-hauteur (0,7 ry), codée sur [0, HALF_RANGE] ;
//  A : opacité du nuage (0,85 à 1).
// La densité qu'on en tire est celle du jeu (CloudField.densityAt : max(0, min(1, 2 (q - ((y - centre) / demi-hauteur)²)))
// × opacité) : nuages dessinés et nuages du jeu (jour blanc, visibilité) se superposent ; le rendu n'y ajoute que l'aspect
// (bords érodés par un bruit, base aplatie). Module pur : tests/cloud-map.test.js.
import { densityAt } from './CloudField.js';

export const MAP_SIZE = 512;
export const ALT_MIN = 200, ALT_RANGE = 1000, HALF_RANGE = 400;

// Carte du champ pour une couverture (nuages de rang < couverture) -> { size, radius, data (Uint8Array RGBA) }
export function rasterizeClouds(field, coverage, size = MAP_SIZE) {
    const data = new Uint8Array(size * size * 4);
    const span = 2 * field.radius, texel = span / size;
    for (const c of field.clouds) {
        if (c.rank > coverage) continue;
        const center = c.y + c.ry * 0.4, half = c.ry * 0.7;
        const g = Math.round(Math.min(1, Math.max(0, (center - ALT_MIN) / ALT_RANGE)) * 255);
        const b = Math.round(Math.min(1, half / HALF_RANGE) * 255);
        const a = Math.round(c.opacity * 255);
        // Texels couverts par l'ellipse (pavage : indices pris modulo la taille)
        const i0 = Math.floor((c.x - c.rx + field.radius) / texel), i1 = Math.ceil((c.x + c.rx + field.radius) / texel);
        const j0 = Math.floor((c.z - c.rz + field.radius) / texel), j1 = Math.ceil((c.z + c.rz + field.radius) / texel);
        for (let j = j0; j <= j1; j++) {
            const z = (j + 0.5) * texel - field.radius, dz = (z - c.z) / c.rz;
            for (let i = i0; i <= i1; i++) {
                const x = (i + 0.5) * texel - field.radius, dx = (x - c.x) / c.rx;
                const q = 1 - dx * dx - dz * dz;
                if (q <= 0) continue;
                const k = ((((j % size) + size) % size) * size + (((i % size) + size) % size)) * 4;
                const r = Math.round(q * 255);
                if (r <= data[k]) continue;
                data[k] = r;
                data[k + 1] = g;
                data[k + 2] = b;
                data[k + 3] = a;
            }
        }
    }
    return { size, radius: field.radius, data };
}

// Densité lue dans la carte (au texel le plus proche), même formule que le shader : sert aux tests (écart à la densité du jeu)
export function mapDensity(map, x, y, z) {
    const span = 2 * map.radius;
    const u = ((x + map.radius) / span) % 1, v = ((z + map.radius) / span) % 1;
    const i = Math.floor(((u + 1) % 1) * map.size), j = Math.floor(((v + 1) % 1) * map.size);
    const k = (j * map.size + i) * 4;
    const q = map.data[k] / 255;
    if (q <= 0) return 0;
    const center = ALT_MIN + map.data[k + 1] / 255 * ALT_RANGE, half = map.data[k + 2] / 255 * HALF_RANGE;
    const dy = (y - center) / half;
    return Math.max(0, Math.min(1, (q - dy * dy) * 2)) * map.data[k + 3] / 255;
}

// (pour les tests : densité du jeu au même point)
export const gameDensity = (field, coverage, x, y, z) => densityAt(field, coverage, x, y, z);
