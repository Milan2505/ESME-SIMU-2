// Historique des nuages volumiques (05/12/2026, cause 2 du chantier « nuages zéro défaut ») : reprojection à la
// profondeur des nuages vus (bords compris, jusqu'à la portée des nuages), rejet par la distance de la scène et par
// l'écart de vitesse, boîte moyenne ± k écart type en YCoCg, mélange selon le déplacement. Parties pures de
// VolumetricClouds.js et modèle d'une ligne de texels de la passe de résolution (même calcul que RESOLVE_SHADER, dont le
// texte est vérifié ici) : halo sombre autour de l'avion fixe à l'écran pendant que le nuage défile ; liseré clair de 2 à
// 3 points autour de lui (historique relu sur l'avion, filtre de la composition qui prenait un texel de l'avion).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import {
    CLOUD_HISTORY, VolumetricCloudsPass, boxScale, boxSigma, clipToBox, cloudHistoryBlend, fromYCoCg, reprojectionDistance,
    spatialWeight, toYCoCg, velocityAgreement,
} from '../js/VolumetricClouds.js';

test('reprojection : nuage le plus proche du voisinage, plan moyen sinon, jamais derrière la scène, jusqu\'à 18 km', () => {
    // Bord d'un nuage : le texel sans nuage suit le nuage voisin
    assert.equal(reprojectionDistance([-1, -1, 2400, -1, 3100], 900, 60), 2400);
    assert.equal(reprojectionDistance([-1, -1, -1], 900, 60), 900);
    assert.equal(reprojectionDistance([-1], -50, 60), 4000);   // (plan moyen derrière la caméra)
    // Nuages lointains : plus de plafond à 9 km (dessinés jusqu'à 18 km)
    assert.equal(reprojectionDistance([14000], 900, 60), 14000);
    assert.equal(reprojectionDistance([25000], 900, 60), 18000);
    // Avion à 15 m devant le plan moyen : reprojeté à l'avion
    assert.equal(reprojectionDistance([-1], 900, 0.015), 15);
});

