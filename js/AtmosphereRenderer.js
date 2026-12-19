// Rendu de l'atmosphère physique (chantier « rendu réaliste », effet 1) : ciel, soleil et perspective aérienne à la place
// du brouillard linéaire. Trois niveaux (réglage « Atmosphère ») :
//  - coupé : ciel de three.js (Sky.js, une cubemap calculée une fois) et brouillard d'origine (Graphics.js) ;
//  - léger : tables à basse résolution (transmittance 64 × 16, ciel 64 × 40), perspective aérienne calculée par sommet ;
//  - complet : tables 256 × 64 et 192 × 108, perspective aérienne calculée par pixel.
// Table de transmittance : calculée une fois sur le processeur (SkyAtmosphere.js, mêmes formules) ; table du ciel vu de la
// caméra (Hillaire 2020, « sky-view LUT ») : dessinée par la carte graphique quand le soleil, la météo ou l'altitude de la
// caméra (de plus de 40 m) changent. La perspective aérienne (dans les morceaux de shader du brouillard de three.js, donc
// dans tous les matériaux qui ont fog) atténue chaque objet par la transmittance de l'air entre l'œil et lui (Rayleigh et
// brume de la météo, densités exponentielles avec l'altitude) et ajoute la lumière diffusée, de la couleur du ciel à
// l'horizon dans la direction regardée (le relief lointain se fond exactement dans le ciel). La brume vient de la
// visibilité de la météo (scene.fog.far : extinction de Koschmieder), la même pour tous les joueurs (voir gameVisibility
// dans simulator.js) : le réglage ne change que la finesse du calcul.
import {
    ClampToEdgeWrapping,
    DataTexture,
    DataUtils,
    FloatType,
    HalfFloatType,
    LinearFilter,
    Matrix4,
    Mesh,
    OrthographicCamera,
    PlaneGeometry,
    RGBAFormat,
    ShaderChunk,

    ShaderMaterial,
    UniformsUtils,
    UnsignedByteType,
    Vector3,
    WebGLRenderTarget
} from 'three';
import { EARTH, transmittanceTable, sunTransmittance, MULTIPLE_SCATTERING, MS_TINT } from './SkyAtmosphere.js';
import { offFrameWork } from './OffFrameWork.js';

export const ATMOSPHERE_LEVELS = { coupe: 0, leger: 1, complet: 2 };
const PREPARE_MAX_MS = 8000;   // ms : attente au plus de la compilation du programme de la table du ciel (voir prepare)
export const PREPARE_WORK = 'préchauffage table du ciel';   // nom du premier usage du programme (OffFrameWork, voir prepare)
const SIZES = {
    leger: { transmittance: [64, 16], sky: [64, 40], steps: 12 },
    complet: { transmittance: [256, 64], sky: [192, 108], steps: 28 },
};
const HAZE_HEIGHT = 500;
const SUN_RADIUS = 0.0065;          // rayon apparent du disque du soleil (rad)            // hauteur d'échelle de la brume de la météo (m), la même que la visibilité de jeu
const SKY_ALTITUDE_STEP = 2;        // table du ciel redessinée quand la caméra monte ou descend de plus de 2 m (une passe de
                                    // 192 × 108 pixels ; par paliers de 40 m, ciel et brume sautaient en montée)

