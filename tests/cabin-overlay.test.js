// Objets transparents des cabines face aux nuages volumiques (02/12/2026) : sans écriture de profondeur, la passe des
// nuages les recouvrait (verrière et pare-brise du F-15, vitres du Cessna, bulle du R44, verres des instruments). En vue
// cabine, ils sont dessinés après les nuages (Overlay.js) ; en vue extérieure, rendus à la scène (sinon les vitres d'un
// avion entré dans un nuage flotteraient devant lui). Relevé et captures : tools/cabine-transparents.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, Group, Scene } from 'three';
import { markOverlay, unmarkOverlay, isOverlay, overlayRoots, OVERLAY_LAYER } from '../js/Overlay.js';

test('Overlay : marque posée puis retirée (objet et enfants rendus au calque de la scène)', () => {
    const scene = new Scene(), group = new Group();
    const glass = new Mesh(undefined, new MeshBasicMaterial({ transparent: true, depthWrite: false }));
    group.add(glass);
    scene.add(group);
    markOverlay(glass);
    assert.ok(isOverlay(glass) && overlayRoots(scene).includes(glass) && glass.layers.mask === 1 << OVERLAY_LAYER);
    unmarkOverlay(glass);
    assert.ok(!isOverlay(glass) && !overlayRoots(scene).includes(glass));
    assert.ok(glass.layers.isEnabled(0) && !glass.layers.isEnabled(OVERLAY_LAYER), 'de nouveau dessiné avec la scène');
});

test('simulator.js : transparents de l\'avion après les nuages en cabine seulement, HUD toujours après', () => {
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    const fn = source.match(/function updateCabinOverlay\(\) \{([\s\S]*?)\n\}/)?.[1];
    assert.ok(fn, 'updateCabinOverlay');
    assert.match(fn, /if \(!chaseView\) \{/, 'vue cabine seulement');
    assert.match(fn, /mat\?\.transparent && !mat\.depthWrite/, 'transparents sans écriture de profondeur');
    assert.match(fn, /isOverlay\(o\) && !cabinOverlay\.has\(o\)/, 'marques permanentes (HUD) laissées');
    assert.match(fn, /unmarkOverlay\(o\)/, 'retirées en vue extérieure');
    assert.match(source, /function updateView\(\) \{[\s\S]*?updateCabinOverlay\(\);\n\}/, 'au changement de vue');
});
