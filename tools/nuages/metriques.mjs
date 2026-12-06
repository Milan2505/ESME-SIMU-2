// Métriques du banc « nuages zéro défaut » (docs/nuages-zero-defaut.md, §3.5). Module pur : aucun import, tableaux
// typés, utilisable par Node et par un test Playwright. Entrée : le relevé de la sonde (§3.4) ; sortie : un nombre par
// métrique, ou null avec sa raison (image presque sans nuage, phase trop courte : jamais un chiffre sur 50 points).
//
// Ce qui est mesuré est ce que voit le joueur : luminance Rec. 709 des valeurs sRGB 8 bits du canvas final. Trois faits
// du jeu fixent la forme des calculs :
//  - le tramage de la passe finale est FIXE à l'écran (bruit bleu lu par gl_FragCoord, ± 1 niveau en triangle) : il ne
//    scintille pas caméra fixe, mais il ne suit pas un nuage qui bouge. Les écarts temporels se mesurent donc sur des
//    images lissées 3 × 3 (le tramage n'y pèse plus que ~0,15 niveau, et c'est l'échelle où l'œil est le plus sensible) ;
//    le grain, lui, reste au point d'écran : son plancher est le tramage (~0,5 niveau) ;
//  - l'exposition automatique s'adapte d'au plus ~1 % par image : ce gain global lent n'est ni du scintillement ni une
//    traînée, il est retiré (médiane du rapport des deux images, médiane glissante dans le temps : une image isolée plus
//    claire, elle, reste dans l'écart) ;
//  - le masque des nuages n'arrive qu'une image sur 6 : en mouvement il est transporté d'image en image par le champ de
//    déplacement mesuré.
//
// Toutes les métriques se calculent sur les points du masque (opacité des nuages ≥ 0,2) ; « intérieur » : masque érodé
// de 3 points (un bord doux de nuage n'est ni du grain ni une marche). Unités : niveaux de luminance sur 255, sauf
// mention. Tailles en points : `l` (largeur) et `h` (hauteur) ; une image est un tableau de l × h valeurs, ligne à ligne.
//
// Ce que lit chaque métrique : le cadrage `detail` (points natifs) pour le scintillement, le grain, les bandes, les
// lignes, les sautes, les traînées et la montée ; l'image entière `plein` et son masque pour le pompage (points hors
// nuages) ; `lointain` et la caméra pour le clignotement ; `remises` et `gpu` pour le reste. Un défaut qui ne touche
// que l'image hors du cadrage (ligne d'horizon de la couche, par exemple) n'est donc pas vu ici.

export const OPACITE_MASQUE = 0.2;      // opacité des nuages à partir de laquelle un point compte
export const OPACITE_VIDE = 0.05;       // en dessous, sur toutes les prises : point « hors nuages » (pompage)
export const EROSION = 3;               // points retirés au bord du masque pour l'intérieur
export const MIN_POINTS = 500;          // en dessous, pas de chiffre : la métrique est sans objet
export const MIN_POINTS_P99 = 2000;     // un 99e centile porte sur 1 % des points : il en faut au moins 20
export const MIN_LIGNE = 96;            // points intérieurs d'une ligne (colonne) pour chercher une ligne droite
export const LIGNE_SIGMAS = 4.5;         // une ligne compte au-delà de 4,5 fois le bruit sans structure attendu
export const BLOC = 16;                 // côté d'un bloc de la compensation du mouvement (points)
export const FENETRE_FIXE = 60;         // dernières images fixes mesurées (2/3 de la phase au plus : le début converge)
export const SAUTE_COMPTEE = 1;         // niveaux : excès au-dessus de la médiane locale qui compte pour une saute
export const TRAINEE_IMAGES = [2, 30];  // images de la phase fixe (comptées de 1) où se cherche la traînée
export const TRAINEE_FIN = 20;          // dernières images fixes : l'image convergée
export const TRAINEE_PLANCHER = 0.1;    // niveaux : plancher pris au moins à cette valeur (image de synthèse sans bruit)
export const MARCHE = { pas: 5, min: 0.6, max: 4, plat: 0.3, platRelatif: 0.2, portee: 8 };
export const PRISES_FIXES = 0.75;       // part des prises de la phase fixe où un point doit être dans le nuage pour compter
export const MONTEE_DESACCORD = 0.4;    // points : au-delà, les blocs ne s'accordent pas sur un déplacement commun, la paire ne se juge pas
export const LOINTAIN_VITESSE_MAX = 2;  // points de `plein` par image : au-delà, une cellule de 8 points change par le mouvement
// Part des cellules de l'image qui doivent porter un nuage lointain pour que le clignotement se mesure : 1 % de l'image
// (8,4 cellules sur 840). À 20 cellules (2,4 %), 7 scénarios sur 12 du lot rtx étaient sans objet, dont 5 avec des
// nuages lointains à l'image (3 à 9 cellules en moyenne).
export const LOINTAIN_MIN_PART = 0.01;
// Présence lointaine tirée de la sonde (presenceLointaine) : la cellule est « lointaine » quand la moyenne glissante
// (± LOINTAIN_FENETRE images) de la part lointaine de son opacité passe 0,6, et le reste jusqu'à 0,4 ; un nuage y est
// présent quand l'opacité moyenne affichée passe 0,05, et le reste jusqu'à 0,03 (opacités sur 255)
export const LOINTAIN_FENETRE = 15;
export const LOINTAIN_PART = [0.6, 0.4];
export const LOINTAIN_OPACITE = [0.05 * 255, 0.03 * 255];

const SEUIL_MASQUE = Math.round(OPACITE_MASQUE * 255), SEUIL_VIDE = Math.round(OPACITE_VIDE * 255);
// Compensation : pénalités (niveaux² par point et par point d'écart au carré) qui ramènent un bloc sans relief au
// mouvement d'ensemble (sans elles, le tramage décide), amortissement de Lucas-Kanade, relief minimal d'un bloc
const LAMBDA2 = 0.02, MU = 0.01, RELIEF_MIN = 0.01;
const GAIN_PAIRE = 0.03, GAIN_CONVERGEE = 0.1;   // bornes de la variation lente retirée, en part du niveau (par image ; jusqu'à l'image convergée)
const ISOLE = 1.5;                      // points : écart d'un bloc à sa médiane dans le temps au-delà duquel son déplacement est isolé
const DERIVE_MIN = 0.02;                // points par image : en dessous, la phase fixe ne se recale pas

// Liste fermée des métriques : seuils.mjs couvre exactement ces noms. sens 'bas' : plus petit vaut mieux.
export const METRIQUES = Object.freeze({
    scintillementFixe: { unite: 'niveaux', sens: 'bas', description: 'Caméra fixe, dernières images de la phase fixe : écart absolu d\'une image à la suivante (images lissées 3 × 3, gain d\'exposition lent retiré), moyenne sur les points du masque et les images.' },
    scintillementFixeP99: { unite: 'niveaux', sens: 'bas', description: 'Le même écart moyenné dans le temps point par point : 99e centile des points du masque (zone qui scintille dans un nuage calme).' },
    scintillementMouvement: { unite: 'niveaux', sens: 'bas', description: 'Phase mouvement : même écart après compensation du mouvement (blocs de 16 points, raffinement sous le point, image précédente rééchantillonnée), sur l\'intérieur du masque transporté d\'image en image.' },
    scintillementMouvementP99: { unite: 'niveaux', sens: 'bas', description: 'Écart compensé moyenné dans le temps par point d\'écran : 99e centile.' },
    grain: { unite: 'niveaux', sens: 'bas', description: 'Écart type de l\'image moins son lissage 5 × 5 à l\'intérieur des nuages, médiane sur les images fixes (plancher : le tramage, ~0,5).' },
    grainFige: { unite: 'niveaux', sens: 'bas', description: 'Le même écart type sur la moyenne temporelle des images fixes : motif qui ne se moyenne pas.' },
    bandes: { unite: 'part', sens: 'bas', description: 'Part des points intérieurs à 8 points au plus (le long d\'une ligne ou d\'une colonne) d\'une marche franche : palier, saut de 0,6 à 4 niveaux en 5 points, palier ; sur la moyenne temporelle lissée 5 × 5.' },
    lignesH: { unite: 'niveaux', sens: 'bas', description: 'Ligne horizontale la plus marquée de la moyenne temporelle : plus grand écart moyen d\'une ligne à la cubique de ses quatre voisines (au-dessus et au-dessous), sur ses points intérieurs ; 0 si aucune ligne ne dépasse 4,5 fois le bruit sans structure attendu.' },
    lignesV: { unite: 'niveaux', sens: 'bas', description: 'Colonne la plus marquée de la moyenne temporelle : même mesure que lignesH, voisines de gauche et de droite.' },
    sautes: { unite: 'niveaux', sens: 'bas', description: 'Image isolée : pire excès de l\'écart d\'une image à la précédente (mouvement compensé) au-dessus de la médiane locale des écarts, la plus grande des médianes des 4 écarts d\'avant et des 4 d\'après.' },
    sautesNombre: { unite: 'sautes', sens: 'bas', description: 'Nombre de sautes dont l\'excès dépasse 1 niveau (deux écarts voisins : une seule saute, retour A-B-A).' },
    trainees: { unite: 'niveaux × images', sens: 'bas', description: 'Après l\'arrêt net : somme, sur les images 2 à 30 de la phase fixe, de l\'écart moyen à l\'image convergée (moyenne des 20 dernières) au-dessus de son plancher (médiane des 10 images d\'avant ces 20).' },
    traineesImages: { unite: 'images', sens: 'bas', description: 'Nombre d\'images, à partir de la 2e, avant que cet écart passe sous 2 fois le plancher.' },
    clignotementLointain: { unite: 'bascules par 1 000 cellules et par s', sens: 'bas', description: 'Nuages au-delà de 8 km : bascules de présence d\'une cellule (présent, absent, présent ou l\'inverse en 4 images au plus), hors images où la caméra tourne trop vite.' },
    monteeIrregularite: { unite: 'points', sens: 'bas', description: 'Déplacement vertical des nuages à l\'écran d\'une image à la suivante (composante verticale de la compensation, au centre du cadrage) : pire écart à sa tendance (médiane glissante ± 3 images).' },
    pompage: { unite: 'part par s', sens: 'bas', description: 'Caméra fixe : plus grande variation relative par seconde (sur 0,5 s) de la luminance moyenne des points hors nuages.' },
    remisesInattendues: { unite: 'remises', sens: 'bas', description: 'Remises à zéro de l\'historique (nuages, TAA) en plus de celles que le scénario attend pour la même cible.' },
    lignesFixes: { unite: '%', sens: 'bas', description: 'Traits fins figés à l\'écran à travers le nuage (scénarios du halo) : sur la moyenne du palier (avion fixe à l\'écran), nuage à plus de 8 points de l\'avion, part des points (%) dans un groupe fin et long (étendue ≥ 6 points, épaisseur moyenne ≤ 2,5) de points à plus de 2 niveaux de la médiane 7 × 7.' },
    halo: { unite: 'points', sens: 'bas', description: 'Halo autour de l\'avion (vue extérieure dans la couche) : largeur, en points de l\'image pleine résolution, de la bande autour de la silhouette où la luminance du nuage s\'écarte d\'au moins 1 niveau de celle du nuage voisin plus loin (droite ajustée de 32 à 48 points), signe constant, à partir de 3 points ; pire secteur (haut, bas, gauche, droite) du palier et du virage.' },
    haloEcart: { unite: 'niveaux', sens: 'bas', description: 'Halo autour de l\'avion : plus grand écart (en valeur absolue ; signé dans les détails : négatif, liseré sombre) du profil moyen d\'un secteur à la référence, de 3 à 31 points de la silhouette, palier et virage.' },
    gpuNuages: { unite: 'ms', sens: 'bas', description: 'Segment de coût : médiane, image par image, du temps GPU des passes des nuages (marche, résolution de l\'historique, composition, nappe, bouffées).' },
    gpuImage: { unite: 'ms', sens: 'bas', description: 'Segment de coût : médiane du temps GPU de l\'image entière.' },
    ips: { unite: 'i/s', sens: 'haut', description: 'Segment de coût : images par seconde en temps réel.' },
});

// --- Outils -------------------------------------------------------------------------------------------------------

