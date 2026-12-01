// Livrées du R44 (js/R44Model.js) : une livrée plus portée par aucun hélicoptère est rendue à la carte graphique (audit du
// 01/12/2026 : avant, chaque livrée vue restait chargée toute la session, ~22 Mo chacune sur ordinateur, ~5,6 Mo sur
// iPhone ; parcourir les livrées au hangar faisait grossir la mémoire sans fin). Hors navigateur : image factice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Mesh, MeshStandardMaterial, BoxGeometry, Group } from 'three';

globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { paintR44, releaseR44, loadedR44Liveries, R44_LIVERIES, R44_DEFAULT_LIVERY } = await import('../js/R44Model.js');

function heli() {
    const group = new Group();
    const material = new MeshStandardMaterial();
    material.name = 'texture.png';
    group.add(new Mesh(new BoxGeometry(), material));
    return { group, material };
}

test('livrées du R44 : celle qu\'aucun hélicoptère ne porte plus est libérée, celle d\'origine reste', () => {
    const ids = Object.keys(R44_LIVERIES).filter((id) => id !== R44_DEFAULT_LIVERY);
    const mine = heli();
    const disposed = [];
    // Joueur qui parcourt toutes les livrées au hangar puis revient à celle d'origine
    for (const id of [...ids, R44_DEFAULT_LIVERY]) {
        paintR44(mine.group, id);
        const texture = mine.material.map;
        texture.addEventListener('dispose', () => disposed.push(id));
        assert.ok(loadedR44Liveries().length <= 2, `au plus la livrée portée et la précédente en cours de libération : ${loadedR44Liveries()}`);
    }
    assert.deepEqual(loadedR44Liveries(), [R44_DEFAULT_LIVERY]);
    assert.deepEqual(disposed, ids, 'chaque livrée quittée est libérée');
    // Deux hélicoptères avec la même livrée : libérée seulement quand le second la quitte
    const other = heli(), third = heli();
    paintR44(other.group, ids[0]);
    paintR44(third.group, ids[0]);
    assert.equal(other.material.map, third.material.map, 'même texture partagée');
    releaseR44(other.group);
    assert.ok(loadedR44Liveries().includes(ids[0]), 'encore portée par le troisième');
    releaseR44(third.group);
    assert.ok(!loadedR44Liveries().includes(ids[0]), 'plus portée : libérée');
    releaseR44(third.group);   // (déjà retiré : rien)
    assert.deepEqual(loadedR44Liveries(), [R44_DEFAULT_LIVERY]);
});
