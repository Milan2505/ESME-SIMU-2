// Affichage interpolé entre deux pas de calcul (PlaneControls.interpolate, 02/12/2026) : la physique avance par pas fixes
// de 1/120 s, l'écran à son propre rythme. Sans interpolation, l'avion montré avançait de 0, 1, 2, 3 pas ou plus d'une
// image à l'autre (à-coups, nuages saccadés en montée). Vérifié ici :
//  - même trajectoire calculée avec et sans interpolation (état du calcul remis en place avant chaque image) ;
//  - avion montré qui avance régulièrement avec des images irrégulières (144 i/s et ses écarts) ;
//  - ce que le jeu écrit entre deux images (téléportation, catapulte qui tient x et z) est gardé.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { FlightModel } from '../js/FlightModel.js';
import { RigidBodyModel } from '../js/RigidBodyModel.js';
import { CESSNA_172 } from '../js/Cessna172.js';
import { seededRandom } from '../js/Random.js';
import { KT, FT } from './helpers/flight.js';

afterEach(() => { delete globalThis.window; });

async function setup(kind, interpolate) {
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    const { PlaneControls } = await import('../js/PlaneControls.js');
    const object = new Object3D();
    const controls = new PlaneControls(object);
    const model = kind === 'realiste' ? new RigidBodyModel(object, { ...CESSNA_172 }) : new FlightModel(object, { ...CESSNA_172 });
    model.groundHeight = () => 0;
    model.surfaceAt = () => 'asphalt';
    model.random = seededRandom(1);
    controls.useModel(model);
    model.placeOnGround();
    model.restart(true);
    object.position.set(0, 3000 * FT, 0);
    object.quaternion.identity();
    model.restart(false);
    model.velocity.set(0, 0, -100 * KT);
    model.airspeed = 100 * KT;
    model.throttle = 0.68;
    controls.interpolate = interpolate;
    return { controls, object };
}

// Durées d'images irrégulières autour de 1/144 s (5 à 9 ms), toujours les mêmes
function frames(count) {
    const random = seededRandom(7), out = [];
    for (let i = 0; i < count; i++) out.push((5 + 4 * random()) / 1000);
    return out;
}

for (const kind of ['simplifie', 'realiste']) {
    test(`${kind} : même trajectoire calculée avec et sans interpolation`, async () => {
        const deltas = frames(1500);
        const a = await setup(kind, false), b = await setup(kind, true);
        for (const dt of deltas) {
            a.controls.update(dt);
            b.controls.update(dt);
        }
        // (état du calcul : pose montrée sans interpolation ; avec, celle gardée pour l'image suivante)
        const pa = a.object.position, pb = b.controls._physicsPose.position;
        assert.ok(pa.distanceTo(pb) < 1e-9, `écart ${pa.distanceTo(pb)} m`);
        assert.ok(Math.abs(a.object.quaternion.dot(b.controls._physicsPose.quaternion)) > 1 - 1e-12);
        // (et l'avion montré est au plus à un pas de calcul derrière : 100 kt × 1/120 s ≈ 0,43 m)
        assert.ok(b.object.position.distanceTo(pb) < 0.5);
    });
}

test('avion montré : avance régulièrement avec des images irrégulières (pas d\'image immobile)', async () => {
    const deltas = frames(600);
    const speeds = {};
    for (const interpolate of [false, true]) {
        const { controls, object } = await setup('simplifie', interpolate);
        const ratio = [];
        let last = object.position.clone(), still = 0, frame = 0;
        for (const dt of deltas) {
            frame++;
            controls.update(dt);
            const moved = object.position.distanceTo(last);
            if (moved < 1e-6 && frame > 60) still++;   // (après les premières images)
            ratio.push(moved / dt);
            last = object.position.clone();
        }
        const r = ratio.slice(60), mean = r.reduce((s, v) => s + v, 0) / r.length;
        const cv = Math.sqrt(r.reduce((s, v) => s + (v - mean) ** 2, 0) / r.length) / mean;
        speeds[interpolate] = { cv, still };
    }
    // Sans interpolation : vitesse vue d'une image à l'autre très irrégulière, images où l'avion ne bouge pas
    assert.ok(speeds.false.cv > 0.3 && speeds.false.still > 20, JSON.stringify(speeds.false));
    // Avec : vitesse vue régulière à quelques % près, jamais immobile
    assert.ok(speeds.true.cv < 0.05 && speeds.true.still === 0, JSON.stringify(speeds.true));
});

test('ce que le jeu écrit entre deux images est gardé (téléportation, un seul axe)', async () => {
    const { controls, object } = await setup('simplifie', true);
    for (const dt of frames(100)) controls.update(dt);
    // Un seul axe (catapulte : x et z tenus) : x gardé, y et z repris de l'état du calcul
    object.position.x = 500;
    controls.update(1 / 144);
    assert.ok(Math.abs(object.position.x - 500) < 1, `x = ${object.position.x}`);
    // Téléportation complète : pas de glissement depuis l'ancienne position
    object.position.set(2000, 1500, -3000);
    controls.update(1 / 144);
    assert.ok(object.position.distanceTo({ x: 2000, y: 1500, z: -3000 }) < 1, `${object.position.toArray()}`);
});
