// US-184 (critères relus par Milan le 23/12/2026, puis décisions de Milan du 23/12/2026) : cibles de rendu du parcours
// iPhone sous leur budget de 32 Mo au préréglage Moyen, au rapport de pixels 1,5. Sur iPhone seulement
// (Device.memoryLimitedPhone) : en Moyen, MSAA coupé, ombre du soleil et ombre fine de l'avion à 512 ; préréglage plafonné à
// Moyen (Haut et Ultra y donnent Moyen, mention au « vous » dans la liste, Auto jamais au-dessus). Sur tous les appareils :
// gains invisibles (cubemap du ciel et cube de l'éclairage sans tampon de profondeur, ping-pong du PMREM rendu à la carte
// graphique après chaque calcul, profondeur des cartes d'ombres en 16 bits) ; iPad, Android et ordinateur : autres options
// d'avant. Ici, sans carte graphique : options du rendu par appareil, vraies méthodes de Graphics, vraie lumière du ciel
// (Lighting.js) et vrais réglages (Settings.js) sur des objets factices. Dans le vrai jeu : troisième test de
// tests/e2e/iphone.spec.js et tests/e2e/qualite-auto.spec.js (projet webkit-iphone) ; image inchangée par les gains
// invisibles : captures comparées pixel à pixel (tools/captures-invisibles.mjs, carte US-184).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DepthTexture, DirectionalLight, UnsignedShortType, WebGLRenderTarget } from 'three';
import { PRESETS } from '../js/Settings.js';

afterEach(() => { delete globalThis.document; delete globalThis.localStorage; });

const load = async () => {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    return import('../js/Graphics.js');
};

// Options d'avant US-184 (simulator.js du 22/12/2026) : appareils à mémoire comptée (iPhone, iPad), sinon hystérésis de la
// résolution automatique sur téléphone et tablette seulement
const LIMITED_BEFORE = { maxSamples: 2, maxShadowSize: 1024, skyCubeSize: 256, temporalAA: false, resolutionHysteresis: true };
const IPHONE = { memoryLimited: true, iphone: true, mobile: true };
const IPAD = { memoryLimited: true, iphone: false, mobile: true };
const ANDROID = { memoryLimited: false, iphone: false, mobile: true };
const PC = { memoryLimited: false, iphone: false, mobile: false };

test('US-184 : options du rendu par appareil, Moyen réduit sur iPhone seulement, ombre fine partout', async () => {
    const { deviceGraphicsOptions } = await load();
    assert.deepEqual(deviceGraphicsOptions(IPHONE), { ...LIMITED_BEFORE, reduced: { antialias: { 2: 0 }, shadows: { 1024: 512 } } },
        'iPhone : Moyen réduit (MSAA coupé, ombres à 512), ombre fine gardée');
    assert.deepEqual(deviceGraphicsOptions(IPAD), LIMITED_BEFORE, 'iPad : inchangé');
    assert.deepEqual(deviceGraphicsOptions(ANDROID), { resolutionHysteresis: true }, 'Android : inchangé');
    assert.deepEqual(deviceGraphicsOptions(PC), { resolutionHysteresis: false }, 'ordinateur : inchangé');
    for (const device of [IPHONE, IPAD, ANDROID, PC]) {
        const options = deviceGraphicsOptions(device);
        assert.ok(!('detailShadow' in options) && !('leanTargets' in options), 'ombre fine et cibles allégées : sans option, partout');
    }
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
        maxSamples: options.maxSamples ?? 4, maxShadowSize: options.maxShadowSize ?? Infinity, reduced: options.reduced ?? null,
        sunLight: light(), detailLight: light(),
        composer: { renderTarget1: new WebGLRenderTarget(4, 4, { samples: options.maxSamples ?? 4 }) },
        _setShadowSize() {}, _resetSceneTarget() {},
    });
    return g;
}

const KEY = 'esme-fs-reglages';
function storage(saved) {
    const data = new Map(saved ? [[KEY, JSON.stringify(saved)]] : []);
    globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
}
// Réglages de l'iPhone comme simulator.js les crée (maxPreset de l'iPhone lu dans simulator.js, voir le test plus bas)
async function iphoneSettings(defaultPreset = 'bas') {
    const { Settings } = await import('../js/Settings.js');
    return new Settings({ defaultPreset, maxPreset: 'moyen', mobile: true, persist: false });
}

