// Éclairage (chantier « rendu réaliste », effet 2) : lumière du ciel sur les matériaux (IBL), exposition automatique et
// occlusion ambiante. Trois niveaux (réglage « Éclairage ») :
//  - coupé : lumière d'ambiance uniforme (HemisphereLight) et exposition fixe, comme avant ;
//  - léger : ciel en cubemap de 32 px filtrée par PMREM (lumière diffuse et reflets du ciel), exposition automatique ;
//  - complet : cubemap de 128 px, occlusion ambiante à demi-résolution, troisième cascade d'ombres (relief lointain, voir
//    Graphics.js) quand les ombres sont au moins « Moyennes ».
// Le ciel de l'IBL (SkyEnvironment) n'est recalculé que quand le soleil, la météo ou la couche nuageuse changent (jamais à
// chaque image) ; l'exposition s'adapte entièrement sur la carte graphique (pas de relecture vers le processeur, qui
// bloquerait l'image).
import {
    BackSide,
    ClampToEdgeWrapping,
    Color,
    CubeCamera,
    HalfFloatType,
    LinearFilter,
    Mesh,
    NearestFilter,
    PMREMGenerator,
    RGBAFormat,
    RGFormat,
    Scene,
    ShaderMaterial,
    SphereGeometry,
    UnsignedByteType,
    Vector2,
    Vector3,
    WebGLCubeRenderTarget,
    WebGLRenderTarget
} from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATMO_UNIFORMS, ATMO_GLSL, atmoSun, atmoSkyScale } from './AtmosphereRenderer.js';
const _sun = new Vector3();

export const LIGHTING_LEVELS = { coupe: 0, leger: 1, complet: 2 };
const ENV_SIZE = { leger: 32, complet: 128 };

// Ciel de l'IBL : table du ciel de l'atmosphère physique au-dessus de l'horizon (sans le disque du soleil : la lumière
// directe vient déjà du soleil de la scène), dégradé de la météo sinon ; au-dessous, sol éclairé (lumière renvoyée)
const ENV_SHADER = {
    uniforms: {
        uPhysical: { value: 0 },
        uTop: { value: new Color() },
        uHorizon: { value: new Color() },
        uGround: { value: new Color() },
    },
    vertexShader: /* glsl */`
        varying vec3 vDirection;
        void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
    fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        uniform float uPhysical;
        uniform vec3 uTop;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vDirection;
        vec2 skyUV(vec3 dir, vec3 sun) {
            float elev = asin(clamp(dir.y, -1.0, 1.0));
            vec2 h = dir.xz, s = sun.xz;
            float lh = length(h), ls = length(s);
            float c = (lh > 1e-4 && ls > 1e-4) ? dot(h / lh, s / ls) : 1.0;
            return vec2(acos(clamp(c, -1.0, 1.0)) / 3.14159265, 0.5 + 0.5 * sign(elev) * sqrt(abs(elev) / 1.5707963));
        }
        void main() {
            vec3 dir = normalize(vDirection);
            vec3 up = dir.y < 0.0105 ? normalize(vec3(dir.x, 0.0105 * length(dir.xz), dir.z)) : dir;
            vec3 sky = uPhysical > 0.5
                ? atmoSkyTexel(skyUV(up, uAtmoSun)) * uAtmoHaze.w
                : mix(uHorizon, uTop, sqrt(clamp(dir.y, 0.0, 1.0)));
            vec3 horizon = uPhysical > 0.5 ? atmoSkyTexel(skyUV(normalize(vec3(dir.x, 0.0105, dir.z)), uAtmoSun)) * uAtmoHaze.w : uHorizon;
            vec3 color = dir.y >= 0.0 ? sky : mix(horizon, uGround, smoothstep(0.0, 0.12, -dir.y));
            gl_FragColor = vec4(color, 1.0);
        }`,
};

