// Nuages volumiques, précision loin de l'origine du monde (chantier « nuages zéro défaut », cause 13, 05/12/2026) : la
// carte graphique calcule en flottants 32 bits. Sur la carte Provence, à 30 km de l'origine, la marche et la
// reprojection de l'historique en coordonnées du monde rendaient un rayon faux de plusieurs pixels, différent à chaque
// image. Ici, les calculs des shaders sont refaits en 32 bits (helpers/float32.js) le long d'un vol de F-15, dans la
// formulation d'origine (coordonnées du monde) et dans celle du moteur (relative à la caméra : cameraRelativeMatrices,
// mapOrigin, noiseOrigins), puis comparés au calcul exact en double précision : erreur sur un point de la marche, sur
// les coordonnées de lecture de la carte des nuages et du bruit 3D, sur la reprojection en points d'écran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { NOISE_READS, NOISE_ROTATIONS, VolumetricCloudsPass, cameraRelativeMatrices, mapOrigin, noiseOrigins } from '../js/VolumetricClouds.js';
import { add, divide, f32, normalize, scale, sub, transform } from './helpers/float32.js';

const WIDTH = 1920, HEIGHT = 1080;     // image jugée (points d'écran)
const NEAR = 0.1, FAR = 20000;          // caméra du jeu (simulator.js : CAM_NEAR, CAMERA_FAR_MAX)
const RADIUS = 5600;                    // pavé de la carte des nuages (CloudField.js)
const FRAMES = 40, SPEED = 250 / 60;    // F-15 à 250 m/s, 60 images par seconde
const DEPTHS = [30, 300, 3000];         // m : dans un nuage, nuage proche, nuage lointain
const fract = (v) => v - Math.floor(v);
// (écart entre deux coordonnées d'une texture répétée : au plus court)
const wrapped = (a, b) => Math.abs(a - b - Math.round(a - b));

// Vol : caméra à `distance` m de l'origine (les deux axes horizontaux grands), en léger virage, piqué de 12°
function flight(distance) {
    const camera = new PerspectiveCamera(60, WIDTH / HEIGHT, NEAR, FAR), frames = [];
    for (let i = 0; i <= FRAMES; i++) {
        const heading = 0.9 + i * 0.0009, pitch = -0.21;
        const forward = new Vector3(Math.cos(heading) * Math.cos(pitch), Math.sin(pitch), Math.sin(heading) * Math.cos(pitch));
        camera.position.set(distance * 0.766 + 137.3, 2412.6, -distance * 0.643 - 211.9).addScaledVector(forward, i * SPEED);
        camera.lookAt(camera.position.clone().add(forward));
        camera.updateMatrixWorld(true);
        frames.push({
            position: camera.position.clone(),
            viewProjection: new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        });
    }
    return frames;
}

// Lecture de la carte et du bruit en coordonnées du monde (shader d'origine) ; p : point du monde en 32 bits
const originalMapUv = (p) => [0, 2].map((k) => Math.fround(Math.fround(p[k] + RADIUS) / Math.fround(2 * RADIUS)));
const originalNoiseUv = (read, p) => {
    const v = [p[0], Math.fround(p[1] * Math.fround(read.vertical)), p[2]];
    return divide(transform(NOISE_ROTATIONS[read.rotation], v), read.period).map((c) => Math.fround(c + Math.fround(read.offset)));
};

// Formulation d'origine : inverse de la projection en coordonnées du monde, rayon = point lointain - caméra, point de
// la marche = caméra + rayon × t, reprojection par la matrice de l'image précédente en coordonnées du monde
function original(current, previous) {
    const inverse = current.viewProjection.clone().invert().elements, camera = f32(current.position.toArray());
    return (ndc) => {
        const far = transform(inverse, [ndc[0], ndc[1], 1, 1]);
        const dir = normalize(sub(divide(far.slice(0, 3), far[3]), camera));
        return {
            dir,
            point: (t) => add(camera, scale(dir, t)).map(Number),
            mapUv: (t) => originalMapUv(add(camera, scale(dir, t))),
            noiseUv: (read, t) => originalNoiseUv(read, add(camera, scale(dir, t))),
            previousScreen: (t) => transform(previous.viewProjection.elements, [...add(camera, scale(dir, t)), 1]),
        };
    };
}