// Uniformes communs à tous les matériaux qui ont du brouillard (mêmes objets partagés : mis à jour une fois par image).
// Deux seulement (la table du ciel et une matrice qui regroupe le reste) : three.js vérifie chaque uniforme à chaque appel
// de dessin, et le jeu en fait ~2 000 par image (5 uniformes séparés coûtaient ~1 ms de processeur par image).
// uAtmo, colonne par colonne (lue en GLSL par les noms de ATMO_GLSL) :
//  0 : mode (0 coupé, 1 léger par sommet, 2 complet par pixel), extinction de la brume au sol (1/m), sa hauteur d'échelle
//      (m), part de la couleur du brouillard de la météo (nuages, ciel couvert, nuit : 1) ;
//  1 : échelle du ciel (éclairement du soleil hors atmosphère, unités de la scène), diffusion de Rayleigh au sol (1/m, R V B) ;
//  2 : direction du soleil, portée horizontale du décor (m : bord du décor fondu, voir setReach ; 0 : limite de la caméra) ;
//  3 : éclairement du soleil reçu à l'altitude de la caméra (unités de la scène, R V B : lumière que diffuse la brume)
export const ATMO_UNIFORMS = {
    uAtmo: { value: new Matrix4().set(0, 1, 0, 0, 0, EARTH.rayleigh[0], 1, 0, HAZE_HEIGHT, EARTH.rayleigh[1], 0, 0, 1, EARTH.rayleigh[2], 0, 0) },
    uAtmoSky: { value: null },
};
const KEYS = Object.keys(ATMO_UNIFORMS);
const A = ATMO_UNIFORMS.uAtmo.value.elements;
export const ATMO_GLSL = /* glsl */`
    uniform mat4 uAtmo;
    uniform sampler2D uAtmoSky;
    #define uAtmoMode uAtmo[0].x
    #define uAtmoHaze vec4(uAtmo[0].yzw, uAtmo[1].x)
    #define uAtmoRayleigh uAtmo[1].yzw
    #define uAtmoSun uAtmo[2].xyz
    #define uAtmoSunE uAtmo[3].xyz
    // Table du ciel lue (8 bits : stockée en racine carrée, plus fine dans les tons sombres ; 1 : demi-flottants)
    vec3 atmoSkyTexel(vec2 uv) {
        vec3 s = texture2D(uAtmoSky, uv).rgb;
        return uAtmo[3].w > 0.5 ? s * s : s;
    }
`;
// Direction du soleil et échelle du ciel (lues par Lighting.js)
export const atmoSun = (out) => out.set(A[8], A[9], A[10]);
export const atmoSkyScale = () => A[4];

// Partage des uniformes : matériaux de three.js (leurs uniformes sont clonés à la compilation : on remet les objets
// communs) et ShaderMaterial du jeu qui ont du brouillard (shareAtmosphere sur leurs uniformes, voir Clouds.js)
export function shareAtmosphere(uniforms) {
    for (const key of KEYS) uniforms[key] = ATMO_UNIFORMS[key];
    return uniforms;
}
// (ajoutés après le clonage, jamais clonés : la table du ciel est la texture d'une cible de rendu)
function patchUniforms() {
    const clone = UniformsUtils.clone;
    UniformsUtils.clone = (src) => {
        const dst = clone(src);
        if (dst.fogColor) shareAtmosphere(dst);
        return dst;
    };
    // (ShaderMaterial du jeu avec brouillard : uniformes faits par merge avec UniformsLib.fog, voir Clouds.js)
    const merge = UniformsUtils.merge;
    UniformsUtils.merge = (list) => {
        const dst = merge(list);
        if (dst.fogColor) shareAtmosphere(dst);
        return dst;
    };
}

// GLSL : distances en km dans les calculs planétaires (précision des flottants 32 bits)
const PLANET_GLSL = /* glsl */`
    const float ATMO_RG = ${(EARTH.bottom / 1000).toFixed(1)};
    const float ATMO_RT = ${(EARTH.top / 1000).toFixed(1)};
    const float ATMO_PI = 3.14159265;
    vec2 atmoTransUV(float r, float mu) {
        float H = sqrt(ATMO_RT * ATMO_RT - ATMO_RG * ATMO_RG);
        float rho = sqrt(max(0.0, r * r - ATMO_RG * ATMO_RG));
        float disc = r * r * (mu * mu - 1.0) + ATMO_RT * ATMO_RT;
        float d = max(0.0, -r * mu + sqrt(max(0.0, disc)));
        float dMin = ATMO_RT - r, dMax = rho + H;
        return vec2((d - dMin) / (dMax - dMin), rho / H);
    }
`;
// Coordonnées dans la table du ciel : u = écart d'azimut au soleil (0 à pi), v = hauteur, resserrée près de l'horizon
const SKY_UV_GLSL = /* glsl */`
    vec2 atmoSkyUV(vec3 dir, vec3 sun) {
        float elev = asin(clamp(dir.y, -1.0, 1.0));
        vec2 h = dir.xz, s = sun.xz;
        float lh = length(h), ls = length(s);
        float c = (lh > 1e-4 && ls > 1e-4) ? dot(h / lh, s / ls) : 1.0;
        float u = acos(clamp(c, -1.0, 1.0)) / 3.14159265;
        float v = 0.5 + 0.5 * sign(elev) * sqrt(abs(elev) / 1.5707963);
        return vec2(u, v);
    }
    // Sous l'horizon, part du sol lointain vu à travers l'air (table du ciel) plutôt que la couleur de l'horizon : en
    // altitude seulement, plus bas que l'abaissement de l'horizon (sqrt(2h / R)). Avant le 01/12/2026 : couleur de
    // l'horizon dans toute la moitié basse, voile uniforme bleuté au-dessus de 4 km au lieu du sol
    float atmoGroundPart(float dirY) {
        float dip = -sqrt(2.0 * max(cameraPosition.y, 0.0) / 6.36e6);
        return smoothstep(dip - 0.005, dip - 0.06, dirY) * smoothstep(300.0, 1500.0, cameraPosition.y);
    }
`;

