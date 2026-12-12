// Voyants du tableau du R44 (js/R44Model.js, animations FlightGear de asset/r44/r44-anim.json rejouées par FGAnimator),
// hors navigateur : pièces du tableau remplacées par des objets vides portant les mêmes noms.
// Voyant FULL THROTTLE (POH R44 II p. 3-10, relu : « si installé », appareil équipé : docs/lot-14-r44.md, D1) : calculé par
// R44Systems.warnings.fullThrottle (tests/r44-systems.test.js), affiché sur le premier des 5 voyants génériques du tableau
// (m32, sans texte ; décidé par Milan le 12/12/2026, D44). Avant : affiché nulle part, les 5 voyants génériques éteints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group, Object3D } from 'three';

globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) };
const { R44Cockpit, wireR44Data, R44_FULL_THROTTLE_LAMP, R44_UNUSED_LAMPS } = await import('../js/R44Model.js');
const { FGAnimator } = await import('../js/FGAnimator.js');
const { R44Systems } = await import('../js/R44Systems.js');

const rawData = () => JSON.parse(readFileSync(new URL('../asset/r44/r44-anim.json', import.meta.url), 'utf8'));
const LAMPS = ['m32', 'm33', 'm34', 'm35', 'm36', 'm37', 'm38'].map((m) => `${m}__lampon`);

// Tableau factice : les voyants du modèle (allumés par défaut, comme dans le fichier glTF), cabine prête
function cockpitWith(data) {
    const root = new Group();
    for (const name of LAMPS) {
        const o = new Object3D();
        o.name = name;
        root.add(o);
    }
    const cockpit = new R44Cockpit();
    cockpit.animator = new FGAnimator(data, [root]);
    cockpit.ready = true;
    const lamp = (name) => root.getObjectByName(name).visible;
    return { cockpit, lamp };
}
// Systèmes du jeu (R44Systems : sous tension, moteur en marche au départ) ; poignée et collectif donnés (admission =
// poignée + corrélateur), moteur arrêté à la clé si running est faux (comme tests/r44-systems.test.js)
function systems({ grip = 0.5, collective = 0.5, running = true } = {}) {
    const sys = new R44Systems();
    sys.setGrip(grip);
    sys.update(1 / 120, collective);
    sys.collective = collective;
    if (!running) {
        sys.setKey(0);
        sys.update(1 / 120, collective);
        assert.equal(sys.running, false);
    }
    assert.ok(sys.busPowered, 'sous tension');
    return sys;
}
const show = (cockpit, sys) => cockpit.update(1 / 60, { systems: sys, heli: {}, inputs: {} });

test('voyant FULL THROTTLE : premier voyant générique du tableau (m32) allumé par R44Systems.warnings.fullThrottle, les 4 autres toujours éteints (POH p. 3-10, relu ; D44)', () => {
    assert.equal(R44_FULL_THROTTLE_LAMP, 'm32__lampon');
    assert.deepEqual(R44_UNUSED_LAMPS, ['m33__lampon', 'm34__lampon', 'm35__lampon', 'm36__lampon']);
    const { cockpit, lamp } = cockpitWith(wireR44Data(rawData()));
    const cases = [
        [{ grip: 0.5 }, false],
        [{ grip: 0.9 }, true],
        [{ grip: 0.9, running: false }, false],
        [{ grip: 0.5 }, false],
    ];
    for (const [conditions, on] of cases) {
        const sys = systems(conditions);
        assert.equal(sys.warnings.fullThrottle, on, `alarme du jeu : ${JSON.stringify(conditions)}`);
        show(cockpit, sys);
        assert.equal(lamp(R44_FULL_THROTTLE_LAMP), on, `voyant m32 : ${JSON.stringify(conditions)}`);
        for (const name of R44_UNUSED_LAMPS) assert.equal(lamp(name), false, `${name} : éteint`);
    }
});

test('voyants du tableau : sans fil du jeu, les voyants génériques restent allumés en permanence (modèle FlightGear) ; câblage fait une seule fois', () => {
    // (preuve que le test précédent juge bien le câblage du jeu et non le modèle d'origine)
    const { cockpit, lamp } = cockpitWith(rawData());
    show(cockpit, systems({ grip: 0.5 }));
    for (const name of [R44_FULL_THROTTLE_LAMP, ...R44_UNUSED_LAMPS]) assert.equal(lamp(name), true, name);
    const data = wireR44Data(rawData()), count = data.animations.length;
    assert.equal(wireR44Data(data).animations.length, count, 'deuxième chargement : rien d\'ajouté');
});
