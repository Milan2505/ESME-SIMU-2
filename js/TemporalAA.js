// Lissage temporel de toute l'image (TAA, réglage « Lissage temporel ») : la caméra est décalée d'une fraction de pixel
// à chaque image (suite de Halton 2-3, 8 positions) et chaque image est mêlée à l'historique des précédentes, ramené à
// sa place. Ce que le MSAA ne lisse pas s'en trouve lissé : feuillages et grillages découpés dans une texture, reflets
// fins qui scintillent, lignes de la piste au loin, bords des ombres.
//  - Reprojection par la profondeur de la scène : point du monde du pixel, revu par la caméra de l'image précédente.
//    Calculs relatifs à la caméra courante (matrices composées en double précision côté JS) : en coordonnées du monde,
//    les flottants 32 bits du GPU perdaient quelques millimètres à 20-30 km de l'origine (carte Provence), soit
//    plusieurs pixels d'erreur sur la cabine à moins d'un mètre (relecture du 01/12/2026 : jusqu'à 12 px à 30 km).
//    Deux candidats : décor immobile (monde), ou point qui suit l'avion piloté (cabine, avion vu de l'extérieur : ils
//    bougent avec la caméra). On garde celui dont l'historique ressemble le plus à l'image courante (sans vecteurs de
//    vitesse par objet : three.js n'en donne pas).
//  - Décalage d'un demi-pixel en tout (JITTER_SCALE : le MSAA lisse déjà les bords) et image courante renforcée
//    (SHARPEN) : sans eux, image nettement floue, surtout en vol.
//  - Historique lu en Catmull-Rom (5 lectures bilinéaires : pas de flou qui s'accumule), ramené dans la boîte
//    moyenne ± 1,25 écart type du voisinage 3 × 3 de l'image courante, en YCoCg (pas de traînées ni de fantômes quand
//    ce qui est vu change), mélangé à 1/10 (plus vite quand l'image bouge vite), dans un espace compressé
//    c / (1 + luminance) (un reflet très lumineux ne laisse pas de traînée).
//  - Historique repris de zéro au changement de taille et aux sauts de caméra (changement de vue, départ), et au retour
//    du contexte WebGL (Graphics.resetTemporal).
//  - Nuages volumiques exclus (05/12/2026, chantier « nuages zéro défaut », cause 1) : ils ont leur propre historique
//    (VolumetricClouds.js), calculé sans le décalage de la caméra et reprojeté à leur profondeur. Les accumuler une
//    seconde fois ici, reprojetés à la profondeur du décor derrière eux (ciel : le plan lointain), doublait leur
//    retard : taches qui restaient après l'arrêt de la caméra. La composition des nuages laisse dans l'alpha de
//    l'image la part de la scène encore vue (transmittance ; les transparents dessinés ensuite, verrières, HUD,
//    fumées, la remontent là où ils couvrent le nuage) : cette part seule est mêlée à l'historique et renforcée en
//    netteté, le reste du pixel vient de l'image courante. Mesure (lot cause-1 du banc, médiane de 5 scénarios, mêmes
//    nuages sans décalage) : traînées 9,0 -> 6,7 niveaux × image, images de traînée 18 -> 9 ; l'autre voie (plus
//    d'historique des nuages, ce lissage seul avec la profondeur des nuages) : traînées 1,9, mais scintillement à
//    caméra fixe 0,05 -> 0,27 (99e centile 0,22 -> 1,9) et sautes de 5 niveaux en traversant la couche.
//  - Occlusion ambiante appliquée ici à l'image courante, avant le mélange (calculée sur l'image décalée, elle était
//    posée sur l'image lissée par la passe finale : bords d'occlusion qui scintillaient au rythme du décalage).
// Passe placée après les nuages volumiques et les effets transparents, avant le halo et la passe finale, qui lisent
// alors son résultat (Graphics.render remet ensuite la cible de la scène en place).
import {
    ClampToEdgeWrapping,
    HalfFloatType,
    LinearFilter,
    Matrix4,
    RGBAFormat,
    ShaderMaterial,
    UnsignedByteType,
    Vector2,
    Vector3,
    WebGLRenderTarget,
} from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { AO_APPLY_GLSL } from './Lighting.js';

// --- Parties pures (tests/temporal-aa.test.js) ---

