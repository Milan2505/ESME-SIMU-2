// Carte de couverture des nuages (chantier « rendu réaliste », effet 3) : le champ de nuages de la partie (CloudField.js,
// graine partagée : les mêmes nuages pour tous les joueurs) rastérisé dans une texture périodique (le champ est un carré
// de 2 × radius répété comme un pavage). Elle ne donne plus la forme (des ellipsoïdes remplis donnaient des « boules ») :
// seulement où il y a des nuages, avec quelle couverture, leur base et leur épaisseur. La forme vient du bruit de
// Perlin-Worley 3D du shader (VolumetricClouds.js : base plate, sommets bourgeonnants, bords érodés).
//  R : couverture (0 à 1), empreinte douce de chaque nuage, agrandie de COVER_SCALE pour que le bruit ait de quoi creuser ;
//  G : altitude de la base (bas de l'ellipsoïde du jeu : base - 0,3 ry), codée sur [ALT_MIN, ALT_MIN + ALT_RANGE] ;
//  B : épaisseur (1,4 ry, celle de l'ellipsoïde du jeu), codée sur [0, THICK_RANGE] ;
//  A : opacité du nuage (0,85 à 1).
// Le jeu (jour blanc, visibilité) garde la densité de CloudField.js ; la carte couvre chaque cœur de nuage du jeu
// (tests/cloud-map.test.js). Module pur.
export const MAP_SIZE = 512;
export const ALT_MIN = 150, ALT_RANGE = 1000, THICK_RANGE = 800;
export const COVER_SCALE = 1.25;

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Carte du champ pour une couverture météo (nuages de rang < couverture) -> { size, radius, data (Uint8Array RGBA) }
export function rasterizeClouds(field, coverage, size = MAP_SIZE) {
    const data = new Uint8Array(size * size * 4);
    const span = 2 * field.radius, texel = span / size;
    for (const c of field.clouds) {
        if (c.rank > coverage) continue;
        const rx = c.rx * COVER_SCALE, rz = c.rz * COVER_SCALE;
        const base = c.y + c.ry * 0.4 - c.ry * 0.7, thickness = c.ry * 1.4;
        const g = Math.round(Math.min(1, Math.max(0, (base - ALT_MIN) / ALT_RANGE)) * 255);
        const b = Math.round(Math.min(1, thickness / THICK_RANGE) * 255);
        const a = Math.round(c.opacity * 255);
        const i0 = Math.floor((c.x - rx + field.radius) / texel), i1 = Math.ceil((c.x + rx + field.radius) / texel);
        const j0 = Math.floor((c.z - rz + field.radius) / texel), j1 = Math.ceil((c.z + rz + field.radius) / texel);
        for (let j = j0; j <= j1; j++) {
            const dz = ((j + 0.5) * texel - field.radius - c.z) / rz;
            for (let i = i0; i <= i1; i++) {
                const dx = ((i + 0.5) * texel - field.radius - c.x) / rx;
                const r = Math.sqrt(dx * dx + dz * dz);
                if (r >= 1) continue;
                // Empreinte douce : pleine au centre, nulle au bord agrandi
                const cover = Math.round(smoothstep(1, 0.35, r) * 255);
                const k = ((((j % size) + size) % size) * size + (((i % size) + size) % size)) * 4;
                if (cover <= data[k]) continue;
                data[k] = cover;
                data[k + 1] = g;
                data[k + 2] = b;
                data[k + 3] = a;
            }
        }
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
