// Nappe nuageuse (js/CloudLayer.js) : bruit calculé par le jeu identique à celui du shader, dérive continue (audit du
// 30/11/2026 : hachage flottant qui différait du GPU, nappe qui sautait de 12 à 22 km toutes les heures)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CloudLayer, layerHash, DRIFT_PERIOD } from '../js/CloudLayer.js';

// Le hachage du shader (GLSL ES 3, entiers non signés de 32 bits), refait indépendamment en BigInt modulo 2^32
const U = (v) => BigInt.asUintN(32, BigInt(v));
function glslHash(x, y) {
    let h = U(U(x) * 1597334677n) ^ U(U(y) * 3812015801n);
    h = U(h * 0x9e3779b9n);
    h ^= h >> 16n;
    h = U(h * 0x7feb352dn);
    h ^= h >> 15n;
    return Number(h >> 8n) / 16777216;
}

test('hachage du jeu = hachage du shader au bit près, nœuds négatifs compris', () => {
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [-1, -1], [123, -456], [-98765, 43210], [250, 31], [2147483, -2147483]]) {
        assert.equal(layerHash(x, y), glslHash(x, y), `nœud (${x}, ${y})`);
    }
    for (let i = 0; i < 2000; i++) {
        const v = layerHash(i * 7 - 5000, 3000 - i * 13);
        assert.ok(v >= 0 && v < 1);
    }
});

test('dérive de la nappe continue au passage de l\'heure (une seule reprise par jour)', () => {
    assert.equal(DRIFT_PERIOD, 86400);
    const layer = new CloudLayer();
    layer.setWeather({ base: 320, top: 390, coverage: 0.86, scale: 900 });
    const camera = { position: { x: 0, y: 360, z: 0 } };
    const at = (t) => {
        layer.clock = () => t;
        layer.update(0.016, camera, 0.55);
        return layer._drift.y;
    };
    const before = at(7 * 3600 - 0.5), after = at(7 * 3600 + 0.5);
    assert.ok(Math.abs(after - before) < 10, `dérive en 1 s : ${(after - before).toFixed(1)} m`);
});
