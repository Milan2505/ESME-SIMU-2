// US-014 (20/12/2026) : programme des particules (Billboards.js : fumées, feux, éclairs, explosion du crash) dessiné pour
// la première fois en vol sur iPhone (test:images, profil iPhone dans Chromium et WebKit, C172 sur les quatre cartes :
// « ? / Mesh InstancedBufferGeometry / ShaderMaterial », créé au préchauffage, premier dessin à +34 à +38 s ; relevé
// de la sonde : lot de fumée de l'explosion du crash, CrashEffect, dans OverlayPass). Le premier dessin fait d'avance
// (WorldLoading.drawOnce) montre le temps du rendu les lots vides, cachés tant qu'ils n'ont rien à dessiner ; sur iPhone
// et iPad (memoryLimited : un objet par combinaison, parmi les objets visibles), ces lots cachés étaient sautés, et
// l'explosion du crash (groupe caché hors d'un crash) l'était partout. Ici : vrai js/sim/WorldLoading.js (prepareAircraft,
// drawOnce), vrais Billboards et CrashEffect, renderer et scène simulés, sans navigateur (comme
// tests/qualite-vol-ombres-masquees.test.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

function anything() {
    const proxy = new Proxy(() => {}, {
        get: (_target, key) => (key === 'then' ? undefined : key === Symbol.iterator ? function* () {} : key === Symbol.toPrimitive ? () => 0 : proxy),
        set: () => true,
        apply: () => proxy,
    });
    return proxy;
}

function stubElement() {
    const cache = new Map();
    const context = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' };
    const element = () => ({ addEventListener() {}, append() {}, classList: { add() {}, remove() {} }, hidden: true, textContent: '', value: 0, getContext: () => context, width: 0, height: 0 });
    return { ...element(), querySelector: (selector) => cache.get(selector) ?? cache.set(selector, element()).get(selector) };
}

globalThis.document = { getElementById: () => stubElement(), createElement: () => stubElement() };
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
const { setInterval: setIntervalBefore, setTimeout: setTimeoutBefore } = globalThis;
globalThis.setInterval = (fn, ms) => setIntervalBefore(fn, ms).unref();
globalThis.setTimeout = (fn, ms, ...args) => {
    const timer = setTimeoutBefore(fn, ms, ...args);
    return ms >= 1000 ? timer.unref() : timer;
};
// iPhone (Device.memoryLimited : écran tactile et « iPhone » dans l'user agent), ou ordinateur
const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
function device(iphone) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: iphone ? { maxTouchPoints: 5, userAgent: 'iPhone' } : { maxTouchPoints: 0, userAgent: 'Windows' } });
}
after(() => { if (navigatorBefore) Object.defineProperty(globalThis, 'navigator', navigatorBefore); });

const { installWorldLoading } = await import('../js/sim/WorldLoading.js');
const { GameState } = await import('../js/GameState.js');
const { Billboards } = await import('../js/Billboards.js');
const { CrashEffect } = await import('../js/CrashEffect.js');

function setup() {
    const scene = new THREE.Scene();
    scene.add(new THREE.DirectionalLight());
    const aircraft = new THREE.Group();
    aircraft.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    scene.add(aircraft);
    // Comme les effets d'impact des armes (Weapons.js, Impacts) et la traînée de fumée (Damage.js) : lot vide caché
    // dans un groupe visible
    const weapons = new THREE.Group();
    const dust = new Billboards(8, { map: null });
    dust.visible = false;
    weapons.add(dust);
    scene.add(weapons);
    // Explosion du crash du joueur (simulator.js) : groupe caché hors d'un crash
    const crashEffect = new CrashEffect();
    scene.add(crashEffect.group);
    const camera = new THREE.PerspectiveCamera();
    // Renderer : objets que three.js 0.174 dessinerait (WebGLRenderer.projectObject : objet visible, sinon ni lui ni ses
    // enfants ; dessiné s'il est sur un calque de la caméra ; lot de particules sans instance : aucun appel de dessin)
    const properties = new WeakMap();
    const drawn = new Set();
    const hudWarms = [];   // (cibles où HudPass.warm a dessiné sa copie)
    const renderer = {
        shadowMap: { enabled: true, type: THREE.PCFSoftShadowMap, autoUpdate: true, needsUpdate: false },
        info: { programs: [] },
        getRenderTarget: () => null,
        setRenderTarget() {},
        properties: { get: (key) => properties.get(key) ?? properties.set(key, {}).get(key) },
        compile() {},
        compileAsync: () => Promise.resolve(),
        render(root, cam) {
            const visit = (object) => {
                if (!object.visible) return;
                if (object.isMesh && object.layers.test(cam.layers) && !(object.geometry.isInstancedBufferGeometry && object.geometry.instanceCount === 0)) drawn.add(object);
                for (const child of object.children) visit(child);
            };
            visit(root);
        },
    };
    const base = {
        scene, aircraft, renderer, camera, crashEffect,
        graphics: { shadowsMasked: false, composer: { renderTarget1: new THREE.WebGLRenderTarget(4, 4) }, hud: { warm: (_renderer, target) => hudWarms.push(target) } },
        aircraftLights: { castLights: [], update() {} },
        weather: { night: 0 },
        shaderWarmup: false,
        aircraftType: 'c172',
        game: new GameState(),
        airport: { list: [], update() {}, updateHangars() {} },
        detailedObjects: [],
    };
    const S = new Proxy(base, {
        get: (target, key) => (key in target ? target[key] : anything()),
        set: (target, key, value) => { target[key] = value; return true; },
    });
    return { wl: installWorldLoading(S), aircraft, dust, crashEffect, drawn, hudWarms };
}

for (const iphone of [true, false]) {
    test(`US-014 : ${iphone ? 'iPhone (un objet par combinaison)' : 'ordinateur'}, appareil préparé au hangar : lots de particules cachés et explosion du crash dessinés une fois d'avance`, async () => {
        device(iphone);
        const { wl, aircraft, dust, crashEffect, drawn, hudWarms } = setup();
        await wl.prepareAircraft([aircraft], 0, { night: false });
        assert.ok(drawn.has(dust), 'lot vide caché (impacts, fumées) dessiné le temps du premier dessin');
        assert.ok(drawn.has(crashEffect._smokeBatch) && drawn.has(crashEffect._fireBatch), 'explosion du crash dessinée (fumée et feu)');
        // (état remis : rien de montré au joueur)
        assert.equal(dust.visible, false);
        assert.equal(dust.geometry.instanceCount, 0);
        assert.equal(crashEffect.group.visible, false);
        assert.equal(crashEffect._smokeBatch.geometry.instanceCount, 0);
        // (copie de HudPass, dessinée en cabine du F-15 seulement : premier dessin fait ici aussi, dans la cible du
        // préchauffage, de même format que celle du rendu ; voir tests/passes-precompilees.test.js)
        assert.ok(hudWarms.length > 0 && hudWarms.every((t) => t?.isRenderTarget && t.width === 8), 'copie de HudPass dessinée dans la cible du préchauffage');
    });
}
