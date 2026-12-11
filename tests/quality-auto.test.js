// Préréglage choisi par le jeu (js/QualityAuto.js) : premier lancement d'après l'appareil, baisse d'un cran si les i/s
// restent bas en vol, jamais quand le joueur a choisi lui-même
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gpuClass, pickPreset, stepDown, FpsGovernor, PRESET_ORDER } from '../js/QualityAuto.js';
import { PRESETS } from '../js/Settings.js';

test('chaque préréglage de l\'ordre existe dans Settings.js', () => {
    assert.deepEqual([...PRESET_ORDER].sort(), Object.keys(PRESETS).sort());
});

test('classe de la carte graphique d\'après le nom WebGL', () => {
    const cases = {
        'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU (0x00002F58) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'haut-de-gamme',
        'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0 ps_5_0, D3D11)': 'haut-de-gamme',
        'ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)': 'dediee',
        'ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11)': 'dediee',
        'ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)': 'haut-de-gamme',
        'ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)': 'dediee',
        'ANGLE (Intel, Intel(R) Graphics (0x00007D67) Direct3D11 vs_5_0 ps_5_0, D3D11)': 'integree',
        'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)': 'integree',
        'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)': 'integree',
        'Apple GPU': 'integree',
        'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)': 'haut-de-gamme',
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)': 'logiciel',
        'llvmpipe (LLVM 15.0.7, 256 bits)': 'logiciel',
        '': 'inconnue',
    };
    for (const [name, expected] of Object.entries(cases)) assert.equal(gpuClass(name), expected, name);
});

test('préréglage du premier lancement', () => {
    assert.equal(pickPreset({ renderer: 'Apple GPU', phone: true }), 'bas');
    assert.equal(pickPreset({ renderer: 'Apple GPU', tablet: true }), 'moyen');
    assert.equal(pickPreset({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU)' }), 'ultra');
    assert.equal(pickPreset({ renderer: 'ANGLE (Intel, Intel(R) Graphics (0x00007D67))' }), 'moyen');
    assert.equal(pickPreset({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1060)' }), 'haut');
    assert.equal(pickPreset({ renderer: 'SwiftShader' }), 'tresbas');
    assert.equal(pickPreset({ renderer: '' }), 'haut');   // nom masqué : comme avant le chantier
    assert.equal(pickPreset({ renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080)', memoryGB: 4 }), 'bas');
});

test('cran inférieur', () => {
    assert.equal(stepDown('ultra'), 'haut');
    assert.equal(stepDown('bas'), 'tresbas');
    assert.equal(stepDown('tresbas'), null);
});

test('baisse en vol : 10 s sous 75 % des i/s visées, résolution au plancher, préréglage choisi par le jeu ; au plus une fois par minute', () => {
    assert.equal(FpsGovernor.WINDOW, 10);
    assert.ok(FpsGovernor.HOLD >= 60);
    const g = new FpsGovernor();
    const low = { fps: 30, target: 60, preset: 'ultra', auto: true, flying: true, atFloor: true };
    for (let s = 0; s < FpsGovernor.WINDOW - 1; s++) assert.equal(g.sample(low), null);
    assert.equal(g.sample(low), 'haut');
    // Puis rien pendant le temps de juger le nouveau préréglage
    for (let s = 0; s < FpsGovernor.HOLD; s++) assert.equal(g.sample({ ...low, preset: 'haut' }), null);
});

test('pas de baisse si le joueur a choisi, au sol, résolution encore réglable, ou une seconde correcte', () => {
    for (const change of [{ auto: false }, { flying: false }, { atFloor: false }]) {
        const g = new FpsGovernor();
        for (let s = 0; s < 60; s++) assert.equal(g.sample({ fps: 20, target: 60, preset: 'ultra', auto: true, flying: true, atFloor: true, ...change }), null);
    }
    const g = new FpsGovernor();
    for (let s = 0; s < 60; s++) {
        const fps = s % 10 === 9 ? 58 : 30;   // une seconde correcte toutes les 10 : remise à zéro
        assert.equal(g.sample({ fps, target: 60, preset: 'ultra', auto: true, flying: true, atFloor: true }), null);
    }
});

test('jamais sous « Bas » en vol', () => {
    const g = new FpsGovernor();
    for (let s = 0; s < 100; s++) assert.equal(g.sample({ fps: 10, target: 60, preset: 'bas', auto: true, flying: true, atFloor: true }), null);
});

// Objet factice : toute propriété lue est un objet factice appelable (sections de simulator.js lues par S) ; overrides :
// valeurs imposées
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

// Baisse par le jeu (js/sim/SettingsUi.js, lot 13a du 11/12/2026) : la résolution garde son rapport de pixels
// (setResolution('auto', { keep: true }), voir tests/resolution-auto.test.js) ; choix du joueur : remise au plafond
test('SettingsUi : baisse du préréglage par le jeu sans retour de la résolution au plafond, choix du joueur inchangé', async () => {
    globalThis.document = { getElementById: () => stub() };
    try {
        const { installSettingsUi } = await import('../js/sim/SettingsUi.js');
        const calls = [];
        const graphics = stub({ setResolution: (resolution, options) => calls.push({ resolution, keep: options?.keep ?? false }) });
        const settings = Object.assign(new EventTarget(), {
            preset: 'ultra', auto: true, values: { ...PRESETS.ultra },
            buildForm() {},
            applyPreset(name, { auto = this.auto } = {}) {
                Object.assign(this, { preset: name, auto, values: { ...PRESETS[name] } });
                this.dispatchEvent(new CustomEvent('change', { detail: this.values }));
            },
        });
        const S = stub({ graphics, settings, TEST_MODE: false, weather: null, replay: null,
            game: { inMenu: false, inHangar: false, choosingSpawn: false } });
        installSettingsUi(S);
        assert.deepEqual(calls, [{ resolution: 'auto', keep: false }], 'réglages du départ : plafond');
        // 10 s à 20 i/s en Ultra, résolution au plancher : la qualité automatique passe en Haut
        for (let s = 0; s < FpsGovernor.WINDOW; s++) graphics.onSecond(20, true);
        assert.equal(settings.preset, 'haut');
        assert.deepEqual(calls.at(-1), { resolution: 'auto', keep: true });
        // Le joueur choisit Bas : retour au plafond, comme avant
        settings.applyPreset('bas', { auto: false });
        assert.deepEqual(calls.at(-1), { resolution: 'auto', keep: false });
        assert.equal(calls.length, 3);
    } finally {
        delete globalThis.document;
    }
});