// Suite de Van der Corput dans la base b (0 < valeur < 1)
export function halton(index, base) {
    let f = 1, r = 0, i = index;
    while (i > 0) {
        f /= base;
        r += f * (i % base);
        i = Math.floor(i / base);
    }
    return r;
}

export const JITTER_COUNT = 8;
// Étendue du décalage (02/12/2026) : un demi-pixel en tout (±0,25 px) au lieu d'un pixel entier. Les bords des objets
// sont déjà lissés par le MSAA (2x à 4x dans tous les préréglages qui ont le TAA) ; un décalage d'un pixel entier
// revenait à moyenner chaque image sur un carré d'un pixel : paysage nettement flou (netteté mesurée par
// tools/scintillement.mjs, Provence au-dessus des nuages, Ultra : -25 % à l'arrêt, -38 % en vol par rapport à l'image
// sans TAA)
export const JITTER_SCALE = 0.5;
// Décalage de l'image n (en pixels, de -JITTER_SCALE/2 à JITTER_SCALE/2) : Halton 2-3, 8 positions, de moyenne nulle
export function jitterOffset(frame, out = { x: 0, y: 0 }) {
    const i = (frame % JITTER_COUNT) + 1;
    out.x = (halton(i, 2) - 0.5) * JITTER_SCALE;
    out.y = (halton(i, 3) - 0.5) * JITTER_SCALE;
    return out;
}

// Renforcement de la netteté de l'image courante avant le mélange (luminance : + SHARPEN × écart à la moyenne 3 × 3) :
// compense l'adoucissement de l'historique relu et ramené à sa place à chaque image (02/12/2026 ; avec le demi-décalage :
// netteté à l'arrêt +41 %, en vol +63 %, au niveau de l'image sans TAA ; scintillement inchangé, caméra fixe)
export const SHARPEN = 0.5;

// Décale une matrice de projection (perspective ou orthographique) de (dx, dy) pixels sur une image de width × height :
// translation dans l'espace de l'écran, ajoutée après la projection (perspective : colonne de z, multipliée par -z ;
// orthographique : colonne de translation)
export function jitterProjection(matrix, dx, dy, width, height) {
    const e = matrix.elements, ox = (2 * dx) / width, oy = (2 * dy) / height;
    if (e[15] === 0) {        // perspective (w = -z)
        e[8] -= ox;
        e[9] -= oy;
    } else {
        e[12] += ox;
        e[13] += oy;
    }
    return matrix;
}

// Saut de caméra (changement de vue, départ, téléportation) : historique à reprendre de zéro. Au-delà de 60 m d'une
// image à la suivante (Mach 1 à 60 i/s : 5,7 m) ou d'un quart de tour de la direction de visée
export const CUT_DISTANCE = 60;
export const CUT_COS = Math.cos(Math.PI / 4);
export function isCameraCut(previousPosition, position, previousDirection, direction) {
    return previousPosition.distanceTo(position) > CUT_DISTANCE || previousDirection.dot(direction) < CUT_COS;
}

// Matrices de la reprojection, relatives à la caméra courante (T : translation vers sa position), composées en double
// précision : le GPU ne voit que des translations de l'ordre du déplacement d'une image.
//   inverse   : écran (caméra décalée) -> p = monde - caméra ; now : p -> écran (sans décalage)
//   previous  : p -> écran de l'image précédente ; anchor : p lié à l'avion -> p qu'il avait à l'image précédente
//               (T⁻¹ · A(précédent) · A(courant)⁻¹ · T)
const _T = new Matrix4(), _Tinv = new Matrix4();
export function reprojectionMatrices({ cameraPosition, jitteredViewProjection, viewProjection, previousViewProjection, anchor, previousAnchor }, out) {
    const T = _T.makeTranslation(cameraPosition.x, cameraPosition.y, cameraPosition.z);
    const Tinv = _Tinv.makeTranslation(-cameraPosition.x, -cameraPosition.y, -cameraPosition.z);
    out.inverse.copy(jitteredViewProjection).multiply(T).invert();
    out.now.copy(viewProjection).multiply(T);
    out.previous.copy(previousViewProjection).multiply(T);
    out.anchor.copy(anchor).invert().premultiply(previousAnchor).premultiply(Tinv).multiply(T);
    return out;
}

