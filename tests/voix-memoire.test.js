// US-183 (décision de Milan du 22/12/2026) : mémoire des voix réalistes (js/RadioVoices.js, js/MemoryInventory.js).
// V2 : voix préparées à la sortie du menu (départ du vol), fil de calcul arrêté au retour au menu ; avant, les trois modèles
// français étaient préparés dès l'ouverture de la page (194 Mo d'inventaire, ~530 Mo réels) et gardés au menu, où aucune
// phrase n'est dite. V4 : poste « voix » de l'inventaire au coût réel d'un modèle préparé (mémoire privée mesurée par
// tools/memoire-cibles.mjs --voix), pas à la taille du fichier (2,7 fois moins).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { RadioVoices } = await import('../js/RadioVoices.js');
const { voiceModelBytes, MB } = await import('../js/MemoryInventory.js');

const tick = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

// Fil de calcul factice : chaque modèle « préparé » au tick suivant, chaque phrase calculée (comme VoiceWorker.js)
function fakeWorkers() {
    const world = { created: 0, terminated: 0, posted: [], alive: null, signals: [], warnings: [] };
    globalThis.Worker = class {
        constructor() { world.created++; world.alive = this; this.dead = false; }
        postMessage(message) {
            world.posted.push(message);
            setTimeout(() => {
                if (this.dead || message.type === 'cancel') return;
                if (message.type === 'load') {
                    this.onmessage?.({ data: { type: 'progress', model: message.model, loaded: 60 * MB, total: 60 * MB } });
                    return this.onmessage?.({ data: { id: message.id, type: 'loaded' } });
                }
                this.onmessage?.({ data: { id: message.id, type: 'audio', samples: new Float32Array(4), sampleRate: 22050 } });
            }, 0);
        }
        terminate() { this.dead = true; world.terminated++; if (world.alive === this) world.alive = null; }
    };
    globalThis.dispatchEvent = (event) => { if (event.type === 'esme-cdn-echec') world.signals.push(event.detail); return true; };
    const { warn } = console;
    console.warn = (...args) => world.warnings.push(args.join(' '));
    world.restore = () => { console.warn = warn; };
    world.loads = () => world.posted.filter((m) => m.type === 'load').map((m) => m.model);
    return world;
}

// Page ouverte comme dans le jeu : voix réalistes choisies, menu principal affiché (js/sim/MainMenu.js, AtcWindow.js)
function atMenu() {
    const voices = new RadioVoices();
    voices.mode = 'neural';
    voices.leaveGame();
    return voices;
}

test('menu à l\'ouverture de la page : aucune voix préparée, aucun fil de calcul, poste « voix » à 0, même si le joueur règle les voix', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.preload();               // (fenêtre radio, leçon : appels qui préparaient d'avance)
        voices.setLanguage('en');       // (langue réglée au menu)
        voices.setMode('system');
        voices.setMode('neural');       // (voix réalistes rechoisies au menu)
        await tick(10);
        assert.equal(world.created, 0, 'aucun fil de calcul au menu');
        assert.deepEqual(world.loads(), []);
        assert.equal(voices.loadedBytes(), 0);
        assert.equal(voices.status.state, 'idle');
    } finally { world.restore(); }
});

test('sortie du menu pour une partie : les voix de la langue sont préparées, pilote d\'abord', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.enterGame();
        await tick(10);
        assert.equal(world.created, 1);
        assert.deepEqual(world.loads(), ['fr_FR-tom-medium', 'fr_FR-upmc-medium', 'fr_FR-siwis-medium']);
        assert.equal(voices.status.state, 'ready');
        assert.ok(voices.loadedBytes() > 0);
        // Message de la tour : dit avec la voix prévue (calcul demandé au modèle de la tour)
        const clip = await voices.prepare('F-HESM, piste 36, autorisé au décollage', 'tower');
        assert.ok(world.posted.some((m) => m.type === 'synth' && m.model === 'fr_FR-siwis-medium'));
        assert.equal(typeof clip.play, 'function');
    } finally { world.restore(); }
});

test('appareil à mémoire comptée (rien de préparé d\'avance) : sortie du menu sans préparation, modèle chargé au premier message', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.preloadInGame = false;   // (voiceStartup : preload faux, AtcWindow.js)
        voices.enterGame();
        await tick(10);
        assert.equal(world.created, 0);
        await voices.prepare('Bonjour', 'tower');
        await tick(5);
        assert.deepEqual(world.loads(), ['fr_FR-siwis-medium']);
    } finally { world.restore(); }
});

