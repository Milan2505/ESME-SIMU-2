// Pilote du vol réaliste du F-15 (tests/helpers/vol-realiste.js, 22/12/2026) au banc, sans navigateur : même pilote que
// dans la page (creerPilote, source envoyée telle quelle), sur le modèle de vol du F-15 (FlightModel + JetSystems, couplés
// comme dans le jeu et dans helpers/aircraft-fingerprint.js), au-dessus d'un relief vallonné. Vérifie ce que le test de
// bout en bout vérifie (tests/e2e/vol-realiste.spec.js) : postcombustion au moins 70 % du temps, plus de 5 g, plus de 90°
// d'inclinaison, au moins 4 blocs de 2 km, aucun crash ; plus : pas de ligne droite de plus de 15 s, chaque figure faite,
// même graine -> même vol, points de la carte Provence dans l'emprise du relief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeAircraft, DT, KT } from './helpers/flight.js';
import { F15 } from '../js/F15.js';
import { JetSystems } from '../js/JetSystems.js';
import { worldOf, EXTENT } from '../js/Provence.js';
import { creerPilote, POINTS, texteResume } from './helpers/vol-realiste.js';

// Relief : plat autour de la piste (3 km), collines de 0 à 400 m au-delà (relief inventé du banc)
const sol = (x, z) => {
    const d = Math.hypot(x, z), poids = Math.min(1, Math.max(0, (d - 3000) / 2000));
    return poids * (200 + 200 * Math.sin(x / 2700) * Math.cos(z / 3100));
};

function voler({ secondes, graine = 1, enVol = false, points = POINTS.campagne }) {
    const fixture = makeAircraft({ aircraft: F15, seed: 3, groundHeight: sol });
    const { model, object } = fixture;
    const sys = new JetSystems();
    if (enVol) {
        object.position.set(0, 900, 0);
        model.restart(false);
        model.velocity.set(0, 0, -350 * KT);
        model.airspeed = 350 * KT;
    }
    const pilote = creerPilote({ graine, points });
    const etat = {
        position: object.position, quaternion: object.quaternion, velocity: model.velocity,
        get airspeed() { return model.airspeed; }, get ias() { return model.indicatedSpeed; }, get loadFactor() { return model.loadFactor; },
        get onGround() { return model.onGround; }, get crashed() { return model.crashed; }, get ab() { return sys.afterburner; },
    };
    let train = 0;
    for (let t = 0; t < secondes && !model.crashed; t += DT) {
        const c = pilote.pas(etat, sol, DT);
        model.throttle = c.throttle;
        model.controls.pitch = c.pitch;
        model.controls.roll = c.roll;
        model.controls.yaw = 0;
        if (c.train) { model.setGear(false); train++; }
        model.step(DT);
        sys.update(DT, model.throttle, model.airspeed);
        model.jetThrust = sys.thrust;
        model.mass = F15.emptyMass + sys.fuelKg;
    }
    if (model.crashed) pilote.noterCrash();
    return { resume: pilote.resume(), pilote, train, model };
}

test('décollage puis 120 s de vol réaliste : postcombustion, facteur de charge, dos, décor balayé, sans crash', () => {
    const { resume: r, train, model } = voler({ secondes: 120 });
    console.log(`banc, départ en piste : ${texteResume(r)}`);
    assert.equal(r.crash, false, 'aucun crash');
    assert.equal(train, 1, 'train rentré une fois après l\'envol');
    assert.equal(model.gearDown, false);
    assert.ok(r.partPostcombustion >= 0.7, `postcombustion ${r.partPostcombustion}`);
    assert.ok(r.gMax > 5, `g max ${r.gMax}`);
    assert.ok(r.inclinaisonMax > 90, `inclinaison max ${r.inclinaisonMax}`);
    assert.ok(r.blocs >= 4, `blocs ${r.blocs}`);
    assert.ok(r.ligneDroiteMax <= 15, `ligne droite ${r.ligneDroiteMax} s`);
});

test('départ en vol, 8 min : chaque figure faite, retours vers des points déjà vus, jamais plus de 15 s en ligne droite', () => {
    const { resume: r, pilote } = voler({ secondes: 480, graine: 7, enVol: true });
    console.log(`banc, départ en vol : ${texteResume(r)}`);
    assert.equal(r.crash, false, 'aucun crash');
    for (const nom of ['virage-serre', 'montee', 'pique', 'tonneau', 'boucle', 'demi-boucle']) assert.ok(r.figures[nom] > 0, `figure ${nom} : ${JSON.stringify(r.figures)}`);
    assert.ok(pilote.phases.some((p) => p.nom === 'ressource'), 'ressource après le piqué');
    assert.ok(pilote.phases.some((p) => p.nom === 'passage-bas'), 'passages bas');
    const noms = r.passages.map((p) => p.nom);
    assert.ok(noms.length > new Set(noms).size, `un point revu : ${noms.join(', ')}`);
    assert.ok(r.retoursBlocs > 0, 'retour dans un bloc déjà survolé');
    assert.ok(r.partPostcombustion >= 0.7, `postcombustion ${r.partPostcombustion}`);
    assert.ok(r.ligneDroiteMax <= 15, `ligne droite ${r.ligneDroiteMax} s`);
});

test('même graine, même vol ; autre graine, autre vol', () => {
    const a = voler({ secondes: 60, graine: 3 }), b = voler({ secondes: 60, graine: 3 }), c = voler({ secondes: 60, graine: 4 });
    assert.deepEqual(a.pilote.journal, b.pilote.journal);
    assert.notDeepEqual(a.pilote.journal, c.pilote.journal);
});

test('points de la carte Provence dans l\'emprise du relief, à plus de 2 km du bord', () => {
    for (const p of POINTS.provence) {
        const w = worldOf(p.lat, p.lon);
        assert.ok(w.x > EXTENT.minX + 2000 && w.x < EXTENT.maxX - 2000 && w.z > EXTENT.minZ + 2000 && w.z < EXTENT.maxZ - 2000, `${p.nom} : ${JSON.stringify(w)}`);
    }
});
