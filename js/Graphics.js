import {
    ACESFilmicToneMapping,
    NeutralToneMapping,
    BackSide,
    Color,
    DataTexture,
    DepthTexture,
    CubeCamera,
    DirectionalLight,
    HalfFloatType,
    MathUtils,
    Mesh,
    OrthographicCamera,
    NearestFilter,
    PCFSoftShadowMap,
    RepeatWrapping,
    RedFormat,
    Scene,
    ShaderChunk,
    ShaderMaterial,
    SphereGeometry,
    UnsignedByteType,
    UnsignedShortType,
    Vector2,
    Vector3,
    Vector4,
    WebGLCubeRenderTarget,
    WebGLRenderTarget
} from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AtmosphereRenderer, SKY_DOME_SHADER, shareAtmosphere } from './AtmosphereRenderer.js';
import { sunTransmittance } from './SkyAtmosphere.js';
import { SkyEnvironment, AutoExposurePass, AOPass, AO_APPLY_GLSL } from './Lighting.js';
import { blueNoise } from './BlueNoise.js';
import { VolumetricCloudsPass } from './VolumetricClouds.js';
import { TemporalAAPass } from './TemporalAA.js';
import { offFrameWork } from './OffFrameWork.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OVERLAY_LAYER, overlayRoots, isHud, HUD_UNIFORMS } from './Overlay.js';
import { OutputProbePass } from './OutputProbe.js';

// Objets dessinés après les nuages volumiques (voir Overlay.js) : un seul rendu par image, sur une racine factice dont
// les enfants sont les objets marqués (ils restent à leur place dans la scène : matrices déjà à jour, rien n'est
// déplacé), sur la cible de la scène, sans effacement, avec sa profondeur. Brouillard et environnement de la scène.
class OverlayPass extends Pass {
    constructor(scene, camera) {
        super();
        this.scene = scene;
        this.camera = camera;
        this.needsSwap = false;
        // (une Scene, pas un Object3D : three.js remplaçait la racine par une scène vide, sans brouillard ni environnement ;
        // fumées, feux et halos restaient nets à travers le brouillard, audit du 01/12/2026)
        this._root = new Scene();
        this._root.background = null;
        this._root.matrixWorldAutoUpdate = false;   // (sinon three.js recalculerait les objets dans le repère de la racine)
        this._root.layers.set(OVERLAY_LAYER);
        this._lights = [];
        this._lightsAge = Infinity;
        this.skipHud = false;   // (HUD du F-15 dessiné par HudPass, après le lissage temporel : voir Overlay.js)
    }

    // Lumières de la scène comme la passe de la scène les voit (visibles, elles et leurs parents ; sur un calque de la
    // caméra), passées aussi à cette passe. Sans elles, chaque matière éclairée dessinée ici (vitres et verres des
    // instruments en vue cabine, HUD) avait une autre variante de programme que dans la scène (aucune lumière dans sa
    // clé), compilée à son premier dessin : 100 à 250 ms au premier passage en cabine (docs/images-premier-vol.md, cause
    // B), et ces matières étaient dessinées sans soleil. Liste refaite toutes les 300 images (les lumières n'arrivent
    // qu'au chargement des appareils et des aérodromes) ; visibilité relue à chaque image (quelques lumières)
    _sceneLights(mask) {
        if (++this._lightsAge > 300) {
            this._lightsAge = 0;
            this._lights.length = 0;
            this.scene.traverse((object) => { if (object.isLight) this._lights.push(object); });
        }
        const lights = [];
        for (const light of this._lights) {
            if ((light.layers.mask & mask) === 0) continue;
            let node = light;
            while (node && node !== this.scene && node.visible) node = node.parent;
            if (node === this.scene) lights.push(light);
        }
        return lights;
    }

    render(renderer, writeBuffer, readBuffer) {
        let shown = overlayRoots(this.scene);
        if (this.skipHud) shown = shown.filter((object) => !isHud(object));
        if (!shown.length) return;
        const root = this._root, camera = this.camera;
        // (lumières posées sur la racine comme les objets marqués, sans changer de parent ; vues par la caméra, réglée sur le
        // calque des objets marqués, par ce calque ajouté le temps du rendu ; leurs enfants n'y sont pas)
        const lights = this._sceneLights(camera.layers.mask);
        const lightMasks = lights.map((light) => light.layers.mask);
        for (const light of lights) light.layers.enable(OVERLAY_LAYER);
        root.children = lights.length ? [...lights, ...shown] : shown;
        root.fog = this.scene.fog;
        root.environment = this.scene.environment;
        const mask = camera.layers.mask, autoClear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
        camera.layers.set(OVERLAY_LAYER);
        renderer.autoClear = false;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(readBuffer);
        try {
            renderer.render(root, camera);
        } finally {
            camera.layers.mask = mask;
            renderer.autoClear = autoClear;
            renderer.shadowMap.autoUpdate = shadows;
            root.children = [];
            lights.forEach((light, i) => { light.layers.mask = lightMasks[i]; });
        }
    }
}

// HUD du F-15 et symbologie des armes, quand le lissage temporel est actif (voir Overlay.js, markHud) : après la passe TAA,
// le halo et la mesure de l'exposition, avant la sonde et la passe finale (qui leur applique exposition et tone mapping
// comme avant : même luminosité, mélange en lumière linéaire). Caméra sans décalage (Graphics.render la remet avant),
// hors de l'historique du TAA : l'image lissée (cible de la passe TAA, son historique de l'image suivante) est copiée dans
// la seconde cible du composeur, libre (writeBuffer), le HUD dessiné dessus, et la suite lit cette cible. Montants de la
// cabine : profondeur de la scène testée dans le shader du HUD. Coût : une copie plein écran et le HUD, en cabine du
// F-15 seulement (rien à dessiner : rien de fait).
const COPY_SHADER = {
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() { gl_FragColor = texture2D(tDiffuse, vUv); }`,
};
export class HudPass extends Pass {
    constructor(scene, camera) {
        super();
        this.scene = scene;
        this.camera = camera;
        this.needsSwap = false;
        this.active = false;          // (Graphics.render : lissage temporel actif)
        this.depthTexture = null;
        this.composer = null;
        this.taa = null;
        this._root = new Scene();
        this._root.background = null;
        this._root.matrixWorldAutoUpdate = false;
        this._root.layers.set(OVERLAY_LAYER);
        this._copy = new FullScreenQuad(new ShaderMaterial({ ...COPY_SHADER, uniforms: { tDiffuse: { value: null } }, depthTest: false, depthWrite: false }));
        this._materials = [];
    }

    render(renderer, writeBuffer, readBuffer) {
        if (!this.active || !this.depthTexture) return;
        const shown = overlayRoots(this.scene).filter(isHud);
        if (!shown.length) return;
        renderer.setRenderTarget(writeBuffer);
        this._copy.material.uniforms.tDiffuse.value = readBuffer.texture;
        this._copy.render(renderer);
        // (caméra sans le décalage d'une fraction de pixel du lissage temporel, remise ici : la passe TAA est passée)
        this.taa?.restoreCamera();
        const root = this._root, camera = this.camera;
        root.children = shown;
        HUD_UNIFORMS.uHudDepth.value = 1;
        HUD_UNIFORMS.tHudDepth.value = this.depthTexture;
        HUD_UNIFORMS.uHudSize.value = { x: writeBuffer.width, y: writeBuffer.height };
        // (la cible du HUD n'a pas la profondeur de la scène : test fait dans le shader)
        const materials = this._materials;
        materials.length = 0;
        for (const object of shown) object.traverse((child) => { if (child.material) materials.push([child.material, child.material.depthTest]); });
        for (const [material] of materials) material.depthTest = false;
        const mask = camera.layers.mask, autoClear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
        camera.layers.set(OVERLAY_LAYER);
        renderer.autoClear = false;
        renderer.shadowMap.autoUpdate = false;
        try {
            renderer.render(root, camera);
        } finally {
            HUD_UNIFORMS.uHudDepth.value = 0;
            // (profondeur de la scène lue ici seulement : gardée par les matières du HUD, three.js la recréait à leur
            // dessin suivant par OverlayPass, une fois détachée de la cible et libérée, voir Graphics._resetSceneTarget)
            HUD_UNIFORMS.tHudDepth.value = null;
            for (const [material, test] of materials) material.depthTest = test;
            camera.layers.mask = mask;
            renderer.autoClear = autoClear;
            renderer.shadowMap.autoUpdate = shadows;
            root.children = [];
        }
        // (la suite, sonde et passe finale, lit l'image avec le HUD ; Graphics.render remet la cible de la scène ensuite)
        if (this.composer) this.composer.readBuffer = writeBuffer;
    }

    // Premier dessin de la copie fait d'avance (WorldLoading.drawOnce : hangar, écran de chargement), dans la petite cible
    // du préchauffage (jamais montrée), source vide (la cible ne peut pas être lue et écrite à la fois). Compilée d'avance
    // seulement (precompilePasses), elle était encore dessinée pour la première fois au premier passage en cabine du F-15
    // (+30,6 s, Ville, ordinateur, Ultra ; US-014)
    warm(renderer, target) {
        if (!this.taa?.enabled) return;
        const previous = renderer.getRenderTarget(), uniform = this._copy.material.uniforms.tDiffuse;
        uniform.value = null;
        renderer.setRenderTarget(target);
        try {
            this._copy.render(renderer);
        } finally {
            renderer.setRenderTarget(previous);
        }
    }

    dispose() {
        this._copy.dispose();
        this._copy.material.dispose();
    }
}

// Pixel aberrant de la scène (rendu HDR en demi-flottants) : un reflet extrême peut dépasser leur limite (infini), un
// calcul dégénéré donner NaN. Le flou du halo l'étalait sur une grande zone, que la passe finale rendait noire : éclairs
// noirs par moments. Valeurs plafonnées (sous Direct3D, clamp ramène aussi un NaN dans les bornes ; isnan n'existe pas
// dans le shader de la passe finale, et le compilateur peut le supprimer)
const SANITIZE = 'clamp(%s, 0.0, 64.0)';
const sanitize = (expr) => SANITIZE.replaceAll('%s', expr);
// Entrée du halo : NaN et infinis remis à zéro de façon sûre. Sur iPad (GPU Apple, Metal), clamp ne ramène pas un NaN
// dans les bornes (sous Direct3D, si) et le compilateur, qui suppose qu'il n'y a jamais de NaN, retire aussi isnan ou
// x != x : le halo étalait alors du noir sur tout le ciel (virage engagé). Test sur les bits du nombre (exposant tout à
// 1 : NaN ou infini), que le compilateur ne peut pas retirer. Shader du halo en GLSL ES 3.0 (ShaderMaterial, WebGL 2) :
// floatBitsToUint existe (pas dans la passe finale, en GLSL ES 1.0 : là, clamp comme avant, le halo y arrive propre)
const SANITIZE_GLSL = /* glsl */`
    float sanitizeHdr1(float v) {
        return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u ? 0.0 : clamp(v, 0.0, 64.0);
    }
    vec3 sanitizeHdr(vec3 c) {
        return vec3(sanitizeHdr1(c.r), sanitizeHdr1(c.g), sanitizeHdr1(c.b));
    }`;

// Halo lumineux (bloom) dont le résultat reste dans sa propre texture (quart de résolution) : il est ajouté
// à l'image dans la passe finale. L'original le recollait dans la texture de la scène (multi-échantillonnée) :
// une passe plein écran en MSAA 4x et une seconde résolution MSAA à chaque image.
class BloomPass extends UnrealBloomPass {
    constructor(...args) {
        super(...args);
        const material = this.materialHighPassFilter;
        material.fragmentShader = material.fragmentShader.replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;
            ${SANITIZE_GLSL}`).replace('vec4 texel = texture2D( tDiffuse, vUv );',
            `vec4 texel = texture2D( tDiffuse, vUv );
            texel.rgb = sanitizeHdr(texel.rgb);`);
        material.needsUpdate = true;
    }

    get texture() {
        return this.renderTargetsHorizontal[0].texture;
    }

    render(renderer, writeBuffer, readBuffer) {
        renderer.getClearColor(this._oldClearColor);
        this.oldClearAlpha = renderer.getClearAlpha();
        const oldAutoClear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.setClearColor(this.clearColor, 0);

        // 1. Zones lumineuses
        this.highPassUniforms.tDiffuse.value = readBuffer.texture;
        this.highPassUniforms.luminosityThreshold.value = this.threshold;
        this.fsQuad.material = this.materialHighPassFilter;
        renderer.setRenderTarget(this.renderTargetBright);
        renderer.clear();
        this.fsQuad.render(renderer);

        // 2. Flou à résolutions décroissantes
        let input = this.renderTargetBright;
        for (let i = 0; i < this.nMips; i++) {
            const material = this.separableBlurMaterials[i];
            this.fsQuad.material = material;
            material.uniforms.colorTexture.value = input.texture;
            material.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
            renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
            renderer.clear();
            this.fsQuad.render(renderer);
            material.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
            material.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
            renderer.setRenderTarget(this.renderTargetsVertical[i]);
            renderer.clear();
            this.fsQuad.render(renderer);
            input = this.renderTargetsVertical[i];
        }

        // 3. Assemblage des niveaux, dans this.texture
        this.fsQuad.material = this.compositeMaterial;
        this.compositeMaterial.uniforms.bloomStrength.value = this.strength;
        this.compositeMaterial.uniforms.bloomRadius.value = this.radius;
        this.compositeMaterial.uniforms.bloomTintColors.value = this.bloomTintColors;
        renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
        renderer.clear();
        this.fsQuad.render(renderer);

        renderer.setClearColor(this._oldClearColor, this.oldClearAlpha);
        renderer.autoClear = oldAutoClear;
    }
}

