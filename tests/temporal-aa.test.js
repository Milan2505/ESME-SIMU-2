// Lissage temporel (js/TemporalAA.js) : suite des décalages de la caméra, décalage de la matrice de projection, sauts
// de caméra qui reprennent l'historique de zéro
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { halton, jitterOffset, jitterProjection, isCameraCut, reprojectionMatrices, JITTER_COUNT, JITTER_SCALE, SHARPEN, CUT_DISTANCE } from '../js/TemporalAA.js';
import { PRESETS, OPTIONS } from '../js/Settings.js';

test('suite de Halton : premières valeurs en base 2 et 3', () => {
    assert.deepEqual([1, 2, 3, 4].map((i) => halton(i, 2)), [0.5, 0.25, 0.75, 0.125]);
    assert.deepEqual([1, 2, 3].map((i) => halton(i, 3)).map((v) => +v.toFixed(6)), [0.333333, 0.666667, 0.111111]);
});

test('décalages : un demi-pixel en tout (MSAA déjà là), tous différents, moyenne presque nulle, cycle de 8 images', () => {
    const points = [];
    for (let f = 0; f < JITTER_COUNT; f++) points.push({ ...jitterOffset(f) });
    const keys = new Set(points.map((p) => `${p.x},${p.y}`));
    assert.equal(keys.size, JITTER_COUNT);
    // (un pixel entier : paysage flou, 02/12/2026)
    assert.equal(JITTER_SCALE, 0.5);
    assert.ok(SHARPEN > 0 && SHARPEN <= 0.6, 'renforcement de la netteté modéré');
    for (const p of points) assert.ok(Math.abs(p.x) <= 0.25 && Math.abs(p.y) <= 0.25);
    assert.ok(Math.max(...points.map((p) => Math.abs(p.x))) > 0.15, 'décalage encore présent');
    const mx = points.reduce((a, p) => a + p.x, 0) / JITTER_COUNT, my = points.reduce((a, p) => a + p.y, 0) / JITTER_COUNT;
    assert.ok(Math.abs(mx) < 0.035 && Math.abs(my) < 0.035, `moyenne ${mx}, ${my}`);
    assert.deepEqual(jitterOffset(JITTER_COUNT), jitterOffset(0));
});

// Un point projeté avec la matrice décalée tombe exactement (dx, dy) pixels plus loin, à toute distance
for (const [name, camera] of [['perspective', new PerspectiveCamera(60, 16 / 9, 0.5, 6000)], ['orthographique', new OrthographicCamera(-10, 10, 5, -5, 0.1, 100)]]) {
    test(`décalage de la projection ${name} : (dx, dy) pixels à toute distance`, () => {
        const width = 1280, height = 720, dx = 0.3, dy = -0.45;
        camera.updateProjectionMatrix();
        const jittered = jitterProjection(camera.projectionMatrix.clone(), dx, dy, width, height);
        for (const z of [-1, -20, -900, -50]) {
            const p = new Vector3(1.2, -0.7, z);
            const a = p.clone().applyMatrix4(camera.projectionMatrix), b = p.clone().applyMatrix4(jittered);
            assert.ok(Math.abs((b.x - a.x) * width / 2 - dx) < 1e-6, `x à ${z}`);
            assert.ok(Math.abs((b.y - a.y) * height / 2 - dy) < 1e-6, `y à ${z}`);
            assert.ok(Math.abs(b.z - a.z) < 1e-9, `profondeur inchangée à ${z}`);
        }
    });
}

test('sauts de caméra : changement de vue ou téléportation, pas le vol à Mach 1', () => {
    const p = new Vector3(0, 500, 0), d = new Vector3(0, 0, -1);
    const mach1 = new Vector3(0, 500, -340 / 60);
    assert.equal(isCameraCut(p, mach1, d, d), false);
    assert.equal(isCameraCut(p, new Vector3(CUT_DISTANCE + 1, 500, 0), d, d), true);
    // virage serré à 60 i/s : quelques degrés par image ; demi-tour de la vue : saut
    const turned = new Vector3(Math.sin(0.1), 0, -Math.cos(0.1));
    assert.equal(isCameraCut(p, p, d, turned), false);
    assert.equal(isCameraCut(p, p, d, new Vector3(0, 0, 1)), true);
});

