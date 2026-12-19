// US-155 : conversion des cibles brutes de la passe des nuages pour l'instantané d'une anomalie grave et le relevé F9
// (js/SnapshotPixels.js, utilisé hors du fil principal par js/SnapshotWorker.js) : même résultat, point par point, que
// la boucle d'avant (js/Diagnostic.js, targetImages : DataUtils.fromHalfFloat de three.js à chaque canal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataUtils } from 'three';
import { halfToFloat, targetRows } from '../js/SnapshotPixels.js';

// Boucle d'avant (Diagnostic.js jusqu'au 19/12/2026), écrite dans un Uint8ClampedArray comme ImageData
function before(raw, w, h, half) {
    const value = half ? (i) => DataUtils.fromHalfFloat(raw[i]) : (i) => raw[i] / 255;
    const tone = (v) => Math.round(255 * Math.min(1, Math.max(0, v / (1 + v))) ** (1 / 2.2));
    const make = (pick) => {
        const out = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const src = ((h - 1 - y) * w + x) * 4, dst = (y * w + x) * 4;
            const [r, g, b] = pick(src);
            out[dst] = r; out[dst + 1] = g; out[dst + 2] = b; out[dst + 3] = 255;
        }
        return out;
    };
    return {
        color: make((i) => [tone(value(i)), tone(value(i + 1)), tone(value(i + 2))]),
        alpha: make((i) => { const a = Math.round(255 * Math.min(1, Math.max(0, value(i + 3)))); return [a, a, a]; }),
    };
}

// Générateur pseudo-aléatoire à graine (mêmes cibles à chaque lancement)
function random(seed) {
    return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

test('demi-flottants : les 65 536 valeurs comme DataUtils.fromHalfFloat de three.js', () => {
    for (let bits = 0; bits < 65536; bits++) {
        const expected = DataUtils.fromHalfFloat(bits), got = halfToFloat(bits);
        if (Number.isNaN(expected)) assert.ok(Number.isNaN(got), `NaN ${bits}`);
        else assert.equal(got, expected, `valeur ${bits}`);
    }
});

for (const half of [true, false]) {
    test(`cible ${half ? 'en demi-flottants' : '8 bits'} : couleur et alpha identiques à la boucle d'avant, lignes retournées`, () => {
        const w = 37, h = 23, next = random(half ? 7 : 11);
        const raw = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
        // (demi-flottants : toutes sortes de valeurs, NaN, infinis et négatifs compris)
        for (let i = 0; i < raw.length; i++) raw[i] = Math.floor(next() * (half ? 65536 : 256));
        if (half) raw.set([0x7c00, 0xfc00, 0x7e00, 0x8001], 0);
        const expected = before(raw, w, h, half);
        const color = new Uint8ClampedArray(w * h * 4), alpha = new Uint8ClampedArray(w * h * 4);
        targetRows(raw, w, h, half, color, alpha);
        assert.deepEqual(color, expected.color);
        assert.deepEqual(alpha, expected.alpha);
        // Par morceaux de lignes (fil principal sans fil de calcul : travail réparti) : même résultat
        const color2 = new Uint8ClampedArray(w * h * 4), alpha2 = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y += 5) targetRows(raw, w, h, half, color2, alpha2, y, Math.min(h, y + 5));
        assert.deepEqual(color2, expected.color);
        assert.deepEqual(alpha2, expected.alpha);
    });
}
