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

test('partie : contenus qui ne sont pas des objets ignorés ; erreur d\'un écouteur retenue', () => {
    const m = create();
    m.code = 'ABC123';
    for (const payload of ['null', '7', '[]']) {
        assert.doesNotThrow(() => m._onMessage(`esme-fs/v2/ABC123/${OTHER}`, bytes(payload)), payload);
    }
});
