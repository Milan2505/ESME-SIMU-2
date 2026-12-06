// Nuages volumiques, une seule accumulation temporelle (chantier « nuages zéro défaut », cause 1, 05/12/2026). Avant :
// la passe des nuages lisait la projection décalée par le lissage temporel (rayons et matrice de l'image précédente
// portaient deux décalages différents : historique relu à côté, image qui tremblait), puis le lissage temporel
// accumulait les nuages une seconde fois, reprojetés à la profondeur du décor derrière eux. Ici :
//  - Graphics.render donne à la passe des nuages la projection d'avant le décalage ; à caméra immobile, les matrices de
//    la marche sont les mêmes à chaque image et l'historique est relu exactement à sa place ;
//  - les nuages gardent leur historique quand le lissage temporel est actif ;
//  - leur composition laisse la transmittance dans l'alpha de l'image, et le lissage temporel ne mêle à son historique
//    que cette part du pixel (les transparents dessinés devant un nuage la remontent).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdditiveBlending, Matrix4, NormalBlending, OneFactor, PerspectiveCamera, SrcAlphaFactor, Vector3, Vector4, ZeroFactor } from 'three';
import { CLOUD_HISTORY, VolumetricCloudsPass, cameraRelativeMatrices } from '../js/VolumetricClouds.js';
import { TemporalAAPass, JITTER_COUNT, cloudsTaaPart, reprojectionMatrices } from '../js/TemporalAA.js';

const WIDTH = 1920, HEIGHT = 1080;

// Graphics.render sur un composeur réduit à la passe des nuages : vraie passe des nuages, vrai lissage temporel, rien
// n'est dessiné. Rend, image par image, ce que la passe des nuages a reçu
async function frames(count, move = () => {}) {
    const { Graphics } = await import('../js/Graphics.js');
    const camera = new PerspectiveCamera(60, WIDTH / HEIGHT, 0.1, 20000);
    camera.position.set(1830.4, 1412.6, -2211.9);
    camera.lookAt(new Vector3(4000, 900, -5200));
    camera.updateMatrixWorld();
    const clouds = new VolumetricCloudsPass(camera), taa = new TemporalAAPass(camera);
    taa.enabled = true;
    taa.setSize(WIDTH, HEIGHT);
    const renderer = { autoClear: true, setRenderTarget() {}, render() {} };
    const seen = [];
    const graphics = {
        camera, taa, lightingLevel: 'coupe',
        // (enabled : seulement la lumière, que Graphics.render règle avant le dessin ; la passe est dessinée par le composeur)
        clouds3d: Object.assign(clouds, { enabled: false }),
        composer: {
            readBuffer: {},
            render() {
                const drawn = camera.projectionMatrix.clone();
                clouds.render(renderer, null, { samples: 0 });
                const m = clouds.march.material.uniforms, r = clouds.resolve.material.uniforms;
                seen.push({
                    drawn, inverse: m.uInverseViewProjection.value.clone(), resolveInverse: r.uInverseViewProjection.value.clone(),
                    compositeInverse: clouds.composite.material.uniforms.uInverseViewProjection.value.clone(),
                    previous: r.uPreviousViewProjection.value.clone(), blend: r.uBlend.value,
                });
            },
        },
    };
    const clean = [];
    for (let i = 0; i < count; i++) {
        move(camera, i);
        camera.updateMatrixWorld();
        clean.push(camera.projectionMatrix.clone());
        Graphics.prototype.render.call(graphics);
        assert.deepEqual(camera.projectionMatrix.elements, clean[i].elements, 'projection de la caméra rendue après le dessin');
    }
    clouds.dispose();
    taa.dispose();
    return { camera, seen, clean };
}

// Déplacement (points de l'image entière) entre un pixel et l'endroit où son historique est relu, pour un nuage à
// `depth` m : inverse puis matrice de l'image précédente, comme RESOLVE_SHADER
function historyOffset(inverse, previous, ndc, depth) {
    const far = new Vector4(ndc[0], ndc[1], 1, 1).applyMatrix4(inverse);
    const dir = new Vector3(far.x, far.y, far.z).divideScalar(far.w).normalize();
    const p = new Vector4(dir.x * depth, dir.y * depth, dir.z * depth, 1).applyMatrix4(previous);
    return Math.hypot((p.x / p.w - ndc[0]) * WIDTH / 2, (p.y / p.w - ndc[1]) * HEIGHT / 2);
}

