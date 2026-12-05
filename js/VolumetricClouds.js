// Nuages volumiques (chantier « rendu réaliste », effet 3, niveau « Volumiques ») : marche de rayons à demi-résolution
// (un pixel calculé sur quatre) dans une densité de bruit de Perlin-Worley 3D pilotée par la carte de couverture
// (CloudMap.js : où sont les nuages de la partie, leur base et leur épaisseur, même graine pour tous les joueurs).
//  - Forme (Schneider, « Horizon Zero Dawn », 2015-2017) : profil vertical à base plate et sommet arrondi, forme de base par
//    le bruit basse fréquence « remappé » par la couverture, bords érodés par le bruit fin, effilochés en bas,
//    bourgeonnants en haut.
//  - Lumière : soleil à travers le nuage (6 pas vers lui, loi de Beer et terme de diffusion multiple), diffusion de
//    Henyey-Greenstein à deux lobes (vers l'avant : bords lumineux, « silver lining » ; vers l'arrière), effet « poudre »
//    des bords tournés vers l'observateur, ciel au-dessus et sol en dessous (base assombrie), perspective aérienne.
//  - Bruit de la marche : décalage par pixel (bruit bleu 64 × 64, BlueNoise.js) qui tourne d'une image à l'autre ; passe de
//    résolution : historique reprojeté, limité aux valeurs du voisinage 3 × 3 de l'image courante (pas de traînées), et
//    mélangé à 1/10. Composition sur l'image de la scène : couleur des nuages + scène × transmittance.
//  - Une seule accumulation (05/12/2026, cause 1) : cet historique est le seul à traiter les nuages, avec ou sans
//    lissage temporel de l'image (TemporalAA.js, absent sur iPhone et iPad). La passe calcule tout avec la projection
//    sans le décalage du lissage temporel (setProjection) et laisse la transmittance dans l'alpha de l'image : le
//    lissage temporel n'accumule que la part de la scène encore vue (mesures des deux voies : en-tête de TemporalAA.js).
//  - Précision (05/12/2026) : tout est calculé relativement à la caméra, comme la reprojection du lissage temporel
//    (TemporalAA.js). La carte graphique calcule en flottants 32 bits : en coordonnées du monde, l'inverse de la
//    projection porte la position de la caméra multipliée par ±1 / (2 × plan proche), deux termes de ±150 000 à 30 km
//    de l'origine (carte Provence) dont la somme doit rendre 1,5. Calcul refait en 32 bits
//    (tests/volumetric-precision.test.js, image de 1 080 points de haut) : rayon faux de 19 points au pire, qui change
//    de 13 points d'une image à la suivante, historique reprojeté à 24 points de sa place ; encore 2 points à 2 km de
//    l'origine (carte Campagne). Ici le rayon part de l'origine ; ce qui dépend de la position absolue (carte des
//    nuages, bruit) est réduit en double précision côté JavaScript (cameraRelativeMatrices, mapOrigin, noiseOrigins) :
//    la carte graphique ne voit plus que l'altitude de la caméra et des longueurs de l'ordre de la portée des nuages
//    (erreur : un dix-millième de point, la même à toute distance de l'origine).
import {
    ClampToEdgeWrapping,
    CustomBlending,
    Data3DTexture,
    DataTexture,
    NearestFilter,
    HalfFloatType,
    LinearFilter,
    Matrix4,
    OneFactor,
    RedFormat,
    RepeatWrapping,
    RGBAFormat,
    ShaderMaterial,
    SrcAlphaFactor,
    UnsignedByteType,
    Vector2,
    Vector3,
    Vector4,
    WebGLRenderTarget,
    ZeroFactor
} from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATMO_UNIFORMS, ATMO_GLSL } from './AtmosphereRenderer.js';
import { ALT_MIN, ALT_RANGE, THICK_RANGE } from './CloudMap.js';
import { blueNoise } from './BlueNoise.js';

const NOISE_SIZE = 32;
const BLUE_SIZE = 64;      // côté du tableau de bruit bleu (décalage de la marche, voir BlueNoise.js)
const STEPS = 96;          // pas de la marche au plus (grands dans le vide, petits dans le nuage)
// m : au-delà, plus de nuages (visibilité météo la plus grande, 18 km) ; fondus dans la brume avant. Avant le 30/11/2026,
// 9 km : vus à plat sous un ciel très nuageux, les nuages s'arrêtaient sur une ligne droite au-dessus de l'horizon
const MAX_DISTANCE = 18000;

// Bruit de Perlin-Worley 3D périodique (NOISE_SIZE³) : bruit de valeur remonté par trois octaves de Worley inversé
function perlinWorley3D(n) {
    let s = 1234567;
    const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const lattice = new Float32Array(n * n * n).map(rand);
    const at = (x, y, z) => lattice[((z % n) * n + (y % n)) * n + (x % n)];
    const smooth = (t) => t * t * (3 - 2 * t);
    const lerp = (a, b, t) => a + (b - a) * t;
    const value = (x, y, z, f) => {
        const X = x * f / n, Y = y * f / n, Z = z * f / n;
        const x0 = Math.floor(X), y0 = Math.floor(Y), z0 = Math.floor(Z);
        const fx = smooth(X - x0), fy = smooth(Y - y0), fz = smooth(Z - z0);
        const w = (v) => (((v % f) + f) % f) * (n / f);
        const c = (dx, dy, dz) => at(w(x0 + dx), w(y0 + dy), w(z0 + dz));
        return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), fx), lerp(c(0, 1, 0), c(1, 1, 0), fx), fy),
            lerp(lerp(c(0, 0, 1), c(1, 0, 1), fx), lerp(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
    };
    const worley = (cells) => {
        const pts = Array.from({ length: cells ** 3 * 3 }, rand);
        const size = n / cells;
        return (x, y, z) => {
            const cx = Math.floor(x / size), cy = Math.floor(y / size), cz = Math.floor(z / size);
            let best = 9;
            for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const ix = cx + dx, iy = cy + dy, iz = cz + dz;
                const m = (v) => ((v % cells) + cells) % cells;
                const k = (m(iz) * cells * cells + m(iy) * cells + m(ix)) * 3;
                const px = (ix + pts[k]) * size, py = (iy + pts[k + 1]) * size, pz = (iz + pts[k + 2]) * size;
                best = Math.min(best, ((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / (size * size));
            }
            return 1 - Math.min(1, Math.sqrt(best));
        };
    };
    const w1 = worley(4), w2 = worley(8), w3 = worley(16);
    const data = new Uint8Array(n * n * n), values = new Float32Array(n * n * n);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const perlin = value(x, y, z, 4) * 0.5 + value(x, y, z, 8) * 0.3 + value(x, y, z, 16) * 0.2;
        const cells = w1(x, y, z) * 0.625 + w2(x, y, z) * 0.25 + w3(x, y, z) * 0.125;
        // Remap du bruit de valeur par le bruit cellulaire (Perlin-Worley)
        values[(z * n + y) * n + x] = Math.min(1, Math.max(0, cells + (perlin - 1) * (1 - cells) * 0.9));
    }
    // Étirement entre les centiles 0,5 et 99,5 (le bruit brut n'occupe que 0 à 0,68 : nuages minces et pâles)
    const sorted = Float32Array.from(values).sort();
    const lo = sorted[Math.floor(sorted.length * 0.005)], hi = sorted[Math.floor(sorted.length * 0.995)];
    for (let i = 0; i < values.length; i++) data[i] = Math.round(Math.min(1, Math.max(0, (values[i] - lo) / (hi - lo))) * 255);
    return data;
}

