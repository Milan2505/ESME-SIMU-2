import {
    Color,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    PlaneGeometry,
    ShaderMaterial,
    SRGBColorSpace,
    UniformsLib,
    UniformsUtils
} from 'three';
import { loadTexture } from './Loading.js';
import { createCloudField, densityAt, FIELD } from './CloudField.js';

// 4 "bouffées" du pack Smoke Particle Assets de Kenney (CC0), regroupées en 2x2
const PUFF_ATLAS = 'asset/textures/cloud_puffs.png';

const vertexShader = /* glsl */`
    attribute vec3 aOffset;
    attribute float aSize;
    attribute float aShade;
    attribute float aTile;
    attribute float aRotation;
    attribute float aRank;
    attribute float aLod;
    attribute float aLight;
    attribute float aOpacity;
    uniform float uCoverage;
    uniform float uDetail;
    uniform float uWrap;
    uniform float uSeeThrough;
    varying vec2 vUv;
    varying float vShade;
    varying float vAlpha;
    varying float vLight;
    #include <fog_pars_vertex>

    void main() {
        // Bouffée inutile (nuage absent avec cette couverture, ou retirée par le réglage de qualité) :
        // placée hors de l'écran, aucun pixel n'est calculé
        if (aRank > uCoverage || aLod > uDetail) {
            gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
            vAlpha = 0.0;
            return;
        }
        // Moins de bouffées : chacune un peu plus grosse pour garder des nuages pleins
        float size = aSize * mix(1.35, 1.0, uDetail);

        // Billboard : le quad fait toujours face à la caméra
        vec4 mvPosition = modelViewMatrix * vec4(aOffset, 1.0);
        float c = cos(aRotation), s = sin(aRotation);
        mvPosition.xy += mat2(c, s, -s, c) * position.xy * size;

        vec2 tile = vec2(mod(aTile, 2.0), floor(aTile / 2.0));
        vUv = (uv + tile) * 0.5;
        // Bas de chaque bouffée un peu plus sombre (volume)
        vShade = aShade * (0.75 + 0.25 * uv.y);
        vLight = aLight;
        // Les bouffées s'effacent quand on passe au travers, et selon la couverture nuageuse
        float dist = -mvPosition.z;
        vAlpha = smoothstep(size * 0.15, size * 0.8, dist) * aOpacity;
        // Nuages qui suivent la caméra (voir _sort) : effacés vers le bord de leur zone, avant d'y être replacés
        vAlpha *= 1.0 - smoothstep(uWrap * 0.85, uWrap, distance(aOffset.xz, cameraPosition.xz));
        // Vue d'ensemble du choix de départ (caméra en altitude) : nuages sous la caméra effacés, le terrain reste visible
        vAlpha *= 1.0 - uSeeThrough * (1.0 - smoothstep(cameraPosition.y - 80.0, cameraPosition.y + 20.0, aOffset.y));

        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`;

const fragmentShader = /* glsl */`
    uniform sampler2D uMap;
    uniform vec3 uLight;
    uniform vec3 uDark;
    uniform float uOpacity;
    uniform float uBrightness;
    uniform float uStyle;
    uniform vec3 uSunColor;
    uniform vec3 uSkyColor;
    uniform vec3 uGroundColor;
    varying vec2 vUv;
    varying float vShade;
    varying float vAlpha;
    varying float vLight;
    #include <fog_pars_fragment>

    void main() {
        // Bouffées plus opaques (nuages denses) : renforce les zones semi-transparentes, garde les bords doux
        float a = texture2D(uMap, vUv).a;
        float alpha = (1.0 - (1.0 - a) * (1.0 - a)) * vAlpha * uOpacity;
        if (alpha < 0.01) discard;
        if (uStyle > 0.5) {
            // Niveau léger : soleil (côté éclairé du nuage, couleur et intensité de la lumière du soleil) et ciel (au-dessus
            // et en dessous), mêmes données que les nuages volumiques
            vec3 sky = mix(uGroundColor, uSkyColor, vShade);
            vec3 sun = uSunColor * (0.18 + 0.82 * vLight) * mix(0.3, 1.0, vShade);
            gl_FragColor = vec4(sky + sun, alpha);
        } else {
            gl_FragColor = vec4(mix(uDark, uLight, vShade) * uBrightness, alpha);
        }
        #include <colorspace_fragment>
        #include <fog_fragment>
    }
`;