export class SkyEnvironment {
    // lean (US-184, iPhone : Graphics leanTargets) : cube sans tampon de profondeur (le ciel seul y est dessiné, sans test ni
    // écriture de profondeur : 0,4 Mo à 128) et tampon ping-pong du PMREM (384 × 512 en demi-flottants à 128 : 1,5 Mo) rendu à
    // la carte graphique après chaque calcul ; three.js le recrée au calcul suivant (palier d'altitude, soleil ou météo
    // changés : jamais à chaque image). Image inchangée
    constructor(renderer, { halfFloat = true, lean = false } = {}) {
        this.renderer = renderer;
        this.halfFloat = halfFloat;
        this.lean = lean;
        this.level = 'coupe';
        this.scene = new Scene();
        this.material = new ShaderMaterial({
            ...ENV_SHADER,
            uniforms: { ...ENV_SHADER.uniforms, uAtmoSky: ATMO_UNIFORMS.uAtmoSky, uAtmo: ATMO_UNIFORMS.uAtmo,
                uTop: { value: new Color() }, uHorizon: { value: new Color() }, uGround: { value: new Color() }, uPhysical: { value: 0 } },
            side: BackSide, depthWrite: false, depthTest: false,
        });
        this.scene.add(new Mesh(new SphereGeometry(10, 32, 16), this.material));
        this.pmrem = new PMREMGenerator(renderer);
        this.cube = null;
        this.camera = null;
        this.target = null;      // cubemap filtrée (PMREM) : scene.environment
        this._key = '';
        this._dirty = true;
    }

    // keepSize (baisse de la qualité automatique en vol, Graphics.setLightingLevel, US-134) : entre léger et complet, cubemap
    // gardée à son côté du moment. Le côté fixe la hauteur de la carte PMREM (scene.environment), qui entre dans la clé du
    // programme de chaque matière standard (three.js : envMapCubeUVHeight) : le changer en vol recompilait toutes les
    // matières à l'écran à l'image suivante (rapport v767, iPad : 13,2 s)
    setLevel(level, { keepSize = false } = {}) {
        if (!(level in LIGHTING_LEVELS)) level = 'coupe';
        if (level === this.level) return;
        if (keepSize && this.cube && level !== 'coupe') {
            this.level = level;
            return;
        }
        this.level = level;
        this.cube?.dispose();
        this.target?.dispose();
        this.cube = this.target = null;
        if (level === 'coupe') return;
        this.cube = new WebGLCubeRenderTarget(ENV_SIZE[level], { type: this.halfFloat ? HalfFloatType : UnsignedByteType, generateMipmaps: false, depthBuffer: !this.lean });
        this.camera = new CubeCamera(0.1, 100, this.cube);
        this._dirty = true;
    }

    // Ciel à mettre dans l'IBL : physical (table de l'atmosphère) ou dégradé top / horizon ; ground : lumière renvoyée
    // par le sol (unités de la scène). Recalcul seulement si quelque chose a changé de plus de 2 %
    // altitude : de la caméra (m) ; la table du ciel lue par l'IBL en dépend (ciel plus sombre et plus bleu en altitude).
    // Avant le 01/12/2026, absente de la clé : IBL figée à l'altitude du dernier changement de météo (calculée à 12 km,
    // gardée jusqu'au sol). Par paliers : 4 par doublement de la hauteur au-dessus de 300 m
    set({ physical, top, horizon, ground, altitude = 0 }) {
        const u = this.material.uniforms;
        u.uPhysical.value = physical ? 1 : 0;
        u.uTop.value.copy(top);
        u.uHorizon.value.copy(horizon);
        u.uGround.value.copy(ground);
        const q = (c) => [c.r, c.g, c.b].map((x) => Math.round(Math.log2(Math.max(1e-4, x)) * 35)).join(',');
        const sun = atmoSun(_sun), w = atmoSkyScale();
        const band = physical ? Math.round(Math.log2(1 + Math.max(0, altitude) / 300) * 4) : 0;
        const key = [physical, q(top), q(horizon), q(ground), sun.toArray().map((x) => x.toFixed(3)).join(','), w.toFixed(3), band].join('|');
        if (key !== this._key) {
            this._key = key;
            this._dirty = true;
        }
    }

    invalidate() {
        this._dirty = true;
    }

    // Rend la texture d'environnement (null au niveau coupé) ; recalculée si besoin
    update() {
        if (this.level === 'coupe') return null;
        if (this._dirty) {
            this._dirty = false;
            const renderer = this.renderer, previous = renderer.getRenderTarget();
            this.camera.update(renderer, this.scene);
            this.target = this.pmrem.fromCubemap(this.cube.texture, this.target);
            // (three.js 0.174 : PMREMGenerator._pingPongRenderTarget, gardé entre deux calculs ; même objet réutilisé ensuite)
            if (this.lean) this.pmrem._pingPongRenderTarget?.dispose();
            renderer.setRenderTarget(previous);
        }
        return this.target.texture;
    }
}

