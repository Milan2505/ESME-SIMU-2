// US-134 (provisoire) : baisse de la qualité automatique en vol sans recompilation des programmes (rapport v767 du
// 13/12/2026, iPad, Safari 27, F-15 sur Provence en vue cabine : la qualité automatique passe de Moyen à Bas à t = 72,9 s,
// l'image suivante dure 13,2 s, « rendu 13229 ms », fin à t = 86 s).
// Cause : le passage Moyen -> Bas changeait des paramètres qui entrent dans la clé du programme de chaque matière éclairée
// (three.js 0.174, WebGLPrograms.getParameters / getProgramCacheKey) :
//  - ombres 1024 -> 0 (Graphics.setShadows) : renderer.shadowMap.enabled (shadowMapEnabled), castShadow des deux lumières
//    (numDirLightShadows), carte fine cachée (numDirLights) ;
//  - éclairage complet -> léger (Graphics.setLightingLevel, Lighting.SkyEnvironment.setLevel) : cubemap du ciel de 128 à
//    32 px, donc carte PMREM d'une autre hauteur (envMapCubeUVHeight, defines CUBEUV_*) pour toute matière standard.
// Toutes les matières à l'écran recompilées à la première image d'après, d'un coup ; Safari les compile une à une au
// premier usage. Le préchauffage (WorldLoading : compileScene, prepareForDisplay, prepareAircraft) ne prépare que la
// variante du préréglage en cours.
// Ici, sans carte graphique : vraie section des réglages (js/sim/SettingsUi.js, qualité automatique FpsGovernor), vrai
// Graphics (méthodes des réglages) et vraie lumière du ciel (Lighting.js) sur un renderer factice ; état qui entre dans
// la clé des programmes relevé avant et après la baisse. Dans le vrai jeu : tests/e2e/qualite-vol-ipad.spec.js.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DirectionalLight, PCFSoftShadowMap, WebGLRenderTarget } from 'three';
import { PRESETS } from '../js/Settings.js';
import { FpsGovernor } from '../js/QualityAuto.js';

afterEach(() => { delete globalThis.document; });

// Objet factice : toute propriété lue est un objet factice appelable (sections de simulator.js lues par S) ; overrides :
// valeurs imposées (comme dans tests/quality-auto.test.js)
function stub(overrides = {}) {
    const store = { ...overrides };
    return new Proxy(function () {}, {
        get(_, key) {
            if (key in store) return store[key];
            if (typeof key === 'symbol' || key === 'then') return undefined;
            return (store[key] = stub());
        },
        set(_, key, value) { store[key] = value; return true; },
        apply: () => stub(),
    });
}

// Graphics des réglages, options d'un iPad (simulator.js, memoryLimited : MSAA 2, ombres 1024 au plus, pas de lissage
// temporel), sans carte graphique : objets WebGL remplacés par des cibles de rendu jamais dessinées
async function graphicsBench() {
    const { Graphics } = await import('../js/Graphics.js');
    const { SkyEnvironment } = await import('../js/Lighting.js');
    const renderer = {
        shadowMap: { enabled: true, type: PCFSoftShadowMap, autoUpdate: true, needsUpdate: false },
        capabilities: { isWebGL2: true, maxTextureSize: 16384 }, toneMapping: 0, toneMappingExposure: 1,
        compile() {},   // (PMREMGenerator compile son flou à sa création)
    };
    const light = (intensity) => {
        const l = new DirectionalLight(0xffffff, intensity);
        l.castShadow = true;
        l.userData.shadowSize = 100;
        l.shadow.mapSize.set(2048, 2048);
        return l;
    };
    const target = () => new WebGLRenderTarget(4, 4);
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        renderer, scene: { environment: null }, sunLight: light(2), detailLight: light(0),
        maxShadowSize: 1024, maxSamples: 2, allowTemporalAA: false, halfFloat: true,
        environment: new SkyEnvironment(renderer, { halfFloat: true }), lightingLevel: 'coupe', hemiScale: 1,
        atmosphere: { level: 'coupe', setLevel(level) { this.level = level; } },
        atmoDome: { visible: false }, skyDome: { visible: false }, _hasSky: false,
        taa: { enabled: false, targets: [target(), target()], reset() {} },
        ao: { enabled: false, target: target() },
        clouds3d: { enabled: false, current: target(), targets: [target(), target()], reset() {}, prepare() {}, onOutput() {} },
        bloom: { enabled: true, renderTargetBright: target(), renderTargetsHorizontal: [target()], renderTargetsVertical: [target()] },
        final: { uniforms: { uBloom: { value: 1 }, uAutoExposure: { value: 1 }, uSaturation: { value: 1 } } },
        exposure: { enabled: false, reset() {} },
        composer: { renderTarget1: target(), renderTarget2: target() },
        _setShadowSize() {}, _updateDepth() {}, _updateAO() {}, _updateCloudResolution() {}, _resetSceneTarget() {},
        setResolution() {},
        // (lumière du ciel calculée sur la carte graphique : rien à calculer ici ; la taille de sa cubemap est posée par
        // SkyEnvironment.setLevel)
        updateEnvironment() {},
    });
    return g;
}

