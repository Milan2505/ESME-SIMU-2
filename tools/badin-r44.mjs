// Badin du R44 conforme au POH (US-040, constat D40 du lot 14) : ajoute au cadran de la cabine
// (`asset/r44/r44-cockpit.glb`, image « asi », fichier d'origine FlightGear `DefaultWhite_asi.png`) l'arc jaune
// 110-130 KIAS et les hachures rouges à 100 KIAS (Vne moteur coupé) du POH R44 II p. 2-7 (21 oct. 2016, relu :
// docs/lot-14-sources.md) : « arc vert 0-110, jaune 110-130, hachures rouges 100 (Vne moteur coupé), trait rouge 130 ».
// Le trait rouge à 130 de la texture reste ; l'arc vert est raccourci à 110 (le jaune le recouvre de 110 à 130).
//
// Node pur (zlib, Buffer) : lecture du GLB, décodage du PNG (RGB / RGBA 8 bits, non entrelacé, 5 filtres), dessin,
// réencodage, réécriture du GLB (seuls la vue de tampon de l'image, les décalages des vues suivantes et les longueurs
// changent). Déterministe et rejouable : le dessin part toujours de l'image d'origine (empreinte SHA-1 `ORIGINE_SHA1`) ;
// si le GLB du dépôt porte déjà l'image redessinée, l'original est relu dans git (`git show ORIGINE_COMMIT:...`).
//
//   node tools/badin-r44.mjs                    réécrit asset/r44/r44-cockpit.glb
//   node tools/badin-r44.mjs --verifier         refait le dessin depuis l'original et le compare (pixels) au GLB du dépôt
//   node tools/badin-r44.mjs --mesurer          cadran, graduations, pivot de l'aiguille et vitesses lues face aux repères
//   node tools/badin-r44.mjs --apercu <dossier> écrit badin-avant.png et badin-apres.png (rien d'autre)
//
// Géométrie (mesurée sur l'image d'origine par `mesurerCadran`, voir `CADRAN`) et angles de l'aiguille : table
// d'interpolation de l'animation FlightGear (asset/r44/r44-anim.json, `indicated-speed-kt` de l'objet m14__needle,
// fichier asi.xml), la même que celle que joue `FGAnimator` dans le simulateur.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const GLB = 'asset/r44/r44-cockpit.glb';
export const IMAGE_NOM = 'asi';
// Image d'origine (FlightGear) : GLB du commit qui l'a apporté (inchangé jusqu'à US-040), relu dans git si le GLB du
// dépôt est déjà redessiné ; empreinte SHA-1 du PNG d'origine (14 907 octets, 256 × 256 RGB).
export const ORIGINE_COMMIT = '716face1d840a544bb1a1c90d8cd3e132d055f3c';
export const ORIGINE_SHA1 = 'a0be744c2795c6f13150508daafa042f35b042fe';

// ---------------------------------------------------------------- GLB

const GLB_MAGIC = 0x46546c67, CHUNK_JSON = 0x4e4f534a, CHUNK_BIN = 0x004e4942;

/** Lit un GLB 2.0 à deux morceaux (JSON, BIN). Refuse tout autre agencement. */
export function lireGlb(octets) {
    if (octets.length < 20 || octets.readUInt32LE(0) !== GLB_MAGIC) throw new Error('GLB : en-tête absent');
    if (octets.readUInt32LE(4) !== 2) throw new Error('GLB : version autre que 2');
    if (octets.readUInt32LE(8) !== octets.length) throw new Error('GLB : longueur totale fausse');
    const jsonLen = octets.readUInt32LE(12);
    if (octets.readUInt32LE(16) !== CHUNK_JSON) throw new Error('GLB : premier morceau autre que JSON');
    const json = JSON.parse(octets.subarray(20, 20 + jsonLen).toString('utf8'));
    const binDebut = 20 + jsonLen;
    const binLen = octets.readUInt32LE(binDebut);
    if (octets.readUInt32LE(binDebut + 4) !== CHUNK_BIN) throw new Error('GLB : second morceau autre que BIN');
    if (binDebut + 8 + binLen !== octets.length) throw new Error('GLB : morceaux en trop ou longueur BIN fausse');
    return { json, jsonOctets: octets.subarray(20, 20 + jsonLen), bin: octets.subarray(binDebut + 8, binDebut + 8 + binLen) };
}

/** Indice et vue de tampon de l'image nommée `nom` ; refuse une vue partagée avec autre chose. */
export function trouverImage(json, nom = IMAGE_NOM) {
    const indices = (json.images ?? []).map((im, i) => (im.name === nom ? i : -1)).filter(i => i >= 0);
    if (indices.length !== 1) throw new Error(`GLB : ${indices.length} image(s) nommée(s) « ${nom} »`);
    const image = json.images[indices[0]];
    if (image.bufferView === undefined || image.mimeType !== 'image/png') throw new Error('GLB : image hors du BIN ou pas en PNG');
    const vue = image.bufferView;
    const autres = (json.accessors ?? []).filter(a => a.bufferView === vue).length
        + json.images.filter((im, i) => i !== indices[0] && im.bufferView === vue).length;
    if (autres) throw new Error('GLB : vue de tampon de l\'image partagée');
    return { index: indices[0], vue };
}

