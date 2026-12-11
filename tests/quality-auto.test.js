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
// Banc de js/sim/SettingsUi.js : vraie section, Settings et reste du jeu factices (préréglage choisi par le jeu, en vol)
async function settingsUi(preset) {
    globalThis.document = { getElementById: () => stub() };
    const { installSettingsUi } = await import('../js/sim/SettingsUi.js');
    const calls = [];
    const graphics = stub({ setResolution: (resolution, options) => calls.push({ resolution, keep: options?.keep ?? false }) });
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
    return { calls, graphics, settings };
}

test('SettingsUi : baisse du préréglage par le jeu sans retour de la résolution au plafond, choix du joueur inchangé', async () => {
    try {
        const { calls, graphics, settings } = await settingsUi('ultra');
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

// Moyen → Bas (lot 13a, 11/12/2026) : Bas plafonne les images à 30 i/s (Settings.js, fps: 30). Un appareil entre 37,5 et
// 45 i/s en Moyen (sous 75 % des 60 visées : baisse jusque-là) passait en Bas et perdait des images en plus de l'image.
// Pas de baisse tant que les i/s moyennes de la fenêtre restent au moins à 1,25 × le plafond du préréglage suivant ; plus
// bas, la baisse reste (Bas plafonné à 30 est plus régulier qu'un Moyen sans marge). Ultra → Haut et Haut → Moyen : 60 i/s
// visées ou aucun plafond, rien ne change
const presetFps = Object.fromEntries(Object.entries(PRESETS).map(([name, preset]) => [name, preset.fps]));
const lowFor = (governor, state, seconds) => {
    const out = [];
    for (let s = 0; s < seconds; s++) out.push(governor.sample({ target: 60, auto: true, flying: true, atFloor: true, ...state }));
    return out.filter(Boolean);
};

test('Moyen à 40 i/s : pas de baisse vers Bas (plafond de 30 i/s), mais à 33 i/s si', () => {
    assert.equal(FpsGovernor.KEEP_ABOVE_CAP, 1.25);
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 40, preset: 'moyen' }, 120), []);
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 37.5, preset: 'moyen' }, 120), [], '1,25 × 30 : gardé');
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 37, preset: 'moyen' }, 10), ['bas']);
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 33, preset: 'moyen' }, 10), ['bas']);
    // Jugé sur les i/s moyennes de la fenêtre de 10 s
    const g = new FpsGovernor({ presetFps });
    const out = [];
    for (let s = 0; s < 10; s++) out.push(g.sample({ fps: s % 2 ? 44 : 34, target: 60, preset: 'moyen', auto: true, flying: true, atFloor: true }));
    assert.deepEqual(out.filter(Boolean), [], 'moyenne de 39 i/s');
});

test('Ultra → Haut et Haut → Moyen à 40 i/s : baisse inchangée', () => {
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 40, preset: 'haut' }, 10), ['moyen']);
    assert.deepEqual(lowFor(new FpsGovernor({ presetFps }), { fps: 40, preset: 'ultra' }, 10), ['haut']);
    // Sans table des plafonds (module seul) : comme avant
    assert.deepEqual(lowFor(new FpsGovernor(), { fps: 40, preset: 'moyen' }, 10), ['bas']);
});

test('SettingsUi : la qualité automatique connaît le plafond d\'images de chaque préréglage (Moyen à 40 i/s gardé)', async () => {
    try {
        const { graphics, settings } = await settingsUi('moyen');
        for (let s = 0; s < 60; s++) graphics.onSecond(40, true);
        assert.equal(settings.preset, 'moyen');
        for (let s = 0; s < FpsGovernor.WINDOW; s++) graphics.onSecond(30, true);
        assert.equal(settings.preset, 'bas');
    } finally {
        delete globalThis.document;
    }
});
