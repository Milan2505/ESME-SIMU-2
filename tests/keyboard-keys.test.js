// Touches du clavier (js/PlaneControls.js) : deux touches pour la même action (Maj et Ctrl gauches : réduire les gaz).
// Audit du 30/11/2026, bug 41 : relâcher l'une coupait l'action alors que l'autre restait enfoncée.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';

afterEach(() => { delete globalThis.window; });
const key = (code) => ({ code, repeat: false, preventDefault() {} });

test('Maj et Ctrl gauches : la réduction des gaz dure tant que l\'une des deux est tenue', async () => {
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    const { PlaneControls } = await import('../js/PlaneControls.js');
    const controls = new PlaneControls(new Object3D());
    controls._onKeyEvent(key('ShiftLeft'), 1);
    controls._onKeyEvent(key('ControlLeft'), 1);
    assert.equal(controls.accel, -1);
    controls._onKeyEvent(key('ShiftLeft'), 0);
    assert.equal(controls.accel, -1, 'Ctrl encore tenue');
    controls._onKeyEvent(key('ControlLeft'), 0);
    assert.equal(controls.accel, 0);
});

// Audit du 01/12/2026 : R au menu, au hangar ou au choix du départ remettait l'avion sur la piste (feux allumés, derrière
// le menu). Le jeu dit quand R est permise (canReset : en vol ou après un crash)
test('touche R : seulement quand le jeu la permet', async () => {
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    const { PlaneControls } = await import('../js/PlaneControls.js');
    const controls = new PlaneControls(new Object3D());
    let resets = 0;
    controls.reset = () => { resets++; };
    controls.canReset = () => false;   // menu, hangar, choix du départ, chargement
    controls._onKeyEvent(key('KeyR'), 1);
    controls._onKeyEvent(key('KeyR'), 0);
    assert.equal(resets, 0);
    controls.canReset = () => true;    // en vol
    controls._onKeyEvent(key('KeyR'), 1);
    assert.equal(resets, 1);
});