/** Octets de l'image `nom` du GLB. */
export function extraireImage(octets, nom = IMAGE_NOM) {
    const { json, bin } = lireGlb(octets);
    const { vue } = trouverImage(json, nom);
    const v = json.bufferViews[vue];
    return Buffer.from(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
}

const aligner4 = n => (n + 3) & ~3;

/** Remplace dans le texte JSON le tableau `"cle":[...]` (écrit sans espaces) par sa nouvelle valeur ; rien d'autre. */
function remplacerTableau(texte, cle, ancien, nouveau) {
    const avant = `"${cle}":${JSON.stringify(ancien)}`;
    const i = texte.indexOf(avant);
    if (i < 0 || texte.indexOf(avant, i + 1) >= 0) throw new Error(`GLB : tableau « ${cle} » introuvable tel quel dans le JSON`);
    return texte.slice(0, i) + `"${cle}":${JSON.stringify(nouveau)}` + texte.slice(i + avant.length);
}

/**
 * Remplace l'image `nom` du GLB par `png` : nouvelle longueur de sa vue, vues placées après elle décalées d'un multiple
 * de 4 (alignement gardé), longueur du tampon, du morceau JSON, du morceau BIN et du fichier. Le texte JSON n'est
 * touché que dans les tableaux `bufferViews` et `buffers` (les nombres des autres tableaux gardent leur écriture) ;
 * le reste du BIN est recopié à l'octet près.
 */
export function remplacerImage(octets, png, nom = IMAGE_NOM) {
    const { json, jsonOctets, bin } = lireGlb(octets);
    if (json.buffers?.length !== 1 || json.buffers[0].byteLength > bin.length) throw new Error('GLB : un seul tampon attendu');
    const { vue } = trouverImage(json, nom);
    const vues = structuredClone(json.bufferViews), tampons = structuredClone(json.buffers);
    const v = vues[vue];
    const debut = v.byteOffset ?? 0, finAncienne = debut + v.byteLength;
    if (vues.some((b, i) => i !== vue && (b.byteOffset ?? 0) < finAncienne && (b.byteOffset ?? 0) + b.byteLength > debut)) {
        throw new Error('GLB : une vue de tampon chevauche l\'image');
    }
    // place occupée par l'ancienne image, bourrage compris (la vue suivante commence au plus tôt à finAncienne alignée)
    const ancienneFin = aligner4(finAncienne), nouvelleFin = aligner4(debut + png.length);
    const decalage = nouvelleFin - ancienneFin;
    for (const [i, b] of vues.entries()) if (i !== vue && (b.byteOffset ?? 0) >= finAncienne) b.byteOffset += decalage;
    v.byteLength = png.length;
    tampons[0].byteLength += decalage;
    const binNouveau = Buffer.alloc(bin.length + decalage); // bourrage : zéros (morceau BIN)
    bin.copy(binNouveau, 0, 0, debut);
    png.copy(binNouveau, debut);
    bin.copy(binNouveau, nouvelleFin, ancienneFin);
    let texte = jsonOctets.toString('utf8').replace(/ +$/, '');
    texte = remplacerTableau(texte, 'bufferViews', json.bufferViews, vues);
    texte = remplacerTableau(texte, 'buffers', json.buffers, tampons);
    let jsonNouveau = Buffer.from(texte, 'utf8');
    const jsonLong = aligner4(jsonNouveau.length);
    jsonNouveau = Buffer.concat([jsonNouveau, Buffer.alloc(jsonLong - jsonNouveau.length, 0x20)]); // bourrage : espaces
    const sortie = Buffer.alloc(12 + 8 + jsonLong + 8 + binNouveau.length);
    sortie.writeUInt32LE(GLB_MAGIC, 0); sortie.writeUInt32LE(2, 4); sortie.writeUInt32LE(sortie.length, 8);
    sortie.writeUInt32LE(jsonLong, 12); sortie.writeUInt32LE(CHUNK_JSON, 16); jsonNouveau.copy(sortie, 20);
    const b0 = 20 + jsonLong;
    sortie.writeUInt32LE(binNouveau.length, b0); sortie.writeUInt32LE(CHUNK_BIN, b0 + 4); binNouveau.copy(sortie, b0 + 8);
    return sortie;
}

// ---------------------------------------------------------------- PNG

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const TABLE_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();
function crc32(octets) {
    let c = 0xffffffff;
    for (const o of octets) c = TABLE_CRC[(c ^ o) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function morceaux(png) {
    if (png.length < 8 || !png.subarray(0, 8).equals(SIGNATURE)) throw new Error('PNG : signature absente');
    const liste = [];
    let o = 8;
    while (o < png.length) {
        const long = png.readUInt32BE(o), type = png.subarray(o + 4, o + 8).toString('latin1');
        const donnees = png.subarray(o + 8, o + 8 + long);
        if (crc32(png.subarray(o + 4, o + 8 + long)) !== png.readUInt32BE(o + 8 + long)) throw new Error(`PNG : CRC faux (${type})`);
        liste.push({ type, donnees });
        o += 12 + long;
        if (type === 'IEND') break;
    }
    return liste;
}

const paeth = (a, b, c) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/**
 * Décode un PNG 8 bits RGB (type 2) ou RGBA (type 6), non entrelacé. Rend { largeur, hauteur, canaux, pixels,
 * annexes } : `annexes` = morceaux autres que IHDR / IDAT / IEND, gardés tels quels pour le réencodage.
 */
export function decoderPng(png) {
    const liste = morceaux(png);
    const ihdr = liste[0]?.type === 'IHDR' ? liste[0].donnees : null;
    if (!ihdr) throw new Error('PNG : IHDR absent');
    const largeur = ihdr.readUInt32BE(0), hauteur = ihdr.readUInt32BE(4);
    const [profondeur, type, compression, filtre, entrelacement] = ihdr.subarray(8, 13);
    if (profondeur !== 8 || (type !== 2 && type !== 6)) throw new Error(`PNG : format non pris en charge (profondeur ${profondeur}, type ${type}) : RGB ou RGBA 8 bits seulement`);
    if (compression !== 0 || filtre !== 0 || entrelacement !== 0) throw new Error('PNG : compression, filtre ou entrelacement non pris en charge');
    const canaux = type === 6 ? 4 : 3;
    const brut = zlib.inflateSync(Buffer.concat(liste.filter(m => m.type === 'IDAT').map(m => m.donnees)));
    const ligne = largeur * canaux;
    if (brut.length !== hauteur * (ligne + 1)) throw new Error('PNG : longueur des données décompressées fausse');
    const pixels = Buffer.alloc(hauteur * ligne);
    for (let y = 0; y < hauteur; y++) {
        const f = brut[y * (ligne + 1)], src = y * (ligne + 1) + 1, dst = y * ligne;
        for (let x = 0; x < ligne; x++) {
            const a = x >= canaux ? pixels[dst + x - canaux] : 0;
            const b = y > 0 ? pixels[dst - ligne + x] : 0;
            const c = x >= canaux && y > 0 ? pixels[dst - ligne + x - canaux] : 0;
            const r = brut[src + x];
            let v;
            switch (f) {
            case 0: v = r; break;
            case 1: v = r + a; break;
            case 2: v = r + b; break;
            case 3: v = r + ((a + b) >> 1); break;
            case 4: v = r + paeth(a, b, c); break;
            default: throw new Error(`PNG : filtre ${f} inconnu`);
            }
            pixels[dst + x] = v & 0xff;
        }
    }
    const annexes = liste.filter(m => !['IHDR', 'IDAT', 'IEND'].includes(m.type));
    return { largeur, hauteur, canaux, pixels, annexes };
}

function morceau(type, donnees) {
    const tete = Buffer.alloc(8);
    tete.writeUInt32BE(donnees.length, 0); tete.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([tete.subarray(4), donnees])), 0);
    return Buffer.concat([tete, donnees, crc]);
}

/** Ligne `y` filtrée par le filtre `f` (0 à 4) dans `sortie`. */
function filtrerLigne(pixels, ligne, canaux, y, f, sortie) {
    const cur = y * ligne;
    for (let x = 0; x < ligne; x++) {
        const a = x >= canaux ? pixels[cur + x - canaux] : 0;
        const b = y > 0 ? pixels[cur - ligne + x] : 0;
        const c = x >= canaux && y > 0 ? pixels[cur - ligne + x - canaux] : 0;
        const p = pixels[cur + x];
        sortie[x] = (f === 0 ? p : f === 1 ? p - a : f === 2 ? p - b : f === 3 ? p - ((a + b) >> 1) : p - paeth(a, b, c)) & 0xff;
    }
}

/**
 * Encode une image (même forme que `decoderPng`) ; morceaux annexes recopiés après IHDR. Six essais de filtrage (le
 * même filtre 0 à 4 sur toutes les lignes, ou le filtre de plus petite somme des écarts ligne par ligne, règle
 * habituelle de libpng), deflate niveau 9 : le plus court est gardé (le premier à égalité). Déterministe.
 */
export function encoderPng({ largeur, hauteur, canaux, pixels, annexes = [] }) {
    const ligne = largeur * canaux;
    const essais = [];
    for (const choix of [0, 1, 2, 3, 4, 'adaptatif']) {
        const brut = Buffer.alloc(hauteur * (ligne + 1));
        const essai = Buffer.alloc(ligne);
        for (let y = 0; y < hauteur; y++) {
            const dst = y * (ligne + 1);
            if (choix !== 'adaptatif') { brut[dst] = choix; filtrerLigne(pixels, ligne, canaux, y, choix, brut.subarray(dst + 1)); continue; }
            let meilleurCout = Infinity;
            for (let f = 0; f < 5; f++) {
                filtrerLigne(pixels, ligne, canaux, y, f, essai);
                let cout = 0;
                for (const v of essai) cout += v < 128 ? v : 256 - v;
                if (cout < meilleurCout) { meilleurCout = cout; brut[dst] = f; essai.copy(brut, dst + 1); }
            }
        }
        essais.push(zlib.deflateSync(brut, { level: 9, memLevel: 9 }));
    }
    const idat = essais.reduce((m, e) => (e.length < m.length ? e : m));
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(largeur, 0); ihdr.writeUInt32BE(hauteur, 4);
    ihdr[8] = 8; ihdr[9] = canaux === 4 ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return Buffer.concat([
        SIGNATURE, morceau('IHDR', ihdr), ...annexes.map(m => morceau(m.type, m.donnees)),
        morceau('IDAT', idat), morceau('IEND', Buffer.alloc(0)),
    ]);
}

// ---------------------------------------------------------------- Cadran

/**
 * Géométrie du cadran, mesurée sur l'image d'origine (256 × 256, coordonnées en pixels, origine au coin haut gauche,
 * centre des pixels à +0,5) par `mesurerCadran` : centre = cercle ajusté (moindres carrés) sur les pixels de l'arc vert,
 * il tombe sur le moyeu noir imprimé sur la texture (pas sur le pivot de l'aiguille animée : voir `PIVOT`) ; bords de
 * l'arc vert = rayons où la couverture verte vaut la moitié (même valeur sur cinq secteurs de 20 à 290°) ; trait rouge à
 * 130 : de 87 px au bord extérieur de l'arc.
 */
export const CADRAN = { cx: 129.51, cy: 124.51, arcInterieur: 95.1, arcExterieur: 102.9, traitInterieur: 87.0 };

/**
 * Angles des graduations imprimées (degrés, sens horaire depuis le haut du cadran), relevés sur l'image d'origine par
 * `mesurerGraduations` (centre des traits blancs entre 96 et 101 px du centre), tous les 5 kt. Les repères du POH
 * suivent les graduations imprimées, comme sur un vrai badin.
 */
export const GRADUATIONS = [
    [15, 4.40], [20, 12.21], [25, 23.21], [30, 36.01], [35, 50.34], [40, 63.96], [45, 77.94], [50, 92.91],
    [55, 108.49], [60, 123.92], [65, 139.89], [70, 156.04], [75, 170.39], [80, 183.76], [85, 197.39], [90, 211.58],
    [95, 221.76], [100, 232.35], [105, 242.49], [110, 253.84], [115, 264.09], [120, 276.15], [125, 287.70],
    [130, 296.88], [135, 308.40], [140, 317.00], [145, 328.68],
];

/**
 * Table de l'aiguille (asset/r44/r44-anim.json, `indicated-speed-kt`, objet m14__needle, asi.xml de FlightGear) : angle
 * de rotation de l'aiguille autour de son pivot (`PIVOT`) pour une vitesse. Ce qu'en voit le pilote : `vitesseLue`.
 */
export const AIGUILLE = [[0, 0], [20, 14], [50, 90], [80, 180.5], [117, 270], [160, 360]];

/**
 * Pivot de l'aiguille sur la texture (pixels), mesuré par `mesurerAiguille` : centre de rotation de l'animation
 * (`center` de r44-anim.json, (0,039 ; -0,504 ; -4,228) m, 1,7 mm derrière la face) porté sur la face du cadran
 * (m14__face, plaquée sans déformation : résidu ~0,001 px) le long de l'axe de rotation. Il est à 3,8 px du centre du
 * cadran imprimé (`CADRAN`), surtout en hauteur (3,5 px) : défaut d'origine de FlightGear, non corrigé ici (récit
 * US-132). L'aiguille au repos pointe vers le haut (angle 0) et tourne en sens horaire pour le pilote (axe ≈ -z, œil en
 * z = -3,4 devant la face en z = -4,2 ; u croît avec x, v décroît avec y : pas de miroir), comme les angles de `polaire`.
 * Conséquence (`vitesseLue`) : face aux hachures (100 kt), l'aiguille montre ~101,9 kt (de 101,3 à 102,5 kt d'un bord à
 * l'autre) ; au début du jaune (110 kt), ~111,0 kt ; au trait 130, ~130,9 kt.
 */
export const PIVOT = { cx: 128.0, cy: 128.0 };

function interpoler(table, x) {
    if (x < table[0][0] || x > table.at(-1)[0]) throw new Error(`hors de la table : ${x}`);
    for (let i = 1; i < table.length; i++) {
        const [x0, y0] = table[i - 1], [x1, y1] = table[i];
        if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return table.at(-1)[1];
}
/** Angle sur le cadran (graduations imprimées) d'une vitesse en kt. */
export const angleCadran = kt => interpoler(GRADUATIONS, kt);
/** Angle de rotation de l'aiguille du simulateur (autour de `PIVOT`) pour une vitesse en kt. */
export const angleAiguille = kt => interpoler(AIGUILLE, kt);

/** Rayon de lecture : milieu de l'arc vert (les repères y sont jugés). */
const RAYON_LECTURE = 99;
/** Angle sur le cadran (vu du centre du cadran) où le prolongement de l'aiguille coupe le cercle de rayon `r`. */
export function angleVuAiguille(kt, r = RAYON_LECTURE, p = PIVOT, c = CADRAN) {
    const a = angleAiguille(kt) * Math.PI / 180, d = [Math.sin(a), -Math.cos(a)];
    const ox = p.cx - c.cx, oy = p.cy - c.cy;
    const b = ox * d[0] + oy * d[1], t = -b + Math.sqrt(b * b - (ox * ox + oy * oy - r * r));
    return polaire(p.cx + t * d[0], p.cy + t * d[1], c).angle;
}
/**
 * Vitesse que montre l'aiguille du simulateur quand son prolongement passe sur l'angle `angle` du cadran (rayon `r`) :
 * ce que lit le pilote face à un repère (pivot décalé et table de l'aiguille compris).
 */
export function vitesseLue(angle, r = RAYON_LECTURE, p = PIVOT, c = CADRAN) {
    const q = cartesien(angle, r, c);
    const vers = polaire(q.x, q.y, p).angle;
    const i = AIGUILLE.findIndex(([, a], k) => k > 0 && vers <= a);
    if (i < 1) throw new Error(`angle hors de la table de l'aiguille : ${vers}`);
    const [x0, y0] = AIGUILLE[i - 1], [x1, y1] = AIGUILLE[i];
    return x0 + (x1 - x0) * (vers - y0) / (y1 - y0);
}

/** Lit les `n` flottants du sommet `k` de l'accesseur `ai` d'un GLB lu par `lireGlb`. */
function lireSommet({ json, bin }, ai, k, n) {
    const a = json.accessors[ai], v = json.bufferViews[a.bufferView];
    if (a.componentType !== 5126) throw new Error('GLB : accesseur autre que FLOAT');
    const o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + k * (v.byteStride || n * 4);
    return Array.from({ length: n }, (_, i) => bin.readFloatLE(o + 4 * i));
}

/**
 * Pivot et aiguille au repos sur la texture du cadran, mesurés sur le GLB de la cabine et l'animation FlightGear (objet
 * `m14__needle`) : la face `m14__face` est plane ; ses sommets, exprimés dans une base de son plan, donnent par
 * moindres carrés l'application affine plan → pixels (u, v × 256) ; le centre de rotation, porté sur ce plan le long de
 * l'axe, y donne le pivot ; le sommet le plus haut de l'aiguille donne sa pointe au repos. Rend { pivot, residu (px),
 * pointe, repos (degrés, comme `polaire`), table (interpolation de l'animation) }.
 */
export function mesurerAiguille(glbOctets, animations) {
    const g = lireGlb(glbOctets);
    const noeud = nom => {
        const n = g.json.nodes.find(m => m.name === nom);
        if (!n || n.mesh === undefined) throw new Error(`GLB : nœud ${nom} absent`);
        if (n.matrix || n.translation || n.rotation || n.scale || g.json.nodes.some(m => m.children?.includes(g.json.nodes.indexOf(n)))) {
            throw new Error(`GLB : nœud ${nom} transformé (non pris en charge)`);
        }
        return g.json.meshes[n.mesh].primitives;
    };
    const anim = animations.filter(a => a.type === 'rotate' && a.objects?.includes('m14__needle'));
    if (anim.length !== 1) throw new Error(`${anim.length} animation(s) de rotation de m14__needle`);
    const { center, axis, interpolation } = anim[0];
    // sommets de la face et leurs coordonnées de texture
    const P = [], U = [];
    for (const prim of noeud('m14__face')) {
        const n = g.json.accessors[prim.attributes.POSITION].count;
        for (let k = 0; k < n; k++) { P.push(lireSommet(g, prim.attributes.POSITION, k, 3)); U.push(lireSommet(g, prim.attributes.TEXCOORD_0, k, 2)); }
    }
    const sous = (a, b) => a.map((v, i) => v - b[i]), scal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const vect = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
    // plan de la face : deux arêtes les moins colinéaires depuis le premier sommet
    let normale = [0, 0, 0];
    for (let i = 1; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const nn = vect(sous(P[i], P[0]), sous(P[j], P[0]));
        if (Math.hypot(...nn) > Math.hypot(...normale)) normale = nn;
    }
    normale = unit(normale);
    const e1 = unit(sous(P[1], P[0])), e2 = vect(normale, e1);
    const plan = q => [scal(sous(q, P[0]), e1), scal(sous(q, P[0]), e2)];
    // moindres carrés : pixel = s0 a + s1 b + s2 (a, b coordonnées dans le plan)
    const ajuster = col => {
        const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
        for (let k = 0; k < P.length; k++) {
            const v = [...plan(P[k]), 1], z = U[k][col] * 256;
            for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += v[i] * v[j]; M[i][3] += v[i] * z; }
        }
        for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j]; }
        const s = [0, 0, 0];
        for (let i = 2; i >= 0; i--) { let v = M[i][3]; for (let j = i + 1; j < 3; j++) v -= M[i][j] * s[j]; s[i] = v / M[i][i]; }
        return s;
    };
    const su = ajuster(0), sv = ajuster(1);
    const versPixel = q => { const [a, b] = plan(q); return { x: su[0] * a + su[1] * b + su[2], y: sv[0] * a + sv[1] * b + sv[2] }; };
    let residu = 0;
    for (let k = 0; k < P.length; k++) {
        const q = versPixel(P[k]);
        residu = Math.max(residu, Math.abs(q.x - U[k][0] * 256), Math.abs(q.y - U[k][1] * 256));
    }
    // centre de rotation porté sur le plan de la face le long de l'axe
    const t = scal(sous(P[0], center), normale) / scal(axis, normale);
    const pivot = versPixel(center.map((v, i) => v + t * axis[i]));
    // pointe de l'aiguille au repos : son sommet le plus haut (y), porté sur le plan
    let haut = null;
    for (const prim of noeud('m14__needle')) {
        for (let k = 0; k < g.json.accessors[prim.attributes.POSITION].count; k++) {
            const q = lireSommet(g, prim.attributes.POSITION, k, 3);
            if (!haut || q[1] > haut[1]) haut = q;
        }
    }
    const pointe = versPixel(haut.map((v, i) => v - scal(sous(haut, P[0]), normale) * normale[i]));
    return { pivot: { cx: pivot.x, cy: pivot.y }, residu, pointe, repos: polaire(pointe.x, pointe.y, { cx: pivot.x, cy: pivot.y }).angle, table: interpolation };
}

