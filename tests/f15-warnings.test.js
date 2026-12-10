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

// Lot 11 (pannes programmables, étape 2) : panne hydraulique -> voyant HYD et MASTER CAUTION (JetSystems.warnings.hydraulic,
// non relu : T.O. 1F-15A-1 non public) ; sans panne, réacteurs tournants et sans dégâts : HYD éteint, comme avant
test('panne hydraulique programmée : voyant HYD et MASTER CAUTION ; sans panne : éteint', async () => {
    const { JetSystems } = await import('../js/JetSystems.js');
    const { Failures } = await import('../js/Failures.js');
    const sys = new JetSystems();
    sys.failures = new Failures({ aircraft: 'f15' });
    const state = () => ({
        powered: sys.busPowered, airborne: true, crashed: false, position: { x: 0, y: 3000, z: 0 }, velocity: { x: 0, y: 0, z: -150 },
        ground: () => 0, wheelHeight: 0, speed: 150, g: 1, mass: 15000, mach: 0.5, gear: 0, speedbrake: 0, canopy: 0,
        fuelKg: sys.fuelKg, engines: sys.engines, systemWarnings: sys.warnings, jfsLow: false,
        damage: { fire: [0, 0], engines: [100, 100], tail: 0, wings: [0, 0], structure: 100 },
    });
    const w = new F15Warnings();
    w.update(0.5, state());
    assert.equal(w.alarms.hydraulic, false, 'sans panne : HYD éteint');
    assert.equal(w.alarms.masterCaution, false);
    sys.failures.trigger('hydraulic', { circuit: 'utility' });
    w.update(0.5, state());
    assert.equal(w.alarms.hydraulic, true, 'HYD');
    assert.equal(w.alarms.masterCaution, true, 'MASTER CAUTION');
    assert.ok(w.list().some((l) => l.label === 'HYD'));
    sys.failures.repair('hydraulic');
    w.update(0.5, state());
    assert.equal(w.alarms.hydraulic, false, 'remise en état : éteint');
});