test('rejet : autre mouvement à l\'écran ; jamais selon la distance de la scène', () => {
    assert.equal(velocityAgreement(0.2), 1);
    assert.equal(velocityAgreement(5), 0);
    const between = (CLOUD_HISTORY.velocity[0] + CLOUD_HISTORY.velocity[1]) / 2;
    assert.ok(velocityAgreement(between) > 0 && velocityAgreement(between) < 1);
    // (06/12/2026) Plus de rejet par la distance de la scène : rejeté le long d'une crête vue à travers le nuage,
    // l'historique laissait des traits fins figés (lignesFixes du banc 0,14 à 0,21 %, 0 sur la référence d40d305) ;
    // restreint aux surfaces proches (avion), il laissait une bande de 3,5 points autour de l'avion (lot halo, carte
    // graphique RTX : halo 3,51 et 3,81 points ; sans aucun rejet par la scène : 0 et 0). Le point de nuage qui sort de
    // derrière l'avion est ramené par la boîte du voisinage (modèle halo plus bas).
    assert.ok(!('scene' in CLOUD_HISTORY) && !('sceneNear' in CLOUD_HISTORY));
    const pass = new VolumetricCloudsPass(new PerspectiveCamera());
    const resolve = pass.resolve.material.fragmentShader;
    assert.doesNotMatch(resolve, /sceneGap|agreement\(/, 'aucune distance de la scène comparée à l\'historique');
    assert.doesNotMatch(resolve, /texture2D\(tHistoryHit/, 'distance de l\'historique lue au texel le plus proche seulement');
    pass.dispose();
});

test('boîte : écart type plancher, la chrominance presque nulle d\'un nuage gris ne ramène pas l\'historique sur la moyenne', () => {
    // Même formule que le shader (e = max(sigma, ...))
    const mean = [0.7, 0, 0, 0.3];
    assert.deepEqual(boxSigma(mean, [0.1, 0, 0, 0.1]).map((v) => +v.toFixed(6)), [0.1, 0.0351, 0.0351, 0.1]);
    assert.deepEqual(boxSigma(mean, [0, 0, 0, 0]).map((v) => +v.toFixed(6)), [0.0351, 0.0351, 0.0351, 0.02]);
    // Nuage uniforme (gris : chrominance égale sur les 9 texels, écart type nul) : l'historique qui ne s'en écarte que
    // d'un millième (reste du bruit de la marche, demi-flottants) sortait de la boîte de plus de 100 écarts types. Sans
    // plancher, il était ramené sur la moyenne du voisinage et le mélange accéléré à chaque image (bruit de la marche
    // moins moyenné ; lot cause-2 du banc, piqué du F-15 cause02-004 : scintillement en mouvement P99 1,05 -> 0,68 avec le
    // plancher, cible b882a1d 0,49) ; avec, il est gardé tel quel, au mélange lent.
    const flat = [0.7, 0, 0, 0.3], none = [0, 0, 0, 0], history = [0.701, 0.001, -0.001, 0.301];
    const gapOf = (e) => Math.max(...history.map((v, i) => Math.abs(v - flat[i]) / e[i]));
    const without = gapOf(none.map(() => 1e-5)), withFloor = gapOf(boxSigma(flat, none));
    assert.ok(without > 100 && cloudHistoryBlend(0, without) === CLOUD_HISTORY.blendMoving, `sans plancher : écart ${without.toFixed(0)}`);
    assert.ok(withFloor < boxScale(0) && cloudHistoryBlend(0, withFloor) === CLOUD_HISTORY.blendStill, `avec : écart ${withFloor.toFixed(2)}`);
    assert.deepEqual(clipToBox(history, flat, none), history, 'avec plancher : historique gardé');
    const pass = new VolumetricCloudsPass(new PerspectiveCamera());
    const n = (v) => v.toFixed(4).replace('.', '\\.');
    assert.match(pass.resolve.material.fragmentShader,
        new RegExp(`e = max\\(sigma, vec4\\(vec3\\(${n(CLOUD_HISTORY.sigmaFloor[0])} \\* max\\(m1\\.x, 0\\.0\\) \\+ 1e-4\\), ${n(CLOUD_HISTORY.sigmaFloor[1])}\\)\\);`));
    pass.dispose();
});

test('boîte moyenne ± k écart type en YCoCg : historique ramené vers la moyenne, pas au coin', () => {
    const rgb = [0.8, 0.6, 0.4];
    assert.deepEqual(fromYCoCg(toYCoCg(rgb)).map((v) => +v.toFixed(12)), rgb);
    const mean = [...toYCoCg([0.6, 0.6, 0.6]), 0.2], sigma = [0.05, 0.01, 0.01, 0.03];
    // Coin « sombre et transparent » (historique calculé sur l'avion) : une boîte par composante (min / max) le garde
    // à son coin ; ramené vers la moyenne, il reste sur la droite qui la joint
    const dark = [...toYCoCg([0.05, 0.05, 0.05]), 0.95];
    const clipped = clipToBox(dark, mean, sigma, boxScale(3));
    const ratio = clipped.map((v, i) => (v - mean[i]) / (dark[i] - mean[i])).filter(Number.isFinite);
    assert.ok(Math.max(...ratio) - Math.min(...ratio) < 1e-9, 'vers la moyenne');
    assert.ok(clipped.every((v, i) => Math.abs(v - mean[i]) <= boxScale(3) * sigma[i] + 1e-9), 'dans la boîte');
    const inside = [...mean];
    inside[0] += 0.5 * sigma[0];
    assert.deepEqual(clipToBox(inside, mean, sigma), inside, 'dans la boîte : inchangé');
});

test('mélange selon le déplacement : lent à l\'arrêt, rapide en mouvement', () => {
    assert.equal(cloudHistoryBlend(0), CLOUD_HISTORY.blendStill);
    assert.ok(CLOUD_HISTORY.blendStill < 0.1, 'à l\'arrêt : plus d\'images moyennées qu\'avant (1/10)');
    assert.equal(cloudHistoryBlend(100), CLOUD_HISTORY.blendMoving);
    assert.ok(cloudHistoryBlend(1) > cloudHistoryBlend(0) && cloudHistoryBlend(3) > cloudHistoryBlend(1));
    // Historique loin de la moyenne du voisinage (flou et retard du mouvement, juste après l'arrêt) : effacé plus vite
    assert.equal(cloudHistoryBlend(0, 0.5), CLOUD_HISTORY.blendStill, 'bruit de la marche : historique long');
    assert.equal(cloudHistoryBlend(0, 5), CLOUD_HISTORY.blendMoving);
    // Boîte large image stable (seul le bruit sépare l'historique du voisinage), serrée quand l'image bouge
    assert.equal(boxScale(0), CLOUD_HISTORY.box[0]);
    assert.equal(boxScale(10), CLOUD_HISTORY.box[1]);
    assert.ok(CLOUD_HISTORY.box[0] > CLOUD_HISTORY.box[1]);
});

// Modèle de la passe de résolution sur une grille de texels : avion fixe à l'écran (rectangle de 10 × 6 texels), nuage
// qui défile d'un texel par image vers la droite derrière lui. Marche : sur l'avion, presque pas de nuage (lumière
// 0,02, transparent) à 15 m ; ailleurs, nuage clair à 1 200 m, bruit de la marche ±0,15 par composante. `old` : passe
// d'avant (boîte min / max par composante, pas de rejet, 1/10) ; sinon : passe d'aujourd'hui, avec les fonctions pures
// ci-dessus. Rend l'écart de lumière (Y) et de transmittance de la bande de 4 texels à droite de l'avion (d'où sort le
// nuage) au nuage loin de lui, moyennés sur les 10 dernières images.
function simulateGrid({ old }) {
    const W = 50, H = 16, PLANE = { x0: 15, x1: 25, y0: 5, y1: 11 }, frames = 40;
    let random = 12345;
    const noise = () => { random = (random * 1664525 + 1013904223) >>> 0; return random / 4294967296 - 0.5; };
    const onPlane = (x, y) => x >= PLANE.x0 && x < PLANE.x1 && y >= PLANE.y0 && y < PLANE.y1;
    const at = (grid, x, y) => grid[y * W + x];
    let history = null;
    let edge = 0, far = 0, alpha = 0;   // (alpha : écart de transmittance, bande - loin)
    for (let f = 0; f < frames; f++) {
        const march = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (onPlane(x, y)) march.push({ c: [0.02, 0.02, 0.02, 0.97], hit: 12, scene: 0.015 });
            else march.push({ c: [0.7 + noise() * 0.3, 0.7 + noise() * 0.3, 0.72 + noise() * 0.3, 0.15 + noise() * 0.1], hit: 1200, scene: 60 });
        }
        const out = [];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const self = at(march, x, y), hood = [];
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const s = march[Math.min(Math.max(y + dy, 0), H - 1) * W + Math.min(Math.max(x + dx, 0), W - 1)];
                if (Math.abs(s.scene - self.scene) <= 0.1 * Math.max(Math.min(s.scene, self.scene), 0.05)) hood.push(s);
            }
            // (défilement d'un texel par image : l'historique de x était en x - 1)
            const previous = history && x > 0 ? at(history, x - 1, y) : null;
            if (old) {
                const lo = [0, 1, 2, 3].map((k) => Math.min(...hood.map((s) => s.c[k])));
                const hi = [0, 1, 2, 3].map((k) => Math.max(...hood.map((s) => s.c[k])));
                const mean = [0, 1, 2, 3].map((k) => hood.reduce((sum, s) => sum + s.c[k], 0) / hood.length);
                const cur = self.c.map((v, k) => v + (mean[k] - v) * 0.25);
                out.push(previous ? previous.map((v, k) => Math.min(Math.max(v, lo[k]), hi[k])).map((v, k) => v + (cur[k] - v) * 0.1) : cur);
                continue;
            }
            const box = hood.map((s) => [...toYCoCg(s.c), s.c[3]]);
            const mean = [0, 1, 2, 3].map((k) => box.reduce((sum, b) => sum + b[k], 0) / box.length);
            const sigma = [0, 1, 2, 3].map((k) => Math.sqrt(Math.max(box.reduce((sum, b) => sum + b[k] * b[k], 0) / box.length - mean[k] * mean[k], 0)));
            const t = reprojectionDistance(hood.map((s) => s.hit), 900, self.scene);
            let keep = 0, blend = 1, kept = null;
            if (previous) {
                // (pas de rejet par la distance de la scène ; écart de vitesse : historique relu à sa propre profondeur ;
                // même profondeur ici, même mouvement)
                keep = previous.t > 0 ? velocityAgreement(Math.abs(previous.t - t) < 1 ? 0 : 3) : 1;
                kept = clipToBox(previous.box, mean, sigma);
                blend = cloudHistoryBlend(1);
            }
            const cur = [...toYCoCg(self.c), self.c[3]].map((v, k) => v + (mean[k] - v) * spatialWeight(blend, keep));
            out.push({ box: kept ? kept.map((v, k) => v + (cur[k] - v) * (1 - (1 - blend) * keep)) : cur, scene: self.scene, t });
        }
        history = out;
        if (f >= frames - 10) {
            const light = (v) => (old ? toYCoCg(v)[0] : v.box[0]), transmittance = (v) => (old ? v[3] : v.box[3]);
            let band = 0, bandT = 0, n = 0;
            for (let y = PLANE.y0; y < PLANE.y1; y++) for (let x = PLANE.x1; x < PLANE.x1 + 4; x++) {
                band += light(at(out, x, y));
                n++;
                bandT += transmittance(at(out, x, y));
            }
            edge += band / n / 10;
            let sum = 0, sumT = 0;
            for (let y = 0; y < H; y++) { sum += light(at(out, 40, y)); sumT += transmittance(at(out, 40, y)); }
            far += sum / H / 10;
            alpha += (bandT / n - sumT / H) / 10;
        }
    }
    return { darkest: edge - far, alpha };
}