export function mediane(valeurs) {
    const v = Float64Array.from(valeurs).filter((x) => !Number.isNaN(x)).sort();
    if (!v.length) return NaN;
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

export function centile(valeurs, q) {
    const v = Float64Array.from(valeurs).filter((x) => !Number.isNaN(x)).sort();
    return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : NaN;
}

// Médiane glissante (± rayon, bornée aux extrémités, valeurs NaN ignorées)
export function medianeGlissante(serie, rayon) {
    const n = serie.length, r = new Float64Array(n);
    for (let i = 0; i < n; i++) r[i] = mediane(Array.prototype.slice.call(serie, Math.max(0, i - rayon), Math.min(n, i + rayon + 1)));
    return r;
}

// Moyenne (2 × rayon + 1)², séparable ; au bord de l'image, moyenne des points présents
export function lisser(src, l, h, rayon) {
    const tmp = new Float32Array(l * h), dst = new Float32Array(l * h);
    for (let y = 0; y < h; y++) {
        const o = y * l;
        let s = 0;
        for (let x = 0; x <= Math.min(rayon, l - 1); x++) s += src[o + x];
        for (let x = 0; x < l; x++) {
            tmp[o + x] = s / (Math.min(l - 1, x + rayon) - Math.max(0, x - rayon) + 1);
            if (x + rayon + 1 < l) s += src[o + x + rayon + 1];
            if (x - rayon >= 0) s -= src[o + x - rayon];
        }
    }
    const col = new Float64Array(l);
    for (let y = 0; y <= Math.min(rayon, h - 1); y++) for (let x = 0; x < l; x++) col[x] += tmp[y * l + x];
    for (let y = 0; y < h; y++) {
        const n = Math.min(h - 1, y + rayon) - Math.max(0, y - rayon) + 1;
        for (let x = 0; x < l; x++) dst[y * l + x] = col[x] / n;
        if (y + rayon + 1 < h) for (let x = 0; x < l; x++) col[x] += tmp[(y + rayon + 1) * l + x];
        if (y - rayon >= 0) for (let x = 0; x < l; x++) col[x] -= tmp[(y - rayon) * l + x];
    }
    return dst;
}

// Masque binaire (0 / 1) d'une opacité 0-255
export function binaire(opacite, seuil = SEUIL_MASQUE) {
    const m = new Uint8Array(opacite.length);
    for (let i = 0; i < m.length; i++) m[i] = opacite[i] >= seuil ? 1 : 0;
    return m;
}

// Érosion carrée : un point reste si tout son voisinage (± rayon) est dans le masque ; le bord de l'image compte dehors
export function eroder(masque, l, h, rayon) {
    const tmp = new Uint8Array(l * h), dst = new Uint8Array(l * h);
    for (let y = 0; y < h; y++) {
        let serie = 0;      // points consécutifs dans le masque jusqu'à x
        for (let x = 0; x < l; x++) {
            serie = masque[y * l + x] ? serie + 1 : 0;
            if (serie >= 2 * rayon + 1) tmp[y * l + x - rayon] = 1;
        }
    }
    for (let x = 0; x < l; x++) {
        let serie = 0;
        for (let y = 0; y < h; y++) {
            serie = tmp[y * l + x] ? serie + 1 : 0;
            if (serie >= 2 * rayon + 1) dst[(y - rayon) * l + x] = 1;
        }
    }
    return dst;
}

export function compter(masque) {
    let n = 0;
    for (let i = 0; i < masque.length; i++) n += masque[i] ? 1 : 0;
    return n;
}

export function moyenneTemporelle(images, l, h) {
    const m = new Float32Array(l * h);
    for (const im of images) for (let i = 0; i < m.length; i++) m[i] += im[i];
    for (let i = 0; i < m.length; i++) m[i] /= images.length || 1;
    return m;
}

// Moitié de la résolution (moyenne 2 × 2)
function reduire(src, l, h) {
    const l2 = l >> 1, h2 = h >> 1, d = new Float32Array(l2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < l2; x++) {
        const o = 2 * y * l + 2 * x;
        d[y * l2 + x] = (src[o] + src[o + 1] + src[o + l] + src[o + l + 1]) / 4;
    }
    return { d, l: l2, h: h2 };
}

// Image prête pour la compensation : lissée 3 × 3 (f0), ses réductions ÷2 (n1, lissée 3 × 3 elle aussi) et ÷4 (n2).
// Le déplacement se mesure sur les réductions : au point d'écran, le tramage fixe (le même motif dans les deux images)
// pèse autant que le relief d'un nuage et tire la mesure vers « rien n'a bougé » (20 % d'erreur sur un nuage doux) ;
// à la moitié de la résolution et lissé, il ne pèse plus que 1 à 2 %.
export function preparer(image, l, h) {
    const n1 = reduire(image, l, h), n2 = reduire(n1.d, n1.l, n1.h);
    n1.d = lisser(n1.d, n1.l, n1.h, 1);
    return { l, h, f0: lisser(image, l, h, 1), n1, n2 };
}

// --- Compensation du mouvement ---------------------------------------------------------------------------------------

function ssd(cour, prec, l, x0, y0, bw, bh, dx, dy, limite) {
    let s = 0;
    for (let y = 0; y < bh; y++) {
        const oc = (y0 + y) * l + x0, op = (y0 + y + dy) * l + x0 + dx;
        for (let x = 0; x < bw; x++) { const d = cour[oc + x] - prec[op + x]; s += d * d; }
        if (s > limite) return s;
    }
    return s;
}

// Meilleur déplacement entier d'un bloc autour de (cx, cy) ± portee, pénalisé par son écart au déplacement attendu
// (px, py) : un bloc sans relief prend l'entier le plus proche du mouvement d'ensemble. Une source qui sort de l'image
// est comparée sur la partie qui y reste, si elle fait au moins la moitié du bloc (bord par où le décor entre : sans
// cela, le bloc prendrait un faux déplacement qui tient dans l'image) ; null si aucune source n'en garde la moitié.
function chercher(cour, prec, l, h, x0, y0, bw, bh, cx, cy, portee, lambda, px, py) {
    let best = Infinity, bx = 0, by = 0;
    const aire = bw * bh, pen = lambda * aire;
    for (let ey = -portee; ey <= portee; ey++) {
        const dy = cy + ey, ya = Math.max(y0, -dy), yb = Math.min(y0 + bh, h - dy);
        if (yb <= ya) continue;
        for (let ex = -portee; ex <= portee; ex++) {
            const dx = cx + ex, xa = Math.max(x0, -dx), xb = Math.min(x0 + bw, l - dx), n = (xb - xa) * (yb - ya);
            if (xb <= xa || n < aire / 2) continue;
            const p = pen * ((dx - px) ** 2 + (dy - py) ** 2);
            if (p >= best) continue;
            const s = ssd(cour, prec, l, xa, ya, xb - xa, yb - ya, dx, dy, (best - p) * n / aire) * aire / n + p;
            if (s < best) { best = s; bx = dx; by = dy; }
        }
    }
    return best === Infinity ? null : [bx, by];
}

// Déplacement d'ensemble (image ÷4 entière, recouvrement d'au moins la moitié) : départ de la première paire
function rechercheGlobale(cour, prec, l, h, portee) {
    let best = Infinity, bx = 0, by = 0;
    for (let dy = -portee; dy <= portee; dy++) for (let dx = -portee; dx <= portee; dx++) {
        const xa = Math.max(0, -dx), xb = Math.min(l, l - dx), ya = Math.max(0, -dy), yb = Math.min(h, h - dy);
        const n = (xb - xa) * (yb - ya);
        if (xb <= xa || yb <= ya || n < l * h / 2) continue;
        let s = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { const d = cour[y * l + x] - prec[(y + dy) * l + x + dx]; s += d * d; }
        s = s / n + LAMBDA2 * (dx * dx + dy * dy);
        if (s < best) { best = s; bx = dx; by = dy; }
    }
    return [bx, by];
}

// Lucas-Kanade amorti sur un bloc, à partir d'un déplacement entier : rend [dx, dy, relief x, relief y] (relief :
// carré moyen du gradient, dit si la composante est mesurable). L'amortissement ramène vers le déplacement attendu
// (px, py) : un bloc sans relief prend le mouvement d'ensemble, au lieu d'un entier ou de ce que dit le tramage.
function affiner(cour, prec, l, h, x0, y0, bw, bh, d0x, d0y, px, py, { passes = 3, pas = 1, borne = 1.5 } = {}) {
    let dx = d0x, dy = d0y, gxx = 0, gyy = 0;
    for (let it = 0; it < passes; it++) {
        let sxx = 0, syy = 0, sxy = 0, bx = 0, by = 0, n = 0;
        for (let y = Math.max(1, y0); y < Math.min(h - 1, y0 + bh); y++) for (let x = Math.max(1, x0); x < Math.min(l - 1, x0 + bw); x++) {
            const sx = x + dx, sy = y + dy;
            if (sx < 0 || sy < 0 || sx > l - 1 || sy > h - 1) continue;
            const ix = Math.min(l - 2, Math.floor(sx)), iy = Math.min(h - 2, Math.floor(sy)), fx = sx - ix, fy = sy - iy, o = iy * l + ix;
            const w = (prec[o] * (1 - fx) + prec[o + 1] * fx) * (1 - fy) + (prec[o + l] * (1 - fx) + prec[o + l + 1] * fx) * fy;
            const i = y * l + x, gx = (cour[i + 1] - cour[i - 1]) / 2, gy = (cour[i + l] - cour[i - l]) / 2, e = cour[i] - w;
            sxx += gx * gx; syy += gy * gy; sxy += gx * gy; bx += gx * e; by += gy * e; n++;
        }
        if (!n) break;
        gxx = sxx / n; gyy = syy / n;
        sxx += MU * n; syy += MU * n; bx += MU * n * (px - dx); by += MU * n * (py - dy);
        const det = sxx * syy - sxy * sxy;
        // cour(x) = prec(x + d + δ) ≈ w + g·δ, g le gradient (pris sur cour, proche) : δ rend e - g·δ minimal
        const ex = borner((syy * bx - sxy * by) / det, -pas, pas), ey = borner((sxx * by - sxy * bx) / det, -pas, pas);
        dx += ex; dy += ey;
        if (Math.abs(ex) < 0.01 && Math.abs(ey) < 0.01) break;
    }
    // (écart borné depuis le départ : au-delà, le pas a suivi autre chose que le déplacement)
    if (Math.abs(dx - d0x) > borne || Math.abs(dy - d0y) > borne) { dx = d0x; dy = d0y; }
    return [dx, dy, gxx, gyy];
}

// Champ de déplacement de `prec` à `cour` (images préparées) : pour chaque bloc de 16 points, (dx, dy) tel que
// cour(x, y) ≈ prec(x + dx, y + dy). Recherche sur l'image ÷4 (± portee points réduits autour de `centre`, le mouvement
// d'ensemble attendu en points natifs ; sans centre : recherche d'ensemble), puis sous le point sur l'image ÷4 et sur
// l'image ÷2 (Lucas-Kanade, fenêtre de 24 points natifs centrée sur le bloc). reliefX, reliefY : carré moyen du gradient
// (niveaux par point natif) vu par cette dernière étape.
export function champMouvement(prec, cour, { centre = null, portee = 8 } = {}) {
    const { l, h } = cour, colonnes = Math.ceil(l / BLOC), lignes = Math.ceil(h / BLOC), n = colonnes * lignes;
    const champ = { l, h, colonnes, lignes, dx: new Float32Array(n), dy: new Float32Array(n), valide: new Uint8Array(n), reliefX: new Float32Array(n), reliefY: new Float32Array(n) };
    const a2 = prec.n2, b2 = cour.n2, a1 = prec.n1, b1 = cour.n1;
    const c = centre ?? rechercheGlobale(b2.d, a2.d, b2.l, b2.h, 12).map((v) => v * 4);
    const cx = Math.round(c[0] / 4), cy = Math.round(c[1] / 4), fen = Math.min(8, b2.l, b2.h);
    for (let by = 0; by < lignes; by++) for (let bx = 0; bx < colonnes; bx++) {
        const k = by * colonnes + bx, x0 = bx * BLOC, y0 = by * BLOC, bw = Math.min(BLOC, l - x0), bh = Math.min(BLOC, h - y0);
        // ÷4 : fenêtre de 8 × 8 points réduits (32 points natifs) centrée sur le bloc
        const wx = Math.max(0, Math.min(b2.l - fen, Math.round((x0 + bw / 2) / 4 - fen / 2))), wy = Math.max(0, Math.min(b2.h - fen, Math.round((y0 + bh / 2) / 4 - fen / 2)));
        const d2 = chercher(b2.d, a2.d, b2.l, b2.h, wx, wy, fen, fen, cx, cy, portee, LAMBDA2, c[0] / 4, c[1] / 4);
        if (!d2) continue;
        // Sous le point dès l'image ÷4 : le long d'un bord droit de nuage, seul l'écart en travers du bord se mesure ; une
        // recherche entière y glisse de plusieurs points le long du bord pour rattraper une fraction de point en
        // travers. L'amortissement ramène la composante non mesurable au déplacement attendu.
        const e2 = affiner(b2.d, a2.d, b2.l, b2.h, wx, wy, fen, fen, d2[0], d2[1], c[0] / 4, c[1] / 4, { passes: 5, pas: 2, borne: Infinity });
        const x1 = x0 >> 1, y1 = y0 >> 1, bw1 = Math.max(1, bw >> 1), bh1 = Math.max(1, bh >> 1), fx = Math.max(0, x1 - 2), fy = Math.max(0, y1 - 2);
        const [dx, dy, gxx, gyy] = affiner(b1.d, a1.d, b1.l, b1.h, fx, fy, Math.min(b1.l, x1 + bw1 + 2) - fx, Math.min(b1.h, y1 + bh1 + 2) - fy, 2 * e2[0], 2 * e2[1], c[0] / 2, c[1] / 2);
        champ.dx[k] = 2 * dx; champ.dy[k] = 2 * dy; champ.reliefX[k] = gxx / 4; champ.reliefY[k] = gyy / 4; champ.valide[k] = 1;
    }
    // Blocs sans source dans l'image (le décor entre par ce bord) : mouvement d'ensemble, pour l'interpolation du champ
    const vx = [], vy = [];
    for (let k = 0; k < n; k++) if (champ.valide[k]) { vx.push(champ.dx[k]); vy.push(champ.dy[k]); }
    champ.ensemble = vx.length ? [mediane(vx), mediane(vy)] : [c[0], c[1]];
    for (let k = 0; k < n; k++) if (!champ.valide[k]) { champ.dx[k] = champ.ensemble[0]; champ.dy[k] = champ.ensemble[1]; }
    // Sans déplacement attendu, la recherche d'ensemble ne le donne qu'à 4 points près : second passage avec le
    // mouvement d'ensemble mesuré (les blocs sans relief le prennent au lieu de cet entier)
    return centre ? champ : champMouvement(prec, cour, { centre: champ.ensemble, portee });
}

// Image rééchantillonnée par le champ (× facteur) : rend r(x, y) = image(x + f·dx, y + f·dy), le déplacement de chaque
// point étant interpolé entre les centres des blocs (un roulis lent est suivi sans cassure au bord des blocs) ; NaN quand
// la source est hors de l'image.
export function compenser(image, champ, facteur = 1) {
    const { l, h, colonnes, lignes, dx, dy } = champ, r = new Float32Array(l * h);
    const axe = (n, blocs) => {
        const i0 = new Int32Array(n), i1 = new Int32Array(n), f = new Float32Array(n);
        for (let x = 0; x < n; x++) {
            const u = (x - (BLOC / 2 - 0.5)) / BLOC, i = Math.max(0, Math.min(blocs - 1, Math.floor(u)));
            i0[x] = i; i1[x] = Math.min(blocs - 1, i + 1); f[x] = Math.max(0, Math.min(1, u - i));
        }
        return [i0, i1, f];
    };
    const [xa, xb, xf] = axe(l, colonnes), [ya, yb, yf] = axe(h, lignes);
    for (let y = 0; y < h; y++) {
        const ra = ya[y] * colonnes, rb = yb[y] * colonnes, fy = yf[y];
        for (let x = 0; x < l; x++) {
            const fx = xf[x], a = ra + xa[x], b = ra + xb[x], c = rb + xa[x], d = rb + xb[x];
            const sx = x + facteur * ((dx[a] * (1 - fx) + dx[b] * fx) * (1 - fy) + (dx[c] * (1 - fx) + dx[d] * fx) * fy);
            const sy = y + facteur * ((dy[a] * (1 - fx) + dy[b] * fx) * (1 - fy) + (dy[c] * (1 - fx) + dy[d] * fx) * fy);
            if (!(sx >= 0 && sy >= 0 && sx <= l - 1 && sy <= h - 1)) { r[y * l + x] = NaN; continue; }
            const ix = Math.min(l - 2, Math.floor(sx)), iy = Math.min(h - 2, Math.floor(sy)), gx = sx - ix, gy = sy - iy, o = iy * l + ix;
            r[y * l + x] = (image[o] * (1 - gx) + image[o + 1] * gx) * (1 - gy) + (image[o + l] * (1 - gx) + image[o + l + 1] * gx) * gy;
        }
    }
    return r;
}

const borner = (v, a, b) => Math.max(a, Math.min(b, v));

// Variation lente de toute l'image (exposition automatique, lumière qui change) entre `prec` et `cour` : elle se juge
// par `pompage`, pas comme un scintillement ni une traînée. Ce n'est pas un gain unique : l'exposition passe par la
// courbe de ton, un nuage presque blanc bouge moins qu'un nuage gris (un seul rapport médian laissait 0,4 niveau de
// « scintillement » et 200 de « traînée » pour une exposition qui varie de ± 10 % par seconde). Transfert par tranche
// de 16 niveaux de `prec` : médiane de cour - prec sur un point du masque sur 3 (une tache locale, un scintillement de
// moyenne nulle ne la déplacent pas) ; NaN sous 40 points dans la tranche.
const TRANCHES = 16, TRANCHE = 256 / TRANCHES, TRANCHE_MIN = 40;
export function transfert(cour, prec, masque) {
    const listes = Array.from({ length: TRANCHES }, () => []);
    for (let i = 1; i < cour.length; i += 3) {
        if (!masque[i] || Number.isNaN(prec[i]) || Number.isNaN(cour[i])) continue;
        listes[borner(Math.floor(prec[i] / TRANCHE), 0, TRANCHES - 1)].push(cour[i] - prec[i]);
    }
    return Float64Array.from(listes, (v) => (v.length >= TRANCHE_MIN ? mediane(v) : NaN));
}

// Transferts d'une suite de paires rendus lents et bornés : médiane glissante dans le temps (± `rayon` paires : le
// saut d'une image isolée n'est pas retiré, c'est une saute), écart borné à `borne` × le niveau de la tranche (2 niveaux
// au moins), tranches sans mesure prises à leur voisine mesurée (0 s'il n'y en a aucune). `suite[k]` : Float64Array
// des tranches, ou null.
export function transfertsLents(suite, rayon, borne) {
    const n = suite.length, sortie = suite.map((t) => (t ? new Float64Array(TRANCHES) : null));
    for (let b = 0; b < TRANCHES; b++) {
        const lent = rayon > 0 ? medianeGlissante(suite.map((t) => (t ? t[b] : NaN)), rayon) : suite.map((t) => (t ? t[b] : NaN));
        const limite = Math.max(2, borne * (b + 0.5) * TRANCHE);
        for (let k = 0; k < n; k++) if (sortie[k]) sortie[k][b] = Number.isNaN(lent[k]) ? NaN : borner(lent[k], -limite, limite);
    }
    for (const t of sortie) {
        if (!t) continue;
        const mesurees = [];
        for (let b = 0; b < TRANCHES; b++) if (!Number.isNaN(t[b])) mesurees.push(b);
        for (let b = 0; b < TRANCHES; b++) {
            if (!Number.isNaN(t[b])) continue;
            t[b] = mesurees.length ? t[mesurees.reduce((m, x) => (Math.abs(x - b) < Math.abs(m - b) ? x : m))] : 0;
        }
    }
    return sortie;
}

// Valeur de `prec` portée par le transfert `t` (interpolé entre les centres des tranches)
function porter(v, t) {
    const u = borner(v / TRANCHE - 0.5, 0, TRANCHES - 1), b = Math.min(TRANCHES - 2, Math.floor(u)), p = u - b;
    return v + t[b] * (1 - p) + t[b + 1] * p;
}

// Écarts d'une suite de paires { cour, prec, masque } (images lissées, prec déjà compensée, NaN hors image) : écart
// moyen par paire (NaN sous `minPoints`), moyenne sur les points et les images des paires retenues (`retenir(i)`), 99e
// centile des points (écart moyenné dans le temps, points vus dans un quart des paires retenues au moins).
function ecarts(paires, l, h, { minPoints = MIN_POINTS, retenir = () => true } = {}) {
    const lent = transfertsLents(paires.map((p) => (p ? transfert(p.cour, p.prec, p.masque) : null)), 3, GAIN_PAIRE);
    const serie = new Float64Array(paires.length).fill(NaN), comptes = new Uint32Array(paires.length);
    // Premier passage : écart moyen de chaque paire (la série des sautes)
    paires.forEach((p, k) => {
        if (!p) return;
        let s = 0, n = 0;
        for (let i = 0; i < l * h; i++) {
            if (!p.masque[i]) continue;
            const e = Math.abs(p.cour[i] - porter(p.prec[i], lent[k]));
            if (!Number.isNaN(e)) { s += e; n++; }
        }
        if (n < minPoints) return;
        serie[k] = s / n;
        comptes[k] = n;
    });
    // Second passage : moyenne et centile sur les paires retenues, sans celles d'une saute comptée. Une image isolée
    // (nuages absents une image, caméra qui saute) est une saute, jugée comme telle : laissée dans la moyenne, ses deux
    // paires donnaient à elles seules 1 niveau de « scintillement » sur 60 images.
    const pics = new Set(sautes(serie).toutes);
    const somme = new Float32Array(l * h), vus = new Uint16Array(l * h);
    let total = 0, points = 0, retenues = 0;
    paires.forEach((p, k) => {
        if (!p || !comptes[k] || pics.has(k) || !retenir(k)) return;
        for (let i = 0; i < l * h; i++) {
            if (!p.masque[i]) continue;
            const e = Math.abs(p.cour[i] - porter(p.prec[i], lent[k]));
            if (Number.isNaN(e)) continue;
            somme[i] += e; vus[i]++;
        }
        total += serie[k] * comptes[k]; points += comptes[k]; retenues++;
    });
    const parPoint = [], besoin = Math.max(1, Math.ceil(retenues / 4));
    for (let i = 0; i < l * h; i++) if (vus[i] >= besoin) parPoint.push(somme[i] / vus[i]);
    return {
        serie, paires: retenues, points: retenues ? Math.round(points / retenues) : 0, sautes: pics.size,
        moyenne: retenues ? total / points : null,
        p99: retenues && parPoint.length >= MIN_POINTS_P99 ? centile(parPoint, 0.99) : null,
    };
}

// Scintillement caméra fixe. `images` : phase fixe (brutes ou recalées) ; `masque` : binaire, fixe ; `fenetre` : nombre
// de dernières images qui comptent pour la moyenne et le centile (la série, elle, couvre toute la phase : sautes).
// Rend { moyenne, p99, serie, paires, points } ; serie[k] : écart moyen de l'image k à l'image k - 1.
export function scintillementFixe(images, masque, l, h, { fenetre = images.length, exclues = null } = {}) {
    const f = images.map((im) => lisser(im, l, h, 1)), debut = images.length - fenetre;
    const paires = f.map((cour, k) => (k && !exclues?.has(k) ? { cour, prec: f[k - 1], masque } : null));
    return ecarts(paires, l, h, { retenir: (k) => k > debut });
}

// Scintillement en mouvement. `images` : suite d'images ; `masques` : [{ image (rang dans `images`), masque (opacité
// 0-255) }], une image sur 6. Chaque image est comparée à la précédente compensée, sur l'intérieur du masque transporté
// de la dernière prise jusqu'à elle par le champ. Rend en plus `vertical` : déplacement vertical des nuages par paire
// (points par image, au centre du cadrage, d'après les blocs de nuage au relief vertical suffisant, pondérés par ce
// relief ; NaN s'il y en a moins de 3) et `desaccord` : 3e quartile de l'écart des blocs à leur déplacement commun.
export function scintillementMouvement(images, masques, l, h, { exclues = null } = {}) {
    const prises = new Map(masques.map((m) => [m.image, eroder(binaire(m.masque), l, h, EROSION)]));
    // Prise presque vide entre deux prises pleines (nuages absents le temps d'une image, tombée sur une prise) : écartée,
    // le masque de la prise d'avant continue d'être transporté ; sinon les 6 paires suivantes ne seraient pas mesurées,
    // la saute comprise
    const rangs = [...prises.keys()].sort((a, b) => a - b), comptes = rangs.map((r) => compter(prises.get(r)));
    for (let k = 1; k + 1 < rangs.length; k++) if (comptes[k] < comptes[k - 1] / 2 && comptes[k + 1] >= 0.75 * comptes[k - 1]) prises.delete(rangs[k]);
    const n = images.length, vertical = new Float64Array(n).fill(NaN), desaccord = new Float64Array(n).fill(NaN), paires = new Array(n).fill(null);
    const pretes = images.map((im) => preparer(im, l, h)), champs = [null];
    for (let i = 1, centre = null; i < n; i++) { champs.push(champMouvement(pretes[i - 1], pretes[i], { centre })); centre = champs[i].ensemble; }
    ecarterIsoles(champs);
    let prise = prises.get(0) ?? null, cumul = null;
    for (let i = 1; i < n; i++) {
        const prec = pretes[i - 1], cour = pretes[i], champ = champs[i], { colonnes, lignes } = champ, blocs = colonnes * lignes;
        // Transport du masque : déplacement cumulé de chaque bloc depuis la dernière prise (NaN : sorti de l'image)
        if (prises.has(i)) { prise = prises.get(i); cumul = null; } else if (prise) {
            const suite = { x: new Float32Array(blocs), y: new Float32Array(blocs) };
            for (let k = 0; k < blocs; k++) {
                let ax = champ.dx[k], ay = champ.dy[k];
                if (cumul) {
                    const bx = Math.floor(((k % colonnes) * BLOC + BLOC / 2 + ax) / BLOC), by = Math.floor((Math.floor(k / colonnes) * BLOC + BLOC / 2 + ay) / BLOC);
                    if (bx < 0 || by < 0 || bx >= colonnes || by >= lignes) ax = NaN;
                    else { ax += cumul.x[by * colonnes + bx]; ay += cumul.y[by * colonnes + bx]; }
                }
                suite.x[k] = ax; suite.y[k] = ay;
            }
            cumul = suite;
        }
        if (prise) {
            const masque = cumul ? new Uint8Array(l * h) : prise, dansBloc = new Uint16Array(blocs);
            for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
                const k = Math.floor(y / BLOC) * colonnes + Math.floor(x / BLOC);
                if (cumul) {
                    if (Number.isNaN(cumul.x[k])) continue;
                    const sx = x + Math.round(cumul.x[k]), sy = y + Math.round(cumul.y[k]);
                    if (sx < 0 || sy < 0 || sx >= l || sy >= h || !prise[sy * l + sx]) continue;
                    masque[y * l + x] = 1;
                } else if (!masque[y * l + x]) continue;
                dansBloc[k]++;
            }
            if (!exclues?.has(i)) paires[i] = { cour: cour.f0, prec: compenser(prec.f0, champ), masque };
            const retenus = [];
            for (let k = 0; k < blocs; k++) {
                if (!champ.valide[k] || champ.isole[k] || champ.reliefY[k] < RELIEF_MIN || dansBloc[k] < BLOC * BLOC / 2) continue;
                retenus.push([k % colonnes - (colonnes - 1) / 2, Math.floor(k / colonnes) - (lignes - 1) / 2, champ.dy[k], champ.reliefY[k]]);
            }
            // (le champ donne la source dans l'image d'avant : le nuage s'est déplacé de l'opposé)
            if (retenus.length >= 3 && !exclues?.has(i)) { const c = deplacementAuCentre(retenus); vertical[i] = -c.valeur; desaccord[i] = c.desaccord; }
        }
    }
    return { ...ecarts(paires, l, h), vertical, desaccord };
}

