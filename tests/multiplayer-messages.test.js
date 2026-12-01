// Multijoueur (js/Multiplayer.js) : messages des relais publics qui ne sont pas des objets, ou qui font échouer un
// écouteur, ignorés sans erreur (audit du 30/11/2026 : l'erreur remontait dans mqtt, qui cessait de lire ce relais)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const listen = { addEventListener() {} };
globalThis.window ??= listen;
globalThis.document ??= { ...listen, hidden: false };
const { Multiplayer } = await import('../js/Multiplayer.js');

const OTHER = 'abcdefgh12';
const bytes = (text) => Buffer.from(text);
// (pulsation du multijoueur, setInterval : non lancée, le test se terminerait jamais)
function create() {
    const real = globalThis.setInterval;
    globalThis.setInterval = () => 0;
    try {
        return new Multiplayer();
    } finally {
        globalThis.setInterval = real;
    }
}

test('salon : null, nombre, chaîne, tableau ignorés sans erreur ; une vraie annonce est toujours lue', () => {
    const m = create();
    for (const payload of ['null', '42', '"texte"', '[1,2]']) {
        assert.doesNotThrow(() => m._onMessage(`esme-fs/v2/salon/${OTHER}`, bytes(payload)), payload);
    }
    assert.equal(m.lobby.size, 0);
    m._onMessage(`esme-fs/v2/salon/${OTHER}`, bytes(JSON.stringify({ host: 'Alice', n: 2, s: 1 })));
    assert.equal(m.lobby.get(OTHER)?.host, 'Alice');
});

test('partie : contenus qui ne sont pas des objets ignorés sans erreur', () => {
    const m = create();
    m.code = 'ABC123';
    for (const payload of ['null', '7', '[]']) {
        assert.doesNotThrow(() => m._onMessage(`esme-fs/v2/ABC123/${OTHER}`, bytes(payload)), payload);
    }
});

// Audit du 30/11/2026, bugs 47 et 48 : équipe lue dans un objet ordinaire ('__proto__' accepté), orientation jamais
// normalisée (avion déformé)
test('état reçu : quaternion normalisé (ou rejeté), équipe seulement b ou r', () => {
    const m = create();
    m.code = 'ABC123';
    const send = (extra) => m._onMessage(`esme-fs/v2/ABC123/${OTHER}`, bytes(JSON.stringify({ p: [0, 100, 0], q: [0, 0, 0, 1], v: [0, 0, 0], ...extra })));
    send({ q: [0, 0, 0, 1.2], tm: '__proto__' });
    const player = m.players.get(OTHER);
    assert.ok(Math.abs(Math.hypot(...player.q) - 1) < 1e-9, `norme ${Math.hypot(...player.q)}`);
    assert.equal(player.team, null);
    send({ tm: 'constructor' });
    assert.equal(m.players.get(OTHER).team, null);
    send({ tm: 'b' });
    assert.equal(m.players.get(OTHER).team, 'bleu');
    m.players.clear();
    send({ q: [0, 0, 0, 0] });
    assert.equal(m.players.size, 0, 'quaternion nul : message ignoré');
});

// Audit du 30/11/2026, bug 44 : après R ou un crash, la vitesse envoyée était lissée sur la téléportation
test('téléportation : vitesse envoyée remise à zéro', () => {
    const m = create();
    m.code = 'ABC123';
    m._send = () => {};
    const object = { position: { x: 0, y: 100, z: 0, toArray() { return [this.x, this.y, this.z]; } }, quaternion: { toArray: () => [0, 0, 0, 1] } };
    const realNow = performance.now;
    let now = 1000;
    performance.now = () => now;
    try {
        m.update(object, 0.5, { spawns: 1 });
        now += 100; object.position.x += 5;   // 50 m/s
        m.update(object, 0.5, { spawns: 1 });
        assert.ok(m._velocity[0] > 10);
        now += 100; object.position.x = 9000;   // touche R : nouveau départ à 9 km
        m.update(object, 0.5, { spawns: 2 });
        assert.deepEqual(m._velocity, [0, 0, 0]);
    } finally {
        performance.now = realNow;
    }
});
