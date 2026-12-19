// US-155, relecture du 19/12/2026 : fil de calcul des instantanés (js/SnapshotChannel.js) créé une fois, essayé, et repli
// sur le fil principal dès qu'il échoue (création refusée, script illisible : onerror, réponse d'erreur, contexte 2D
// refusé dans OffscreenCanvas). Fils simulés : réponses écrites par le test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotChannel } from '../js/SnapshotChannel.js';

// Fil simulé : messages reçus gardés ; answer(fn) : réponse de chaque message (fn(message) -> réponse, ou null : aucune)
class FakeWorker {
    constructor(answer = (m) => ({ id: m.id, ok: true, result: m.kind === 'essai' ? 1 : `fait:${m.kind}` })) {
        this.received = [];
        this.answer = answer;
        this.terminated = false;
    }
    postMessage(message) {
        this.received.push(message);
        const reply = this.answer(message);
        if (reply) setTimeout(() => this.onmessage?.({ data: reply }), 0);
    }
    terminate() { this.terminated = true; }
}

test('fil prêt après son essai : travaux faits par le fil', async () => {
    const worker = new FakeWorker();
    const channel = new SnapshotChannel(() => worker);
    assert.equal(channel.state, 'attente');
    assert.equal(await channel.usable(1000), true);
    assert.equal(worker.received[0].kind, 'essai');
    assert.equal(await channel.run({ kind: 'image' }), 'fait:image');
    assert.equal(worker.terminated, false, 'fil gardé pour les instantanés suivants');
});

test('création refusée : échec tout de suite, raison gardée', async () => {
    const channel = new SnapshotChannel(() => { throw new Error('Worker refusé'); });
    assert.equal(channel.state, 'echec');
    assert.match(channel.reason, /création : Worker refusé/);
    assert.equal(await channel.usable(1000), false);
    await assert.rejects(channel.run({ kind: 'image' }), (error) => error.back === null);
});

test('script illisible (hors ligne au chargement) : onerror, échec, fil arrêté', async () => {
    const worker = new FakeWorker(() => null);
    const channel = new SnapshotChannel(() => worker);
    worker.onerror({ message: '', preventDefault() {} });
    assert.equal(await channel.usable(1000), false);
    assert.equal(channel.state, 'echec');
    assert.equal(worker.terminated, true);
});

test('contexte 2D refusé dans OffscreenCanvas : l\'essai échoue, fil jamais utilisé', async () => {
    const worker = new FakeWorker((m) => ({ id: m.id, ok: false, error: 'contexte 2D refusé dans OffscreenCanvas' }));
    const channel = new SnapshotChannel(() => worker);
    assert.equal(await channel.usable(1000), false);
    assert.match(channel.reason, /contexte 2D refusé/);
    assert.equal(worker.terminated, true);
});

test('essai sans réponse : pas prêt après l\'attente, état inchangé', async () => {
    const channel = new SnapshotChannel(() => new FakeWorker(() => null));
    assert.equal(await channel.usable(20), false);
    assert.equal(channel.state, 'attente');
});

test('réponse d\'erreur en vol : données rendues (back), plus aucun nouveau travail, travaux en cours finis', async () => {
    let fail = false;
    const pending = [];
    const worker = new FakeWorker((m) => {
        if (m.kind === 'essai') return { id: m.id, ok: true, result: 1 };
        if (m.kind === 'lent') { pending.push(m); return null; }
        return fail ? { id: m.id, ok: false, error: 'convertToBlob refusé', back: { bitmap: 'image rendue' } } : { id: m.id, ok: true, result: 'ok' };
    });
    const channel = new SnapshotChannel(() => worker);
    assert.equal(await channel.usable(1000), true);
    const slow = channel.run({ kind: 'lent' });
    fail = true;
    await assert.rejects(channel.run({ kind: 'image' }), (error) => error.back?.bitmap === 'image rendue');
    assert.equal(channel.state, 'echec');
    await assert.rejects(channel.run({ kind: 'image' }), /convertToBlob refusé/);
    assert.equal(worker.terminated, false, 'travail en cours laissé finir');
    worker.onmessage({ data: { id: pending[0].id, ok: true, result: 'lent fini' } });
    assert.equal(await slow, 'lent fini');
    assert.equal(worker.terminated, true);
});

test('onerror en vol : travaux en cours rejetés, échec', async () => {
    const worker = new FakeWorker((m) => (m.kind === 'essai' ? { id: m.id, ok: true, result: 1 } : null));
    const channel = new SnapshotChannel(() => worker);
    assert.equal(await channel.usable(1000), true);
    const job = channel.run({ kind: 'cible' });
    worker.onerror({ message: 'plus de mémoire' });
    await assert.rejects(job, (error) => /plus de mémoire/.test(error.message) && error.back === null);
    assert.equal(channel.state, 'echec');
    assert.equal(await channel.usable(), false);
});
