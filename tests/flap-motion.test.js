// Mouvement des volets vu par les sons (js/FlapMotion.js) : moteur continu et un seul clac de fin de course, quelle que
// soit la cadence d'images, y compris au-dessus de 120 i/s (images sans pas de physique)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlapMotion, FROZEN_SECONDS, FROZEN_FRAMES } from '../js/FlapMotion.js';

const TICK = 1 / 120, RATE = 0.3;   // pas de PlaneControls, vitesse des volets du F-15 (F15.js, flapRate)

// Course complète des volets (1 -> 0) puis 1 s à l'arrêt, vue à `fps` images/s : pas de physique comme PlaneControls
// (dette de pas, une image sans pas quand elle est plus courte que le pas restant)
function run(fps) {
    const motion = new FlapMotion();
    let flaps = 1, debt = 0, stops = 0, cuts = 0, wasMoving = false, zero = 0, stopAt = null;
    const frames = Math.round(5 * fps);
    for (let i = 0; i < frames; i++) {
        debt += 1 / fps / TICK;
        let ticks = Math.floor(debt + 1e-6);
        debt -= ticks;
        if (ticks === 0) zero++;
        const done = ticks;
        while (ticks-- > 0) flaps = Math.max(0, flaps - RATE * TICK);
        const { moving, stopped } = motion.update(flaps, done, 1 / fps);
        if (stopped) { stops++; stopAt = flaps; }
        if (wasMoving && !moving && flaps > 0) cuts++;
        wasMoving = moving;
    }
    return { stops, cuts, zero, stopAt, moving: motion.moving };
}

for (const fps of [30, 60, 120, 144, 165, 240, 360]) {
    test(`volets à ${fps} i/s : moteur continu pendant la course, un seul clac à la fin`, () => {
        const r = run(fps);
        if (fps > 120) assert.ok(r.zero > 0, 'images sans pas');
        assert.equal(r.cuts, 0, 'moteur coupé pendant la course');
        assert.equal(r.stops, 1, 'un seul clac de fin de course');
        assert.equal(r.stopAt, 0, 'clac en fin de course');
        assert.equal(r.moving, false);
    });
}

test('volets : clac à la première image avec un pas qui ne les déplace plus', () => {
    const motion = new FlapMotion();
    motion.update(0.5, 1, 1 / 60);
    assert.equal(motion.update(0.49, 1, 1 / 60).moving, true);
    assert.deepEqual(motion.update(0.49, 0, 1 / 240), { moving: true, stopped: false });   // image sans pas : état gardé
    assert.deepEqual(motion.update(0.49, 1, 1 / 240), { moving: false, stopped: true });
});

test('jeu figé (aucun pas) volets en mouvement : arrêt jugé après FROZEN_SECONDS, pas avant', () => {
    const motion = new FlapMotion();
    motion.update(0.5, 1, 1 / 60);
    motion.update(0.49, 1, 1 / 60);
    let t = 0, stoppedAt = null;
    for (let i = 0; i < 60 && stoppedAt === null; i++) {
        t += 1 / 60;
        if (motion.update(0.49, 0, 1 / 60).stopped) stoppedAt = t;
    }
    assert.ok(stoppedAt >= FROZEN_SECONDS - 1e-9 && stoppedAt <= FROZEN_SECONDS + 1 / 60, `arrêt à ${stoppedAt} s`);
});

test('images sans pas très longues mais isolées (machine chargée) : moteur jamais coupé', () => {
    const motion = new FlapMotion();
    let flaps = 1;
    motion.update(flaps, 1, 0.01);
    for (let i = 0; i < 100; i++) {
        flaps -= 0.0025;
        assert.equal(motion.update(flaps, 1, 0.4).moving, true);
        assert.equal(motion.update(flaps, 0, 0.4).moving, true);   // 0,4 s sans pas, une seule image
    }
    assert.ok(FROZEN_FRAMES > 1);
});

test('volets immobiles : ni moteur ni clac ; volets inaudibles (choix du départ) : moteur coupé', () => {
    const motion = new FlapMotion();
    for (let i = 0; i < 100; i++) assert.deepEqual(motion.update(0.3, 1, 1 / 60), { moving: false, stopped: false });
    motion.update(0.31, 1, 1 / 60);
    assert.equal(motion.moving, true);
    assert.equal(motion.update(0.32, 1, 1 / 60, false).moving, false);
});