/** Repères du POH R44 II p. 2-7 (21 oct. 2016, relu : docs/lot-14-sources.md), en KIAS. */
export const REPERES = { vertFin: 110, jauneDebut: 110, jauneFin: 130, hachures: 100, traitRouge: 130 };

/**
 * Couleurs : vert et rouge relevés sur l'image d'origine (arc vert, trait à 130), blanc des graduations ; jaune franc :
 * choix, non relu (le POH dit « jaune » sans teinte ; aucune photo du vrai cadran dans le dépôt).
 */
export const COULEURS = { vert: [26, 93, 28], jaune: [230, 190, 25], rouge: [152, 66, 66], blanc: [204, 204, 204] };

/**
 * Hachures : barre radiale de 5 px de large, bandes à 45° rouges et blanches de 2 px. Allure choisie, non relue : le POH
 * dit seulement « hachures rouges » (aucune photo du vrai cadran dans le dépôt).
 */
const HACHURES = { demiLargeur: 2.5, periode: 4 };
const SOUS = 4; // sous-échantillons par côté de pixel (anticrénelage, déterministe)

const pixel = (im, x, y) => { const o = (y * im.largeur + x) * im.canaux; return [im.pixels[o], im.pixels[o + 1], im.pixels[o + 2]]; };
/** Angle (degrés, sens horaire depuis le haut, 0-360) et rayon d'un point de l'image. */
export function polaire(x, y, c = CADRAN) {
    const dx = x - c.cx, dy = y - c.cy;
    return { r: Math.hypot(dx, dy), angle: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 };
}
/** Point de l'image à l'angle (degrés) et au rayon donnés. */
export function cartesien(angle, r, c = CADRAN) {
    const a = angle * Math.PI / 180;
    return { x: c.cx + r * Math.sin(a), y: c.cy - r * Math.cos(a) };
}
/** Part de vert de l'arc dans un pixel (0 : fond ou blanc, 1 : vert de l'arc). */
const partVerte = ([r, g, b]) => Math.min(1, Math.max(0, (g - Math.max(r, b)) / (COULEURS.vert[1] - Math.max(COULEURS.vert[0], COULEURS.vert[2]))));
const ecartAngle = (a, b) => ((a - b + 540) % 360) - 180;

