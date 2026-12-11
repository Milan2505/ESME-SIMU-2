// Appareil (js/Device.js) : économie de mémoire (memorySaving, lot 1 de l'optimisation du 11/12/2026) et démarrage des
// voix réalistes qui en découle (voiceStartup de js/RadioVoices.js, branché par js/sim/AtcWindow.js). Faux navigator :
// agent utilisateur, écran tactile et deviceMemory (2, 4, 8 ou absent) de chaque cas
import { test } from 'node:test';
import assert from 'node:assert/strict';

const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { memorySavingFor, deviceMemoryFor, saveDataFor } = await import('../js/Device.js');
const { voiceStartup } = await import('../js/RadioVoices.js');

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const ANDROID_FIREFOX = 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';

const nav = (userAgent, extra = {}) => ({ userAgent, maxTouchPoints: 0, ...extra });

test('memorySaving : ordinateur de 8 Go (plafond de Chrome) ou sans deviceMemory (Firefox, Safari) : non', () => {
    assert.equal(memorySavingFor(nav(WINDOWS, { deviceMemory: 8 })), false);
    assert.equal(memorySavingFor(nav(WINDOWS)), false);
    assert.equal(memorySavingFor(nav(MAC)), false);
});

test('memorySaving : appareil qui annonce 4 Go ou moins (ordinateur, Android, Chromebook) : oui', () => {
    for (const memory of [0.5, 1, 2, 4]) {
        assert.equal(memorySavingFor(nav(WINDOWS, { deviceMemory: memory })), true, `ordinateur ${memory} Go`);
        assert.equal(memorySavingFor(nav(ANDROID, { maxTouchPoints: 5, deviceMemory: memory })), true, `Android ${memory} Go`);
    }
});

test('memorySaving : Android de 8 Go : non ; Android sans deviceMemory (Firefox Android) : oui', () => {
    assert.equal(memorySavingFor(nav(ANDROID, { maxTouchPoints: 5, deviceMemory: 8 })), false);
    assert.equal(memorySavingFor(nav(ANDROID_FIREFOX, { maxTouchPoints: 5 })), true);
});

test('memorySaving : iPhone et iPad (« Macintosh » à écran tactile) : oui, sans deviceMemory', () => {
    assert.equal(memorySavingFor(nav(IPHONE, { maxTouchPoints: 5 })), true);
    assert.equal(memorySavingFor(nav(MAC, { maxTouchPoints: 5 })), true);
});

test('deviceMemory et saveData lus sans erreur quand le navigateur ne les donne pas', () => {
    assert.equal(deviceMemoryFor(nav(MAC)), null);
    assert.equal(deviceMemoryFor(nav(WINDOWS, { deviceMemory: 2 })), 2);
    assert.equal(saveDataFor(nav(WINDOWS)), false);
    assert.equal(saveDataFor(nav(ANDROID, { connection: { saveData: false } })), false);
    assert.equal(saveDataFor(nav(ANDROID, { connection: { saveData: true } })), true);
    assert.equal(memorySavingFor(undefined), false);
});

test('memorySaving() : évalué une fois, à l\'import du module, sur le navigator de la page', async () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    try {
        Object.defineProperty(globalThis, 'navigator', { value: nav(ANDROID, { maxTouchPoints: 5, deviceMemory: 4 }), configurable: true });
        const tight = await import('../js/Device.js?import=android4');
        Object.defineProperty(globalThis, 'navigator', { value: nav(WINDOWS, { deviceMemory: 8 }), configurable: true });
        assert.equal(tight.memorySaving(), true, 'valeur de l\'import gardée');
        const roomy = await import('../js/Device.js?import=pc8');
        assert.equal(roomy.memorySaving(), false);
        // (memoryLimited, qui commande aussi les plafonds du rendu, reste iPhone / iPad seulement)
        assert.equal(roomy.memoryLimited(), false);
        Object.defineProperty(globalThis, 'navigator', { value: nav(ANDROID, { maxTouchPoints: 5, deviceMemory: 2 }), configurable: true });
        assert.equal(roomy.memoryLimited(), false, 'Android de 2 Go : memoryLimited inchangé');
    } finally {
        Object.defineProperty(globalThis, 'navigator', before);
    }
});

test('voix réalistes : ordinateur bien doté inchangé (préparées dès l\'ouverture, trois modèles, voix réalistes par défaut)', () => {
    assert.deepEqual(voiceStartup({ memoryLimited: false, memorySaving: false, memoryGB: 8, saveData: false }),
        { preload: true, lowMemory: false, systemDefault: false });
    assert.deepEqual(voiceStartup({ memoryLimited: false, memorySaving: false, memoryGB: null, saveData: false }),
        { preload: true, lowMemory: false, systemDefault: false });
});

test('voix réalistes : iPhone / iPad inchangés (voix de l\'ordinateur par défaut, un modèle, rien de préparé)', () => {
    assert.deepEqual(voiceStartup({ memoryLimited: true, memorySaving: true, memoryGB: null, saveData: false }),
        { preload: false, lowMemory: true, systemDefault: true });
});

test('voix réalistes : économie de mémoire ou de données : rien de préparé à l\'ouverture ; 2 Go ou moins : un seul modèle', () => {
    assert.deepEqual(voiceStartup({ memoryLimited: false, memorySaving: true, memoryGB: 4, saveData: false }),
        { preload: false, lowMemory: false, systemDefault: false });
    assert.deepEqual(voiceStartup({ memoryLimited: false, memorySaving: true, memoryGB: 2, saveData: false }),
        { preload: false, lowMemory: true, systemDefault: false });
    assert.deepEqual(voiceStartup({ memoryLimited: false, memorySaving: false, memoryGB: 8, saveData: true }),
        { preload: false, lowMemory: false, systemDefault: false });
});
