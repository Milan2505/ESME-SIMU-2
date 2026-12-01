// Champ de nuages de la partie (chantier « rendu réaliste ») : positions, formes, épaisseurs et opacités des cumulus
// tirées d'une graine, la même pour tous les joueurs d'une partie (graine du vent : code de la partie, voir newWind dans
// simulator.js), et jamais du réglage de qualité. Le rendu (Clouds.js : bouffées, nuages volumiques) ne fait que dessiner
// ces données, plus ou moins finement ; tout ce qui compte pour le jeu en vient : densité au point (« jour blanc »,
// brouillard dans le nuage) et visibilité entre deux points (étiquettes des autres joueurs, voir RemotePlayers.js).
// Module pur (sans three.js ni DOM) : tests/cloud-field.test.js, tests/e2e/visibilite.spec.js.
import { seededRandom } from './Random.js';

export const FIELD = {
    count: 72,          // nombre de nuages pour une couverture de 1 (sur un pavage de 11,2 km : même ciel couvert qu'avant)
    maxCoverage: 4,     // couverture maximale (météo Jour à 100 % : 4 fois plus de nuages)
    radius: 5600,       // demi-côté du carré de nuages, répété comme un pavage autour de la caméra (assez grand pour
                        // que les grands nuages ne se répètent pas à vue)
    minBase: 300,       // altitude de la base des nuages (m) : une base commune par graine (niveau de condensation),
    maxBase: 550,       // à baseJitter près d'un nuage à l'autre (cumulus de beau temps : bases alignées)
    baseJitter: 25,
    minWidth: 300,      // largeur (m) : loi de puissance tronquée N(D) ~ D^-2 (beaucoup de petits, peu de grands :
    maxWidth: 1500,     // médiane ~490 m, 12 % au-dessus de 1 km)
    minAspect: 0.3,     // épaisseur / largeur à une couverture de 1 (grow : plus plats par beau temps)
    maxAspect: 0.5,
};

// Épaisseur selon la météo : facteur de la couverture (0,8 par beau temps, couverture ≤ 0,3 : cumulus plats ; 1 à une
// couverture de 1 ; jusqu'à 1,8 au-delà de 2,5 : ciel instable), base gardée. Fonction pure : même épaisseur pour tous
export const grow = (coverage) => coverage <= 0.3 ? 0.8 : coverage <= 1 ? 0.8 + 0.2 * (coverage - 0.3) / 0.7
    : Math.min(1.8, 1 + 0.8 * (coverage - 1) / 1.5);
// Base (m) et épaisseur (m) d'un nuage du champ pour une couverture
export const cloudBase = (c) => c.y - 0.3 * c.ry;
export const cloudThickness = (c, coverage) => 1.4 * c.ry * grow(coverage);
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
    // (baseOffset : altitude du terrain de référence de la carte, ajoutée aux bases : LFMA est à 107 m sur la carte
    // Provence ; sans elle, bases à 300 à 550 m d'altitude, à peine 200 m au-dessus du terrain, sous le tour de piste)
    const base0 = between(o.minBase, o.maxBase) + (o.baseOffset ?? 0);
    for (let i = 0; i < o.count * o.maxCoverage; i++) {
        // Largeur : loi de puissance tronquée (inverse de la fonction de répartition), exposant 2
        const u = random();
        const width = 1 / (1 / o.minWidth - u * (1 / o.minWidth - 1 / o.maxWidth));
        // Épaisseur à une couverture de 1 ; ry : 1,4 ry = épaisseur (forme du jeu : demi-ellipsoïde sur la base)
        const thick = width * between(o.minAspect, o.maxAspect);
        const ry = thick / 1.4;
        const height = ry;
        const cloud = {
            index: i,
            x: between(-o.radius, o.radius),
            // (base du nuage du jeu : y - 0,3 ry)
            y: base0 + between(-o.baseJitter, o.baseJitter) + 0.3 * ry,
            z: between(-o.radius, o.radius),
            rx: width / 2 * PUFF_SPREAD, ry, rz: width / 2 * PUFF_SPREAD * between(0.6, 1),
            rank: random() * o.maxCoverage,
            opacity: between(0.85, 1),
            width,
        };
        clouds.push(cloud);
        // Bouffées des anciens nuages : 1 pour 12 m de largeur, 75 au plus (grands nuages : bouffées plus grosses)
        const n = Math.round(Math.min(width, 900) / 12);
        for (let p = 0; p < n; p++) {
            const angle = random() * Math.PI * 2;
            const r = Math.sqrt(random());
            const dome = 1 - r * r;
            const dy = height * dome * Math.pow(random(), 0.6);
            puffs.push({
                dx: Math.cos(angle) * r * cloud.rx, dy, dz: Math.sin(angle) * r * cloud.rz,
                // (taille bornée par l'épaisseur : un grand nuage plat n'a pas de bouffées plus hautes que lui)
                size: between(0.19, 0.34) * Math.min(width, 2.2 * thick) * (0.6 + 0.4 * dome),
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
    const span = 2 * field.radius, g = grow(coverage);
    let density = 0;
    for (const c of field.clouds) {
        if (c.rank > coverage) continue;
        const ox = x - c.x - Math.round((x - c.x) / span) * span;
        if (Math.abs(ox) > c.rx) continue;
        const oz = z - c.z - Math.round((z - c.z) / span) * span;
        if (Math.abs(oz) > c.rz) continue;
        // (épaisseur selon la couverture, base fixe : centre à base + 0,7 ry g)
        const ry = c.ry * g;
        const dx = ox / c.rx, dy = (y - (c.y - 0.3 * c.ry) - ry * 0.7) / (ry * 0.7), dz = oz / c.rz;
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
