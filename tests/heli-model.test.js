// Modèle de vol de l'hélicoptère (js/HeliModel.js, Robinson R44) hors navigateur : rotor, décollage au collectif,
// aide au stationnaire, moteur coupé. Le moteur (R44Systems) est remplacé par un régulateur de test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { HeliModel, R44_HELI } from '../js/HeliModel.js';
import { seededRandom } from '../js/Random.js';

const SKID_HEIGHT = 1.64;          // origine du modèle au-dessus du sol, posé (R44Model.js : R44_SKID_HEIGHT)
const DT = 1 / 60;
const OMEGA_100 = R44_HELI.rotorRpm * Math.PI / 30;

// Régulateur de test : couple moteur qui tient le rotor à 102 % (comme le régulateur du vrai R44), borné
const governor = (percent = 102) => ({ drive: (omega) => Math.max(0, Math.min(6000, 4000 * (OMEGA_100 * percent / 100 - omega))) });

function makeHeli({ seed = 1, engine = governor() } = {}) {
    const object = new Object3D();
    const model = new HeliModel(object, { ...R44_HELI });
    model.groundHeight = () => 0;
    model.surfaceAt = () => 'asphalt';
    model.minAltitude = SKID_HEIGHT;
    model.random = seededRandom(seed);
    model.engine = engine;
    model.placeOnGround();
    model.restart(true);
    return { object, model };
}
function run({ model }, seconds, { pilot, until } = {}) {
    let t = 0;
    while (t < seconds && !model.crashed) {
        pilot?.(t);
        model.step(DT);
        t += DT;
        if (until?.(t)) break;
    }
    return t;
}

test('posé : patins au sol, rotor arrêté, collectif en bas ; spinUp lance le rotor à 102 %', () => {
    const { model, object } = makeHeli();
    assert.equal(model.onGround, true);
    assert.equal(model.rotorSpeed, 0);
    assert.equal(model.throttle, 0);
    assert.ok(Math.abs(object.position.y - SKID_HEIGHT) < 1e-9);
    model.spinUp();
    assert.ok(Math.abs(model.rotorPercent - 102) < 1e-9);
});

test('posé rotor tournant, le régulateur tient le régime et l\'appareil ne bouge pas', () => {
    const f = makeHeli(), { model, object } = f;
    model.spinUp();
    run(f, 10);
    assert.equal(model.onGround, true);
    assert.equal(model.crashed, false);
    assert.ok(Math.abs(model.rotorPercent - 102) < 3, `régime ${model.rotorPercent.toFixed(1)} %`);
    assert.ok(Math.hypot(object.position.x, object.position.z) < 0.5, 'pas de glissade');
});

test('collectif levé : décollage (événement liftoff), montée tenue par l\'aide au stationnaire, régime tenu', () => {
    const f = makeHeli(), { model, object } = f;
    const events = [];
    for (const type of ['liftoff', 'touchdown', 'crash']) model.addEventListener(type, (e) => events.push(e.type));
    model.spinUp();
    run(f, 2);
    model.throttle = 0.7;   // collectif
    const t = run(f, 20, { until: () => !model.onGround });
    assert.ok(t < 20, 'décollé en moins de 20 s');
    assert.equal(events[0], 'liftoff');
    run(f, 10);
    assert.ok(!events.includes('crash'), `événements : ${events.join(', ')}`);
    assert.equal(model.onGround, false);
    assert.equal(model.crashed, false);
    assert.ok(object.position.y > SKID_HEIGHT + 3, `hauteur ${(object.position.y - SKID_HEIGHT).toFixed(1)} m`);
    assert.ok(model.rotorPercent > 95 && model.rotorPercent < 106, `régime ${model.rotorPercent.toFixed(1)} %`);
    assert.ok(model.velocity.length() < 15, 'pas de dérive rapide avec l\'aide');
});

test('départ en vol : 25 m/s, rotor lancé, collectif de croisière ; moteur coupé, le rotor ralentit et l\'appareil descend', () => {
    const f = makeHeli(), { model, object } = f;
    object.position.set(0, 300, 0);
    object.quaternion.identity();
    model.restart(false);
    assert.ok(Math.abs(model.airspeed - R44_HELI.airStartSpeed) < 1e-9);
    assert.ok(model.rotorPercent > 100);
    assert.equal(model.throttle, 0.45);
    run(f, 3);
    const beforeRpm = model.rotorRpm;
    model.engine = { drive: () => 0 };   // panne moteur
    model.throttle = 0.2;                // collectif baissé : autorotation
    run(f, 6);
    assert.ok(model.velocity.y < -1, `descente : ${model.velocity.y.toFixed(1)} m/s`);
    assert.ok(model.rotorRpm > 0.6 * beforeRpm, 'le rotor continue de tourner (autorotation)');
    assert.equal(model.crashed, false);
});