// --- Passe ---

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const TAA_SHADER = {
    vertexShader: VERTEX,
    fragmentShader: /* glsl */`
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform sampler2D tHistory;
        // (points relatifs à la caméra courante : p = monde - position de la caméra)
        uniform mat4 uInverseViewProjection;    // image courante, caméra décalée : écran -> p
        uniform mat4 uPreviousViewProjection;   // image précédente, sans décalage : p -> écran
        uniform mat4 uViewProjection;           // image courante, sans décalage : p -> écran
        uniform mat4 uAnchorDelta;              // point lié à l'avion : p courant -> p à l'image précédente
        ${AO_APPLY_GLSL}
        uniform vec2 uTexel;
        uniform float uBlend;                   // part de l'image courante (1 : sans historique)
        varying vec2 vUv;
        bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
        vec3 toYCoCg(vec3 c) { return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b); }
        vec3 toRGB(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }
        // Espace compressé (Karis) : un pixel très lumineux ne pèse pas plus qu'un pixel blanc
        vec3 compress(vec3 c) { return c / (1.0 + max(max(c.r, c.g), c.b)); }
        vec3 expand(vec3 c) { return c / max(1.0 - max(max(c.r, c.g), c.b), 1e-3); }
        vec3 linearColor(vec2 uv) {
            vec3 c = texture2D(tColor, uv).rgb;
            if (badFloat(c.r) || badFloat(c.g) || badFloat(c.b)) c = vec3(0.0);
            return clamp(c, 0.0, 64.0);
        }
        // (occlusion du pixel central appliquée au voisinage aussi : elle varie lentement, et la boîte reste ainsi dans
        // le même espace que l'image courante)
        vec3 readColor(vec2 uv, float ao) {
            return toYCoCg(compress(linearColor(uv) * ao));
        }
        // Historique en Catmull-Rom, 5 lectures bilinéaires (coins négligés)
        vec3 readHistory(vec2 uv) {
            vec2 size = 1.0 / uTexel;
            vec2 p = uv * size, c1 = floor(p - 0.5) + 0.5, f = p - c1;
            vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
            vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
            vec2 w12 = w1 + w2, t12 = (c1 + w2 / w12) * uTexel, t0 = (c1 - 1.0) * uTexel, t3 = (c1 + 2.0) * uTexel;
            vec4 s = vec4(texture2D(tHistory, vec2(t12.x, t0.y)).rgb, 1.0) * (w12.x * w0.y)
                + vec4(texture2D(tHistory, vec2(t0.x, t12.y)).rgb, 1.0) * (w0.x * w12.y)
                + vec4(texture2D(tHistory, t12).rgb, 1.0) * (w12.x * w12.y)
                + vec4(texture2D(tHistory, vec2(t3.x, t12.y)).rgb, 1.0) * (w3.x * w12.y)
                + vec4(texture2D(tHistory, vec2(t12.x, t3.y)).rgb, 1.0) * (w12.x * w3.y);
            vec3 h = max(s.rgb / max(s.a, 1e-4), 0.0);
            if (badFloat(h.r) || badFloat(h.g) || badFloat(h.b)) h = vec3(0.0);
            return toYCoCg(compress(min(h, 64.0)));
        }
        vec2 project(mat4 m, vec3 p, out bool ok) {
            vec4 c = m * vec4(p, 1.0);
            ok = c.w > 0.0;
            return c.xy / c.w * 0.5 + 0.5;
        }
        bool inside(vec2 uv) { return uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0; }
        void main() {
            // Voisinage 3 × 3 de l'image courante : moyenne et écart type (YCoCg, compressé)
            vec3 linear = linearColor(vUv);
            // Part du pixel que les nuages volumiques laissent à ce lissage (alpha de l'image : transmittance posée par
            // leur composition, remontée par les transparents dessinés devant eux ; 1 sans nuages volumiques)
            float seen = uCloudsT > 0.0 ? clamp(texture2D(tColor, vUv).a, 0.0, 1.0) : 1.0;
            float ao = uAO > 0.0 ? aoFactor(linear, vUv) : 1.0;
            vec3 current = toYCoCg(compress(linear * ao));
            vec3 m1 = current, m2 = current * current;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                if (x == 0 && y == 0) continue;
                vec3 s = readColor(vUv + vec2(float(x), float(y)) * uTexel, ao);
                m1 += s;
                m2 += s * s;
            }
            m1 /= 9.0;
            vec3 sigma = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
            vec3 lo = m1 - 1.25 * sigma, hi = m1 + 1.25 * sigma;
            // (netteté : luminance de l'image courante écartée de la moyenne du voisinage, voir SHARPEN ; seulement avec un
            // historique, sinon l'image d'après un saut de caméra serait trop dure ; pas sur les nuages volumiques : rien
            // ne les adoucit ici, la netteté n'y renforcerait que leur grain)
            if (uBlend < 1.0) current.x = max(current.x + ${SHARPEN.toFixed(2)} * seen * (current.x - m1.x), 0.0);
            vec3 result = current;
            if (uBlend < 1.0) {
                float z = texture2D(tDepth, vUv).r;
                vec4 w = uInverseViewProjection * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
                vec3 world = w.xyz / w.w;   // (relatif à la caméra)
                bool okNow, okA, okB;
                vec2 now = project(uViewProjection, world, okNow);
                // Décor immobile ; point lié à l'avion (plus le décalage propre à cette image : vUv - now)
                vec2 prevA = project(uPreviousViewProjection, world, okA) + (vUv - now);
                vec2 prevB = project(uPreviousViewProjection, (uAnchorDelta * vec4(world, 1.0)).xyz, okB) + (vUv - now);
                okA = okA && inside(prevA);
                okB = okB && inside(prevB);
                if (okA || okB) {
                    vec3 hA = okA ? readHistory(prevA) : vec3(1e4);
                    vec3 hB = okB ? readHistory(prevB) : vec3(1e4);
                    bool useB = dot(hB - current, hB - current) < dot(hA - current, hA - current);
                    vec3 history = useB ? hB : hA;
                    vec2 prev = useB ? prevB : prevA;
                    // Ramené dans la boîte du voisinage, vers sa moyenne (pas aux coins de la boîte : moins de teinte)
                    vec3 d = history - m1, e = max(hi - m1, 1e-5);
                    vec3 r = abs(d / e);
                    float k = max(max(r.x, r.y), r.z);
                    if (k > 1.0) history = m1 + d / k;
                    // Image qui bouge vite (en pixels) : historique moins gardé, moins de flou de mouvement
                    float speed = length((vUv - prev) / uTexel);
                    float blend = clamp(uBlend + speed * 0.01, uBlend, 0.35);
                    // (nuages volumiques : image courante, déjà accumulée par leur propre historique)
                    result = mix(history, current, mix(1.0, blend, seen));
                }
            }
            vec3 rgb = expand(toRGB(result));
            if (badFloat(rgb.r) || badFloat(rgb.g) || badFloat(rgb.b)) rgb = vec3(0.0);
            gl_FragColor = vec4(clamp(rgb, 0.0, 64.0), 1.0);
        }`,
};

