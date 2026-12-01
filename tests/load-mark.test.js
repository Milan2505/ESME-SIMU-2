// Marque « chargement lourd » (js/LoadMark.js) : page morte en chargeant (iPhone : mémoire dépassée) reconnue à
// l'ouverture suivante, pas une page rechargée par le jeu ; une raison par chargement (audit du 01/12/2026)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoadMark, LOAD_MARK, LOAD_MARK_MAX_AGE } from '../js/LoadMark.js';

function memoryStorage() {
    const data = new Map();
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}

test('chargements qui se chevauchent : la marque reste tant que l\'un d\'eux dure', () => {
    const storage = memoryStorage(), mark = new LoadMark(() => storage, () => 1000);
    mark.set('partie', true);
    mark.set('f15', true);
    mark.set('f15', false);   // F-15 prêt pendant le préchauffage de la partie
    assert.ok(storage.data.has(LOAD_MARK), 'préchauffage encore en cours : marque gardée');
    assert.deepEqual(LoadMark.takeCrash(() => storage, 2000), ['partie'], 'page tuée à ce moment : reconnue');
    assert.equal(storage.data.has(LOAD_MARK), false, 'marque lue puis effacée');
    mark.set('partie', false);
    assert.equal(storage.data.has(LOAD_MARK), false);
});

test('page quittée normalement (rechargement voulu par le jeu, fermeture) : pas de fausse baisse de qualité', () => {
    const storage = memoryStorage(), mark = new LoadMark(() => storage, () => 1000);
    mark.set('f15', true);
    mark.left();              // pagehide : partie sur une autre carte, mise à jour, changement de carte
    assert.equal(LoadMark.takeCrash(() => storage, 2000), null);
    // Page revenue du cache de navigation, chargement toujours en cours : marque reposée
    mark.resumed();
    assert.deepEqual(LoadMark.takeCrash(() => storage, 2000), ['f15']);
});

test('marque trop vieille, illisible, ancien format, stockage refusé', () => {
    const storage = memoryStorage();
    storage.setItem(LOAD_MARK, JSON.stringify({ at: 1000, reasons: ['partie'] }));
    assert.equal(LoadMark.takeCrash(() => storage, 1000 + LOAD_MARK_MAX_AGE), null);
    storage.setItem(LOAD_MARK, '{pas du json');
    assert.equal(LoadMark.takeCrash(() => storage, 2000), null);
    storage.setItem(LOAD_MARK, '1500');   // (format d'avant le 01/12/2026 : l'heure seule)
    assert.deepEqual(LoadMark.takeCrash(() => storage, 2000), ['?']);
    const refused = () => { throw new Error('SecurityError'); };
    assert.equal(LoadMark.takeCrash(refused), null);
    const mark = new LoadMark(refused);
    assert.doesNotThrow(() => { mark.set('partie', true); mark.left(); mark.resumed(); });
});
