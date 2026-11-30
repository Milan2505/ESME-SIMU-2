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