// Morceaux de shader du brouillard : niveau coupé (brouillard d'origine en altitude, voir l'historique de Graphics.js) ou
// perspective aérienne (par sommet ou par pixel)
const FOG_SCALE_HEIGHT = 350;   // (brouillard d'origine, niveau coupé)
const AERIAL_GLSL = /* glsl */`
    ${ATMO_GLSL}
    ${SKY_UV_GLSL}
    // Densité moyenne exp(-h / H) entre deux altitudes
    float atmoMean(float h0, float h1, float H) {
        float a = max(h0, 0.0) / H, b = max(h1, 0.0) / H;
        return abs(b - a) < 0.01 ? exp(-0.5 * (a + b)) : (exp(-a) - exp(-b)) / (b - a);
    }
    // Couleur du ciel à l'horizon dans la direction regardée (table du ciel, unités de la scène)
    vec3 atmoHorizon(vec3 dir) {
        vec3 flat_ = normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0, 1e-4, 0.0));
        flat_.y = max(dir.y * 0.5, 0.0105);
        vec2 uv = atmoSkyUV(normalize(flat_), uAtmoSun);
        uv.x = max(uv.x, 0.2);   // (au moins 36° du soleil : pas tout le lobe de Mie vers l'avant sur le relief)
        return atmoSkyTexel(uv) * uAtmoHaze.w;
    }
    // Transmittance et lumière diffusée de l'œil au point world ; far : limite de vue de la caméra (bord du décor fondu)
    void atmoAerial(vec3 world, float far, vec3 fogCol, out vec3 T, out vec3 L) {
        vec3 d = world - cameraPosition;
        float dist = max(length(d), 1e-3);
        float haze = uAtmoHaze.x * dist * atmoMean(cameraPosition.y, world.y, uAtmoHaze.y);
        vec3 ray = uAtmoRayleigh * dist * atmoMean(cameraPosition.y, world.y, 8000.0);
        T = exp(-(ray + vec3(haze)));
        // (fondu dès 55 % de la portée du décor : brume claire par beau temps, le bord du décor se voyait d'en haut).
        // Distance horizontale, portée donnée par le jeu (setReach) : avant le 01/12/2026, distance à l'œil comparée à la
        // limite fixe de la caméra ; au-dessus de 3 km (Bas) ou 6 km (Moyen et plus), plus de sol du tout
        float reach = uAtmo[2].w > 0.0 ? uAtmo[2].w : far;
        float edge = smoothstep(reach * 0.55, reach * 0.97, length(d.xz));
        T *= 1.0 - edge;
        vec3 horizon = atmoHorizon(d / dist);
        vec3 colorInf = mix(horizon, fogCol, uAtmoHaze.z);
        // (bord du décor : fondu dans le fond tel que le dôme du ciel le montre, sol lointain compris)
        vec3 below = mix(atmoSkyTexel(atmoSkyUV(d / dist, uAtmoSun)) * uAtmoHaze.w, fogCol, uAtmoHaze.z);
        vec3 colorEdge = mix(colorInf, below, atmoGroundPart(d.y / dist));
        // Lumière diffusée : air (Rayleigh) à la couleur du ciel de l'horizon ; brume (aérosols, albédo 0,9) à sa propre
        // lumière : soleil reçu × fonction de phase (Henyey-Greenstein, g = 0,75 : dorée vers le soleil, terne à l'opposé)
        // + ciel (zénith, ×2 pour la diffusion multiple) + sol. Avant : couleur de l'horizon partout, même sur le relief
        // proche (au coucher, ciel orangé 36° du soleil bien plus lumineux que le sol assombri : voile jaune olive)
        vec3 Tray = exp(-ray);
        float mu = dot(d / dist, uAtmoSun);
        float phase = min(0.4375 / (12.566371 * pow(1.5625 - 1.5 * mu, 1.5)), 0.4);   // (plafond : halo doré, pas de voile qui couvre le relief)
        vec3 zenith = atmoSkyTexel(atmoSkyUV(vec3(0.0, 1.0, 0.0), uAtmoSun)) * uAtmoHaze.w;
        vec3 hazeLight = 0.9 * (uAtmoSunE * (phase + 0.012 * max(uAtmoSun.y, 0.0)) + zenith * 0.5);
        hazeLight = mix(hazeLight, fogCol, uAtmoHaze.z);
        L = (1.0 - Tray) * colorInf + Tray * (1.0 - exp(-haze)) * hazeLight;
        L = mix(L, colorEdge, edge);
    }
`;

