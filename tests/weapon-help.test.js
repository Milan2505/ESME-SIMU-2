// Ligne d'aide des armes (js/WeaponHelp.js, 02/12/2026) : montrée les 5 premiers vols où elle s'affiche, masquée
// ensuite ; F1 la masque ou la remet, et ce choix l'emporte sur le compte
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readHelp, helpVisible, countHelpFlight, toggleHelp, HELP_FLIGHTS } from '../js/WeaponHelp.js';

test('aide des armes : montrée 5 vols, puis masquée', () => {
    let s = readHelp(null);
    assert.deepEqual(s, { flights: 0, choice: null });
    for (let i = 0; i < HELP_FLIGHTS; i++) {
        assert.equal(helpVisible(s), true, `vol ${i + 1}`);
        s = countHelpFlight(s);
    }
    assert.equal(HELP_FLIGHTS, 5);
    assert.equal(helpVisible(s), false, 'après 5 vols');
});

test('aide des armes : F1 masque ou remet, choix gardé et relu', () => {
    let s = toggleHelp(readHelp(null));
    assert.equal(helpVisible(s), false, 'masquée dès le premier vol');
    s = countHelpFlight(countHelpFlight(s));
    assert.equal(helpVisible(s), false);
    // Remise après 5 vols : reste affichée
    s = toggleHelp({ flights: 9, choice: null });
    assert.equal(helpVisible(s), true);
    assert.deepEqual(readHelp(JSON.stringify(s)), s, 'relu tel quel');
});

test('aide des armes : état illisible ou faux -> départ', () => {
    for (const text of ['{', '"x"', '[1]', JSON.stringify({ flights: -3, choice: 'oui' })]) assert.deepEqual(readHelp(text), { flights: 0, choice: null }, text);
});
