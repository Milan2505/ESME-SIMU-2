// Systèmes du R44 (js/R44Systems.js) : appareil « éteint » au parking.
// Lot 14 (E1) : air au moteur (drive).
// Audit du 30/11/2026, bug 43 : huile et culasse restaient aux températures de croisière après coldAndDark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { R44Systems } from '../js/R44Systems.js';
import { isa } from '../js/Atmosphere.js';

test('coldAndDark : moteur froid (huile et culasse à la température extérieure)', () => {
    const sys = new R44Systems();
    assert.ok(sys.oilTemp > 50, 'en marche au départ : huile chaude');
    sys.coldAndDark();
    assert.equal(sys.running, false);
    assert.ok(sys.oilTemp < 30, `huile ${sys.oilTemp} °C`);
    assert.ok(sys.cht < 30, `culasse ${sys.cht} °C`);
});

// Lot 14 (E1) : air au moteur. Sans air (bancs du lot 11, appels anciens), drive(Ω, dt) prend l'atmosphère type au
// niveau de la mer ; plus haut, moins de couple à poignée égale ; moteur arrêté, l'aiguille d'admission lit la pression
// ambiante (POH p. 2-8 : manomètre en inHg absolus)
test('drive : atmosphère type au niveau de la mer sans air, moins de couple en altitude ; admission moteur arrêté = pression ambiante', () => {
    const turn = (air) => {
        const sys = new R44Systems();
        let belt = 0;
        for (let i = 0; i < 480; i++) belt = air ? sys.drive(42, 1 / 240, air) : sys.drive(42, 1 / 240);
        return { belt, map: sys.manifoldPressure, sys };
    };
    const none = turn(null), sea = turn(isa(0)), high = turn(isa(8000 * 0.3048));
    assert.equal(none.belt, sea.belt);
    assert.equal(none.map, sea.map);
    assert.ok(high.belt < 0.9 * sea.belt, `couple au rotor : ${high.belt.toFixed(0)} contre ${sea.belt.toFixed(0)} N·m`);
    assert.ok(high.map < sea.map, 'admission plus basse en altitude');
    high.sys.setKey(0);
    high.sys.update(1 / 120, 0);
    assert.equal(high.sys.running, false);
    assert.ok(Math.abs(high.sys.manifoldPressure - isa(8000 * 0.3048).pressure / 3386.389) < 1e-9, 'moteur arrêté : pression ambiante');
});
