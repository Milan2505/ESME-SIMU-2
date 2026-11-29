// Nuages volumiques (chantier « rendu réaliste », effet 3, niveau complet) : marche de rayons dans la carte des nuages
// (CloudMap.js : la forme des nuages du jeu) érodée par un bruit 3D, à demi-résolution (un pixel calculé sur quatre),
// décalée d'une image à l'autre et mélangée à l'image précédente reprojetée (reprojection temporelle : le bruit de la
// marche s'efface, le coût reste celui d'un quart des pixels). Lumière : soleil (transmittance de l'air, ombre propre par
// 5 pas vers lui, effet « poudre » des bords), ciel en dessus et en dessous, perspective aérienne de l'atmosphère.
// Composition sur l'image de la scène : couleur des nuages + scène × transmittance (fusion du matériel).
import {
    ClampToEdgeWrapping,
    CustomBlending,
    Data3DTexture,
    DataTexture,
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
    WebGLRenderTarget
} from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ATMO_UNIFORMS, ATMO_GLSL } from './AtmosphereRenderer.js';
import { ALT_MIN, ALT_RANGE, HALF_RANGE } from './CloudMap.js';

const NOISE_SIZE = 32;
const STEPS = 72;          // pas de la marche au plus (gigue d'une image à l'autre : plus fin après accumulation)
const MAX_DISTANCE = 9000; // m : au-delà, nuages fondus dans la brume (limite de vue)

// Bruit de valeur 3D périodique (NOISE_SIZE³, 3 octaves) : érosion des bords des nuages
function valueNoise3D(n) {
    const lattice = new Float32Array(n * n * n);
    let s = 1234567;
    for (let i = 0; i < lattice.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; lattice[i] = s / 4294967296; }
    const at = (x, y, z) => lattice[((z % n) * n + (y % n)) * n + (x % n)];
    const smooth = (t) => t * t * (3 - 2 * t);
    const sample = (x, y, z, f) => {
        const X = x * f / n, Y = y * f / n, Z = z * f / n;
        const x0 = Math.floor(X), y0 = Math.floor(Y), z0 = Math.floor(Z);
        const fx = smooth(X - x0), fy = smooth(Y - y0), fz = smooth(Z - z0);
        const wrap = (v) => ((v % f) + f) % f * (n / f);
        const c = (dx, dy, dz) => at(wrap(x0 + dx), wrap(y0 + dy), wrap(z0 + dz));
        const lerp = (a, b, t) => a + (b - a) * t;
        return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), fx), lerp(c(0, 1, 0), c(1, 1, 0), fx), fy),
            lerp(lerp(c(0, 0, 1), c(1, 0, 1), fx), lerp(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
    };
    // Bruit de Worley périodique (distance au point le plus proche, cellules de cells³), inversé : bourgeons arrondis
    const worley = (cells) => {
        const pts = new Float32Array(cells * cells * cells * 3);
        for (let i = 0; i < pts.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; pts[i] = s / 4294967296; }
        const size = n / cells;
        return (x, y, z) => {
            const cx = Math.floor(x / size), cy = Math.floor(y / size), cz = Math.floor(z / size);
            let best = 9;
            for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const ix = cx + dx, iy = cy + dy, iz = cz + dz;
                const k = ((((iz % cells) + cells) % cells) * cells * cells + (((iy % cells) + cells) % cells) * cells + (((ix % cells) + cells) % cells)) * 3;
                const px = (ix + pts[k]) * size, py = (iy + pts[k + 1]) * size, pz = (iz + pts[k + 2]) * size;
                best = Math.min(best, ((x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2) / (size * size));
            }
            return 1 - Math.min(1, Math.sqrt(best));
        };
    };
    const w1 = worley(4), w2 = worley(8), w3 = worley(16);
    const data = new Uint8Array(n * n * n);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const value = sample(x, y, z, 4) * 0.6 + sample(x, y, z, 8) * 0.4;
        const cells = w1(x, y, z) * 0.625 + w2(x, y, z) * 0.25 + w3(x, y, z) * 0.125;
        // Perlin-Worley (Schneider, « Horizon Zero Dawn ») : le bruit de valeur remonté par les bourgeons de Worley
        const v = Math.min(1, Math.max(0, cells * 0.75 + value * 0.45 - 0.2));
        data[(z * n + y) * n + x] = Math.round(v * 255);
    }
    return data;
}