/**
 * Dessine les repères du POH sur une image décodée (rend une copie) : arc vert de 110 à 130 kt repeint en jaune (même
 * rayon, même épaisseur, même anticrénelage : seule la part verte de chaque pixel change de couleur, le fond et les
 * graduations blanches restent), puis hachures rouges à 100 kt. Le trait rouge à 130 n'est pas touché.
 */
export function dessinerBadin(image, c = CADRAN) {
    const sortie = { ...image, pixels: Buffer.from(image.pixels) };
    const a110 = angleCadran(REPERES.jauneDebut), a130 = angleCadran(REPERES.jauneFin), a100 = angleCadran(REPERES.hachures);
    const { vert, jaune, rouge, blanc } = COULEURS;
    for (let y = 0; y < image.hauteur; y++) {
        for (let x = 0; x < image.largeur; x++) {
            const { r, angle } = polaire(x + 0.5, y + 0.5, c);
            const o = (y * image.largeur + x) * image.canaux;
            // arc jaune : de 110 kt jusqu'au bout de l'arc vert (130 kt, juste avant le trait rouge)
            if (r > c.arcInterieur - 2 && r < c.arcExterieur + 2 && ecartAngle(angle, a110) > -3 && ecartAngle(angle, a130) < 5) {
                const part = partVerte(pixel(image, x, y));
                if (part > 0) {
                    let dedans = 0;
                    for (let j = 0; j < SOUS; j++) for (let i = 0; i < SOUS; i++) {
                        const p = polaire(x + (i + 0.5) / SOUS, y + (j + 0.5) / SOUS, c);
                        if (ecartAngle(p.angle, a110) >= 0) dedans++;
                    }
                    const k = part * dedans / (SOUS * SOUS);
                    for (let n = 0; n < 3; n++) sortie.pixels[o + n] = Math.min(255, Math.max(0, Math.round(image.pixels[o + n] + k * (jaune[n] - vert[n]))));
                }
            }
            // hachures à 100 kt : barre radiale, bandes rouges et blanches à 45°
            if (r > c.traitInterieur - 2 && r < c.arcExterieur + 2 && Math.abs(ecartAngle(angle, a100)) < 4) {
                const base = [sortie.pixels[o], sortie.pixels[o + 1], sortie.pixels[o + 2]];
                const somme = [0, 0, 0];
                let touche = false;
                for (let j = 0; j < SOUS; j++) for (let i = 0; i < SOUS; i++) {
                    const p = polaire(x + (i + 0.5) / SOUS, y + (j + 0.5) / SOUS, c);
                    const t = p.r * ecartAngle(p.angle, a100) * Math.PI / 180; // écart tangentiel en pixels
                    let couleur = base;
                    if (Math.abs(t) <= HACHURES.demiLargeur && p.r >= c.traitInterieur && p.r <= c.arcExterieur) {
                        const bande = Math.floor((p.r - c.traitInterieur + t + HACHURES.demiLargeur) / (HACHURES.periode / 2));
                        couleur = bande % 2 === 0 ? rouge : blanc;
                        touche = true;
                    }
                    for (let n = 0; n < 3; n++) somme[n] += couleur[n];
                }
                if (touche) for (let n = 0; n < 3; n++) sortie.pixels[o + n] = Math.round(somme[n] / (SOUS * SOUS));
            }
        }
    }
    return sortie;
}

