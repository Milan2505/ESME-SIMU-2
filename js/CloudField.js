// Champ de nuages de la partie (chantier « rendu réaliste ») : positions, formes, épaisseurs et opacités des cumulus
// tirées d'une graine, la même pour tous les joueurs d'une partie (graine du vent : code de la partie, voir newWind dans
// simulator.js), et jamais du réglage de qualité. Le rendu (Clouds.js : bouffées, nuages volumiques) ne fait que dessiner
// ces données, plus ou moins finement ; tout ce qui compte pour le jeu en vient : densité au point (« jour blanc »,
// brouillard dans le nuage) et visibilité entre deux points (étiquettes des autres joueurs, voir RemotePlayers.js).
// Module pur (sans three.js ni DOM) : tests/cloud-field.test.js, tests/e2e/visibilite.spec.js.
import { seededRandom } from './Random.js';

export const FIELD = {
    count: 70,          // nombre de nuages pour une couverture de 1
    maxCoverage: 4,     // couverture maximale (météo Jour à 100 % : 4 fois plus de nuages)
    radius: 2800,       // demi-côté du carré de nuages, répété comme un pavage autour de la caméra
    minBase: 300,       // altitude de la base des nuages (m)
    maxBase: 550,
    minWidth: 180,
    maxWidth: 450,
};
const PUFF_SPREAD = 0.75;   // étendue des bouffées dans un nuage (1 = largeur entière)

// Extinction dans le cœur d'un nuage (1/m) : visibilité d'environ 30 m (Koschmieder : 3,912 / 30 m), celle du « jour
// blanc » de simulator.js (brouillard ramené à 30 m au cœur)
export const CLOUD_EXTINCTION = 3.912 / 30;
// Seuil de visibilité d'un objet : contraste résiduel de 2 % (Koschmieder), en transmittance
export const VISIBLE = 0.02;

// Nuages et bouffées d'une graine. Chaque nuage : centre (x, y = base, z), demi-axes (rx, ry = hauteur, rz), rang
// (présent quand rang < couverture), opacité (0,85 à 1 : cumulus plus ou moins denses). Chaque bouffée : position,
// taille, teinte (bas plus sombre), tuile de l'atlas, rotation, lod (gardée par le rendu quand lod < détail)
export function createCloudField(seed, options = {}) {
    const o = { ...FIELD, ...options };
    const random = seededRandom(seed);
    const between = (min, max) => min + random() * (max - min);
    const clouds = [], puffs = [];
    for (let i = 0; i < o.count * o.maxCoverage; i++) {
        const width = between(o.minWidth, o.maxWidth);
        // Bouffées resserrées : réparties dans 75 % du volume, mais de la taille prévue pour le nuage entier
        const height = width * between(0.35, 0.6) * PUFF_SPREAD;
        const cloud = {
            index: i,
            x: between(-o.radius, o.radius),
            y: between(o.minBase, o.maxBase),
            z: between(-o.radius, o.radius),
            rx: width / 2 * PUFF_SPREAD, ry: height, rz: width / 2 * PUFF_SPREAD * between(0.6, 1),
            rank: random() * o.maxCoverage,
            opacity: between(0.85, 1),
            width,
        };
        clouds.push(cloud);
        // 1 bouffée pour 7 m de largeur
        const n = Math.round(width / 7);
        for (let p = 0; p < n; p++) {
            const angle = random() * Math.PI * 2;
            const r = Math.sqrt(random());
            const dome = 1 - r * r;
            const dy = height * dome * Math.pow(random(), 0.6);
            puffs.push({
                dx: Math.cos(angle) * r * cloud.rx, dy, dz: Math.sin(angle) * r * cloud.rz,
                size: between(0.19, 0.34) * width * (0.6 + 0.4 * dome),
                shade: 0.3 + 0.7 * Math.pow(dy / height, 0.7),
                tile: Math.floor(random() * 4),
                rotation: random() * Math.PI * 2,
                lod: random(),
                cloud,
            });
        }
    }
    return { seed, radius: o.radius, clouds, puffs };
}

// Densité des nuages au point (0 = dehors, 1 = au cœur), pour une couverture donnée. Même forme que le volume dessiné :
// demi-ellipsoïde posé sur la base, un peu plus bas que le sommet des bouffées
export function densityAt(field, coverage, x, y, z) {
    const span = 2 * field.radius;
    let density = 0;
    for (const c of field.clouds) {
        if (c.rank > coverage) continue;
        const ox = x - c.x - Math.round((x - c.x) / span) * span;
        if (Math.abs(ox) > c.rx) continue;
        const oz = z - c.z - Math.round((z - c.z) / span) * span;
        if (Math.abs(oz) > c.rz) continue;
        const dx = ox / c.rx, dy = (y - c.y - c.ry * 0.4) / (c.ry * 0.7), dz = oz / c.rz;
        density = Math.max(density, Math.min(1, (1 - (dx * dx + dy * dy + dz * dz)) * 2) * c.opacity);
    }
    return density;
}

// Transmittance de la ligne de visée de a à b ({ x, y, z }, m) : nuages (CLOUD_EXTINCTION × densité, pas de STEP m au
// plus), brume de la météo (visibility, m : extinction de Koschmieder 3,912 / visibilité ; Infinity : aucune) et autre
// densité éventuelle (extra(x, y, z) -> 0..1 : nappe nuageuse, CloudLayer.densityAt). 1 = rien entre les deux, sous
// VISIBLE = caché. Ne dépend que des données du jeu (graine, couverture, météo), jamais du réglage de qualité
const STEP = 10;
export function transmittance(field, coverage, a, b, { visibility = Infinity, extra = null } = {}) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const length = Math.hypot(dx, dy, dz);
    let depth = Number.isFinite(visibility) ? 3.912 * length / visibility : 0;
    if (((field && coverage > 0) || extra) && length > 0) {
        const n = Math.max(1, Math.ceil(length / STEP));
        const ds = length / n;
        for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n;
            const x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t;
            const d = Math.max(field && coverage > 0 ? densityAt(field, coverage, x, y, z) : 0, extra ? extra(x, y, z) : 0);
            depth += CLOUD_EXTINCTION * d * ds;
            if (depth > 12) break;   // (déjà opaque)
        }
    }
    return Math.exp(-depth);
}
