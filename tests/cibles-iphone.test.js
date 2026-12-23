// US-184 (critères relus par Milan le 23/12/2026) : cibles de rendu du parcours iPhone sous leur budget de 32 Mo au
// préréglage Moyen, au rapport de pixels 1,5. Sur iPhone seulement (Device.memoryLimitedPhone) : coupes visibles acceptées
// par Milan (ombre fine de l'avion coupée ; en Moyen, MSAA coupé et ombre du soleil à 512) et gains invisibles (cubemap du
// ciel et cube de l'éclairage sans tampon de profondeur, ping-pong du PMREM rendu à la carte graphique après chaque calcul,
// profondeur des cartes d'ombres en 16 bits) ; iPad, Android et ordinateur : options d'avant. Ici, sans carte graphique :
// options du rendu par appareil, vraies méthodes de Graphics et vraie lumière du ciel (Lighting.js) sur des objets
// factices. Dans le vrai jeu : troisième test de tests/e2e/iphone.spec.js (projet webkit-iphone).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DepthTexture, DirectionalLight, UnsignedShortType, WebGLRenderTarget } from 'three';
import { PRESETS } from '../js/Settings.js';

afterEach(() => { delete globalThis.document; });

const load = async () => {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    return import('../js/Graphics.js');
};

// Options d'avant US-184 (simulator.js du 22/12/2026) : appareils à mémoire comptée (iPhone, iPad), sinon hystérésis de la
// résolution automatique sur téléphone et tablette seulement
const LIMITED_BEFORE = { maxSamples: 2, maxShadowSize: 1024, skyCubeSize: 256, temporalAA: false, resolutionHysteresis: true };

test('US-184 : options du rendu par appareil, coupes sur iPhone seulement', async () => {
    const { deviceGraphicsOptions } = await load();
    const iphone = deviceGraphicsOptions({ memoryLimited: true, iphone: true, mobile: true });
    assert.deepEqual(iphone, { ...LIMITED_BEFORE, detailShadow: false, leanTargets: true,
        reduced: { antialias: { 2: 0 }, shadows: { 1024: 512 } } }, 'iPhone : ombre fine coupée, cibles allégées, Moyen réduit');
    assert.deepEqual(deviceGraphicsOptions({ memoryLimited: true, iphone: false, mobile: true }), LIMITED_BEFORE, 'iPad : inchangé');
    assert.deepEqual(deviceGraphicsOptions({ memoryLimited: false, iphone: false, mobile: true }), { resolutionHysteresis: true }, 'Android : inchangé');
    assert.deepEqual(deviceGraphicsOptions({ memoryLimited: false, iphone: false, mobile: false }), { resolutionHysteresis: false }, 'ordinateur : inchangé');
});

// Graphics des réglages (comme tests/cibles-effets.test.js) : vraies méthodes setAntialias et setShadows, plafonds de
// l'appareil (options de deviceGraphicsOptions), cible de la scène réelle de three.js jamais dessinée
async function bench(device) {
    const { Graphics, deviceGraphicsOptions } = await load();
    const options = deviceGraphicsOptions(device);
    const light = () => {
        const l = new DirectionalLight(0xffffff, 1);
        l.castShadow = true;
        l.userData.shadowSize = 100;
        l.shadow.mapSize.set(2048, 2048);
        return l;
    };
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        renderer: { shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false }, capabilities: { isWebGL2: true, maxTextureSize: 16384 } },
        maxSamples: options.maxSamples ?? 4, maxShadowSize: options.maxShadowSize ?? Infinity, reduced: options.reduced ?? null, leanTargets: options.leanTargets ?? false,
        sunLight: light(), detailLight: options.detailShadow === false ? null : light(),
        composer: { renderTarget1: new WebGLRenderTarget(4, 4, { samples: options.maxSamples ?? 4 }) },
        _setShadowSize() {}, _resetSceneTarget() {},
    });
    return g;
}

const IPHONE = { memoryLimited: true, iphone: true, mobile: true };
const IPAD = { memoryLimited: true, iphone: false, mobile: true };

test('US-184 : iPhone en Moyen, MSAA coupé et ombre du soleil à 512 ; Haut et iPad inchangés', async () => {
    const moyen = PRESETS.moyen, haut = PRESETS.haut;
    const g = await bench(IPHONE);
    assert.equal(g.detailLight, null, 'iPhone : pas d\'ombre fine de l\'avion');
    g.setAntialias(moyen.antialias);
    g.setShadows(moyen.shadows);
    assert.equal(g.composer.renderTarget1.samples, 0, 'iPhone, Moyen : sans MSAA');
    assert.equal(g.sunLight.shadow.mapSize.x, 512, 'iPhone, Moyen : ombre du soleil à 512');
    g.setAntialias(haut.antialias);
    g.setShadows(haut.shadows);
    assert.equal(g.composer.renderTarget1.samples, 2, 'iPhone, Haut : MSAA 2 (plafond d\'avant)');
    assert.equal(g.sunLight.shadow.mapSize.x, 1024, 'iPhone, Haut : ombres 1024 (plafond d\'avant)');
    const ipad = await bench(IPAD);
    assert.ok(ipad.detailLight, 'iPad : ombre fine gardée');
    ipad.setAntialias(moyen.antialias);
    ipad.setShadows(moyen.shadows);
    assert.equal(ipad.composer.renderTarget1.samples, 2, 'iPad, Moyen : MSAA 2 comme avant');
    assert.equal(ipad.sunLight.shadow.mapSize.x, 1024, 'iPad, Moyen : ombres 1024 comme avant');
    assert.equal(ipad.detailLight.shadow.mapSize.x, 1024);
});