/** Centre et bords de l'arc vert mesurés sur une image (cercle ajusté, couverture moitié). */
export function mesurerCadran(image) {
    const pts = [];
    for (let y = 0; y < image.hauteur; y++) for (let x = 0; x < image.largeur; x++) {
        if (partVerte(pixel(image, x, y)) > 0.9) pts.push([x + 0.5, y + 0.5]);
    }
    // cercle x² + y² = a x + b y + c (méthode de Kåsa)
    const M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (const [x, y] of pts) {
        const z = x * x + y * y, v = [x, y, 1];
        for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += v[i] * v[j]; M[i][3] += v[i] * z; }
    }
    for (let i = 0; i < 3; i++) for (let k = i + 1; k < 3; k++) {
        const f = M[k][i] / M[i][i];
        for (let j = i; j < 4; j++) M[k][j] -= f * M[i][j];
    }
    const s = [0, 0, 0];
    for (let i = 2; i >= 0; i--) { let v = M[i][3]; for (let j = i + 1; j < 3; j++) v -= M[i][j] * s[j]; s[i] = v / M[i][i]; }
    const cx = s[0] / 2, cy = s[1] / 2;
    // couverture verte moyenne par rayon (secteur 20-100°, loin des repères ajoutés), bords à mi-couverture
    const couverture = r => {
        let somme = 0, n = 0;
        for (let a = 20; a < 100; a += 0.25) {
            const p = cartesien(a, r, { cx, cy });
            somme += partVerte(pixel(image, Math.floor(p.x), Math.floor(p.y))); n++;
        }
        return somme / n;
    };
    const rayons = [];
    for (let r = 90; r <= 108; r += 0.1) rayons.push([r, couverture(r)]);
    const pic = Math.max(...rayons.map(([, v]) => v));
    const bord = (liste) => { for (let i = 1; i < liste.length; i++) if (liste[i][1] >= pic / 2) { const [r0, v0] = liste[i - 1], [r1, v1] = liste[i]; return r0 + (r1 - r0) * (pic / 2 - v0) / (v1 - v0); } return NaN; };
    return { cx, cy, arcInterieur: bord(rayons), arcExterieur: bord([...rayons].reverse()) };
}