let fogPatched = false;
function patchFog() {
    if (fogPatched) return;
    fogPatched = true;
    const VARYINGS = /* glsl */`
	varying float vFogWorldY;
	varying float vFogCameraFar;
	varying vec3 vAtmoWorld;
	varying vec3 vAtmoT;
	varying vec3 vAtmoL;`;
    ShaderChunk.fog_pars_vertex = ShaderChunk.fog_pars_vertex.replace('varying float vFogDepth;', `varying float vFogDepth;
	${VARYINGS}
	uniform vec3 fogColor;
	${AERIAL_GLSL}`);
    ShaderChunk.fog_vertex = ShaderChunk.fog_vertex.replace('vFogDepth = - mvPosition.z;', `vFogDepth = - mvPosition.z;
	vAtmoWorld = transpose( mat3( viewMatrix ) ) * ( mvPosition.xyz - viewMatrix[ 3 ].xyz );
	vFogWorldY = vAtmoWorld.y;
	vFogCameraFar = projectionMatrix[ 3 ][ 3 ] == 0.0 ? projectionMatrix[ 3 ][ 2 ] / ( projectionMatrix[ 2 ][ 2 ] + 1.0 ) : 1e9;
	vAtmoT = vec3( 1.0 );
	vAtmoL = vec3( 0.0 );
	if ( uAtmoMode > 0.5 && uAtmoMode < 1.5 ) atmoAerial( vAtmoWorld, vFogCameraFar, fogColor, vAtmoT, vAtmoL );`);
    ShaderChunk.fog_pars_fragment = ShaderChunk.fog_pars_fragment.replace('varying float vFogDepth;', `varying float vFogDepth;
	${VARYINGS}
	${AERIAL_GLSL}`);
    ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace('float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );', `
		float fogFactor = 0.0;
		if ( uAtmoMode < 0.5 ) {
			float fogH0 = max( cameraPosition.y, 0.0 ) / ${FOG_SCALE_HEIGHT}.0, fogH1 = max( vFogWorldY, 0.0 ) / ${FOG_SCALE_HEIGHT}.0;
			float fogAir = abs( fogH1 - fogH0 ) < 0.01 ? exp( - fogH0 ) : ( exp( - fogH0 ) - exp( - fogH1 ) ) / ( fogH1 - fogH0 );
			fogAir = mix( 1.0, fogAir, smoothstep( 400.0, 900.0, fogFar ) );
			float fogReach = uAtmo[ 2 ].w > 0.0 ? uAtmo[ 2 ].w : vFogCameraFar;
			fogFactor = max( smoothstep( fogNear, fogFar, vFogDepth * fogAir ), smoothstep( fogReach * 0.77, fogReach * 0.97, length( vAtmoWorld.xz - cameraPosition.xz ) ) );
		} else {
			vec3 atmoT = vAtmoT, atmoL = vAtmoL;
			if ( uAtmoMode > 1.5 ) atmoAerial( vAtmoWorld, vFogCameraFar, fogColor, atmoT, atmoL );
			gl_FragColor.rgb = gl_FragColor.rgb * atmoT + atmoL;
		}`);
    if (!ShaderChunk.fog_fragment.includes('atmoAerial')) throw new Error('three.js : morceau fog_fragment inattendu');
}

