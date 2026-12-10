// Empreintes de vols au banc du F-15C (FlightModel + JetSystems) et du R44 (HeliModel + R44Systems), comme
// tests/helpers/flaps-fingerprint.js pour le Cessna : chaque pas ajoute à un condensé SHA-256 l'état complet du modèle
// de vol et des systèmes, écrit au bit près (toString des nombres : aller-retour exact). Sert à prouver que, sans panne,
// le lot 11 (étape 2 : pannes du F-15 et du R44, facteur controlAuthority du modèle de vol) ne change aucun calcul
// (empreintes relevées sur le commit 562e44d, avant l'étape 2 : tests/failures-f15.test.js, tests/failures-r44.test.js).
// touch : comme simulator.js (systemsTick) sans panne : module de pannes branché aux systèmes (aucune panne active) et
// model.controlAuthority = systems.controlAuthority ?? 1 écrit à chaque pas.
import { createHash } from 'node:crypto';
import { Object3D } from 'three';
import { makeAircraft, airborne, KT } from './flight.js';
import { F15 } from '../../js/F15.js';
import { JetSystems } from '../../js/JetSystems.js';
import { HeliModel, R44_HELI } from '../../js/HeliModel.js';
import { R44Systems } from '../../js/R44Systems.js';
import { Failures } from '../../js/Failures.js';
import { seededRandom } from '../../js/Random.js';

const DT = 1 / 120;   // pas de la physique du jeu (PlaneControls)
const n = (v) => (v === undefined ? '' : String(v));

// F-15 : (1) décollage postcombustion, rotation à 150 kt, 25 s ; (2) en vol à 3 000 m, 350 kt, turbulence, manœuvres
// aux trois axes, plein gaz sec puis ralenti, réacteur gauche coupé (ENG MASTER) à 40 s, 60 s
export function jetFingerprint({ touch = false } = {}) {
    const hash = createHash('sha256');
    const seen = { steps: 0, liftoff: false, crashed: false };
    const fly = (fixture, sys, seconds, pilot) => {
        const { model, object } = fixture;
        if (touch) sys.failures = new Failures({ aircraft: 'f15' });
        for (let t = 0; t < seconds && !model.crashed; t += DT) {
            pilot(t);
            model.step(DT);
            sys.update(DT, model.throttle, model.airspeed);
            if (touch) model.controlAuthority = sys.controlAuthority ?? 1;
            model.jetThrust = sys.thrust;
            model.mass = F15.emptyMass + sys.fuelKg;
            seen.steps++;
            seen.liftoff ||= !model.onGround;
            const w = sys.warnings;
            hash.update([...object.position.toArray(), ...object.quaternion.toArray(), ...model.velocity.toArray(),
                model.alpha, n(model.beta), model.stalled, ...model.wingLift, model.indicatedSpeed, model.loadFactor, model.mach,
                model.onGround, model.crashed, ...sys.engines.flatMap((e) => [e.n2, e.running, e.ab, e.cranking]), sys.thrust,
                sys.fuelKg, sys.battery, sys.generatorOn, sys.busPowered, sys.volts, w.genL, w.genR, w.oilL, w.oilR, w.jfs,
                sys.engines.some((e) => e.running && e.n2 > 40)].join(',') + ';');
        }
        seen.crashed ||= model.crashed;
    };

    const ground = makeAircraft({ aircraft: F15, seed: 5 });
    const groundSys = new JetSystems();
    fly(ground, groundSys, 25, () => {
        ground.model.throttle = 1;
        ground.model.controls.pitch = ground.model.airspeed > 150 * KT ? 0.35 : 0;
    });

    const air = airborne(makeAircraft({ aircraft: F15, seed: 5 }), { altitude: 3000, speed: 350 * KT, throttle: 0.85 });
    const { model } = air;
    model.turbulence = 0.3;
    const sys = new JetSystems();
    fly(air, sys, 60, (t) => {
        model.controls.pitch = 0.3 * Math.sin(t * 0.7);
        model.controls.roll = 0.6 * Math.sin(t * 0.45);
        model.controls.yaw = 0.2 * Math.sin(t * 0.3);
        model.throttle = t < 20 ? 0.85 : t < 40 ? 0.3 : 0.6;
        if (t >= 40 && sys.switches.masterL) sys.toggle('masterL');
    });
    return { digest: hash.digest('hex'), ...seen };
}

// Hélicoptère du banc (comme tests/heli-model.test.js), moteur R44Systems réel
export function makeHeli({ seed = 1, sys = new R44Systems() } = {}) {
    const object = new Object3D();
    const model = new HeliModel(object, { ...R44_HELI });
    model.groundHeight = () => 0;
    model.surfaceAt = () => 'asphalt';
    model.minAltitude = 1.64;
    model.random = seededRandom(seed);
    model.engine = sys;
    model.placeOnGround();
    model.restart(true);
    return { object, model, sys };
}

// Un pas comme le jeu : modèle (rotor entraîné par sys.drive), puis systèmes (systemsTick : collectif = model.throttle)
export function heliStep({ model, sys }, dt = DT) {
    model.step(dt);
    sys.update(dt, model.throttle);
}

// R44 : en vol à 300 m, 60 kt, aide au stationnaire ; collectif, cyclique et palonniers qui bougent, turbulence ;
// régulateur coupé à 30 s et poignée tournée ; moteur coupé (clé sur OFF) à 50 s, collectif en bas : autorotation, 80 s
export function heliFingerprint({ touch = false } = {}) {
    const hash = createHash('sha256');
    const seen = { steps: 0, crashed: false, minRotor: Infinity };
    const fixture = makeHeli({ seed: 9 });
    const { model, object, sys } = fixture;
    object.position.set(0, 300, 0);
    model.restart(false);
    model.velocity.set(0, 0, -60 * KT);
    model.turbulence = 0.3;
    if (touch) sys.failures = new Failures({ aircraft: 'r44' });
    for (let t = 0; t < 80 && !model.crashed; t += DT) {
        model.throttle = t < 50 ? 0.5 + 0.1 * Math.sin(t * 0.4) : 0;
        model.controls.pitch = 0.3 * Math.sin(t * 0.5);
        model.controls.roll = 0.4 * Math.sin(t * 0.33);
        model.controls.yaw = 0.3 * Math.sin(t * 0.21);
        if (t >= 30 && sys.switches.governor) sys.toggle('governor');
        if (t >= 30 && t < 50) sys.setGrip(0.6 + 0.2 * Math.sin(t));
        if (t >= 50 && sys.key !== 0) sys.setKey(0);
        heliStep(fixture);
        if (touch) model.controlAuthority = sys.controlAuthority ?? 1;
        seen.steps++;
        seen.minRotor = Math.min(seen.minRotor, model.rotorPercent);
        const w = sys.warnings;
        hash.update([...object.position.toArray(), ...object.quaternion.toArray(), ...model.velocity.toArray(),
            model.rotorSpeed, model.collective, model.cyclic.pitch, model.cyclic.roll, model.pedal, model.rotorThrust,
            model.rotorTorque, model.inflow, model.vortexRing, model.indicatedSpeed, model.onGround, model.crashed,
            sys.engineSpeed, sys.running, sys.grip, sys.clutch, sys.battery, sys.oilTemp, sys.cht, sys.alternatorOn, sys.volts,
            sys.amps, w.lowRpm, w.lowRpmHorn, w.clutch, w.starter, w.alt, w.brake, w.lowFuel, w.govOff, w.oil].join(',') + ';');
    }
    seen.crashed = model.crashed;
    return { digest: hash.digest('hex'), ...seen };
}
