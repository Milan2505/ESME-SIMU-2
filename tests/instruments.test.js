// Instruments du tableau du 172 (js/InstrumentArt.js) : fonctions pures du dessin et de l'animation (audit du 30/11/2026)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUEL_LABELS, followHeading } from '../js/InstrumentArt.js';
import { TANK_CAPACITY } from '../js/Systems.js';

test('jauge carburant : réservoir plein (fraction 1) lu sur la capacité utilisable, chiffres tous les 5 gal', () => {
    const full = FUEL_LABELS.find(([v]) => v === 1);
    assert.equal(full?.[1], String(TANK_CAPACITY), `réservoir plein lu ${full?.[1]} gal`);
    assert.equal(FUEL_LABELS[0][0], 0);
    assert.equal(FUEL_LABELS[0][1], '0');
    // Moitié du réservoir : 10 gal à la fraction 0,5
    assert.deepEqual(FUEL_LABELS.find(([, s]) => s === String(TANK_CAPACITY / 2)), [0.5, String(TANK_CAPACITY / 2)]);
    assert.ok(FUEL_LABELS.every(([v]) => v >= 0 && v <= 1));
});

test('compas : la rose suit le cap par le plus court chemin, même après plusieurs tours dans le même sens', () => {
    for (const sense of [1, -1]) {
        let card = 0, heading = 0, worst = 0;
        // Cinq tours complets à 3°/s (taux standard), pas de 1/60 s, rose amortie comme dans le jeu
        for (let t = 0; t < 600; t += 1 / 60) {
            heading = (((heading + sense * 3 / 60) % 360) + 360) % 360;
            const r = followHeading(card, heading, 1 - Math.exp(-1.6 / 60));
            card = r.card;
            worst = Math.max(worst, Math.abs(r.diff));
        }
        assert.ok(worst < 10, `écart rose / cap au plus ${worst.toFixed(1)}° (sens ${sense})`);
        assert.ok(card >= 0 && card < 360, `rose dans [0, 360) : ${card}`);
    }
    // Passage par le nord : 350° -> 10° par la droite, l'écart est de +20°, pas -340°
    assert.ok(Math.abs(followHeading(350, 10, 0).diff - 20) < 1e-9);
    assert.ok(Math.abs(followHeading(10, 350, 0).diff + 20) < 1e-9);
});