test('marche et reprojection des nuages : projection sans le décalage du lissage temporel', async () => {
    const { camera, seen, clean } = await frames(JITTER_COUNT + 2);
    const position = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    let jittered = 0, worstOld = 0;
    for (let i = 0; i < seen.length; i++) {
        const frame = seen[i];
        // (le lissage temporel a bien décalé la caméra pendant le dessin : le test n'aurait pas de sens sinon)
        if (frame.drawn.elements.some((v, k) => v !== clean[i].elements[k])) jittered++;
        const viewProjection = new Matrix4().multiplyMatrices(clean[i], camera.matrixWorldInverse);
        const expected = cameraRelativeMatrices(position, viewProjection, viewProjection, { inverse: new Matrix4(), previous: new Matrix4() });
        assert.deepEqual(frame.inverse.elements, expected.inverse.elements, `image ${i} : rayons de la marche sans décalage`);
        assert.deepEqual(frame.resolveInverse.elements, expected.inverse.elements, `image ${i} : rayons de la résolution`);
        assert.deepEqual(frame.compositeInverse.elements, expected.inverse.elements, `image ${i} : rayons de la composition`);
        if (i === 0) continue;
        assert.deepEqual(frame.previous.elements, expected.previous.elements, `image ${i} : matrice de l'image précédente sans décalage`);
        for (const ndc of [[0, 0], [-0.8, 0.6], [0.9, -0.7]]) for (const depth of [40, 600, 9000]) {
            assert.ok(historyOffset(frame.inverse, frame.previous, ndc, depth) < 1e-6, `image ${i} : historique relu à sa place, caméra immobile`);
            // Formulation d'avant : projections décalées de l'image et de la précédente
            const now = new Matrix4().multiplyMatrices(frame.drawn, camera.matrixWorldInverse);
            const before = new Matrix4().multiplyMatrices(seen[i - 1].drawn, camera.matrixWorldInverse);
            const old = cameraRelativeMatrices(position, now, before, { inverse: new Matrix4(), previous: new Matrix4() });
            worstOld = Math.max(worstOld, historyOffset(old.inverse, old.previous, ndc, depth));
        }
    }
    assert.equal(jittered, seen.length, 'caméra décalée à chaque image pendant le dessin');
    assert.ok(worstOld > 0.2, `avec la projection décalée, historique relu jusqu'à ${worstOld.toFixed(3)} point à côté`);
});

test('caméra en mouvement : matrice précédente des nuages = projection sans décalage de l\'image précédente', async () => {
    const { camera, seen, clean } = await frames(4, (cam, i) => { cam.position.x += 4.2 * i; cam.position.y += 0.4; });
    // (dernière image : la caméra du test est à sa dernière position ; la précédente se retrouve par son déplacement)
    const last = seen.length - 1, position = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const previousCamera = camera.clone();
    previousCamera.position.x -= 4.2 * last;
    previousCamera.position.y -= 0.4;
    previousCamera.updateMatrixWorld();
    const expected = cameraRelativeMatrices(position, new Matrix4().multiplyMatrices(clean[last], camera.matrixWorldInverse),
        new Matrix4().multiplyMatrices(clean[last - 1], previousCamera.matrixWorldInverse), { inverse: new Matrix4(), previous: new Matrix4() });
    for (let k = 0; k < 16; k++) {
        assert.ok(Math.abs(seen[last].previous.elements[k] - expected.previous.elements[k]) < 1e-9, `terme ${k} de la matrice précédente`);
        assert.ok(Math.abs(seen[last].inverse.elements[k] - expected.inverse.elements[k]) < 1e-9, `terme ${k} de l'inverse`);
    }
});

test('une seule accumulation : les nuages gardent leur historique avec le lissage temporel', async () => {
    const { seen } = await frames(3);
    assert.equal(seen[0].blend, 1, 'première image : pas encore d\'historique');
    assert.equal(seen[1].blend, CLOUD_HISTORY.blendStill, 'historique des nuages mélangé, lissage temporel actif');
    assert.equal(seen[2].blend, CLOUD_HISTORY.blendStill);
});

