// HUD du F-15 (F15Cockpit.js, 02/12/2026) : face à un nuage ou dedans, la symbologie et le verre du collimateur
// disparaissaient. Transparents sans écriture de profondeur, ils manquaient dans la profondeur de la scène : la passe des
// nuages volumiques les recouvrait comme s'ils étaient au fond. Rangés parmi les objets dessinés après les nuages
// (Overlay.js), et symbologie en mélange normal (en additif, du vert ajouté à un nuage blanc restait blanc), sans brume.
// Depuis le 11/12/2026, la symbologie a son propre calque (markHud), dessiné après le lissage temporel et l'exposition
// (Graphics, HudPass ; tests/hud-apres-taa.test.js) : ce test attendait le calque OVERLAY_LAYER (dessin dans OverlayPass,
// avant le TAA), il attend maintenant HUD_LAYER, toujours après les nuages.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NormalBlending, Scene } from 'three';

afterEach(() => { delete globalThis.document; });

test('HUD du F-15 : dessiné après les nuages, lisible sur un nuage blanc, sans brume', async () => {
    // (canvas factice : le HUD dessine sur un canvas 2D, absent sous Node)
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const { OVERLAY_LAYER, overlayRoots, HUD_LAYER, hudRoots } = await import('../js/Overlay.js');
    const cockpit = new F15Cockpit();
    const hud = cockpit.hud.mesh;
    assert.equal(hud.material.blending, NormalBlending);
    assert.equal(hud.material.fog, false);
    // Dans la scène et visible : sur le calque du HUD (dessiné après les nuages, après le TAA), pas dans OverlayPass
    const scene = new Scene();
    scene.add(cockpit.group);
    hud.visible = true;
    assert.ok(hudRoots(scene).includes(hud) && !overlayRoots(scene).includes(hud));
    assert.ok(hud.layers.isEnabled(HUD_LAYER) && !hud.layers.isEnabled(OVERLAY_LAYER) && !hud.layers.isEnabled(0));
});

// Symboles des armes intégrés au HUD (02/12/2026) : placés par angle depuis l'axe du nez (HUD collimaté), comme le reste
// de la symbologie ; en cabine, plus rien des armes sur le calque d'écran (ni cartes, ni réticule)
test('HUD du F-15 : point du monde placé par angle depuis l\'axe du nez', async () => {
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }) };
    const { F15Cockpit } = await import('../js/F15Cockpit.js');
    const { Vector3, Quaternion } = await import('three');
    const hud = new F15Cockpit().hud;
    const s = { eye: new Vector3(0, 1000, 0), attitude: new Quaternion() };
    const ahead = hud._toHud(new Vector3(0, 1000, -2000), s, 160, 230);
    assert.ok(Math.abs(ahead.x - 160) < 1e-9 && Math.abs(ahead.y - 230) < 1e-9, 'droit devant : axe du nez');
    // 2° à droite et 1° au-dessus : comme le cap et l'assiette du HUD (_px)
    const right = hud._toHud(new Vector3(Math.tan(2 * Math.PI / 180) * 2000, 1000 + Math.tan(Math.PI / 180) * 2000, -2000), s, 160, 230);
    assert.ok(Math.abs(right.x - (160 + hud._px(2))) < 1e-6 && Math.abs(right.y - (230 - hud._px(1))) < 1e-6);
    assert.equal(hud._toHud(new Vector3(0, 1000, 500), s, 160, 230), null, 'derrière : rien');
    // Avion en virage (90° à droite) : un point à sa droite est droit devant
    const turned = { eye: s.eye, attitude: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2) };
    const p = hud._toHud(new Vector3(2000, 1000, 0), turned, 160, 230);
    assert.ok(Math.abs(p.x - 160) < 1e-6 && Math.abs(p.y - 230) < 1e-6);
});

test('armes en cabine : symboles pour le HUD, aucune carte ni réticule sur le calque d\'écran', async () => {
    const calls = [];
    const ctx = new Proxy({}, {
        get: (target, key) => {
            if (key === 'measureText') return () => ({ width: 10 });
            if (key === 'createRadialGradient') return () => ({ addColorStop() {} });
            if (key in target) return target[key];
            return (...args) => { calls.push(key); return args; };
        },
        set: (target, key, value) => { target[key] = value; return true; },
    });
    globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({}) }), addEventListener() {} };
    const { WeaponHud } = await import('../js/WeaponHud.js');
    const { Object3D, Vector3, PerspectiveCamera } = await import('three');
    const canvas = { getContext: () => ctx, style: {}, hidden: true };
    const view = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
    const hud = new WeaponHud(canvas, view);
    const aircraft = new Object3D();
    aircraft.position.set(0, 1500, 0);
    const target = { id: 'b', name: 'BOB', group: { position: new Vector3(30, 1520, -800) }, velocity: new Vector3(0, 0, -150) };
    const weapons = { selected: 'gun', heat: 0.2, overheated: false, locked: false, lockId: null, lockProgress: 0, aaReload: 0, reload: 0,
        hitMarker: 0, inFlight: [], target: null, flareReload: 0, switchFlash: 0, masked: () => false,
        bulletPoint: (a, v, range, out) => out.set(0, 1495, -range) };
    const camera = new PerspectiveCamera(60, 16 / 9, 0.5, 20000);
    const state = (cabin) => ({ camera, aircraft, velocity: new Vector3(0, 0, -200), weapons, damage: { damaged: false }, jet: true,
        armed: true, targets: [target], touch: false, threat: null, cabin, shield: 0 });
    calls.length = 0;
    hud.update(1 / 60, true, state(true));
    const sym = hud.hudSymbols;
    assert.ok(sym && sym.selected === 'gun' && sym.pipper && sym.targets.length === 1 && sym.nearestId === 'b' && sym.lead);
    assert.ok(!calls.includes('strokeRect') && !calls.includes('arc'), `calque d'écran en cabine : ${[...new Set(calls)]}`);
    calls.length = 0;
    hud.update(1 / 60, true, state(false));
    assert.equal(hud.hudSymbols, null, 'vue extérieure : pas de symboles pour le HUD');
    assert.ok(calls.includes('strokeRect') && calls.includes('arc'), 'vue extérieure : cartes, cadres et réticule sur le calque');
    delete globalThis.window;
});