// Passe finale unique : halo + étalonnage (vignettage, saturation, voile rouge du décrochage) + tone mapping
// et sRGB (OutputPass), puis tramage. Une seule passe plein écran au lieu de trois.
// Tramage (02/12/2026) : l'image sort en 8 bits par canal ; un dégradé lent (ciel, brume, dessous des nuages) n'y a que
// quelques dizaines de niveaux, d'où des marches, des bandes horizontales sur le ciel et la brume. Bruit bleu (BlueNoise.js,
// 64 × 64, fixe à l'écran : rien ne bouge d'une image à l'autre) ajouté après le passage en sRGB, juste avant
// l'arrondi : densité triangulaire de ±1 niveau (différence de deux lectures du tableau), qui efface les marches sans
// laisser de motif. Mesure : tools/scintillement.mjs (marches du ciel, netteté du sol)
export const DITHER_SIZE = 64;
export const DITHER_GLSL = /* glsl */`
    {
        // (passe en GLSL ES 1.0 : tableau répété, lu au plus proche, au centre des texels)
        vec2 q = gl_FragCoord.xy / ${DITHER_SIZE}.0;
        float a = texture2D(tDither, q).r, b = texture2D(tDither, q + 0.5).r;
        gl_FragColor.rgb += (a - b) / 255.0;
    }`;
