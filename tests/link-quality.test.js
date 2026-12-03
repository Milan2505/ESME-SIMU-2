// Qualité de la liaison avec chaque joueur (lot 10, point 4 : js/LinkQuality.js, liste « En ligne »). Pertes d'après les
// trous dans ses numéros de message, gigue d'après le délai réception - envoi, silence depuis le dernier message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LinkStats } from '../js/LinkQuality.js';
import { seededRandom } from '../js/Random.js';

// Messages toutes les 150 ms pendant 10 s, perte et gigue (ms) données ; horloge de l'expéditeur décalée
function link({ drop = 0, jitter = 0, seed = 1 } = {}) {
    const stats = new LinkStats(), random = seededRandom(seed);
    let n = 0, last = 0;
    for (let sent = 0; sent < 10_000; sent += 150) {
        n++;
        if (random() < drop) continue;
        last = sent + 50_000 + 80 + random() * jitter;
        stats.record(last, n, sent);
    }
    return { stats, now: last + 100 };
}

test('relais sain : bonne ; 10 % de pertes : moyenne ; 30 % ou forte gigue : mauvaise', () => {
    const good = link({ jitter: 40 }), mid = link({ drop: 0.1, jitter: 40, seed: 2 }), bad = link({ drop: 0.3, seed: 3 }), shaky = link({ jitter: 900 });
    assert.equal(good.stats.summary(good.now).level, 'bonne');
    const m = mid.stats.summary(mid.now);
    assert.equal(m.level, 'moyenne', JSON.stringify(m));
    assert.ok(m.loss > 0.05 && m.loss < 0.2);
    assert.equal(bad.stats.summary(bad.now).level, 'mauvaise');
    assert.equal(shaky.stats.summary(shaky.now).level, 'mauvaise');
});

test('joueur silencieux : mauvaise après 3 s ; trop peu de messages : pas de verdict', () => {
    const { stats, now } = link();
    assert.equal(stats.summary(now + 4000).level, 'mauvaise');
    const fresh = new LinkStats();
    fresh.record(1000, 1, 10);
    assert.equal(fresh.summary(1100), null);
});