/** Angles des traits blancs des graduations (centres, degrés) entre `r1` et `r2` px du centre. */
export function mesurerGraduations(image, c = CADRAN, r1 = 96, r2 = 101) {
    const blanc = (x, y) => { const [r, g, b] = pixel(image, Math.floor(x), Math.floor(y)); return Math.max(0, Math.min(r, g, b) - 120); };
    const profil = [];
    for (let a10 = 0; a10 < 3600; a10++) {
        let w = 0;
        for (let r = r1; r <= r2; r += 0.5) { const p = cartesien(a10 / 10, r, c); w += blanc(p.x, p.y); }
        profil.push(w);
    }
    const seuil = Math.max(...profil) * 0.25, pics = [];
    for (let i = 0; i < 3600;) {
        if (profil[i] <= seuil) { i++; continue; }
        let s = 0, sw = 0, j = i;
        while (j < 3600 && profil[j] > seuil) { s += profil[j] * j / 10; sw += profil[j]; j++; }
        pics.push(s / sw); i = j;
    }
    return pics;
}

// ---------------------------------------------------------------- Ligne de commande

export const sha1 = octets => createHash('sha1').update(octets).digest('hex');

/** PNG d'origine : celui du GLB s'il n'a pas encore été redessiné, sinon celui du GLB d'origine relu dans git. */
export function pngOrigine(glb, racine = ROOT) {
    let png = extraireImage(glb);
    if (sha1(png) !== ORIGINE_SHA1) {
        const ancien = execFileSync('git', ['show', `${ORIGINE_COMMIT}:${GLB}`], { cwd: racine, maxBuffer: 64 << 20 });
        png = extraireImage(ancien);
        if (sha1(png) !== ORIGINE_SHA1) throw new Error('image d\'origine introuvable dans git');
    }
    return png;
}