// --- Parties pures (tests/volumetric-precision.test.js) ---

// Rotations fixes (angles quelconques autour d'axes obliques, colonne par colonne comme mat3 en GLSL) : le bruit est lu
// dans des repères tournés, le réseau de la texture 32³ ne s'aligne pas sur les axes du monde
export const NOISE_ROTATIONS = [
    [0.788, -0.333, 0.518, 0.476, 0.866, -0.153, -0.398, 0.374, 0.838],
    [0.551, 0.693, -0.465, -0.676, 0.700, 0.230, 0.485, 0.172, 0.857],
];
// Lectures du bruit 3D par la densité, seule source du shader (noiseRead) et de noiseOrigins : rotation, longueur d'une
// période de la texture (m), décalage (en périodes), part de l'altitude lue (0 : à plat, une valeur par colonne d'air)
export const NOISE_READS = [
    { name: 'turret', rotation: 1, period: 380, offset: 0.4, vertical: 0 },     // hauteur des tourelles
    { name: 'warpA', rotation: 1, period: 380, offset: 0.4, vertical: 0.8 },    // déformation de l'empreinte
    { name: 'warpB', rotation: 0, period: 700, offset: 0.53, vertical: 0.8 },
    { name: 'shape', rotation: 0, period: 420, offset: 0, vertical: 1 },        // forme de base
    { name: 'shapeDetail', rotation: 1, period: 160, offset: 0.31, vertical: 1 },
    { name: 'fineA', rotation: 1, period: 60, offset: 0.71, vertical: 1 },      // érosion des bords
    { name: 'fineB', rotation: 0, period: 24, offset: 0.13, vertical: 1 },
];

// Caméra dans le repère de chaque lecture du bruit, réduite à une période de la texture (0 à 1 sur chaque axe) : le
// shader y ajoute le point de la marche relatif à la caméra. La texture se répète : même valeur lue qu'avec la position
// absolue, sans que la carte graphique voie un nombre plus grand que la portée des nuages divisée par la période
export function noiseOrigins(x, y, z, out = new Float32Array(NOISE_READS.length * 3)) {
    NOISE_READS.forEach((read, i) => {
        const m = NOISE_ROTATIONS[read.rotation], h = y * read.vertical;
        for (let k = 0; k < 3; k++) {
            const v = (m[k] * x + m[3 + k] * h + m[6 + k] * z) / read.period + read.offset;
            // (position non finie, physique en défaut : 0 ; un NaN en tête du tableau ferait prendre l'uniforme pour
            // une liste de vecteurs par three.js, erreur à chaque image au lieu de nuages faux)
            out[i * 3 + k] = Number.isFinite(v) ? v - Math.floor(v) : 0;
        }
    });
    return out;
}

// Caméra dans le pavé de la carte des nuages (côté 2 × radius, répété), de 0 à 1
export function mapOrigin(x, z, radius, out = { x: 0, y: 0 }) {
    const u = (x + radius) / (2 * radius), v = (z + radius) / (2 * radius);
    out.x = u - Math.floor(u);
    out.y = v - Math.floor(v);
    return out;
}

// Matrices relatives à la caméra de l'image (T : translation vers sa position), composées en double précision :
//   inverse  : écran -> point relatif à la caméra (monde - caméra), sans la position de la caméra dans ses termes
//   previous : point relatif à la caméra de cette image -> écran de l'image précédente (translation : le déplacement
//              de la caméra d'une image à l'autre)
const _T = new Matrix4();
export function cameraRelativeMatrices(cameraPosition, viewProjection, previousViewProjection, out) {
    const T = _T.makeTranslation(cameraPosition.x, cameraPosition.y, cameraPosition.z);
    out.inverse.copy(viewProjection).multiply(T).invert();
    out.previous.copy(previousViewProjection).multiply(T);
    return out;
}

// Texte GLSL d'une lecture du bruit au point q de la marche, relatif à la caméra
const noiseRead = (name) => {
    const i = NOISE_READS.findIndex((read) => read.name === name), read = NOISE_READS[i];
    const v = read.vertical === 1 ? 'q' : `vec3(q.x, ${read.vertical === 0 ? '0.0' : `q.y * ${read.vertical.toFixed(1)}`}, q.z)`;
    return `texture(tNoise, uNoiseOrigin[${i}] + ROT${read.rotation + 1} * ${v} / ${read.period.toFixed(1)}).r`;
};
const glslMat3 = (m) => `mat3(${m.map((v) => v.toFixed(3)).join(', ')})`;

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const SAFE = /* glsl */`
    bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }`;