// Nuages "volumétriques" : chaque nuage est un amas de bouffées en forme de cumulus. Nuages et bouffées viennent du
// champ de la partie (CloudField.js : graine partagée, jamais du réglage de qualité) ; le réglage ne choisit que la part
// des bouffées dessinées
class Clouds {
    // baseOffset : altitude du terrain de référence de la carte (voir CloudField.createCloudField)
    constructor({ seed = 1, baseOffset = 0 } = {}) {
        this._fieldOptions = { baseOffset };
        // Les nuages couvrent toute la carte sans être plus nombreux : un carré de 2 × radius, répété comme un pavage ;
        // chaque nuage est dessiné dans la copie la plus proche de la caméra
        this.radius = FIELD.radius;
        const geometry = new InstancedBufferGeometry();
        geometry.copy(new PlaneGeometry(1, 1));
        const map = loadTexture('ciel', PUFF_ATLAS, (texture) => { texture.colorSpace = SRGBColorSpace; });

        this.material = new ShaderMaterial({
            uniforms: UniformsUtils.merge([UniformsLib.fog, {
                uMap: { value: null },
                uLight: { value: new Color(0xffffff) },
                uDark: { value: new Color(0x8f9bb0) },
                uOpacity: { value: 1 },
                uBrightness: { value: 1 },   // > 1 avec le tone mapping (rendu HDR)
                uCoverage: { value: 0.5 },
                uDetail: { value: 1 },       // part des bouffées dessinées (réglage de qualité)
                uWrap: { value: this.radius },
                uSeeThrough: { value: 0 },   // 1 : nuages sous la caméra effacés (vue d'ensemble du choix de départ)
                uStyle: { value: 0 },        // 0 : couleurs de la météo (niveau coupé) ; 1 : éclairés (niveau léger)
                uSunColor: { value: new Color(1, 1, 1) },
                uSkyColor: { value: new Color(0.4, 0.5, 0.6) },
                uGroundColor: { value: new Color(0.2, 0.2, 0.2) },
            }]),
            vertexShader,
            fragmentShader,
            transparent: true,
            depthWrite: false,
            fog: true,
        });
        this.material.uniforms.uMap.value = map;

        this.mesh = new Mesh(geometry, this.material);
        this.mesh.name = 'bouffees-nuages';   // (nom relevé par les bancs de mesure des images)
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 1;

        this._order = [];
        this._frame = 0;
        this._coverage = 0.5;
        this._detail = 1;
        this._camera = { x: 0, y: 0, z: 0 };
        this._sun = { x: 0, y: 1, z: 0 };
        this.style = 'coupe';
        this.setSeed(seed);
    }

    // Graine de la partie (la même pour tous ses joueurs) : nuages tirés à nouveau
    setSeed(seed) {
        if (this.field?.seed === seed) return;
        this.field = createCloudField(seed, this._fieldOptions);
        this.clouds = this.field.clouds;
        this.puffs = this.field.puffs;
        const geometry = this.mesh.geometry, count = this.puffs.length;
        // Tableaux des instances agrandis si cette graine donne plus de bouffées
        if (!geometry.attributes.aOffset || geometry.attributes.aOffset.count < count) {
            const capacity = Math.ceil(count * 1.15);
            const attributes = { aOffset: 3, aSize: 1, aShade: 1, aTile: 1, aRotation: 1, aRank: 1, aLod: 1, aLight: 1, aOpacity: 1 };
            for (const [name, size] of Object.entries(attributes)) {
                const attribute = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
                attribute.setUsage(DynamicDrawUsage);
                geometry.setAttribute(name, attribute);
            }
            this._distances = new Float32Array(capacity);
        }
        this._resort();
    }

    // couverture : 0 = ciel dégagé, 1 = ciel bien nuageux, 4 = maximum (météo Jour à 100 %) ; couleurs éclairée / ombre
    setWeather({ coverage, light, dark, opacity = 1, brightness = 2 }) {
        this.material.uniforms.uCoverage.value = coverage;
        this._coverage = coverage;
        this._resort();
        this.material.uniforms.uLight.value.set(light);
        this.material.uniforms.uDark.value.set(dark);
        this.material.uniforms.uOpacity.value = opacity;
        this.material.uniforms.uBrightness.value = brightness;
    }

    // Couleurs éclairée / ombre (changées en cours de vol : au-dessus de la nappe nuageuse, plein soleil)
    setColors(light, dark) {
        this.material.uniforms.uLight.value.copy(light);
        this.material.uniforms.uDark.value.copy(dark);
    }

    // Rendu des nuages (réglage) : 'coupe' (couleurs de la météo), 'leger' (bouffées éclairées), 'complet' (bouffées
    // cachées : nuages volumiques de Graphics, volumetric = vrai quand ils sont dessinés)
    setStyle(style, volumetric = false) {
        this.style = style;
        this.volumetric = style === 'complet' && volumetric;
        this.material.uniforms.uStyle.value = style === 'coupe' ? 0 : 1;
        this.mesh.visible = this._detail > 0 && !this.volumetric;
        if (this.mesh.visible && this._camera) this._resort();   // (liste tenue à jour seulement quand elles sont dessinées)
    }

