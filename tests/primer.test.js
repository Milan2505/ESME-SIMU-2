// Amorceur du 172P (03/12/2026) : le 172P n'a pas de pompe électrique (alimentation par gravité) ; on amorce au bouton
// PRIMER, « Prime — AS REQUIRED (2 to 6 strokes; none if engine is warm) » (check-lists du 172P ; page du POH non relue).
// Moteur froid amorcé : il part en ~1,2 s de démarreur ; non amorcé : ~4,5 s ; encore chaud : sans amorçage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Systems, TOGGLES } from '../js/Systems.js';

// Avion froid au parking, prêt à démarrer : batterie, mixture, magnétos sur BOTH
function cold() {
    const s = new Systems();
    s.coldAndDark();
    s.switches.masterBat = true;
    s.mixture = 1;
    s.magnetos = 3;
    return s;
}
// Démarreur tenu (clé sur START) : temps (s) jusqu'au démarrage, ou Infinity
function crank(s, seconds = 1.6) {
    s.turnMagnetos(1);
    for (let t = 0; t < seconds; t += 0.05) {
        s.update(0.05, 0.1, 0);
        if (s.running) return t + 0.05;
    }
    return Infinity;
}

test('pas d\'interrupteur FUEL PUMP sur le 172P', () => {
    assert.ok(!TOGGLES.some((t) => t.id === 'fuelPump'));
    assert.equal(new Systems().switches.fuelPump, undefined);
});

test('moteur froid : 3 coups d\'amorceur, il part au premier appui ; sans amorçage, il faut insister', () => {
    const primed = cold();
    for (let i = 0; i < 3; i++) primed.primeStroke();
    assert.equal(primed.primeStrokes, 3);
    assert.ok(crank(primed) < 1.6, 'amorcé : démarrage au premier appui');
    assert.equal(primed.primeStrokes, 0, 'compteur remis à zéro au démarrage');

    const dry = cold();
    assert.equal(crank(dry), Infinity, 'non amorcé : pas au premier appui');
    for (let k = 0; k < 3 && !dry.running; k++) crank(dry);
    assert.ok(dry.running, 'non amorcé : part en insistant');
});

test('moteur encore chaud : il repart sans amorçage ; robinet coupé : l\'amorceur n\'injecte rien', () => {
    const s = cold();
    for (let i = 0; i < 3; i++) s.primeStroke();
    crank(s);
    assert.ok(s.running);
    s.magnetos = 0;
    s.update(0.1, 0.1, 0);
    assert.ok(!s.running);
    for (let t = 0; t < 60; t += 0.5) s.update(0.5, 0, 0);
    s.magnetos = 3;
    assert.ok(crank(s) < 1.6, 'chaud : premier appui');

    const shut = cold();
    shut.toggleFuelShutoff();
    shut.primeStroke();
    assert.equal(shut.prime, 0);
});

test('le piston de l\'amorceur sort puis rentre (animation de la cabine)', () => {
    const s = cold();
    s.primeStroke();
    assert.ok(s.primerOut);
    s.update(0.5, 0, 0);
    assert.ok(!s.primerOut);
});