// Ce qui, dans l'état du rendu laissé par les réglages, entre dans la clé du programme des matières éclairées (three.js
// 0.174 : WebGLPrograms.getParameters, WebGLLights.setup) : ombres activées et leur type, lumières directionnelles
// visibles, celles à ombres, tone mapping, et côté de la cubemap du ciel de l'IBL (la carte PMREM qui en est tirée,
// scene.environment, a une hauteur fixée par ce côté : envMapCubeUVHeight, defines CUBEUV_* de chaque matière standard)
function programState(g) {
    const lights = [g.sunLight, g.detailLight].filter((l) => l.visible);
    return {
        shadowMapEnabled: g.renderer.shadowMap.enabled && lights.some((l) => l.castShadow),
        shadowMapType: g.renderer.shadowMap.type,
        numDirLights: lights.length,
        numDirLightShadows: lights.filter((l) => l.castShadow).length,
        toneMapping: g.renderer.toneMapping,
        envCube: g.environment.cube?.width ?? null,
    };
}

// Vraie section des réglages sur ce Graphics ; préréglage choisi par le jeu (auto), en vol
async function bench(preset) {
    globalThis.document = { hidden: false, getElementById: () => stub(), createElement: () => ({ getContext: () => ({}) }) };
    const { installSettingsUi } = await import('../js/sim/SettingsUi.js');
    const graphics = await graphicsBench();
    const settings = Object.assign(new EventTarget(), {
        preset, auto: true, values: { ...PRESETS[preset] },
        buildForm() {},
        applyPreset(name, { auto = this.auto } = {}) {
            Object.assign(this, { preset: name, auto, values: { ...PRESETS[name] } });
            this.dispatchEvent(new CustomEvent('change', { detail: this.values }));
        },
    });
    const S = stub({ graphics, settings, TEST_MODE: false, weather: null, replay: null,
        game: { inMenu: false, inHangar: false, choosingSpawn: false } });
    installSettingsUi(S);
    return { graphics, settings };
}

// (10 s à 30 i/s en Moyen, résolution au plancher : la qualité automatique passe en Bas, voir FpsGovernor)
const lowerInFlight = (graphics) => {
    for (let s = 0; s < FpsGovernor.WINDOW; s++) graphics.onSecond(30, true);
};

test('US-134 : qualité automatique Moyen -> Bas en vol, aucun programme à recompiler', async () => {
    const { graphics, settings } = await bench('moyen');
    const before = programState(graphics);
    assert.deepEqual(before, { shadowMapEnabled: true, shadowMapType: PCFSoftShadowMap, numDirLights: 2, numDirLightShadows: 2,
        toneMapping: graphics.renderer.toneMapping, envCube: 128 }, 'Moyen : ombres et éclairage complet');
    lowerInFlight(graphics);
    assert.equal(settings.preset, 'bas', 'qualité automatique : Bas');
    assert.deepEqual(programState(graphics), before, 'état qui entre dans la clé des programmes inchangé par la baisse');
});

test('US-134 : la baisse en vol coupe bien les effets de Bas (ombres invisibles et plus dessinées, cartes rendues)', async () => {
    const { graphics } = await bench('moyen');
    // (cartes d'ombres de 1024 créées par three.js au premier dessin des ombres)
    for (const l of [graphics.sunLight, graphics.detailLight]) l.shadow.map = new WebGLRenderTarget(1024, 1024);
    const maps = [graphics.sunLight.shadow.map, graphics.detailLight.shadow.map];
    const freed = [];
    for (const m of maps) m.addEventListener('dispose', () => freed.push(m));
    lowerInFlight(graphics);
    for (const l of [graphics.sunLight, graphics.detailLight]) {
        assert.equal(l.shadow.intensity, 0, 'ombre sans effet sur l\'image');
        assert.ok(l.shadow.mapSize.x * l.shadow.mapSize.y <= 1, 'carte d\'ombres réduite à un texel');
    }
    assert.deepEqual(freed, maps, 'cartes d\'ombres de 1024 rendues à la carte graphique');
    assert.equal(graphics.renderer.shadowMap.autoUpdate, false, 'ombres plus dessinées à chaque image');
    assert.equal(graphics.lightingLevel, 'leger');
    assert.equal(graphics.ao.enabled, false, 'occlusion ambiante coupée');
    assert.equal(graphics.bloom.enabled, false, 'halo coupé');
});

test('US-134 : ombres masquées puis rendues (Moyen choisi par le joueur), puis réglages refaits en Bas : aucun programme à recompiler', async () => {
    const { graphics, settings } = await bench('moyen');
    const before = programState(graphics);
    lowerInFlight(graphics);
    // Autre réglage changé ensuite (touche P, volume de la radio…) : réglages de Bas appliqués de nouveau, ombres
    // toujours masquées, pas coupées
    settings.dispatchEvent(new CustomEvent('change', { detail: { ...settings.values, perf: true } }));
    assert.deepEqual(programState(graphics), before, 'réglages refaits en Bas : rien à recompiler');
    settings.applyPreset('moyen', { auto: false });
    assert.deepEqual(programState(graphics), before, 'retour en Moyen : rien à recompiler');
    for (const l of [graphics.sunLight, graphics.detailLight]) {
        assert.equal(l.shadow.intensity, 1, 'ombres de retour');
        assert.equal(l.shadow.mapSize.x, 1024, 'carte d\'ombres de Moyen sur iPad');
    }
    assert.equal(graphics.renderer.shadowMap.autoUpdate, true, 'ombres dessinées de nouveau à chaque image');
});

test('US-134 : ombres coupées par le joueur hors baisse automatique : comme avant (tests/cibles-effets.test.js)', async () => {
    const { graphics, settings } = await bench('moyen');
    settings.applyPreset('bas', { auto: false });
    assert.equal(graphics.renderer.shadowMap.enabled, false);
    assert.equal(graphics.sunLight.castShadow, false);
    assert.equal(graphics.environment.cube.width, 32, 'éclairage léger : cubemap de 32');
});
