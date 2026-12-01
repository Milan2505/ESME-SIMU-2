import {
    DoubleSide,
    Color,
    Group,
    Mesh,
    PlaneGeometry,
    ShaderMaterial,
    UniformsLib,
    UniformsUtils,
    Vector2,
    Vector3
} from 'three';

// Couche nuageuse continue (stratus / nappe d'orage) pour les ciels couverts. Vraie nappe en relief : deux surfaces
// maillées (dessus et dessous) déformées par un bruit, avec des bosses de 100 à 400 m qui dépassent vraiment (silhouette
// à l'horizon, parallaxe), et des trouées où dessus et dessous se rejoignent (parois). Le maillage suit la caméra par
// pas de maille (le relief reste fixe au sol et dérive lentement avec le vent).
// Entre les deux surfaces, on est dans le nuage ("jour blanc", voir densityAt).

const SIZE = 6000;          // côté du maillage (m) : jusqu'à la limite de la vue (caméra : 3000 m)
const SEGMENTS = 200;       // mailles régulières de 30 m (relief : bosses de 120 m et plus)
const SNAP = SIZE / SEGMENTS;   // le maillage suit la caméra d'une maille entière : ses sommets retombent sur les mêmes
                                // points du relief, qui ne glisse pas (avec des mailles inégales, il glissait : taches
                                // sombres qui bougeaient sur la nappe)
const OCTAVES = 5;
// La dérive repart de zéro une fois par jour (s, minuit UTC) : coordonnées du bruit bornées (au plus ~520 km : précision du
// GPU ~0,06 m). Avant le 30/11/2026, toutes les heures : la nappe sautait de 12 à 22 km d'un coup, à chaque heure pile
const DRIFT_PERIOD = 86400;

const noiseGLSL = /* glsl */`
    uniform float uCoverage;
    uniform float uScale;
    uniform vec2 uDrift;
    // Hachage entier des nœuds du réseau, identique au bit près à celui du jeu (hash ci-dessous, en JavaScript) : la nappe
    // dessinée et celle que le jeu calcule (jour blanc, dessus, dessous, turbulence) sont la même. (Avant le 30/11/2026,
    // hachage en virgule flottante qui amplifiait ~8 800 fois l'arrondi : 14 m d'écart médian sur le dessus de la nappe)
    float hash(vec2 p) {
        uvec2 q = uvec2(ivec2(p));
        uint h = (q.x * 1597334677u) ^ (q.y * 3812015801u);
        h *= 0x9e3779b9u;
        h ^= h >> 16;
        h *= 0x7feb352du;
        h ^= h >> 15;
        return float(h >> 8) * (1.0 / 16777216.0);
    }
    float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
        float value = 0.0, amplitude = 0.5;
        for (int o = 0; o < ${OCTAVES}; o++) {
            value += amplitude * noise(p);
            p = p * 2.03 + vec2(17.1, 9.4);
            amplitude *= 0.5;
        }
        return value;
    }
    float fbm3(vec2 p) {
        float value = 0.0, amplitude = 0.5;
        for (int o = 0; o < 3; o++) {
            value += amplitude * noise(p);
            p = p * 2.07 + vec2(5.3, 11.7);
            amplitude *= 0.5;
        }
        return value;
    }
    // Relief : grosses boursouflures (~400 m) et bosses (~120 m)
    float bumps(vec2 p) {
        return fbm3(p / 400.0) * 0.6 + fbm3(p / 120.0 + 7.7) * 0.4;
    }
    // Présence du nuage (0 = trouée, 1 = nappe)
    float cover(vec2 p, float b) {
        float n = fbm(p / uScale) + (b - 0.5) * 0.2;
        return smoothstep(1.0 - uCoverage - 0.06, 1.0 - uCoverage + 0.16, n);
    }
`;