// Table du ciel vu de la caméra : diffusion simple de Rayleigh et de Mie le long de chaque direction, transmittance au
// soleil lue dans la table, diffusion multiple approchée (SkyAtmosphere.MULTIPLE_SCATTERING)
const SKY_VIEW_SHADER = {
    uniforms: {
        tTransmittance: { value: null },
        uCameraH: { value: 0 },         // km
        uSun: { value: new Vector3(0, 1, 0) },
        uMie: { value: 1 },             // turbidité : multiplie les aérosols
        uSteps: { value: 28 },
        uSqrt: { value: 0 },            // 1 : table en 8 bits, stockée en racine carrée
    },
    vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
        uniform sampler2D tTransmittance;
        uniform float uCameraH;
        uniform vec3 uSun;
        uniform float uMie;
        uniform float uSteps;
        uniform float uSqrt;
        varying vec2 vUv;
        ${PLANET_GLSL}
        const vec3 RAYLEIGH = vec3(${EARTH.rayleigh.map((b) => (b * 1000).toFixed(6)).join(', ')});
        const float MIE_S = ${(EARTH.mieScattering * 1000).toFixed(6)}, MIE_E = ${(EARTH.mieExtinction * 1000).toFixed(6)};
        const vec3 OZONE = vec3(${EARTH.ozone.map((b) => (b * 1000).toFixed(6)).join(', ')});
        const float G = ${EARTH.mieG.toFixed(2)};
        vec3 transmittance(float r, float mu) {
            float disc = r * r * (mu * mu - 1.0) + ATMO_RG * ATMO_RG;
            if (mu < 0.0 && disc >= 0.0) return vec3(0.0);
            return texture2D(tTransmittance, atmoTransUV(r, mu)).rgb;
        }
        void main() {
            // Direction de la table (repère : x vers le soleil à l'horizontale, y vers le haut)
            float l = vUv.y * 2.0 - 1.0;
            float elev = sign(l) * l * l * 1.5707963;
            float phi = vUv.x * 3.14159265;
            vec3 dir = vec3(cos(elev) * cos(phi), sin(elev), cos(elev) * sin(phi));
            float sunElev = asin(clamp(uSun.y, -1.0, 1.0));
            vec3 sun = vec3(cos(sunElev), sin(sunElev), 0.0);
            float r = ATMO_RG + max(uCameraH, 0.001);
            float mu = dir.y;
            float discG = r * r * (mu * mu - 1.0) + ATMO_RG * ATMO_RG;
            bool ground = mu < 0.0 && discG >= 0.0;
            float dist = ground ? max(0.0, -r * mu - sqrt(discG)) : max(0.0, -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + ATMO_RT * ATMO_RT)));
            float c = dot(dir, sun);
            float pR = 3.0 / (16.0 * ATMO_PI) * (1.0 + c * c);
            float k = 3.0 / (8.0 * ATMO_PI) * (1.0 - G * G) / (2.0 + G * G);
            float pM = k * (1.0 + c * c) / pow(1.0 + G * G - 2.0 * G * c, 1.5);
            vec3 L = vec3(0.0), depth = vec3(0.0);
            float ds = dist / uSteps;
            for (int i = 0; i < 64; i++) {
                if (float(i) >= uSteps) break;
                float t = (float(i) + 0.5) * ds;
                vec3 p = vec3(0.0, r, 0.0) + dir * t;
                float ri = length(p), hi = ri - ATMO_RG;
                float sunMu = dot(p, sun) / ri;
                float rd = exp(-max(hi, 0.0) / ${(EARTH.rayleighHeight / 1000).toFixed(3)});
                float md = exp(-max(hi, 0.0) / ${(EARTH.mieHeight / 1000).toFixed(3)}) * uMie;
                float od = max(0.0, 1.0 - abs(hi - ${(EARTH.ozoneCenter / 1000).toFixed(1)}) / ${(EARTH.ozoneWidth / 1000).toFixed(1)});
                vec3 e = RAYLEIGH * rd + MIE_E * md + OZONE * od;
                vec3 sunT = transmittance(ri, sunMu);
                vec3 sR = RAYLEIGH * rd;
                float sM = MIE_S * md;
                vec3 single = (sR * pR + sM * pM) * sunT;
                vec3 multiple = (sR + sM) * ${MULTIPLE_SCATTERING.toFixed(3)} * vec3(${MS_TINT.map((t) => t.toFixed(4)).join(', ')}) * sunT / (4.0 * ATMO_PI) * max(0.0, sunMu + 0.1) / 1.1;
                L += exp(-(depth + e * ds * 0.5)) * (single + multiple) * ds;
                depth += e * ds;
            }
            // Sol (au-dessous de l'horizon) : albédo éclairé par le soleil, vu à travers l'air
            if (ground) {
                vec3 p = vec3(0.0, r, 0.0) + dir * dist;
                float sunMu = dot(normalize(p), sun);
                L += exp(-depth) * ${EARTH.groundAlbedo.toFixed(2)} / ATMO_PI * max(sunMu, 0.0) * transmittance(ATMO_RG, sunMu);
            }
            // (8 bits, sans demi-flottants : racine carrée, relue au carré par atmoSkyTexel ; avant le 01/12/2026, valeurs
            // brutes, ciel en paliers)
            gl_FragColor = vec4(uSqrt > 0.5 ? sqrt(max(L, 0.0)) : L, 1.0);
        }`,
};

// Dôme du ciel (niveaux léger et complet) : table du ciel, et disque du soleil (assombri au bord) à travers l'air
export const SKY_DOME_SHADER = {
    vertexShader: /* glsl */`
        varying vec3 vDirection;
        void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position.z = gl_Position.w * 0.9999995;   // au fond (voir SkyDomeShader de Graphics.js)
        }`,
    fragmentShader: /* glsl */`
        ${ATMO_GLSL}
        uniform vec3 uSunDisk;          // radiance du disque du soleil, transmittance comprise (unités de la scène)
        uniform vec4 uSkyFog;           // dans un nuage : couleur du brouillard, part (Graphics.setSkyFog)
        varying vec3 vDirection;
        ${SKY_UV_GLSL}
        void main() {
            vec3 dir = normalize(vDirection);
            // (sous l'horizon : trous du relief lointain, bord du décor ; couleur de l'horizon, comme l'ancien ciel)
            vec3 lookup = dir.y < 0.0105 ? normalize(vec3(dir.x, 0.0105 * length(dir.xz), dir.z)) : dir;
            vec3 color = atmoSkyTexel(atmoSkyUV(lookup, uAtmoSun));
            if (dir.y < 0.0105) color = mix(color, atmoSkyTexel(atmoSkyUV(dir, uAtmoSun)), atmoGroundPart(dir.y));
            color *= uAtmoHaze.w;
            float c = dot(dir, uAtmoSun);
            // Disque du soleil : rayon apparent 0,37° (le vrai : 0,27°, trop petit à l'écran), bord lissé sur 1,5 pixel,
            // assombri vers le bord. Radiance bornée : quelques pixels très intenses faisaient un carré dans le halo
            float radius = ${SUN_RADIUS};
            float angle = sqrt(max(2.0 * (1.0 - c), 0.0));
            float aa = max(fwidth(angle) * 1.5, 1e-5);
            float disk = smoothstep(radius + aa, radius - aa, angle);
            if (disk > 0.0) color += uSunDisk * disk * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - angle * angle / (radius * radius))));
            gl_FragColor = vec4(mix(color, uSkyFog.rgb, uSkyFog.a), 1.0);
        }`,
};

const toHalf = (data) => {
    const out = new Uint16Array(data.length);
    for (let i = 0; i < data.length; i++) out[i] = DataUtils.toHalfFloat(data[i]);
    return out;
};

export class AtmosphereRenderer {
    // halfFloat : textures de rendu en demi-flottants possibles (sinon 8 bits : ciel stocké en racine carrée)
    constructor(renderer, { halfFloat = true } = {}) {
        this.renderer = renderer;
        this.halfFloat = halfFloat;
        A[15] = halfFloat ? 0 : 1;
        this.level = 'coupe';
        this.turbidity = 1;
        this.cameraH = 0;
        this._drawnH = -1e9;
        this._dirty = true;
        this.sun = new Vector3(0, 1, 0);
        this.sunDisk = new Vector3();
        this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.material = new ShaderMaterial({ ...SKY_VIEW_SHADER, uniforms: UniformsUtils.clone(SKY_VIEW_SHADER.uniforms), depthTest: false, depthWrite: false });
        this.material.uniforms.uSqrt.value = halfFloat ? 0 : 1;
        this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
        this.quad.frustumCulled = false;
        this.target = null;
        this.transmittance = null;
        this.ready = false;        // programme de la table du ciel compilé et déjà utilisé une fois (voir prepare)
        this._preparing = null;
    }

    // Programme de la table du ciel (uniforme tTransmittance) compilé hors de toute image (US-149, 19/12/2026) : lancé dès
    // que le niveau le demande (compileAsync : en parallèle avec KHR_parallel_shader_compile), puis son premier usage
    // (three.js lit alors son état : getProgramInfoLog, uniformes) fait quand il est prêt, dans une minuterie, entre deux
    // images. Avant, compilé et utilisé à la première image du jeu (part « ombres, alarmes, tactile ») : rapport v767 de
    // l'iPad, 213 ms ; profil iPad, Chromium à cache des programmes froid : 788 et 881 ms (2 lancements sur 2),
    // getProgramInfoLog 775 et 867 ms. Tant qu'il n'est pas prêt, la table n'est pas dessinée (update), sauf par une image
    // qui dessine la scène (update force, Graphics.render) : jamais de ciel sans sa table. Au plus PREPARE_MAX_MS
    // d'attente : ensuite, premier usage quand même (une compilation qui ne finit pas ne garde pas le ciel en attente)
    prepare() {
        if (this.ready || this._preparing || this.level === 'coupe') return this._preparing;
        const renderer = this.renderer;
        if (typeof renderer.compileAsync !== 'function') {
            this.ready = true;
            return null;
        }
        // (même variante que le dessin de update : cible de la table, scène = le quadrilatère seul)
        const previous = renderer.getRenderTarget();
        let compiling;
        try {
            renderer.setRenderTarget(this.target);
            compiling = renderer.compileAsync(this.quad, this.camera);
        } catch {
            this.ready = true;
            return null;
        } finally {
            renderer.setRenderTarget(previous);
        }
        let timer = 0;
        const timeout = new Promise((resolve) => { timer = setTimeout(resolve, PREPARE_MAX_MS); });
        this._preparing = Promise.race([compiling, timeout]).then(() => {
            clearTimeout(timer);
            // (premier usage chronométré et nommé, PREPARE_WORK : l'à-coup hors image qu'il remplit le dit dans ses parts ;
            // Chromium au profil iPad, navigateur neuf : getProgramInfoLog de 977 et 985 ms hors image, relecture d'US-149)
            offFrameWork.run(PREPARE_WORK, () => {
                const program = renderer.properties.get(this.material).currentProgram;
                program?.getUniforms();
                program?.getAttributes();
            });
        }).catch(() => { /* erreur du shader : notée par three.js, la table est dessinée comme avant */ }).finally(() => {
            this.ready = true;
            this._preparing = null;
        });
        return this._preparing;
    }

    // Vrai pendant la préparation du programme (la première image du menu l'attend : Warmup.holdUncompiled)
    get pending() {
        return Boolean(this._preparing);
    }

    // level : 'coupe', 'leger' ou 'complet'
    setLevel(level) {
        if (!(level in ATMOSPHERE_LEVELS)) level = 'coupe';
        if (level === this.level && (level === 'coupe' || this.target)) return;
        this.level = level;
        this.target?.dispose();
        this.transmittance?.dispose();
        this.target = this.transmittance = null;
        A[0] = ATMOSPHERE_LEVELS[level];
        if (level === 'coupe') return;
        const size = SIZES[level];
        this.material.uniforms.uSteps.value = size.steps;
        this._buildTransmittance();
        this.target = new WebGLRenderTarget(size.sky[0], size.sky[1], {
            type: this.halfFloat ? HalfFloatType : UnsignedByteType, format: RGBAFormat,
            minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false,
            wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping,
        });
        this.target.texture.generateMipmaps = false;
        ATMO_UNIFORMS.uAtmoSky.value = this.target.texture;
        this._dirty = true;
        this.prepare();
    }

    _buildTransmittance() {
        const [w, h] = SIZES[this.level].transmittance;
        const table = transmittanceTable(w, h, this.turbidity);
        const texture = this.halfFloat
            ? new DataTexture(toHalf(table.data), w, h, RGBAFormat, HalfFloatType)
            : new DataTexture(table.data, w, h, RGBAFormat, FloatType);
        texture.minFilter = texture.magFilter = this.halfFloat ? LinearFilter : texture.minFilter;
        texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
        texture.needsUpdate = true;
        this.transmittance?.dispose();   // (table d'avant libérée : avant le 01/12/2026, une fuite par changement de turbidité)
        this.transmittance = texture;
        this.material.uniforms.tTransmittance.value = texture;
    }

    // Soleil (direction unitaire), aérosols de la météo (turbidité, 1 : air pur), éclairement du soleil hors atmosphère
    // (unités de la scène)
    setSun(direction, turbidity, irradiance) {
        this.sun.copy(direction);
        A[8] = direction.x;
        A[9] = direction.y;
        A[10] = direction.z;
        A[4] = irradiance;
        this.irradiance = irradiance;
        if (turbidity !== this.turbidity) {
            this.turbidity = turbidity;
            if (this.level !== 'coupe') this._buildTransmittance();
        }
        this.material.uniforms.uMie.value = turbidity;
        this._dirty = true;
    }

    // Couleur du soleil vu de la caméra (transmittance, 0 à 1, R V B) : lumière du soleil de la scène, disque du ciel
    sunColor(out, height = this.cameraH) {
        const elevation = Math.asin(Math.max(-1, Math.min(1, this.sun.y))) * 180 / Math.PI;
        const t = sunTransmittance(height, elevation, this.turbidity);
        return out.set(t[0], t[1], t[2]);
    }

    // Portée horizontale du décor (m) : son bord se fond dans la couleur de l'horizon (atmoAerial, brouillard d'origine)
    setReach(reach) {
        A[11] = reach;
    }

    // Brume de la météo : visibilité (m, extinction de Koschmieder), part de la couleur du brouillard (0 : couleur du ciel)
    setHaze(visibility, fogMix) {
        A[1] = 3.912 / Math.max(1, visibility);
        A[3] = fogMix;
    }

    // Une fois par image : table du ciel redessinée si besoin (altitude de la caméra en m). Programme pas encore prêt
    // (prepare) : rien, sauf force (image qui dessine la scène : Graphics.render)
    update(cameraHeight, { force = false } = {}) {
        if (this.level === 'coupe') return;
        this.cameraH = Math.max(0, cameraHeight);
        if (!this.ready && !force) return;
        if (!this._dirty && Math.abs(this.cameraH - this._drawnH) < SKY_ALTITUDE_STEP) return;
        this._dirty = false;
        this._drawnH = this.cameraH;
        this.material.uniforms.uCameraH.value = this.cameraH / 1000;
        this.material.uniforms.uSun.value.copy(this.sun);
        const renderer = this.renderer, previous = renderer.getRenderTarget();
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.setRenderTarget(this.target);
        renderer.render(this.quad, this.camera);
        renderer.setRenderTarget(previous);
        renderer.autoClear = autoClear;
        // Disque du soleil : radiance du soleil (éclairement / angle solide du disque élargi), à travers l'air
        const t = this.sunColor(_sun);
        // (soleil reçu à l'altitude de la caméra : lumière de la brume, atmoAerial)
        A[12] = t.x * this.irradiance;
        A[13] = t.y * this.irradiance;
        A[14] = t.z * this.irradiance;
        const solidAngle = Math.PI * SUN_RADIUS ** 2;
        this.sunDisk.set(t.x, t.y, t.z).multiplyScalar(this.irradiance / solidAngle * 0.004);
        // (au plus ~30 : assez pour le halo, sans saturer le halo à demi-résolution en carré)
        const peak = Math.max(this.sunDisk.x, this.sunDisk.y, this.sunDisk.z);
        if (peak > 30) this.sunDisk.multiplyScalar(30 / peak);
    }

    // Après une perte du contexte WebGL : la table du ciel est à redessiner
    invalidate() {
        this._dirty = true;
    }
}
const _sun = new Vector3();

// Dès le chargement du module, avant tout matériau : uniformes communs et morceaux de shader du brouillard
patchUniforms();
patchFog();