// Déplacement au centre du cadrage d'un ensemble de blocs [u, v, valeur, poids] (u, v : rang du bloc compté du centre) :
// plan valeur ≈ a + b u + c v ajusté par moindres carrés pondérés, rendu en (0, 0). En montée vers une couche, les
// nuages grossissent : leur déplacement vertical change du haut au bas de l'image (et de gauche à droite en roulis) ;
// une simple moyenne bougerait avec les blocs qui entrent et sortent du nuage. Pentes amorties (peu de blocs, ou tous
// sur une ligne : c'est alors la moyenne pondérée) ; second ajustement sans le quart des poids aux plus grands
// résidus (blocs mal appariés).
function deplacementAuCentre(blocs) {
    let garde = blocs, plan = [0, 0, 0];
    for (let tour = 0; tour < 2; tour++) {
        let s = 0, su = 0, sv = 0, suu = 0, svv = 0, suv = 0, sz = 0, suz = 0, svz = 0;
        for (const [u, v, z, w] of garde) { s += w; su += w * u; sv += w * v; suu += w * u * u; svv += w * v * v; suv += w * u * v; sz += w * z; suz += w * u * z; svz += w * v * z; }
        const r = 0.05 * s, A = suu + r, B = svv + r;
        const det = s * (A * B - suv * suv) - su * (su * B - suv * sv) + sv * (su * suv - A * sv);
        plan = [
            (sz * (A * B - suv * suv) - su * (suz * B - suv * svz) + sv * (suz * suv - A * svz)) / det,
            (s * (suz * B - suv * svz) - sz * (su * B - suv * sv) + sv * (su * svz - suz * sv)) / det,
            (s * (A * svz - suz * suv) - su * (su * svz - suz * sv) + sz * (su * suv - A * sv)) / det,
        ];
        if (tour) break;
        const tri = garde.map((p) => [Math.abs(p[2] - plan[0] - plan[1] * p[0] - plan[2] * p[1]), p]).sort((p, q) => p[0] - q[0]);
        garde = [];
        for (let k = 0, cumul = 0; k < tri.length && cumul < 0.75 * s; k++) { garde.push(tri[k][1]); cumul += tri[k][1][3]; }
    }
    // Désaccord des blocs : 3e quartile de leur écart au plan (tous les blocs, pas seulement ceux gardés). Quand
    // l'appareil entre dans un nuage, les volutes proches défilent chacune à sa vitesse et les blocs ne s'accordent plus :
    // la valeur au centre n'est plus la mesure d'un déplacement commun
    return { valeur: plan[0], desaccord: centile(blocs.map(([u, v, z]) => Math.abs(z - plan[0] - plan[1] * u - plan[2] * v)), 0.75) };
}

