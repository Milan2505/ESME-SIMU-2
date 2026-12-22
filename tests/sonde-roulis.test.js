// US-182 (rapport n° 9 : « scintillement » grave en Ultra, F-15 en tonneau, aucun scintillement visible ;
// docs/recherches/US-182-scintillement-pc.md) : la porte de mouvement de la sonde de l'image (js/OutputProbe.js, _turn ;
// seuil flicker.turn de js/AnomalyThresholds.js, 0,6° par image, inchangé) compte aussi le roulis de la caméra autour de
// son axe de visée. Avant la correction, elle ne mesurait que l'angle entre deux axes de visée (et le défilement du sol) :
// en tonneau, la caméra tournait de 1,3 à 2,3° par image pendant que la porte lisait 0,2 à 0,5°, et le bord de l'image
// (arceau, soleil, horizon qui tournent) était jugé comme une alternance.
// Banc : la vraie sonde et le vrai moniteur d'aujourd'hui branchés comme dans le jeu sur le faux contexte WebGL de
// tests/helpers/sonde-salves.js (relecture finie avant l'image suivante : toutes les images relues), caméra du jeu posée
// image par image (pose). Image : salve d'alternance 0,3 / 0,6 (celle de tests/sonde-scintillement.test.js).
// Critère 2 de la carte : roulis pur de plus de 0,6° par image, axe de visée immobile : images pas jugées, comme une
// caméra dont l'axe de visée tourne de plus de 0,6°. Critère 3 : caméra immobile, ou roulis lent de moins de 0,6° par
// image : alerte levée comme avant, plus courte salve alertée de 11 images.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { OutputProbePass } from '../js/OutputProbe.js';
import { THRESHOLDS } from '../js/AnomalyThresholds.js';
import { vol, decalages, OFFSETS } from './helpers/sonde-salves.js';

const DEG = Math.PI / 180;
const LIMIT = THRESHOLDS.flicker.turn;
const START = 101;
const TAILLES = [10, 11, 12, 13, 14];

// Poses de la caméra (image i) : à 1 000 m au-dessus du sol, immobile en position (aucun défilement du sol)
// roulis : assiette de -20° gardée, rotation de rate ° par image autour de l'axe de visée (Euler XYZ : Rx · Rz, l'axe -z
// de la caméra reste celui de Rx seul)
const roulis = (rate, pitch = -20) => (camera, i) => {
    camera.position.set(0, 1000, 0);
    camera.rotation.set(pitch * DEG, 0, i * rate * DEG, 'XYZ');
};
// lacet : axe de visée qui tourne de rate ° par image (horizon à plat)
const lacet = (rate) => (camera, i) => {
    camera.position.set(0, 1000, 0);
    camera.rotation.set(0, i * rate * DEG, 0, 'YXZ');
};
const immobile = roulis(0);
// alternance qui dure, dès l'image START
const alternance = (i) => (i >= START ? (i % 2 ? 0.3 : 0.6) : 0.4);

// Mouvement mesuré par la sonde entre deux poses successives (°)
function turnOf(pose, i = 10) {
    const probe = new OutputProbePass();
    probe.camera = new PerspectiveCamera();
    probe.groundHeight = () => 0;
    pose(probe.camera, i);
    probe.camera.updateMatrixWorld();
    probe._turn();
    pose(probe.camera, i + 1);
    probe.camera.updateMatrixWorld();
    const turn = probe._turn();
    probe.dispose();
    return turn;
}

test('US-182 : la porte de mouvement de la sonde mesure le roulis autour de l\'axe de visée comme la rotation de l\'axe de visée', () => {
    for (const rate of [0.3, 0.5, 0.7, 1, 2.3]) {
        const r = turnOf(roulis(rate)), y = turnOf(lacet(rate));
        assert.ok(Math.abs(r - rate) < 0.01, `roulis pur de ${rate}° par image : porte ${r.toFixed(3)}°`);
        assert.ok(Math.abs(y - rate) < 0.01, `lacet de ${rate}° par image : porte ${y.toFixed(3)}°`);
    }
    // (roulis pur sous d'autres assiettes, dont le piqué du rapport n° 9)
    for (const pitch of [0, -45, 30]) {
        const r = turnOf(roulis(1, pitch));
        assert.ok(Math.abs(r - 1) < 0.01, `roulis pur de 1° par image, assiette ${pitch}° : porte ${r.toFixed(3)}°`);
    }
    assert.ok(turnOf(immobile) < 1e-3, `caméra immobile : porte ${turnOf(immobile)}°`);
});

test('US-182 critère 2 : roulis pur de plus de 0,6° par image, axe de visée immobile : alternance pas jugée, comme un lacet de plus de 0,6°', async () => {
    const frames = START + 300;
    for (const rate of [0.7, 1, 1.3, 2.3]) {
        const r = await vol({ kind: 'apres', lag: 0, lumaOf: alternance, frames, pose: roulis(rate) });
        assert.equal(r.alerte, null, `roulis pur de ${rate}° par image (porte ${LIMIT}°) : alerte « scintillement » à l'image ${r.alerte}`);
        assert.ok(r.relues >= frames - 32, `roulis de ${rate}° : images relues ${r.relues} (non jugées, mais relues)`);
        const y = await vol({ kind: 'apres', lag: 0, lumaOf: alternance, frames, pose: lacet(rate) });
        assert.equal(y.alerte, null, `lacet de ${rate}° par image : alerte à l'image ${y.alerte}`);
    }
});

test('US-182 critère 3 : vraie alternance à caméra immobile ou en roulis lent (< 0,6° par image) : alerte levée, plus courte salve alertée de 11 images', async () => {
    const regime = { kind: 'apres', lag: 0, offsets: OFFSETS };
    const reference = [];
    for (const n of TAILLES) reference.push((await decalages(regime, n)).length);
    // (référence : sans caméra, tests/sonde-scintillement.test.js ; 10 images : jamais, dès 11 : chaque décalage)
    assert.deepEqual(reference, TAILLES.map((n) => (n >= 11 ? OFFSETS.length : 0)), `sans caméra : ${reference}`);
    for (const [nom, pose] of [['caméra immobile', immobile], ['roulis de 0,3° par image', roulis(0.3)], ['roulis de 0,5° par image', roulis(0.5)]]) {
        const found = [];
        for (const n of TAILLES) found.push((await decalages({ ...regime, pose }, n)).length);
        assert.deepEqual(found, reference, `${nom} : décalages alertés par taille de salve ${TAILLES.join(', ')} : ${found} (sans caméra : ${reference})`);
        const r = await vol({ kind: 'apres', lag: 0, lumaOf: alternance, frames: START + 200, pose });
        const sans = await vol({ kind: 'apres', lag: 0, lumaOf: alternance, frames: START + 200 });
        assert.notEqual(r.alerte, null, `${nom} : alternance qui dure, aucune alerte`);
        assert.equal(r.jugee, sans.jugee, `${nom} : image qui déclenche l'alerte ${r.jugee}, ${sans.jugee} sans caméra`);
    }
});
