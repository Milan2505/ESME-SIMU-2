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

// Audit du 01/12/2026 : joueur malveillant sur un relais public (n'importe qui peut publier sur le sujet d'une partie)
const CODE = 'ABC234';
const state = (extra = {}) => ({ name: 'Bob', p: [0, 500, 0], q: [0, 0, 0, 1], v: [50, 0, 0], ...extra });
const idOf = (i) => `id${String(i).padStart(8, '0')}`;
function inGame({ host = false } = {}) {
    const m = create();
    m.code = CODE;
    m._joined = true;
    m.isHost = host;
    m.map = 'campagne';
    return m;
}
const send = (m, id, data) => m._onMessage(`esme-fs/v2/${CODE}/${id}`, bytes(typeof data === 'string' ? data : JSON.stringify(data)));

test('positions et vitesses hors bornes refusées (plus de NaN chez les autres joueurs)', () => {
    const m = inGame();
    send(m, OTHER, state({ p: [1.7e308, 0, 0], v: [1.7e308, 0, 0] }));
    send(m, OTHER, state({ v: [0, 0, 5000] }));
    assert.equal(m.players.size, 0);
    send(m, OTHER, state());
    assert.equal(m.players.size, 1);
});

test('créateur usurpé : ni fermeture de la partie, ni rechargement sur une autre carte une fois dedans', () => {
    const m = inGame();
    const events = [];
    for (const type of ['closed', 'map']) m.addEventListener(type, () => events.push(type));
    send(m, OTHER, state({ o: 1, n: 1 }));                 // vrai créateur, entendu le premier
    send(m, 'mechant0001', state({ o: 1, cr: 'mer', n: 1 }));
    send(m, 'mechant0001', { close: true, n: 2 });
    assert.equal(m.code, CODE, 'toujours dans la partie');
    assert.equal(m.players.get('mechant0001').owner, false, 'pas reconnu créateur');
    assert.deepEqual(events, []);
    // Le vrai créateur ferme : accepté
    send(m, OTHER, { close: true, n: 2 });
    assert.deepEqual(events, ['closed']);
    // Nous sommes le créateur : personne d'autre ne ferme
    const host = inGame({ host: true });
    send(host, 'mechant0001', state({ o: 1, n: 1 }));
    send(host, 'mechant0001', { close: true, n: 2 });
    assert.equal(host.code, CODE);
});

test('plafond de joueurs, débit par joueur, taille des messages, radio vide', () => {
    const m = inGame();
    for (let i = 0; i < 200; i++) send(m, idOf(i), state());
    assert.equal(m.players.size, 16, 'pas plus de MAX_PLAYERS avions');
    // Un joueur qui inonde : la plupart de ses messages sont ignorés
    const flood = inGame();
    let missiles = 0;
    flood.addEventListener('missile', () => missiles++);
    send(flood, OTHER, state({ n: 1 }));
    for (let i = 0; i < 500; i++) send(flood, OTHER, { n: i + 2, missile: { p: [0, 100, 0], v: [0, 0, 300], t: [0, 0, 3000] } });
    assert.ok(missiles <= 8, `missiles acceptés : ${missiles}`);
    // Message trop gros : ignoré
    const big = inGame();
    send(big, OTHER, JSON.stringify(state({ name: 'x'.repeat(10000) })));
    assert.equal(big.players.size, 0);
    // Radio sans texte lisible : ignorée
    const radio = inGame();
    let atc = 0;
    radio.addEventListener('atc', () => atc++);
    send(radio, OTHER, state({ n: 1 }));
    for (const s of ['', '   ', '...', '1234']) send(radio, OTHER, { atc: { f: 'tower', w: 'pilot', t: 'x', s, l: 'fr' } });
    send(radio, OTHER, { atc: { f: 'tower', w: 'pilot', t: 'x', s: 'Aix Tour, bonjour', l: 'fr' } });
    assert.equal(atc, 1);
});

// Lot 3, 03/12/2026 : météo réelle en multijoueur, le METAR brut du créateur part avec son état ; le vent de la partie
// en est tiré chez les autres (simulator.js, sharedMetar -> Wind.setShared)
test('météo réelle : METAR brut envoyé (borné), seulement en météo réelle ; reçu chez les autres', async () => {
    const { Wind } = await import('../js/Wind.js');
    const { parseMetar, metarToWeather } = await import('../js/Metar.js');
    const m = create();
    m.code = 'ABC123';
    m._send = () => {};
    const object = { position: { x: 0, y: 100, z: 0, toArray() { return [this.x, this.y, this.z]; } }, quaternion: { toArray: () => [0, 0, 0, 1] } };
    const RAW = 'LFML 031200Z 31018G28KT 9999 FEW040 14/02 Q1021';
    m.update(object, 0.5, { weather: 'reel', metar: RAW });
    assert.equal(m._state.mt, RAW);
    m.update(object, 0.5, { weather: 'beau', metar: RAW });
    assert.equal(m._state.mt, undefined, 'météo préréglée : pas de METAR');
    m.update(object, 0.5, { weather: 'reel', metar: 'X'.repeat(5000) });
    assert.equal(m._state.mt.length, 200);
    // Chez un autre joueur : METAR lu, bornes appliquées
    const other = create();
    other.code = 'ABC123';
    other._onMessage(`esme-fs/v2/ABC123/${OTHER}`, Buffer.from(JSON.stringify({ n: 1, name: 'Créateur', o: 1, w: 'reel', mt: RAW, p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] })));
    const host = other.players.get(OTHER);
    assert.equal(host.metar, RAW);
    // Vent de la partie : celui de son METAR (310° 18 kt, rafales 28)
    const wind = new Wind();
    wind.setShared(metarToWeather(parseMetar(host.metar), {}, {}).metar);
    assert.equal(wind.metarBase, 310);
    assert.equal(wind.knots, 18);
    assert.equal(wind.gust, 28);
});
