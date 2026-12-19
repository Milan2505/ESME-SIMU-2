// US-157 : dans le jeu, une anomalie de la sonde de l'image (relevée jusqu'à 34 images après l'image fautive) garde l'instant
// et le contexte de l'image fautive. Branchement de js/sim/Diagnostic.js (S.graphics.probe.stamp), installé par la vraie
// section du jeu (installDiagnostic) sur la vraie sonde (js/OutputProbe.js) et le vrai moniteur (js/AnomalyMonitor.js),
// construit comme dans simulator.js (now, context : diagnostic.anomalyContext). Le reste du jeu (S, page) : objets
// factices qui acceptent tout. Faux contexte WebGL : tests/helpers/sonde-salves.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDiagnostic } from '../js/sim/Diagnostic.js';
import { OutputProbePass } from '../js/OutputProbe.js';
import { AnomalyMonitor } from '../js/AnomalyMonitor.js';
import { fake } from './helpers/sonde-salves.js';

// Objet factice : toute propriété existe (objet factice, mémorisé), tout appel rend un objet factice ; nombre 0, texte vide
function stub() {
    const kept = new Map();
    return new Proxy(function () {}, {
        get(target, key) {
            if (key === Symbol.toPrimitive) return (hint) => (hint === 'number' ? 0 : '');
            if (key === 'then' || key === Symbol.iterator) return undefined;
            if (!kept.has(key)) kept.set(key, stub());
            return kept.get(key);
        },
        set(target, key, value) {
            kept.set(key, value);
            return true;
        },
        apply: () => stub(),
        construct: () => stub(),
    });
}

// Page factice le temps de l'installation (document, location, addEventListener, localStorage), puis remise en état
function withPage(run) {
    const saved = {};
    const page = {
        document: stub(), location: { search: '', hostname: 'localhost' }, addEventListener() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    };
    for (const key of Object.keys(page)) {
        saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value: page[key], configurable: true, writable: true });
    }
    const error = console.error;
    try {
        return run();
    } finally {
        console.error = error;
        for (const key of Object.keys(page)) {
            if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
            else delete globalThis[key];
        }
    }
}

test('US-157 : dans le jeu, anomalie de la sonde datée et décrite par l\'image fautive (stamp branché par js/sim/Diagnostic.js)', () => {
    const FAUTIVE = 40, MS = 100;   // (100 ms par image : instant lisible à 0,1 s près)
    let clock = 0;
    const S = stub();
    Object.assign(S, {
        TEST_MODE: false, MAP: 'campagne', aircraftType: 'c172', replay: false, chaseView: false, simTimeScale: 1,
        gamePhase: () => 'vol', aircraft: { position: { x: 0, y: 0, z: 0 } },
    });
    S.multiplayer.offline = true;
    S.controls.getSpeed = () => 50;
    S.renderer.getPixelRatio = () => 1;
    const probe = new OutputProbePass();
    S.graphics.probe = probe;
    let diagnostic = null;
    S.anomalies = new AnomalyMonitor({ now: () => clock, context: () => diagnostic.anomalyContext() });
    diagnostic = withPage(() => installDiagnostic(S));
    assert.equal(typeof probe.onFrame, 'function', 'sonde branchée sur le moniteur');

    // (vol : une image toutes les 100 ms, l'avion monte d'un pied par image ; image FAUTIVE entièrement NaN)
    const { gl, renderer } = fake(2, () => 0.4, (i) => i === FAUTIVE);
    const readBuffer = { texture: {}, width: 640, height: 360 };
    let read = null;
    for (let i = 1; i <= 120; i++) {
        gl.frame = i;
        clock = i * MS;
        S.aircraft.position.y = i * 0.3048;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
        if (read === null && S.anomalies.entries.length) read = i;
    }
    probe.dispose();
    const entry = S.anomalies.entries.find((e) => e.type === 'sortie-nan');
    assert.ok(entry, `NaN relevé (${JSON.stringify(S.anomalies.entries.map((e) => e.type))})`);
    assert.ok(read > FAUTIVE + 20, `relevée à la lecture de son groupe (image ${read})`);
    assert.equal(entry.t, FAUTIVE * MS / 1000, `instant de l'image fautive (${FAUTIVE * MS / 1000} s), pas de la lecture (${read * MS / 1000} s)`);
    assert.equal(entry.contexte.ft, FAUTIVE, `contexte de l'image fautive (${FAUTIVE} ft), pas de la lecture (${read} ft)`);
    assert.equal(entry.contexte.carte, 'campagne');
    assert.equal(entry.imagesApres, read - FAUTIVE);
});