/** PNG du badin redessiné depuis le PNG d'origine. */
export const pngRedessine = origine => encoderPng(dessinerBadin(decoderPng(origine)));

/**
 * Deux PNG portent-ils la même image (dimensions, canaux, pixels, morceaux annexes) ? Comparaison des pixels décodés et
 * non des octets : le deflate de zlib (celui de Node, fork Chromium) peut écrire d'autres octets pour les mêmes pixels
 * selon le processeur ou la version de Node.
 */
export function memeImage(pngA, pngB) {
    const a = decoderPng(pngA), b = decoderPng(pngB);
    return a.largeur === b.largeur && a.hauteur === b.hauteur && a.canaux === b.canaux && a.pixels.equals(b.pixels)
        && a.annexes.length === b.annexes.length
        && a.annexes.every((m, i) => m.type === b.annexes[i].type && m.donnees.equals(b.annexes[i].donnees));
}

function agrandir(image, k) {
    const sortie = { largeur: image.largeur * k, hauteur: image.hauteur * k, canaux: 3, annexes: [] };
    sortie.pixels = Buffer.alloc(sortie.largeur * sortie.hauteur * 3);
    for (let y = 0; y < sortie.hauteur; y++) for (let x = 0; x < sortie.largeur; x++) {
        sortie.pixels.set(pixel(image, Math.floor(x / k), Math.floor(y / k)), (y * sortie.largeur + x) * 3);
    }
    return encoderPng(sortie);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const chemin = join(ROOT, GLB);
    const glb = readFileSync(chemin);
    const origine = pngOrigine(glb);
    const nouveau = pngRedessine(origine);
    if (args[0] === '--apercu') {
        const dossier = resolve(args[1] ?? '.');
        mkdirSync(dossier, { recursive: true });
        writeFileSync(join(dossier, 'badin-avant.png'), agrandir(decoderPng(origine), 4));
        writeFileSync(join(dossier, 'badin-apres.png'), agrandir(decoderPng(nouveau), 4));
        console.log(`aperçus (×4) écrits dans ${dossier}`);
    } else if (args[0] === '--mesurer') {
        const im = decoderPng(origine);
        console.log('cadran mesuré :', mesurerCadran(im));
        console.log('graduations :', mesurerGraduations(im).map(a => a.toFixed(2)).join(' '));
        const aiguille = mesurerAiguille(glb, JSON.parse(readFileSync(join(ROOT, 'asset/r44/r44-anim.json'), 'utf8')).animations);
        console.log('aiguille mesurée :', aiguille, '(PIVOT :', PIVOT, ')');
        for (const kt of [REPERES.hachures, REPERES.jauneDebut, 120, REPERES.jauneFin]) {
            console.log(`${kt} kt : repère ${angleCadran(kt).toFixed(2)}°, aiguille tournée de ${angleAiguille(kt).toFixed(2)}°, `
                + `vue sur l'arc à ${angleVuAiguille(kt).toFixed(2)}° ; aiguille face au repère : ${vitesseLue(angleCadran(kt)).toFixed(2)} kt`);
        }
    } else if (args[0] === '--verifier') {
        if (!memeImage(extraireImage(glb), nouveau)) { console.error('badin du GLB différent du dessin refait depuis l\'original'); process.exit(1); }
        console.log('badin du GLB identique (pixels) au dessin refait depuis l\'original');
    } else if (args.length === 0) {
        if (memeImage(extraireImage(glb), nouveau)) { console.log('badin déjà à jour (pixels), GLB inchangé'); process.exit(0); }
        const sortie = remplacerImage(glb, nouveau);
        writeFileSync(chemin, sortie);
        console.log(`${GLB} réécrit : image ${IMAGE_NOM} ${origine.length} -> ${nouveau.length} octets, GLB ${glb.length} -> ${sortie.length} octets`);
    } else {
        console.error('usage : node tools/badin-r44.mjs [--verifier | --mesurer | --apercu <dossier>]');
        process.exit(2);
    }
}