// Audit du 30/11/2026 : la route tenue par l'aide au pilotage (_track) survivait au redémarrage ; après la touche R ou
// un crash, l'hélico virait seul de plus de 150° vers la route du vol précédent
test('redémarrage en vol : la route tenue est la nouvelle, pas celle du vol précédent', () => {
    const f = makeHeli(), { model, object } = f;
    const route = () => Math.atan2(-model.velocity.x, -model.velocity.z) * 180 / Math.PI;
    object.position.set(0, 300, 0);
    object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -72 * Math.PI / 180);
    model.restart(false);
    run(f, 20);
    assert.ok(Math.abs(route() + 72) < 5, `premier vol : route ${route().toFixed(1)}°`);
    object.position.set(0, 300, 0);
    object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, 90 * Math.PI / 180);
    model.restart(false);
    run(f, 40);
    assert.equal(model.crashed, false);
    assert.ok(Math.abs(route() - 90) < 5, `après le redémarrage : route ${route().toFixed(1)}° (attendu 90°)`);
});

test('interface commune avec FlightModel : volets et train sans objet, collision = crash', () => {
    const { model } = makeHeli();
    assert.equal(model.setGear(false), false);
    model.setFlapLevel(2);
    assert.equal(model.flapLevel, 0);
    assert.equal(model.stallSpeed(), 0);
    let reason = null;
    model.addEventListener('crash', (e) => { reason = e.reason; });
    model.collide('Collision avec un autre appareil');
    assert.equal(model.crashed, true);
    assert.equal(reason, 'Collision avec un autre appareil');
});

// Audit du 30/11/2026, bug 42 : à chaque remise au sol, faux décollage puis faux toucher (_contact = 4 au redémarrage)
test('remise au sol : ni décollage ni toucher fantôme', () => {
    const f = makeHeli(), { model } = f;
    const events = [];
    model.addEventListener('liftoff', () => events.push('liftoff'));
    model.addEventListener('touchdown', () => events.push('touchdown'));
    model.placeOnGround();
    model.restart(true);
    run(f, 2);
    assert.deepEqual(events, []);
    assert.equal(model.onGround, true);
});

// Lot 14 (E1) : les forces lisent la masse de l'instance (model.mass, comme FlightModel), plus celle de l'objet partagé
// R44_HELI : un R44 plus lourd, même collectif, descend ; l'objet partagé n'est pas modifié
test('masse de l\'instance : poids et facteur de charge sur model.mass, R44_HELI inchangé', () => {
    const fly = (mass) => {
        const f = makeHeli(), { model, object } = f;
        object.position.set(0, 300, 0);
        model.restart(false);
        model.mass = mass;
        run(f, 3);
        return model;
    };
    const light = fly(R44_HELI.mass), heavy = fly(2500 * 0.45359237);
    assert.equal(R44_HELI.mass, 930);
    assert.ok(heavy.velocity.y < light.velocity.y - 1, `vario : ${heavy.velocity.y.toFixed(2)} contre ${light.velocity.y.toFixed(2)} m/s`);
    assert.ok(heavy.loadFactor < light.loadFactor, `facteur de charge : ${heavy.loadFactor.toFixed(2)} contre ${light.loadFactor.toFixed(2)}`);
});

// Lot 14 (E7) : chargement de l'instance (setLoad : écarts de masse, de centre de gravité et d'inertie au chargement par
// défaut, R44WeightBalance.js) ; l'objet R44_HELI n'est jamais modifié ; changer de caractéristiques remet tout à l'objet
test('chargement de l\'instance : setLoad (masse, centre de gravité, inertie), écarts nuls = vol identique au bit près, R44_HELI inchangé', () => {
    const fly = (load) => {
        const f = makeHeli(), { model, object } = f;
        object.position.set(0, 300, 0);
        model.restart(false);
        if (load) model.setLoad(load);
        run(f, 3);
        return f;
    };
    // (centre de gravité de l'objet relevé avant les vols : D46 l'a aligné sur le POH, le test vérifie qu'il n'est pas modifié)
    const cg0 = R44_HELI.cg.toArray();
    const plain = fly(null), zero = fly({ massShift: 0, cgShift: { x: 0, y: 0, z: 0 }, inertiaShift: { x: 0, y: 0, z: 0 } });
    assert.deepEqual(zero.object.position.toArray(), plain.object.position.toArray(), 'écarts nuls : même trajectoire au bit près');
    assert.deepEqual(zero.object.quaternion.toArray(), plain.object.quaternion.toArray());
    const forward = fly({ massShift: 50, cgShift: { x: 0, y: 0, z: -0.1 }, inertiaShift: { x: 100, y: 120, z: 10 } });
    const m = forward.model;
    assert.equal(m.mass, 980);
    assert.ok(Math.abs(m.cg.z - (R44_HELI.cg.z - 0.1)) < 1e-12 && m.cg.x === R44_HELI.cg.x && m.cg.y === R44_HELI.cg.y);
    assert.deepEqual(m.inertia.toArray(), [1750, 1620, 610]);
    assert.deepEqual(R44_HELI.cg.toArray(), cg0, 'objet des caractéristiques inchangé');
    assert.deepEqual(R44_HELI.inertia.toArray(), [1650, 1500, 600]);
    m.aircraft = { ...R44_HELI };
    assert.equal(m.mass, 930);
    assert.deepEqual(m.cg.toArray(), R44_HELI.cg.toArray(), 'caractéristiques changées : centre de gravité de l\'objet');
    assert.deepEqual(m.inertia.toArray(), R44_HELI.inertia.toArray());
    assert.notEqual(m.cg, R44_HELI.cg, 'copie de l\'instance, pas l\'objet partagé');
});

