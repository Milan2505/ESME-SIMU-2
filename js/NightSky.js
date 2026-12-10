import {
    AdditiveBlending,
    BackSide,
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Group,
    Matrix4,
    Mesh,
    Points,
    ShaderMaterial,
    SphereGeometry,
    SRGBColorSpace,
    Vector3
} from 'three';
import { STARS, STAR_FIELDS } from './data/Stars.js';
import { equatorialVector } from './Ephemeris.js';
import { loadTexture } from './Loading.js';

// Ciel de nuit (lot 15) :
// - étoiles jusqu'à la magnitude 4,5 du Yale Bright Star Catalogue (js/data/Stars.js), placées selon la date, l'heure et
//   la latitude (Ephemeris.js : setSky) ;
// - Lune à sa position et avec sa phase (éclairée par le Soleil dans le shader du dôme : le croissant tourne son côté
//   brillant vers le Soleil), à sa vraie taille (0,52°), avec un halo ;
// - fond : moitié haute du panorama "Rogland Clear Night" de Poly Haven (CC0, voir asset/textures/), atténué : lueur de la
//   Voie lactée et étoiles faibles. Photographie sans orientation céleste connue : la Voie lactée n'est pas à sa vraie
//   place (non fait). Le bas du panorama (relief photographié) n'est pas utilisé.
const NIGHT_SKY = 'asset/textures/night_sky.jpg';
// Demi-diamètre apparent moyen de la Lune (15,5′), doublé : à sa vraie taille (8 pixels sur un écran ordinaire) la phase
// ne se lisait pas (choix de rendu, comme la plupart des simulateurs)
const MOON_RADIUS = 2 * 0.2591 * Math.PI / 180;

const vertexShader = /* glsl */`
    varying vec3 vDirection;
    void main() {
        vDirection = position; // sphère centrée sur la caméra : la position donne la direction
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        // Au fond, comme les autres dômes (SkyDomeShader de Graphics.js) : avant le 01/12/2026, la sphère (2,4 km) passait
        // devant le relief et les feux plus lointains
        gl_Position.z = gl_Position.w * 0.9999995;
    }
`;

const fragmentShader = /* glsl */`
    uniform sampler2D uMap;
    uniform vec3 uHorizon;
    uniform float uBrightness;
    uniform float uOpacity;
    uniform float uFlash;
    uniform vec3 uMoonDir;
    uniform vec3 uSunDir;
    uniform float uMoonRadius;
    uniform float uMoonGlow;
    varying vec3 vDirection;
    #define PI 3.141592653589793
    #define SKY_START 0.3

    void main() {
        vec3 d = normalize(vDirection);
        // Sous l'horizon (au-delà du bord du terrain, vu d'altitude) : ciel en miroir, pour couvrir tout l'horizon
        float elevation = asin(clamp(abs(d.y), 0.0, 1.0));
        // Image équirectangulaire de l'hémisphère : bas = horizon, haut = zénith
        // Le bas du panorama photographié contient des collines (silhouettes 2D) : on ne garde que le ciel
        // au-dessus d'elles (SKY_START), étiré jusqu'à l'horizon. Le relief 3D du jeu fait le reste.
        float v = SKY_START + (1.0 - SKY_START) * clamp(elevation / (0.5 * PI), 0.0, 1.0);
        vec2 uv = vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, v);
        vec3 stars = texture2D(uMap, uv).rgb * uBrightness;
        // Étoiles jusqu'à l'horizon ; légère brume au ras de l'horizon seulement
        vec3 color = mix(stars, uHorizon, 0.45 * (1.0 - smoothstep(0.0, 0.06, abs(d.y))));
        // Lune : disque de la sphère éclairée par le Soleil (phase), lumière cendrée sur la partie sombre, halo
        vec3 m = normalize(uMoonDir);
        float moonUp = smoothstep(-0.01, 0.01, m.y) * step(0.0, d.y);
        vec3 u = normalize(cross(m, abs(m.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 w = cross(u, m);
        vec2 p = vec2(dot(d, u), dot(d, w)) / uMoonRadius;
        float r2 = dot(p, p);
        float front = step(0.0, dot(d, m));
        if (r2 < 1.4 && front > 0.0) {
            vec3 n = p.x * u + p.y * w - sqrt(max(1.0 - r2, 0.0)) * m;
            float lit = smoothstep(-0.08, 0.08, dot(n, normalize(uSunDir)));
            vec3 moon = vec3(1.0, 0.97, 0.9) * (0.02 + 1.6 * lit);
            color = mix(color, moon, (1.0 - smoothstep(0.85, 1.0, r2)) * moonUp);
        }
        float gap = max(sqrt(r2) - 1.0, 0.0) * uMoonRadius;
        color += front * moonUp * uMoonGlow * exp(-gap / 0.05) * vec3(0.55, 0.6, 0.7);
        color += uFlash * vec3(0.6, 0.65, 0.8);
        gl_FragColor = vec4(color, uOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

// Étoiles du catalogue : points ronds, taille et éclat selon la magnitude, couleur selon la température, éteintes au ras
// de l'horizon (extinction atmosphérique)
const starVertexShader = /* glsl */`
    attribute float aMagnitude;
    attribute vec3 aColor;
    uniform float uPixelRatio;
    uniform float uOpacity;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vec3 direction = normalize(world.xyz - cameraPosition);
        float horizon = smoothstep(-0.005, 0.09, direction.y);
        gl_PointSize = clamp(3.9 - 0.45 * aMagnitude, 1.6, 4.8) * uPixelRatio;
        vAlpha = clamp(1.15 - 0.17 * aMagnitude, 0.3, 1.0) * horizon * uOpacity;
        vColor = aColor;
        gl_Position = projectionMatrix * viewMatrix * world;
        gl_Position.z = gl_Position.w * 0.999999;   // (au fond, devant le dôme)
    }
