// Voix de la radio (js/RadioVoices.js) : stop() coupe tout le message, pas seulement le morceau en cours (audit du
// 30/11/2026 : après R ou la voix coupée, la suite de l'ATIS était dite par-dessus les nouveaux messages)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { RadioVoices } = await import('../js/RadioVoices.js');

// Voix neuronale déjà chargée, calcul et lecture remplacés : chaque morceau est noté quand il est joué
function voicesWith(onPlay) {
    const voices = new RadioVoices();
    voices.mode = 'neural';
    for (const lang of Object.keys(voices._cast)) for (const cast of Object.values(voices._cast[lang])) voices._loaded.add(cast.model);
    voices._synthesizeRetry = async (cast, part) => ({ samples: [0], part });
    voices._play = async (data) => onPlay(data.part);
    return voices;
}

test('ATIS coupé par stop() pendant la première phrase : les phrases suivantes ne sont pas dites', async () => {
    const played = [];
    const voices = voicesWith((part) => {
        played.push(part);
        if (played.length === 1) voices.stop();
    });
    const clip = await voices.prepare('Information Bravo. Piste 36 en service. Vent calme.', 'atis');
    await clip.play();
    assert.deepEqual(played, ['Information Bravo.']);
});

test('sans arrêt, l\'ATIS est dit en entier ; un message préparé après stop() est dit en entier', async () => {
    const played = [];
    const voices = voicesWith((part) => played.push(part));
    voices.stop();
    const clip = await voices.prepare('Information Bravo. Piste 36 en service. Vent calme.', 'atis');
    await clip.play();
    assert.equal(played.length, 3);
});

// --- Voix réalistes indisponibles (04/12/2026) -----------------------------------------------------------------------
// Rapports v587 et v589 : « cdn-indisponible » des voix à chaque chargement, deux fois (préparation lancée deux fois de
// suite), en alerte. Ici : fil de calcul factice qui répond comme VoiceWorker.js (téléchargement raté : erreur avec sa
// cause), voix de l'ordinateur factice qui note chaque texte dit ; repli propre attendu : une seule anomalie, au bon
// niveau, aucun nouvel essai, chaque message dit une fois et une seule.
const { voiceFailureGravity } = await import('../js/RadioVoices.js');

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeWorld({ load = () => ({ type: 'loaded' }), speech = true } = {}) {
    const world = { posted: [], spoken: [], signals: [], warnings: [], errors: [], workers: 0 };
    globalThis.Worker = class {
        constructor() { world.workers++; world.worker = this; }
        postMessage(message) {
            world.posted.push(message);
            setTimeout(() => {
                if (message.type === 'cancel') return;
                if (message.type === 'load') {
                    const answer = load(message.model);
                    if (answer === 'crash') return this.onerror?.({ message: 'fil planté', preventDefault() {} });
                    return this.onmessage?.({ data: { id: message.id, ...answer } });
                }
                this.onmessage?.({ data: { id: message.id, type: 'audio', samples: new Float32Array(4), sampleRate: 22050 } });
            }, 0);
        }
        terminate() {}
    };
    globalThis.window.speechSynthesis = speech ? {
        speak(utterance) { world.spoken.push(utterance.text); setTimeout(() => utterance.onend?.(), 0); },
        cancel() {}, getVoices: () => [],
    } : undefined;
    globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    globalThis.dispatchEvent = (event) => { if (event.type === 'esme-cdn-echec') world.signals.push(event.detail); return true; };
    world.restore = () => { console.warn = warn; console.error = error; };
    const { warn, error } = console;
    console.warn = (...args) => world.warnings.push(args.join(' '));
    console.error = (...args) => world.errors.push(args.join(' '));
    return world;
}

const offline = { type: 'error', message: 'Failed to fetch', kind: 'reseau', status: 0 };
const loads = (world) => world.posted.filter((m) => m.type === 'load').length;

test('réseau coupé : une seule anomalie « info », aucune erreur console, plus aucun essai, tous les messages dits par la voix de l\'ordinateur', async () => {
    const world = fakeWorld({ load: () => offline });
    try {
        const voices = new RadioVoices();
        voices.mode = 'neural';
        voices._play = async () => assert.fail('voix réaliste jouée');
        // Ouverture de la page : préparation, puis langue (AtcWindow.js) : avant, deux préparations et deux échecs signalés
        voices.preload();
        voices.setLanguage('fr');
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(voices.status.state, 'error');
        assert.deepEqual(world.signals, [{ service: 'voix', detail: 'Failed to fetch', gravite: 'info' }]);
        assert.equal(world.errors.length, 0, world.errors.join('\n'));
        assert.equal(world.warnings.length, 1);
        const before = loads(world);
        assert.equal(before, 1, 'un seul téléchargement demandé (le premier modèle, en échec)');
        // Fenêtre radio rouverte, leçon, langue, moniteur, alarmes du F-15 : aucun nouvel essai
        voices.preload();
        voices.setLanguage('en');
        voices.setLanguage('fr');
        voices.preloadInstructor('fr', true);
        assert.equal(await voices.synthesize('Bingo'), null);
        const texts = ['ESME Tour, F-HESM, bonjour', 'F-HESM, piste 36, autorisé au décollage', 'Information Bravo. Piste 36.', 'Roulez point d\'arrêt'];
        const roles = ['pilot', 'tower', 'atis', 'ground'];
        for (let i = 0; i < texts.length; i++) await (await voices.prepare(texts[i], roles[i])).play();
        await voices.speakInstructor('Tirez doucement sur le manche');
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(loads(world), before, 'aucun nouveau téléchargement');
        assert.equal(world.posted.filter((m) => m.type === 'synth').length, 0);
        assert.deepEqual(world.spoken, [...texts, 'Tirez doucement sur le manche'], 'chaque message dit une fois');
        assert.equal(world.signals.length, 1);
        assert.equal(world.errors.length, 0);
    } finally { world.restore(); }
});