// Lot 14 (E5) : renversement par la géométrie (SN-9, HFH p. 11-11, relus) : le centre de gravité sort du polygone d'appui
// des patins (vu de dessus) quand l'appareil, appuyé sur le patin droit, penche au-delà de atan(1,05 / 1,34) ≈ 38,1°
// (demi-voie des patins et hauteur du centre de gravité au-dessus du bas des patins : géométrie du modèle 3D, non relue).
// Avant : inclinaison fixe de 32° (crashBank, non sourcée)
test('renversement : centre de gravité au-delà du patin d\'appui vers 38° d\'inclinaison (géométrie des patins)', () => {
    const { model, object } = makeHeli();
    const lean = (degrees) => {
        object.quaternion.setFromAxisAngle({ x: 0, y: 0, z: 1 }, -degrees * Math.PI / 180);   // (penché à droite)
        return model._overSkid();
    };
    const tip = Math.atan(1.05 / (1.64 - 0.3)) * 180 / Math.PI;
    assert.ok(Math.abs(tip - 38.08) < 0.05, `angle statique ${tip.toFixed(2)}°`);
    assert.equal(lean(0), false);
    assert.equal(lean(tip - 0.5), false, 'en deçà : le poids ramène l\'appareil');
    assert.equal(lean(tip + 0.5), true, 'au-delà : renversement');
    assert.equal(lean(-(tip + 0.5)), true, 'du côté gauche aussi');
});

// Lot 14 (E5) : butée du balancier (teeterStop, non relue, D11) : rotor chargé, le moyeu sur sa butée retient le disque
// (pas de casse) ; le mast bumping ne vient qu'en faible facteur de charge (tests/perf-r44.test.js, SN-11)
test('butée du balancier, rotor chargé : cyclique à fond en diagonale sans l\'aide, écart borné à la butée, pas de casse', () => {
    const f = makeHeli(), { model, object } = f;
    object.position.set(0, 300, 0);
    model.restart(false);
    model.velocity.set(0, 0, 0);
    model.assists.heliStability = false;
    let flap = 0, contact = 0;
    run(f, 0.4, { pilot: () => { model.controls.pitch = 1; model.controls.roll = 1; model.throttle = 0.5; flap = Math.max(flap, model.flapping); contact = Math.max(contact, model.mastContact); } });
    assert.equal(model.crashed, false);
    // (D41 : rotor chargé, ni coup ni avertissement de contact rotor-mât)
    assert.equal(contact, 0);
    assert.equal(model.mastStrikes, 0);
    assert.ok(model.loadFactor > R44_HELI.unloadedLoad, `facteur de charge ${model.loadFactor.toFixed(2)}`);
    assert.ok(flap <= R44_HELI.teeterStop + 1e-9 && flap > R44_HELI.teeterStop - 0.01, `écart maxi ${(flap * 180 / Math.PI).toFixed(2)}°`);
});

// Lot 14 (E5) : attitude imposée hors du calcul (départ, leçon, vol repris) : le disque tourne avec le mât (sinon l'écart
// disque / mât serait faux au pas suivant : faux mast bumping)
test('attitude imposée entre deux pas : le disque suit le mât, pas de faux écart ni de casse', () => {
    const f = makeHeli(), { model, object } = f;
    object.position.set(0, 300, 0);
    model.restart(false);
    run(f, 1);
    object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, 2).multiply(object.quaternion.clone().setFromAxisAngle({ x: 1, y: 0, z: 0 }, 0.4));
    model.step(DT);
    assert.equal(model.crashed, false);
    assert.ok(model.flapping < 6 * Math.PI / 180, `écart ${(model.flapping * 180 / Math.PI).toFixed(2)}°`);
});