test('composition des nuages : transmittance laissée dans l\'alpha de l\'image, remontée par les transparents', () => {
    const pass = new VolumetricCloudsPass(new PerspectiveCamera(60, 16 / 9, 0.5, 20000));
    const material = pass.composite.material;
    // Couleur : nuages + scène × T ; alpha : T seule, quel que soit l'alpha laissé par la scène
    assert.deepEqual([material.blendSrc, material.blendDst], [OneFactor, SrcAlphaFactor]);
    assert.deepEqual([material.blendSrcAlpha, material.blendDstAlpha], [OneFactor, ZeroFactor]);
    assert.match(material.fragmentShader, /gl_FragColor = vec4\(clamp\(c\.rgb, 0\.0, 64\.0\), clamp\(c\.a, 0\.0, 1\.0\)\)/, 'alpha écrit : transmittance bornée');
    // Transparents dessinés ensuite (mélanges de three.js, WebGLState.setBlending) : l'alpha ne peut que remonter
    //   normal  : blendFuncSeparate(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, ONE, ONE_MINUS_SRC_ALPHA)
    //   additif : blendFunc(SRC_ALPHA, ONE)
    const after = { [NormalBlending]: (a, T) => a + T * (1 - a), [AdditiveBlending]: (a, T) => Math.min(1, a * a + T) };
    for (const T of [0, 0.3, 1]) for (const a of [0, 0.15, 1]) for (const blending of [NormalBlending, AdditiveBlending]) {
        assert.ok(after[blending](a, T) >= T, 'un transparent ne retire rien à la part lissée');
    }
    assert.equal(after[NormalBlending](1, 0), 1, 'transparent opaque devant un nuage : entièrement lissé');
    assert.equal(after[NormalBlending](0, 0.3), 0.3, 'rien devant le nuage : sa transmittance');
    pass.dispose();
});

test('lissage temporel : seule la part du pixel que les nuages laissent voir est accumulée et renforcée, sauf où sa reprojection vaut pour eux', () => {
    const taa = new TemporalAAPass(new PerspectiveCamera(60, 16 / 9, 0.5, 20000));
    const shader = taa.quad.material.fragmentShader;
    // Part lue dans l'alpha de l'image, seulement quand les nuages volumiques sont dessinés (uCloudsT, Graphics)
    assert.match(shader, /float seen = uCloudsT > 0\.0 \? clamp\(texture2D\(tColor, vUv\)\.a, 0\.0, 1\.0\) : 1\.0;/);
    // Mélange : image courante seule sous un nuage opaque (seen = 0), sauf là où la reprojection de la scène vaut pour
    // les nuages (cloudsAccumulated, copie de cloudsTaaPart) ; mélange habituel sans nuage (seen = 1)
    assert.match(shader, /result = mix\(history, current, mix\(1\.0, blend, max\(seen, cloudsAccumulated\(world, prev\)\)\)\);/);
    assert.match(shader, /float cloudsAccumulated\(vec3 world, vec2 prev\)/);
    assert.match(shader, /smoothstep\(0\.050, 0\.250, length\(\(before - prev\) \/ uTexel\)\)/, 'seuils CLOUDS_TAA');
    assert.doesNotMatch(shader, /result = mix\(history, current, blend\);/, 'pas de seconde accumulation des nuages partout');
    // Netteté : pas sur les nuages
    assert.match(shader, /current\.x = max\(current\.x \+ 0\.50 \* seen \* \(current\.x - m1\.x\), 0\.0\);/);
    assert.equal(taa.quad.material.uniforms.uCloudsT.value, 0, 'sans nuages volumiques : tout le pixel est lissé');
    assert.ok('tCloudsHit' in taa.quad.material.uniforms, 'distance des nuages lue dans leur historique');
    taa.dispose();
});

// Matrices de reprojection du lissage temporel (reprojectionMatrices) entre deux poses de la caméra, sans décalage
function poses(before, after) {
    const vp = (c) => new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    for (const c of [before, after]) c.updateMatrixWorld();
    const out = { inverse: new Matrix4(), now: new Matrix4(), previous: new Matrix4(), anchor: new Matrix4() };
    return reprojectionMatrices({ cameraPosition: after.position, jitteredViewProjection: vp(after), viewProjection: vp(after),
        previousViewProjection: vp(before), anchor: new Matrix4(), previousAnchor: new Matrix4() }, out);
}
// Point de la scène relatif à la caméra au pixel uv, à la distance d (m), et où il est relu dans l'image précédente
function scenePoint(m, uv, d) {
    const far = new Vector4(uv[0] * 2 - 1, uv[1] * 2 - 1, 1, 1).applyMatrix4(m.inverse);
    const dir = new Vector3(far.x, far.y, far.z).divideScalar(far.w).normalize().multiplyScalar(d);
    const now = new Vector4(dir.x, dir.y, dir.z, 1).applyMatrix4(m.now), before = new Vector4(dir.x, dir.y, dir.z, 1).applyMatrix4(m.previous);
    const prev = [before.x / before.w * 0.5 + 0.5 + uv[0] - (now.x / now.w * 0.5 + 0.5), before.y / before.w * 0.5 + 0.5 + uv[1] - (now.y / now.w * 0.5 + 0.5)];
    return { world: [dir.x, dir.y, dir.z], prev };
}

