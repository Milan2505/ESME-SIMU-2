// Systèmes du R44 (js/R44Systems.js) : appareil « éteint » au parking.
// Audit du 30/11/2026, bug 43 : huile et culasse restaient aux températures de croisière après coldAndDark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { R44Systems } from '../js/R44Systems.js';

test('coldAndDark : moteur froid (huile et culasse à la température extérieure)', () => {
    const sys = new R44Systems();
    assert.ok(sys.oilTemp > 50, 'en marche au départ : huile chaude');
    sys.coldAndDark();
    assert.equal(sys.running, false);
    assert.ok(sys.oilTemp < 30, `huile ${sys.oilTemp} °C`);
    assert.ok(sys.cht < 30, `culasse ${sys.cht} °C`);
});