export class FinalPass extends OutputPass {
    constructor(bloomTexture) {
        super();
        Object.assign(this.uniforms, {
            tAO: { value: null },
            uAO: { value: 0 },              // force de l'occlusion ambiante (0 : coupée)
            uAOTexel: { value: new Vector2(1, 1) },
            tCloudsT: { value: null },      // nuages volumiques de cette image (alpha : ce qu'ils laissent voir de la scène)
            uCloudsT: { value: 0 },         // 1 : nuages volumiques dessinés cette image
            tExposure: { value: null },
            uAutoExposure: { value: 0 },    // 0 : exposition fixe ; 1 : automatique (luminance adaptée, voir Lighting.js)
            tBloom: { value: bloomTexture },
            uBloom: { value: 1 },          // 0 : halo désactivé
            uVignette: { value: 0.35 },    // assombrissement des bords
            uSaturation: { value: 1.1 },
            uAlarm: { value: 0 },          // 0 -> 1 : intensité du voile rouge
            tDither: { value: null },      // tramage : bruit bleu (rangs de 0 à 1)
        });
        const dither = new DataTexture(blueNoise(DITHER_SIZE), DITHER_SIZE, DITHER_SIZE, RedFormat, UnsignedByteType);
        dither.wrapS = dither.wrapT = RepeatWrapping;
        dither.magFilter = dither.minFilter = NearestFilter;
        dither.generateMipmaps = false;
        dither.needsUpdate = true;
        this.uniforms.tDither.value = dither;
        this.material.fragmentShader = this.material.fragmentShader
            .replace('uniform sampler2D tDiffuse;', /* glsl */`uniform sampler2D tDiffuse;
                ${AO_APPLY_GLSL}
                uniform sampler2D tExposure;
                uniform float uAutoExposure;
                uniform sampler2D tBloom;
                uniform float uBloom;
                uniform float uVignette;
                uniform float uSaturation;
                uniform float uAlarm;
                uniform sampler2D tDither;`)
            .replace('gl_FragColor = texture2D( tDiffuse, vUv );', /* glsl */`gl_FragColor = texture2D( tDiffuse, vUv );
                gl_FragColor.rgb = ${sanitize('gl_FragColor.rgb')};
                // Occlusion ambiante (Lighting.js, AO_APPLY_GLSL) ; avec le lissage temporel, appliquée par la passe TAA
                if (uAO > 0.0) gl_FragColor.rgb *= aoFactor(gl_FragColor.rgb, vUv);
                // Exposition automatique : clé / luminance moyenne adaptée, bornée (cabine sombre, coucher de soleil)
                if (uAutoExposure > 0.0) {
                    float adapted = exp(texture2D( tExposure, vec2(0.5) ).r);
                    gl_FragColor.rgb *= clamp(${EXPOSURE_DAY} * pow(${EXPOSURE_REF} / max(adapted, 1e-4), ${EXPOSURE_SLOPE}), ${EXPOSURE_MIN}, ${EXPOSURE_MAX});
                }
                if (uBloom > 0.0) {
                    vec3 bloom = texture2D( tBloom, vUv ).rgb;
                    gl_FragColor.rgb += ${sanitize('bloom')};
                }

                float luma = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
                gl_FragColor.rgb = mix(vec3(luma), gl_FragColor.rgb, uSaturation);
                float edge = smoothstep(0.35, 0.85, length(vUv - 0.5) * 1.4);
                gl_FragColor.rgb *= 1.0 - uVignette * edge;
                gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.8, 0.05, 0.05) * max(luma, 0.4), uAlarm * edge);
                // Image toujours opaque : le canvas est créé avec un canal alpha ; une image où l'alpha de la scène valait 0
                // laissait voir le fond de la page (écran blanc d'une image : clignotement)
                gl_FragColor.a = 1.0;`)
            // (tramage après le tone mapping et le passage en sRGB : à la fin du shader d'OutputPass)
            .replace(/(#ifdef SRGB_TRANSFER[\s\S]*?#endif)(\s*\}\s*)$/, `$1\n${DITHER_GLSL}$2`);
        if (!this.material.fragmentShader.includes('texture2D(tDither, q)')) throw new Error('FinalPass : tramage non posé');
    }
}

// Exposition automatique (éclairage léger et complet), adaptation partielle comme l'oeil ou un appareil photo : facteur
// EXPOSURE_DAY pour la luminance moyenne d'une scène de jour au soleil (EXPOSURE_REF, moyenne logarithmique mesurée en
// jeu : 0,16 à 0,17 au-dessus de la campagne et d'Aix), puis (EXPOSURE_REF / moyenne)^EXPOSURE_SLOPE : une scène 5 fois
// plus sombre (coucher de soleil, 0,033) n'est relevée que de 38 % (×2,5), pas ramenée au plein jour (×9, borné à ×3,6 :
// sol éclairé en orange relevé au niveau de midi, voile jaune olive) ; borné de 1 à 3,6 (nuit, cabine sombre).
// Clé 0,3 (avant : 0,15, avec le pied du tone mapping Neutral : zénith bleu nuit, sol terne)
const EXPOSURE_DAY = '1.8', EXPOSURE_REF = '0.165', EXPOSURE_SLOPE = '0.2', EXPOSURE_MIN = '1.0', EXPOSURE_MAX = '3.6';
// Lumière d'ambiance uniforme (HemisphereLight) aux niveaux léger et complet : le ciel de l'IBL éclaire les matériaux
// PBR ; l'ambiance garde ce qu'il faut aux matériaux sans IBL (arbres, maisons : Lambert, Phong)
const HEMI_SCALE = 0.3;

// Ciel pré-calculé : simple lecture dans la cubemap (le shader atmosphérique est coûteux par pixel)
const SkyDomeShader = {
    vertexShader: /* glsl */`
        varying vec3 vDirection;
        void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            // Au fond : caché (sans calcul) derrière le relief déjà dessiné. Juste en deçà du plan lointain, pas dessus :
            // à z = w exactement, un arrondi du GPU (iPad) suffit à le couper, selon l'orientation de la caméra
            gl_Position.z = gl_Position.w * 0.9999995;
        }
    `,
    fragmentShader: /* glsl */`
        uniform samplerCube tSky;
        uniform vec4 uSkyFog;           // dans un nuage : couleur du brouillard, part (voir Graphics.setSkyFog)
        varying vec3 vDirection;
        void main() {
            gl_FragColor = vec4(mix(textureCube(tSky, vDirection).rgb, uSkyFog.rgb, uSkyFog.a), 1.0);
        }
    `,
};
const SKY_CUBE_SIZE = 512;      // côté d'une face de la cubemap du ciel

const _worldUp = new Vector3(0, 1, 0);
const _shadowRight = new Vector3();
const _shadowUp = new Vector3();
const _shadowCenter = new Vector3();
const _sunT = new Vector3();
const _white = new Color(1, 1, 1), _tmpColor = new Color();

// Ombres du soleil sur deux cartes : une large pour le décor, une fine qui suit l'avion (avec une seule carte de 240 m,
// un texel faisait ~12 cm : ombre de l'avion et ombres de la cabine en escalier). Demi-côtés des zones (m) :
const SHADOW_SIZE = 120;         // décor : ~12 cm par texel au réglage Haut
const DETAIL_SIZE = 12;          // avion et son ombre au sol (envergure 13 m) : ~1 cm par texel
const COCKPIT_DETAIL_SIZE = 6;   // vue cabine : habitacle, aile et montants : ~6 mm par texel
const NORMAL_BIAS_TEXELS = 2.5;  // décalage anti-acné des ombres, en texels de la carte (0,3 m à 120 m)
const SUN_DISTANCE = 400;

// Éclairage des matériaux : le soleil prend son ombre dans la carte fine là où elle couvre (fondu sur ses bords), dans
// la carte large ailleurs. La carte fine est celle d'une seconde lumière directionnelle, d'intensité nulle (elle
// n'éclaire rien) : avec deux lumières à ombres, l'autre est toujours celle-là (aucune autre lumière directionnelle)
const SHADOW_LINE = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
const DETAIL_SHADOW = /* glsl */`
		#if NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX < 2
		if ( directLight.visible && receiveShadow && dot( directLight.color, directLight.color ) > 0.0 ) {
			DirectionalLightShadow detailShadow = directionalLightShadows[ 1 - UNROLLED_LOOP_INDEX ];
			vec4 detailCoord = vDirectionalShadowCoord[ 1 - UNROLLED_LOOP_INDEX ];
			vec3 detailPoint = detailCoord.xyz / detailCoord.w;
			float edge = max( abs( detailPoint.x - 0.5 ), abs( detailPoint.y - 0.5 ) ) * 2.0;
			float coarse = detailPoint.z > 1.0 ? 1.0 : smoothstep( 0.75, 0.95, edge );   // 0 : carte fine, 1 : carte large
			float sharpShadow = coarse < 1.0 ? getShadow( directionalShadowMap[ 1 - UNROLLED_LOOP_INDEX ], detailShadow.shadowMapSize, detailShadow.shadowIntensity, detailShadow.shadowBias, detailShadow.shadowRadius, detailCoord ) : 1.0;
			float coarseShadow = coarse > 0.0 ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
			directLight.color *= mix( sharpShadow, coarseShadow, coarse );
		}
		#else
		${SHADOW_LINE}
		#endif`;
let detailShadowPatched = false;
function patchDetailShadow() {
    if (detailShadowPatched) return true;
    const chunk = ShaderChunk.lights_fragment_begin;
    if (!chunk.includes(SHADOW_LINE)) return false;   // autre version de three.js : une seule carte
    ShaderChunk.lights_fragment_begin = chunk.replace(SHADOW_LINE, DETAIL_SHADOW);
    detailShadowPatched = true;
    return true;
}

// Ombres douces (01/12/2026) : le filtre « PCF soft » de three.js (3 × 3 texels, pénombre d'un texel partout, bords en
// escalier sur la carte large) remplacé par un PCSS (Fernando, NVIDIA 2005) :
//  1. recherche des bloqueurs (8 points d'un disque de Vogel) dans un rayon de PCSS_MAX_RADIUS mètres (au moins 1,5 et
//     au plus PCSS_MAX_TEXELS texels de la carte) : profondeur moyenne de ce qui fait ombre ; aucun bloqueur : éclairé,
//     sans rien de plus (la plupart des pixels : 8 lectures, 17 avant) ;
//  2. pénombre = (receveur - bloqueur) × diamètre apparent du soleil (0,53°) : nette au pied d'un objet, de plus en
//     plus floue en s'en éloignant (ombre d'un arbre, d'un hangar, de l'avion en vol sur le sol) ; rayon du filtre =
//     moitié de cette largeur, au moins 1,5 texel, au plus le rayon de recherche ;
//  3. filtre de ce rayon, 12 points d'un disque de Vogel.
// Rotation des disques : par pixel (bruit de gradient entrelacé), plus un hachage du point lu dans la carte au 1/8 de
// texel : avec le lissage temporel, la caméra décalée d'une fraction de pixel lit un autre point à chaque image, la
// rotation change et le TAA fait la moyenne du grain (sinon, motif fixe à l'écran, gardé tel quel par l'historique).
// Pente du receveur : une surface inclinée vue de la lumière n'est pas un bloqueur pour elle-même (tolérance de
// profondeur proportionnelle à l'écart du point lu : pente jusqu'à 1,5, sinon acné sur les flancs et les toits).
// shadowRadius (uniforme de three.js, inutilisé par ce filtre) porte l'échelle de chaque carte : rayon de la pénombre
// (UV) par unité de profondeur, D × profondeur de la carte / (4 × demi-côté), voir _setShadowSize ; d'où aussi le
// demi-côté de la carte (mètres par UV)
const SUN_DIAMETER = 0.00925;   // rad, diamètre apparent moyen du soleil (0,53°)
const SHADOW_DEPTH = SUN_DISTANCE * 2 - 1;   // m, profondeur des caméras d'ombre (near 1, far 2 × SUN_DISTANCE)
const PCSS_MAX_RADIUS = 0.25;   // m : pénombre de 0,5 m au plus (bord d'un objet ~54 m au-dessus du sol)
const PCSS_MAX_TEXELS = 24;     // au plus 24 texels (8 lectures de recherche : pas plus clairsemées)
const PCSS = /* glsl */`
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float scale = max( shadowRadius, 1e-7 );
			// (UV par mètre = 1 / (2 × demi-côté) = 2 × shadowRadius / (D × profondeur))
			float uvPerMeter = 2.0 * scale / ${(SUN_DIAMETER * SHADOW_DEPTH).toFixed(6)};
			float searchR = clamp( ${PCSS_MAX_RADIUS.toFixed(3)} * uvPerMeter, 1.5 * texelSize.x, ${PCSS_MAX_TEXELS.toFixed(1)} * texelSize.x );
			// (pente tolérée : profondeur par unité d'UV = 1,5 × 2 × demi-côté / profondeur = 1,5 × D / (2 × shadowRadius))
			float slope = 1.5 * ${SUN_DIAMETER} / ( 2.0 * scale );
			vec2 phase = fract( shadowCoord.xy * shadowMapSize * 8.0 );
			float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) )
				+ fract( sin( dot( phase, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) );
			float angle = 6.2831853 * turn;
			mat2 spin = mat2( cos( angle ), sin( angle ), - sin( angle ), cos( angle ) );
			float blockers = 0.0, blockerDepth = 0.0;
			for ( int k = 0; k < 8; k ++ ) {
				float r = sqrt( ( float( k ) + 0.5 ) / 8.0 ), a = float( k ) * 2.39996323;
				vec2 o = spin * vec2( cos( a ), sin( a ) ) * r * searchR;
				float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o ) );
				if ( d < shadowCoord.z - slope * length( o ) ) { blockers += 1.0; blockerDepth += d; }
			}
			if ( blockers > 0.0 ) {
				blockerDepth /= blockers;
				float penumbra = clamp( ( shadowCoord.z - blockerDepth ) * scale, 1.5 * texelSize.x, searchR );
				float lit = 0.0;
				for ( int k = 0; k < 12; k ++ ) {
					float r = sqrt( ( float( k ) + 0.5 ) / 12.0 ), a = float( k ) * 2.39996323;
					vec2 o = spin * vec2( cos( a ), sin( a ) ) * r * penumbra;
					lit += texture2DCompare( shadowMap, shadowCoord.xy + o, shadowCoord.z - slope * length( o ) );
				}
				shadow = lit / 12.0;
			}
`;
const PCF_SOFT_START = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', PCF_SOFT_END = '#elif defined( SHADOWMAP_TYPE_VSM )';
let softShadowPatched = false;
export function patchSoftShadow() {
    if (softShadowPatched) return true;
    const chunk = ShaderChunk.shadowmap_pars_fragment;
    const start = chunk.indexOf(PCF_SOFT_START), end = chunk.indexOf(PCF_SOFT_END, start);
    if (start < 0 || end < 0 || !chunk.includes('unpackRGBAToDepth')) return false;   // autre version de three.js : filtre d'origine
    ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, start + PCF_SOFT_START.length) + PCSS + chunk.slice(end);
    softShadowPatched = true;
    return true;
}

// Brume en altitude (niveau « coupé » de l'atmosphère) et perspective aérienne (léger, complet) : morceaux de shader du
// brouillard remplacés par AtmosphereRenderer.js (brouillard d'origine inchangé au niveau coupé)

// Résolution adaptative : si l'image ralentit, on calcule moins de pixels (puis on remonte quand ça va mieux)
// Jamais sous un pixel calculé par pixel CSS : en dessous, l'image agrandie paraît pixelisée malgré l'anticrénelage
// (sur un écran HD, un pixel calculé couvrait plus de 3 pixels physiques à 0,6). Plus bas : réglage manuel 75 % / 50 %.
const MIN_PIXEL_RATIO = 1;
// Résolution automatique : au plus ~2 millions de pixels calculés par image (Full HD), quelle que soit la taille
// de l'écran. Sans ce plafond, le plein écran sur un grand écran HD calculait 3 à 4 fois plus de pixels.
const PIXEL_BUDGET = 2.1e6;
// Baisse réservée aux vrais ralentissements : l'image moins fine se voit (flou), surtout sur un écran haute définition
// (iPad). Avant : dès une seule seconde sous 85 % des i/s visées, par crans de 0,2 ; une tablette, qui tient rarement
// 60 i/s pile, tombait au minimum en quelques secondes et l'image devenait floue en vol, en cabine comme dehors.
// Maintenant : plusieurs secondes de suite nettement en dessous (saccades), petits crans
const PIXEL_RATIO_STEP = 0.1;
const LOW_FPS = 0.7;            // sous 70 % des i/s visées (42 i/s pour 60)…
const LOW_SECONDS = 4;          // …pendant 4 s de suite : on baisse la résolution
const HIGH_FPS = 0.9;           // au-dessus de 90 % pendant plusieurs secondes : on la remonte
// Règles de la résolution automatique : secondes d'i/s bas avant une baisse (low), d'i/s confortables avant une remontée
// (high), écart minimal entre deux changements (ms, minInterval). Ordinateur : comme avant. iPhone et iPad (02/12/2026,
// option resolutionHysteresis de Graphics, memoryLimited) : baisse après 3 s, remontée après 10 s, jamais plus d'un
// changement toutes les 5 s ; un iPhone qui ralentit (grande vitesse, décor à construire) changeait de résolution trop
// souvent, chaque cran refaisant les cibles de rendu
export const RESOLUTION_RULES = {
    standard: { low: LOW_SECONDS, high: 8, minInterval: 0 },
    hysteresis: { low: 3, high: 10, minInterval: 5000 },
};
// Préréglage baissé par la qualité automatique : pas de remontée de la résolution pendant 15 s (setResolution, keep)
const KEEP_NO_RAISE = 15000;
// Grand écran (surface CSS au-delà du budget de pixels de l'ordinateur, PIXEL_BUDGET) : plancher de la résolution
// automatique jamais sous 0,75 (voir _autoMinRatio)
const LARGE_SCREEN_MIN_RATIO = 0.75;

// Cibles de rendu d'un effet coupé (réglage ou préréglage) rendues à la carte graphique ; three.js les recrée à leur
// prochain dessin, et lie une texture vide là où une passe lit encore leur texture. Avant le 10/12/2026, elles restaient
// jusqu'au changement de taille suivant : la mémoire d'un préréglage dépendait de ceux d'avant (cibles de rendu en Bas,
// F-15 sur Provence, 1440 × 696 : 94 Mo après Haut, 318 Mo après Ultra)
function releaseTargets(targets) {
    for (const target of targets) target?.dispose();
}

// Options du rendu selon l'appareil (simulator.js ; Device.js : memoryLimited, memoryLimitedPhone, isPhone / isTablet).
// iPhone et iPad (mémoire comptée) : MSAA 2 au plus, ombres 1024 au plus, ciel en cubemap de 256 (3 Mo au lieu de 12 :
// dégradé sans détail fin), pas de lissage temporel, même si un préréglage plus haut reste enregistré sur l'appareil.
// Hystérésis de la résolution automatique (resolutionHysteresis, sans effet sur l'image) : iPhone, iPad, et depuis le
// 11/12/2026 (lot 13a) tout téléphone ou tablette, Android compris (chaque cran refait les cibles de rendu) ; ordinateur :
// rien. iPhone en plus (US-184, critères relus par Milan le 23/12/2026, puis décisions de Milan du 23/12/2026) : cibles
// de rendu et tampon d'affichage sous leurs 32 Mo (IPHONE_BUDGET) au préréglage Moyen, au rapport de pixels 1,5 d'un
// iPhone qui tient sa cadence (~59 Mo en vol avant) : coupes visibles acceptées par Milan, en Moyen (reduced : réglage
// demandé -> appliqué) MSAA coupé (13 Mo à 1,5), ombre du soleil et ombre fine de l'avion à 512 (6 Mo chacune ; ombre fine
// d'abord coupée, gardée à 512 par la décision du 23/12/2026 : sans elle, l'ombre de l'avion au sol devenait une tache
// pâle et granuleuse). L'iPhone est plafonné à Moyen (Settings.js, maxPreset : Haut et Ultra y donnent Moyen, Personnalisé
// ramené), Haut n'y arrive donc jamais. Les nuages volumiques restent à un point par pixel CSS (demi-résolution refusée
// par Milan). Gains invisibles d'US-184 sur tous les appareils (décision de Milan du 23/12/2026) : voir le constructeur
// de Graphics (cubemap du ciel), SkyEnvironment (cube et ping-pong du PMREM) et _leanShadowMaps
export const IPHONE_REDUCED = { antialias: { 2: 0 }, shadows: { 1024: 512 } };
export function deviceGraphicsOptions({ memoryLimited = false, iphone = false, mobile = false } = {}) {
    if (!memoryLimited) return { resolutionHysteresis: mobile };
    const options = { maxSamples: 2, maxShadowSize: 1024, skyCubeSize: 256, temporalAA: false, resolutionHysteresis: true };
    if (iphone) options.reduced = IPHONE_REDUCED;
    return options;
}

// Carte d'ombres à profondeur 16 bits (US-184, tous les appareils depuis la décision de Milan du 23/12/2026). three.js 0.174 (WebGLShadowMap) crée la sienne au
// premier dessin des ombres quand shadow.map est nulle : couleur RGBA8 (la profondeur lue par les ombres y est rangée) et
// renderbuffer de profondeur DEPTH24, qui ne sert qu'au test de profondeur de la passe d'ombre. Ici, même cible avec une
// texture de profondeur DEPTH_COMPONENT16 (UnsignedShortType : getInternalDepthFormat de three.js) : 2 octets par texel au
// lieu de 4. « Non relu » : précision du test de profondeur, profondeur de la caméra d'ombre de 799 m sur 65 536 pas
// (~1,2 cm, caméra orthographique : pas uniformes) ; seul l'ordre des objets vus du soleil en dépend, l'ombre lue garde la
// profondeur rangée en RGBA
function leanShadowTarget(width, height) {
    return new WebGLRenderTarget(width, height, { minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(width, height, UnsignedShortType) });
}

// Échantillons MSAA permis pour la cible de la scène (11/12/2026). MAX_SAMPLES (capabilities.maxSamples) ne vaut que
// pour les formats que le cœur de WebGL 2 sait dessiner ; RGBA16F ne l'est que par extension (EXT_color_buffer_float ou
// _half_float), qui ne promet aucun nombre d'échantillons : il se lit pour ce format (liste décroissante, vide s'il n'en
// admet aucun). Au-delà, renderbufferStorageMultisample échoue (INVALID_OPERATION), la cible est incomplète et la scène
// n'arrive plus à l'écran, comme l'erreur 1286 de la profondeur (voir _resetSceneTarget). requested : plafond déjà
// décidé (options, MAX_SAMPLES) ; rendu inchangé là où le format en admet autant (ordinateurs, iPhone récents). Cible en
// 8 bits (sans demi-flottants dessinables) : format du cœur, MAX_SAMPLES suffit, et la question sur RGBA16F, format
// alors non dessinable, serait une erreur WebGL (relevée par le diagnostic)
export function sceneTargetSamples(gl, halfFloat, requested) {
    if (!halfFloat || !(requested > 0) || typeof gl?.getInternalformatParameter !== 'function') return requested;
    const counts = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES);
    if (!counts) return requested;   // (contexte perdu : réponse nulle, plafond gardé)
    return Math.min(requested, counts.length ? Math.max(...counts) : 0);
}