test('halo : le nuage qui sort de derrière l\'avion ne reprend pas l\'historique calculé sur l\'avion', () => {
    const before = simulateGrid({ old: true }), now = simulateGrid({ old: false });
    assert.ok(before.darkest < -0.05, `modèle de la passe d'avant : liseré sombre (${before.darkest.toFixed(3)})`);
    assert.ok(Math.abs(now.darkest) < 0.02, `passe d'aujourd'hui : pas de liseré (${now.darkest.toFixed(3)})`);
    assert.ok(before.alpha > 0.015, `modèle de la passe d'avant : bord plus transparent (${before.alpha.toFixed(3)})`);
    assert.ok(Math.abs(now.alpha) < 0.01, `passe d'aujourd'hui : même transmittance (${now.alpha.toFixed(3)})`);
});

test('shader de la résolution : copie des parties pures', () => {
    const pass = new VolumetricCloudsPass(new PerspectiveCamera());
    const shader = pass.resolve.material.fragmentShader;
    const n = (v) => v.toFixed(4).replace('.', '\\.');
    assert.doesNotMatch(shader, /9000/, 'plus de plafond à 9 km');
    assert.match(shader, /t = min\(t, 18000\.0\);/);
    assert.match(shader, /if \(h\.r > 0\.0\) near = min\(near, h\.r\);/, 'profondeur la plus proche du voisinage');
    assert.match(shader, /if \(dist < 60\.0\) t = min\(t, dist \* 1000\.0\);/);
    assert.match(shader, new RegExp(`smoothstep\\(${n(CLOUD_HISTORY.scene[0])}, ${n(CLOUD_HISTORY.scene[1])}, sceneGap\\(a, b\\)\\)`));
    assert.match(shader, new RegExp(`smoothstep\\(${n(CLOUD_HISTORY.velocity[0])}, ${n(CLOUD_HISTORY.velocity[1])}, dv\\)`));
    assert.match(shader, new RegExp(`float k = mix\\(${n(CLOUD_HISTORY.box[0])}, ${n(CLOUD_HISTORY.box[1])}, smoothstep\\(0\\.0, ${n(CLOUD_HISTORY.boxMotion)}, motion\\)\\);`));
    assert.match(shader, new RegExp(`smoothstep\\(${n(CLOUD_HISTORY.blendFar[0])}, ${n(CLOUD_HISTORY.blendFar[1])}, gap\\)`));
    assert.match(shader, /vec4 h = readHistory\(puv, dist, agree\);/, 'historique en Catmull-Rom sur la même surface');
    assert.match(shader, new RegExp(`clamp\\(uBlend \\+ motion \\* ${n(CLOUD_HISTORY.blendPerTexel)}, uBlend, ${n(CLOUD_HISTORY.blendMoving)}\\)`));
    assert.match(shader, /toYCoCg/);
    assert.doesNotMatch(shader, /lo = min\(lo, s\)/, 'plus de boîte min / max');
    // Seconde cible de l'historique : distance de reprojection et de la scène, deux demi-flottants
    for (const target of pass.targets) {
        assert.equal(target.textures.length, 2);
        assert.equal(target.textures[1].format, 1030 /* RGFormat */);
    }
    pass.dispose();
});


