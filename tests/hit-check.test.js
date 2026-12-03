// Coups au but vérifiés par le joueur touché (lot 10, point 1 : js/HitCheck.js, branché dans Multiplayer.js). Le coup
// porte l'instant où le tireur voyait sa cible (horloge de la cible), sa position, sa vitesse et son orientation ; la
// victime le compare à sa trajectoire enregistrée et à l'état publié par le tireur : distance (portée du canon),
// angle (cible devant le nez), instant, tir annoncé, cadence (100 coups par seconde) ; missile : tiré sur elle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { TrackHistory, checkGunHit, checkMissileHit, HitRate, forward } from '../js/HitCheck.js';

const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { Multiplayer } = await import('../js/Multiplayer.js');

// La victime vole vers le nord (-z) à 200 m/s depuis (0, 1000, 0) ; trajectoire enregistrée de t = 0 à 5 s
function victimTrack() {
    const track = new TrackHistory();
    for (let t = 0; t <= 5000; t += 50) track.record(t, { x: 0, y: 1000, z: -0.2 * t });
    return track;
}
// Tireur 600 m derrière elle, même cap, même vitesse, nez sur elle
const north = new Quaternion().toArray();   // (identité : nez vers -z)
const shooterAt = (t) => [0, 1000, -0.2 * t + 600];
const honest = (t) => ({ t, p: shooterAt(t), v: [0, 0, -200], q: north, sent: 90_000 + t });
const shooter = { aircraft: 'f15', p: shooterAt(3900), v: [0, 0, -200], sent: 90_000 + 3900 };

test('nez de l\'avion : -z tourné par l\'orientation', () => {
    assert.deepEqual(forward([0, 0, 0, 1]).map((x) => x + 0), [0, 0, -1]);
    const east = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2).toArray();
    const f = forward(east);
    assert.ok(Math.abs(f[0] - 1) < 1e-9 && Math.abs(f[2]) < 1e-9, `vers l'est : ${f}`);
});

test('coup honnête accepté ; inventé, trop loin, hors de l\'axe, hors du temps, sans tir, tireur ailleurs : refusé', () => {
    const track = victimTrack(), now = 4000, firingAt = 3900;
    const check = (hit, more = {}) => checkGunHit({ hit, shooter, track, now, firingAt, ...more });
    assert.equal(check(honest(3950)), null, 'honnête');
    assert.equal(check({ t: 3950 }), 'coup sans géométrie', 'coup sans géométrie (ancienne version, inventé)');
    assert.equal(check({ ...honest(3950), p: [0, 1000, -0.2 * 3950 + 9000] }, { shooter: { ...shooter, p: [0, 1000, -0.2 * 3900 + 9000] } }), 'trop loin pour le canon');
    const away = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2).toArray();
    assert.equal(check({ ...honest(3950), q: away }), 'cible hors de l\'axe du canon');
    assert.equal(check(honest(-2000)), 'instant invraisemblable');
    assert.equal(check(honest(3950), { firingAt: null }), 'tireur qui ne tirait pas');
    assert.equal(check(honest(3950), { firingAt: -1000 }), 'tireur qui ne tirait pas', 'dernier tir il y a 5 s');
    assert.equal(check({ ...honest(3950), p: [500, 1000, -0.2 * 3950 + 100] }), 'tireur ailleurs que là où il vole');
    assert.equal(check(honest(3950), { shooter: { ...shooter, aircraft: 'c172' } }), 'tireur sans canon');
});

test('missile : seulement s\'il a été tiré sur nous il y a moins d\'une minute, éclats bornés ; cadence du canon', () => {
    assert.equal(checkMissileHit({ zones: 13, aamAt: 1000, now: 20_000 }), null);
    assert.equal(checkMissileHit({ zones: 13, aamAt: null, now: 20_000 }), 'aucun missile tiré sur nous');
    assert.equal(checkMissileHit({ zones: 13, aamAt: 1000, now: 90_000 }), 'aucun missile tiré sur nous');
    assert.equal(checkMissileHit({ zones: 25, aamAt: 1000, now: 20_000 }), 'trop d\'éclats');
    const rate = new HitRate();
    for (let i = 0; i < 10; i++) assert.ok(rate.allow('a', 10, 1000 + i * 50));
    assert.equal(rate.allow('a', 10, 1500), false, '110 coups en 0,5 s');
    assert.ok(rate.allow('a', 10, 2600), 'une seconde plus tard');
});

test('Multiplayer : le coup honnête fait des dégâts, le coup inventé est ignoré et compté comme suspect', () => {
    const real = globalThis.setInterval;
    globalThis.setInterval = () => 0;
    const m = new Multiplayer();
    globalThis.setInterval = real;
    m.code = 'ABC123';
    const base = performance.now() - 5000;   // (notre horloge : trajectoire des 5 dernières secondes)
    for (let t = 0; t <= 5000; t += 50) m.track.record(base + t, { x: 0, y: 1000, z: -0.2 * t });
    const hits = [], suspects = [];
    m.addEventListener('hit', (e) => hits.push(e.detail));
    m.addEventListener('suspect', (e) => suspects.push(e.detail));
    const send = (id, data) => m._onMessage(`esme-fs/v2/ABC123/${id}`, Buffer.from(JSON.stringify(data)));
    const SHOOTER = 'tireur0001', CHEAT = 'tricheur01';
    let n = 1;
    // Le tireur publie son état (F-15, il tire), puis son coup
    send(SHOOTER, { n: n++, sent: 90_000 + 4800, name: 'Tireur', a: 'f15', f: 1, p: shooterAt(4800), v: [0, 0, -200], q: north });
    send(SHOOTER, { n, sent: 90_000 + 4850, hit: { to: m.id, z: ['f', 'c'], k: 'g', t: base + 4750, p: shooterAt(4850), v: [0, 0, -200], q: north } });
    assert.equal(hits.length, 1, `coup honnête : ${JSON.stringify(suspects)}`);
    // Le tricheur, au parking à 20 km, envoie des coups sans géométrie, puis avec une géométrie inventée
    send(CHEAT, { n: 1, sent: 5000, name: 'Tricheur', a: 'f15', f: 1, p: [20_000, 0, 0], v: [0, 0, 0], q: north });
    send(CHEAT, { n: 2, sent: 5010, hit: { to: m.id, z: ['c', 'c', 'c'] } });
    send(CHEAT, { n: 3, sent: 5020, hit: { to: m.id, z: ['c'], k: 'g', t: base + 4900, p: shooterAt(4900), v: [0, 0, -200], q: north } });
    send(CHEAT, { n: 4, sent: 5030, hit: { to: m.id, z: ['c'], k: 'a' } });
    assert.equal(hits.length, 1, 'aucun dégât du tricheur');
    assert.deepEqual(suspects.map((s) => s.reason), ['coup sans géométrie', 'tireur ailleurs que là où il vole', 'aucun missile tiré sur nous']);
    assert.equal(m.suspects.get(CHEAT).count, 3);
});
