// Nuages volumiques (VolumetricClouds.js), fondu des nuages lointains (02/12/2026) : vus d'en haut, les nuages de 14 à
// 18 km devenaient des taches bleu clair semi-transparentes sur le fond gris (couleur du ciel à l'horizon, et table du
// ciel lue sans son décodage), en bande horizontale qui clignotait à grande vitesse (F-15). Vérifié sur le shader de la
// marche : table du ciel toujours lue par atmoSkyTexel, fondu de bout de portée vers le fond réel (sol lointain sous
// l'horizon, vu d'en haut), calculé avec la vraie caméra (uCamera : la passe plein écran a une caméra orthographique)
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
    assert.match(shader, /groundPart = smoothstep\(dip - 0\.005, dip - 0\.06, dir\.y\) \* smoothstep\(300\.0, 1500\.0, uCamera\.y\)/);
    assert.match(shader, /light = mix\(light, \(1\.0 - T\) \* backC, edge\)/);
    pass.dispose?.();
});