test('moyenne du voisinage : plus l\'historique est court, plus elle pèse', () => {
    assert.equal(spatialWeight(CLOUD_HISTORY.blendStill, 1), CLOUD_HISTORY.spatial[0], 'image stable : bruit lissé par l\'historique');
    assert.equal(spatialWeight(CLOUD_HISTORY.blendMoving, 1), CLOUD_HISTORY.spatial[1]);
    assert.equal(spatialWeight(CLOUD_HISTORY.blendStill, 0), CLOUD_HISTORY.spatial[1], 'historique rejeté : moyenne pleine');
    const mid = spatialWeight((CLOUD_HISTORY.blendStill + CLOUD_HISTORY.blendMoving) / 2, 1);
    assert.ok(mid > CLOUD_HISTORY.spatial[0] && mid < CLOUD_HISTORY.spatial[1]);
});

// Lecture de l'historique au bord de l'avion (lot halo du banc : liseré clair de 2 à 3 points tout autour de l'avion,
// +3 à +4 niveaux, nuages à demi-résolution seulement). Ligne de texels : avion fixe à l'écran (texels 15 à 24, presque
// transparent, lumière 0,02, à 15 m), nuage (lumière 0,7 ± bruit de la marche, 60 km : ciel derrière) qui défile de
// 0,4 texel par image vers la droite. Même calcul que RESOLVE_SHADER sur une ligne : Catmull-Rom (poids w0 à w3 du
// shader) ou, si son empreinte touche une autre surface, bilinéaire limité aux texels à la distance du texel (`aware`).
// Rend l'écart de lumière des 3 texels de nuage à droite de l'avion au nuage loin de lui, moyenné sur 1 300 images (écart
// d'un à deux centièmes, environ 4 niveaux sur 255 : sous le bruit d'une image, d'où la longue moyenne).
function simulateRow({ aware }) {
    const W = 48, PLANE = [15, 25], shift = 0.4, frames = 1500;
    let random = 777;
    const noise = () => { random = (random * 1664525 + 1013904223) >>> 0; return random / 4294967296 - 0.5; };
    const onPlane = (x) => x >= PLANE[0] && x < PLANE[1];
    const scene = (x) => (onPlane(x) ? 0.015 : 60);
    const clampX = (x) => Math.min(Math.max(x, 0), W - 1);
    const gap = (a, b) => Math.abs(a - b) / Math.max(Math.min(a, b), 0.05);
    let history = null, edge = 0, far = 0;
    for (let f = 0; f < frames; f++) {
        const march = Array.from({ length: W }, (_, x) => (onPlane(x) ? 0.02 : 0.7 + noise() * 0.2));
        const out = [];
        for (let x = 0; x < W; x++) {
            const hood = [-1, 0, 1].map((d) => clampX(x + d)).filter((k) => gap(scene(k), scene(x)) <= 0.1);
            const mean = hood.reduce((s, k) => s + march[k], 0) / hood.length;
            const sigma = Math.sqrt(Math.max(hood.reduce((s, k) => s + march[k] ** 2, 0) / hood.length - mean * mean, 0));
            if (!history) { out.push(march[x]); continue; }
            // (point de l'image précédente, en texels : l'avion suit la caméra, le nuage défile)
            const p = onPlane(x) ? x + 0.5 : x + 0.5 - shift;
            const c1 = Math.floor(p - 0.5) + 0.5, t = p - c1, at = (k) => history[clampX(Math.floor(c1) + k)];
            const w = [t * (-0.5 + t * (1 - 0.5 * t)), 1 + t * t * (-2.5 + 1.5 * t), t * (0.5 + t * (2 - 1.5 * t)), t * t * (-0.5 + 0.5 * t)];
            let h = (at(-1) * w[0] + at(0) * w[1] + at(1) * w[2] + at(2) * w[3]) / (w[0] + w[1] + w[2] + w[3]), keep = 1;
            if (aware) {
                // (distances aux points de lecture du shader : texel c1 - 1, entre c1 et c1 + 1, c1 + 2)
                const s0 = scene(clampX(Math.floor(c1) - 1)), s3 = scene(clampX(Math.floor(c1) + 2));
                const f12 = w[2] / (w[1] + w[2]), s12 = scene(clampX(Math.floor(c1))) * (1 - f12) + scene(clampX(Math.floor(c1) + 1)) * f12;
                if (Math.max(gap(s0, scene(x)), gap(s12, scene(x)), gap(s3, scene(x))) >= CLOUD_HISTORY.scene[0]) {
                    const b = Math.floor(p - 0.5), fr = p - 0.5 - b;
                    const wk = [b, b + 1].map((k, i) => (i ? fr : 1 - fr) * sceneAgreement(scene(clampX(k)), scene(x)));
                    keep = wk[0] + wk[1];
                    h = (history[clampX(b)] * wk[0] + history[clampX(b + 1)] * wk[1]) / Math.max(keep, 1e-4);
                }
            } else {
                // (passe d'avant : accord lu en bilinéaire au point relu)
                const b = Math.floor(p - 0.5), fr = p - 0.5 - b;
                keep = sceneAgreement(scene(clampX(b)) * (1 - fr) + scene(clampX(b + 1)) * fr, scene(x));
            }
            const motion = onPlane(x) ? 0 : shift, k = boxScale(motion), blend = cloudHistoryBlend(motion);
            const d = h - mean, e = Math.max(sigma, 1e-5);
            if (Math.abs(d / e) > k) h = mean + d * (k / Math.abs(d / e));
            const cur = march[x] + (mean - march[x]) * spatialWeight(blend, keep);
            out.push(h + (cur - h) * (1 - (1 - blend) * keep));
        }
        history = out;
        if (f >= 200) {
            edge += (out[PLANE[1]] + out[PLANE[1] + 1] + out[PLANE[1] + 2]) / 3 / (frames - 200);
            far += (out[38] + out[39] + out[40]) / 3 / (frames - 200);
        }
    }
    return edge - far;
}