`;
const starFragmentShader = /* glsl */`
    uniform float uBrightness;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * uBrightness, vAlpha * (1.0 - smoothstep(0.35, 1.0, r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

// Couleur d'un corps noir (approximation de T. Helland, 1 000 à 40 000 K), éclaircie vers le blanc comme à l'œil nu
export function starColor(kelvin) {
    const t = kelvin / 100;
    const clamp = (x) => Math.min(255, Math.max(0, x)) / 255;
    const r = t <= 66 ? 1 : clamp(329.698727446 * Math.pow(t - 60, -0.1332047592));
    const g = t <= 66 ? clamp(99.4708025861 * Math.log(t) - 161.1195681661) : clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492));
    const b = t >= 66 ? 1 : t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307);
    return [r, g, b].map((c) => 0.45 + 0.55 * c);
}

class NightSky {
    constructor({ radius = 2400 } = {}) {
        // Carte des étoiles (1,2 Mo) : téléchargée la première fois qu'il fait nuit (voir setVisibility), pas au lancement
        this.material = new ShaderMaterial({
            uniforms: {
                uMap: { value: null },
                uHorizon: { value: new Color(0x0b1a2e) },
                uBrightness: { value: 0.07 },   // (0,85 avant le lot 15 : le catalogue donne désormais les étoiles, le panorama une lueur)
                uOpacity: { value: 1 },
                uFlash: { value: 0 },
                uMoonDir: { value: new Vector3(0, -1, 0) },
                uSunDir: { value: new Vector3(0, -1, 0) },
                uMoonRadius: { value: MOON_RADIUS },
                uMoonGlow: { value: 0 },
            },
            vertexShader,
            fragmentShader,
            side: BackSide,
            depthWrite: false,
            transparent: true,
            fog: false,
        });
        this.mesh = new Mesh(new SphereGeometry(radius, 64, 32), this.material);
        this.mesh.renderOrder = -1;     // dessiné en premier, derrière tout le reste
        this.mesh.frustumCulled = false;
        this.mesh.visible = false;

        // Étoiles : groupe tourné par la matrice du ciel (repère équatorial -> monde), enfant du dôme (suit la caméra)
        const count = STARS.length / STAR_FIELDS;
        const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3), magnitudes = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            const [ra, dec, magnitude, kelvin] = STARS.subarray(i * STAR_FIELDS, i * STAR_FIELDS + 4);
            const v = equatorialVector(ra, dec);
            positions.set(v.map((c) => c * radius * 0.95), i * 3);
            colors.set(starColor(kelvin), i * 3);
            magnitudes[i] = magnitude;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setAttribute('aColor', new Float32BufferAttribute(colors, 3));
        geometry.setAttribute('aMagnitude', new Float32BufferAttribute(magnitudes, 1));
        this.starMaterial = new ShaderMaterial({
            uniforms: { uPixelRatio: { value: 1 }, uOpacity: { value: 1 }, uBrightness: { value: 2.2 } },
            vertexShader: starVertexShader,
            fragmentShader: starFragmentShader,
            blending: AdditiveBlending,
            depthWrite: false,
            transparent: true,
            fog: false,
        });
        this.stars = new Points(geometry, this.starMaterial);
        this.stars.frustumCulled = false;
        this.stars.renderOrder = -0.5;   // après le dôme, avant tout le reste
        this.stars.onBeforeRender = (renderer) => { this.starMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio(); };
        this.sky = new Group();
        this.sky.matrixAutoUpdate = false;
        this.sky.add(this.stars);
        this.mesh.add(this.sky);
        this.state = null;
    }

    // visibility : 0 = invisible (jour), 1 = nuit claire
    // Panorama chargé d'avance (écran de chargement) : passer à la nuit en vol ne le télécharge plus à ce moment-là
    preload() {
        this.material.uniforms.uMap.value ??= loadTexture('ciel', NIGHT_SKY, (map) => { map.colorSpace = SRGBColorSpace; });
        return this.material.uniforms.uMap.value;
    }

    setVisibility(visibility, horizonColor) {
        if (visibility > 0) this.preload();
        this.mesh.visible = visibility > 0;
        this.material.uniforms.uOpacity.value = visibility;
        this.starMaterial.uniforms.uOpacity.value = visibility;
        if (horizonColor !== undefined) this.material.uniforms.uHorizon.value.set(horizonColor);
    }

    // Ciel d'une date (skyAt d'Ephemeris.js) : étoiles tournées, Lune et Soleil placés
    setSky(sky) {
        const m = sky.matrix;
        this.sky.matrix.copy(new Matrix4().set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1));
        this.sky.matrixWorldNeedsUpdate = true;
        const uniforms = this.material.uniforms;
        uniforms.uMoonDir.value.fromArray(sky.moon.direction);
        uniforms.uSunDir.value.fromArray(sky.sun.direction);
        uniforms.uMoonGlow.value = 0.35 * sky.moon.illuminated;
        this.state = sky;
    }

    update(camera) {
        this.mesh.position.copy(camera.position);
    }
}

export { NightSky };
