// Caméras extérieures (lot 16) : js/CameraShots.js (ordre des caméras, cadrage, tour, spectateur au seuil, passage,
// rejeu cinématique) et caméra « tour » de LFMA à la position réelle de la tour (OpenStreetMap, comme la carte
// d'aérodrome de l'AIP : au sud-ouest de la piste). Le vrai simulateur : tests/e2e/cameras.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import {
    exteriorCameraList, nextCamera, cameraLabel, playerCamera, followedPlayer, trackingFov, towerEye, thresholdEye,
    flybyEye, aboveGround, CinemaDirector, CINEMA_SHOTS, SHOT_SECONDS, THRESHOLD_SPOT, MIN_FOV, AIRCRAFT_SIZE,
} from '../js/CameraShots.js';
import { Airport, AIRPORTS } from '../js/Airport.js';
import { lfmaAirportConfig, worldOf, TOWER, RUNWAY_ENDS } from '../js/Provence.js';

const flat = (h = 0) => () => h;

test('ordre des caméras (F2) : poursuite, tour, seuil, fixe, puis chaque joueur ; Maj + F2 à rebours ; joueur parti : poursuite', () => {
    const list = exteriorCameraList(['a1', 'b2']);
    assert.deepEqual(list, ['poursuite', 'tour', 'seuil', 'fixe', 'joueur:a1', 'joueur:b2']);
    assert.equal(nextCamera(list, 'poursuite'), 'tour');
    assert.equal(nextCamera(list, 'fixe'), 'joueur:a1');
    assert.equal(nextCamera(list, 'joueur:b2'), 'poursuite');
    assert.equal(nextCamera(list, 'poursuite', -1), 'joueur:b2');
    assert.equal(nextCamera(exteriorCameraList([]), 'joueur:c3'), 'poursuite');
    assert.equal(followedPlayer(playerCamera('x9')), 'x9');
    assert.equal(followedPlayer('tour'), null);
    assert.equal(cameraLabel('joueur:x9', 'Milou'), 'Joueur suivi : Milou');
    assert.equal(cameraLabel('seuil'), 'Spectateur au seuil');
});

test('cadrage d\'une caméra posée : appareil cadré, jamais plus large que la caméra normale, borné au plus serré', () => {
    assert.equal(trackingFov(5, 60), 60);                        // tout près : champ normal
    const far = trackingFov(800, 60);
    assert.ok(far < 6 && far >= MIN_FOV, `à 800 m : ${far}°`);
    // (l'appareil occupe le quart de la hauteur de l'image)
    const fov = trackingFov(400, 60);
    const seen = 2 * 400 * Math.tan(fov / 2 * Math.PI / 180);
    assert.ok(Math.abs(seen - 4 * AIRCRAFT_SIZE) < 0.5, `${seen} m vus à 400 m`);
    assert.ok(trackingFov(400, 60, 2) > fov, 'zoom > 1 : plus large');
    assert.equal(trackingFov(1e6, 60), MIN_FOV);
});

test('tour : œil donné en altitude, ou en hauteur au-dessus du sol du jeu ; aucun sans tour', () => {
    assert.deepEqual(towerEye({ towerView: { x: 1, z: 2, y: 30 } }, flat(5)).toArray(), [1, 30, 2]);
    assert.deepEqual(towerEye({ towerView: { x: 1, z: 2, height: 15 } }, flat(105)).toArray(), [1, 120, 2]);
    assert.equal(towerEye({ towerView: null }, flat()), null);
});

test('LFMA : caméra « tour » à la position réelle de la tour (OSM), au sud-ouest de la piste, 15 m au-dessus du sol', () => {
    const config = lfmaAirportConfig();
    const field = new Airport(config);
    const real = worldOf(TOWER.lat, TOWER.lon);
    assert.deepEqual([field.towerView.x, field.towerView.z], [real.x, real.z]);
    const eye = towerEye(field, flat(104));
    assert.equal(eye.y, 104 + 15);
    // Côté de la piste (carte d'aérodrome de l'AIP : TWR au sud-ouest de l'axe 14/32) : à droite de l'axe orienté vers le
    // sud-est (cap 145,65°), soit à l'ouest de l'axe ; à une distance plausible d'une tour (100 à 300 m)
    const a = worldOf(RUNWAY_ENDS.nw.lat, RUNWAY_ENDS.nw.lon), b = worldOf(RUNWAY_ENDS.se.lat, RUNWAY_ENDS.se.lon);
    const ax = b.x - a.x, az = b.z - a.z, length = Math.hypot(ax, az);
    const cross = (ax * (real.z - a.z) - az * (real.x - a.x)) / length;   // (> 0 : à droite du sens nw -> se, repère x est, z sud)
    assert.ok(cross > 100 && cross < 300, `écart à l'axe ${cross.toFixed(0)} m`);
    const along = ((real.x - a.x) * ax + (real.z - a.z) * az) / length;
    assert.ok(along > 0 && along < length, 'au travers de la piste');
});

