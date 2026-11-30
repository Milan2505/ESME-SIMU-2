// Annonces du F-15 (js/F15Warnings.js) : une phrase coupée par le menu est redite au retour en vol (audit du 30/11/2026)
import { test } from 'node:test';
import assert from 'node:assert/strict';

// (AudioUnlock.js écoute la page à son chargement : écouteurs factices)
const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { F15Warnings } = await import('../js/F15Warnings.js');

test('menu pendant une annonce : plus aucune échéance en attente, la phrase pourra être redite au retour', () => {
    const w = new F15Warnings();
    // Phrase en cours (« redite à la fin de la phrase » : échéance infinie tant qu'elle n'est pas finie)
    let stopped = false;
    w._speaking = { key: 'fireLeft', priority: 0, done: false, stop: () => { stopped = true; } };
    w._next.set('fireLeft', Infinity);
    w.update(0.1, null);   // menu Échap, hangar, choix du départ : pas d'état de vol
    assert.equal(stopped, true, 'phrase coupée');
    assert.equal(w._speaking, null);
    assert.equal(w._next.size, 0, 'échéance de la phrase coupée oubliée');
});