const MARCH_SHADER = {
    vertexShader: VERTEX,
    fragmentShader: /* glsl */`
        precision highp sampler3D;
        uniform sampler2D tDepth;
        uniform sampler2D tMap;
        uniform sampler3D tNoise;
        uniform sampler2D tBlue;    // bruit bleu (rangs de 0 à 1), répété sur l'écran
        uniform mat4 uInverseViewProjection;    // écran -> point relatif à la caméra
        uniform float uAltitude;    // altitude de la caméra (m) : seule coordonnée du monde envoyée, bornée par le plafond de vol
        uniform vec2 uMapOrigin;    // caméra dans le pavé de la carte (0 à 1, mapOrigin)
        uniform vec3 uNoiseOrigin[${NOISE_READS.length}];    // caméra dans le repère de chaque lecture du bruit (noiseOrigins)
        uniform vec4 uMap;          // rayon du pavage, bas et haut de la tranche, opacité générale
        uniform vec3 uSunColor;     // lumière du soleil reçue (unités de la scène)
        uniform vec3 uSkyTop;       // lumière du ciel au-dessus des nuages et du sol en dessous
        uniform vec3 uSkyBottom;
        uniform float uFrame;       // numéro d'image (décalage de la marche)
        uniform float uHasDepth;
        uniform float uSkyDistance;     // au-delà : ciel (dôme du ciel au fond, ou rien de dessiné)
        uniform vec3 fogColor;
        varying vec2 vUv;
        // Seconde sortie (seconde cible) : profondeur moyenne des nuages vus (m ; -1 : aucun), pour la reprojection
        layout(location = 1) out highp vec4 gHit;
        ${ATMO_GLSL}
        ${SAFE}
        vec2 skyUVc(vec3 dir, vec3 sun) {
            float elev = asin(clamp(dir.y, -1.0, 1.0));
            vec2 h = dir.xz, s = sun.xz;
            float lh = length(h), ls = length(s);
            float c = (lh > 1e-4 && ls > 1e-4) ? dot(h / lh, s / ls) : 1.0;
            return vec2(max(acos(clamp(c, -1.0, 1.0)) / 3.14159265, 0.2), 0.5 + 0.5 * sign(elev) * sqrt(abs(elev) / 1.5707963));
        }
        // Rotations fixes pour lire le bruit (NOISE_ROTATIONS)
        const mat3 ROT1 = ${glslMat3(NOISE_ROTATIONS[0])};
        const mat3 ROT2 = ${glslMat3(NOISE_ROTATIONS[1])};
        float remap(float v, float lo, float hi, float a, float b) { return a + (v - lo) / max(hi - lo, 1e-4) * (b - a); }
        // Densité (0 à 1) : couverture de la carte, profil vertical, forme du bruit de base, érosion des bords
        // (q : point relatif à la caméra ; carte et bruit lus à partir de la caméra réduite à leur période)
        float cloudDensity(vec3 q, bool detail) {
            // Vide (la plupart des pas) : une seule lecture de la carte, avant tout bruit (la déformation ne fait que
            // rentrer le contour : l'empreinte de la carte est déjà agrandie de COVER_SCALE)
            vec2 mapUv = uMapOrigin + q.xz / (2.0 * uMap.x);
            if (texture2D(tMap, mapUv).r <= 0.004) return 0.0;
            // Empreinte déformée par un bruit (±90 m) : contours irréguliers, pas des ellipses. Bruit lu aussi selon
            // l'altitude (à 0,8 : avant le 30/11/2026, à plat, le contour était le même à toutes les hauteurs : flancs
            // extrudés, vus de dessus en stries verticales, surtout pour les nuages épais du ciel très nuageux). Hauteur
            // des tourelles : bruit à plat (une par colonne)
            float turret = ${noiseRead('turret')};
            // (centré sur la médiane du bruit étiré, ~0,4 : pas de décalage d'ensemble avec le nuage du jeu)
            vec2 warp = vec2(${noiseRead('warpA')}, ${noiseRead('warpB')}) - 0.4;
            vec4 m = texture2D(tMap, mapUv + warp * 120.0 / (2.0 * uMap.x));
            if (m.r <= 0.004) return 0.0;
            float base = ${ALT_MIN.toFixed(1)} + m.g * ${ALT_RANGE.toFixed(1)};
            float thick = max(m.b * ${THICK_RANGE.toFixed(1)}, 20.0);
            float h = (uAltitude + q.y - base) / thick;
            if (h <= 0.0 || h >= 1.0) return 0.0;
            // Profil : base plate (montée sur 6 % de l'épaisseur), sommet arrondi
            // Dôme : le sommet descend vers le bord de l'empreinte (sinon parois verticales et sommet plat : des cubes) ;
            // tourelles : hauteur du sommet variée par un bruit horizontal de ~100 m
            // (racine : dôme plus plein qu'un cône, toujours sans plateau)
            float cover = sqrt(m.r);
            float top = min(mix(0.15, 1.0, cover) * mix(0.7, 1.25, turret) * 1.15, 1.0);
            float profile = smoothstep(0.0, 0.06, h) * smoothstep(top, top * 0.45, h);
            float coverage = min(cover * 2.5, 1.0) * profile;
            // Bruit lu dans des repères tournés (le réseau de la texture 32³ ne s'aligne plus sur les axes du monde)
            // (à l'échelle des nuages du jeu, 180 à 450 m de large : cellules de ~105 m et ~40 m ; plus grand, le bruit
            // reste uniforme dans un nuage et la forme n'est plus que l'empreinte extrudée)
            // (sans détail : marche vers le soleil et nuages lointains, seconde octave remplacée par sa moyenne)
            float shape = ${noiseRead('shape')} * 0.65 + (detail ? ${noiseRead('shapeDetail')} : 0.5) * 0.35;
            // Tiers du bas rempli dans l'empreinte : dessous plein et plat (sinon le bruit y laissait des tiges qui pendaient
            // sous le haut érodé, vues de côté)
            float lowFill = (1.0 - smoothstep(0.0, 0.35, h)) * smoothstep(0.3, 0.8, cover);
            float d = clamp(remap(shape, max(1.0 - coverage - 0.35 * lowFill, 0.0), 1.0, 0.0, 1.0), 0.0, 1.0);
            if (d <= 0.0) return 0.0;
            if (detail) {
                // Bords : effilochés en bas (bruit fin), bourgeonnants en haut (bruit fin inversé)
                float fine = ${noiseRead('fineA')} * 0.7 + ${noiseRead('fineB')} * 0.3;
                float erode = mix(fine, 1.0 - fine, smoothstep(0.1, 0.6, h / top));
                // (plus d'érosion au bord de l'empreinte : contours déchiquetés, pas de paroi nette)
                // (base non érodée : dessous plat et net, comme un cumulus de beau temps)
                d = clamp(remap(d, erode * mix(0.6, 0.3, cover) * smoothstep(0.0, 0.2, h), 1.0, 0.0, 1.0), 0.0, 1.0);
            }
            return clamp(d * 2.5, 0.0, 1.0) * m.a * uMap.w;
        }
        float hg(float mu, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) / 12.566371; }
        void main() {
            vec2 ndc = vUv * 2.0 - 1.0;
            // (matrice relative à la caméra : le point lointain est déjà le rayon)
            vec4 far = uInverseViewProjection * vec4(ndc, 1.0, 1.0);
            vec3 dir = normalize(far.xyz / far.w);
            float sceneDist = 1e9;
            if (uHasDepth > 0.5) {
                float z = texture2D(tDepth, vUv).r;
                // (ciel : distance au-delà de 0,93 × limite de la caméra ; avant le 01/12/2026, profondeur ≥ 0,99999, atteinte
                // dès 2,3 à 3,75 km : relief au-delà pris pour du ciel, nuages derrière une crête dessinés devant elle)
                vec4 w = uInverseViewProjection * vec4(ndc, z * 2.0 - 1.0, 1.0);
                float dz = length(w.xyz / w.w);
                if (z < 1.0 && dz < uSkyDistance) sceneDist = dz;
            }
            float t0, t1;
            if (abs(dir.y) < 1e-4) { t0 = uAltitude > uMap.y && uAltitude < uMap.z ? 0.0 : 1e9; t1 = ${MAX_DISTANCE.toFixed(1)}; }
            else {
                float a = (uMap.y - uAltitude) / dir.y, b = (uMap.z - uAltitude) / dir.y;
                t0 = max(min(a, b), 0.0); t1 = max(a, b);
            }
            t1 = min(min(t1, sceneDist), ${MAX_DISTANCE.toFixed(1)});
            vec3 light = vec3(0.0);
            float T = 1.0, hit = -1.0, depthSum = 0.0, depthWeight = 0.0;
            if (t1 > t0) {
                // Décalage de départ par pixel : bruit bleu, tourné à chaque image par le nombre d'or (bruit bleu dans
                // l'espace et dans le temps). Avant le 01/12/2026, hachage entier (bruit blanc) : sans motif, mais son erreur
                // tombait aussi dans les basses fréquences, en grain et scintillement que ni la moyenne du voisinage ni
                // l'historique n'effaçaient (dans un nuage surtout) ; avant le 30/11/2026, bruit de gradient entrelacé
                // (IGN) : lignes presque horizontales et alvéoles visibles, en bandes et en nid d'abeille
                ivec2 pixel = ivec2(gl_FragCoord.xy);
                float ign = texelFetch(tBlue, pixel & ${BLUE_SIZE - 1}, 0).r;
                // (point lu vers le soleil : même tableau, décalé d'un demi-côté, autre rotation : sans lien avec le départ)
                float ign2 = texelFetch(tBlue, (pixel + ${BLUE_SIZE / 2}) & ${BLUE_SIZE - 1}, 0).r;
                float jitter = fract(ign + uFrame * 0.61803399);
                float bigStep = clamp((t1 - t0) / 48.0, 25.0, 140.0);
                float t = t0 + bigStep * jitter;
                float mu = dot(dir, uAtmoSun);
                // Deux lobes : vers l'avant (bords lumineux face au soleil), vers l'arrière ; plafonné (pas de point blanc)
                float phase = min(mix(hg(mu, -0.25), hg(mu, 0.8), 0.6) * 12.566371, 8.0);
                bool inside = false;
                int empty = 0;
                for (int i = 0; i < ${STEPS}; i++) {
                    if (t > t1 || T < 0.01) break;
                    vec3 q = dir * t;
                    float d = cloudDensity(q, t < 4000.0);
                    if (!inside && d > 0.0) { inside = true; empty = 0; t = max(t - bigStep * 0.9, t0); continue; }
                    // (4 m de près : pas de grain sous un nuage proche ; dans un nuage dense, pas plus de 0,3 d'épaisseur
                    // optique par pas : nuages épais du ciel très nuageux sans tranches ni scintillement du décalage)
                    // (au loin, pas qui grandissent avec la distance : 18 km traversés dans le budget de pas)
                    float dt = inside ? min(clamp(t * 0.011, 4.0, 200.0), max(0.3 / max(0.045 * d, 1e-4), 3.0)) : max(bigStep, t * 0.025);
                    if (inside && d <= 0.0 && ++empty > 8) inside = false;
                    if (d > 0.0) {
                        empty = 0;
                        if (hit < 0.0) hit = t;
                        // Soleil à travers le nuage : 4 pas de 18 m à ~270 m (forme de base seulement), point lu au hasard
                        // dans chaque pas (le même point fixe donnait des couches d'ombre à profondeur fixe sous le sommet,
                        // visibles en bandes sur les flancs des nuages épais)
                        float od = 0.0, ls = 18.0, lt = 0.0, lj = fract(ign2 + uFrame * 0.75487767);
                        for (int k = 0; k < 4; k++) {
                            lt += ls;
                            od += cloudDensity(q + uAtmoSun * (lt - ls * lj), false) * ls;
                            ls *= 1.8;
                        }
                        float sigma = 0.045 * d;
                        float beer = exp(-0.045 * od), multi = exp(-0.045 * od * 0.25) * 0.45;
                        // Effet « poudre » : bords peu denses plus sombres vus dos au soleil
                        float powder = mix(1.0, 1.0 - exp(-sigma * 50.0), 0.5 * (1.0 - mu) * 0.5);
                        vec4 m = texture2D(tMap, uMapOrigin + q.xz / (2.0 * uMap.x));
                        float base = ${ALT_MIN.toFixed(1)} + m.g * ${ALT_RANGE.toFixed(1)};
                        float hfrac = clamp((uAltitude + q.y - base) / max(m.b * ${THICK_RANGE.toFixed(1)}, 20.0), 0.0, 1.0);
                        // Ciel au-dessus, sol en dessous : base plus sombre
                        vec3 ambient = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 1.0, hfrac)) * mix(0.55, 1.0, hfrac);
                        // Base plus sombre : la lumière diffusée et celle du ciel n'atteignent qu'à peine le dessous
                        // (0,55 au plus bas, et la diffusion multiple, qui éclaire les dessous, n'est plus assombrie : avant le
                        // 30/11/2026, 0,35 sur les deux, dessous presque noirs sous un soleil haut)
                        float baseShade = mix(0.55, 1.0, smoothstep(0.0, 0.3, hfrac));
                        // Diffusion multiple des nuages épais (ciel très nuageux : 300 à 900 m d'épaisseur et plus) : un ordre
                        // de plus, peu atténué ; flancs à l'ombre moins noirs, contraste ramené ; nuages minces inchangés
                        multi += exp(-0.045 * od * 0.08) * 0.3 * smoothstep(300.0, 900.0, m.b * ${THICK_RANGE.toFixed(1)});
                        vec3 S = uSunColor * (beer * phase + multi) * powder * 0.55 + ambient * baseShade;
                        float stepT = exp(-sigma * dt);
                        light += T * S * (1.0 - stepT);
                        depthSum += T * (1.0 - stepT) * t;
                        depthWeight += T * (1.0 - stepT);
                        T *= stepT;
                    }
                    t += dt;
                }
                if (hit > 0.0) {
                    // Perspective aérienne jusqu'au nuage (brume et Rayleigh), couleur du ciel à l'horizon
                    float meanH = max(uAltitude + dir.y * hit * 0.5, 0.0);
                    float haze = uAtmoHaze.x * hit * exp(-meanH / uAtmoHaze.y);
                    vec3 ray = uAtmoRayleigh * hit * exp(-meanH / 8000.0);
                    vec3 Tap = exp(-(ray + vec3(haze)));
                    vec3 flatDir = normalize(vec3(dir.x, max(dir.y * 0.5, 0.0105), dir.z));
                    // (table du ciel lue par atmoSkyTexel : décodée quand elle est en 8 bits ; avant le 02/12/2026, lue
                    // telle quelle, trop claire et bleutée)
                    vec3 sky = atmoSkyTexel(skyUVc(flatDir, uAtmoSun)) * uAtmoHaze.w;
                    vec3 fogC = mix(sky, fogColor, uAtmoHaze.z);
                    light = light * Tap + (1.0 - T) * (1.0 - Tap) * fogC;
                    // (au bout de la portée : couleur du fond derrière eux, opacité gardée ; ils ne s'effacent plus en
                    // laissant le ciel clair derrière eux)
                    // Fond derrière un nuage lointain : ciel à l'horizon ; vu d'en haut sous l'horizon, sol lointain vu à travers
                    // l'air (table du ciel dans la vraie direction), comme le bord du relief et le dôme du ciel
                    // (AtmosphereRenderer, atmoGroundPart). Avant le 02/12/2026, couleur du ciel à l'horizon partout : vus
                    // d'en haut, les nuages de 14 à 18 km devenaient des taches bleu clair semi-transparentes sur le fond
                    // gris, en bande horizontale, qui clignotaient en les dépassant à grande vitesse (F-15)
                    vec3 below = mix(atmoSkyTexel(skyUVc(dir, uAtmoSun)) * uAtmoHaze.w, fogColor, uAtmoHaze.z);
                    float dip = -sqrt(2.0 * max(uAltitude, 0.0) / 6.36e6);
                    float groundPart = smoothstep(dip - 0.005, dip - 0.06, dir.y) * smoothstep(300.0, 1500.0, uAltitude);
                    vec3 backC = mix(fogC, below, groundPart);
                    float edge = smoothstep(${(MAX_DISTANCE * 0.8).toFixed(1)}, ${MAX_DISTANCE.toFixed(1)}, hit);
                    light = mix(light, (1.0 - T) * backC, edge);
                }
            }
            if (badFloat(light.r) || badFloat(light.g) || badFloat(light.b) || badFloat(T)) { light = vec3(0.0); T = 1.0; }
            gl_FragColor = vec4(min(light, vec3(64.0)), clamp(T, 0.0, 1.0));
            // (profondeur moyenne pondérée par la lumière reçue : dans un nuage, la lumière vient de plus loin que le
            // premier contact, à quelques mètres)
            // (g : distance de la scène en km au centre du texel, bornée à 60 (demi-flottants) : la résolution et
            // l'agrandissement ne mêlent que des texels de même profondeur, voir RESOLVE_SHADER et COMPOSITE_SHADER)
            gHit = vec4(depthWeight > 0.02 ? depthSum / depthWeight : -1.0, min(sceneDist * 0.001, 60.0), 0.0, 1.0);
        }`,
};