export class TemporalAAPass extends Pass {
    constructor(camera, { halfFloat = true } = {}) {
        super();
        this.camera = camera;
        this.needsSwap = false;
        this.enabled = false;
        this.depthTexture = null;
        this.anchor = null;               // Object3D qui porte la caméra et la cabine (avion piloté)
        this.composer = null;             // (Graphics) : la suite des passes lit le résultat
        const options = { type: halfFloat ? HalfFloatType : UnsignedByteType, format: RGBAFormat, depthBuffer: false,
            minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping };
        this.targets = [0, 1].map(() => new WebGLRenderTarget(1, 1, options));
        this._index = 0;
        this._valid = false;
        this._frame = 0;
        this._size = new Vector2(1, 1);
        this._jitter = { x: 0, y: 0 };
        this._saved = { e8: 0, e9: 0, e12: 0, e13: 0 };
        this._viewProjection = new Matrix4();
        this._previous = new Matrix4();
        this._jitteredViewProjection = new Matrix4();
        this._anchorNow = new Matrix4();
        this._anchorPrevious = new Matrix4();
        this._cameraPosition = new Vector3();
        this._cameraDirection = new Vector3();
        this._previousPosition = new Vector3();
        this._previousDirection = new Vector3(0, 0, -1);
        this.quad = new FullScreenQuad(new ShaderMaterial({
            ...TAA_SHADER,
            uniforms: {
                tColor: { value: null }, tDepth: { value: null }, tHistory: { value: null },
                uInverseViewProjection: { value: new Matrix4() }, uPreviousViewProjection: { value: new Matrix4() },
                uViewProjection: { value: new Matrix4() }, uAnchorDelta: { value: new Matrix4() },
                uTexel: { value: new Vector2(1, 1) }, uBlend: { value: 1 },
                tAO: { value: null }, uAO: { value: 0 }, uAOTexel: { value: new Vector2(1, 1) }, tCloudsT: { value: null }, uCloudsT: { value: 0 },
            },
            depthTest: false, depthWrite: false,
        }));
        const u = this.quad.material.uniforms;
        this._matrices = { inverse: u.uInverseViewProjection.value, now: u.uViewProjection.value, previous: u.uPreviousViewProjection.value, anchor: u.uAnchorDelta.value };
    }