const vertexShader = /* glsl */`
    uniform float uBase;
    uniform float uTop;
    uniform float uSide;        // 1 : dessus, -1 : dessous
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vCover;
    varying float vBumps;
    ${noiseGLSL}
    #include <fog_pars_vertex>

    // Hauteur de la surface au point p (monde, dérive comprise). Dessus : bosses au-dessus du sommet moyen ;
    // dessous : plafond ondulé. Dans les trouées, les deux surfaces se rejoignent au milieu de l'épaisseur (parois)
    float surface(vec2 p, out float c, out float b) {
        b = bumps(p);
        c = cover(p, b);
        float thick = uTop - uBase;
        float middle = uBase + thick * 0.45;
        if (uSide > 0.0) return mix(middle, uTop + (b - 0.5) * thick * 2.4, c);
        return mix(middle, uBase - (b - 0.35) * thick * 0.5, c);
    }

    // Hauteur d'un point voisin : même présence du nuage (elle varie lentement), seul le relief est recalculé
    float neighbour(vec2 p, float c) {
        float b = bumps(p);
        float thick = uTop - uBase;
        float middle = uBase + thick * 0.45;
        if (uSide > 0.0) return mix(middle, uTop + (b - 0.5) * thick * 2.4, c);
        return mix(middle, uBase - (b - 0.35) * thick * 0.5, c);
    }

    void main() {
        vec4 world = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
        vec2 p = world.xz + uDrift;
        float c, b;
        world.y = surface(p, c, b);
        // Normale par différences finies (vers l'extérieur du nuage)
        float hx = neighbour(p + vec2(10.0, 0.0), c);
        float hz = neighbour(p + vec2(0.0, 10.0), c);
        vNormal = normalize(vec3(world.y - hx, 10.0, world.y - hz)) * uSide;
        vCover = c;
        vBumps = b;
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = /* glsl */`
    uniform vec3 uColor;
    uniform vec3 uShadow;
    uniform vec3 uSun;
    uniform float uSide;
    uniform float uOpacity;
    uniform float uBrightness;
    uniform float uFlash;        // éclair en cours (0 -> 1)
    uniform vec2 uFlashAt;       // position de l'éclair (x, z)
    uniform float uInside;       // caméra dans le nuage (0 -> 1) : parois proches effacées dans le brouillard
    varying vec3 vWorld;
    varying vec3 vNormal;
    varying float vCover;
    varying float vBumps;
    ${noiseGLSL}
    #include <fog_pars_fragment>

    void main() {
        float alpha = smoothstep(0.02, 0.35, vCover) * uOpacity;
        // Dans le nuage : une paroi à quelques mètres prend la couleur du brouillard (elle ne traverse plus le cockpit,
        // nette, et cache toujours le ciel, que le brouillard ne touche pas)
        float hidden = uInside * (1.0 - smoothstep(8.0, 60.0, distance(vWorld, cameraPosition)));
        if (alpha < 0.01) discard;
        vec2 p = vWorld.xz + uDrift;
        // Petits flocons (~35 m) dans l'ombrage, estompés au loin (sinon ils scintillent)
        float detail = 1.0 - smoothstep(600.0, 2200.0, distance(vWorld, cameraPosition));
        float fine = fbm3(p / 35.0 + 3.1);
        vec3 normal = normalize(vNormal);
        vec3 toCamera = normalize(cameraPosition - vWorld);
        vec3 color;
        if (uSide > 0.0) {
            // Dessus : éclairé par le soleil, creux et versants opposés dans l'ombre, bords lumineux à contre-jour
            float lambert = clamp(dot(normal, uSun), 0.0, 1.0);
            float light = 0.25 + 0.8 * lambert + (fine - 0.5) * 0.35 * detail;
            light *= mix(0.7, 1.0, smoothstep(0.25, 0.75, vBumps));
            color = mix(uShadow, uColor, clamp(light, 0.0, 1.05));
            float rim = pow(1.0 - clamp(dot(normal, toCamera), 0.0, 1.0), 4.0) * clamp(dot(-toCamera, uSun) + 0.3, 0.0, 1.0);
            color += uColor * rim * 0.2;
        } else {
            // Dessous : sombre là où la nappe est épaisse (sous les bosses), plus clair dans les creux et près des trouées
            float thick = smoothstep(0.3, 0.8, vBumps) * vCover;
            color = mix(uColor, uShadow, clamp(thick + (0.5 - fine) * 0.25 * detail, 0.0, 1.0));
        }
        // Éclair : la nappe s'illumine de l'intérieur autour de l'impact
        float glow = uFlash * exp(-distance(vWorld.xz, uFlashAt) / 450.0);
        color += vec3(0.75, 0.8, 1.0) * glow * (uSide > 0.0 ? 0.8 : 1.4);
        gl_FragColor = vec4(color * uBrightness, alpha);
        #include <colorspace_fragment>
        #include <fog_fragment>
        #ifdef USE_FOG
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, hidden);
        gl_FragColor.a = mix(gl_FragColor.a, 1.0, hidden);
        #endif
    }