// Formulation du moteur (js/VolumetricClouds.js) : uniformes préparés en double précision par ses fonctions, calculs du
// shader en 32 bits à partir d'un rayon qui part de l'origine
function relative(current, previous) {
    const matrices = cameraRelativeMatrices(current.position, current.viewProjection, previous.viewProjection, { inverse: new Matrix4(), previous: new Matrix4() });
    const { x, y, z } = current.position;
    const origin = mapOrigin(x, z, RADIUS), noise = noiseOrigins(x, y, z);
    return (ndc) => {
        const far = transform(matrices.inverse.elements, [ndc[0], ndc[1], 1, 1]);
        const dir = normalize(divide(far.slice(0, 3), far[3]));
        return {
            dir,
            point: (t) => { const q = scale(dir, t); return [x + q[0], y + q[1], z + q[2]]; },
            mapUv: (t) => { const q = scale(dir, t); return [0, 2].map((k, i) => Math.fround(Math.fround(i ? origin.y : origin.x) + Math.fround(q[k] / Math.fround(2 * RADIUS)))); },
            noiseUv: (read, t) => {
                const q = scale(dir, t), i = NOISE_READS.indexOf(read);
                const v = [q[0], Math.fround(q[1] * Math.fround(read.vertical)), q[2]];
                return add(f32(noise.slice(i * 3, i * 3 + 3)), divide(transform(NOISE_ROTATIONS[read.rotation], v), read.period));
            },
            previousScreen: (t) => transform(matrices.previous.elements, [...scale(dir, t), 1]),
        };
    };
}

// Lectures en coordonnées du monde à partir d'un rayon exact : part de l'erreur due aux seules coordonnées de lecture
function originalReadsOnly(current) {
    return (ndc, exactDir) => {
        const camera = f32(current.position.toArray()), dir = f32(exactDir);
        return { mapUv: (t) => originalMapUv(add(camera, scale(dir, t))), noiseUv: (read, t) => originalNoiseUv(read, add(camera, scale(dir, t))) };
    };
}

// Erreurs au pire (et sautes : variation de l'erreur du rayon d'une image à la suivante), contre le calcul exact
function measure(formulation, distance) {
    const frames = flight(distance);
    const worst = { rayPx: 0, jumpPx: 0, pointM: 0, mapM: 0, noiseTexel: 0, reprojectionPx: 0, readsMapM: 0, readsNoiseTexel: 0 };
    const T = new Matrix4(), exactInverse = new Matrix4(), v = new Vector3();
    const pixelAngle = 2 * Math.tan(Math.PI / 6) / HEIGHT;    // rad par point d'écran au centre (60° de haut)
    let lastError = null;
    for (let i = 1; i < frames.length; i++) {
        const current = frames[i], previous = frames[i - 1], C = current.position;
        const shader = formulation(current, previous), reads = originalReadsOnly(current);
        exactInverse.copy(current.viewProjection).multiply(T.makeTranslation(C.x, C.y, C.z)).invert();
        const errors = [];
        for (const nx of [-0.9, -0.45, 0, 0.45, 0.9]) for (const ny of [-0.9, -0.45, 0, 0.45, 0.9]) {
            const exactDir = v.set(nx, ny, 1).applyMatrix4(exactInverse).normalize().toArray();
            const s = shader([nx, ny]), r = reads([nx, ny], exactDir);
            const error = s.dir.map((c, k) => (c - exactDir[k]) / pixelAngle);
            errors.push(error);
            worst.rayPx = Math.max(worst.rayPx, Math.hypot(...error));
            for (const t of DEPTHS) {
                const P = exactDir.map((c, k) => C.getComponent(k) + c * t);
                worst.pointM = Math.max(worst.pointM, Math.hypot(...s.point(t).map((c, k) => c - P[k])));
                const exactMap = [0, 2].map((k) => fract((P[k] + RADIUS) / (2 * RADIUS)));
                const mapError = (uv) => Math.max(...uv.map((c, k) => wrapped(c, exactMap[k]))) * 2 * RADIUS;
                worst.mapM = Math.max(worst.mapM, mapError(s.mapUv(t)));
                worst.readsMapM = Math.max(worst.readsMapM, mapError(r.mapUv(t)));
                for (const read of NOISE_READS) {
                    const m = NOISE_ROTATIONS[read.rotation], h = P[1] * read.vertical;
                    const exactNoise = [0, 1, 2].map((k) => fract((m[k] * P[0] + m[3 + k] * h + m[6 + k] * P[2]) / read.period + read.offset));
                    const noiseError = (uv) => Math.max(...uv.map((c, k) => wrapped(c, exactNoise[k]))) * 32;
                    worst.noiseTexel = Math.max(worst.noiseTexel, noiseError(s.noiseUv(read, t)));
                    worst.readsNoiseTexel = Math.max(worst.readsNoiseTexel, noiseError(r.noiseUv(read, t)));
                }
                // Reprojection : point de l'image courante revu par la caméra de l'image précédente
                const exactPrevious = v.set(...P).applyMatrix4(previous.viewProjection);
                const clip = s.previousScreen(t);
                const px = (clip[0] / clip[3] - exactPrevious.x) * WIDTH / 2, py = (clip[1] / clip[3] - exactPrevious.y) * HEIGHT / 2;
                worst.reprojectionPx = Math.max(worst.reprojectionPx, Math.hypot(px, py));
            }
        }
        if (lastError) errors.forEach((e, k) => { worst.jumpPx = Math.max(worst.jumpPx, Math.hypot(...e.map((c, j) => c - lastError[k][j]))); });
        lastError = errors;
    }
    return worst;
}