// --- Exposition automatique : luminance moyenne (logarithmique) de l'image, adaptée en douceur, sur la carte graphique.
// 1. 64 × 64 : log de la luminance (4 lectures par texel) ; 2. 1 × 1 : moyenne de 16 × 16 points de la précédente, et
// adaptation vers elle (oeil : ~1 s) ; la passe finale lit ce texel (voir Graphics.FinalPass)
const LUM_SIZE = 64;
const LUMINANCE_SHADER = {
    uniforms: { tDiffuse: { value: null }, uTexel: { value: new Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        varying vec2 vUv;
        bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
        // Point NaN ou infini (06/12/2026) : écarté de la moyenne (poids nul), au lieu d'y compter pour une luminance
        // inventée ; un point aberrant ne fausse plus la luminosité moyenne. Rend (log de la luminance, 1) ou (0, 0)
        vec2 lum(vec2 uv) {
            vec3 c = texture2D(tDiffuse, uv).rgb;
            float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
            if (badFloat(c.r) || badFloat(c.g) || badFloat(c.b) || badFloat(l)) return vec2(0.0);
            return vec2(log(clamp(l, 1e-4, 64.0)), 1.0);
        }
        void main() {
            // (bords de l'écran moins comptés : l'oeil regarde le centre)
            vec2 d = uTexel * 0.25;
            vec2 s = lum(vUv + vec2(-d.x, -d.y)) + lum(vUv + vec2(d.x, -d.y)) + lum(vUv + vec2(-d.x, d.y)) + lum(vUv + d);
            float l = s.y > 0.0 ? s.x / s.y : 0.0;
            float w = (1.0 - 0.6 * smoothstep(0.25, 0.7, length(vUv - 0.5))) * s.y * 0.25;
            gl_FragColor = vec4(l * w, w, 0.0, 1.0);
        }`,
};
const ADAPT_SHADER = {
    uniforms: { tLum: { value: null }, tPrevious: { value: null }, uAlpha: { value: 1 }, uMaxStep: { value: 100 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
        uniform sampler2D tLum;
        uniform sampler2D tPrevious;
        uniform float uAlpha;
        uniform float uMaxStep;
        bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
        void main() {
            float sum = 0.0, weight = 0.0;
            for (int y = 0; y < 16; y++) {
                for (int x = 0; x < 16; x++) {
                    vec2 s = texture2D(tLum, (vec2(float(x), float(y)) + 0.5) / 16.0).rg;
                    if (badFloat(s.r) || badFloat(s.g)) continue;   // (texel aberrant : écarté)
                    sum += s.r;
                    weight += s.g;
                }
            }
            float current = weight > 1e-3 ? sum / weight : log(0.15);
            float previous = texture2D(tPrevious, vec2(0.5)).r;
            if (badFloat(current)) current = log(0.15);
            if (badFloat(previous)) previous = current;
            // Lissée (exponentielle) et bornée en vitesse : jamais plus de uMaxStep (log) d'une image à l'autre
            float adapted = previous + clamp((current - previous) * uAlpha, -uMaxStep, uMaxStep);
            gl_FragColor = vec4(adapted, 0.0, 0.0, 1.0);
        }`,
};

export class AutoExposurePass extends Pass {
    constructor() {
        super();
        this.needsSwap = false;
        this.enabled = false;
        const options = { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping };
        this.lum = new WebGLRenderTarget(LUM_SIZE, LUM_SIZE, options);
        this.adapted = [0, 1].map(() => new WebGLRenderTarget(1, 1, { ...options, minFilter: NearestFilter, magFilter: NearestFilter }));
        this.lumQuad = new FullScreenQuad(new ShaderMaterial({ ...LUMINANCE_SHADER, uniforms: { tDiffuse: { value: null }, uTexel: { value: new Vector2(1 / LUM_SIZE, 1 / LUM_SIZE) } }, depthTest: false, depthWrite: false }));
        this.adaptQuad = new FullScreenQuad(new ShaderMaterial({ ...ADAPT_SHADER, uniforms: { tLum: { value: this.lum.texture }, tPrevious: { value: null }, uAlpha: { value: 1 }, uMaxStep: { value: 100 } }, depthTest: false, depthWrite: false }));
        this._index = 0;
        this._last = 0;
        this._fresh = true;
    }

    // Texel de la luminance adaptée (log), lu par la passe finale
    get texture() {
        return this.adapted[this._index].texture;
    }

    // Repartir de la luminance de l'image (changement de vue, de météo) : pas de lente adaptation depuis l'ancienne
    reset() {
        this._fresh = true;
    }

    render(renderer, writeBuffer, readBuffer) {
        const now = performance.now();
        const dt = Math.min(0.25, (now - this._last) / 1000);
        this._last = now;
        this.lumQuad.material.uniforms.tDiffuse.value = readBuffer.texture;
        renderer.setRenderTarget(this.lum);
        this.lumQuad.render(renderer);
        const previous = this.adapted[this._index];
        this._index = 1 - this._index;
        const u = this.adaptQuad.material.uniforms;
        u.tPrevious.value = previous.texture;
        // Adaptation : constante de temps 1,2 s, au plus 0,6 (log) par seconde : ~1 % d'une image à l'autre à 60 i/s
        u.uAlpha.value = this._fresh ? 1 : 1 - Math.exp(-dt / 1.2);
        u.uMaxStep.value = this._fresh ? 100 : 0.6 * Math.max(dt, 1 / 240);
        this._fresh = false;
        renderer.setRenderTarget(this.adapted[this._index]);
        this.adaptQuad.render(renderer);
    }

    dispose() {
        this.lum.dispose();
        for (const t of this.adapted) t.dispose();
        this.lumQuad.dispose();
        this.adaptQuad.dispose();
    }
}

// --- Occlusion ambiante à demi-résolution : profondeur de la scène -> points de vue, normale par dérivées, 8 échantillons
// en spirale dans un rayon de 1,5 m (ramené à l'écran), effacée au-delà de 400 m (échantillons sautés au-delà de 401 m) ;
// lue par la passe finale avec un flou qui respecte les bords (profondeur)
const AO_SHADER = {
    uniforms: { tDepth: { value: null }, uProjection: { value: null }, uInverseProjection: { value: null }, uResolution: { value: new Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
        uniform sampler2D tDepth;
        uniform mat4 uProjection;
        uniform mat4 uInverseProjection;
        uniform vec2 uResolution;
        varying vec2 vUv;
        vec3 viewPos(vec2 uv) {
            float z = texture2D(tDepth, uv).r * 2.0 - 1.0;
            vec4 p = uInverseProjection * vec4(uv * 2.0 - 1.0, z, 1.0);
            return p.xyz / p.w;
        }
        void main() {
            float depth = texture2D(tDepth, vUv).r;
            if (depth >= 0.99999) { gl_FragColor = vec4(1.0); return; }
            vec3 p = viewPos(vUv);
            // (g : distance linéaire sur 400 m, portée de l'occlusion, pour le flou qui respecte les bords (FinalPass de
            // Graphics.js) ; avant le 01/12/2026, la profondeur non linéaire du tampon sur 8 bits : flou inopérant
            // au-delà de ~25 m)
            float lin = clamp(-p.z / 400.0, 0.0, 1.0);
            vec3 n = cross(dFdx(p), dFdy(p));
            float ln = length(n);
            if (!(ln > 1e-12)) { gl_FragColor = vec4(1.0, lin, 0.0, 1.0); return; }
            n /= ln;
            float dist = -p.z;
            // (au-delà de la portée, occlusion effacée : le chemin complet écrirait exactement ao = 1 et lin = 1 ; sortie
            // après les dérivées, sans les 8 échantillons, 11/12/2026. Seuil à 401 m et non 400 : t de smoothstep et
            // dist / 400 y dépassent 1 bien au-delà de l'erreur d'arrondi d'une division (2,5 ULP), donc valent 1 après
            // le clamp sur toute carte graphique ; à 400 m pile, une division arrondie par défaut donnerait 1 - 2^-24.
            // Démontré dans tests/ao-meme-image.test.js)
            if (dist >= 401.0) { gl_FragColor = vec4(1.0, lin, 0.0, 1.0); return; }
            float radius = 1.5;
            // rayon à l'écran (en uv), borné
            float screenR = clamp(radius * uProjection[1][1] / dist * 0.5, 2.0 / uResolution.y, 0.08);
            float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            float occ = 0.0;
            for (int i = 0; i < 8; i++) {
                float t = (float(i) + noise) / 8.0;
                float a = t * 15.0 + noise * 6.2832;
                vec2 uv = vUv + vec2(cos(a), sin(a)) * screenR * t * vec2(uResolution.y / uResolution.x, 1.0);
                vec3 s = viewPos(uv) - p;
                float l = length(s);
                float range = 1.0 - smoothstep(radius, radius * 2.0, l);
                occ += max(0.0, dot(n, s / max(l, 1e-3)) - 0.15) * range;
            }
            float ao = 1.0 - occ / 8.0 * 1.6;
            ao = mix(1.0, clamp(ao, 0.0, 1.0), 1.0 - smoothstep(250.0, 400.0, dist));
            gl_FragColor = vec4(ao, lin, 0.0, 1.0);
        }`,
};

// Application de l'occlusion ambiante à une couleur (passe finale ; avec le lissage temporel, passe TAA : appliquée
// avant le mélange avec l'historique, sinon calculée sur l'image décalée et posée sur l'image lissée, elle scintillait)
// Demi-résolution : 5 lectures pondérées par l'écart de profondeur (bords nets). Uniformes : tAO, uAO (force), uAOTexel,
// tCloudsT / uCloudsT (nuages volumiques de l'image : seulement sur ce qu'ils laissent voir)
export const AO_APPLY_GLSL = /* glsl */`
    uniform sampler2D tAO;
    uniform float uAO;
    uniform vec2 uAOTexel;
    uniform sampler2D tCloudsT;
    uniform float uCloudsT;
    float aoFactor(vec3 color, vec2 uv) {
        vec2 c = texture2D( tAO, uv ).rg;
        float sum = c.r, weight = 1.0;
        vec2 offsets[4];
        offsets[0] = vec2(uAOTexel.x, 0.0); offsets[1] = vec2(-uAOTexel.x, 0.0);
        offsets[2] = vec2(0.0, uAOTexel.y); offsets[3] = vec2(0.0, -uAOTexel.y);
        for (int i = 0; i < 4; i++) {
            vec2 s = texture2D( tAO, uv + offsets[i] * 1.5 ).rg;
            // (écart relatif de distance : 5 % -> poids moitié)
            float w = 1.0 / (1.0 + abs(s.g - c.g) / max(c.g, 0.002) * 20.0);
            sum += s.r * w;
            weight += w;
        }
        float ao = sum / weight;
        // (pixels très lumineux, au soleil : moins d'occlusion, elle n'assombrit que la lumière ambiante)
        float bright = smoothstep(0.35, 1.2, dot(color, vec3(0.2126, 0.7152, 0.0722)));
        // (seulement sur ce que les nuages volumiques laissent voir : l'occlusion du décor caché derrière un
        // nuage ne doit pas assombrir le nuage ; avant le 30/11/2026, arêtes et creux y dessinaient des taches)
        float seen = uCloudsT > 0.0 ? clamp(texture2D( tCloudsT, uv ).a, 0.0, 1.0) : 1.0;
        return mix(1.0, ao, uAO * (1.0 - 0.6 * bright) * seen);
    }`;

export class AOPass extends Pass {
    // halfFloat : cible en demi-flottants (distance du flou assez fine), sinon 8 bits. extensions (renderer.extensions) :
    // en deux canaux (RG16F) quand EXT_color_buffer_float la rend dessinable, la moitié de la mémoire et des lectures
    // (seuls r et g sont lus, par aoFactor : mêmes valeurs, 11/12/2026) ; avec la seule EXT_color_buffer_half_float,
    // RG16F dessinable n'est pas garanti en WebGL 2 : RGBA comme avant
    constructor(camera, { halfFloat = false, extensions = null } = {}) {
        super();
        this.camera = camera;
        this.needsSwap = false;
        this.enabled = false;
        this.depthTexture = null;   // profondeur de la scène (Graphics : cible du rendu)
        const twoChannels = halfFloat && extensions?.has('EXT_color_buffer_float') === true;
        this.target = new WebGLRenderTarget(1, 1, { type: halfFloat ? HalfFloatType : UnsignedByteType, format: twoChannels ? RGFormat : RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
        this.quad = new FullScreenQuad(new ShaderMaterial({
            ...AO_SHADER,
            uniforms: { tDepth: { value: null }, uProjection: { value: camera.projectionMatrix }, uInverseProjection: { value: camera.projectionMatrixInverse }, uResolution: { value: new Vector2(1, 1) } },
            depthTest: false, depthWrite: false,
        }));
    }

    get texture() {
        return this.target.texture;
    }

    setSize(width, height) {
        const w = Math.max(1, Math.ceil(width / 2)), h = Math.max(1, Math.ceil(height / 2));
        this.target.setSize(w, h);
        this.quad.material.uniforms.uResolution.value.set(w, h);
    }

    render(renderer) {
        if (!this.depthTexture) return;
        this.quad.material.uniforms.tDepth.value = this.depthTexture;
        renderer.setRenderTarget(this.target);
        this.quad.render(renderer);
    }

    dispose() {
        this.target.dispose();
        this.quad.dispose();
    }
}

