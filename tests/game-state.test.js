// États du jeu (js/GameState.js, lot 9 point 2) : chaque changement nommé écrit ce qu'écrivait le code de simulator.js
// qu'il remplace (inMenu, inHangar, choosingSpawn)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameState } from '../js/GameState.js';

const flags = (g) => [g.inMenu, g.inHangar, g.choosingSpawn];

test('parcours du joueur : menu, aérodrome, hangar, départ, vol', () => {
    const g = new GameState();
    assert.deepEqual(flags(g), [false, false, false]);
    assert.equal(g.screen, 'vol');
    g.menu();
    assert.deepEqual(flags(g), [true, false, true]);
    assert.equal(g.screen, 'menu');
    g.closeMenu();
    assert.deepEqual(flags(g), [false, false, true], 'menu fermé : toujours pas d\'avion dans le monde');
    g.airportChoice();
    assert.deepEqual(flags(g), [false, false, true]);
    g.hangar();
    assert.deepEqual(flags(g), [false, true, true]);
    assert.equal(g.screen, 'hangar');
    g.leaveHangar();
    g.spawnChoice();
    assert.deepEqual(flags(g), [false, false, true]);
    assert.equal(g.screen, 'depart');
    g.fly();
    assert.deepEqual(flags(g), [false, false, false]);
    assert.equal(g.changes, 7);
});

test('changements partiels : le reste inchangé, comme avant', () => {
    const g = new GameState();
    g.menu();
    g.hangar();   // (hangar ouvert depuis le menu sans le fermer)
    assert.deepEqual(flags(g), [true, true, true]);
    g.leaveHangar();
    assert.deepEqual(flags(g), [true, false, true]);
    g.fly();
    assert.deepEqual(flags(g), [true, false, false]);
});

test('préchauffage : vues du hangar, de l\'ensemble, de la piste ; état gardé puis remis', () => {
    const g = new GameState();
    g.menu();
    const saved = g.save();
    g.warmView('hangar');
    assert.deepEqual(flags(g), [false, true, true]);
    g.warmView('ensemble');
    assert.deepEqual(flags(g), [false, false, true]);
    g.warmView('piste');
    assert.deepEqual(flags(g), [false, false, false]);
    g.restore(saved);
    assert.deepEqual(flags(g), [true, false, true]);
});