test('retour au menu : fil de calcul arrêté, poste « voix » à 0, sans anomalie ; partie suivante : voix préparées de nouveau', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.enterGame();
        await tick(10);
        await voices.prepare('Bonjour', 'pilot');   // (une phrase calculée : modèle en service)
        voices.leaveGame();
        await tick(10);
        assert.equal(world.terminated, 1, 'fil arrêté');
        assert.equal(world.alive, null);
        assert.equal(voices.loadedBytes(), 0);
        assert.equal(voices.status.state, 'idle', 'pas un abandon des voix réalistes');
        assert.equal(world.signals.length + world.warnings.length, 0, 'ni anomalie ni avertissement');
        voices.enterGame();
        await tick(10);
        assert.equal(world.created, 2, 'nouveau fil à la partie suivante');
        assert.equal(voices.status.state, 'ready');
        assert.deepEqual(world.loads().slice(3), ['fr_FR-tom-medium', 'fr_FR-upmc-medium', 'fr_FR-siwis-medium']);
    } finally { world.restore(); }
});

test('retour au menu pendant la préparation : préparation abandonnée sans anomalie, rien de relancé au menu', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.enterGame();
        voices.leaveGame();   // (avant la réponse du premier modèle)
        await tick(10);
        assert.equal(world.alive, null);
        assert.equal(voices.loadedBytes(), 0);
        assert.equal(voices.status.state, 'idle');
        assert.equal(world.signals.length + world.warnings.length, 0);
        assert.equal(world.created, 1, 'aucun fil recréé au menu');
    } finally { world.restore(); }
});

// --- V4 : coût réel ----------------------------------------------------------------------------------------------------
// Mesures de tools/memoire-cibles.mjs --voix (Chromium de Playwright, Windows, 22/12/2026, note US-183 § 4) : mémoire privée des
// processus de rendu, page avec le fil de calcul seul à 86 Mo. Le poste « voix » doit en être à 20 % près (critère V4).
const FILES = { tom: 60.6, siwis: 60.3, upmc: 73.2, jenny: 60.3 };   // Mo des fichiers .onnx
const MEASURED = [
    { files: ['tom'], spoken: false, mo: 418 - 86 },
    { files: ['tom', 'siwis'], spoken: false, mo: 491 - 86 },
    { files: ['tom', 'siwis', 'upmc'], spoken: false, mo: 614 - 86 },
    { files: ['tom', 'siwis', 'upmc', 'jenny'], spoken: false, mo: 673 - 86 },
    { files: ['tom', 'siwis', 'upmc', 'jenny'], spoken: true, mo: 799 - 86 },
    { files: ['tom'], spoken: true, mo: 539 - 100 },   // (nouveau fil après l'arrêt du premier : page à 100 Mo)
    // Second relevé, 22/12/2026, après la correction (page avec le fil seul : 92 Mo ; après l'arrêt : 105 Mo)
    { files: ['tom'], spoken: false, mo: 425 - 92 },
    { files: ['tom', 'siwis'], spoken: false, mo: 500 - 92 },
    { files: ['tom', 'siwis', 'upmc'], spoken: false, mo: 620 - 92 },
    { files: ['tom', 'siwis', 'upmc', 'jenny'], spoken: false, mo: 679 - 92 },
    { files: ['tom', 'siwis', 'upmc', 'jenny'], spoken: true, mo: 806 - 92 },
    { files: ['tom'], spoken: false, mo: 417 - 105 },
    { files: ['tom'], spoken: true, mo: 486 - 105 },
];

test('poste « voix » : coût réel des modèles préparés, à 20 % près de la mémoire privée mesurée (et plus la taille des fichiers)', () => {
    assert.equal(voiceModelBytes({ files: [] }), 0, 'aucun modèle : rien');
    for (const { files, spoken, mo } of MEASURED) {
        const bytes = voiceModelBytes({ files: files.map((f) => FILES[f] * MB), spoken });
        const ratio = bytes / MB / mo;
        assert.ok(ratio >= 0.8 && ratio <= 1.2, `${files.join(' + ')}${spoken ? ', après une phrase' : ''} : ${(bytes / MB).toFixed(0)} Mo pour ${mo} mesurés (${ratio.toFixed(2)})`);
    }
});

test('poste « voix » de RadioVoices : coût réel tant que le fil de calcul vit, 0 une fois arrêté', async () => {
    const world = fakeWorkers();
    try {
        const voices = atMenu();
        voices.enterGame();
        await tick(10);
        const prepared = voices.loadedBytes();
        assert.equal(prepared, voiceModelBytes({ files: [60 * MB, 60 * MB, 60 * MB] }), 'trois modèles préparés, aucune phrase');
        assert.ok(prepared / MB > 3 * 60 * 2, `bien plus que la taille des fichiers (${(prepared / MB).toFixed(0)} Mo)`);
        await voices.prepare('Bonjour', 'tower');
        await tick(5);
        assert.equal(voices.loadedBytes(), voiceModelBytes({ files: [60 * MB, 60 * MB, 60 * MB], spoken: true }), 'après la première phrase');
        voices.leaveGame();
        assert.equal(voices.loadedBytes(), 0);
    } finally { world.restore(); }
});