test('liseré clair : l\'historique d\'un point de nuage voisin de l\'avion n\'est pas relu sur l\'avion', () => {
    const before = simulateRow({ aware: false }), now = simulateRow({ aware: true });
    assert.ok(before > 0.01, `Catmull-Rom sur toute l'empreinte : nuage plus clair au bord (${before.toFixed(4)})`);
    assert.ok(Math.abs(now) < 0.004, `empreinte sur la même surface : pas de liseré (${now.toFixed(4)})`);
});

// Composition (COMPOSITE_SHADER, même calcul) sur une grille de texels à demi-résolution : distance de la scène 0,015 km
// (avion : nuages de devant lui seulement, presque transparents, 0,97) ou 60 (nuage : 0,15). Pixel en coordonnées de
// texel. `mark` : marque posée par la résolution sur chaque texel dont le voisinage 3 × 3 touche une autre surface
// (écart de distance de plus de 10 %, comme son voisinage), lue sur les quatre texels voisins : elle couvre l'empreinte
// du filtre en tente (sinon les quatre texels voisins seulement, comme avant le 05/12/2026) ; `wide` : couronne de 4 × 4
// texels quand aucun des quatre n'est à la distance du pixel.
function compose(texels, x, y, d0, { mark, wide }) {
    const agree = (d) => Math.exp(-Math.abs(d - d0) / Math.max(d0, Math.max(d, 0.05)) * 30);
    const relOf = (d) => Math.abs(d - d0) / Math.max(d0, Math.max(d, 0.05));
    const at = (i, j) => texels[Math.min(Math.max(j, 0), texels.length - 1)][Math.min(Math.max(i, 0), texels[0].length - 1)];
    const bilinear = (u, v, key) => {
        const bu = Math.floor(u - 0.5), bv = Math.floor(v - 0.5), fu = u - 0.5 - bu, fv = v - 0.5 - bv;
        return at(bu, bv)[key] * (1 - fu) * (1 - fv) + at(bu + 1, bv)[key] * fu * (1 - fv) + at(bu, bv + 1)[key] * (1 - fu) * fv + at(bu + 1, bv + 1)[key] * fu * fv;
    };
    const taps = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]].map(([u, v]) => [x + u, y + v]);
    const cell = [x - 0.5, y - 0.5], base = cell.map(Math.floor), fr = [cell[0] - base[0], cell[1] - base[1]];
    const four = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => ({ t: at(base[0] + i, base[1] + j), wb: (i ? fr[0] : 1 - fr[0]) * (j ? fr[1] : 1 - fr[1]) }));
    const marked = (i, j) => {
        const d = at(i, j).d;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const e = at(i + a, j + b).d;
            if (Math.abs(e - d) > 0.1 * Math.max(Math.min(e, d), 0.05)) return true;
        }
        return false;
    };
    const edge = four.some((q) => relOf(q.t.d) > 0.1)
        || (mark && [[0, 0], [1, 0], [0, 1], [1, 1]].some(([i, j]) => marked(base[0] + i, base[1] + j)));
    if (!edge) return taps.reduce((s, [u, v]) => s + bilinear(u, v, 'c') / 4, 0);
    let c = four.reduce((s, q) => s + q.t.c * (q.wb * agree(q.t.d) + 1e-6), 0) / four.reduce((s, q) => s + q.wb * agree(q.t.d) + 1e-6, 0);
    if (wide && four.reduce((s, q) => s + q.wb * agree(q.t.d), 0) < 0.05) {
        let sum = 0, total = 0;
        for (let j = -1; j <= 2; j++) for (let i = -1; i <= 2; i++) {
            const t = at(base[0] + i, base[1] + j), off = [base[0] + i - cell[0], base[1] + j - cell[1]];
            const wk = agree(t.d) * Math.exp(-(off[0] ** 2 + off[1] ** 2));
            sum += t.c * wk;
            total += wk;
        }
        if (total > 1e-4) c = sum / total;
    }
    return c;
}
const PLANE = { c: 0.97, d: 0.015 }, CLOUD = { c: 0.15, d: 60 };

