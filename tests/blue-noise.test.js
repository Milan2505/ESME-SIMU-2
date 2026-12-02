// Bruit bleu du décalage de la marche des nuages (js/BlueNoise.js) et ombres douces (PCSS, js/Graphics.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ShaderChunk } from 'three';
import { blueNoise } from '../js/BlueNoise.js';
import { patchSoftShadow, FinalPass, DITHER_SIZE } from '../js/Graphics.js';

const N = 64;
const noise = blueNoise(N);

test('bruit bleu : 64 × 64, chaque niveau autant de fois (rangs répartis), même tableau à chaque chargement', () => {
    assert.equal(noise.length, N * N);
    const counts = new Array(256).fill(0);
    for (const v of noise) counts[v]++;
    assert.ok(counts.every((c) => c === (N * N) / 256), 'histogramme plat');
    assert.deepEqual(blueNoise(N), noise);
});

// Écart type de la moyenne 4 × 4 (sur le tore) : basses fréquences. Un bruit bleu en a bien moins qu'un bruit blanc
// (c'est ce qui laissait du grain dans les nuages : la moyenne du voisinage ne l'effaçait pas)
function lowFrequency(values) {
    let s = 0, s2 = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let m = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) m += values[((y + j) % N) * N + ((x + i) % N)];
        m /= 16;
        s += m;
        s2 += m * m;
    }
    return Math.sqrt(s2 / (N * N) - (s / (N * N)) ** 2);
}

test('bruit bleu : moins de la moitié des basses fréquences d\'un bruit blanc', () => {
    let seed = 7;
    const white = new Uint8Array(N * N).map(() => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed >>> 24; });
    const blue = lowFrequency(noise), whiteLf = lowFrequency(white);
    assert.ok(blue < whiteLf * 0.5, `bleu ${blue.toFixed(1)}, blanc ${whiteLf.toFixed(1)}`);
});

test('ombres douces : filtre PCSS posé dans le shader des ombres de three.js (version épinglée)', () => {
    assert.equal(patchSoftShadow(), true);
    const chunk = ShaderChunk.shadowmap_pars_fragment;
    assert.ok(chunk.includes('blockerDepth'), 'recherche des bloqueurs');
    assert.ok(chunk.includes('#elif defined( SHADOWMAP_TYPE_VSM )'), 'suite du shader gardée');
    assert.equal(patchSoftShadow(), true, 'posé une seule fois');
    assert.equal(chunk.split('blockerDepth /= blockers').length, 2);
});

// Tramage de la passe finale (02/12/2026, bandes du ciel et de la brume) : bruit bleu ajouté après le tone mapping et le
// passage en sRGB, juste avant la sortie 8 bits ; ±1 niveau au plus
test('tramage de la passe finale : après le sRGB, bruit bleu fixe, ±1 niveau', () => {
    const pass = new FinalPass(null);
    const shader = pass.material.fragmentShader;
    const srgb = shader.indexOf('sRGBTransferOETF( gl_FragColor )'), dither = shader.indexOf('texture2D(tDither');
    assert.ok(srgb > 0 && dither > srgb, 'tramage après le passage en sRGB');
    assert.match(shader, /\(a - b\) \/ 255\.0/);
    const t = pass.uniforms.tDither.value;
    assert.equal(t.image.width, DITHER_SIZE);
    assert.equal(t.image.data.length, DITHER_SIZE * DITHER_SIZE);
    // (GLSL ES 1.0 : pas de texelFetch ni d'opérateur bit à bit dans cette passe)
    assert.doesNotMatch(shader, /texelFetch|&/);
    pass.dispose();
});
