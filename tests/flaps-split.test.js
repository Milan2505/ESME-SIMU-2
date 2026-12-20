// Volets dissymétriques (lot 11, étape 1d : panne flapsSplit) sur les deux modèles de vol du Cessna (FlightModel simplifié,
// RigidBodyModel réaliste) : braquage par demi-aile flapsSide = [gauche, droite], null par défaut.
// - Sans panne (flapsSide null) : trajectoire identique au bit près à celle d'avant le lot 11, décollage et décrochage
//   compris (empreinte de tests/helpers/flaps-fingerprint.js relevée sur le commit 975df2b, avant l'étape 1d).
// - Un volet figé, l'autre qui suit le levier ; remise en état : ils se rejoignent, braquage commun.
// - Volet droit seul sorti : roulis vers l'aile qui a le moins de volet (la gauche) et lacet vers le volet sorti (AFH
//   FAA-H-8083-3C p. 18-11, relu : sens), compensable aux ailerons à 70 KIAS, presque à fond (« nearly full aileron at
//   slow airspeeds »). Valeurs : flapLift et flapDrag de Cessna172.js (sans source) partagés moitié par demi-aile, bras
//   de levier flapSplitArm et lacet flapSplitYaw (non relus).
// - Décrochage dissymétrique : chaque demi-aile décroche à l'incidence de son volet. Dans les deux modèles, les volets
//   abaissent l'incidence de décrochage (Cessna172.js flapStallAlpha : « volets à fond : l'aile décroche 2° plus tôt »,
//   comme l'aérodynamique des volets à fente) : la demi-aile au volet SORTI décroche la première, l'autre encore
//   attachée. (Le plan disait l'inverse, « l'aile au moins de volet décroche la première » : contraire aux données du
//   modèle, écart noté dans docs/lot-11-pannes.md.) Avertisseur du modèle réaliste 5 à 10 kt avant (POH p. 4-17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAircraft, airborne, run, attitude, combine, coordinate, speedHold, KT, DT, MODELS } from './helpers/flight.js';
import { flightFingerprint } from './helpers/flaps-fingerprint.js';
import { empreinteSysteme } from './helpers/empreintes-systeme.js';

const RAD = 180 / Math.PI;
// Empreintes relevées sur le commit 975df2b (avant l'étape 1d), Node 26. Si le modèle de vol change volontairement plus
// tard, les relever de nouveau (node -e "import('./tests/helpers/flaps-fingerprint.js').then((m) => console.log(
// m.flightFingerprint('simplifie').digest, m.flightFingerprint('realiste').digest))") sur le commit d'avant ce changement
// (Linux : relevées par la CI, voir tests/helpers/empreintes-systeme.js)
// Réaliste, Windows : relevée de nouveau pour US-156 (20/12/2026 : modèle du décrochage changé volontairement, sources de
// docs/recherches/US-162-sources-vrille.md ; décrochage du vol de l'empreinte) ; Linux : à relever par la CI (aucun Linux
// sur le poste), l'ancienne valeur y reste jusque-là.
const BEFORE = {
    simplifie: empreinteSysteme({
        win32: 'd29379d471b94b8c35cf0a982f14a1b129e8c54bfb0d00468b332f24530732f2',
        linux: 'd1bfa02ce73cf5846dc2c1d3baaddd5a36a7347b5e77ff6189df767477a56ee7',
    }),
    realiste: empreinteSysteme({
        win32: 'cd5afdcbb1e3a7c972719a00346260434e8493fe095a1edd01ed23aa4b27e553',
        linux: '8f6366418aa7fdf3cddf962821458b692038272f655759a2f0f2eefdc6146fd2',
    }),
};

// Ailes à plat aux ailerons (proportionnel, dérivé et intégral : pas d'écart qui reste quand un moment est à contrer)
function wingsLevel(fixture) {
    let acc = 0, previous = null;
    return () => {
        const { bank } = attitude(fixture);
        const rate = previous === null ? 0 : (bank - previous) / DT;
        previous = bank;
        acc = Math.max(-1, Math.min(1, acc - bank * 1.5 * DT));
        fixture.model.controls.roll = Math.max(-1, Math.min(1, -2.5 * bank - 1.2 * rate + acc));
    };
}
// Avion en palier (300 m, 70 kt), volet `jammed` (0 gauche, 1 droite) figé rentré, levier à `level`
function splitAircraft(kind, { jammed = 0, level = 3, speedKt = 70, throttle = 0.6 } = {}) {
    const fixture = airborne(makeAircraft({ model: kind, seed: 3 }), { altitude: 300, speed: speedKt * KT, throttle });
    fixture.model.flapJammedSide = jammed;
    fixture.model.setFlapLevel(level);
    return fixture;
}