// Nom de la vérification de la cible de la scène hors image (OffFrameWork, voir Graphics._runSceneTargetCheck)
export const SCENE_CHECK_WORK = 'vérification de la cible de la scène';

// Ciel atmosphérique, ombres portées et post-traitement
class Graphics {
    // options (appareils à mémoire comptée, voir deviceGraphicsOptions) : maxSamples (MSAA au plus), maxShadowSize (carte
    // d'ombres au plus), skyCubeSize (côté de la cubemap du ciel), temporalAA (lissage temporel permis), reduced (réglages
    // demandés -> appliqués, avant les plafonds : { antialias: { 2: 0 }, shadows: { 1024: 512 } }). Sans options : comme
    // avant, partout
    constructor(renderer, scene, camera, sunLight, { maxSamples = 4, maxShadowSize = Infinity, skyCubeSize = SKY_CUBE_SIZE, temporalAA = true, resolutionHysteresis = false,
        reduced = null } = {}) {
        Object.assign(this, { renderer, scene, camera, sunLight });
        this.reduced = reduced;
        this.resolutionRules = resolutionHysteresis ? RESOLUTION_RULES.hysteresis : RESOLUTION_RULES.standard;
        this._skyFog = { value: new Vector4(0, 0, 0, 0) };   // (voir setSkyFog : uniforme commun aux deux dômes du ciel)
        // Capacités réelles de la carte graphique : MSAA plafonné à MAX_SAMPLES (0 en WebGL 1), textures de rendu en
        // demi-flottants seulement si elles sont dessinables (EXT_color_buffer_float ou _half_float), sinon 8 bits par
        // canal (image moins riche dans les hautes lumières, mais affichée). Là où tout existe (ordinateurs, iPhone
        // récents) : mêmes réglages qu'avant. MSAA borné aussi par ce que permet le format de la cible de la scène (voir
        // sceneTargetSamples), cible vérifiée complète à chaque création (voir _checkSceneTarget)
        const capabilities = renderer.capabilities ?? {};
        const extensions = renderer.extensions;
        this.halfFloat = !extensions || extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float');
        const hdrType = this.halfFloat ? HalfFloatType : UnsignedByteType;
        this.maxSamples = Math.max(0, sceneTargetSamples(renderer.getContext?.(), this.halfFloat,
            Math.min(maxSamples, capabilities.isWebGL2 === false ? 0 : capabilities.maxSamples ?? 4)));
        this.maxShadowSize = maxShadowSize;
        // (lissage temporel : pas sur les appareils à mémoire comptée, iPhone et iPad : deux images pleine résolution en
        // demi-flottants de plus, ~50 Mo sur un iPad, et la profondeur gardée)
        this.allowTemporalAA = temporalAA;
        this.sunDirection = new Vector3(0, 1, 0);

        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.75;
        renderer.shadowMap.enabled = true;
        // Ombres filtrées avec interpolation : bords sans escaliers, même là où le soleil frappe en rasant (garnitures
        // de la cabine : chaque texel s'y étire sur plusieurs centimètres)
        renderer.shadowMap.type = PCFSoftShadowMap;
        // (filtre remplacé par les ombres douces à pénombre, voir PCSS)
        this.softShadows = patchSoftShadow();

        // Ombres : les zones couvertes suivent l'avion ; carte fine : lumière sans éclairage, seulement pour son ombre
        this.detailLight = patchDetailShadow() ? new DirectionalLight(0xffffff, 0) : null;
        for (const light of [sunLight, this.detailLight]) {
            if (!light) continue;
            light.castShadow = true;
            light.shadow.mapSize.set(2048, 2048);
            light.shadow.camera.near = 1;
            light.shadow.camera.far = SUN_DISTANCE * 2;
            light.shadow.bias = -0.0005;
            scene.add(light.target);
        }
        if (this.detailLight) scene.add(this.detailLight);
        this._setShadowSize(sunLight, SHADOW_SIZE);
        if (this.detailLight) this._setShadowSize(this.detailLight, DETAIL_SIZE);
        this._leanShadowMaps();

        // Ciel : diffusion atmosphérique (Rayleigh / Mie). Il ne dépend que de la météo : calculé une fois
        // dans une cubemap (voir setAtmosphere), la scène n'affiche qu'un dôme qui lit cette texture.
        this.sky = new Sky();
        this.sky.scale.setScalar(2500); // doit rester dans le champ de la caméra (far)
        const skyMaterial = this.sky.material;
        skyMaterial.uniforms.mieCoefficient.value = 0.0025;   // halo blanc autour du soleil, sans voiler tout le ciel
        skyMaterial.uniforms.mieDirectionalG.value = 0.8;
        // Exposition propre au ciel (sinon il sature en blanc avec l'exposition de la scène)
        skyMaterial.uniforms.uSkyExposure = { value: 0.45 };
        skyMaterial.fragmentShader = skyMaterial.fragmentShader
            .replace('void main() {', 'uniform float uSkyExposure;\nvoid main() {')
            .replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * uSkyExposure, 1.0 );');
        this.skyScene = new Scene().add(this.sky);
        // (sans tampon de profondeur, US-184 : le ciel seul y est dessiné, matière sans écriture de profondeur ; 1,5 Mo à 256,
        // 6 Mo à 512 ; tous les appareils, image inchangée : captures comparées pixel à pixel, carte US-184)
        const skyTarget = new WebGLCubeRenderTarget(skyCubeSize, { type: hdrType, depthBuffer: false });
        this.skyCamera = new CubeCamera(1, 5000, skyTarget);
        this.skyDome = new Mesh(new SphereGeometry(2000, 32, 16), new ShaderMaterial({
            ...SkyDomeShader,
            uniforms: { tSky: { value: skyTarget.texture }, uSkyFog: this._skyFog },
            side: BackSide,
            depthWrite: false,
        }));
        this.skyDome.frustumCulled = false;
        this.skyDome.renderOrder = 1; // après le décor opaque : seuls les pixels de ciel visibles sont calculés
        scene.add(this.skyDome);

        // Atmosphère physique (niveaux léger et complet, voir AtmosphereRenderer.js) : tables de diffusion, dôme du ciel
        // qui lit la table du ciel vu de la caméra, perspective aérienne dans les matériaux
        this.atmosphere = new AtmosphereRenderer(renderer, { halfFloat: this.halfFloat });
        this.atmoDome = new Mesh(new SphereGeometry(2000, 32, 16), new ShaderMaterial({
            ...SKY_DOME_SHADER,
            uniforms: shareAtmosphere({ uSunDisk: { value: this.atmosphere.sunDisk }, uSkyFog: this._skyFog }),
            side: BackSide,
            depthWrite: false,
        }));
        this.atmoDome.frustumCulled = false;
        this.atmoDome.renderOrder = 1;
        this.atmoDome.visible = false;
        scene.add(this.atmoDome);
        this._hasSky = false;
        this._sunRef = 1;
        this.sunStrength = 2;

        // Post-traitement
        // Anticrénelage : rendu multi-échantillonné (MSAA 4x). L'option "antialias" du renderer
        // ne s'applique pas au post-traitement, qui dessine dans ses propres textures.
        const size = renderer.getDrawingBufferSize(new Vector2());
        const target = new WebGLRenderTarget(size.x, size.y, { type: hdrType, samples: this.maxSamples });
        this.composer = new EffectComposer(renderer, target);
        // Aucune passe n'échange les textures (la passe finale dessine à l'écran) : la scène est toujours
        // dessinée dans la 1re, la 2e ne sert pas -> pas de multi-échantillonnage pour elle.
        this.composer.renderTarget2.samples = 0;
        // (EffectComposer lit au départ dans renderTarget2 : on l'échange une fois pour que la scène soit dessinée dans la
        // cible multi-échantillonnée, celle qui porte aussi la profondeur ; plus aucun échange ensuite, voir final.needsSwap)
        this.composer.swapBuffers();
        if (!this.halfFloat) this.composer.renderTarget2.texture.type = UnsignedByteType;
        this.composer.addPass(new RenderPass(scene, camera));
        // Occlusion ambiante (éclairage complet) : lit la profondeur de la scène (DepthTexture de la cible, attachée
        // seulement à ce niveau, voir setLightingLevel ; cible en deux canaux avec EXT_color_buffer_float, voir AOPass)
        this.ao = new AOPass(camera, { halfFloat: this.halfFloat, extensions });
        this.composer.addPass(this.ao);
        // Nuages volumiques (rendu des nuages complet, voir VolumetricClouds.js) : composés sur l'image de la scène
        this.clouds3d = new VolumetricCloudsPass(camera);
        this.composer.addPass(this.clouds3d);
        // Étiquettes, repères, halos, fumées : après les nuages (voir Overlay.js)
        this.overlay = new OverlayPass(scene, camera);
        this.composer.addPass(this.overlay);
        // Lissage temporel (réglage « Lissage temporel », voir TemporalAA.js) : après les nuages et les effets
        // transparents ; halo, exposition et passe finale lisent son résultat
        this.taa = new TemporalAAPass(camera, { halfFloat: this.halfFloat });
        this.taa.composer = this.composer;
        this.composer.addPass(this.taa);
        this._cloudSun = new Vector3();
        this._cloudTop = new Vector3();
        this._cloudBottom = new Vector3();
        this._depthTexture = new DepthTexture(1, 1);
        // Seuil 2 : seuls les feux, éclairs et explosions dépassent (de jour, ciel et nuages montent à ~1,8 avant tone
        // mapping ; à 0,92, tout le ciel « bavait » et voilait l'image d'un blanc laiteux, surtout en altitude)
        this.bloom = new BloomPass(new Vector2(256, 256), 0.25, 0.4, 2.0);
        // Halo calculé à mi-résolution : il est flou de toute façon, 4 fois moins de pixels à traiter
        const setBloomSize = this.bloom.setSize.bind(this.bloom);
        this.bloom.setSize = (width, height) => setBloomSize(Math.ceil(width / 2), Math.ceil(height / 2));
        if (!this.halfFloat) {
            for (const rt of [this.bloom.renderTargetBright, ...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) rt.texture.type = UnsignedByteType;
        }
        this.composer.addPass(this.bloom);
        // Exposition automatique (éclairage léger et complet, seulement avec les demi-flottants : log de la luminance)
        this.exposure = new AutoExposurePass();
        this.composer.addPass(this.exposure);
        this.final = new FinalPass(this.bloom.texture);
        // Dernière passe, à l'écran : jamais d'échange des deux cibles du composeur (OutputPass hérite needsSwap = true :
        // les cibles s'échangeaient à chaque image, la scène était dessinée une image sur deux dans la seconde, sans
        // multi-échantillonnage ni profondeur : anticrénelage et occlusion ambiante une image sur deux, l'écran
        // clignotait ; image vide quand la cible lue n'avait pas été dessinée)
        this.final.needsSwap = false;
        this.final.uniforms.tAO.value = this.ao.texture;
        this.taa.quad.material.uniforms.tAO.value = this.ao.texture;
        // (nuages volumiques de l'image : l'occlusion ambiante ne s'applique qu'à ce qu'ils laissent voir)
        this.clouds3d.onOutput = (texture) => {
            for (const u of [this.final.uniforms, this.taa.quad.material.uniforms]) {
                u.tCloudsT.value = texture;
                u.uCloudsT.value = texture ? 1 : 0;
            }
        };
        // HUD du F-15 après le lissage temporel, le halo et la mesure de l'exposition (voir HudPass)
        this.hud = new HudPass(scene, camera);
        this.hud.composer = this.composer;
        this.hud.taa = this.taa;
        this.composer.addPass(this.hud);
        // Sonde de l'image (diagnostic en temps réel, OutputProbe.js) : vignette de l'image en lumière linéaire, juste
        // avant la passe finale ; ne dessine rien à l'écran, inactive tant que personne ne lit ses vignettes (onFrame)
        this.probe = new OutputProbePass();
        this.probe.camera = camera;
        this.composer.addPass(this.probe);
        this.composer.addPass(this.final);

        // Lumière du ciel sur les matériaux (IBL, voir Lighting.js) : scene.environment aux niveaux léger et complet
        this.environment = new SkyEnvironment(renderer, { halfFloat: this.halfFloat });
        this.lightingLevel = 'coupe';
        this.hemiScale = 1;
        this.hemiLight = null;          // (simulator.js : lumière d'ambiance, pour le sol de l'IBL)
        this._envTop = new Color();
        this._envHorizon = new Color();
        this._envGround = new Color();

        this.maxPixelRatio = renderer.getPixelRatio();
        this._cssSize = { width: 1, height: 1 };
        this.autoResolution = true;
        this.targetFps = 60;            // i/s visées (réglage "Images par seconde")
        this._quality = { frames: 0, start: performance.now(), goodSeconds: 0, badSeconds: 0, holdUntil: 0, raisedAt: -Infinity, noRaiseUntil: 0, changedAt: -Infinity };
        this.watchContext(renderer.domElement);
    }