// Résolution temporelle : historique reprojeté à la profondeur moyenne des nuages vus dans le pixel (marche ; sans
// nuage, à l'altitude moyenne des nuages : avant, toujours là, d'où un historique faux de près, rejeté par la limite du
// voisinage, et le grain du décalage de la marche visible sous un nuage proche), limité au voisinage 3 × 3 de l'image
// courante (neighborhood clamping : pas de traînées quand la vue change), mélangé à 1/10.
// Reprojection relative à la caméra de l'image (cameraRelativeMatrices) : la matrice de l'image précédente ne porte que
// le déplacement de la caméra d'une image à l'autre
const RESOLVE_SHADER = {
    vertexShader: VERTEX,
    fragmentShader: /* glsl */`
        uniform sampler2D tCurrent;
        uniform sampler2D tHit;
        uniform sampler2D tHistory;
        uniform mat4 uInverseViewProjection;    // écran -> point relatif à la caméra
        uniform mat4 uPreviousViewProjection;   // point relatif à la caméra de cette image -> écran de l'image précédente
        uniform float uAltitude;    // altitude de la caméra (m)
        uniform vec2 uTexel;
        uniform float uMidAltitude;
        uniform float uBlend;       // part de l'image courante (1 : sans historique)
        varying vec2 vUv;
        ${SAFE}
        void main() {
            vec4 current = texture2D(tCurrent, vUv);
            vec4 lo = current, hi = current, mean = vec4(0.0);
            float count = 0.0;
            // (voisins de même profondeur de scène seulement, g de la seconde sortie : mêler les texels calculés sur l'avion
            // ou une crête et ceux du ciel voisin faisait un liseré clair autour de l'avion, un halo le long des crêtes)
            float dist = texture2D(tHit, vUv).g;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                vec2 uv = vUv + vec2(float(x), float(y)) * uTexel;
                float ds = texture2D(tHit, uv).g;
                if (abs(ds - dist) > 0.1 * max(min(ds, dist), 0.05)) continue;
                vec4 s = texture2D(tCurrent, uv);
                lo = min(lo, s);
                hi = max(hi, s);
                mean += s;
                count += 1.0;
            }
            // (moitié moyenne du voisinage : le décalage par pixel de la marche, en damier sur les bords minces, est lissé
            // dès la première image, avant que l'historique ne s'accumule)
            current = mix(current, mean / max(count, 1.0), 0.25);   // (25 % : moins de flou empilé)
            vec4 result = current;
            if (uBlend < 1.0) {
                vec2 ndc = vUv * 2.0 - 1.0;
                vec4 far = uInverseViewProjection * vec4(ndc, 1.0, 1.0);
                vec3 dir = normalize(far.xyz / far.w);
                float t = abs(dir.y) > 1e-3 ? (uMidAltitude - uAltitude) / dir.y : 4000.0;
                if (t <= 0.0) t = 4000.0;
                float hit = texture2D(tHit, vUv).r;
                if (hit > 0.0) t = hit;
                vec4 prev = uPreviousViewProjection * vec4(dir * min(t, 9000.0), 1.0);
                vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
                if (prev.w > 0.0 && puv.x > 0.0 && puv.y > 0.0 && puv.x < 1.0 && puv.y < 1.0) {
                    vec4 history = clamp(texture2D(tHistory, puv), lo, hi);
                    if (!(badFloat(history.r) || badFloat(history.a))) result = mix(history, current, uBlend);
                }
            }
            gl_FragColor = result;
        }`,
};

