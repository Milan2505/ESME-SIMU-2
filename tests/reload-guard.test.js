// Rechargements automatiques comptés (js/ReloadGuard.js) : au plus 3 en 10 minutes, puis le jeu ne recharge plus seul
// (audit du 01/12/2026 : rechargements sans fin d'un appareil dont le menu même fait perdre le contexte WebGL)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowReload, resetReloads, MAX_RELOADS, RELOAD_WINDOW, RELOADS_KEY } from '../js/ReloadGuard.js';

function memoryStorage() {
    const data = new Map();
    return () => ({ getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) });
}

test('trois rechargements automatiques, pas un de plus dans la fenêtre ; à nouveau permis ensuite', () => {
    const storage = memoryStorage();
    assert.equal(MAX_RELOADS, 3);
    for (let i = 0; i < MAX_RELOADS; i++) assert.equal(allowReload(storage, 1000 + i * 5000), true, `rechargement ${i + 1}`);
    assert.equal(allowReload(storage, 20000), false, 'quatrième en quelques secondes : refusé');
    assert.equal(allowReload(storage, 1000 + RELOAD_WINDOW + 10000), true, 'les premiers sont sortis de la fenêtre');
});

test('bouton du message : compte remis à zéro ; stockage illisible ou refusé', () => {
    const storage = memoryStorage();
    for (let i = 0; i < MAX_RELOADS; i++) allowReload(storage, 1000);
    resetReloads(storage);
    assert.equal(allowReload(storage, 2000), true);
    storage().setItem(RELOADS_KEY, 'pas du json');
    assert.equal(allowReload(storage, 3000), true);
    const refused = () => { throw new Error('SecurityError'); };
    assert.equal(allowReload(refused, 3000), true, 'stockage refusé : comme avant, rechargement permis');
    assert.doesNotThrow(() => resetReloads(refused));
});