// Déplacements isolés d'un bloc : sur un dégradé, un saut de luminosité d'une seule image ressemble à un déplacement (le
// bloc « trouve » la même valeur plus loin) et la compensation l'absorberait. Le mouvement de la caméra et des nuages
// est régulier : un bloc dont le déplacement, rapporté à celui de l'ensemble de l'image, s'écarte de plus de 1,5 point
// de sa médiane sur 5 paires (± 2) reprend la médiane de ses déplacements. Un à-coup commun à toute l'image n'est pas
// touché (il suit l'ensemble), un changement qui dure non plus (la médiane le suit).
function ecarterIsoles(champs) {
    const n = champs.length, blocs = n > 1 ? champs[1].dx.length : 0;
    const brut = champs.map((c) => (c ? { dx: Float32Array.from(c.dx), dy: Float32Array.from(c.dy), e: c.ensemble } : null));
    for (let i = 1; i < n; i++) {
        const a = Math.max(1, i - 2), b = Math.min(n - 1, i + 2), isole = champs[i].isole = new Uint8Array(blocs);
        if (b - a < 2) continue;
        const voisins = brut.slice(a, b + 1);
        for (let k = 0; k < blocs; k++) {
            const rx = mediane(voisins.map((v) => v.dx[k] - v.e[0])), ry = mediane(voisins.map((v) => v.dy[k] - v.e[1]));
            if (Math.hypot(brut[i].dx[k] - brut[i].e[0] - rx, brut[i].dy[k] - brut[i].e[1] - ry) <= ISOLE) continue;
            champs[i].dx[k] = mediane(voisins.map((v) => v.dx[k])); champs[i].dy[k] = mediane(voisins.map((v) => v.dy[k])); isole[k] = 1;
        }
    }
}

// Dérive constante de la phase fixe (nuages portés par le vent, caméra immobile) : champ par image, mesuré entre deux
// images tardives (traînées éteintes) ; null si elle est négligeable (c'est le cas tant que les nuages ne dérivent pas :
// les images servent alors telles quelles, sans rééchantillonnage). Une dérive est constante : elle doit se retrouver,
// à 30 % près, entre les deux images de l'intervalle d'avant. Sans ce contrôle, des nuages remis à zéro au milieu de
// la phase (image brute, puis reconvergence) passaient pour une dérive, et toute la phase était rééchantillonnée de
// travers (traînées de 6 à 20, grain figé adouci).
export function deriveFixe(images, l, h, ecart = Math.min(30, Math.floor((images.length - 1) / 2))) {
    const n = images.length;
    if (ecart < 10 || n < 2 * ecart + 1) return null;
    const mesurer = (de, vers) => {
        const champ = champMouvement(preparer(images[de], l, h), preparer(images[vers], l, h), { centre: [0, 0] });
        // (dérive retenue si un quart au moins des blocs au relief net la montrent : un bloc isolé que le scintillement a
        // déplacé ne suffit pas)
        const vitesses = [], vx = [], vy = [];
        for (let k = 0; k < champ.dx.length; k++) {
            champ.dx[k] /= ecart; champ.dy[k] /= ecart;
            if (!champ.valide[k] || champ.reliefX[k] + champ.reliefY[k] < 5 * RELIEF_MIN) continue;
            vitesses.push(Math.hypot(champ.dx[k], champ.dy[k])); vx.push(champ.dx[k]); vy.push(champ.dy[k]);
        }
        // (et si leur déplacement médian, en vecteur, en fait la moitié : des blocs que le bruit déplace chacun de son côté
        // ont une vitesse, pas de dérive commune)
        const v = [mediane(vx), mediane(vy)];
        return { champ, vue: vitesses.length >= 4 && centile(vitesses, 0.75) >= DERIVE_MIN && Math.hypot(...v) >= DERIVE_MIN / 2, v };
    };
    const tard = mesurer(n - 1 - ecart, n - 1);
    if (!tard.vue) return null;
    const tot = mesurer(n - 1 - 2 * ecart, n - 1 - ecart);
    if (!tot.vue || Math.hypot(tard.v[0] - tot.v[0], tard.v[1] - tot.v[1]) > Math.max(DERIVE_MIN / 2, 0.3 * Math.hypot(...tard.v))) return null;
    return tard.champ;
}

// Images de la phase fixe ramenées sur la dernière (dérive retirée) ; `dedans` : points dont la source reste dans
// l'image pour toutes
export function recaler(images, derive, l, h) {
    const dedans = new Uint8Array(l * h).fill(1), n = images.length;
    const recalees = images.map((im, k) => {
        if (k === n - 1) return Float32Array.from(im);
        // (le champ va d'une image à la précédente : la dernière image se retrouve dans l'image k à (n - 1 - k) pas)
        const r = compenser(im, derive, n - 1 - k);
        for (let i = 0; i < r.length; i++) if (Number.isNaN(r[i])) { r[i] = im[i]; dedans[i] = 0; }
        return r;
    });
    return { images: recalees, dedans };
}

// --- Défauts fixes ---------------------------------------------------------------------------------------------------

// Écart type de l'image moins son lissage 5 × 5, sur les points de `interieur`
export function grainImage(image, interieur, l, h) {
    const lisse = lisser(image, l, h, 2);
    let s = 0, s2 = 0, n = 0;
    for (let i = 0; i < l * h; i++) if (interieur[i]) { const d = image[i] - lisse[i]; s += d; s2 += d * d; n++; }
    return n >= MIN_POINTS ? Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) : null;
}

// Grain : médiane sur les images
export function grain(images, interieur, l, h) {
    const g = images.map((im) => grainImage(im, interieur, l, h));
    return g.length && g[0] !== null ? mediane(g) : null;
}

// Grain figé : celui de la moyenne temporelle
export function grainFige(images, interieur, l, h) {
    return images.length ? grainImage(moyenneTemporelle(images, l, h), interieur, l, h) : null;
}

// Marches d'une ligne de `n` valeurs lissées (b) dont les points intérieurs sont `dans` : marque les points à 8 points
// au plus d'une marche franche. Marche en c : saut R(c) = b(c + 3) - b(c - 2) de `min` à 4 niveaux, plus fort que ses
// voisins à ± 2, entre deux paliers (|R(c - 5)| et |R(c + 5)| sous 0,3 niveau ou 20 % du saut, leur somme sous 0,3
// niveau ou 40 % : une marche oblique à 45° monte sur 10 points, 75 % au centre) ; tout dans la même suite intérieure.
// Les marches doivent donc être espacées d'au moins 11 points (pente du dégradé sous 1/11 de la marche par point) :
// plus serrées, elles ne font plus de paliers visibles.
function marcherLigne(b, dans, n, marque, min) {
    const { pas, max, plat, platRelatif, portee } = MARCHE, av = Math.ceil(pas / 2), ar = pas - av;   // 3 et 2
    const R = (c) => b[c + av] - b[c - ar];
    let debut = 0;
    while (debut < n) {
        if (!dans[debut]) { debut++; continue; }
        let fin = debut;
        while (fin + 1 < n && dans[fin + 1]) fin++;
        for (let c = debut + ar + pas; c + av + pas <= fin; c++) {
            const r = Math.abs(R(c));
            if (r < min || r > max) continue;
            if (r < Math.abs(R(c - 1)) || r < Math.abs(R(c + 1)) || r < Math.abs(R(c - 2)) || r < Math.abs(R(c + 2))) continue;
            // (les deux paliers ensemble aussi : dans un dégradé lent tramé, le bruit aplatit parfois un côté, pas les
            // deux)
            const tolerance = Math.max(plat, platRelatif * r), avant = R(c - pas), apres = R(c + pas);
            if (Math.abs(avant) > tolerance || Math.abs(apres) > tolerance) continue;
            if (Math.abs(avant + apres) > Math.max(plat, 2 * platRelatif * r)) continue;
            for (let x = Math.max(debut, c - portee + 1); x <= Math.min(fin, c + portee); x++) marque[x] = 1;
        }
        debut = fin + 1;
    }
}

// Bandes : part des points intérieurs proches d'une marche franche, lignes puis colonnes, sur l'image moyenne lissée
// 5 × 5 (le tramage fixe n'y pèse plus que ~0,1 niveau ; une marche d'un niveau y monte en 5 points)
export function bandes(moyenne, interieur, l, h) {
    const total = compter(interieur);
    if (total < MIN_POINTS) return null;
    const b = lisser(moyenne, l, h, 2), marque = new Uint8Array(l * h);
    // Saut minimal : 0,6 niveau, ou 4 fois le bruit que le grain figé laisse dans R (différence de deux moyennes de 25
    // points : écart type du grain × √2 / 5) : un grain fort masque les marches, il n'en fabrique pas
    let s2 = 0;
    for (let i = 0; i < l * h; i++) if (interieur[i]) s2 += (moyenne[i] - b[i]) ** 2;
    const min = Math.max(MARCHE.min, 4 * Math.SQRT2 / 5 * Math.sqrt(s2 / total));
    const n = Math.max(l, h), ligne = new Float32Array(n), dans = new Uint8Array(n), m = new Uint8Array(n);
    const balayer = (longueur, autres, indice) => {
        for (let j = 0; j < autres; j++) {
            for (let i = 0; i < longueur; i++) { const k = indice(i, j); ligne[i] = b[k]; dans[i] = interieur[k]; m[i] = 0; }
            marcherLigne(ligne, dans, longueur, m, min);
            for (let i = 0; i < longueur; i++) if (m[i]) marque[indice(i, j)] = 1;
        }
    };
    balayer(l, h, (x, y) => y * l + x);
    balayer(h, l, (y, x) => y * l + x);
    let touches = 0;
    for (let i = 0; i < l * h; i++) if (marque[i] && interieur[i]) touches++;
    return touches / total;
}