for (const kind of MODELS) {
    test(`${kind} : sans panne (flapsSide null), trajectoire identique au bit près à celle d'avant le lot 11, décrochage compris`, () => {
        const plain = flightFingerprint(kind);
        assert.equal(plain.digest, BEFORE[kind], 'empreinte du vol d\'avant l\'étape 1d');
        // (simulator.js écrit flapJammedSide = null à chaque pas sans panne : rien ne change)
        assert.equal(flightFingerprint(kind, { touch: true }).digest, BEFORE[kind], 'flapsSide et flapJammedSide écrits à null');
        assert.ok(plain.liftoff && plain.stalled && plain.warned && !plain.crashed, `décollage, avertisseur, décrochage : ${JSON.stringify(plain)}`);
        if (kind === 'realiste') assert.ok(plain.separated > 0.9, 'ailes décollées au décrochage');
    });

    test(`${kind} : un volet figé, l'autre suit le levier (flaps = moyenne) ; remise en état : ils se rejoignent, braquage commun`, () => {
        const fixture = airborne(makeAircraft({ model: kind }), { altitude: 1500, speed: 75 * KT, throttle: 0.6 });
        const { model } = fixture;
        model.setFlapLevel(1);
        run(fixture, 3);
        assert.equal(model.flaps, 1 / 3);
        assert.equal(model.flapsSide, null, 'sans panne : braquage commun');
        model.flapJammedSide = 0;   // volet gauche figé à 10°
        model.setFlapLevel(3);
        run(fixture, 4);
        assert.deepEqual(model.flapsSide, [1 / 3, 1]);
        assert.equal(model.flaps, 2 / 3, 'moyenne des deux demi-ailes');
        model.flapsPowered = false;  // (moteur des volets plus alimenté : rien ne bouge)
        model.setFlapLevel(0);
        run(fixture, 2);
        assert.deepEqual(model.flapsSide, [1 / 3, 1]);
        model.flapsPowered = true;
        model.flapJammedSide = null; // remise en état : les deux volets suivent le levier, rentrés
        run(fixture, 5);
        assert.equal(model.flapsSide, null, 'volets rejoints : braquage commun');
        assert.equal(model.flaps, 0);
        // flaps posé de l'extérieur pendant la panne (départ, leçon) : les deux volets repartent de là
        model.flapJammedSide = 1;
        model.setFlapLevel(1);
        run(fixture, 1);
        model.flaps = 0;
        model.setFlapLevel(0);
        run(fixture, 0.5);
        assert.deepEqual(model.flapsSide, [0, 0]);
        assert.equal(model.crashed, false);
    });

    test(`${kind} : volet droit seul sorti : roulis à gauche (aile au moins de volet), lacet vers la droite (volet sorti)`, () => {
        // Premier pas depuis le même état : volets [0, 1] contre volets symétriques au même braquage moyen (0,5)
        const firstStep = (sides) => {
            const fixture = airborne(makeAircraft({ model: kind }), { altitude: 300, speed: 70 * KT, throttle: 0.6 });
            const { model } = fixture;
            model.flapsPowered = false;
            model.flaps = 0.5;
            if (sides) {
                model.flapsSide = sides;
                model.flapJammedSide = 0;
            }
            model.step(1 / 120);
            return model._angularVelocity.clone();
        };
        const split = firstStep([0, 1]), even = firstStep(null);
        assert.ok(split.z > even.z + 1e-4, `roulis à gauche (+) : ${split.z} contre ${even.z} rad/s`);
        assert.ok(split.y < even.y - 1e-6, `lacet à droite (-) : ${split.y} contre ${even.y} rad/s`);
        // Commandes lâchées : l'avion part en roulis à gauche
        const fixture = splitAircraft(kind);
        run(fixture, 3);
        const bank = attitude(fixture).bank * RAD;
        assert.ok(bank > 10, `penché à gauche après 3 s : ${bank.toFixed(1)}°`);
        // Panne côté gauche (volet droit figé rentré) : symétrique
        const mirror = splitAircraft(kind, { jammed: 1 });
        run(mirror, 3);
        assert.ok(attitude(mirror).bank * RAD < -10, `penché à droite : ${(attitude(mirror).bank * RAD).toFixed(1)}°`);
    });

    test(`${kind} : volet droit seul sorti à 30°, compensable aux ailerons à 70 KIAS, presque à fond (AFH p. 18-11)`, (t) => {
        const fixture = splitAircraft(kind, { throttle: 0.65 });
        const { model } = fixture;
        const pilot = combine(speedHold(fixture, 70 * KT, { indicated: true }), wingsLevel(fixture), coordinate(fixture));
        let aileron = 0, maxBank = 0, ias = 0, n = 0;
        run(fixture, 60, {
            pilot,
            until: (time) => {
                if (time > 45) {
                    aileron += model.controls.roll;
                    ias += model.indicatedSpeed / KT;
                    maxBank = Math.max(maxBank, Math.abs(attitude(fixture).bank * RAD));
                    n++;
                }
                return false;
            },
        });
        aileron /= n;
        ias /= n;
        t.diagnostic(`${kind} : ailerons ${aileron.toFixed(2)} (à droite), inclinaison ≤ ${maxBank.toFixed(2)}°, ${ias.toFixed(1)} KIAS, palonnier ${model.controls.yaw.toFixed(2)}`);
        assert.equal(model.crashed, false);
        assert.deepEqual(model.flapsSide, [0, 1]);
        assert.ok(Math.abs(ias - 70) < 3, `${ias.toFixed(1)} KIAS`);
        assert.ok(maxBank < 2, `ailes tenues à plat : ${maxBank.toFixed(2)}°`);
        assert.ok(aileron < -0.5 && aileron > -0.95, `ailerons à droite, sans butée : ${aileron.toFixed(2)}`);
    });

    test(`${kind} : décrochage dissymétrique : chaque demi-aile à l'incidence de son volet, le volet sorti décroche le premier`, (t) => {
        for (const jammed of [0, 1]) {
            const flapped = 1 - jammed;
            const fixture = splitAircraft(kind, { jammed, throttle: 0 });
            const { model } = fixture;
            const level = combine(wingsLevel(fixture), coordinate(fixture));
            run(fixture, 6, { pilot: level });
            assert.deepEqual(model.flapsSide, jammed ? [1, 0] : [0, 1]);
            // Entrée à 1 kt/s (14 CFR 23.201(b), méthode de tests/decrochage-realiste.test.js), manche selon la vitesse
            let target = model.calibratedSpeed, acc = 0, previous = null, warned = null, first = null;
            const parts = () => (kind === 'realiste' ? [...model.separation] : model._panelStalled.map(Number));
            run(fixture, 60, {
                pilot: () => {
                    level();
                    target -= KT * DT;
                    const v = model.calibratedSpeed;
                    const rate = previous === null ? 0 : (v - previous) / DT;
                    previous = v;
                    acc = Math.max(-1, Math.min(1, acc + (v - target) * 0.05 * DT));
                    model.controls.pitch = Math.max(-1, Math.min(1, acc + 0.08 * (v - target) + 0.3 * rate));
                },
                until: () => {
                    warned ??= model.nearStall() ? model.calibratedSpeed / KT : null;
                    const p = parts();
                    if (p[0] > 0.05 || p[1] > 0.05) first = { parts: p, kcas: model.calibratedSpeed / KT, alpha: model.alpha };
                    return first !== null;
                },
            });
            assert.ok(first, 'décrochage atteint');
            t.diagnostic(`${kind}, volet ${jammed ? 'droit' : 'gauche'} figé : avertisseur à ${warned?.toFixed(1)} KCAS, premier décollement à ${first.kcas.toFixed(1)} KCAS, incidence ${(first.alpha * RAD).toFixed(2)}° (${first.parts.map((x) => x.toFixed(2))})`);
            assert.ok(first.parts[flapped] > 0.05, 'la demi-aile au volet sorti décroche la première');
            assert.ok(first.parts[jammed] < 0.05, 'la demi-aile au volet rentré est encore attachée');
            // Incidence du décrochage : celle du volet sorti (2° sous celle de l'aile sans volet), pas celle de l'avion
            const own = model.stallAlpha(1), clean = model.stallAlpha(0);
            assert.ok(Math.abs(first.alpha - own) < 1.5 / RAD && first.alpha < clean - 1 / RAD,
                `incidence ${(first.alpha * RAD).toFixed(2)}° : volet sorti ${(own * RAD).toFixed(2)}°, sans volet ${(clean * RAD).toFixed(2)}°`);
            assert.ok(warned !== null, 'avertisseur avant le décrochage');
            if (kind === 'realiste') {
                const margin = warned - first.kcas;
                assert.ok(margin >= 5 && margin <= 10, `avertisseur ${margin.toFixed(1)} kt avant (POH p. 4-17 : 5 à 10 kt)`);
            }
        }
    });
}