    // Soleil (direction) et lumières du niveau léger : soleil reçu, ciel au-dessus et en dessous des nuages
    setLighting(sunDirection, sun, sky, ground) {
        const u = this.material.uniforms;
        u.uSunColor.value.setRGB(sun.x, sun.y, sun.z);
        u.uSkyColor.value.setRGB(sky.x, sky.y, sky.z);
        u.uGroundColor.value.setRGB(ground.x, ground.y, ground.z);
        const s = this._sun;
        if (Math.abs(s.x - sunDirection.x) + Math.abs(s.y - sunDirection.y) + Math.abs(s.z - sunDirection.z) > 0.01) {
            this._sun = { x: sunDirection.x, y: sunDirection.y, z: sunDirection.z };
            this._resort();
        }
    }

    // Qualité des nuages : 0 = pas de nuages, 0 -> 1 = part des bouffées dessinées
    setDetail(detail) {
        this.mesh.visible = detail > 0 && !this.volumetric;
        this.material.uniforms.uDetail.value = detail;
        this._detail = detail;
        this._resort();
    }

    // Vue d'ensemble du choix de départ : nuages sous la caméra effacés (le terrain choisi reste visible)
    setSeeThrough(enabled) {
        this.material.uniforms.uSeeThrough.value = enabled ? 1 : 0;
    }

    // Densité du nuage à la position donnée (0 = dehors, 1 = au cœur), pour le "jour blanc" : données de la partie, quel
    // que soit le réglage (nuages non dessinés compris : même brouillard dans le nuage pour tous les joueurs)
    densityAt(position) {
        if (this.material.uniforms.uSeeThrough.value) return 0; // vue d'ensemble du choix de départ : pas de "jour blanc"
        return densityAt(this.field, this.material.uniforms.uCoverage.value, position.x, position.y, position.z);
    }

    update(camera) {
        // Tri du plus loin au plus proche (transparence correcte), pas à chaque image ; rien quand les bouffées ne sont pas
        // dessinées (nuages volumiques, nuages désactivés : avant, 3 000 à 12 700 bouffées triées et réécrites quand même)
        if (!this.mesh.visible) return;
        if (this._frame++ % 10 === 0) {
            this._sort(camera.position.x, camera.position.y, camera.position.z);
        }
    }

    // Couverture ou qualité changée : nouvelle liste des bouffées dessinées
    _resort() {
        const c = this._camera;
        this._sort(c.x, c.y, c.z);
    }

    _sort(cx, cy, cz) {
        const { puffs, _order: order, _distances: distances } = this;
        this._camera = { x: cx, y: cy, z: cz };
        // Copie de chaque nuage la plus proche de la caméra (décalage d'un nombre entier de côtés du pavage)
        const span = 2 * this.radius;
        for (const c of this.clouds) {
            c.sx = Math.round((cx - c.x) / span) * span;
            c.sz = Math.round((cz - c.z) / span) * span;
        }
        // Seules les bouffées visibles (couverture, qualité) sont triées et dessinées
        order.length = 0;
        for (let i = 0; i < puffs.length; i++) {
            const p = puffs[i];
            if (p.cloud.rank > this._coverage || p.lod > this._detail) continue;
            const c = p.cloud;
            distances[i] = (c.x + p.dx + c.sx - cx) ** 2 + (c.y + p.dy - cy) ** 2 + (c.z + p.dz + c.sz - cz) ** 2;
            order.push(i);
        }
        this.mesh.geometry.instanceCount = order.length;
        order.sort((a, b) => distances[b] - distances[a]);

        const attr = this.mesh.geometry.attributes;
        for (let i = 0; i < order.length; i++) {
            const p = puffs[order[i]];
            const c = p.cloud;
            const offset = attr.aOffset.array;   // (trois écritures : pas de tableau par bouffée)
            offset[i * 3] = c.x + p.dx + c.sx;
            offset[i * 3 + 1] = c.y + p.dy;
            offset[i * 3 + 2] = c.z + p.dz + c.sz;
            attr.aSize.array[i] = p.size;
            attr.aShade.array[i] = p.shade;
            attr.aTile.array[i] = p.tile;
            attr.aRotation.array[i] = p.rotation;
            attr.aRank.array[i] = p.cloud.rank;
            attr.aLod.array[i] = p.lod;
            // Côté du nuage tourné vers le soleil (centre vertical du nuage : base + 0,4 ry, comme la densité du jeu)
            const nx = p.dx / c.rx, ny = (p.dy - c.ry * 0.4) / c.ry, nz = p.dz / c.rz, nl = Math.hypot(nx, ny, nz) || 1;
            const s = this._sun;
            attr.aLight.array[i] = Math.pow(Math.max(0, 0.5 + 0.5 * (nx * s.x + ny * s.y + nz * s.z) / nl), 1.5);
            attr.aOpacity.array[i] = c.opacity;
        }
        for (const name in attr) {
            if (name.startsWith('a')) attr[name].needsUpdate = true;
        }
    }
}

export { Clouds };