    // Retour du contexte WebGL (écouté après three.js, inscrit dans le constructeur du renderer : son état est refait
    // quand contextRestored est appelé)
    watchContext(canvas) {
        canvas?.addEventListener?.('webglcontextrestored', () => this.contextRestored());
    }

    // Ombres masquées (voir _maskShadows) au retour du contexte : three.js 0.174 (onContextRestore) refait son état sans
    // aucune texture et garde shadowMap.autoUpdate (coupé) et needsUpdate (retombé après le dessin du masquage) : la carte
    // d'un texel n'aurait plus jamais été refaite, les matières éclairées auraient lu une texture absente. Dessinée une
    // fois de nouveau à l'image suivante ; intensité nulle, carte d'un texel, castShadow et shadowMap.enabled sont des
    // réglages en JavaScript, gardés : même clé des programmes, ombres toujours sans effet. Cible de la scène gardée
    // (sceneTargetKept) : échantillons et profondeur attachée gardés aussi, three.js la recrée telle quelle
    contextRestored() {
        if (this.shadowsMasked) this.renderer.shadowMap.needsUpdate = true;
        // (three.js refait son WebGLShadowMap au retour du contexte : passe des ombres de nouveau précédée, voir _leanShadowMaps)
        this._leanShadowMaps();
    }

    // Cartes d'ombres à profondeur 16 bits (US-184, tous les appareils) : posées juste avant chaque passe des ombres de three.js là où
    // il créerait la sienne (shadow.map nulle : premier dessin, ombres rendues, autre finesse, masquage), quel que soit
    // l'appelant (image du jeu, premier dessin fait d'avance de WorldLoading, préchauffage). Une fois par WebGLShadowMap
    _leanShadowMaps() {
        const shadowMap = this.renderer.shadowMap;
        if (!shadowMap || shadowMap.leanMaps) return;
        const render = shadowMap.render;
        shadowMap.leanMaps = true;
        shadowMap.render = (lights, ...rest) => {
            for (const light of lights) {
                const shadow = light.shadow;
                if (light.castShadow && shadow && shadow.map === null && !light.isPointLight) {
                    shadow.map = leanShadowTarget(shadow.mapSize.x, shadow.mapSize.y);
                    shadow.map.texture.name = `${light.name}.shadowMap`;
                    shadow.camera.updateProjectionMatrix();
                }
            }
            return render.call(shadowMap, lights, ...rest);
        };
    }

    // --- Réglages de qualité (menu Paramètres) ---

    // resolution : 'auto' (adaptative) ou densité de pixels fixe (1 = un pixel calculé par pixel CSS). Résolution
    // automatique : repart de son plafond. keep (préréglage baissé par la qualité automatique, js/sim/SettingsUi.js, lot 13a
    // du 11/12/2026) : garde le rapport de pixels du moment (au plus le plafond) et ne remonte pas avant KEEP_NO_RAISE ms,
    // le nouveau préréglage est d'abord jugé à ce rapport. Avant, la remise au plafond sur un appareil que le jeu venait de
    // juger trop lent coûtait 5 crans de descente, environ 22 s de plus sous 42 i/s
    setResolution(resolution, { keep = false } = {}) {
        const kept = keep && resolution === 'auto' && this.autoResolution;
        this.autoResolution = resolution === 'auto';
        const now = performance.now();
        if (kept) {
            this.setPixelRatio(Math.max(this._autoMinRatio(), Math.min(this.renderer.getPixelRatio(), this._autoMaxRatio())));
            this._quality.noRaiseUntil = Math.max(this._quality.noRaiseUntil, now + KEEP_NO_RAISE);
        } else {
            this.setPixelRatio(this.autoResolution ? this._autoMaxRatio() : resolution);
        }
        this._quality.goodSeconds = 0;
        this._quality.holdUntil = now + 2000;
    }

    // samples : 0 (sans), 2 ou 4 (MSAA). keepPrograms (préréglage baissé par la qualité automatique, tant que le joueur ne
    // choisit pas lui-même sa qualité : js/sim/SettingsUi.js ; US-134) : cible de la scène gardée telle qu'avant la baisse,
    // même nombre d'échantillons et même texture de profondeur attachée (voir _updateDepth, sceneTargetKept, posé ici :
    // premier réglage de la cible appliqué par applySettings). Sous Metal (Safari, iPad), l'état de dessin d'un programme
    // (pipeline) dépend du nombre d'échantillons et des attachements de la cible : changés en vol, chaque programme de la
    // scène refaisait le sien à son premier dessin d'après, et le premier dessin fait d'avance (WorldLoading.drawOnce,
    // cible de même format que celle-ci) ne valait plus. Les effets coupés (occlusion ambiante, nuages volumiques, lissage
    // temporel) le restent ; coût gardé : celui du MSAA de Moyen (iPad, ~0,93 million de pixels au plancher : ~22 Mo de
    // tampons multi-échantillonnés et la copie de résolution à chaque image), au lieu d'une image figée
    setAntialias(samples, { keepPrograms = false } = {}) {
        samples = Math.min(this.reduced?.antialias?.[samples] ?? samples, this.maxSamples);   // (iPhone en Moyen : coupé, voir reduced)
        const target = this.composer.renderTarget1; // celle où la scène est dessinée (voir constructeur)
        this.sceneTargetKept = keepPrograms;
        if (keepPrograms) return;
        if (target.samples === samples) return;
        target.samples = samples;
        this._resetSceneTarget(); // recréée à la prochaine image avec le nouvel échantillonnage
    }

    // Lissage temporel (TAA) : WebGL 2 seulement (lecture des bits des flottants dans le shader), avec les demi-flottants
    // (historique en 8 bits : image linéaire en bandes dans les sombres, petits écarts jamais rattrapés), pas sur les
    // appareils à mémoire comptée (allowTemporalAA)
    setTemporalAA(enabled) {
        enabled = Boolean(enabled) && this.allowTemporalAA && this.halfFloat && this.renderer.capabilities?.isWebGL2 !== false;
        if (enabled !== this.taa.enabled) this.taa.reset();
        this.taa.enabled = enabled;
        // (sans lissage temporel : ni historique, ni seconde cible du composeur, où seul HudPass dessine)
        if (!enabled) releaseTargets([...this.taa.targets, this.composer.renderTarget2]);
        this._updateDepth();
        this._updateAO();
        this._updateCloudResolution();
    }

    // Occlusion ambiante appliquée par la passe TAA quand elle est active (avant le mélange), sinon par la passe finale
    _updateAO() {
        const strength = this.ao.enabled ? 0.75 : 0;
        this.final.uniforms.uAO.value = this.taa.enabled ? 0 : strength;
        this.taa.quad.material.uniforms.uAO.value = this.taa.enabled ? strength : 0;
    }

    // Saut de l'image (changement de vue, départ) : historiques temporels repris de zéro
    resetTemporal() {
        this.temporalResetAt = performance.now();   // (saut de caméra : diagnostic en temps réel, scintillement non jugé)
        this.taa.reset();
        this.clouds3d.reset();
    }

    // Niveau de l'éclairage (réglage « Éclairage ») : 'coupe', 'leger' ou 'complet' (Lighting.js). keepPrograms (baisse du
    // préréglage par la qualité automatique en vol, js/sim/SettingsUi.js, US-134) : cubemap de la lumière du ciel gardée à
    // son côté du moment entre léger et complet (voir SkyEnvironment.setLevel : reflets du ciel aussi fins qu'avant la
    // baisse, ~3 Mo de plus qu'un Léger choisi au départ), aucune recompilation. Le niveau coupé (autre tone mapping, plus
    // de scene.environment) n'est jamais pris par la qualité automatique (plancher : Bas, éclairage léger)
    setLightingLevel(level, { keepPrograms = false } = {}) {
        if (!['coupe', 'leger', 'complet'].includes(level)) level = 'coupe';
        this.lightingLevel = level;
        this.environment.setLevel(level, { keepSize: keepPrograms });
        const ao = level === 'complet';
        this.ao.enabled = ao;
        if (!ao) releaseTargets([this.ao.target]);
        this._updateDepth();
        this._updateAO();
        const auto = level !== 'coupe' && this.halfFloat;
        // (repart de la luminance de l'image seulement quand elle s'active ; avant, à chaque application des réglages,
        // préréglage automatique compris, elle sautait d'un coup à la nouvelle valeur)
        if (auto && !this.exposure.enabled) this.exposure.reset();
        this.exposure.enabled = auto;
        this.final.uniforms.uAutoExposure.value = auto ? 1 : 0;
        // Tone mapping : « Neutral » de Khronos (PBR Neutral) aux niveaux léger et complet, avec l'exposition automatique :
        // couleurs des matériaux gardées jusqu'aux hautes lumières (essai d'AgX : image laiteuse et désaturée) ; ACES
        // d'origine au niveau coupé
        this.renderer.toneMapping = level === 'coupe' ? ACESFilmicToneMapping : NeutralToneMapping;
        this.renderer.toneMappingExposure = level === 'coupe' ? 0.75 : 1;
        this.final.uniforms.uSaturation.value = level === 'coupe' ? 1.1 : 1.05;
        this.hemiScale = level === 'coupe' ? 1 : HEMI_SCALE;
        if (level === 'coupe') this.scene.environment = null;
        // Lumière du ciel en place tout de suite, pas seulement au premier rendu : la présence de scene.environment (et la
        // taille de sa texture) entre dans la clé du programme de chaque matière éclairée. Posée au premier rendu, toutes
        // les compilations d'avance faites avant lui (menu, écran de chargement : warmUpWorld) préparaient la variante sans
        // IBL, et ce premier rendu compilait d'un coup, au premier usage, les programmes du ciel (PMREM) et la variante IBL
        // de chaque matière à l'écran (11/12/2026, rapport v725 sur iPad, carte Mer, menu quitté avant sa première image :
        // tests/e2e/entree-carte.spec.js : première image du préchauffage, porte-avions, 1,35 à 2,8 s sans image sous
        // Chromium sur carte graphique, 1,6 à 2,6 s sous WebKit ; ensuite 0,1 à 0,4 s au plus)
        else this.updateEnvironment();
    }

    // Lumière du ciel (IBL, voir Lighting.js) : texture d'environnement recalculée si le ciel a changé, posée sur la scène
    updateEnvironment() {
        if (this.lightingLevel === 'coupe') return;
        this._updateEnvironment();
        this.scene.environment = this.environment.update();
    }