// Lignes droites : pour chaque ligne (colonne) d'au moins 96 points intérieurs dont les quatre voisins (± 1, ± 2 dans
// l'autre sens) le sont aussi, moyenne r sur ces points de d = m(0) - (4 (m(-1) + m(1)) - (m(-2) + m(2))) / 6 : l'écart
// du point à la cubique qui passe par ses quatre voisins. Une ligne d'un niveau sur toute la largeur du nuage donne 1 ;
// un dégradé, la courbure d'un bord doux de nuage (même droit et aligné) ou un bord oblique donnent ~0 ; une marche
// droite de q niveaux donne q / 2. Du bruit sans structure d'écart type s (celui de d sur tout l'intérieur) donne
// s / √points par ligne : une ligne ne compte que si elle dépasse LIGNE_SIGMAS fois ce bruit attendu (un grain fort
// n'est pas une ligne ; sur 144 lignes, moins d'une fausse ligne pour mille images). La valeur est le plus grand |r|
// des lignes qui comptent, 0 s'il n'y en a pas ; null si aucune ligne n'a 96 points.
export function lignes(moyenne, interieur, l, h) {
    const pire = (longueur, autres, indice) => {
        const r = [];
        let s2 = 0, total = 0;
        for (let j = 2; j < autres - 2; j++) {
            let s = 0, n = 0;
            for (let i = 0; i < longueur; i++) {
                const k = indice(i, j), a = indice(i, j - 1), c = indice(i, j + 1), a2 = indice(i, j - 2), c2 = indice(i, j + 2);
                if (!(interieur[k] && interieur[a] && interieur[c] && interieur[a2] && interieur[c2])) continue;
                const d = moyenne[k] - (4 * (moyenne[a] + moyenne[c]) - (moyenne[a2] + moyenne[c2])) / 6;
                s += d; s2 += d * d; n++;
            }
            total += n;
            if (n >= MIN_LIGNE) r.push([Math.abs(s / n), n]);
        }
        if (!r.length) return null;
        const bruit = Math.sqrt(s2 / total);
        return r.reduce((max, [v, n]) => (v > LIGNE_SIGMAS * bruit / Math.sqrt(n) ? Math.max(max, v) : max), 0);
    };
    return { h: pire(l, h, (x, y) => y * l + x), v: pire(h, l, (y, x) => y * l + x) };
}

// Lignes fixes (06/12/2026, cause 2) : traits fins et figés à travers le nuage (le long des crêtes du relief vu sous la
// couche, relevés à la main par la relecture de la cause 2 : 0 % des points sur la référence, 1,1 à 1,9 % à 8b16d7d), que
// `lignes` ne voit pas (elles ne sont ni horizontales ni verticales, ni longues de 96 points). Sur une moyenne temporelle
// (palier du halo, voir mesurer) : écart e de chaque point retenu à la médiane de son voisinage (2 rayon + 1)² ; une médiane garde un
// dégradé et un bord droit (bord de nuage net ou doux : e ~ 0) mais retire un trait plus fin que le rayon. Points à plus
// de `ecart` niveaux, regroupés par voisinage (8 voisins, même signe) : un groupe compte comme une ligne s'il s'étend sur
// `longueur` points au moins (plus grand côté de sa boîte), reste fin (points ≤ `epaisseur` × étendue) et allongé (moments
// principaux λ1 ≥ `allongement` λ2). Un grain figé
// fort (motif sans structure, jugé par grainFige) forme des amas épais, pas des lignes. Rend { part, brute, p999, points,
// lignes } : part en % des points retenus dans une ligne, brute en % de tous les points à plus de `ecart` niveaux (même
// mesure que la relecture), p999 = 99,9e centile de |e| (niveaux) ; null sous MIN_POINTS points retenus. `retenus` :
// points dont tout le voisinage est jugé utilisable (intérieur du masque, ou nuage loin de l'avion).
export const LIGNES_FIXES = Object.freeze({
    rayon: 3,          // points : voisinage 7 × 7 de la médiane (un trait de 1 à 3 points disparaît de la médiane)
    ecart: 2,          // niveaux : consigne de l'utilisateur (05/12/2026) : « lignes claires à 0 % (> 2 niveaux) »
    longueur: 6,       // points : étendue minimale d'une ligne (un point isolé, un petit amas de bruit ne comptent pas)
    epaisseur: 2.5,    // points : épaisseur moyenne maximale (points du groupe / étendue)
    allongement: 9,    // rapport des moments principaux du groupe (λ1 / λ2) : longueur ≥ 3 fois la largeur (un amas de grain
                       // ramifié peut être fin en moyenne sans être allongé)
    avion: 8,          // points : voisinage de l'avion écarté (silhouette : bord anticrénelé, décalage du TAA, halo jugé à part)
});
export function lignesFixes(moyenne, retenus, l, h, { reglages = LIGNES_FIXES } = {}) {
    const R = reglages.rayon, n = l * h, e = new Float32Array(n), fort = new Int8Array(n), fenetre = new Float64Array((2 * R + 1) ** 2);
    const ecarts = [];
    for (let y = R; y < h - R; y++) for (let x = R; x < l - R; x++) {
        const i = y * l + x;
        if (!retenus[i]) continue;
        let k = 0;
        for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) fenetre[k++] = moyenne[i + dy * l + dx];
        fenetre.sort();
        e[i] = moyenne[i] - fenetre[fenetre.length >> 1];
        ecarts.push(Math.abs(e[i]));
        if (e[i] > reglages.ecart) fort[i] = 1;
        else if (e[i] < -reglages.ecart) fort[i] = -1;
    }
    if (ecarts.length < MIN_POINTS) return null;
    let brute = 0, dansLignes = 0, nombre = 0;
    const pile = new Int32Array(n), vu = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        if (!fort[i] || vu[i]) continue;
        const signe = fort[i];
        let haut = 0, compte = 0, x0 = l, x1 = -1, y0 = h, y1 = -1, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
        pile[haut++] = i; vu[i] = 1;
        while (haut) {
            const j = pile[--haut], x = j % l, y = (j - x) / l;
            compte++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx, yy = y + dy, k = yy * l + xx;
                if (xx < 0 || yy < 0 || xx >= l || yy >= h || vu[k] || fort[k] !== signe) continue;
                vu[k] = 1; pile[haut++] = k;
            }
        }
        brute += compte;
        const etendue = Math.max(x1 - x0 + 1, y1 - y0 + 1);
        const cxx = sxx / compte - (sx / compte) ** 2, cyy = syy / compte - (sy / compte) ** 2, cxy = sxy / compte - (sx / compte) * (sy / compte);
        const demi = (cxx + cyy) / 2, ecartL = Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy), l1 = demi + ecartL, l2 = Math.max(0, demi - ecartL);
        if (etendue >= reglages.longueur && compte <= reglages.epaisseur * etendue && l1 >= reglages.allongement * l2) { dansLignes += compte; nombre++; }
    }
    return { part: 100 * dansLignes / ecarts.length, brute: 100 * brute / ecarts.length, p999: centile(ecarts, 0.999), points: ecarts.length, lignes: nombre };
}

// Lignes fixes sur le recadrage de la silhouette (scénarios du halo) : moyenne des relevés de la phase `phase` (HALO.phases)
// au même recadrage que le dernier ; points de nuage (opacité ≥ OPACITE_MASQUE sur la prise du masque la plus proche)
// à plus de LIGNES_FIXES.avion points de la silhouette. null sans relevé de silhouette dans la phase
export function lignesFixesSilhouette(releve, phase = 'fixe', { reglages = LIGNES_FIXES } = {}) {
    const cadence = releve?.cadence || 60, [a, b] = HALO.phases[phase];
    const formes = (releve?.silhouettes ?? []).filter((f) => (f.image + 1) / cadence > a - 1e-9 && (f.image + 1) / cadence <= b + 1e-9);
    if (!formes.length) return null;
    const ref = formes[formes.length - 1], l = ref.largeur, h = ref.hauteur;
    const memes = formes.filter((f) => f.largeur === l && f.hauteur === h && f.x === ref.x && f.y === ref.y);
    const moyenne = new Float32Array(l * h);
    for (const f of memes) for (let i = 0; i < l * h; i++) moyenne[i] += f.luminance[i] / memes.length;
    const dist = distanceSilhouette(ref.silhouette, l, h), retenus = new Uint8Array(l * h);
    const pl = releve.plein, rendu = releve.etat?.rendu;
    let m = null;
    for (const x of releve.masques ?? []) if (x.plein && (!m || Math.abs(x.image - ref.image) < Math.abs(m.image - ref.image))) m = x;
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
        const i = y * l + x;
        if (!(dist[i] > reglages.avion)) continue;
        if (m && pl && rendu) {
            const u = Math.min(pl.largeur - 1, Math.floor((ref.x + x) * pl.largeur / rendu[0])), v = Math.min(pl.hauteur - 1, Math.floor((ref.y + y) * pl.hauteur / rendu[1]));
            if (m.plein[v * pl.largeur + u] < SEUIL_MASQUE) continue;
        }
        retenus[i] = 1;
    }
    const r = lignesFixes(moyenne, retenus, l, h, { reglages });
    return r && { ...r, images: memes.length };
}
const arrondiLignes = (r) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));

// --- Défauts dans le temps ---------------------------------------------------------------------------------------------

// Sautes d'une série d'écarts (NaN : paire non mesurée) : excès de chaque écart au-dessus de la médiane locale, prise
// comme la plus grande des deux médianes des 4 écarts d'avant et des 4 d'après (un écart isolé dépasse les deux ; un
// changement qui dure, arrêt du mouvement ou mouvement qui s'accélère, n'en dépasse qu'une : ce n'est pas une saute).
// Rend { pire, nombre, images, toutes } ; une saute comptée dépasse SAUTE_COMPTEE, deux excès voisins n'en font qu'une
// (une image isolée s'écarte de la précédente puis de la suivante) ; `toutes` : chaque paire en excès.
export function sautes(serie) {
    const images = [], toutes = [], cote = (a, b) => mediane(Array.prototype.slice.call(serie, Math.max(0, a), Math.max(0, b)));
    let pire = null, dernier = -2;
    for (let k = 0; k < serie.length; k++) {
        if (Number.isNaN(serie[k])) continue;
        const avant = cote(k - 4, k), apres = cote(k + 1, k + 5);
        if (Number.isNaN(avant) && Number.isNaN(apres)) continue;
        const exces = serie[k] - Math.max(Number.isNaN(avant) ? -Infinity : avant, Number.isNaN(apres) ? -Infinity : apres);
        pire = Math.max(pire ?? 0, exces);
        if (exces > SAUTE_COMPTEE) { toutes.push(k); if (k !== dernier + 1) images.push(k); dernier = k; }
    }
    return { pire, nombre: pire === null ? null : images.length, images, toutes };
}

// Traînées : `images` de la phase fixe (comptées de 1 dans la définition), `masque` binaire fixe. Écart moyen de chaque
// image (lissée 3 × 3, gain lent retiré) à l'image convergée ; plancher : médiane de cet écart sur les 10 images
// d'avant les 20 dernières (celles-ci font l'image convergée : leur écart à elle est plus petit que celui d'une image
// indépendante de même bruit, et un scintillement passerait pour une traînée).
// Rend { somme, images, plancher, ecarts } ou null (phase trop courte, masque trop petit).
export function trainees(images, masque, l, h) {
    const n = images.length, [premiere, derniere] = TRAINEE_IMAGES;
    if (n < derniere + 10 || n < TRAINEE_FIN + 20 || compter(masque) < MIN_POINTS) return null;
    const f = images.map((im) => lisser(im, l, h, 1)), convergee = moyenneTemporelle(f.slice(n - TRAINEE_FIN), l, h);
    const lent = transfertsLents(f.map((im) => transfert(convergee, im, masque)), 3, GAIN_CONVERGEE), e = new Float64Array(n);
    for (let k = 0; k < n; k++) {
        let s = 0, p = 0;
        for (let i = 0; i < l * h; i++) if (masque[i]) { s += Math.abs(porter(f[k][i], lent[k]) - convergee[i]); p++; }
        e[k] = s / p;
    }
    const plancher = mediane(e.subarray(n - TRAINEE_FIN - 10, n - TRAINEE_FIN));
    const sol = Math.max(plancher, TRAINEE_PLANCHER);
    // (somme et durée poursuivies jusqu'au début de la fenêtre du plancher quand la phase est assez longue : arrêtées à
    // l'image 30, la durée plafonnait à 29 et la somme d'une traînée 5 fois plus lente ne montait que de 1,8 fois)
    // La traînée finit à la première image revenue au plancher : ce qui remonte ensuite (remise à zéro au milieu de la
    // phase fixe, bruit autour du plancher) n'est pas un reste de l'image d'avant l'arrêt et ne s'y ajoute pas.
    const fin = Math.max(derniere, n - TRAINEE_FIN - 10);
    let somme = 0, duree = null, k = premiere - 1;
    for (; k < fin && e[k] > plancher; k++) {
        somme += e[k] - plancher;
        if (duree === null && e[k] < 2 * sol) duree = k - (premiere - 1);
    }
    // (revenue au plancher sans être passée sous 2 fois le plancher : la traînée a duré jusque-là)
    duree ??= k - (premiere - 1);
    return { somme, images: duree, plancher, ecarts: e };
}

