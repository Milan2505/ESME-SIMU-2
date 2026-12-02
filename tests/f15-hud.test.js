// HUD du F-15 (F15Cockpit.js, 02/12/2026) : face à un nuage ou dedans, la symbologie et le verre du collimateur
// disparaissaient. Transparents sans écriture de profondeur, ils manquaient dans la profondeur de la scène : la passe des
// nuages volumiques les recouvrait comme s'ils étaient au fond. Rangés parmi les objets dessinés après les nuages
// (Overlay.js), et symbologie en mélange normal (en additif, du vert ajouté à un nuage blanc restait blanc), sans brume.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NormalBlending, Scene } from 'three';

afterEach(() => { delete globalThis.document; });

test('HUD du F-15 : dessiné après les nuages, lisible sur un nuage blanc, sans brume', async () => {
    // (canvas factice : le HUD dessine sur un canvas 2D, absent sous Node)
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const { OVERLAY_LAYER, overlayRoots } = await import('../js/Overlay.js');
    const cockpit = new F15Cockpit();
    const hud = cockpit.hud.mesh;
    assert.equal(hud.material.blending, NormalBlending);
    assert.equal(hud.material.fog, false);
    // Dans la scène et visible : sur le calque des objets dessinés après les nuages
    const scene = new Scene();
    scene.add(cockpit.group);
    hud.visible = true;
    assert.ok(overlayRoots(scene).includes(hud));
    assert.ok(hud.layers.isEnabled(OVERLAY_LAYER) && !hud.layers.isEnabled(0));
});
