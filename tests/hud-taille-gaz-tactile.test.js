// Lectures et écritures du DOM par image (lot 12), sans changer l'image :
// - FlightHud (js/FlightHud.js) : taille CSS du calque tenue par un ResizeObserver, plus lue à chaque redessin (20 fois
//   par seconde) ; lue directement quand le calque s'affiche ; calque dessiné dans l'image même d'un redimensionnement,
//   à l'ancienne taille : redessiné aussitôt (rappel du ResizeObserver, avant l'affichage) ;
// - TouchControls (js/TouchControls.js) : jauge et libellé des gaz écrits seulement s'ils changent.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

afterEach(() => {
    delete globalThis.ResizeObserver;
    delete globalThis.window;
    delete globalThis.document;
});

const ctx = new Proxy({}, {
    get: (target, key) => (key in target ? target[key] : () => ({ width: 10, addColorStop() {} })),
    set: (target, key, value) => { target[key] = value; return true; },
});
const hudData = {
    aircraft: 'c172', speed: 50, tas: 52, altitude: 300, altimeter: 300, verticalSpeed: 0, heading: 90, rpm: 2300, fuel: 0.8,
    alpha: 4, stallAlpha: 16, flaps: 0, flapTarget: 0, flapMax: 30, trim: 0, trimMin: -1, trimMax: 1, takeoffTrim: 0,
    baro: 1013, windDirection: 270, windSpeed: 10,
};

// Calque factice : compte les lectures de sa taille CSS
function hudCanvas(width, height) {
    const canvas = { width: 0, height: 0, hidden: true, reads: 0, css: { width, height }, getContext: () => ctx,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: canvas.css.width, height: canvas.css.height }) };
    Object.defineProperty(canvas, 'clientWidth', { get: () => { canvas.reads++; return canvas.css.width; } });
    Object.defineProperty(canvas, 'clientHeight', { get: () => canvas.css.height });
    return canvas;
}

async function hudWithObserver() {
    const observers = [];
    globalThis.ResizeObserver = class { constructor(callback) { this.callback = callback; observers.push(this); } observe() {} };
    globalThis.window = { devicePixelRatio: 1 };
    globalThis.document = { timeline: { currentTime: 0 } };
    const { FlightHud } = await import('../js/FlightHud.js');
    const canvas = hudCanvas(1280, 720);
    const hud = new FlightHud(canvas);
    return { hud, canvas, resized: () => observers.forEach((o) => o.callback([])), frame: (t) => { globalThis.document.timeline.currentTime = t; } };
}

test('HUD : taille lue à l\'affichage, puis plus à chaque redessin ; suivie par le ResizeObserver', async () => {
    const { hud, canvas, resized, frame } = await hudWithObserver();
    frame(0);
    hud.update(0.016, true, hudData);
    assert.equal(canvas.reads, 1, 'lue à l\'affichage');
    assert.equal(canvas.width, 1280);
    for (let i = 1; i <= 20; i++) {
        frame(i * 50);
        hud.update(0.05, true, hudData);
    }
    assert.equal(canvas.reads, 1, 'redessins sans lecture de la mise en page');
    canvas.css = { width: 1600, height: 900 };
    frame(2000);
    resized();                                   // (image sans dessin du HUD : rien de redessiné tout de suite)
    assert.equal(canvas.width, 1280);
    frame(2050);
    hud.update(0.05, true, hudData);
    assert.equal(canvas.width, 1600, 'nouvelle taille au redessin suivant');
    // Caché puis réaffiché : lue directement (la taille relevée calque caché est nulle)
    hud.update(0.05, false, null);
    canvas.css = { width: 0, height: 0 };
    resized();
    canvas.css = { width: 1024, height: 768 };
    const reads = canvas.reads;
    frame(3000);
    hud.update(0.05, true, hudData);
    assert.equal(canvas.reads, reads + 1);
    assert.equal(canvas.width, 1024);
});

test('HUD dessiné dans l\'image même d\'un redimensionnement : redessiné à la nouvelle taille avant l\'affichage', async () => {
    const { hud, canvas, resized, frame } = await hudWithObserver();
    frame(0);
    hud.update(0.016, true, hudData);
    canvas.css = { width: 1920, height: 1080 };   // (sortie du mode photo, plein écran…)
    frame(100);
    hud.update(0.1, true, hudData);              // dessiné à l'ancienne taille, connue avant la mise en page
    assert.equal(canvas.width, 1280);
    resized();                                   // même image : redessiné
    assert.equal(canvas.width, 1920);
    assert.equal(hud.boxes.find((b) => b.name === 'CAP') !== undefined, true);
});

test('HUD sans ResizeObserver : taille lue à chaque redessin, comme avant', async () => {
    globalThis.window = { devicePixelRatio: 1 };
    const { FlightHud } = await import('../js/FlightHud.js');
    const canvas = hudCanvas(800, 600);
    const hud = new FlightHud(canvas);
    for (let i = 0; i < 5; i++) hud.update(0.05, true, hudData);
    assert.equal(canvas.reads, 5);
});

test('commandes tactiles : jauge et libellé des gaz écrits seulement s\'ils changent', async () => {
    globalThis.window = { addEventListener() {} };
    const { TouchControls } = await import('../js/TouchControls.js');
    const writes = { height: 0, text: 0 };
    const element = (extra = {}) => ({ addEventListener() {}, querySelector: () => element(), classList: { add() {}, remove() {} },
        style: {}, getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, right: 100 }), ...extra });
    const fill = element(), label = element();
    let height = '', text = '';
    Object.defineProperty(fill.style, 'height', { get: () => height, set: (v) => { writes.height++; height = v; } });
    Object.defineProperty(label, 'textContent', { get: () => text, set: (v) => { writes.text++; text = v; } });
    const throttleTrack = element({ querySelector: (sel) => (sel === 'span' ? fill : label) });
    const root = element({ hidden: true, children: [element(), element()], querySelectorAll: () => [],
        querySelector: (sel) => (sel === '#tactile-gaz' ? throttleTrack : element()) });
    let throttle = 0.5;
    const controls = { getThrottle: () => throttle, isOnGround: () => true, setTouchInput() {} };
    const touch = new TouchControls(root, controls, {});
    touch.enabled = true;
    for (let i = 0; i < 10; i++) touch.update(true);
    assert.deepEqual(writes, { height: 1, text: 1 });
    assert.equal(height, '50%');
    assert.equal(text, 'Gaz 50 %');
    throttle = 0.502;                            // jauge changée, même pourcentage affiché
    touch.update(true);
    assert.deepEqual(writes, { height: 2, text: 1 });
    assert.equal(height, `${0.502 * 100}%`);
    throttle = 0.51;
    touch.update(true);
    assert.deepEqual(writes, { height: 3, text: 2 });
    assert.equal(text, 'Gaz 51 %');
});
