// US-134 : ombres masquées par la baisse de qualité automatique en vol (Graphics._maskShadows : intensité nulle, carte d'un
// texel, shadowMap.autoUpdate coupé pour le reste de la page). Le premier dessin fait d'avance (WorldLoading.drawOnce :
// nouvel appareil au hangar, autre carte, aérodrome) comptait sur la passe d'ombre du rendu (autoUpdate) pour dessiner
// une fois les programmes de profondeur des objets ajoutés ; masquées, elle ne tournait plus, et ces programmes
// tombaient tous à la première image du retour des ombres (préréglage choisi ensuite par le joueur). Ici : vrai
// js/sim/WorldLoading.js (prepareAircraft, drawOnce), renderer et scène simulés, sans navigateur (comme
// tests/nuit-depart-sans-hangar.test.js) : passe d'ombre demandée à chaque premier dessin fait d'avance quand les ombres
// sont masquées, et seulement alors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installWorldLoading } from '../js/sim/WorldLoading.js';
import { GameState } from '../js/GameState.js';

// Objet « n'importe quoi » : toute lecture ou tout appel le rend (parties du simulateur sans effet sur ce qu'on vérifie).
// Pas de then (sinon un await le prendrait pour une promesse) ni d'itération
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
    const element = () => ({ addEventListener() {}, append() {}, classList: { add() {}, remove() {} }, hidden: true, textContent: '', value: 0 });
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

// masked : état laissé par Graphics._maskShadows (sinon : ombres rendues, dessinées à chaque image)
function setup({ masked }) {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(sun);
    const aircraft = new THREE.Group();
    for (let i = 0; i < 3; i++) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
        mesh.castShadow = true;
        aircraft.add(mesh);
    }
    scene.add(aircraft);
    // Renderer : à chaque rendu, passe d'ombre relevée comme three.js 0.174 la décide (WebGLShadowMap.render : rien si
    // autoUpdate et needsUpdate sont faux), needsUpdate remis à faux après elle
    const properties = new WeakMap();
    const shadowMap = { enabled: true, type: THREE.PCFSoftShadowMap, autoUpdate: !masked, needsUpdate: false };
    const renders = [];
    const renderer = {
        shadowMap,
        info: { programs: [] },
        getRenderTarget: () => null,
        setRenderTarget() {},
        properties: { get: (key) => properties.get(key) ?? properties.set(key, {}).get(key) },
        compile() {},
        compileAsync: () => Promise.resolve(),
        render() {
            const shadowPass = shadowMap.enabled && (shadowMap.autoUpdate || shadowMap.needsUpdate);
            renders.push({ shadowPass, requested: shadowMap.needsUpdate });
            shadowMap.needsUpdate = false;
        },
    };
    const base = {
        scene, aircraft, renderer,
        camera: new THREE.PerspectiveCamera(),
        graphics: { shadowsMasked: masked, composer: { renderTarget1: new THREE.WebGLRenderTarget(4, 4, { samples: 2 }) } },
        aircraftLights: { castLights: [], update() {} },
        weather: { night: 0 },
        shaderWarmup: false,
        aircraftType: 'f15',
        game: new GameState(),
        airport: { list: [], update() {}, updateHangars() {} },
        detailedObjects: [],
    };
    const S = new Proxy(base, {
        get: (target, key) => (key in target ? target[key] : anything()),
        set: (target, key, value) => { target[key] = value; return true; },
    });
    const wl = installWorldLoading(S);
    return { S, wl, aircraft, shadowMap, renders };
}

test('US-134 : ombres masquées, appareil préparé au hangar (drawOnce) : passe d\'ombre dessinée à chaque premier dessin fait d\'avance', async () => {
    const { wl, aircraft, shadowMap, renders } = setup({ masked: true });
    await wl.prepareAircraft([aircraft], 0, { night: false });
    assert.ok(renders.length >= 2, `premiers dessins faits d'avance (appareil, puis scène) : ${renders.length}`);
    assert.ok(renders.every((r) => r.shadowPass), `passe d'ombre à chaque premier dessin (${JSON.stringify(renders)})`);
    assert.equal(shadowMap.autoUpdate, false, 'ombres toujours plus dessinées à chaque image');
    assert.equal(shadowMap.needsUpdate, false, 'rien de demandé pour les images du vol');
});

test('US-134 : ombres rendues (pas masquées) : premier dessin fait d\'avance comme avant, passe d\'ombre par autoUpdate', async () => {
    const { wl, aircraft, shadowMap, renders } = setup({ masked: false });
    await wl.prepareAircraft([aircraft], 0, { night: false });
    assert.ok(renders.length >= 2);
    assert.ok(renders.every((r) => r.shadowPass));
    assert.equal(shadowMap.autoUpdate, true);
    assert.ok(renders.every((r) => !r.requested), 'needsUpdate jamais posé hors masquage');
});