test('composition : pixel de ciel près de l\'avion, aucun texel de l\'avion dans son filtre', () => {
    // Bord droit : texels 0 à 2 sur l'avion, nuage au-delà ; pixel de ciel à 2 points du bord (3,6 texels : ses quatre
    // texels voisins, 3 et 4, sur le nuage ; la tente lit jusqu'au texel 2)
    const straight = Array.from({ length: 8 }, () => Array.from({ length: 8 }, (_, i) => (i <= 2 ? PLANE : CLOUD)));
    const before = compose(straight, 3.6, 4, 60, { mark: false, wide: false }), now = compose(straight, 3.6, 4, 60, { mark: true, wide: true });
    assert.ok(before > 0.25, `quatre texels comparés : la tente prend l'avion (${before.toFixed(3)})`);
    assert.ok(Math.abs(now - CLOUD.c) < 1e-6, `voisin marqué : nuage seul (${now.toFixed(3)})`);
    // Relief vu en rasant (distance qui change de 4 % par texel, ~2 % par point) : pas de marque, filtre en tente
    const ramp = Array.from({ length: 8 }, () => Array.from({ length: 8 }, (_, i) => ({ c: 0.15 + 0.01 * i, d: 2 * 1.04 ** i })));
    const d0 = 2 * 1.04 ** 3.1;
    assert.equal(compose(ramp, 3.6, 4, d0, { mark: true, wide: true }), compose(ramp, 3.6, 4, d0, { mark: false, wide: false }));
    // Loin du bord : filtre en tente, comme avant
    assert.equal(compose(straight, 6, 4, 60, { mark: true, wide: true }), compose(straight, 6, 4, 60, { mark: false, wide: false }));
    // Trou de la silhouette plus fin qu'un texel (mât, hauban, entre l'aile et la dérive) : texels 2 et 3 sur l'avion,
    // pixel de ciel au milieu, ses quatre texels voisins sur l'avion : nuages pris dans la couronne
    const thin = Array.from({ length: 6 }, () => Array.from({ length: 6 }, (_, i) => (i === 2 || i === 3 ? PLANE : CLOUD)));
    const fourOnly = compose(thin, 3, 3, 60, { mark: true, wide: false }), wide = compose(thin, 3, 3, 60, { mark: true, wide: true });
    assert.ok(fourOnly > 0.9, `quatre texels seulement : nuages de devant l'avion sur le ciel (${fourOnly.toFixed(3)})`);
    assert.ok(Math.abs(wide - CLOUD.c) < 0.01, `couronne : nuage autour (${wide.toFixed(3)})`);
});