// Vitesse du décor lointain à l'écran (points de `plein` par image, majorant) entre deux prises de la caméra : pour un
// nuage à plus de 8 km seule la rotation compte. Angle entre les deux quaternions × (f² + r²) / f, f la focale en points
// et r la demi-diagonale. null si la caméra n'est pas relevée.
export function vitesseLointaine(a, b, largeur, hauteur) {
    const qa = a?.quaternion, qb = b?.quaternion;
    if (!qa || !qb || !(a.fov > 0)) return null;
    const v = (q) => (Array.isArray(q) || ArrayBuffer.isView(q) ? q : [q.x, q.y, q.z, q.w]), [p, q] = [v(qa), v(qb)];
    const angle = 2 * Math.acos(Math.min(1, Math.abs(p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3])));
    const f = hauteur / 2 / Math.tan(a.fov * Math.PI / 360), r = Math.hypot(largeur, hauteur) / 2;
    return angle * (f * f + r * r) / f;
}

// Présence d'un nuage lointain par image et par cellule (0 ou 1), d'après `lointain.opacite` (opacité de la cellule que
// la marche de l'image voit au-delà de 8 km) et `lointain.totale` (opacité moyenne affichée de la cellule), 0 à 255.
// Part lointaine : opacite / totale (un petit nuage lointain sur fond de ciel compte autant qu'une cellule pleine).
// La distance vient de la marche de l'image courante, bruitée : une cellule de nuage mince à 8 km passait de « loin » à
// « pas loin » à chaque image (121 changements en 210 images sur une cellule d'opacité 0 à 8 %, image affichée stable),
// d'où un clignotement de plusieurs milliers. La distance est donc jugée sur une moyenne glissante, avec hystérésis, et
// la présence sur l'opacité affichée, avec hystérésis : seul un nuage qui apparaît et disparaît à l'écran bascule.
export function presenceLointaine(lointain, rayon = LOINTAIN_FENETRE) {
    const { opacite, totale } = lointain, n = totale.length, cellules = n ? totale[0].length : 0;
    const sortie = Array.from({ length: n }, () => new Uint8Array(cellules)), serie = new Array(n);
    for (let c = 0; c < cellules; c++) {
        for (let t = 0; t < n; t++) serie[t] = totale[t][c] > 0 ? Math.min(1, opacite[t][c] / totale[t][c]) : 0;
        // (moyenne et non médiane : la part lue par la marche vaut souvent tout ou rien d'une image à l'autre)
        const cumul = new Float64Array(n + 1), lisse = new Float64Array(n);
        for (let t = 0; t < n; t++) cumul[t + 1] = cumul[t] + serie[t];
        for (let t = 0; t < n; t++) { const a = Math.max(0, t - rayon), b = Math.min(n, t + rayon + 1); lisse[t] = (cumul[b] - cumul[a]) / (b - a); }
        let loin = false, present = false;
        for (let t = 0; t < n; t++) {
            loin = lisse[t] >= LOINTAIN_PART[loin ? 1 : 0];
            present = totale[t][c] > LOINTAIN_OPACITE[present ? 1 : 0];
            sortie[t][c] = loin && present ? 1 : 0;
        }
    }
    return sortie;
}

// Clignotement lointain. `presence` : par image, un tableau d'une valeur par cellule (0 : pas de nuage lointain) ;
// `rapides` : par image, vrai si le décor lointain a trop bougé depuis l'image d'avant (la bascule vient du mouvement).
// Bascule : une cellule change d'état pour 1 ou 2 images puis revient (présent, absent, présent ou l'inverse, en 4
// images au plus). Rend { taux (par millier de cellules lointaines et par seconde), bascules, cellules, images } ou
// { taux: null, raison }.
export function clignotementLointain(presence, cadence, rapides = null) {
    const n = presence?.length ?? 0, cellules = n ? presence[0].length : 0;
    let utiles = 0, presentes = 0, bascules = 0;
    const comptes = [];
    for (let t = 0; t < n; t++) {
        if (rapides?.[t]) continue;
        utiles++;
        let compte = 0;
        for (let c = 0; c < cellules; c++) compte += presence[t][c] ? 1 : 0;
        presentes += compte;
        comptes.push(compte);
    }
    if (utiles < 30) return { taux: null, raison: `moins de 30 images où le décor lointain est assez lent (${utiles})` };
    // (objet jugé sur le 3e quartile du nombre de cellules par image, pas sur la moyenne : un clignotement qui vide
    // l'image une fois sur 8 faisait passer la moyenne de 9,0 à 6,8 cellules, et la métrique devenait sans objet à cause
    // du défaut qu'elle cherche)
    const moyenne = presentes / utiles, typique = comptes.sort((a, b) => a - b)[Math.floor(0.75 * (comptes.length - 1))];
    if (typique < LOINTAIN_MIN_PART * cellules) return { taux: null, raison: `nuages lointains sur moins de ${LOINTAIN_MIN_PART * 100} % des cellules de l'image (${typique} cellules sur ${cellules} au 3e quartile des images)` };
    for (let c = 0; c < cellules; c++) {
        for (let t = 1; t < n - 1; t++) {
            const avant = presence[t - 1][c] ? 1 : 0;
            if ((presence[t][c] ? 1 : 0) === avant) continue;
            // (changement en t : revient-il à l'état d'avant en t + 1 ou t + 2 ?)
            let retour = 0;
            for (let k = 1; k <= 2 && t + k < n; k++) if ((presence[t + k][c] ? 1 : 0) === avant) { retour = k; break; }
            if (!retour) continue;
            let lent = true;
            for (let k = t; k <= t + retour; k++) if (rapides?.[k]) lent = false;
            if (lent) bascules++;
            t += retour;
        }
    }
    return { taux: bascules / (Math.max(moyenne, 1) / 1000) / (utiles / cadence), bascules, cellules: moyenne, images: utiles };
}

// Irrégularité de la montée : pire écart du déplacement vertical par image à sa tendance (médiane glissante ± 3).
// Un à-coup d'un point (une image qui avance d'un point de trop) donne 1 ; une montée régulière donne le bruit de la
// compensation (quelques centièmes de point). null sous 20 paires mesurées.
export function irregulariteMontee(vertical, desaccord = null) {
    // (paires mesurables : déplacement relevé, blocs d'accord entre eux ; la tendance de chacune est la médiane des
    // paires mesurables à ± 3 images d'elle, 5 au moins : jamais à travers un trou de la série)
    const v = Array.from(vertical, (x, k) => (Number.isNaN(x) || desaccord?.[k] > MONTEE_DESACCORD ? NaN : x));
    let pire = 0, jugees = 0;
    for (let k = 0; k < v.length; k++) {
        if (Number.isNaN(v[k])) continue;
        const voisins = v.slice(Math.max(0, k - 3), k + 4).filter((x) => !Number.isNaN(x));
        if (voisins.length < 5) continue;
        pire = Math.max(pire, Math.abs(v[k] - mediane(voisins)));
        jugees++;
    }
    return jugees >= 20 ? pire : null;
}

// Pompage : `moyennes` de la luminance hors nuages, une par image à caméra fixe. Chaque valeur est d'abord remplacée par
// la médiane de 3 (une image isolée est une saute, pas du pompage), puis la plus grande variation relative entre deux
// images distantes de 0,5 s est rapportée à la seconde. null sous 0,75 s d'images ou sous 2 niveaux (noir).
export function pompage(moyennes, cadence) {
    const pas = Math.max(1, Math.round(cadence / 2)), m = medianeGlissante(moyennes, 1);
    if (m.length < 1.5 * pas) return null;
    let pire = 0;
    for (let k = pas; k < m.length; k++) {
        const base = (m[k] + m[k - pas]) / 2;
        if (!(base >= 2)) return null;
        pire = Math.max(pire, Math.abs(m[k] - m[k - pas]) / base / (pas / cadence));
    }
    return pire;
}

// Remises à zéro inattendues : pour chaque cible, les remises relevées en plus de celles que le scénario attend.
// L'appariement se fait par cible seulement : la raison du scénario est une phrase, celle de la sonde un mot du moteur.
// Rend { nombre, inattendues, attendues } (attendues : remises couvertes, avec leur image : coupure légitime).
export function remisesInattendues(remises = [], attendues = []) {
    const reste = new Map(), inattendues = [], couvertes = [];
    for (const a of attendues ?? []) reste.set(a.cible, (reste.get(a.cible) ?? 0) + (a.nombre ?? 1));
    for (const r of remises ?? []) {
        if (reste.get(r.cible) > 0) { reste.set(r.cible, reste.get(r.cible) - 1); couvertes.push(r); } else inattendues.push(r);
    }
    return { nombre: inattendues.length, inattendues, attendues: couvertes };
}

// Image (comptée de 0) où la vue bascule dans un scénario à changement de vue : la première de la nouvelle vue. Le
// pilote bascule dans le pas qui franchit le milieu du mouvement (pilote.mjs, pas()) et l'image i est prise au temps
// (i + 1) / cadence : c'est l'image de rang ceil(mouvement / 2) - 1 (59 sur 120 à 60 i/s, 29 sur 60 à 30 i/s ; le banc
// vérifie que le pilote a basculé là : banc.mjs, controles). null pour les autres scénarios.
export function imageBascule(scenario, images = []) {
    if (scenario?.camera !== 'changement') return null;
    const mouvement = images.filter((im) => im.phase === 'mouvement').length;
    return mouvement ? Math.ceil(mouvement / 2) - 1 : null;
}

// Résumé du segment de coût : médianes des temps GPU (ms) par passe et de l'image, i/s. gpuNuages : médiane, image par
// image, de la somme des passes des nuages (gpu.nuages : marche, résolution, composition, nappe, bouffées ; sonde
// seriesCout), pas la somme des médianes ; relevé d'avant cette série (pas de gpu.nuages) : passe volumique seule
export function resumeCout(gpu) {
    if (!gpu) return null;
    const med = (t) => (t?.length ? mediane(t) : null), passes = {};
    for (const [nom, t] of Object.entries(gpu.passes ?? {})) passes[nom] = med(t);
    const gpuNuages = Array.isArray(gpu.nuages) ? med(gpu.nuages) : passes.nuages ?? null;
    return { gpuNuages, gpuImage: med(gpu.image), ips: Number.isFinite(gpu.ips) ? gpu.ips : null, passes, coherence: coherenceCout(passes, med(gpu.image)) };
}

// Passes des nuages mesurées par la sonde dans les images de sorte 2 ; les autres noms sont des passes du composeur
export const PASSES_NUAGES = ['marche', 'resolution', 'composition', 'nappe', 'bouffees'];

// Contrôle du segment de coût (médianes d'images différentes : tolérances) : la somme des passes du composeur ne dépasse
// pas l'image entière (5 % ou 0,05 ms), et la passe volumique entière vaut la somme de ses trois dessins (10 % ou
// 0,05 ms). ok : null quand rien n'est à comparer
export function coherenceCout(passes, image) {
    const composeur = Object.entries(passes).filter(([n]) => !PASSES_NUAGES.includes(n)).reduce((a, [, v]) => a + (v ?? 0), 0);
    const r = { composeur, image, ok: null, notes: [] };
    if (Number.isFinite(image) && composeur > 0) {
        r.ok = composeur <= image + Math.max(0.05, image * 0.05);
        if (!r.ok) r.notes.push(`somme des passes du composeur ${composeur.toFixed(3)} ms > image entière ${image.toFixed(3)} ms`);
    }
    if (Number.isFinite(passes.nuages)) {
        r.volumique = passes.nuages;
        r.dessins = ['marche', 'resolution', 'composition'].reduce((a, n) => a + (passes[n] ?? 0), 0);
        const ok = Math.abs(r.volumique - r.dessins) <= Math.max(0.05, r.volumique * 0.1);
        if (!ok) r.notes.push(`passe volumique ${r.volumique.toFixed(3)} ms, ses trois dessins ${r.dessins.toFixed(3)} ms`);
        r.ok = (r.ok ?? true) && ok;
    }
    return r;
}

