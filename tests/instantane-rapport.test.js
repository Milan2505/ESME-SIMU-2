// US-155, relecture du 19/12/2026 : instantanés gardés pour le rapport (js/SnapshotStore.js) : rangés dans l'ordre où ils
// ont commencé, « Envoyer le rapport » attend ceux en cours (3 s au plus), et celui demandé mais pas encore commencé.
// Vu dans le vrai jeu : tests/e2e/anomalies.spec.js (rapport demandé pendant l'encodage d'un instantané).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotStore } from '../js/SnapshotStore.js';

const later = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
};

test('rangés dans l\'ordre où ils ont commencé, pas dans celui où ils finissent', async () => {
    const store = new SnapshotStore();
    const a = later(), b = later();
    store.add(a.promise);
    store.add(b.promise);
    b.resolve({ debut: 200, type: 'b' });
    await new Promise((r) => setTimeout(r, 0));
    a.resolve({ debut: 100, type: 'a' });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(store.list.map((s) => s.type), ['a', 'b']);
});

test('les 3 derniers commencés gardés', async () => {
    const store = new SnapshotStore();
    for (const debut of [400, 100, 300, 200]) await store.add(Promise.resolve({ debut }));
    assert.deepEqual(store.list.map((s) => s.debut), [200, 300, 400]);
});

test('échec : rien de gardé, plus en cours, erreur rendue à l\'appelant', async () => {
    const store = new SnapshotStore();
    await assert.rejects(store.add(Promise.reject(new Error('copie impossible'))), /copie impossible/);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(store.busy(), false);
    assert.deepEqual(store.list, []);
});

test('settle : attend l\'instantané en cours, puis le rapport le contient', async () => {
    const store = new SnapshotStore();
    const a = later();
    store.add(a.promise);
    assert.equal(store.busy(), true);
    setTimeout(() => a.resolve({ debut: 1 }), 30);
    assert.equal(await store.settle(3000), true);
    assert.equal(store.list.length, 1);
});

test('settle : instantané demandé, pas encore commencé, attendu aussi', async () => {
    const store = new SnapshotStore();
    let requested = true;
    setTimeout(() => {
        requested = false;
        store.add(new Promise((r) => setTimeout(() => r({ debut: 5 }), 20)));
    }, 20);
    assert.equal(await store.settle(3000, () => requested), true);
    assert.equal(store.list.length, 1);
});

test('settle : 3 s au plus (horloge simulée), faux si toujours en cours', async () => {
    let t = 0;
    const store = new SnapshotStore({ now: () => t, sleep: async (ms) => { t += ms; } });
    store.add(new Promise(() => {}));
    assert.equal(await store.settle(3000), false);
    assert.ok(t >= 3000 && t < 3100, `attendu ${t} ms`);
});

test('settle sans rien en cours : tout de suite', async () => {
    const store = new SnapshotStore({ sleep: () => assert.fail('aucune attente') });
    assert.equal(await store.settle(3000), true);
});
