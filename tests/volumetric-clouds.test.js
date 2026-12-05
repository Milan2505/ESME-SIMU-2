// Nuages volumiques (VolumetricClouds.js), fondu des nuages lointains (02/12/2026) : vus d'en haut, les nuages de 14 à
// 18 km devenaient des taches bleu clair semi-transparentes sur le fond gris (couleur du ciel à l'horizon, et table du
// ciel lue sans son décodage), en bande horizontale qui clignotait à grande vitesse (F-15). Vérifié sur le shader de la
// marche : table du ciel toujours lue par atmoSkyTexel, fondu de bout de portée vers le fond réel (sol lointain sous
// l'horizon, vu d'en haut), calculé avec l'altitude de la vraie caméra (uAltitude : la passe plein écran a une caméra
// orthographique ; depuis le 05/12/2026, plus de position de la caméra dans le shader, voir volumetric-precision.test.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { VolumetricCloudsPass } from '../js/VolumetricClouds.js';

test('nuages lointains : fondus dans le fond réel, table du ciel décodée', () => {
    const pass = new VolumetricCloudsPass(new PerspectiveCamera(60, 16 / 9, 0.5, 20000));
    const shader = pass.march.material.fragmentShader;
    // (une seule lecture directe : celle d'atmoSkyTexel lui-même, ATMO_GLSL)
    assert.equal(shader.match(/texture2D\(uAtmoSky/g).length, 1, 'table du ciel lue sans décodage');
    assert.match(shader, /atmoSkyTexel\(skyUVc\(dir, uAtmoSun\)\)/, 'fond sous l\'horizon : vraie direction');
    assert.match(shader, /groundPart = smoothstep\(dip - 0\.005, dip - 0\.06, dir\.y\) \* smoothstep\(300\.0, 1500\.0, uAltitude\)/);
    assert.match(shader, /light = mix\(light, \(1\.0 - T\) \* backC, edge\)/);
    pass.dispose?.();
});

// Résolution de la marche (02/12/2026, nuages pixelisés sur iPhone en Ultra, puis sautes à grande vitesse) : avec le
// lissage temporel, moitié de l'image ; sans (iPhone, iPad), un point par pixel CSS quelle que soit la résolution du
// moment : un cran de la résolution automatique ne change ni la taille ni le coût des nuages (cibles et historique gardés)
test('nuages : un point par pixel CSS sans lissage temporel, stable quand la résolution automatique change', async () => {
    const { Graphics } = await import('../js/Graphics.js');
    const pass = new VolumetricCloudsPass(new PerspectiveCamera(60, 16 / 9, 0.5, 20000));
    const css = [844, 390];
    const graphics = (taa, ratio) => ({ taa: { enabled: taa }, renderer: { getPixelRatio: () => ratio }, clouds3d: pass });
    // Avec TAA (PC) : demi-résolution de l'image calculée
    Graphics.prototype._updateCloudResolution.call(graphics(true, 1.5));
    pass.setSize(css[0] * 1.5, css[1] * 1.5);
    assert.deepEqual([pass.current.width, pass.current.height], [633, 293]);
    // Sans TAA (iPhone) : résolution automatique de 1,6 à 1 par crans de 0,1 (comme Graphics.setPixelRatio : part d'abord,
    // puis taille donnée par le composeur) ; toujours 844 × 390, cibles jamais refaites, historique gardé
    let ratio = 1.6;
    Graphics.prototype._updateCloudResolution.call(graphics(false, ratio));
    pass.setSize(Math.floor(css[0] * ratio), Math.floor(css[1] * ratio));
    const target = pass.current;
    assert.ok(Math.abs(target.width - 844) <= 1 && Math.abs(target.height - 390) <= 1, `${target.width} × ${target.height}`);
    const size = [target.width, target.height];
    pass._historyValid = true;
    for (ratio = 1.5; ratio >= 0.999; ratio -= 0.1) {
        Graphics.prototype._updateCloudResolution.call(graphics(false, ratio), ratio, false);
        pass.setSize(Math.floor(css[0] * ratio), Math.floor(css[1] * ratio));
        assert.deepEqual([pass.current.width, pass.current.height], size, `rapport ${ratio.toFixed(1)}`);
        assert.equal(pass._historyValid, true, 'historique gardé');
    }
    // (jamais au-delà de l'image calculée : rapport sous 1, part 1)
    Graphics.prototype._updateCloudResolution.call(graphics(false, 0.75));
    assert.equal(pass.scale, 1);
});
