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

// Jeu installé (vraie section, vraie sonde, vrai moniteur) ; vol d'une image toutes les MS ms, l'avion montant d'un pied par
// image ; lumaOf, nanOf : image de chaque numéro -> { S, read : par type relevé, image en cours de dessin à sa lecture
// (image) et image relue qui l'a déclenché (passed) }
const MS = 100;   // (100 ms par image : instant lisible à 0,1 s près)
function flyInGame({ lumaOf = () => 0.4, nanOf = () => false, frames = 160 }) {
    let clock = 0, drawing = 0;   // (image en cours de dessin)
    const S = stub();
    Object.assign(S, {
        TEST_MODE: false, MAP: 'campagne', aircraftType: 'c172', replay: false, chaseView: false, simTimeScale: 1,
        gamePhase: () => 'vol', aircraft: { position: { x: 0, y: 0, z: 0 } },
    });
    S.multiplayer.offline = true;
    S.controls.getSpeed = () => 50;
    S.renderer.getPixelRatio = () => 1;
    S.graphics.temporalResetAt = -1e9;   // (aucun saut de caméra : scintillement jugé)
    const probe = new OutputProbePass();
    S.graphics.probe = probe;
    let diagnostic = null;
    S.anomalies = new AnomalyMonitor({ now: () => clock, context: () => diagnostic.anomalyContext() });
    diagnostic = withPage(() => installDiagnostic(S));
    assert.equal(typeof probe.onFrame, 'function', 'sonde branchée sur le moniteur');
    assert.equal(typeof probe.stamp, 'function', 'datation de chaque image sondée branchée');
    const onFrame = probe.onFrame, read = {};
    probe.onFrame = (frame) => {
        const before = S.anomalies.entries.length;
        onFrame(frame);
        for (const e of S.anomalies.entries.slice(before)) read[e.type] ??= { image: drawing, passed: frame };
    };
    const { gl, renderer } = fake(2, lumaOf, nanOf);
    const readBuffer = { texture: {}, width: 640, height: 360 };
    for (let i = 1; i <= frames; i++) {
        gl.frame = drawing = i;
        clock = i * MS;
        S.aircraft.position.y = i * 0.3048;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
    }
    probe.dispose();
    return { S, read };
}

test('US-157 : dans le jeu, anomalie de la sonde datée et décrite par l\'image fautive (stamp branché par js/sim/Diagnostic.js)', () => {
    const FAUTIVE = 40;
    const { S, read } = flyInGame({ nanOf: (i) => i === FAUTIVE });
    const entry = S.anomalies.entries.find((e) => e.type === 'sortie-nan');
    assert.ok(entry, `NaN relevé (${JSON.stringify(S.anomalies.entries.map((e) => e.type))})`);
    const at = read['sortie-nan'].image;
    assert.ok(at > FAUTIVE + 20, `relevée à la lecture de son groupe (image ${at})`);
    assert.equal(entry.t, FAUTIVE * MS / 1000, `instant de l'image fautive (${FAUTIVE * MS / 1000} s), pas de la lecture (${at * MS / 1000} s)`);
    assert.equal(entry.contexte.ft, FAUTIVE, `contexte de l'image fautive (${FAUTIVE} ft), pas de la lecture (${at} ft)`);
    assert.equal(entry.contexte.carte, 'campagne');
    assert.equal(entry.imagesApres, at - FAUTIVE);
});

// Alerte « scintillement » (AnomalyMonitor.output) : datée et décrite par la dernière image du triplet qui la déclenche,
// relue jusqu'à 34 images plus tard
test('US-157 : dans le jeu, alerte « scintillement » datée et décrite par l\'image qui la déclenche, pas par sa lecture', () => {
    const DEBUT = 41;
    const { S, read } = flyInGame({ lumaOf: (i) => (i >= DEBUT ? (i % 2 ? 0.3 : 0.6) : 0.4) });
    const entry = S.anomalies.entries.find((e) => e.type === 'scintillement');
    assert.ok(entry, `scintillement relevé (${JSON.stringify(S.anomalies.entries.map((e) => e.type))})`);
    const { image: at, passed } = read.scintillement;
    assert.ok(at - passed.index >= 2, `relevé à la lecture de son groupe (image ${at}, image jugée ${passed.index})`);
    assert.equal(entry.t, passed.index * MS / 1000, `instant de l'image qui la déclenche (${passed.index * MS / 1000} s), pas de la lecture (${at * MS / 1000} s)`);
    assert.equal(entry.contexte.ft, passed.index, `contexte de l'image qui la déclenche (${passed.index} ft), pas de la lecture (${at} ft)`);
    assert.equal(entry.imagesApres, at - passed.index, 'images entre l\'image jugée et sa lecture');
});
