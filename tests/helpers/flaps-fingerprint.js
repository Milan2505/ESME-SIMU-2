// Empreinte d'un vol au banc (tests/flaps-split.test.js) en deux parties : (1) décollage volets 10° plein gaz, rotation
// comme un pilote, 30 s ; (2) en vol à 1 000 m, 70 kt, moteur réduit, volets sortis à 30°, turbulence, manche amené au
// ventre en 20 s avec un peu d'ailerons et de palonnier croisés (décrochage, aile qui tombe, vrille au modèle réaliste),
// puis sortie plein gaz manche poussé, 45 s. Chaque pas de 1/60 s ajoute à un condensé SHA-256 l'état complet du modèle
// (position, attitude, vitesses, incidence, dérapage, volets, décrochage, avertisseur, part décollée, buffet, portance de
// chaque demi-aile, IAS, facteur de charge, régime) écrit au bit près (toString des nombres : aller-retour exact).
// Sert à prouver qu'un modèle de vol sans panne de volets calcule exactement comme avant le lot 11 (empreintes relevées
// sur le commit 975df2b, avant l'étape 1d).
// touch : écrit à chaque pas flapsSide = null et flapJammedSide = null, comme simulator.js (systemsTick) sans panne.
import { createHash } from 'node:crypto';
import { makeAircraft, airborne, rotationPilot, run, KT } from './flight.js';

export function flightFingerprint(kind, { touch = false } = {}) {
    const hash = createHash('sha256');
    const seen = { steps: 0, liftoff: false, stalled: false, warned: false, separated: 0, crashed: false };
    const fly = (fixture, seconds, pilot) => {
        const { model, object } = fixture;
        let t = 0;
        run(fixture, seconds, {
            pilot: () => {
                pilot(t);
                if (touch) {
                    model.flapsSide = null;
                    model.flapJammedSide = null;
                }
            },
            until: (time) => {
                t = time;
                seen.steps++;
                seen.liftoff ||= !model.onGround;
                seen.stalled ||= model.stalled;
                seen.warned ||= model.nearStall();
                seen.separated = Math.max(seen.separated, ...(model.separation ?? [0]));
                hash.update([...object.position.toArray(), ...object.quaternion.toArray(), ...model.velocity.toArray(),
                    model.alpha, model.beta, model.flaps, model.stalled, model.stallWarning ?? '', ...(model.separation ?? []),
                    model.buffet ?? '', ...model.wingLift, model.indicatedSpeed, model.loadFactor, model.rpm, model.onGround,
                    model.crashed].join(',') + ';');
                return false;
            },
        });
        seen.crashed ||= model.crashed;
    };

    const ground = makeAircraft({ model: kind, seed: 7 });
    ground.model.setFlapLevel(1);
    const rotate = rotationPilot(ground);
    fly(ground, 30, () => {
        ground.model.throttle = 1;
        rotate();
    });

    const air = airborne(makeAircraft({ model: kind, seed: 7 }), { altitude: 1000, speed: 70 * KT, throttle: 0.1 });
    const { model } = air;
    model.setFlapLevel(3);
    model.turbulence = 0.3;
    fly(air, 45, (t) => {
        if (t < 30) {
            model.controls.pitch = Math.min(1, t / 20);
            model.controls.roll = 0.05;
            model.controls.yaw = -0.05;
        } else {
            model.controls.pitch = -0.4;
            model.controls.roll = 0;
            model.controls.yaw = 0;
            model.throttle = 1;
        }
    });
    return { digest: hash.digest('hex'), ...seen };
}