test('shaders : historique relu selon la distance de la scène, composition sur l\'empreinte de la tente', () => {
    const pass = new VolumetricCloudsPass(new PerspectiveCamera());
    const resolve = pass.resolve.material.fragmentShader, composite = pass.composite.material.fragmentShader;
    assert.match(resolve, /vec4 readHistory\(vec2 uv, float dist, out float agree\)/);
    assert.match(resolve, new RegExp(`if \\(worst < ${CLOUD_HISTORY.scene[0].toFixed(4).replace('.', '\\.')}\\) \\{`));
    assert.match(resolve, /float wk = wo\.x \* wo\.y \* agreement\(texture2D\(tHistoryHit, uvk\)\.g, dist\);/);
    assert.match(resolve, /keep = agree;/);
    assert.match(composite, /vec4 relTent = abs\(tent - d0\) \/ max\(vec4\(d0\), max\(tent, vec4\(0\.05\)\)\);/);
    assert.match(composite, /\|\| max\(max\(relTent\.x, relTent\.y\), max\(relTent\.z, relTent\.w\)\) > 0\.03\)\) \{/);
    assert.match(composite, /if \(dot\(wb, a\) < 0\.05\) \{/);
    assert.match(composite, /for \(int y = -1; y <= 2; y\+\+\) for \(int x = -1; x <= 2; x\+\+\) \{/);
    pass.dispose();
});