    // Profondeur de la scène (texture de la cible du rendu) : seulement si l'occlusion ambiante ou les nuages volumiques
    // la lisent (sinon, ni sa mémoire ni sa copie après le multi-échantillonnage). Cible gardée (sceneTargetKept, baisse
    // par la qualité automatique, voir setAntialias) : texture attachée laissée en place, même si plus rien ne la lit
    _updateDepth() {
        const need = this.ao.enabled || this.clouds3d.enabled || this.taa.enabled;
        const target = this.composer.renderTarget1;
        const attach = need || (Boolean(this.sceneTargetKept) && Boolean(target.depthTexture));
        if (Boolean(target.depthTexture) !== attach) {
            target.depthTexture = attach ? this._depthTexture : null;
            this._resetSceneTarget();   // (recréée à la prochaine image)
        }
        this.ao.depthTexture = this.ao.enabled ? this._depthTexture : null;
        this.clouds3d.depthTexture = need ? this._depthTexture : null;
        this.taa.depthTexture = this.taa.enabled ? this._depthTexture : null;
    }

    // Cible de la scène libérée (three.js la recrée à la prochaine image), avec la texture de profondeur, attachée ou non,
    // remise à la taille de la cible : à chaque fois que la cible change (taille, échantillonnage, profondeur attachée ou
    // détachée). three.js 0.174 ne libère la texture de profondeur avec la cible que si elle y est attachée à ce moment,
    // et ne refait jamais le stockage d'une texture de profondeur qui existe (texStorage2D, taille fixe : il ne corrige
    // que image.width et image.height). Avant le 10/12/2026 : détachée sans être libérée (préréglage sans lissage
    // temporel, ni occlusion ambiante, ni nuages volumiques), ou recréée après coup à son ancienne taille par le HUD du
    // F-15 qui la lisait encore (voir HudPass), elle revenait telle quelle sur une cible d'une autre taille (résolution
    // automatique changée entretemps) : cible de la scène incomplète (« Attachments are not all the same size »),
    // INVALID_FRAMEBUFFER_OPERATION (1286) à chaque image, la scène n'arrivait plus à l'écran jusqu'au changement de
    // taille suivant (rapports v650, F-15 sur Provence ; tests/e2e/prereglages-vol.spec.js)
    _resetSceneTarget() {
        const target = this.composer.renderTarget1, depth = this._depthTexture;
        target.dispose();
        depth.dispose();
        depth.image.width = target.width;
        depth.image.height = target.height;
    }

    // Rendu des nuages (réglage) : vrai si les nuages volumiques sont dessinés (niveau complet, demi-flottants disponibles,
    // réglage « Nuages » pas à « Désactivés » : detail 0 ; avant le 30/11/2026, ils restaient dessinés, aussi coûteux)
    setCloudLevel(level, detail = 1) {
        this.clouds3d.enabled = level === 'complet' && this.halfFloat && detail > 0;
        // (bruit 3D construit ici, pendant le chargement ou au changement de réglage : avant, à la première image
        // dessinée, ~40 ms au menu principal)
        if (this.clouds3d.enabled) this.clouds3d.prepare();
        else this.clouds3d.onOutput?.(null);   // (passe coupée : plus de nuages pour l'occlusion ambiante)
        this.clouds3d.reset();
        if (!this.clouds3d.enabled) releaseTargets([this.clouds3d.current, ...this.clouds3d.targets]);
        this._updateDepth();
        return this.clouds3d.enabled;
    }

    // Lumière du ciel (éclairage hémisphérique) selon la hauteur du soleil, ciel physique seulement : 1 de jour, 0,3 au
    // coucher (soleil à 4°), 0,08 de nuit ; même loi que la lumière du ciel des nuages (cloudLight)
    skyLightFactor() {
        return this.physicalSky ? MathUtils.clamp(this.sunDirection.y * 2.5 + 0.12, 0.08, 1) : 1;
    }