const show = (w) => Object.entries(w).map(([k, x]) => `${k} ${x.toPrecision(3)}`).join(', ');

// Budget : rien de visible. Rayon et reprojection à moins d'un centième de point d'écran, point de la marche à moins
// d'un centimètre à 3 km, carte à moins d'un centimètre (un texel : 21,9 m), bruit à moins d'un centième de texel
const BUDGET = { rayPx: 0.01, jumpPx: 0.01, pointM: 0.01, mapM: 0.01, noiseTexel: 0.01, reprojectionPx: 0.01 };
const over = (w) => Object.keys(BUDGET).filter((k) => w[k] > BUDGET[k]);

test('formulation d\'origine (coordonnées du monde) : hors budget à 30 km de l\'origine, pire à 100 km', () => {
    const at30 = measure(original, 30000), at100 = measure(original, 100000);
    console.log(`origine, 30 km : ${show(at30)}`);
    console.log(`origine, 100 km : ${show(at100)}`);
    // Le rayon lui-même est faux de plus d'un point d'écran, et change d'autant d'une image à la suivante
    assert.ok(at30.rayPx > 1 && at30.jumpPx > 1, `30 km : ${show(at30)}`);
    assert.ok(at30.reprojectionPx > 1, `30 km : ${show(at30)}`);
    assert.deepEqual(over(at30), Object.keys(BUDGET), 'toutes les grandeurs hors budget à 30 km');
    assert.ok(at100.rayPx > 2 * at30.rayPx && at100.reprojectionPx > 2 * at30.reprojectionPx, `100 km : ${show(at100)}`);
    // Erreur proportionnelle à la distance à l'origine : encore hors budget à 2 km (carte Campagne), en plus petit
    const at2 = measure(original, 2000);
    console.log(`origine, 2 km : ${show(at2)}`);
    assert.ok(at2.rayPx < at30.rayPx / 5 && at2.rayPx > BUDGET.rayPx, `2 km : ${show(at2)}`);
    // Les coordonnées de lecture seules (rayon exact) ne perdent que des millimètres : le défaut est dans le rayon
    assert.ok(at30.readsMapM < 0.01 && at30.readsNoiseTexel < 0.01, `lectures seules : ${show(at30)}`);
});

test('formulation relative à la caméra : dans le budget à l\'origine, à 30 km et à 100 km', () => {
    for (const distance of [0, 30000, 100000]) {
        const w = measure(relative, distance);
        console.log(`relative, ${distance / 1000} km : ${show(w)}`);
        assert.deepEqual(over(w), [], `${distance / 1000} km : ${show(w)}`);
    }
});

test('même lecture de la carte et du bruit qu\'avec la position absolue (double précision)', () => {
    // (caméra réduite à une période + point relatif = position absolue, à la répétition de la texture près)
    let seed = 12345;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let n = 0; n < 200; n++) {
        const C = [0, 1, 2].map((k) => (random() - 0.5) * (k === 1 ? 20000 : 240000)), q = [0, 1, 2].map(() => (random() - 0.5) * 36000);
        const P = C.map((c, k) => c + q[k]);
        const origin = mapOrigin(C[0], C[2], RADIUS), noise = noiseOrigins(...C, new Array(NOISE_READS.length * 3));
        assert.ok(origin.x >= 0 && origin.x < 1 && origin.y >= 0 && origin.y < 1);
        assert.ok(wrapped(origin.x + q[0] / (2 * RADIUS), (P[0] + RADIUS) / (2 * RADIUS)) < 1e-9);
        assert.ok(wrapped(origin.y + q[2] / (2 * RADIUS), (P[2] + RADIUS) / (2 * RADIUS)) < 1e-9);
        NOISE_READS.forEach((read, i) => {
            const m = NOISE_ROTATIONS[read.rotation];
            for (let k = 0; k < 3; k++) {
                const absolute = (m[k] * P[0] + m[3 + k] * P[1] * read.vertical + m[6 + k] * P[2]) / read.period + read.offset;
                const reduced = noise[i * 3 + k] + (m[k] * q[0] + m[3 + k] * q[1] * read.vertical + m[6 + k] * q[2]) / read.period;
                assert.ok(noise[i * 3 + k] >= 0 && noise[i * 3 + k] < 1);
                assert.ok(wrapped(absolute, reduced) < 1e-9, `${read.name} : ${absolute} / ${reduced}`);
            }
        });
    }
});