const MARCH_SHADER = {
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
        precision highp sampler3D;
        uniform sampler2D tDepth;
        uniform sampler2D tMap;
        uniform sampler3D tNoise;
        uniform sampler2D tHistory;
        uniform mat4 uInverseViewProjection;
        uniform mat4 uPreviousViewProjection;
        uniform vec3 uCamera;
        uniform vec4 uMap;          // rayon du pavage, altitude basse et haute de la tranche, opacité générale
        uniform vec3 uSunColor;     // lumière du soleil reçue (unités de la scène)
        uniform vec3 uSkyTop;       // lumière du ciel au-dessus et en dessous des nuages
        uniform vec3 uSkyBottom;
        uniform vec4 uFrame;        // gigue (0..1), mélange à l'historique, historique valable (0/1), extinction (1/m)
        uniform vec2 uResolution;
        uniform float uHasDepth;
        varying vec2 vUv;
        ${ATMO_GLSL}
        bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
        vec2 skyUVc(vec3 dir, vec3 sun) {
            float elev = asin(clamp(dir.y, -1.0, 1.0));
            vec2 h = dir.xz, s = sun.xz;
            float lh = length(h), ls = length(s);
            float c = (lh > 1e-4 && ls > 1e-4) ? dot(h / lh, s / ls) : 1.0;
            return vec2(acos(clamp(c, -1.0, 1.0)) / 3.14159265, 0.5 + 0.5 * sign(elev) * sqrt(abs(elev) / 1.5707963));
        }
        float cloudDensity(vec3 p, float lod) {
            vec2 uv = (p.xz + uMap.x) / (2.0 * uMap.x);
            vec4 m = texture2D(tMap, uv);
            if (m.r <= 0.0) return 0.0;
            float center = ${ALT_MIN.toFixed(1)} + m.g * ${ALT_RANGE.toFixed(1)};
            float half_ = max(m.b * ${HALF_RANGE.toFixed(1)}, 1.0);
            float dy = (p.y - center) / half_;
            // Base plus plate que le sommet (cumulus) : aspect seulement, le jeu garde l'ellipsoïde
            dy *= dy < 0.0 ? 1.6 : 1.0;
            float shape = m.r - dy * dy;
            if (shape <= -0.15) return 0.0;
            // Érosion par le bruit de Perlin-Worley (deux échelles) : bourgeons au sommet, base plus nette
            float n = texture(tNoise, p / 300.0).r;
            if (lod < 0.5) n = n * 0.62 + texture(tNoise, p / 90.0 + 0.37).r * 0.26 + texture(tNoise, p / 31.0 + 0.71).r * 0.12;
            float erosion = mix(0.45, 0.95, clamp(dy * 0.5 + 0.5, 0.0, 1.0));
            float d = (shape + 0.15 - (1.0 - n) * erosion) / max(1.0 - erosion * 0.5, 0.2);
            return clamp(d * 5.0, 0.0, 1.0) * m.a * uMap.w;
        }
        void main() {
            // Rayon de la caméra pour ce pixel (gigue : un décalage par image)
            vec2 ndc = vUv * 2.0 - 1.0;
            vec4 far = uInverseViewProjection * vec4(ndc, 1.0, 1.0);
            vec3 dir = normalize(far.xyz / far.w - uCamera);
            // Fin du rayon : décor (profondeur de la scène)
            float sceneDist = 1e9;
            if (uHasDepth > 0.5) {
                float z = texture2D(tDepth, vUv).r;
                if (z < 0.99999) {
                    vec4 w = uInverseViewProjection * vec4(ndc, z * 2.0 - 1.0, 1.0);
                    sceneDist = length(w.xyz / w.w - uCamera);
                }
            }
            // Tranche des nuages
            float t0, t1;
            if (abs(dir.y) < 1e-4) { t0 = uCamera.y > uMap.y && uCamera.y < uMap.z ? 0.0 : 1e9; t1 = ${MAX_DISTANCE.toFixed(1)}; }
            else {
                float a = (uMap.y - uCamera.y) / dir.y, b = (uMap.z - uCamera.y) / dir.y;
                t0 = max(min(a, b), 0.0); t1 = max(a, b);
            }
            t1 = min(min(t1, sceneDist), ${MAX_DISTANCE.toFixed(1)});
            vec4 result = vec4(0.0, 0.0, 0.0, 1.0);
            float hit = -1.0;
            if (t1 > t0) {
                // Pas adaptatifs : grands dans le vide (30 à 150 m selon la longueur de la tranche traversée), petits dès
                // qu'on entre dans un nuage (10 m, puis 1 % de la distance), avec retour d'un grand pas à l'entrée
                float bigStep = clamp((t1 - t0) / 40.0, 30.0, 150.0);
                float t = t0 + bigStep * uFrame.x;
                bool inside = false;
                float mu = dot(dir, uAtmoSun);
                // Diffusion : deux lobes de Henyey-Greenstein (avant fort, arrière faible)
                float g1 = 0.75, g2 = -0.25;
                float phase = mix((1.0 - g2 * g2) / pow(1.0 + g2 * g2 - 2.0 * g2 * mu, 1.5), (1.0 - g1 * g1) / pow(1.0 + g1 * g1 - 2.0 * g1 * mu, 1.5), 0.7) / (4.0 * 3.14159265);
                vec3 light = vec3(0.0);
                float T = 1.0;
                int empty = 0;
                for (int i = 0; i < ${STEPS}; i++) {
                    if (t > t1 || T < 0.02) break;
                    vec3 p = uCamera + dir * t;
                    float lod = t > 2500.0 ? 1.0 : 0.0;
                    float d = cloudDensity(p, lod);
                    if (!inside && d > 0.002) {
                        // Entrée dans le nuage : recul d'un grand pas, puis petits pas
                        inside = true;
                        empty = 0;
                        t = max(t - bigStep, t0);
                        continue;
                    }
                    float dt = inside ? max(10.0, t * 0.01) : bigStep;
                    if (inside && d <= 0.002 && ++empty > 6) inside = false;
                    if (d > 0.002) {
                        empty = 0;
                        if (hit < 0.0) hit = t;
                        // Ombre propre : 6 pas vers le soleil (12 m à ~400 m)
                        float od = 0.0;
                        float ls = 12.0;
                        for (int k = 0; k < 6; k++) {
                            od += cloudDensity(p + uAtmoSun * ls * (float(k) + 0.5), 1.0) * ls;
                            ls *= 1.55;
                        }
                        float sigma = uFrame.w * d;
                        float sunT = exp(-uFrame.w * od) ;
                        float powder = 1.0 - exp(-uFrame.w * d * 60.0);
                        float hfrac = clamp((p.y - uMap.y) / (uMap.z - uMap.y), 0.0, 1.0);
                        vec3 ambient = mix(uSkyBottom, uSkyTop, hfrac);
                        // Soleil : diffusion simple (phase) et multiple approchée (part isotrope), atténuée par l'ombre propre ;
                        // ciel : lumière ambiante isotrope (albédo des gouttelettes : 1)
                        vec3 S = uSunColor * (sunT * (0.25 + 2.2 * phase) * mix(1.0, powder, 0.4) + 0.12 * exp(-uFrame.w * od * 0.25)) + ambient;
                        float stepT = exp(-sigma * dt);
                        light += T * S * (1.0 - stepT);
                        T *= stepT;
                    }
                    t += dt;
                }
                // Perspective aérienne jusqu'au nuage : brume et Rayleigh, couleur du ciel à l'horizon
                if (hit > 0.0) {
                    float haze = uAtmoHaze.x * hit * exp(-max(0.5 * (uCamera.y + uCamera.y + dir.y * hit), 0.0) / uAtmoHaze.y);
                    vec3 ray = uAtmoRayleigh * hit * exp(-max(uCamera.y + dir.y * hit * 0.5, 0.0) / 8000.0);
                    vec3 Tap = exp(-(ray + vec3(haze)));
                    vec3 flatDir = normalize(vec3(dir.x, max(dir.y * 0.5, 0.0105), dir.z));
                    vec3 sky = texture2D(uAtmoSky, skyUVc(flatDir, uAtmoSun)).rgb * uAtmoHaze.w;
                    vec3 fogC = mix(sky, fogColor, uAtmoHaze.z);
                    light = light * Tap + (1.0 - T) * (1.0 - Tap) * fogC;
                    // fondu à la limite de vue
                    float edge = smoothstep(${(MAX_DISTANCE * 0.7).toFixed(1)}, ${MAX_DISTANCE.toFixed(1)}, hit);
                    light *= 1.0 - edge;
                    T = mix(T, 1.0, edge);
                }
                result = vec4(light, T);
            }
            // Reprojection temporelle : point touché (ou fond de la tranche) dans l'image précédente
            if (uFrame.z > 0.5) {
                float d = hit > 0.0 ? hit : min(t1, ${MAX_DISTANCE.toFixed(1)});
                vec4 prev = uPreviousViewProjection * vec4(uCamera + dir * d, 1.0);
                vec2 puv = prev.xy / prev.w * 0.5 + 0.5;
                if (prev.w > 0.0 && puv.x > 0.0 && puv.y > 0.0 && puv.x < 1.0 && puv.y < 1.0) {
                    vec4 history = texture2D(tHistory, puv);
                    if (!(badFloat(history.r) || badFloat(history.a))) result = mix(history, result, uFrame.y);
                }
            }
            gl_FragColor = result;
        }`,
};

const COMPOSITE_SHADER = {
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
        uniform sampler2D tClouds;
        varying vec2 vUv;
        bool badFloat(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
        void main() {
            vec4 c = texture2D(tClouds, vUv);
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
        this.targets = [0, 1].map(() => new WebGLRenderTarget(1, 1, options));
        this._index = 0;
        this._historyValid = false;
        this._frame = 0;
        this._previous = new Matrix4();
        this._viewProjection = new Matrix4();
        this.map = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);
        this.map.wrapS = this.map.wrapT = RepeatWrapping;
        this.map.minFilter = this.map.magFilter = LinearFilter;
        this.noise = null;
        this.march = new FullScreenQuad(new ShaderMaterial({
            ...MARCH_SHADER,
            uniforms: {
                tDepth: { value: null }, tMap: { value: this.map }, tNoise: { value: null }, tHistory: { value: null },
                uInverseViewProjection: { value: new Matrix4() }, uPreviousViewProjection: { value: new Matrix4() },
                uCamera: { value: new Vector3() }, uMap: { value: new Vector4(2800, 150, 1300, 1) },
                uSunColor: { value: new Vector3(1, 1, 1) }, uSkyTop: { value: new Vector3(0.3, 0.4, 0.6) }, uSkyBottom: { value: new Vector3(0.15, 0.15, 0.15) },
                uFrame: { value: new Vector4(0, 1, 0, 0.06) }, uResolution: { value: new Vector2(1, 1) }, uHasDepth: { value: 0 },
                fogColor: { value: new Vector3() },
                ...ATMO_UNIFORMS,
            },
            depthTest: false, depthWrite: false,
        }));
        this.march.material.uniforms.uAtmo = ATMO_UNIFORMS.uAtmo;
        this.march.material.uniforms.uAtmoSky = ATMO_UNIFORMS.uAtmoSky;
        this.march.material.fragmentShader = this.march.material.fragmentShader.replace('varying vec2 vUv;', 'varying vec2 vUv;\n        uniform vec3 fogColor;');
        this.composite = new FullScreenQuad(new ShaderMaterial({
            ...COMPOSITE_SHADER,
            uniforms: { tClouds: { value: null } },
            depthTest: false, depthWrite: false, transparent: true,
            blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor,
            blendSrcAlpha: OneFactor, blendDstAlpha: SrcAlphaFactor,
        }));
    }

    // Bruit 3D construit à la première activation (~32 ko)
    _ensureNoise() {
        if (this.noise) return;
        this.noise = new Data3DTexture(valueNoise3D(NOISE_SIZE), NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
        this.noise.format = RedFormat;
        this.noise.type = UnsignedByteType;
        this.noise.wrapS = this.noise.wrapT = this.noise.wrapR = RepeatWrapping;
        this.noise.minFilter = this.noise.magFilter = LinearFilter;
        this.noise.unpackAlignment = 1;
        this.noise.needsUpdate = true;
        this.march.material.uniforms.tNoise.value = this.noise;
    }

    // Carte des nuages (CloudMap.rasterizeClouds) et tranche d'altitude
    setMap({ size, radius, data }, bottom, top) {
        if (this.map.image.width !== size) {
            this.map.dispose();
            this.map.image = { data, width: size, height: size };
        } else this.map.image.data = data;
        this.map.needsUpdate = true;
        const u = this.march.material.uniforms.uMap.value;
        u.x = radius;
        u.y = bottom;
        u.z = top;
        this._historyValid = false;
    }

    // Lumière : soleil reçu (couleur × intensité), ciel au-dessus / en dessous ; opacité générale (météo)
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

    setSize(width, height) {
        const w = Math.max(1, Math.ceil(width / 2)), h = Math.max(1, Math.ceil(height / 2));
        for (const t of this.targets) t.setSize(w, h);
        this.march.material.uniforms.uResolution.value.set(w, h);
        this._historyValid = false;
    }

    reset() {
        this._historyValid = false;
    }

    render(renderer, writeBuffer, readBuffer) {
        this._ensureNoise();
        const camera = this.camera, u = this.march.material.uniforms;
        this._viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        u.uInverseViewProjection.value.copy(this._viewProjection).invert();
        u.uPreviousViewProjection.value.copy(this._previous);
        u.uCamera.value.setFromMatrixPosition(camera.matrixWorld);
        u.tDepth.value = this.depthTexture;
        u.uHasDepth.value = this.depthTexture ? 1 : 0;
        // Gigue de la marche (suite de van der Corput), mélange : 1/6 de l'image courante
        this._frame = (this._frame + 1) % 16;
        let jitter = 0, f = 0.5;
        for (let k = this._frame + 1; k > 0; k >>= 1, f *= 0.5) if (k & 1) jitter += f;
        u.uFrame.value.set(jitter, this._historyValid ? 1 / 6 : 1, this._historyValid ? 1 : 0, 0.06);
        const history = this.targets[this._index];
        this._index = 1 - this._index;
        u.tHistory.value = history.texture;
        renderer.setRenderTarget(this.targets[this._index]);
        this.march.render(renderer);
        this._previous.copy(this._viewProjection);
        this._historyValid = true;
        // Composition sur l'image de la scène (lue ensuite par le halo et la passe finale)
        this.composite.material.uniforms.tClouds.value = this.targets[this._index].texture;
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;   // (sinon la cible, l'image de la scène, est effacée avant la composition)
        renderer.setRenderTarget(readBuffer);
        this.composite.render(renderer);
        renderer.autoClear = autoClear;
    }

    dispose() {
        for (const t of this.targets) t.dispose();
        this.map.dispose();
        this.noise?.dispose();
        this.march.dispose();
        this.composite.dispose();
    }
}