test('gravité : réseau et CDN en panne « info » ; adresse introuvable, calcul en échec, pas de repli : « alerte »', async () => {
    assert.equal(voiceFailureGravity({ kind: 'reseau' }), 'info');
    assert.equal(voiceFailureGravity({ kind: 'http', status: 503 }), 'info');
    assert.equal(voiceFailureGravity({ kind: 'http', status: 404 }), 'alerte');
    assert.equal(voiceFailureGravity({ kind: 'calcul' }), 'alerte');
    assert.equal(voiceFailureGravity({ kind: 'reseau' }, { fallback: false }), 'alerte');
    for (const [answer, speech, gravite] of [
        [{ type: 'error', message: 'x.onnx.json : 404', kind: 'http', status: 404 }, true, 'alerte'],
        [{ type: 'error', message: 'x.onnx.json : 503', kind: 'http', status: 503 }, true, 'info'],
        ['crash', true, 'alerte'],
        [offline, false, 'alerte'],
    ]) {
        const world = fakeWorld({ load: () => answer, speech });
        try {
            const voices = new RadioVoices();
            voices.mode = 'neural';
            voices.preload();
            for (let i = 0; i < 5; i++) await tick();
            assert.equal(voices.status.state, 'error');
            assert.equal(world.signals.length, 1);
            assert.equal(world.signals[0].gravite, gravite, JSON.stringify(answer));
            assert.equal(world.errors.length, 0, world.errors.join('\n'));
            // Sans voix de l'ordinateur : message muet le temps de sa lecture, pas d'exception
            const clip = await voices.prepare('Bonjour', 'tower');
            if (speech) await clip.play();
        } finally { world.restore(); }
    }
});

test('fil de calcul impossible à créer : repli sur la voix de l\'ordinateur, une anomalie', async () => {
    const world = fakeWorld();
    globalThis.Worker = class { constructor() { throw new Error('module workers non pris en charge'); } };
    try {
        const voices = new RadioVoices();
        voices.mode = 'neural';
        voices.preload();
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(voices.status.state, 'error');
        assert.equal(world.signals.length, 1);
        assert.equal(world.signals[0].gravite, 'alerte');
        await (await voices.prepare('Bonjour', 'tower')).play();
        assert.deepEqual(world.spoken, ['Bonjour']);
    } finally { world.restore(); }
});

test('voix réalistes déjà entendues, un modèle en échec : seuls ses rôles passent à la voix de l\'ordinateur, sans nouvel essai', async () => {
    // Le modèle de l'ATIS en français (Siwis, aussi la Tour) introuvable ; Tom (pilote) et UPMC (Sol) chargés
    const world = fakeWorld({ load: (model) => (model === 'fr_FR-siwis-medium' ? offline : { type: 'loaded' }) });
    try {
        const voices = new RadioVoices();
        voices.mode = 'neural';
        const played = [];
        voices._play = async (data, role) => { played.push(role); };
        await voices._load('fr_FR-tom-medium');
        await (await voices.prepare('ESME Tour, F-HESM', 'pilot')).play();
        assert.deepEqual(played, ['pilot']);
        voices.preload();
        for (let i = 0; i < 5; i++) await tick();
        assert.notEqual(voices.status.state, 'error', 'voix réalistes gardées');
        assert.equal(world.signals.length, 1);
        const before = loads(world);
        await (await voices.prepare('Information Bravo.', 'atis')).play();
        await (await voices.prepare('Autorisé au décollage', 'tower')).play();
        await (await voices.prepare('Roulez point d\'arrêt', 'ground')).play();
        await (await voices.prepare('Aligné', 'pilot')).play();
        assert.deepEqual(world.spoken, ['Information Bravo.', 'Autorisé au décollage']);
        assert.deepEqual(played, ['pilot', 'ground', 'pilot']);
        assert.equal(loads(world), before, 'modèle en échec plus redemandé');
        assert.equal(world.signals.length, 1);
    } finally { world.restore(); }
});

test('voix réalistes choisies de nouveau par le joueur : un seul nouvel essai, réussi', async () => {
    let online = false;
    const world = fakeWorld({ load: () => (online ? { type: 'loaded' } : offline) });
    try {
        const voices = new RadioVoices();
        voices.mode = 'neural';
        voices.preload();
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(voices.status.state, 'error');
        online = true;
        voices.preload();   // (pas de retour tout seul)
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(voices.status.state, 'error');
        voices.setMode('system');
        voices.setMode('neural');
        for (let i = 0; i < 10; i++) await tick();
        assert.equal(voices.status.state, 'ready');
        assert.equal(world.signals.length, 1);
    } finally { world.restore(); }
});