test('shaders : plus de position de la caméra ni de point du monde, uniformes relatifs remplis à chaque image', () => {
    const camera = new PerspectiveCamera(60, WIDTH / HEIGHT, NEAR, FAR);
    const pass = new VolumetricCloudsPass(camera);
    const march = pass.march.material, resolve = pass.resolve.material, composite = pass.composite.material;
    for (const material of [march, resolve, composite]) {
        assert.doesNotMatch(material.fragmentShader, /uCamera|cameraPosition/, 'position de la caméra en coordonnées du monde');
        assert.equal(material.uniforms.uCamera, undefined);
        assert.match(material.fragmentShader, /length\(w\.xyz \/ w\.w\)|normalize\(far\.xyz \/ far\.w\)/);
    }
    // Les formules refaites plus haut sont bien celles du shader
    const shader = march.fragmentShader;
    assert.match(shader, /vec3 dir = normalize\(far\.xyz \/ far\.w\);/);
    assert.match(shader, /vec3 q = dir \* t;/);
    assert.match(shader, /vec2 mapUv = uMapOrigin \+ q\.xz \/ \(2\.0 \* uMap\.x\);/);
    assert.match(shader, new RegExp(`uniform vec3 uNoiseOrigin\\[${NOISE_READS.length}\\];`));
    NOISE_READS.forEach((read, i) => {
        const v = read.vertical === 1 ? 'q' : `vec3\\(q\\.x, ${read.vertical === 0 ? '0\\.0' : `q\\.y \\* ${read.vertical.toFixed(1)}`}, q\\.z\\)`;
        assert.match(shader, new RegExp(`texture\\(tNoise, uNoiseOrigin\\[${i}\\] \\+ ROT${read.rotation + 1} \\* ${v} / ${read.period.toFixed(1)}\\)\\.r`), read.name);
    });
    assert.equal(shader.match(/texture\(tNoise/g).length, NOISE_READS.length, 'toute lecture du bruit passe par la table');
    assert.match(resolve.fragmentShader, /uPreviousViewProjection \* vec4\(dir \* t, 1\.0\)/);
    assert.match(resolve.fragmentShader, /vec2 puv = reproject\(dir, t, ok\);/);

    // Dessin à 100 km de l'origine (faux moteur de rendu) : aucune uniforme de la passe ne dépasse la portée des nuages
    const renderer = { autoClear: true, setRenderTarget() {}, render() {} };
    for (const quad of [pass.march, pass.resolve, pass.composite]) quad.render = () => {};
    pass.setMap({ size: 1, radius: RADIUS, data: new Uint8Array([255, 0, 0, 255]) }, 150, 1300);
    const frames = flight(100000);
    for (const frame of frames.slice(0, 2)) {
        camera.position.copy(frame.position);
        camera.lookAt(frame.position.x + 1, frame.position.y - 0.2, frame.position.z + 0.5);
        camera.updateMatrixWorld(true);
        pass.render(renderer, null, { samples: 0 });
    }
    const m = march.uniforms, r = resolve.uniforms;
    assert.equal(m.uAltitude.value, camera.position.y);
    assert.equal(r.uAltitude.value, camera.position.y);
    assert.deepEqual([m.uMapOrigin.value.x, m.uMapOrigin.value.y], Object.values(mapOrigin(camera.position.x, camera.position.z, RADIUS)));
    assert.deepEqual(Array.from(m.uNoiseOrigin.value), Array.from(noiseOrigins(camera.position.x, camera.position.y, camera.position.z)));
    // (translations des matrices : rayon nul pour l'inverse, déplacement d'une image pour la précédente)
    const translation = (matrix) => Math.hypot(matrix.elements[12], matrix.elements[13], matrix.elements[14]);
    assert.ok(Math.max(...m.uInverseViewProjection.value.elements.slice(0, 15).map(Math.abs)) < 10, 'inverse sans la position de la caméra');
    assert.ok(translation(r.uPreviousViewProjection.value) < 100, `matrice précédente : ${translation(r.uPreviousViewProjection.value)}`);
    assert.deepEqual(composite.uniforms.uInverseViewProjection.value.elements, m.uInverseViewProjection.value.elements);
    // Position non finie (physique en défaut) : tableau plat toujours fini, three.js l'envoie tel quel sans erreur
    assert.ok(Array.from(noiseOrigins(NaN, 0, Infinity)).every(Number.isFinite));
});