// --- Halo autour de l'avion (05/12/2026) ---------------------------------------------------------------------------------
//
// Liseré qui suit la silhouette de l'appareil piloté vu de l'extérieur dans la couche (capture d'un joueur : bande
// sombre et floue de 10 à 20 points sous les ailes et le stabilisateur). Lu sur les relevés `silhouettes` de la sonde
// (pleine résolution, recadrés autour de l'appareil : luminance de l'image finale et silhouette d'après la profondeur).
//
// Rayons : de chaque point du bord extérieur de la silhouette (distance 1 à 1,5 point de la silhouette), le long de la
// normale (gradient de la distance à la silhouette), luminance lue tous les points jusqu'à `reference[1]`. Un rayon qui
// se rapproche d'une autre partie de l'appareil (hauban, train, dérive) ou sort du recadrage est écarté. Référence du
// nuage voisin plus loin : droite ajustée sur les distances `reference[0]` à `reference[1]` (un fond en dégradé n'est
// pas un halo ; une référence plus pentue que `penteMax`, au bord d'un nuage ou dans la lueur du soleil, où la droite
// ne vaut rien, écarte le rayon). Écart signé de chaque distance à cette droite (un liseré sombre comme un liseré clair), moyenné par
// secteur de la normale (haut, bas, gauche, droite : un liseré d'un seul côté n'est pas noyé dans les trois autres) et par
// phase. Largeur d'un secteur : dernière distance, à partir de `debut` points (le bord anticrénelé de l'appareil, 1 point
// plus le décalage du TAA, est écarté), jusqu'où l'écart garde son signe et au moins `ecart` niveaux sans interruption.
// Points de nuage seulement : avec un masque relevé, un rayon dont la référence n'est pas dans le nuage (opacité < 0,2)
// est écarté.
export const HALO = Object.freeze({
    debut: 3,                // points : premier écart jugé (bord anticrénelé écarté)
    reference: [32, 48],     // points : nuage voisin plus loin (le liseré signalé fait au plus 20 points)
    ecart: 1,                // niveaux : écart qui compte dans la largeur (1 niveau : seuil de perception d'un dégradé, §3.6)
    minRayons: 200,          // rayons d'un secteur sur la phase : en dessous, secteur non jugé
    penteMax: 0.3,           // niveaux par point : référence plus pentue écartée (bord de nuage, lueur du soleil)
    // Phases, en secondes depuis le début de la mesure (t de l'image) : palier (avion fixe à l'écran, nuage qui défile),
    // virage (inclinaison de 10° à 30°, puis tenue), fixe (rien ne défile ; la première demi-seconde converge). Même
    // découpage que la manœuvre palier-virage (pilote.mjs : palier 1,5 s, mise en virage de 1,5 s, 1 s tenue)
    phases: Object.freeze({ palier: [0.5, 1.5], virage: [2, 4], fixe: [4.5, 5.5] }),
});
const SECTEURS = ['haut', 'bas', 'gauche', 'droite'];

// Distance euclidienne exacte de chaque point au point de silhouette le plus proche (0 dedans ; Felzenszwalb et
// Huttenlocher, deux passes de distances au carré)
export function distanceSilhouette(forme, l, h) {
    const INF = 1e20, d2 = new Float64Array(l * h), n = Math.max(l, h);
    const f = new Float64Array(n), sortie = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const passe = (lire, ecrire, longueur) => {
        let k = 0;
        v[0] = 0; z[0] = -INF; z[1] = INF;
        for (let q = 0; q < longueur; q++) f[q] = lire(q);
        for (let q = 1; q < longueur; q++) {
            let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
            while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
            k++; v[k] = q; z[k] = s; z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < longueur; q++) {
            while (z[k + 1] < q) k++;
            sortie[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
        }
        for (let q = 0; q < longueur; q++) ecrire(q, sortie[q]);
    };
    for (let i = 0; i < l * h; i++) d2[i] = forme[i] ? 0 : INF;
    for (let x = 0; x < l; x++) passe((y) => d2[y * l + x], (y, val) => { d2[y * l + x] = val; }, h);
    for (let y = 0; y < h; y++) passe((x) => d2[y * l + x], (x, val) => { d2[y * l + x] = val; }, l);
    return Float64Array.from(d2, (x) => (x >= INF / 2 ? Infinity : Math.sqrt(x)));
}

function bilineaire(a, l, h, x, y) {
    const x0 = Math.min(l - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y)), fx = x - x0, fy = y - y0, i = y0 * l + x0;
    return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + l] * (1 - fx) + a[i + l + 1] * fx) * fy;
}

// Rayons d'un relevé de silhouette, ajoutés aux cumuls par secteur { haut: { somme, rayons }, … } (somme[k] : écarts à la
// référence à k points de la silhouette). nuage(x, y) : opacité des nuages (0-1) en points du recadrage, ou null
export function rayonsHalo(forme, cumuls = null, { nuage = null, reglages = HALO } = {}) {
    const { largeur: l, hauteur: h, luminance, silhouette } = forme, [ra, rb] = reglages.reference;
    cumuls ??= Object.fromEntries(SECTEURS.map((s) => [s, { somme: new Float64Array(ra), rayons: 0 }]));
    if (l < 3 || h < 3) return cumuls;
    const dist = distanceSilhouette(silhouette, l, h), L = new Float64Array(rb + 1);
    const nRef = rb - ra + 1;
    let mk = 0, mk2 = 0;
    for (let k = ra; k <= rb; k++) { mk += k; mk2 += k * k; }
    mk /= nRef; mk2 /= nRef;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < l - 1; x++) {
        const i = y * l + x, d0 = dist[i];
        if (!(d0 >= 1 && d0 < 1.5)) continue;
        // (normale : gradient de la distance ; un voisin dans la silhouette compte pour 0)
        const g = (j) => (Number.isFinite(dist[j]) ? dist[j] : 0);
        let nx = (g(i + 1) - g(i - 1)) / 2, ny = (g(i + l) - g(i - l)) / 2;
        const norme = Math.hypot(nx, ny);
        if (norme < 0.5) continue;
        nx /= norme; ny /= norme;
        let bon = true;
        for (let k = 1; k <= rb && bon; k++) {
            const px = x + (k - d0) * nx, py = y + (k - d0) * ny;
            if (px < 0 || py < 0 || px > l - 1 || py > h - 1) { bon = false; break; }
            // (un rayon qui se rapproche d'une autre partie de l'appareil ne mesure plus le nuage voisin de ce bord)
            if (bilineaire(dist, l, h, px, py) < k - 1.5) { bon = false; break; }
            L[k] = bilineaire(luminance, l, h, px, py);
        }
        if (!bon) continue;
        if (nuage) {
            const v = nuage(x + (rb - d0) * nx, y + (rb - d0) * ny);
            if (v !== null && v < OPACITE_MASQUE) continue;
        }
        // Référence : droite des moindres carrés sur [ra, rb]
        let mL = 0, mkL = 0;
        for (let k = ra; k <= rb; k++) { mL += L[k]; mkL += k * L[k]; }
        mL /= nRef; mkL /= nRef;
        const pente = (mkL - mk * mL) / (mk2 - mk * mk), base = mL - pente * mk;
        // (fond en pente forte au bout du rayon : bord d'un nuage ou de la lueur du soleil, la droite n'y vaut rien)
        if (Math.abs(pente) > reglages.penteMax) continue;
        const secteur = Math.abs(ny) >= Math.abs(nx) ? (ny > 0 ? 'bas' : 'haut') : (nx > 0 ? 'droite' : 'gauche');
        const c = cumuls[secteur];
        for (let k = 1; k < ra; k++) c.somme[k] += L[k] - (base + pente * k);
        c.rayons++;
    }
    return cumuls;
}

// Largeur et écart d'un profil moyen (profil[k] : écart moyen à k points de la silhouette)
export function largeurHalo(profil, { debut = HALO.debut, ecart = HALO.ecart } = {}) {
    let pire = 0;
    for (let k = debut; k < profil.length; k++) if (Math.abs(profil[k]) > Math.abs(pire)) pire = profil[k];
    const signe = Math.sign(profil[debut] ?? 0);
    let largeur = 0;
    if (signe && Math.abs(profil[debut]) >= ecart) {
        largeur = debut;
        while (largeur + 1 < profil.length && signe * profil[largeur + 1] >= ecart) largeur++;
        // (fin de la bande entre deux points : là où l'écart passe sous `ecart`, interpolé ; une largeur en points entiers
        // sautait d'un point d'un passage à l'autre sur la même image, 19 / 20 / 20 sur la copie de référence)
        if (largeur + 1 < profil.length) {
            const a = signe * profil[largeur], b = signe * profil[largeur + 1];
            if (a > b) largeur += Math.min(1, (a - ecart) / (a - b));
        }
        largeur = Math.round(largeur * 100) / 100;
    }
    return { largeur, ecart: pire };
}

// Phase d'un relevé de silhouette d'après le temps de son image (HALO.phases), ou null
function phaseHalo(t, phases) {
    for (const [nom, [a, b]] of Object.entries(phases)) if (t > a - 1e-9 && t <= b + 1e-9) return nom;
    return null;
}

// Halo d'un relevé : { largeur, ecart, phases: { palier, virage, fixe : { largeur, ecart, secteur, rayons, images, profils } } }
// largeur et écart : pire de palier et virage (la phase fixe, sans défilement, sert au diagnostic) ; null si rien ne se juge
export function halo(releve, { reglages = HALO } = {}) {
    const formes = releve?.silhouettes ?? [], cadence = releve?.cadence || 60;
    const pl = releve?.plein, rendu = releve?.etat?.rendu;
    const masques = (releve?.masques ?? []).filter((m) => m.plein).sort((a, b) => a.image - b.image);
    const parPhase = {};
    for (const nom of Object.keys(reglages.phases)) parPhase[nom] = { cumuls: null, images: 0 };
    for (const f of formes) {
        const nom = phaseHalo((f.image + 1) / cadence, reglages.phases);
        if (!nom) continue;
        // (opacité des nuages : prise du masque la plus proche, image entière réduite)
        let nuage = null;
        if (masques.length && pl && rendu) {
            let m = masques[0];
            for (const x of masques) if (Math.abs(x.image - f.image) < Math.abs(m.image - f.image)) m = x;
            const sx = pl.largeur / rendu[0], sy = pl.hauteur / rendu[1];
            nuage = (x, y) => {
                const i = Math.min(pl.largeur - 1, Math.floor((f.x + x) * sx)), j = Math.min(pl.hauteur - 1, Math.floor((f.y + y) * sy));
                return m.plein[j * pl.largeur + i] / 255;
            };
        }
        const p = parPhase[nom];
        p.cumuls = rayonsHalo(f, p.cumuls, { nuage, reglages });
        p.images++;
    }
    const resultat = { largeur: null, ecart: null, phases: {} };
    for (const [nom, p] of Object.entries(parPhase)) {
        if (!p.cumuls) { resultat.phases[nom] = null; continue; }
        let meilleur = null;
        const profils = {};
        for (const [secteur, c] of Object.entries(p.cumuls)) {
            if (c.rayons < reglages.minRayons) continue;
            const profil = Float64Array.from(c.somme, (v) => v / c.rayons);
            const r = largeurHalo(profil, reglages);
            profils[secteur] = Array.from(profil.subarray(1), (v) => Math.round(v * 100) / 100);
            if (!meilleur || r.largeur > meilleur.largeur || (r.largeur === meilleur.largeur && Math.abs(r.ecart) > Math.abs(meilleur.ecart))) {
                meilleur = { ...r, secteur, rayons: c.rayons };
            }
        }
        resultat.phases[nom] = meilleur ? { ...meilleur, ecart: Math.round(meilleur.ecart * 1000) / 1000, images: p.images, profils } : null;
    }
    for (const nom of ['palier', 'virage']) {
        const r = resultat.phases[nom];
        if (!r) continue;
        if (resultat.largeur === null || r.largeur > resultat.largeur) resultat.largeur = r.largeur;
        if (resultat.ecart === null || Math.abs(r.ecart) > Math.abs(resultat.ecart)) resultat.ecart = r.ecart;
    }
    return resultat;
}

// Dernier relevé de silhouette de chaque phase du halo (images pour --masques)
export function silhouettesParPhase(releve, { reglages = HALO } = {}) {
    const cadence = releve?.cadence || 60, r = {};
    for (const f of releve?.silhouettes ?? []) {
        const nom = phaseHalo((f.image + 1) / cadence, reglages.phases);
        if (nom) r[nom] = f;
    }
    return r;
}

// --- Relevé entier -----------------------------------------------------------------------------------------------------