    // Cible lue par la suite des passes (dernier résultat)
    get texture() {
        return this.targets[this._index].texture;
    }

    setSize(width, height) {
        this._size.set(Math.max(1, width), Math.max(1, height));
        for (const t of this.targets) t.setSize(this._size.x, this._size.y);
        this.quad.material.uniforms.uTexel.value.set(1 / this._size.x, 1 / this._size.y);
        this._valid = false;
    }

    reset() {
        this._valid = false;
    }

    // Avant le dessin de la scène : caméra décalée d'une fraction de pixel (rendue par restoreCamera après le composer)
    jitterCamera() {
        if (!this.enabled) return;
        const camera = this.camera, e = camera.projectionMatrix.elements, s = this._saved;
        this._frame = (this._frame + 1) % 1024;
        jitterOffset(this._frame, this._jitter);
        s.e8 = e[8]; s.e9 = e[9]; s.e12 = e[12]; s.e13 = e[13];
        // (matrices sans décalage gardées pour la reprojection)
        camera.updateMatrixWorld();
        this._viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        jitterProjection(camera.projectionMatrix, this._jitter.x, this._jitter.y, this._size.x, this._size.y);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        this._jittered = true;
    }

    restoreCamera() {
        if (!this._jittered) return;
        const camera = this.camera, e = camera.projectionMatrix.elements, s = this._saved;
        e[8] = s.e8; e[9] = s.e9; e[12] = s.e12; e[13] = s.e13;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        this._jittered = false;
    }

    render(renderer, writeBuffer, readBuffer) {
        if (!this.depthTexture || !this._jittered) return;
        const camera = this.camera, u = this.quad.material.uniforms;
        camera.getWorldPosition(this._cameraPosition);
        camera.getWorldDirection(this._cameraDirection);
        if (this._valid && isCameraCut(this._previousPosition, this._cameraPosition, this._previousDirection, this._cameraDirection)) this._valid = false;
        if (this.anchor) this._anchorNow.copy(this.anchor.matrixWorld);
        else this._anchorNow.identity();
        // (relatif à la caméra courante, voir reprojectionMatrices)
        reprojectionMatrices({
            cameraPosition: this._cameraPosition,
            jitteredViewProjection: this._jitteredViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
            viewProjection: this._viewProjection, previousViewProjection: this._previous,
            anchor: this._anchorNow, previousAnchor: this._anchorPrevious,
        }, this._matrices);
        u.uBlend.value = this._valid ? 0.1 : 1;
        u.tColor.value = readBuffer.texture;
        u.tDepth.value = this.depthTexture;
        u.tHistory.value = this.targets[this._index].texture;
        this._index = 1 - this._index;
        renderer.setRenderTarget(this.targets[this._index]);
        this.quad.render(renderer);
        this._previous.copy(this._viewProjection);
        this._anchorPrevious.copy(this._anchorNow);
        this._previousPosition.copy(this._cameraPosition);
        this._previousDirection.copy(this._cameraDirection);
        this._valid = true;
        // (la suite lit le résultat lissé ; Graphics.render remet la cible de la scène en place après le composer)
        if (this.composer) this.composer.readBuffer = this.targets[this._index];
    }

    dispose() {
        for (const t of this.targets) t.dispose();
        this.quad.dispose();
    }
}
