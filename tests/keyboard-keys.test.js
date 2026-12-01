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