// Mesure un relevé de la sonde. Rend { valeurs: { nom: nombre | null }, sansObjet: { nom: raison }, details } ; toutes
// les métriques de METRIQUES sont présentes dans `valeurs`.
export function mesurer(releve, scenario = releve?.scenario ?? {}) {
    const valeurs = {}, sansObjet = {}, details = {};
    const poser = (nom, v, raison) => {
        if (typeof v === 'number' && Number.isFinite(v)) valeurs[nom] = v;
        else { valeurs[nom] = null; sansObjet[nom] = raison ?? 'non mesurable'; }
    };
    const images = releve?.images ?? [], n = images.length, cadence = releve?.cadence || scenario?.cadence || 60;

    // Remises et coût : indépendants des images
    const remises = remisesInattendues(releve?.remises, scenario?.remisesAttendues);
    poser('remisesInattendues', remises.nombre);
    details.remises = remises.inattendues;
    const cout = resumeCout(releve?.gpu);
    const sansCout = 'pas de segment de coût dans ce relevé';
    poser('gpuNuages', cout?.gpuNuages, cout ? 'aucune passe des nuages dessinée pendant le segment de coût (ni volumiques, ni nappe, ni bouffées)' : sansCout);
    poser('gpuImage', cout?.gpuImage, cout ? 'temps de l\'image absent du segment de coût' : sansCout);
    poser('ips', cout?.ips, cout ? 'i/s absentes du segment de coût' : sansCout);
    if (cout) { details.passes = cout.passes; details.coherence = cout.coherence; }

    // Clignotement lointain : cellules de présence, images où la caméra tourne trop vite écartées
    const loin = releve?.lointain;
    if (!loin?.presence?.length) poser('clignotementLointain', null, 'présence lointaine non relevée (pas de nuages volumiques ou profondeur des nuages absente)');
    else {
        // (sonde récente : présence refaite d'après la distance lissée et l'opacité affichée ; sinon celle du relevé)
        const presence = loin.opacite?.length && loin.totale?.length ? presenceLointaine(loin) : loin.presence;
        const rapides = presence.map((_, t) => {
            const v = t ? vitesseLointaine(images[t - 1]?.camera, images[t]?.camera, releve.plein?.largeur ?? 320, releve.plein?.hauteur ?? 180) : 0;
            return v !== null && v > LOINTAIN_VITESSE_MAX;
        });
        const c = clignotementLointain(presence, cadence, rapides);
        poser('clignotementLointain', c.taux, c.raison);
        details.lointain = { bascules: c.bascules ?? null, cellules: c.cellules ?? null, images: c.images ?? null };
    }

    // Halo autour de l'avion : relevés de la silhouette (scénarios du halo seulement)
    if (!releve?.silhouettes) {
        for (const nom of ['halo', 'haloEcart']) poser(nom, null, 'silhouette de l\'appareil non relevée (scénario sans mesure du halo)');
    } else {
        const r = halo(releve);
        const raison = `aucune phase du halo jugée (palier ou virage : moins de ${HALO.minRayons} rayons libres dans le nuage par secteur ; ${releve.silhouettes.length} relevés de silhouette)`;
        poser('halo', r.largeur, raison);
        poser('haloEcart', r.ecart === null ? null : Math.abs(r.ecart), raison);
        details.halo = r.phases;
    }
    // Lignes fixes (06/12/2026) : moyenne du palier autour de l'avion (avion fixe à l'écran, nuage qui défile), nuage à plus
    // de 8 points de lui. C'est là que la relecture de la cause 2 les a vues ; la moyenne de la phase fixe (15 relevés)
    // ne les distingue pas du bruit (halo-001 : 0,02 % sur la référence, 0,03 % à 8b16d7d ; iPhone 0,42 % sur la
    // référence) : elle reste dans les détails
    if (!releve?.silhouettes) poser('lignesFixes', null, 'silhouette de l\'appareil non relevée (scénario sans mesure du halo)');
    else {
        const palier = lignesFixesSilhouette(releve, 'palier');
        poser('lignesFixes', palier?.part, `palier : aucun relevé de silhouette, ou moins de ${MIN_POINTS} points de nuage à plus de ${LIGNES_FIXES.avion} points de l'avion`);
        details.lignesFixes = { palier: arrondiLignes(palier), fixe: arrondiLignes(lignesFixesSilhouette(releve, 'fixe')) };
    }

    const sansImage = 'relevé sans image ni cadrage';
    const temporelles = ['scintillementFixe', 'scintillementFixeP99', 'scintillementMouvement', 'scintillementMouvementP99', 'grain', 'grainFige', 'bandes', 'lignesH', 'lignesV', 'sautes', 'sautesNombre', 'trainees', 'traineesImages', 'monteeIrregularite', 'pompage'];
    if (!n || !releve.detail) {
        for (const nom of temporelles) poser(nom, null, sansImage);
        return { valeurs, sansObjet, details };
    }
    const l = releve.detail.largeur, h = releve.detail.hauteur;
    let debutFixe = images.findIndex((im) => im.phase === 'fixe');
    if (debutFixe < 0) debutFixe = n;
    const masques = (releve.masques ?? []).filter((m) => m.detail).sort((a, b) => a.image - b.image);
    // Coupures légitimes (remises attendues : changement de vue, de préréglage…) : la paire de cette image et la
    // suivante ne se jugent pas
    const exclues = new Set(remises.attendues.flatMap((r) => [r.image, r.image + 1]));
    // Bascule de vue du scénario : coupure légitime même quand aucune remise n'est relevée (en Bas, ni passe volumique
    // ni lissage temporel : rien n'est remis à zéro, et l'image de la bascule comptait pour une saute de 6 à 126 niveaux
    // dans 12 scénarios de la série « avant »)
    const bascule = imageBascule(scenario, images);
    if (bascule !== null) { exclues.add(bascule); exclues.add(bascule + 1); }
    const serie = new Float64Array(n).fill(NaN);

    // Phase mouvement (jusqu'à la première image fixe comprise : l'arrêt net est le dernier déplacement)
    const finMouvement = Math.min(n - 1, debutFixe);
    if (finMouvement < 10) {
        for (const nom of ['scintillementMouvement', 'scintillementMouvementP99', 'monteeIrregularite']) poser(nom, null, `phase mouvement trop courte (${finMouvement} paires)`);
    } else {
        const m = scintillementMouvement(images.slice(0, finMouvement + 1).map((im) => im.detail), masques.filter((p) => p.image <= finMouvement).map((p) => ({ image: p.image, masque: p.detail })), l, h, { exclues });
        const assez = m.paires >= finMouvement / 2;
        const raison = `nuages trop rares dans le cadrage pendant le mouvement (${m.paires} paires sur ${finMouvement} avec ${MIN_POINTS} points intérieurs)`;
        poser('scintillementMouvement', assez ? m.moyenne : null, raison);
        poser('scintillementMouvementP99', assez ? m.p99 : null, assez ? `moins de ${MIN_POINTS_P99} points suivis assez longtemps` : raison);
        poser('monteeIrregularite', irregulariteMontee(m.vertical, m.desaccord), 'moins de 20 paires où le déplacement vertical des nuages se mesure (relief vertical insuffisant, ou blocs en désaccord : appareil dans le nuage)');
        for (let k = 1; k <= finMouvement; k++) serie[k] = m.serie[k];
        details.mouvement = { paires: m.paires, points: m.points, vertical: Array.from(m.vertical, (v) => (Number.isNaN(v) ? null : Math.round(v * 1000) / 1000)),
            desaccord: Array.from(m.desaccord, (v) => (Number.isNaN(v) ? null : Math.round(v * 100) / 100)) };
    }

    // Phase fixe
    let lignesDetail = null;
    const fixes = images.slice(debutFixe).map((im) => im.detail), nf = fixes.length;
    const fixesNoms = ['scintillementFixe', 'scintillementFixeP99', 'grain', 'grainFige', 'bandes', 'lignesH', 'lignesV', 'trainees', 'traineesImages'];
    const prisesFixes = masques.filter((m) => m.image >= debutFixe);
    if (nf < 30 || !prisesFixes.length) {
        for (const nom of fixesNoms) poser(nom, null, nf < 30 ? `phase fixe trop courte (${nf} images)` : 'aucun masque relevé pendant la phase fixe');
    } else {
        // Masque fixe : points dans le nuage sur les trois quarts des prises de la phase au moins (et non sur toutes : des
        // nuages absents le temps d'une image, si elle tombe sur une prise, vidaient le masque ; plus rien n'était mesuré,
        // la saute comprise)
        const vus = new Uint16Array(l * h), besoin = Math.ceil(PRISES_FIXES * prisesFixes.length);
        for (const p of prisesFixes) for (let i = 0; i < l * h; i++) if (p.detail[i] >= SEUIL_MASQUE) vus[i]++;
        let masque = Uint8Array.from(vus, (v) => (v >= besoin ? 1 : 0));
        const derive = deriveFixe(fixes, l, h);
        let suite = fixes;
        if (derive) {
            const r = recaler(fixes, derive, l, h);
            suite = r.images;
            masque = masque.map((v, i) => v && r.dedans[i]);
        }
        details.fixe = { images: nf, derive: Boolean(derive), points: compter(masque) };
        const interieur = eroder(masque, l, h, EROSION), pointsInterieurs = compter(interieur);
        details.fixe.interieur = pointsInterieurs;
        const fenetre = Math.min(FENETRE_FIXE, Math.floor(2 * nf / 3));
        const peu = `moins de ${MIN_POINTS} points de nuage dans le cadrage (${details.fixe.points})`;
        const peuDedans = `moins de ${MIN_POINTS} points à l'intérieur des nuages dans le cadrage (${pointsInterieurs})`;
        if (details.fixe.points < MIN_POINTS) {
            for (const nom of fixesNoms) poser(nom, null, peu);
        } else {
            const exclFixes = new Set([...exclues].filter((k) => k > debutFixe).map((k) => k - debutFixe));
            const s = scintillementFixe(suite, masque, l, h, { fenetre, exclues: exclFixes });
            poser('scintillementFixe', s.moyenne, peu);
            poser('scintillementFixeP99', s.p99, `moins de ${MIN_POINTS_P99} points de nuage dans le cadrage (${details.fixe.points})`);
            for (let k = 1; k < nf; k++) serie[debutFixe + k] = s.serie[k];
            const t = trainees(suite, masque, l, h);
            poser('trainees', t?.somme, `phase fixe trop courte pour les traînées (${nf} images)`);
            poser('traineesImages', t?.images, `phase fixe trop courte pour les traînées (${nf} images)`);
            if (t) details.trainees = { plancher: t.plancher, ecarts: Array.from(t.ecarts.subarray(0, TRAINEE_IMAGES[1]), (v) => Math.round(v * 1000) / 1000) };
            if (pointsInterieurs < MIN_POINTS) {
                for (const nom of ['grain', 'grainFige', 'bandes', 'lignesH', 'lignesV']) poser(nom, null, peuDedans);
            } else {
                // (grain par image : images brutes, le rééchantillonnage d'un recalage l'adoucirait)
                poser('grain', grain(fixes.slice(nf - fenetre), interieur, l, h), peuDedans);
                const moyenne = moyenneTemporelle(suite.slice(nf - fenetre), l, h);
                poser('grainFige', grainImage(moyenne, interieur, l, h), peuDedans);
                poser('bandes', bandes(moyenne, interieur, l, h), peuDedans);
                const li = lignes(moyenne, interieur, l, h), etroit = `intérieur des nuages trop étroit : aucune ligne de ${MIN_LIGNE} points`;
                poser('lignesH', li.h, etroit);
                poser('lignesV', li.v, etroit.replace('ligne', 'colonne'));
                lignesDetail = lignesFixes(moyenne, interieur, l, h);
            }
        }
    }

    // Sautes : toute la mesure (mouvement compensé puis phase fixe) ; un éclair est un saut de lumière voulu
    if (scenario?.evenement === 'eclair') {
        for (const nom of ['sautes', 'sautesNombre']) poser(nom, null, 'éclair : saut de lumière légitime, les sautes ne se jugent pas');
    } else {
        const s = sautes(serie);
        poser('sautes', s.pire, 'aucune paire d\'images mesurable (nuages trop rares dans le cadrage)');
        poser('sautesNombre', s.nombre, 'aucune paire d\'images mesurable (nuages trop rares dans le cadrage)');
        details.sautes = s.images;
    }

    // Lignes fixes dans le cadrage detail, phase fixe : diagnostic seulement, non jugé (la texture fine du sol et des
    // sommets vue à travers un nuage mince y dépasse 2 niveaux sur 10 à 28 % des points des lots cause-N : il se compare
    // d'une copie à l'autre, pas à un seuil)
    details.lignesFixes = { ...(details.lignesFixes ?? {}), cadrage: arrondiLignes(lignesDetail) };

    // Pompage : luminance moyenne hors nuages de l'image entière, caméra fixe
    const pl = releve.plein, prisesPlein = (releve.masques ?? []).filter((m) => m.plein && m.image >= debutFixe);
    if (!pl || nf < 30 || !prisesPlein.length) poser('pompage', null, nf < 30 ? `phase fixe trop courte (${nf} images)` : 'image entière ou masque non relevés pendant la phase fixe');
    else {
        const taille = pl.largeur * pl.hauteur, hors = new Uint8Array(taille).fill(1);
        for (const p of prisesPlein) for (let i = 0; i < taille; i++) if (p.plein[i] >= SEUIL_VIDE) hors[i] = 0;
        let points = compter(hors);
        // Tout est nuage (appareil dans la couche, nappe sous l'appareil) : la luminance moyenne de toute l'image. Caméra
        // fixe, l'image des nuages ne change plus que par ses traînées, de moyenne presque nulle ; sans ce repli,
        // l'exposition qui pompe dans un nuage n'était jugée par rien
        const toute = points < MIN_POINTS;
        if (toute) { hors.fill(1); points = taille; }
        details.pompage = { points, touteLImage: toute };
        {
            const moyennes = images.slice(debutFixe).map((im) => { let s = 0; for (let i = 0; i < taille; i++) if (hors[i]) s += im.plein[i]; return s / points; });
            poser('pompage', pompage(moyennes, cadence), 'image trop sombre hors nuages (moins de 2 niveaux) : variation relative sans objet');
        }
    }
    return { valeurs, sansObjet, details };
}