    // Lumières des nuages (volumiques et bouffées éclairées) : soleil reçu, ciel au-dessus, sol en dessous (unités de la scène)
    cloudLight() {
        const sun = this.sunLight, hemi = this.hemiLight;
        // (lumière du ciel ramenée à celle de midi : la baisse au coucher est comptée plus bas, day)
        const ambient = hemi ? hemi.intensity / (this.hemiScale * this.skyLightFactor()) : 1;
        this._cloudSun.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.visible && this.sunDirection.y > -0.05 ? sun.intensity : 0);
        const sky = this.scene.background?.isColor ? this.scene.background : _white;
        const skyColor = this.physicalSky ? _tmpColor.setRGB(0.55, 0.7, 1.0) : _tmpColor.copy(sky).lerp(_white, 0.3);
        // (ciel physique : lumière du ciel qui baisse avec le soleil ; au coucher, sinon, les nuages restaient éclairés
        // comme à midi par le ciel et paraissaient blancs)
        const day = this.physicalSky ? MathUtils.clamp(this.sunDirection.y * 2.5 + 0.12, 0.08, 1) : 1;
        const greyish = this.physicalSky ? skyColor : skyColor.lerp(_white, 0.4);
        this._cloudTop.set(greyish.r, greyish.g, greyish.b).multiplyScalar(ambient * 0.22 * day);
        this._cloudBottom.set(0.6, 0.62, 0.55).multiplyScalar(ambient * 0.1 * day + this._cloudSun.y * Math.max(0, this.sunDirection.y) * 0.08);
        return { sun: this._cloudSun, top: this._cloudTop, bottom: this._cloudBottom };
    }

    // Changement brusque de lumière (vue cabine / extérieure, départ) : exposition reprise d'un coup
    resetExposure() {
        this.exposure.reset();
    }

    // Ciel de l'IBL : atmosphère physique, sinon dégradé du ciel et du brouillard de la météo ; sol éclairé par le soleil et
    // l'ambiance (albédo 0,2 un peu vert). Unités de la scène : une radiance L éclaire comme une ambiance d'intensité pi L
    // Couleurs de la météo pour l'IBL (simulator.js, setWeather) : ciel, brume, intensités de l'ambiance et du soleil
    setSkyColors(sky, fog, hemi, sun) {
        this._weatherSky = new Color(sky);
        this._weatherFog = new Color(fog);
        this._weatherHemi = hemi;
        this._weatherSun = sun;
    }

    _updateEnvironment() {
        const sun = this.sunLight;
        const ambient = this._weatherHemi ?? 1;
        const sky = this._weatherSky ?? _white;
        this._envTop.copy(sky).multiplyScalar(ambient / Math.PI);
        this._envHorizon.copy(this._weatherFog ?? sky).multiplyScalar(ambient / Math.PI);
        const direct = (this._weatherSun ?? sun.intensity) * Math.max(0, this.sunDirection.y);
        this._envGround.setRGB(0.2, 0.22, 0.16).multiplyScalar((direct + ambient * 0.5) / Math.PI);
        if (sun.visible) this._envGround.multiply(sun.color).lerp(_tmpColor.setRGB(0.2, 0.22, 0.16).multiplyScalar((direct + ambient * 0.5) / Math.PI), 0.5);
        this.environment.set({ physical: this.physicalSky, top: this._envTop, horizon: this._envHorizon, ground: this._envGround,
            altitude: this.atmosphere.cameraH });
    }

    setBloom(enabled) {
        this.bloom.enabled = enabled;
        this.final.uniforms.uBloom.value = enabled ? 1 : 0;
        if (!enabled) releaseTargets([this.bloom.renderTargetBright, ...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]);
    }

    // size : 0 (sans ombres), 1024, 2048 ou 4096 (finesse de la carte d'ombres), au plus la taille maximale des textures de
    // la carte graphique (MAX_TEXTURE_SIZE : 2048 au moins en WebGL 2 ; au-delà, carte d'ombres incomplète)
    // keepPrograms (baisse du préréglage par la qualité automatique en vol, js/sim/SettingsUi.js ; US-134, rapport v767 du
    // 13/12/2026 : iPad, F-15 sur Provence en cabine, Moyen -> Bas, image de 13,2 s) : ombres masquées au lieu d'être
    // coupées. Couper les ombres change la clé du programme de chaque matière éclairée (three.js 0.174 :
    // shadowMapEnabled, numDirLightShadows, numDirLights pour la carte fine cachée) : toutes recompilées à la première
    // image d'après, au premier usage (Safari : une à une, plusieurs secondes), et le préchauffage n'a préparé que la
    // variante avec ombres. Masquées (_maskShadows) : même clé, ombres sans effet sur l'image (intensité nulle), cartes
    // réduites à un texel (mémoire de Bas) et plus dessinées à chaque image (coût de Bas, à 8 à 20 lectures d'un texel par
    // point près). Une fois masquées, elles le restent tant que les ombres restent à 0 (réglages refaits ensuite : touche
    // P, volume…, et même Bas choisi ensuite par le joueur) ; ombres rendues (size > 0) : retour sans recompilation non
    // plus. Au prochain chargement de la page, le préréglage de départ (Settings.js) décide de nouveau
    setShadows(size, { keepPrograms = false } = {}) {
        size = this.reduced?.shadows?.[size] ?? size;   // (iPhone en Moyen : 512, voir reduced)
        size = Math.min(size, this.maxShadowSize, this.renderer.capabilities?.maxTextureSize ?? Infinity);
        const enabled = size > 0;
        if (!enabled && this.renderer.shadowMap.enabled && (keepPrograms || this.shadowsMasked)) {
            this._maskShadows();
            return;
        }
        if (this.shadowsMasked) this._unmaskShadows();
        this.renderer.shadowMap.enabled = enabled;
        // Sans ombres, la lumière de la carte fine (intensité nulle, elle n'éclaire rien) ne sert plus : retirée du calcul
        // de chaque pixel. Même image ; le changement de réglage recompile déjà les shaders (ombres dans la clé)
        if (this.detailLight) this.detailLight.visible = enabled;
        for (const light of [this.sunLight, this.detailLight]) {
            if (!light) continue;
            light.castShadow = enabled;
            if (!enabled) {
                // (sans ombres : carte rendue à la carte graphique, recréée par three.js au retour des ombres ; avant le
                // 10/12/2026, elle restait : 256 Mo pour les deux cartes de 4096 en Bas après Ultra)
                light.shadow.map?.dispose();
                light.shadow.map = null;
            } else if (light.shadow.mapSize.x !== size) {
                light.shadow.mapSize.set(size, size);
                light.shadow.map?.dispose();
                light.shadow.map = null; // recréée à la bonne taille
                this._setShadowSize(light, light.userData.shadowSize);
            }
        }
    }

    // Ombres masquées (voir setShadows, keepPrograms) : lumières, castShadow et shadowMap.enabled inchangés (clé des
    // programmes inchangée) ; intensité nulle (getShadow de three.js : mix(1, ombre, intensité) = 1, carte fine comprise) ;
    // cartes rendues à la carte graphique, refaites à un texel et dessinées une seule fois (needsUpdate), puis plus jamais
    // (autoUpdate coupé : les passes qui le coupent le temps de leur rendu le remettent tel qu'elles l'ont trouvé), sauf
    // au premier dessin fait d'avance des objets ajoutés ensuite (WorldLoading.drawOnce : passe d'ombre dessinée une fois,
    // programmes de profondeur prêts pour le retour des ombres) et au retour du contexte (contextRestored)
    _maskShadows() {
        if (this.shadowsMasked) return;
        this.shadowsMasked = true;
        for (const light of [this.sunLight, this.detailLight]) {
            if (!light) continue;
            light.shadow.intensity = 0;
            light.shadow.map?.dispose();
            light.shadow.map = null;
            light.shadow.mapSize.set(1, 1);
        }
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
    }

    // Ombres de retour après un masquage : intensité et dessin à chaque image ; carte à la finesse demandée, refaite par
    // setShadows (taille différente de celle d'un texel)
    _unmaskShadows() {
        this.shadowsMasked = false;
        for (const light of [this.sunLight, this.detailLight]) if (light) light.shadow.intensity = 1;
        this.renderer.shadowMap.autoUpdate = true;
    }

    // À appeler à chaque image : ajuste la résolution selon les images par seconde mesurées. canResize : l'image est
    // dessinée juste après (changer de résolution efface le canvas ; sans dessin derrière, il restait noir, voir drawFrame).
    // frameCap : plafond d'images par seconde du moment (0 : aucun), voir drawFrame. Le menu principal n'est dessiné qu'à
    // 30 i/s au plus (MENU_FPS) : jugées contre les 60 visées, ces 30 i/s étaient « trop lentes » à chaque seconde, la
    // résolution perdait un cran toutes les 5 s et touchait son plancher après 25 s de menu, sur tout appareil (image
    // floue au début du vol, 45 s pour remonter ; rapports « resolution-rafale » v650 à 28 s de l'ouverture de la page,
    // 10/12/2026). Les i/s mesurés se comparent à ce que le jeu demande à cet instant
    adaptResolution(canResize = true, frameCap = 0) {
        const q = this._quality;
        const now = performance.now();
        q.frames++;
        if (now - q.start < 1000) return;
        const fps = (q.frames * 1000) / (now - q.start);
        q.frames = 0;
        q.start = now;
        // (une seconde mesurée : préréglage baissé si les i/s restent bas à la résolution plancher, voir FpsGovernor)
        if (canResize && !document.hidden && now >= q.holdUntil) this.onSecond?.(fps, !this.autoResolution || this.renderer.getPixelRatio() <= this._autoMinRatio() + 0.01);
        if (!canResize || !this.autoResolution || document.hidden || now < q.holdUntil) return;

        const ratio = this.renderer.getPixelRatio(), rules = this.resolutionRules ?? RESOLUTION_RULES.standard;
        const target = frameCap > 0 ? Math.min(this.targetFps, frameCap) : this.targetFps;
        // Remontée gelée tant que le plafond d'images du moment est sous les i/s visées (menu à 30 pour 60 ; lot 13a du
        // 11/12/2026) : jugée contre ce plafond, elle remontait au menu sans rien dire du vol, et un appareil lent payait
        // la descente au début du vol (vol, 90 s de menu, vol : 44 s sous 42 i/s contre 25). La baisse reste suivie
        const capped = frameCap > 0 && frameCap < this.targetFps;
        q.goodSeconds = !capped && fps > HIGH_FPS * target ? q.goodSeconds + 1 : 0;
        q.badSeconds = fps < LOW_FPS * target ? q.badSeconds + 1 : 0;
        // (au plus un changement par minInterval ms ; les secondes continuent d'être comptées)
        if (now - q.changedAt < rules.minInterval) return;
        if (q.badSeconds >= rules.low && ratio > this._autoMinRatio() + 0.01) {
            q.badSeconds = 0;
            q.changedAt = now;
            this.setPixelRatio(Math.max(this._autoMinRatio(), ratio - PIXEL_RATIO_STEP));
            q.holdUntil = now + 2000;       // laisse le temps de mesurer le nouvel état
            // Remontée qui a fait rechuter les i/s : on ne réessaie pas avant 30 s (évite le yo-yo de résolution)
            if (now - q.raisedAt < 6000) q.noRaiseUntil = now + 30000;
        } else if (q.goodSeconds >= rules.high && now > q.noRaiseUntil && ratio < this._autoMaxRatio() - 0.01) {
            q.changedAt = now;
            this.setPixelRatio(Math.min(this._autoMaxRatio(), ratio + PIXEL_RATIO_STEP));
            q.goodSeconds = 0;
            q.holdUntil = now + 2000;
            q.raisedAt = now;
        }
    }

    // Densité de pixels max en résolution automatique : celle de l'écran, dans la limite du budget de pixels, jamais sous
    // un pixel calculé par pixel CSS (ni sous la densité de l'écran si elle est plus basse). Indépendante du plancher des
    // grands écrans (_autoMinRatio) : sinon tout grand écran, bons ordinateurs compris, calculerait en ~1080p dès le départ
    _autoMaxRatio() {
        const { width, height } = this._cssSize;
        return Math.max(Math.min(MIN_PIXEL_RATIO, this.maxPixelRatio), Math.min(this.maxPixelRatio, Math.sqrt((this.pixelBudget ?? PIXEL_BUDGET) / (width * height))));
    }

    // Densité de pixels min en résolution automatique (celle de l'écran si elle est plus basse). Grand écran (lot 13a du
    // 11/12/2026 : surface CSS au-delà de PIXEL_BUDGET, 2560 × 1440 à 100 %, ultralarge, 4K à 150 %) : √(budget / surface),
    // jamais sous 0,75. Avant, plancher et plafond y valaient 1 : la résolution automatique ne pouvait rien et seul le
    // préréglage tombait. Le plafond ne change pas : un ordinateur qui tient ses i/s garde la même image. Le préréglage
    // attend ce plancher (FpsGovernor, atFloor) : sur ces écrans, la résolution descend d'abord, c'est voulu. Au plancher,
    // un pixel calculé couvre ~1,8 pixel physique sur un écran à 100 % (3,9 en 4K à 150 %, où 1 en couvrait déjà 2,25) ;
    // sous le budget (iPad, à 0,6 jadis pixelisé ; téléphones, portables à 125-150 %), plancher d'avant
    _autoMinRatio() {
        const floor = Math.min(MIN_PIXEL_RATIO, this.maxPixelRatio);
        const { width, height } = this._cssSize, area = width * height;
        if (area <= PIXEL_BUDGET) return floor;
        return Math.min(floor, Math.max(LARGE_SCREEN_MIN_RATIO, Math.sqrt((this.pixelBudget ?? PIXEL_BUDGET) / area)));
    }

    setPixelRatio(ratio) {
        if (ratio !== this.renderer.getPixelRatio()) {
            this.onPixelRatio?.(ratio);   // (diagnostic : changements en rafale)
            this.resizedAt = performance.now();
        }
        // (part des nuages d'abord : le composeur leur redonne ensuite la taille une seule fois)
        this._updateCloudResolution(ratio, false);
        this.renderer.setPixelRatio(ratio);
        this.composer.setPixelRatio(ratio);
        this._resizeDepth();
    }

    // Après un changement de taille du composeur (il libère la cible de la scène si sa taille change) : la texture de
    // profondeur suit, attachée ou non (voir _resetSceneTarget)
    _resizeDepth() {
        const target = this.composer.renderTarget1, image = this._depthTexture.image;
        if (image.width !== target.width || image.height !== target.height) this._resetSceneTarget();
    }

    // Résolution des nuages volumiques (02/12/2026). Avec le lissage temporel : moitié de l'image calculée (il lisse leurs
    // bords). Sans (iPhone, iPad : memoryLimited) : un point par pixel CSS, quelle que soit la résolution du moment
    // (part 1 / rapport de pixels, au plus l'image entière). À demi-résolution, un point de nuage couvrait 2 × 2 pixels CSS
    // ou plus, sans rien pour lisser : nuages pixelisés. Taille fixe en pixels CSS, et non selon un seuil du rapport de
    // pixels (règle du premier correctif, pleine résolution sous 1,5) : la résolution automatique d'un téléphone passe ce
    // seuil quand les images ralentissent (grande vitesse), les nuages changeaient de coût (×3) et de taille à chaque cran,
    // historique effacé : sautes et scintillement, et yo-yo de la résolution. Ici, un cran de résolution ne change ni leur
    // taille ni leur coût, cibles et historique gardés
    _updateCloudResolution(ratio = this.renderer.getPixelRatio(), resize = true) {
        this.clouds3d?.setScale(this.taa?.enabled ? 0.5 : Math.min(1, 1 / ratio), resize);
    }

    // Après une attente sans images (écran de chargement) : la mesure des i/s repart de zéro, sans juger la résolution
    // sur l'attente elle-même (elle aurait été baissée d'un cran à tort)
    holdResolution(ms = 2000) {
        const q = this._quality, now = performance.now();
        Object.assign(q, { frames: 0, start: now, holdUntil: now + ms, goodSeconds: 0, badSeconds: 0 });
    }

    // Niveau de l'atmosphère (réglage « Ciel et atmosphère ») : 'coupe', 'leger' ou 'complet' (AtmosphereRenderer.js)
    setAtmosphereLevel(level) {
        this.atmosphere.setLevel(level);
        this._showSky();
    }

    // Ciel affiché : atmosphère physique (léger, complet) ou cubemap de Sky.js (coupé), seulement par temps clair
    _showSky() {
        const physical = this.atmosphere.level !== 'coupe';
        this.atmoDome.visible = this._hasSky && physical;
        const wasVisible = this.skyDome.visible;
        this.skyDome.visible = this._hasSky && !physical;
        if (this.skyDome.visible && !wasVisible) this.redrawSky();
    }

    // Atmosphère physique active (ciel clair, niveau léger ou complet)
    get physicalSky() {
        return this.atmoDome.visible;
    }

    // Couleur de la lumière du soleil vue de la caméra (transmittance de l'air, rapportée au soleil à 40° au niveau de la
    // mer : blanc chaud de jour, orangé et plus faible au coucher) ; null hors atmosphère physique
    sunLightColor(out) {
        if (!this.physicalSky) return null;
        this.atmosphere.sunColor(_sunT);
        const ref = this._sunRef;
        return out.setRGB(_sunT.x / ref, _sunT.y / ref, _sunT.z / ref);
    }

    // Ciel vu de l'intérieur d'un nuage : fondu dans la couleur du brouillard (amount : densité du nuage à la caméra, 0 à 1).
    // Avant le 01/12/2026, le dôme du ciel restait bleu au-dessus de l'horizon dans un nuage, sans nuages volumiques (Bas)
    setSkyFog(color, amount) {
        this._skyFog.value.set(color.r, color.g, color.b, amount);
    }

    // Portée horizontale du décor (m) : fondu de son bord (perspective aérienne, brouillard d'origine)
    setReach(reach) {
        this.atmosphere.setReach(reach);
    }

    // Brume de la météo pour la perspective aérienne : visibilité (m), part de la couleur du brouillard (0 : ciel)
    setHaze(visibility, fogMix) {
        this.atmosphere.setHaze(visibility, this.physicalSky ? fogMix : 1);
    }

    // atmosphere : { elevation, azimuth, turbidity, rayleigh } (degrés), ou null pour un ciel uni ; sunStrength : intensité
    // de la lumière du soleil de la météo (soleil à 40°, niveau de la mer), d'où l'éclairement hors atmosphère
    setAtmosphere(atmosphere, { elevation = 50, azimuth = 150 } = {}, sunStrength = this.sunStrength) {
        const sun = atmosphere ?? { elevation, azimuth };
        this.sunDirection.setFromSphericalCoords(
            1, MathUtils.degToRad(90 - sun.elevation), MathUtils.degToRad(sun.azimuth)
        );
        this._hasSky = Boolean(atmosphere);
        this.sunStrength = sunStrength;
        // Aérosols : turbidité de la météo (1,8 : jour ; 3 : journée chaude) ; éclairement hors atmosphère tel que le
        // soleil à 40° donne au sol l'intensité de la météo
        // (atmosphere.mie : aérosols du ciel physique, séparés de la turbidité du ciel de three.js, Sky.js)
        const turbidity = atmosphere?.mie ?? atmosphere?.turbidity ?? 1;
        const ref = sunTransmittance(0, 40, turbidity);
        this._sunRef = 0.2126 * ref[0] + 0.7152 * ref[1] + 0.0722 * ref[2];
        this.atmosphere.setSun(this.sunDirection, turbidity, sunStrength / this._sunRef);
        this._showSky();
        if (atmosphere) {
            const uniforms = this.sky.material.uniforms;
            uniforms.turbidity.value = atmosphere.turbidity;
            uniforms.rayleigh.value = atmosphere.rayleigh;
            uniforms.sunPosition.value.copy(this.sunDirection);
            this.redrawSky();
        }
    }

    // Recalcule la cubemap du ciel. Aussi après une perte du contexte WebGL (fréquente sur tablette et téléphone :
    // mise en veille, appel, mémoire) : three.js recrée les textures, mais vides ; le ciel, calculé une seule fois,
    // restait noir jusqu'au prochain changement de météo
    redrawSky() {
        this.atmosphere.invalidate();
        this.environment?.invalidate();
        if (this.skyDome.visible) this.skyCamera.update(this.renderer, this.skyScene);
    }

    setAlarm(level) {
        this.final.uniforms.uAlarm.value = level;
    }

    setSize(width, height) {
        // (diagnostic : une remise à zéro de l'historique des nuages pour cause de taille est attendue juste après)
        this.resizedAt = performance.now();
        const grew = width * height > this._cssSize.width * this._cssSize.height * 1.2;
        this._cssSize = { width, height };
        if (this.autoResolution) {
            // Agrandissement (plein écran) : on part directement du plafond du budget de pixels,
            // puis l'adaptation aux i/s reprend après un court délai
            // (jamais sous le plancher : fenêtre rapetissée d'un grand écran, où il était plus bas, voir _autoMinRatio)
            const max = this._autoMaxRatio();
            const ratio = grew ? max : Math.max(this._autoMinRatio(), Math.min(this.renderer.getPixelRatio(), max));
            this.renderer.setPixelRatio(ratio);
            this._quality.goodSeconds = 0;
            this._quality.holdUntil = performance.now() + 1500;
        }
        // Suit la densité de pixels (sinon rendu flou / crénelé sur les écrans haute définition)
        this.composer.setPixelRatio(this.renderer.getPixelRatio());
        this.composer.setSize(width, height);
        this._resizeDepth();
    }

    // Demi-côté de la zone d'ombres d'une lumière (m) ; le décalage anti-acné suit la taille des texels
    _setShadowSize(light, size) {
        light.userData.shadowSize = size;
        const camera = light.shadow.camera;
        Object.assign(camera, { left: -size, right: size, top: size, bottom: -size });
        camera.updateProjectionMatrix();
        light.shadow.normalBias = NORMAL_BIAS_TEXELS * (2 * size) / light.shadow.mapSize.x;
        // Ombres douces : rayon de la pénombre (UV) par unité de profondeur de la carte (voir PCSS)
        light.shadow.radius = ((camera.far - camera.near) * SUN_DIAMETER) / (4 * size);
    }

    // Zone d'ombres d'une lumière autour de center, calée sur la grille des texels de sa carte (dans le plan face au
    // soleil) : sinon, en suivant l'avion au centimètre près, les bords des ombres scintillent quand il avance
    _placeShadow(light, center) {
        const texel = (2 * light.userData.shadowSize) / light.shadow.mapSize.x;
        const x = Math.round(center.dot(_shadowRight) / texel) * texel;
        const y = Math.round(center.dot(_shadowUp) / texel) * texel;
        const z = center.dot(this.sunDirection);
        _shadowCenter.copy(_shadowRight).multiplyScalar(x).addScaledVector(_shadowUp, y).addScaledVector(this.sunDirection, z);
        light.target.position.copy(_shadowCenter);
        light.position.copy(_shadowCenter).addScaledVector(this.sunDirection, SUN_DISTANCE);
    }

    // shadowCenter : point autour duquel calculer les ombres (l'avion : les zones s'étendent dans l'axe du soleil, son
    // ombre au sol y reste même en vol) ; cockpit : vue cabine (carte fine resserrée sur l'habitacle)
    // decorCenter : centre de la carte large (décor : arbres, maisons) ; par défaut shadowCenter. Avion haut en vol : au sol,
    // sous lui (sinon la zone, centrée sur l'avion, tombait au sol loin de la vue : forêts sans ombres). L'ombre de
    // l'avion reste dans la carte fine, centrée sur lui
    update(shadowCenter, cockpit = false, decorCenter = shadowCenter) {
        this.skyDome.position.copy(this.camera.position);
        this.atmoDome.position.copy(this.camera.position);
        this.atmosphere.update(this.camera.position.y);
        _shadowRight.crossVectors(_worldUp, this.sunDirection).normalize(); // mêmes axes que la caméra d'ombre (lookAt)
        _shadowUp.crossVectors(this.sunDirection, _shadowRight);
        this._placeShadow(this.sunLight, this.detailLight ? decorCenter : shadowCenter);
        if (this.detailLight) {
            const size = cockpit ? COCKPIT_DETAIL_SIZE : DETAIL_SIZE;
            if (size !== this.detailLight.userData.shadowSize) this._setShadowSize(this.detailLight, size);
            this._placeShadow(this.detailLight, shadowCenter);
        }
    }

    render() {
        // (sonde de l'image du diagnostic : vignette prête lue avant le dessin de la scène, US-157)
        this.probe.beginFrame(this.composer.renderer);
        // (vérification de la cible de la scène encore en attente, minuterie pas encore passée : faite avant le dessin,
        // au plus une image dessinée avec une cible refusée, voir _scheduleSceneTargetCheck)
        if (this._sceneCheckTimer) this._runSceneTargetCheck();
        // (table du ciel pas encore dessinée, son programme encore en préparation hors des images : dessinée ici, comme
        // avant US-149, pour ne jamais montrer un ciel sans elle ; voir AtmosphereRenderer.prepare)
        if (!this.atmosphere.ready) this.atmosphere.update(this.camera.position.y, { force: true });
        if (this.clouds3d.enabled) {
            const light = this.cloudLight();
            this.clouds3d.setLight(light.sun, light.top, light.bottom, this.cloudOpacity ?? 1);
            if (this.scene.fog) this.clouds3d.setFogColor(this.scene.fog.color);
        }
        if (this.lightingLevel !== 'coupe') {
            this.updateEnvironment();
            this.final.uniforms.tExposure.value = this.exposure.texture;
            const target = this.ao.target;
            this.final.uniforms.uAOTexel.value.set(1 / target.width, 1 / target.height);
            this.taa.quad.material.uniforms.uAOTexel.value.set(1 / target.width, 1 / target.height);
        }
        // (caméra décalée d'une fraction de pixel pendant le dessin, lissage temporel ; la passe TAA fait lire son
        // résultat par la suite des passes : cible de la scène remise en place ensuite)
        const sceneTarget = this.composer.readBuffer;
        // (HUD du F-15 après le lissage temporel quand il est actif, profondeur de la scène présente ; sinon dans
        // OverlayPass, comme avant)
        const depth = this.composer.renderTarget1.depthTexture;
        this.hud.active = this.taa.enabled && Boolean(depth);
        this.hud.depthTexture = depth ?? null;
        this.overlay.skipHud = this.hud.active;
        this.taa.jitterCamera();
        try {
            this.composer.render();
        } finally {
            this.taa.restoreCamera();
            this.composer.readBuffer = sceneTarget;
        }
        this._scheduleSceneTargetCheck();
    }

    // Vérification de la cible de la scène (voir _checkSceneTarget) faite hors de l'image, par une minuterie posée juste
    // après le dessin (US-166, 20/12/2026). checkFramebufferStatus, juste après le premier dessin de la cible, fait
    // attendre au fil principal que la carte graphique ait traité toute l'image : dans le rappel d'image, la première
    // image 3D du menu du joueur qui revient (profil iPad, Chromium) passait de 47-69 ms à 65-135 ms (17 à 60 ms
    // d'attente ; docs/recherches/US-166-menu-ipad.md). Hors image, la même attente (14 à 28 ms au banc) remplit le trou
    // avant l'image suivante, qui ne s'allonge pas. Minuterie passée avant l'image suivante (cas ordinaire : le navigateur
    // fait ses tâches entre deux images) ; sinon vérification faite au début de cette image, avant son dessin (voir
    // render) : comme avant, une seule image au plus dessinée avec une cible refusée, repli sans MSAA identique.
    // Rien n'est posé tant que la cible du moment a déjà été vérifiée (une minuterie par création, pas par image)
    _scheduleSceneTargetCheck() {
        if (this._sceneCheckTimer || !this._sceneTargetUnchecked()) return;
        this._sceneCheckTimer = setTimeout(() => this._runSceneTargetCheck(), 0);
    }

    // Vérification en attente faite maintenant (minuterie passée, ou image suivante arrivée avant elle) ; chronométrée et
    // nommée (OffFrameWork : un trou hors image de plus de 100 ms qu'elle remplit la nomme)
    _runSceneTargetCheck() {
        clearTimeout(this._sceneCheckTimer);
        this._sceneCheckTimer = null;
        offFrameWork.run(SCENE_CHECK_WORK, () => this._checkSceneTarget());
    }

    // Cible de la scène multi-échantillonnée créée et pas encore vérifiée (rien à faire sinon : ni minuterie, ni appel)
    _sceneTargetUnchecked() {
        const target = this.composer.renderTarget1;
        if (!(target.samples > 0)) return false;
        const framebuffer = this.renderer.properties?.get(target).__webglMultisampledFramebuffer;
        return Boolean(framebuffer) && framebuffer !== this._checkedFramebuffer;
    }

    // Cible de la scène multi-échantillonnée vérifiée complète une fois par création (three.js la crée à son premier
    // dessin, puis de nouveau après chaque changement de taille, d'échantillonnage ou de profondeur, et au retour du
    // contexte : nouveau framebuffer). Incomplète (format ou nombre d'échantillons refusés par le pilote, cas que
    // sceneTargetSamples ne voit pas) : sans multi-échantillonnage pour le reste de la session, plutôt qu'un écran noir et
    // une erreur WebGL à chaque image. checkFramebufferStatus attend la carte graphique : jamais à chaque image, seulement
    // à la création, et hors de l'image (US-166 : voir _scheduleSceneTargetCheck). Là où la cible est complète
    // (ordinateurs, iPhone récents) : rien ne change
    _checkSceneTarget() {
        if (!this._sceneTargetUnchecked()) return;
        const target = this.composer.renderTarget1;
        const renderer = this.renderer, framebuffer = renderer.properties.get(target).__webglMultisampledFramebuffer;
        const gl = renderer.getContext();
        if (gl.isContextLost()) return;   // (réponse nulle, sans valeur : vérifiée au retour du contexte)
        this._checkedFramebuffer = framebuffer;
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        renderer.setRenderTarget(previous);
        if (status === gl.FRAMEBUFFER_COMPLETE || status === 0) return;
        // (relevé : window.__sim.graphicsCaps())
        this.sceneTargetFallback = `MSAA ${target.samples} refusé (0x${status.toString(16)}) : sans MSAA`;
        console.warn(`Graphics : cible de la scène incomplète, ${this.sceneTargetFallback}`);
        this.maxSamples = 0;
        target.samples = 0;
        this._resetSceneTarget();   // (recréée à la prochaine image)
    }

    // Programmes du post-traitement (halo, passe finale) lancés d'avance, sans rien dessiner : chacun pour la cible où il
    // dessine (variantes : espace de couleur, tone mapping), la passe finale avec les réglages qu'elle prend à son rendu.
    // Rend leurs matières (voir holdUncompiled dans simulator.js : la première image du menu les attend ; avant, leur
    // premier usage, à cette image, attendait leur compilation : jusqu'à 150 ms, profil du navigateur neuf)
    precompilePasses() {
        const renderer = this.renderer, previous = renderer.getRenderTarget(), materials = new Set();
        const quad = this.final.fsQuad._mesh, own = quad.material, camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const bloom = this.bloom, jobs = [];
        if (bloom.enabled) {
            jobs.push([bloom.materialHighPassFilter, bloom.renderTargetBright], [bloom.compositeMaterial, bloom.renderTargetsHorizontal[0]],
                ...bloom.separableBlurMaterials.map((material, i) => [material, bloom.renderTargetsHorizontal[i]]));
        }
        // (réglages de la passe finale : ceux que son rendu lui donne, rien n'est dessiné)
        const draw = this.final.fsQuad.render;
        this.final.renderToScreen = this.composer.renderToScreen;   // (dernière passe : comme le fait le composer)
        this.final.fsQuad.render = () => {};
        try {
            this.final.render(renderer, this.composer.writeBuffer, this.composer.readBuffer);
        } finally {
            this.final.fsQuad.render = draw;
        }
        jobs.push([this.final.material, this.final.renderToScreen ? null : this.composer.writeBuffer]);
        if (this.ao.enabled) jobs.push([this.ao.quad.material, this.ao.target]);
        if (this.clouds3d.enabled) jobs.push([this.clouds3d.march.material, this.clouds3d.targets[0]], [this.clouds3d.composite.material, this.composer.renderTarget1]);
        if (this.taa.enabled) jobs.push([this.taa.quad.material, this.taa.targets[0]]);
        // (copie de l'image lissée par HudPass, en cabine du F-15 avec le lissage temporel : sans elle, compilée au premier
        // passage en cabine, à +30 s du vol dans test:images, Ultra, toutes les cartes ; US-014)
        if (this.taa.enabled && this.hud) jobs.push([this.hud._copy.material, this.composer.writeBuffer]);
        if (this.probe.onFrame) jobs.push([this.probe.material, this.probe.target]);
        if (this.exposure.enabled) jobs.push([this.exposure.lumQuad.material, this.exposure.lum], [this.exposure.adaptQuad.material, this.exposure.adapted[0]]);
        try {
            for (const [material, target] of jobs) {
                quad.material = material;
                renderer.setRenderTarget(target);
                for (const m of renderer.compile(quad, camera)) materials.add(m);
            }
        } finally {
            quad.material = own;
            renderer.setRenderTarget(previous);
        }
        return materials;
    }
}

export { Graphics };
