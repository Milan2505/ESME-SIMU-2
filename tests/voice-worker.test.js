// Fil de calcul des voix (js/VoiceWorker.js), téléchargement des modèles : relecture du 05/12/2026 (chantier voix-cdn).
// Un modèle Piper pèse 60 Mo : une coupure en cours de transfert (Wi-Fi qui décroche, CDN qui ferme la connexion) est la
// panne la plus probable chez un joueur. Avant : seule la réponse (en-têtes) était réessayée ; un corps coupé faisait
// abandonner les voix réalistes pour la session au premier essai.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const posted = [];
globalThis.self = { postMessage: (message) => posted.push(message) };
const store = new Map();
globalThis.caches = { open: async () => ({ match: async (url) => store.get(url), put: async (url, response) => { store.set(url, response); } }) };
// (attentes entre les essais : immédiates ici)
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, 0, ...args);
await import('../js/VoiceWorker.js');

// Corps qui se coupe après le premier morceau (TypeError « network error » de Chrome)
function cutBody() {
    let sent = false;
    return new ReadableStream({
        pull(controller) {
            if (!sent) { sent = true; controller.enqueue(new Uint8Array(1000)); return; }
            controller.error(new TypeError('network error'));
        },
    });
}

test('modèle coupé en cours de téléchargement : téléchargement repris, pas d\'abandon au premier essai', async () => {
    const asked = [];
    globalThis.fetch = async (url) => {
        asked.push(String(url));
        if (url.endsWith('.onnx.json')) return new Response('{"audio":{"sample_rate":22050}}', { status: 200 });
        const tries = asked.filter((u) => u.endsWith('.onnx')).length;
        if (tries === 1) return new Response(cutBody(), { status: 200, headers: { 'Content-Length': '60000000' } });
        return new Response(new Uint8Array(2000), { status: 200 });
    };
    posted.length = 0;
    self.onmessage({ data: { id: 1, type: 'load', model: 'essai', base: 'https://exemple.invalid/essai' } });
    for (let i = 0; i < 200 && !posted.some((m) => m.id === 1); i++) await new Promise((r) => realTimeout(r, 5));
    const onnx = asked.filter((u) => u.endsWith('.onnx'));
    assert.equal(onnx.length, 2, `modèle redemandé après la coupure (${asked.join(', ')})`);
    // (la suite, ONNX Runtime depuis le CDN, ne se charge pas sous Node : l'échec qui suit n'est plus celui du réseau)
    const answer = posted.find((m) => m.id === 1);
    assert.ok(answer, 'réponse du fil de calcul');
    assert.ok(!/network error/.test(answer.message ?? ''), answer.message);
    assert.ok(store.has('https://exemple.invalid/essai.onnx'), 'modèle complet gardé dans le cache');
});