test('US-184 : iPhone en Moyen, MSAA coupé, ombre du soleil et ombre fine de l\'avion à 512 ; Haut et Ultra y donnent Moyen', async () => {
    storage(null);
    const g = await bench(IPHONE);
    assert.ok(g.detailLight, 'iPhone : ombre fine de l\'avion gardée (décision de Milan du 23/12/2026)');
    const settings = await iphoneSettings();
    for (const name of ['moyen', 'haut', 'ultra']) {
        settings.applyPreset(name, { auto: false });
        assert.equal(settings.preset, 'moyen', `${name} demandé : Moyen`);
        g.setAntialias(settings.values.antialias);
        g.setShadows(settings.values.shadows);
        assert.equal(g.composer.renderTarget1.samples, 0, `iPhone, ${name} : sans MSAA`);
        assert.equal(g.sunLight.shadow.mapSize.x, 512, `iPhone, ${name} : ombre du soleil à 512`);
        assert.equal(g.detailLight.shadow.mapSize.x, 512, `iPhone, ${name} : ombre fine de l'avion à 512`);
    }
    // Personnalisé : valeurs propres à Haut et Ultra ramenées à celles de Moyen, donc rendu de Moyen aussi
    settings.set('antialias', 4);
    settings.set('shadows', 4096);
    g.setAntialias(settings.values.antialias);
    g.setShadows(settings.values.shadows);
    assert.deepEqual([g.composer.renderTarget1.samples, g.sunLight.shadow.mapSize.x, g.detailLight.shadow.mapSize.x], [0, 512, 512]);
    const ipad = await bench(IPAD);
    ipad.setAntialias(PRESETS.moyen.antialias);
    ipad.setShadows(PRESETS.moyen.shadows);
    assert.equal(ipad.composer.renderTarget1.samples, 2, 'iPad, Moyen : MSAA 2 comme avant');
    assert.equal(ipad.sunLight.shadow.mapSize.x, 1024, 'iPad, Moyen : ombres 1024 comme avant');
    assert.equal(ipad.detailLight.shadow.mapSize.x, 1024);
});

test('US-184 : iPhone plafonné à Moyen, liste Qualité avec la mention au « vous », mot sous la liste, Personnalisé et sauvegarde', async () => {
    storage(null);
    const settings = await iphoneSettings();
    const labels = Object.fromEntries(settings.presetChoices());
    assert.equal(labels.haut, 'Haut (limité à Moyen sur votre téléphone)');
    assert.equal(labels.ultra, 'Ultra (limité à Moyen sur votre téléphone)');
    for (const name of ['tresbas', 'bas', 'moyen']) assert.equal(labels[name], PRESETS[name].label, `${name} sans mention`);
    settings.applyPreset('haut', { auto: false });
    assert.match(settings.notice, /limité à Moyen sur votre téléphone/);
    assert.match(settings.notice, /\bvotre\b/);
    assert.deepEqual(Object.fromEntries(Object.keys(PRESETS.moyen).filter((k) => k !== 'label').map((k) => [k, settings.values[k]])),
        Object.fromEntries(Object.entries(PRESETS.moyen).filter(([k]) => k !== 'label')), 'réglages de Moyen');
    settings.applyPreset('bas', { auto: false });
    assert.equal(settings.notice, '', 'préréglage permis : aucun mot');
    // Personnalisé : valeurs propres à Haut et Ultra qui pèsent en mémoire ramenées à celles de Moyen ; images par seconde libres
    for (const [key, value, capped] of [['antialias', 4, 2], ['shadows', 2048, 1024], ['shadows', 4096, 1024], ['clouds', 1, 0.5],
        ['terrain', 384, 256], ['terrain', 512, 256], ['decor', 1, 0.5], ['fps', 0, 0]]) {
        settings.set(key, value);
        assert.equal(settings.values[key], capped, `${key} ${value} -> ${capped}`);
    }
    const shadowLabels = Object.fromEntries(settings.choicesOf('shadows'));
    assert.equal(shadowLabels[2048], 'Moyennes (limité à Moyen sur votre téléphone)');
    assert.equal(shadowLabels[1024], 'Basses');
    // Sauvegarde en Haut (ou Ultra) d'avant : Moyen au chargement
    for (const preset of ['haut', 'ultra']) {
        storage({ version: 6, preset, auto: false, values: { ...PRESETS[preset] } });
        const saved = await iphoneSettings();
        assert.equal(saved.preset, 'moyen', `sauvegarde ${preset} : Moyen`);
        assert.equal(saved.values.shadows, 1024);
    }
});

