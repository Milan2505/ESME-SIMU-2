// Leçons au pas de la physique (03/12/2026) : Initiation.update (chaque image) ne fait que ce qui se voit (cibles qui
// pulsent, balises, cadres du tour de piste) ; Initiation.tick (simulator.js : lessonTick, un pas de physique sur 4)
// fait avancer la leçon (horloge, étapes, conditions, mesures). Avant, tout était fait par image : la leçon voyait
// l'avion 8 fois moins souvent à 15 i/s qu'à 120 i/s.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Object3D } from 'three';
import { Initiation } from '../js/Initiation.js';

// (le constructeur dessine l'anneau des cibles dans un canvas : document réduit au strict nécessaire)
const ctx2d = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}) });
before(() => { globalThis.document = { createElement: () => ({ getContext: () => ctx2d }) }; });
after(() => { delete globalThis.document; });

function lesson() {
    const scene = new Group();
    const initiation = new Initiation({ scene, cockpit: { group: new Group() }, aircraft: new Object3D(), groundHeight: () => 0 });
    initiation.active = true;
    initiation.steps = [];   // (aucune étape : seule l'horloge de la leçon compte ici)
    initiation.index = 0;
    return initiation;
}

test('update (chaque image) : rien de la leçon n\'avance ; tick (pas de physique) : l\'horloge de la leçon avance', () => {
    const a = lesson();
    for (let i = 0; i < 144; i++) a.update(1 / 144);
    assert.equal(a._time, 0, 'horloge de la leçon inchangée par les images');
    for (let i = 0; i < 30; i++) a.tick(4 / 120);
    assert.ok(Math.abs(a._time - 1) < 1e-9, `1 s de vol en 30 appels de tick : ${a._time}`);
});

test('même suite d\'appels de tick à 15, 60 et 144 images/s : même horloge de la leçon', () => {
    const times = [15, 60, 144].map((fps) => {
        const a = lesson();
        let debt = 0, ticks = 0, sum = 0;
        // (pas fixe de 1/120 s, comme PlaneControls, et un appel de tick tous les 4 pas, comme lessonTick)
        for (let frame = 0; frame < fps * 10; frame++) {
            a.update(1 / fps);
            debt += 1 / fps;
            while (debt >= 1 / 120 - 1e-12) {
                debt -= 1 / 120;
                sum += 1 / 120;
                if (++ticks % 4 === 0) { a.tick(sum); sum = 0; }
            }
        }
        return a._time;
    });
    for (const t of times) assert.ok(Math.abs(t - times[0]) < 1e-9, `horloges : ${times.join(', ')}`);
});
