// Contexte WebGL perdu page cachée (js/ContextLoss.js, 11/12/2026). Téléphone : le navigateur libère souvent le contexte
// d'une appli passée en arrière-plan et le rend à son retour. Avant, le minuteur de 4 s partait à la perte, sans regarder
// la page : arrivé à échéance pendant qu'elle était cachée, il rechargeait la page au retour, avant que le contexte
// revienne (vol perdu). Ici : faux document (hidden, visibilitychange) et fausse horloge. Page visible : comme avant
// (rechargement 4 s après la perte si le contexte n'est pas revenu). Dans le vrai jeu, page visible :
// tests/e2e/contexte-perdu.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armContextLossTimer, CONTEXT_LOST_DELAY } from '../js/ContextLoss.js';

function bench({ hidden = false } = {}) {
    let now = 0, lost = true, expired = [];
    const timers = [], listeners = [];
    const doc = {
        hidden,
        addEventListener(type, fn, options) {
            assert.equal(type, 'visibilitychange');
            assert.equal(options?.once, true);
            listeners.push(fn);
        },
    };
    const setTimer = (fn, ms) => timers.push({ at: now + ms, fn });
    // Le temps passe : minuteurs échus appelés (une page cachée sur téléphone gèle les siens : ils partent au retour)
    const advance = (ms) => {
        now += ms;
        for (const t of timers.filter((t) => t.at <= now)) {
            timers.splice(timers.indexOf(t), 1);
            t.fn();
        }
    };
    const setHidden = (value) => {
        doc.hidden = value;
        for (const fn of listeners.splice(0)) fn();
    };
    armContextLossTimer({ doc, isLost: () => lost, expire: () => expired.push(now), setTimer });
    return { advance, setHidden, restore: () => { lost = false; }, expired: () => expired, timers };
}

test('page visible : rechargement 4 s après la perte si le contexte n\'est pas revenu (comme avant)', () => {
    assert.equal(CONTEXT_LOST_DELAY, 4000);
    const b = bench();
    b.advance(3999);
    assert.deepEqual(b.expired(), []);
    b.advance(1);
    assert.deepEqual(b.expired(), [4000]);
});

test('page visible, contexte revenu à temps : aucun rechargement', () => {
    const b = bench();
    b.advance(2000);
    b.restore();
    b.advance(5000);
    assert.deepEqual(b.expired(), []);
});

test('perdu page cachée, rendu après le retour au premier plan : vol gardé', () => {
    const b = bench({ hidden: true });
    assert.equal(b.timers.length, 0, 'aucun délai compté page cachée');
    // 30 s en arrière-plan, puis retour : le navigateur rend le contexte peu après
    b.advance(30_000);
    b.setHidden(false);
    b.advance(500);
    b.restore();
    b.advance(10_000);
    assert.deepEqual(b.expired(), [], 'avant : rechargement au retour, minuteur échu pendant l\'arrière-plan');
});

test('perdu page cachée, jamais rendu : rechargement 4 s après le retour au premier plan', () => {
    const b = bench({ hidden: true });
    b.advance(60_000);
    b.setHidden(false);
    b.advance(3999);
    assert.deepEqual(b.expired(), []);
    b.advance(1);
    assert.deepEqual(b.expired(), [64_000]);
});

test('page cachée de nouveau pendant le délai : 4 s recomptées au retour suivant', () => {
    const b = bench();
    b.advance(1000);
    b.setHidden(true);
    // (ordinateur : minuteurs ralentis, pas gelés ; le délai échoit page cachée)
    b.advance(5000);
    assert.deepEqual(b.expired(), [], 'pas de rechargement page cachée');
    b.advance(20_000);
    b.setHidden(false);
    b.advance(3999);
    assert.deepEqual(b.expired(), []);
    b.advance(1);
    assert.deepEqual(b.expired(), [30_000]);
});