test('réglage « Lissage temporel » : proposé, coupé sur Très bas et Bas (téléphones), activé de Moyen à Ultra', () => {
    assert.deepEqual(OPTIONS.taa.choices.map(([v]) => v), [false, true]);
    assert.deepEqual(['tresbas', 'bas', 'moyen', 'haut', 'ultra'].map((n) => PRESETS[n].taa), [false, false, true, true, true]);
});

// Calcul du shader rejoué en flottants 32 bits (Math.fround à chaque opération), comme sur le GPU
const f = Math.fround;
function mul32(m, [x, y, z, w]) {
    const e = m.elements.map(f), r = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) r[i] = f(f(f(f(e[i] * x) + f(e[4 + i] * y)) + f(e[8 + i] * z)) + f(e[12 + i] * w));
    return r;
}
const toScreen = ([x, y, , w], width, height) => [(x / w * 0.5 + 0.5) * width, (y / w * 0.5 + 0.5) * height];

// Vue cabine à 30 km de l'origine (bout de la carte Provence), avion et caméra avancés de 1 m entre deux images : un
// point du tableau de bord à 0,7 m ne bouge pas à l'écran. Reprojeté par les matrices relatives à la caméra : erreur
// sous le quart de pixel ; par les matrices du monde (première version), plusieurs pixels (relecture du 01/12/2026)
test('reprojection relative à la caméra : précise à 30 km de l\'origine (cabine)', () => {
    const width = 1920, height = 1080;
    const aircraftAt = (z) => new Matrix4().makeRotationY(0.7).setPosition(30000.37, 1012.4, -20000.81 + z);
    const cameraIn = new Matrix4().makeTranslation(-0.35, 1.1, 0.4);   // œil du pilote dans le repère de l'avion
    const cameraAt = (z) => {
        const camera = new PerspectiveCamera(62, width / height, 0.1, 6000);
        camera.matrixWorld.multiplyMatrices(aircraftAt(z), cameraIn);
        camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        camera.updateProjectionMatrix();
        return camera;
    };
    const before = cameraAt(0), now = cameraAt(-1);
    const vp = (c) => new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const position = new Vector3().setFromMatrixPosition(now.matrixWorld);
    const m = reprojectionMatrices({ cameraPosition: position, jitteredViewProjection: vp(now), viewProjection: vp(now),
        previousViewProjection: vp(before), anchor: aircraftAt(-1), previousAnchor: aircraftAt(0) },
    { inverse: new Matrix4(), now: new Matrix4(), previous: new Matrix4(), anchor: new Matrix4() });
    // (mêmes calculs avec les matrices du monde : ce que faisait la première version)
    const world = {
        inverse: vp(now).invert(), previous: vp(before),
        anchor: aircraftAt(-1).invert().premultiply(aircraftAt(0)),
    };
    let worst = 0, worstWorld = 0;
    for (let i = 0; i < 200; i++) {
        // Point du tableau : 0,5 à 0,9 m devant l'œil, dans le champ ; profondeur lue en 24 bits
        const local = new Vector3((i % 20 - 10) * 0.03, (Math.floor(i / 20) - 5) * 0.03, -0.5 - (i % 7) * 0.06);
        const p = local.applyMatrix4(now.matrixWorld);
        const clip = p.clone().applyMatrix4(vp(now));
        const depth = Math.round((clip.z * 0.5 + 0.5) * 0xffffff) / 0xffffff;
        const ndc = [f(clip.x), f(clip.y), f(depth * 2 - 1), 1];
        const expected = toScreen([clip.x, clip.y, 0, 1], width, height);
        const reproject = (inverse, anchor, previous) => {
            const w = mul32(inverse, ndc);
            const q = [f(w[0] / w[3]), f(w[1] / w[3]), f(w[2] / w[3]), 1];
            return toScreen(mul32(previous, mul32(anchor, q)), width, height);
        };
        const a = reproject(m.inverse, m.anchor, m.previous), b = reproject(world.inverse, world.anchor, world.previous);
        worst = Math.max(worst, Math.hypot(a[0] - expected[0], a[1] - expected[1]));
        worstWorld = Math.max(worstWorld, Math.hypot(b[0] - expected[0], b[1] - expected[1]));
    }
    assert.ok(worst < 0.25, `relatif à la caméra : ${worst.toFixed(3)} px`);
    assert.ok(worstWorld > 1, `matrices du monde : ${worstWorld.toFixed(2)} px (le défaut que ce test garde corrigé)`);
});