test('US-184 : iPhone en Auto, jamais au-dessus de Moyen', async () => {
    storage(null);
    for (const device of ['haut', 'ultra', 'moyen']) {
        const settings = await iphoneSettings(device);
        assert.equal(settings.auto, true);
        assert.equal(settings.preset, 'moyen', `préréglage de l'appareil ${device} : Moyen`);
        assert.equal(settings.autoLabel(), 'Auto : Moyen');
        settings.choose('ultra');
        settings.choose('auto');
        assert.deepEqual([settings.auto, settings.preset], [true, 'moyen'], 'Auto repris : Moyen');
    }
    // Sauvegarde Auto d'un préréglage plus haut : Moyen
    storage({ version: 6, preset: 'ultra', auto: true, values: { ...PRESETS.ultra } });
    assert.equal((await iphoneSettings('ultra')).preset, 'moyen');
    // Préréglage de l'appareil Bas (téléphone, QualityAuto.pickPreset) : Bas, comme avant
    storage(null);
    assert.equal((await iphoneSettings('bas')).preset, 'bas');
});

test('US-184 : iPad, Android et ordinateur non plafonnés (aucune mention, aucun mot)', async () => {
    const { Settings } = await import('../js/Settings.js');
    storage(null);
    const free = new Settings({ defaultPreset: 'ultra', mobile: true, persist: false });
    assert.equal(free.preset, 'ultra');
    assert.deepEqual(free.presetChoices().slice(1, 6).map(([, label]) => label), ['Très bas', 'Bas', 'Moyen', 'Haut', 'Ultra']);
    free.applyPreset('haut', { auto: false });
    assert.deepEqual([free.preset, free.notice, free.values.shadows], ['haut', '', 2048]);
    free.set('shadows', 4096);
    assert.equal(free.values.shadows, 4096);
    // simulator.js : plafond à Moyen sur iPhone seulement (Device.memoryLimitedPhone)
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /maxPreset: memoryLimitedPhone\(\) \? 'moyen' : null/);
});

// Passe des ombres de three.js (WebGLShadowMap.render) : carte créée au premier dessin quand shadow.map est nulle ; ici,
// comme three.js 0.174 (renderbuffer de profondeur DEPTH24, aucune texture de profondeur)
function threeShadowRender(lights) {
    for (const l of lights) if (l.castShadow && l.shadow.map === null) l.shadow.map = new WebGLRenderTarget(l.shadow.mapSize.x, l.shadow.mapSize.y);
}

for (const [name, device, size] of [['iPhone', IPHONE, 512], ['iPad', IPAD, 1024], ['Android', ANDROID, 1024], ['ordinateur', PC, 1024]]) {
    test(`US-184 : ${name}, cartes d'ombres à profondeur 16 bits, créées avant la passe des ombres de three.js`, async () => {
        const g = await bench(device);
        g.renderer.shadowMap.render = threeShadowRender;
        g._leanShadowMaps();
        g.setShadows(PRESETS.moyen.shadows);
        g.renderer.shadowMap.render([g.sunLight, g.detailLight]);
        for (const light of [g.sunLight, g.detailLight]) {
            const map = light.shadow.map;
            assert.ok(map.depthTexture instanceof DepthTexture, 'profondeur en texture (et non renderbuffer DEPTH24)');
            assert.equal(map.depthTexture.type, UnsignedShortType, 'DEPTH_COMPONENT16 (three.js : getInternalDepthFormat)');
            assert.deepEqual([map.width, map.height, map.depthTexture.image.width], [size, size, size]);
        }
        // Carte gardée d'une image à l'autre ; ombres coupées puis rendues à la même finesse : refaite allégée
        const map = g.sunLight.shadow.map;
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
}

// Lumière du ciel (Lighting.js) sur un renderer factice : cube de l'IBL et ping-pong du PMREM
async function skyEnvironment() {
    const { SkyEnvironment } = await import('../js/Lighting.js');
    const renderer = { compile() {}, getRenderTarget: () => null, setRenderTarget() {} };
    const env = new SkyEnvironment(renderer, { halfFloat: true });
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

test('US-184 : partout, cube de l\'éclairage sans profondeur et ping-pong du PMREM rendu après chaque calcul', async () => {
    const { env, freed } = await skyEnvironment();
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

test('US-184 : partout, cubemap du ciel sans tampon de profondeur et passe des ombres précédée dès la construction', () => {
    // (Graphics construit seulement avec une carte graphique : source lue ; dans le jeu, graphicsCaps().skyCubeDepth, relevé
    // par le troisième test de tests/e2e/iphone.spec.js et par tools/captures-invisibles.mjs sur ordinateur et iPad)
    const source = readFileSync(new URL('../js/Graphics.js', import.meta.url), 'utf8');
    assert.match(source, /new WebGLCubeRenderTarget\(skyCubeSize, \{ type: hdrType, depthBuffer: false \}\)/);
    assert.match(source, /this\._leanShadowMaps\(\);\n/);
    assert.doesNotMatch(source, /leanTargets/, 'plus d\'option : partout');
});