test('aérodromes inventés : œil de la tour posé au chargement du modèle de la tour (pas avant)', () => {
    const field = new Airport(AIRPORTS.esme);
    assert.equal(field.towerView, null);
});

test('spectateur au seuil : seuil le plus proche de l\'appareil, à gauche dans le sens de l\'atterrissage, hors de la bande', () => {
    const field = new Airport(AIRPORTS.esme);   // piste nord-sud : 36 (seuil au sud, vers le nord) et 18
    const [rw36, rw18] = field.runways;
    // Appareil en finale 36 (au sud) : seuil 36 ; à gauche en allant vers le nord : à l'ouest
    const finale = new Vector3(rw36.threshold.x, 150, rw36.threshold.z + 2000);
    const eye = thresholdEye(field, finale, flat(0));
    assert.ok(eye.x < rw36.threshold.x - 75, `à l'ouest de l'axe, hors de la bande : ${eye.x - rw36.threshold.x}`);
    assert.ok(eye.z > rw36.threshold.z, 'avant le seuil (côté de l\'approche)');
    assert.equal(eye.y, THRESHOLD_SPOT.runway.eye);
    // Appareil au nord : seuil 18
    const north = thresholdEye(field, new Vector3(rw18.threshold.x, 150, rw18.threshold.z - 2000), flat(0));
    assert.ok(north.x > rw18.threshold.x + 75 && north.z < rw18.threshold.z, 'seuil 18 : à l\'est (gauche vers le sud), avant le seuil');
    // Porte-avions : plateforme de l'officier d'appontage, au bord de la piste oblique
    const deck = { carrier: true, runways: [{ threshold: new Vector3(0, 20, 0), direction: new Vector3(0, 0, -1) }] };
    const lso = thresholdEye(deck, new Vector3(0, 100, 900), flat(20));
    assert.deepEqual(lso.toArray().map((v) => +v.toFixed(2)), [-THRESHOLD_SPOT.carrier.lateral, 20 + THRESHOLD_SPOT.carrier.eye, -THRESHOLD_SPOT.carrier.along]);
});

test('passage : caméra devant l\'appareil sur sa trajectoire, décalée, au-dessus du sol', () => {
    const eye = flybyEye(new Vector3(0, 300, 0), new Vector3(0, 0, -50), flat(0));
    assert.ok(eye.z < -200 && eye.z > -300, `~5 s devant : ${eye.z}`);
    assert.equal(Math.abs(eye.x), 25);
    const low = flybyEye(new Vector3(0, 3, 0), new Vector3(0, -5, -40), flat(10));
    assert.ok(low.y >= 12, 'jamais sous le sol');
    assert.equal(aboveGround(new Vector3(0, -50, 0), flat(7)).y, 8.5);
});

test('rejeu cinéma : plans dans l\'ordre, chacun SHOT_SECONDS ; tour et seuil sautés loin d\'un aérodrome ; passage tenu jusqu\'à être passé', () => {
    const d = new CinemaDirector();
    const kinds = [];
    const near = { nearField: true, hasTower: true };
    assert.equal(d.update(0, near), true);   // premier plan dès la première image
    kinds.push(d.shot.kind);
    for (let i = 0; i < CINEMA_SHOTS.length - 1; i++) {
        assert.equal(d.update(SHOT_SECONDS - 0.01, { ...near, passed: false }), false);
        if (d.shot.kind === 'passage') assert.equal(d.update(0.02, { ...near, passed: false }), false, 'passage pas fini');
        assert.equal(d.update(0.02, { ...near, passed: true }), true);
        kinds.push(d.shot.kind);
    }
    assert.deepEqual(kinds, CINEMA_SHOTS.map((s) => s.kind));
    // Loin de tout aérodrome : ni tour ni seuil
    const far = new CinemaDirector();
    const seen = new Set();
    for (let i = 0; i < 20; i++) { far.update(3 * SHOT_SECONDS + 1, { nearField: false, passed: true }); seen.add(far.shot.kind); }
    assert.deepEqual([...seen].sort(), ['passage', 'poursuite']);
    assert.ok(far.cuts >= 20);
});
