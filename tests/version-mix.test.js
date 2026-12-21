// Filet du mélange de versions (US-173, js/VersionMix.js) : version de la page (<meta name="esme-version">) et du code
// (js/Version.js) différentes -> mélange ; premier constat : rechargement ; même mélange revu après le rechargement :
// « Fermez puis rouvrez le simulateur » (pas de boucle) ; versions égales : rien, mémoire du mélange effacée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageVersion, judgeVersionMix, mixMessage, MIX_KEY, MIX_RETRY_MS } from '../js/VersionMix.js';

function memory() {
    const map = new Map();
    return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

test('pageVersion : lue dans la balise meta ; absente ou vide : null', () => {
    const doc = (content) => ({ querySelector: () => (content === undefined ? null : { getAttribute: () => content }) });
    assert.equal(pageVersion(doc('1120')), 1120);
    assert.equal(pageVersion(doc(undefined)), null);
    assert.equal(pageVersion(doc('0')), null);
    assert.equal(pageVersion(doc('')), null);
});

test('versions égales ou page sans version : pas de mélange, mémoire effacée', () => {
    const storage = memory();
    storage.setItem(MIX_KEY, '{"page":2,"code":1,"le":0}');
    assert.equal(judgeVersionMix({ page: 3, code: 3, storage }).mix, false);
    assert.equal(storage.getItem(MIX_KEY), null);
    assert.equal(judgeVersionMix({ page: null, code: 3, storage }).mix, false);
});

test('mélange : rechargement, puis, même mélange après le rechargement, « Fermez puis rouvrez »', () => {
    const storage = memory();
    const first = judgeVersionMix({ page: 1095, code: 1089, storage, now: 1000 });
    assert.deepEqual(first, { mix: true, reload: true, versions: { page: 1095, code: 1089 } });
    assert.equal(mixMessage(first).titre, 'Une mise à jour est en cours d\'installation');
    const again = judgeVersionMix({ page: 1095, code: 1089, storage, now: 4000 });
    assert.equal(again.mix, true);
    assert.equal(again.reload, false);
    assert.equal(mixMessage(again).titre, 'Fermez puis rouvrez le simulateur pour finir la mise à jour');
    // (autre mélange, ou le même bien plus tard : nouveau rechargement)
    assert.equal(judgeVersionMix({ page: 1096, code: 1089, storage, now: 5000 }).reload, true);
    assert.equal(judgeVersionMix({ page: 1096, code: 1089, storage, now: 5000 + MIX_RETRY_MS + 1 }).reload, true);
});

test('stockage indisponible : mélange signalé sans rechargement (pas de boucle possible)', () => {
    const broken = { getItem: () => { throw new Error('refusé'); }, setItem: () => { throw new Error('refusé'); }, removeItem() {} };
    assert.deepEqual(judgeVersionMix({ page: 2, code: 1, storage: broken }), { mix: true, reload: false, versions: { page: 2, code: 1 } });
    assert.equal(judgeVersionMix({ page: 2, code: 1, storage: null }).reload, false);
});