const COMPOSITE_SHADER = {
    vertexShader: VERTEX,
    fragmentShader: /* glsl */`
        uniform sampler2D tClouds;
        uniform sampler2D tHit;     // seconde sortie de la marche : g = distance de la scène (km) au centre du texel
        uniform mat4 uInverseViewProjection;    // écran -> point relatif à la caméra
        uniform sampler2D tDepth;
        uniform float uHasDepth;
        uniform float uSkyDistance;     // au-delà : ciel (dôme du ciel au fond, ou rien de dessiné)
        uniform vec2 uTexel;
        varying vec2 vUv;
        ${SAFE}
        void main() {
            // Image des nuages à demi-résolution, agrandie. Quatre texels voisins et la distance de la scène en leur centre
            // (seconde sortie de la marche) ; distance du pixel lue dans la profondeur pleine résolution.
            vec2 cell = vUv / uTexel - 0.5;
            vec2 base = floor(cell), fr = cell - base;
            vec2 uv00 = (base + 0.5) * uTexel, uv10 = uv00 + vec2(uTexel.x, 0.0), uv01 = uv00 + vec2(0.0, uTexel.y), uv11 = uv00 + uTexel;
            vec4 dist = vec4(texture2D(tHit, uv00).g, texture2D(tHit, uv10).g, texture2D(tHit, uv01).g, texture2D(tHit, uv11).g);
            float d0 = 60.0;
            if (uHasDepth > 0.5) {
                float z = texture2D(tDepth, vUv).r;
                vec4 w = uInverseViewProjection * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
                float dz = length(w.xyz / w.w);
                if (z < 1.0 && dz < uSkyDistance) d0 = min(dz * 0.001, 60.0);   // (ciel : voir la marche)
            }
            vec4 rel = abs(dist - d0) / max(vec4(d0), max(dist, vec4(0.05)));
            vec4 c;
            if (uHasDepth > 0.5 && max(max(rel.x, rel.y), max(rel.z, rel.w)) > 0.1) {
                // Bord d'un objet ou d'une crête devant les nuages : poids bilinéaires × accord de profondeur ; un texel
                // calculé sur l'avion ou le relief ne déborde plus sur le ciel voisin (avant le 30/11/2026 : liseré clair
                // autour de l'avion dans un nuage, halo laiteux le long des crêtes)
                vec4 wb = vec4((1.0 - fr.x) * (1.0 - fr.y), fr.x * (1.0 - fr.y), (1.0 - fr.x) * fr.y, fr.x * fr.y);
                vec4 w = wb * exp(-rel * 30.0) + 1e-6;
                c = (texture2D(tClouds, uv00) * w.x + texture2D(tClouds, uv10) * w.y + texture2D(tClouds, uv01) * w.z
                    + texture2D(tClouds, uv11) * w.w) / (w.x + w.y + w.z + w.w);
            } else {
                // Ailleurs : filtre en tente, quatre lectures bilinéaires décalées d'un demi-texel (lue telle quelle, l'image
                // gardait des bords en escalier ; à 0,75 texel, trop floue)
                vec2 o = uTexel * 0.5;
                c = 0.25 * (texture2D(tClouds, vUv + vec2(-o.x, -o.y)) + texture2D(tClouds, vUv + vec2(o.x, -o.y))
                    + texture2D(tClouds, vUv + vec2(-o.x, o.y)) + texture2D(tClouds, vUv + vec2(o.x, o.y)));
            }
            if (badFloat(c.r) || badFloat(c.g) || badFloat(c.b) || badFloat(c.a)) c = vec4(0.0, 0.0, 0.0, 1.0);
            gl_FragColor = vec4(clamp(c.rgb, 0.0, 64.0), clamp(c.a, 0.0, 1.0));
        }`,
};