// Passe des ombres de three.js (WebGLShadowMap.render) : carte créée au premier dessin quand shadow.map est nulle ; ici,
// comme three.js 0.174 (renderbuffer de profondeur DEPTH24, aucune texture de profondeur)
function threeShadowRender(lights) {
    for (const l of lights) if (l.castShadow && l.shadow.map === null) l.shadow.map = new WebGLRenderTarget(l.shadow.mapSize.x, l.shadow.mapSize.y);
}

test('US-184 : iPhone, cartes d\'ombres à profondeur 16 bits, créées avant la passe des ombres de three.js', async () => {
    const g = await bench(IPHONE);
    g.renderer.shadowMap.render = threeShadowRender;
    g._leanShadowMaps();
    g.setShadows(PRESETS.moyen.shadows);
    g.renderer.shadowMap.render([g.sunLight]);
    const map = g.sunLight.shadow.map;
    assert.ok(map.depthTexture instanceof DepthTexture, 'profondeur en texture (et non renderbuffer DEPTH24)');
    assert.equal(map.depthTexture.type, UnsignedShortType, 'DEPTH_COMPONENT16 (three.js : getInternalDepthFormat)');
    assert.deepEqual([map.width, map.height, map.depthTexture.image.width], [512, 512, 512]);
    // Carte gardée d'une image à l'autre ; ombres coupées puis rendues à la même finesse : refaite allégée
    g.renderer.shadowMap.render([g.sunLight]);
    assert.equal(g.sunLight.shadow.map, map);
    g.setShadows(0);
    g.setShadows(PRESETS.moyen.shadows);
    g.renderer.shadowMap.render([g.sunLight]);
    assert.equal(g.sunLight.shadow.map.depthTexture?.type, UnsignedShortType, 'retour des ombres : 16 bits aussi');
    // Retour du contexte WebGL : three.js refait son WebGLShadowMap (nouvel objet) ; la passe reste précédée
    g.renderer.shadowMap = { enabled: true, render: threeShadowRender };
    g.contextRestored();
    g.setShadows(0);
    g.setShadows(PRESETS.moyen.shadows);
    g.renderer.shadowMap.render([g.sunLight]);
    assert.equal(g.sunLight.shadow.map.depthTexture?.type, UnsignedShortType, 'après le retour du contexte : 16 bits');
});

test('US-184 : ailleurs, cartes d\'ombres de three.js comme avant', async () => {
    const g = await bench(IPAD);
    g.renderer.shadowMap.render = threeShadowRender;
    g.setShadows(PRESETS.moyen.shadows);
    g.renderer.shadowMap.render([g.sunLight, g.detailLight]);
    assert.equal(g.renderer.shadowMap.render, threeShadowRender, 'passe des ombres de three.js telle quelle');
    assert.equal(g.sunLight.shadow.map.depthTexture, null);
});

// Lumière du ciel (Lighting.js) sur un renderer factice : cube de l'IBL et ping-pong du PMREM
async function skyEnvironment(lean) {
    const { SkyEnvironment } = await import('../js/Lighting.js');
    const renderer = { compile() {}, getRenderTarget: () => null, setRenderTarget() {} };
    const env = new SkyEnvironment(renderer, { halfFloat: true, lean });
    env.setLevel('complet');
    // (calcul sur la carte graphique remplacé : le PMREM de three.js garde son ping-pong d'un calcul à l'autre)
    const pingPong = new WebGLRenderTarget(384, 512);
    let freed = 0;
    pingPong.addEventListener('dispose', () => freed++);
    env.pmrem._pingPongRenderTarget = pingPong;
    env.pmrem.fromCubemap = (texture, target) => target ?? new WebGLRenderTarget(384, 512);
    env.camera = { update() {} };
    return { env, freed: () => freed };
}

test('US-184 : iPhone, cube de l\'éclairage sans profondeur et ping-pong du PMREM rendu après chaque calcul', async () => {
    const { env, freed } = await skyEnvironment(true);
    assert.equal(env.cube.depthBuffer, false, 'cube 128 sans tampon de profondeur (ciel seul, sans test de profondeur)');
    assert.ok(env.update(), 'lumière du ciel calculée');
    assert.equal(freed(), 1, 'ping-pong rendu à la carte graphique');
    env.invalidate();
    env.update();
    assert.equal(freed(), 2, 'à chaque calcul (three.js le recrée au suivant)');
    env.update();
    assert.equal(freed(), 2, 'rien sans calcul');
    // (niveau changé : nouveau cube, sans profondeur aussi)
    env.setLevel('leger');
    assert.equal(env.cube.depthBuffer, false);
});

test('US-184 : ailleurs, cube de l\'éclairage et ping-pong du PMREM comme avant', async () => {
    const { env, freed } = await skyEnvironment(false);
    assert.equal(env.cube.depthBuffer, true);
    env.update();
    assert.equal(freed(), 0, 'ping-pong gardé');
});