`;

// Même bruit qu'en GLSL, pour savoir si la caméra est dans le nuage
// (même hachage entier que le GLSL : x et y sont des nœuds entiers du réseau)
function hash(x, y) {
    let h = Math.imul(x | 0, 1597334677) ^ Math.imul(y | 0, 3812015801 | 0);
    h = Math.imul(h, 0x9e3779b9 | 0);
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    return (h >>> 8) / 16777216;
}
function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, octaves = OCTAVES, k = 2.03, ox = 17.1, oy = 9.4) {
    let value = 0, amplitude = 0.5;
    for (let o = 0; o < octaves; o++) {
        value += amplitude * noise(x, y);
        x = x * k + ox;
        y = y * k + oy;
        amplitude *= 0.5;
    }
    return value;
}
function smoothstep(edge0, edge1, x) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function createMaterial(side) {
    return new ShaderMaterial({
        uniforms: UniformsUtils.merge([UniformsLib.fog, {
            uColor: { value: new Color() },
            uShadow: { value: new Color() },
            uCoverage: { value: 0.85 },
            uScale: { value: 900 },
            uDrift: { value: new Vector2() },
            uBase: { value: 300 },
            uTop: { value: 380 },
            uSide: { value: side },
            uSun: { value: new Vector3(0.43, 0.64, -0.64).normalize() },   // soleil au sud-est, comme le jour
            uOpacity: { value: 0.98 },
            uBrightness: { value: 1 },
            uFlash: { value: 0 },
            uFlashAt: { value: new Vector2() },
            uInside: { value: 0 },
        }]),
        vertexShader,
        fragmentShader,
        transparent: true,
        // Écrit sa profondeur : les bouffées de nuages et la pluie cachées par la nappe ne passent plus au travers
        depthWrite: true,
        // Les deux faces : de l'intérieur du nuage, on voit ses parois (noyées dans le brouillard). Avec une seule face,
        // rien n'était dessiné autour de l'avion dans le nuage : on voyait le ciel, que le brouillard ne touche pas
        side: DoubleSide,
        fog: true,
    });
}

class CloudLayer {
    constructor() {
        this.mesh = new Group();
        this.mesh.visible = false;
        this.enabled = true;    // réglage de qualité
        this.config = null;     // couche de la météo en cours (null : pas de couche)
        this._drift = new Vector2();
        this.clock = () => Date.now() / 1000;
        const geometry = new PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2);
        this.top = new Mesh(geometry, createMaterial(1));
        this.bottom = new Mesh(geometry, createMaterial(-1));
        for (const plane of [this.bottom, this.top]) {
            plane.frustumCulled = false;
            plane.renderOrder = 0;   // avant les bouffées (renderOrder 1) : celles qu'elle cache sont écartées
            this.mesh.add(plane);
        }
    }

    // config : { base, top, coverage, scale } (altitudes en m) ; light / dark : couleurs des nuages de la météo
    // Luminosité sous 1 : une si grande surface au-delà du blanc ferait déborder le halo (bloom) sur tout l'écran
    setWeather(config, { light = 0xffffff, dark = 0x777777 } = {}) {
        this.config = config;
        this._apply();
        if (!config) return;
        const set = (plane, color, shadow, gain) => {
            const u = plane.material.uniforms;
            u.uColor.value.set(color);
            u.uShadow.value.set(shadow);
            u.uCoverage.value = config.coverage;
            u.uScale.value = config.scale ?? 900;
            u.uBase.value = config.base;
            u.uTop.value = config.top;
            u.uBrightness.value = gain;
        };
        // Dessus éclairé par le soleil (au-dessus de l'orage aussi : c'est le plein jour là-haut) ; dessous gris
        set(this.top, 0xf4f6f8, new Color(0x8794a5).lerp(new Color(dark), 0.2), 0.97);
        set(this.bottom, new Color(dark).lerp(new Color(light), 0.6), new Color(dark).multiplyScalar(0.85), 0.9);
    }

    setEnabled(enabled) {
        this.enabled = enabled;
        this._apply();
    }

    // Vue d'ensemble du choix de l'aérodrome et du départ : nappe cachée et sans « jour blanc », comme les bouffées
    // (Clouds.setSeeThrough) et les nuages volumiques. Avant le 01/12/2026, la nappe cachait l'aérodrome, et une nappe
    // réelle à l'altitude de la caméra donnait un écran blanc
    setSeeThrough(enabled) {
        if (this.seeThrough === enabled) return;
        this.seeThrough = enabled;
        this._apply();
    }

    // Éclair : flash (0 -> 1) et position (x, z) de l'impact
    setFlash(flash, x = 0, z = 0) {
        for (const plane of [this.top, this.bottom]) {
            plane.material.uniforms.uFlash.value = flash;
            plane.material.uniforms.uFlashAt.value.set(x, z);
        }
    }

    // Dessous et dessus de la nappe à la verticale de (x, z), mêmes formules que le shader ; c : présence (0 = trouée)
    surfacesAt(x, z) {
        if (!this.config) return null;
        const { base, top, coverage, scale = 900 } = this.config;
        const thick = top - base;
        const px = x + this._drift.x, pz = z + this._drift.y;
        const b = fbm(px / 400, pz / 400, 3, 2.07, 5.3, 11.7) * 0.6
            + fbm(px / 120 + 7.7, pz / 120 + 7.7, 3, 2.07, 5.3, 11.7) * 0.4;
        const c = smoothstep(1 - coverage - 0.06, 1 - coverage + 0.16, fbm(px / scale, pz / scale) + (b - 0.5) * 0.2);
        const middle = base + thick * 0.45;
        return {
            c,
            upper: middle + (top + (b - 0.5) * thick * 2.4 - middle) * c,
            lower: middle + (base - (b - 0.35) * thick * 0.5 - middle) * c,
        };
    }

    // Densité du nuage à la position donnée (0 = dehors, 1 = au cœur) : brouillard épais dans le nuage, jusqu'à ~8 m de
    // ses surfaces, dissipé en ~10 m quand on en sort (nuage épais : bord net)
    // (données de la partie, que la nappe soit dessinée ou non : même brouillard dans la nappe pour tous les joueurs)
    densityAt(position) {
        const s = this.surfacesAt(position.x, position.z);
        if (!s) return 0;
        if (s.c < 0.02) return 0;
        return smoothstep(-3, 8, Math.min(position.y - s.lower, s.upper - position.y));
    }

    // Hauteur au-dessus du dessus réel de la nappe à la verticale (m ; négatif : dans ou sous le nuage). Même sans
    // nappe affichée (réglage graphique) : ciel, lumière et turbulence en dépendent. null : pas de couche
    heightAboveTop(position) {
        const s = this.surfacesAt(position.x, position.z);
        if (!s) return null;
        // Dans une trouée (pas de nuage au-dessus), on est « au-dessus » dès le sommet moyen
        return position.y - (s.c < 0.02 ? this.config.top : s.upper);
    }

    // Altitude du dessus de la nappe (moyenne), pour savoir si la caméra est au-dessus
    get topAltitude() {
        return this.config ? this.config.top : Infinity;
    }

    // wind : 0 -> 1 (le vent vient du nord : la couche dérive vers le sud)
    update(delta, camera, wind) {
        // Dérive avec le vent sur l'horloge commune (clock : heure du jour en s, la même chez tous les joueurs d'une
        // partie ; temps simulé en mode test), plus sur le temps passé dans la page : nappe au même endroit pour tous
        this._drift.y = -wind * 6 * (this.clock() % DRIFT_PERIOD);
        if (!this.mesh.visible) return;
        // Le maillage suit la caméra d'une maille entière (voir SNAP)
        this.mesh.position.x = Math.round(camera.position.x / SNAP) * SNAP;
        this.mesh.position.z = Math.round(camera.position.z / SNAP) * SNAP;
        const inside = this.densityAt(camera.position);
        for (const plane of [this.bottom, this.top]) {
            plane.material.uniforms.uDrift.value.copy(this._drift);
            plane.material.uniforms.uInside.value = inside;
        }
    }

    _apply() {
        this.mesh.visible = Boolean(this.config) && this.enabled && !this.seeThrough;
    }
}

export { CloudLayer, hash as layerHash, DRIFT_PERIOD };