test('nuages accumulés aussi par le lissage temporel là où sa reprojection vaut pour eux (cause 1, reprise du 06/12/2026)', () => {
    const texel = [1 / WIDTH, 1 / HEIGHT];
    const camera = () => {
        const c = new PerspectiveCamera(60, WIDTH / HEIGHT, 0.5, 20000);
        c.position.set(1830.4, 1412.6, -2211.9);
        c.lookAt(new Vector3(4000, 900, -5200));
        return c;
    };
    const part = (before, after, sceneDistance, cloudDistance) => {
        const m = poses(before, after);
        let worst = 1, best = 0;
        for (const uv of [[0.5, 0.5], [0.15, 0.8], [0.9, 0.2]]) {
            const { world, prev } = scenePoint(m, uv, sceneDistance);
            const p = cloudsTaaPart(m, uv, texel, world, cloudDistance, prev);
            worst = Math.min(worst, p);
            best = Math.max(best, p);
        }
        return { worst, best };
    };
    const still = camera();
    // Caméra immobile (phase fixe du banc, avion au parking) : reprojection juste pour tout ; le bruit de la marche et le
    // crénelage des bords de la scène devant les nuages sont lissés une seconde fois, comme avant la cause 1
    assert.equal(part(still, camera(), 19000, 2000).worst, 1, 'caméra immobile : nuages accumulés en entier');
    // Rotation seule : le déplacement à l'écran ne dépend pas de la distance
    const turned = camera();
    turned.rotateY(0.01);
    assert.ok(part(still, turned, 19000, 2000).worst > 0.99, 'rotation seule : nuages accumulés');
    // Caméra qui avance de 4 m (F-15 à 240 m/s, 60 i/s) : nuages à 2 km devant le ciel, parallaxe différente : pas de seconde
    // accumulation (cause 1 : retard doublé, taches après l'arrêt)
    const moved = camera();
    moved.translateZ(-4);
    moved.translateX(1.5);
    assert.ok(part(still, moved, 19000, 2000).best < 0.01, 'caméra qui avance, nuages devant le ciel : rien d\'accumulé');
    // Même déplacement, nuages à la distance du relief derrière eux : même reprojection, accumulés
    assert.ok(part(still, moved, 2000, 2000).worst > 0.99, 'nuages à la distance de la scène : accumulés');
    // Pas de distance des nuages (aucun nuage proche) : rien de plus que leur transmittance
    assert.equal(cloudsTaaPart(poses(still, camera()), [0.5, 0.5], texel, [0, 0, -100], -1, [0.5, 0.5]), 0);
    // Modèle du bruit de la marche à caméra immobile, pixel sous un nuage presque opaque (T = 0,05) : écart type de la
    // sortie du lissage temporel (mélange 0,1) pour un bruit d'écart type 1 de l'image des nuages, part accumulée = T
    // (cause 1 telle quelle) contre part accumulée = 1 (reprise)
    const noise = (accumulated) => {
        let h = 0, s = 0, s2 = 0, seed = 7;
        const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
        for (let i = 0; i < 4000; i++) {
            const x = rand() * Math.sqrt(12);
            h = h + (x - h) * (1 + (0.1 - 1) * accumulated);
            if (i > 200) { s += h; s2 += h * h; }
        }
        const n = 4000 - 201;
        return Math.sqrt(s2 / n - (s / n) ** 2);
    };
    const before = noise(0.05), after = noise(Math.max(0.05, part(still, camera(), 19000, 2000).worst));
    assert.ok(after < before / 2.5, `bruit à caméra fixe ${before.toFixed(2)} -> ${after.toFixed(2)}`);
});