export class VolumetricCloudsPass extends Pass {
    constructor(camera) {
        super();
        this.camera = camera;
        this.needsSwap = false;
        this.enabled = false;
        this.depthTexture = null;
        const options = { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping };
        // (deux textures : nuages, profondeur moyenne des nuages vus)
        this.current = new WebGLRenderTarget(1, 1, { ...options, count: 2 });
        this.targets = [0, 1].map(() => new WebGLRenderTarget(1, 1, options));
        this._index = 0;
        this._historyValid = false;
        this._frame = 0;
        this._previous = new Matrix4();
        this._viewProjection = new Matrix4();
        this._projection = new Matrix4().copy(camera.projectionMatrix);
        this._position = new Vector3();
        this.map = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);
        this.map.wrapS = this.map.wrapT = RepeatWrapping;
        this.map.minFilter = this.map.magFilter = LinearFilter;
        this.noise = null;
        this.blue = null;
        this.scale = 0.5;   // (part de l'image calculée : voir setScale)
        this._size = null;
        this.march = new FullScreenQuad(new ShaderMaterial({
            ...MARCH_SHADER,
            uniforms: {
                tDepth: { value: null }, tMap: { value: this.map }, tNoise: { value: null }, tBlue: { value: null },
                uInverseViewProjection: { value: new Matrix4() }, uAltitude: { value: 0 },
                uMapOrigin: { value: new Vector2() }, uNoiseOrigin: { value: noiseOrigins(0, 0, 0) },
                uMap: { value: new Vector4(2800, 150, 1300, 1) },
                uSunColor: { value: new Vector3(1, 1, 1) }, uSkyTop: { value: new Vector3(0.3, 0.4, 0.6) }, uSkyBottom: { value: new Vector3(0.15, 0.15, 0.15) },
                uFrame: { value: 0 }, uHasDepth: { value: 0 }, uSkyDistance: { value: 1e9 }, fogColor: { value: new Vector3() },
                uAtmo: ATMO_UNIFORMS.uAtmo, uAtmoSky: ATMO_UNIFORMS.uAtmoSky,
            },
            depthTest: false, depthWrite: false,
        }));
        this.resolve = new FullScreenQuad(new ShaderMaterial({
            ...RESOLVE_SHADER,
            uniforms: {
                tCurrent: { value: this.current.textures[0] }, tHit: { value: this.current.textures[1] }, tHistory: { value: null },
                uInverseViewProjection: { value: new Matrix4() }, uPreviousViewProjection: { value: new Matrix4() },
                uAltitude: { value: 0 }, uTexel: { value: new Vector2(1, 1) }, uMidAltitude: { value: 500 }, uBlend: { value: 1 },
            },
            depthTest: false, depthWrite: false,
        }));
        this.composite = new FullScreenQuad(new ShaderMaterial({
            ...COMPOSITE_SHADER,
            uniforms: { tClouds: { value: null }, tHit: { value: this.current.textures[1] }, tDepth: { value: null }, uHasDepth: { value: 0 }, uSkyDistance: { value: 1e9 }, uTexel: { value: new Vector2(1, 1) },
                uInverseViewProjection: { value: new Matrix4() } },
            depthTest: false, depthWrite: false, transparent: true,
            // (couleur : nuages + scène × transmittance ; alpha : la transmittance seule, lue par le lissage temporel
            // comme la part du pixel qui lui reste, voir TemporalAA.js ; avant le 05/12/2026, alpha de la scène × T + T,
            // que personne ne lisait)
            blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor,
            blendSrcAlpha: OneFactor, blendDstAlpha: ZeroFactor,
        }));
    }

    // Bruit 3D et bruit bleu construits à l'activation du réglage (32 ko et 4 ko ; voir Graphics.setCloudLevel)
    prepare() {
        this._ensureNoise();
    }

    _ensureNoise() {
        if (this.noise) return;
        this.noise = new Data3DTexture(perlinWorley3D(NOISE_SIZE), NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
        this.noise.format = RedFormat;
        this.noise.type = UnsignedByteType;
        this.noise.wrapS = this.noise.wrapT = this.noise.wrapR = RepeatWrapping;
        this.noise.minFilter = this.noise.magFilter = LinearFilter;
        this.noise.unpackAlignment = 1;
        this.noise.needsUpdate = true;
        this.march.material.uniforms.tNoise.value = this.noise;
        this.blue = new DataTexture(blueNoise(BLUE_SIZE), BLUE_SIZE, BLUE_SIZE, RedFormat, UnsignedByteType);
        this.blue.minFilter = this.blue.magFilter = NearestFilter;
        this.blue.wrapS = this.blue.wrapT = RepeatWrapping;
        this.blue.unpackAlignment = 1;
        this.blue.needsUpdate = true;
        this.march.material.uniforms.tBlue.value = this.blue;
    }

    // Projection de l'image, prise par Graphics.render AVANT le décalage du lissage temporel (taa.jitterCamera : ±0,25
    // point, autre à chaque image). La marche, la reprojection de l'historique et la composition lisent celle-ci, jamais
    // camera.projectionMatrix pendant le dessin : avec la projection décalée, les rayons de l'image et la matrice de
    // l'image précédente portaient deux décalages différents, l'historique était relu jusqu'à un quart de texel à côté
    // (flou bilinéaire empilé à chaque image), et l'image des nuages tremblait au rythme du décalage (lot cause-1 du
    // banc, à-coups verticaux en montée : 0,10 -> 0,06 point en médiane, 0,17 -> 0,07 au pire)
    setProjection(matrix) {
        this._projection.copy(matrix);
    }

    // Carte de couverture (CloudMap.rasterizeClouds) et tranche d'altitude
    setMap({ size, radius, data }, bottom, top) {
        if (this.map.image.width !== size) {
            this.map.dispose();
            this.map.image = { data, width: size, height: size };
        } else this.map.image.data = data;
        this.map.needsUpdate = true;
        // Carte vide (aucun nuage : ciel clair) : rien à dessiner, la passe n'est pas faite (avant : marche, résolution et
        // composition plein écran à chaque image pour rien)
        this._empty = true;
        for (let i = 0; i < data.length; i += 4) if (data[i] > 1) { this._empty = false; break; }
        const u = this.march.material.uniforms.uMap.value;
        u.x = radius;
        u.y = bottom;
        u.z = top;
        this.resolve.material.uniforms.uMidAltitude.value = (bottom + top) / 2;
        this._invalidate('carte');
    }

    // Lumière : soleil reçu (couleur × intensité), ciel au-dessus / sol en dessous ; opacité générale (météo)
    setLight(sun, top, bottom, opacity = 1) {
        const u = this.march.material.uniforms;
        u.uSunColor.value.copy(sun);
        u.uSkyTop.value.copy(top);
        u.uSkyBottom.value.copy(bottom);
        u.uMap.value.w = opacity;
    }

    setFogColor(color) {
        this.march.material.uniforms.fogColor.value.set(color.r, color.g, color.b);
    }

    // Résolution de la marche : part de l'image calculée (0,5 : un pixel sur quatre ; voir Graphics._updateCloudResolution).
    // resize : faux quand le composeur va de toute façon redonner la taille (changement de résolution)
    setScale(scale, resize = true) {
        if (scale === this.scale) return;
        this.scale = scale;
        if (resize && this._size) this.setSize(...this._size);
    }

    setSize(width, height) {
        this._size = [width, height];
        const w = Math.max(1, Math.round(width * this.scale)), h = Math.max(1, Math.round(height * this.scale));
        // (même taille à un pixel près, arrondi d'un changement de résolution : cibles et historique gardés ; voir
        // Graphics._updateCloudResolution, taille fixée en pixels CSS sans lissage temporel)
        if (Math.abs(w - this.current.width) <= 1 && Math.abs(h - this.current.height) <= 1 && this.current.width > 1) return;
        for (const t of [this.current, ...this.targets]) t.setSize(w, h);
        this.resolve.material.uniforms.uTexel.value.set(1 / w, 1 / h);
        this.composite.material.uniforms.uTexel.value.set(1 / w, 1 / h);
        this._invalidate('taille');
    }

    reset() {
        this._invalidate('reset');
    }

    // Historique effacé, avec sa raison ; au premier dessin qui suit un historique valide, onHistoryReset(raison)
    // (diagnostic en temps réel, AnomalyMonitor.cloudReset : une remise à zéro en vol sans raison attendue se voit, sautes
    // des nuages)
    _invalidate(reason) {
        if (this._historyValid) this._resetReason = reason;
        this._historyValid = false;
    }

    render(renderer, writeBuffer, readBuffer) {
        // (rien à composer : ciel sans nuages, ou vue d'ensemble du choix du départ ; l'image de la scène reste telle quelle)
        if (this._empty || this.hidden) {
            this._invalidate('cache');
            this.onOutput?.(null);
            return;
        }
        this._ensureNoise();
        const camera = this.camera, m = this.march.material.uniforms, r = this.resolve.material.uniforms;
        // (projection sans le décalage du lissage temporel, voir setProjection)
        this._viewProjection.multiplyMatrices(this._projection, camera.matrixWorldInverse);
        // Tout relatif à la caméra (voir l'en-tête) : matrices, carte et bruit réduits ici, en double précision
        const position = this._position.setFromMatrixPosition(camera.matrixWorld);
        cameraRelativeMatrices(position, this._viewProjection, this._previous, { inverse: m.uInverseViewProjection.value, previous: r.uPreviousViewProjection.value });
        m.uAltitude.value = r.uAltitude.value = position.y;
        mapOrigin(position.x, position.z, m.uMap.value.x, m.uMapOrigin.value);
        noiseOrigins(position.x, position.y, position.z, m.uNoiseOrigin.value);
        m.tDepth.value = this.depthTexture;
        m.uHasDepth.value = this.depthTexture ? 1 : 0;
        m.uSkyDistance.value = camera.far * 0.93;   // (dôme du ciel : 0,95 × limite à 20 km, voir son shader)
        this._frame = (this._frame + 1) % 1024;
        m.uFrame.value = this._frame;
        renderer.setRenderTarget(this.current);
        this.march.render(renderer);
        // Résolution temporelle dans l'autre cible de l'historique
        const history = this.targets[this._index];
        this._index = 1 - this._index;
        r.tHistory.value = history.texture;
        r.uInverseViewProjection.value.copy(m.uInverseViewProjection.value);
        r.uBlend.value = this._historyValid ? 0.1 : 1;
        if (!this._historyValid && this._resetReason) {
            this.onHistoryReset?.(this._resetReason);
            this._resetReason = null;
        }
        renderer.setRenderTarget(this.targets[this._index]);
        this.resolve.render(renderer);
        this._previous.copy(this._viewProjection);
        this._historyValid = true;
        // Composition sur l'image de la scène
        this.composite.material.uniforms.tClouds.value = this.targets[this._index].texture;
        // (profondeur lue seulement quand la cible est multi-échantillonnée : on dessine alors dans ses tampons à part, la
        // texture de profondeur n'y est pas attachée ; sans multi-échantillonnage, la lire en y dessinant serait une boucle
        // refusée par WebGL : agrandissement en tente seul)
        const depth = this.depthTexture && readBuffer.samples > 0 ? this.depthTexture : null;
        this.composite.material.uniforms.tDepth.value = depth;
        this.composite.material.uniforms.uHasDepth.value = depth ? 1 : 0;
        this.composite.material.uniforms.uSkyDistance.value = m.uSkyDistance.value;
        this.composite.material.uniforms.uInverseViewProjection.value.copy(m.uInverseViewProjection.value);
        this.onOutput?.(this.targets[this._index].texture);
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;   // (sinon la cible, l'image de la scène, est effacée avant la composition)
        renderer.setRenderTarget(readBuffer);
        this.composite.render(renderer);
        renderer.autoClear = autoClear;
    }

    dispose() {
        for (const t of [this.current, ...this.targets]) t.dispose();
        this.map.dispose();
        this.noise?.dispose();
        this.blue?.dispose();
        this.march.dispose();
        this.resolve.dispose();
        this.composite.dispose();
    }
}
