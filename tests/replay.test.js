// Rejeu (lot 5, js/Replay.js) : avance au temps réel × vitesse (×1, ×2, ×4, ×8), pause, saut, arrêt en fin de vol,
// événements franchis (messages ATC, toucher) annoncés une seule fois
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Replay, SPEEDS } from '../js/Replay.js';

const flight = {
    meta: {},
    samples: Array.from({ length: 101 }, (_, i) => ({ t: i / 10, x: i, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, hdg: 0, phase: 'vol' })),
    events: [{ t: 2, kind: 'atc', text: 'Tour : bonjour' }, { t: 7.5, kind: 'touchdown', text: 'Toucher', impact: 1 }],
};

test('vitesses ×1 à ×8 et pause', () => {
    assert.deepEqual(SPEEDS, [1, 2, 4, 8]);
    const r = new Replay(flight);
    r.advance(1);
    assert.equal(r.t, 1);
    r.setSpeed(4);
    assert.ok(Math.abs(r.advance(0.5).x - 30) < 1e-9);
    r.setSpeed(3);
    assert.equal(r.speed, 4, 'vitesse hors liste refusée');
    r.pause();
    r.advance(1);
    assert.equal(r.t, 3);
    r.toggle();
    assert.equal(r.paused, false);
});

test('fin du vol : pause sur le dernier échantillon ; relancer repart du début', () => {
    const r = new Replay(flight, 9);
    r.setSpeed(8);
    r.advance(1);
    assert.equal(r.t, 10);
    assert.equal(r.ended, true);
    assert.equal(r.paused, true);
    r.play();
    assert.equal(r.t, 0);
});

test('saut et événements franchis une seule fois', () => {
    const r = new Replay(flight);
    r.seek(1.5);
    r.advance(1);
    assert.deepEqual(r.passedEvents().map((e) => e.kind), ['atc']);
    r.advance(1);
    assert.deepEqual(r.passedEvents(), []);
    r.seek(-5);
    assert.equal(r.t, 0);
    r.seek(1e6);
    assert.equal(r.t, 10);
});

// Lot 11, étape 3b : pannes au rejeu (événements 'panne' du carnet ; voyants et état des systèmes montrés seulement)
test('pannes actives à l\'instant rejoué (activeAt) : début, fin, gestes et autres événements ignorés, même réponse quel que soit le chemin', () => {
    const withFailures = {
        ...flight,
        events: [
            ...flight.events,
            { t: 6, kind: 'panne', text: 'Fin de panne : Pitot', id: 'pitot', action: 'fin', cause: 'reparation', params: { cause: 'glace' } },
            { t: 1, kind: 'panne', text: 'Panne : Pitot', id: 'pitot', action: 'debut', cause: 'instructeur', params: { cause: 'glace' } },
            { t: 3, kind: 'reaction', text: 'Geste', id: 'pitot', gesture: 'pitotHeat', delay: 2 },
            { t: 4, kind: 'panne', text: 'Panne : dépression', id: 'vacuum', action: 'debut', cause: 'delai', params: {} },
            { t: 5, kind: 'info', text: 'debut', action: 'fin', id: 'vacuum' },
        ],
    };
    const r = new Replay(withFailures);
    assert.deepEqual([...r.failuresAt(0.5)], []);
    assert.deepEqual([...r.failuresAt(1)], [['pitot', { cause: 'glace' }]]);
    assert.deepEqual([...r.failuresAt(5.5).keys()], ['pitot', 'vacuum']);
    assert.deepEqual([...r.failuresAt(7).keys()], ['vacuum']);
    // Lecture à ×8, saut en arrière, saut en avant : la réponse ne dépend que de l'instant
    r.setSpeed(8);
    r.advance(0.6);
    assert.equal(r.t, 4.8);
    assert.deepEqual([...r.failuresAt().keys()], ['pitot', 'vacuum']);
    r.seek(2);
    assert.deepEqual([...r.failuresAt().keys()], ['pitot']);
    r.seek(9);
    assert.deepEqual([...r.failuresAt().keys()], ['vacuum']);
    assert.deepEqual([...new Replay(flight).failuresAt(5)], [], 'vol sans panne : rien');
});
