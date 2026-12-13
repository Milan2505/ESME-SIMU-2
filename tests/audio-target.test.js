// Cibles des AudioParam (js/AudioTarget.js, lot 12) : setTargetAtTime vers la cible déjà en cours ne change pas la
// courbe (approche exponentielle sans mémoire) : il n'est envoyé au fil audio que si la cible ou la constante de temps
// change (comparaison exacte), et de nouveau après toute autre automatisation du paramètre (forgetTarget).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTarget, setValue, forgetTarget } from '../js/AudioTarget.js';

// AudioParam factice : relève les appels
const param = () => {
    const calls = [];
    return {
        calls,
        setTargetAtTime: (value, time, constant) => calls.push(['target', value, time, constant]),
        setValueAtTime: (value, time) => calls.push(['value', value, time]),
    };
};

test('même cible et même constante de temps : un seul envoi', () => {
    const p = param();
    setTarget(p, 0.5, 1, 0.08);
    setTarget(p, 0.5, 1.02, 0.08);
    setTarget(p, 0.5, 1.04, 0.08);
    assert.deepEqual(p.calls, [['target', 0.5, 1, 0.08]]);
});

test('cible ou constante de temps différente, même d\'un rien : envoyée', () => {
    const p = param();
    setTarget(p, 0.5, 1, 0.08);
    setTarget(p, 0.5 + 1e-12, 1.02, 0.08);
    setTarget(p, 0.5 + 1e-12, 1.04, 0.1);
    assert.equal(p.calls.length, 3);
});

test('chaque paramètre a sa propre cible', () => {
    const a = param(), b = param();
    setTarget(a, 0, 1, 0.1);
    setTarget(b, 0, 1, 0.1);
    assert.equal(a.calls.length, 1);
    assert.equal(b.calls.length, 1);
});

test('après une autre automatisation (forgetTarget) : la même cible est renvoyée', () => {
    const p = param();
    setTarget(p, 1, 1, 0.1);
    forgetTarget(p);   // (ex. cancelScheduledValues puis rampe)
    setTarget(p, 1, 1.1, 0.1);
    assert.equal(p.calls.length, 2);
});

test('valeur fixe (setValueAtTime) : envoyée seulement si elle change, distincte d\'une cible', () => {
    const p = param();
    setValue(p, 3, 1);
    setValue(p, 3, 1.02);
    assert.equal(p.calls.length, 1);
    setTarget(p, 3, 1.04, 0.1);   // approche, pas valeur fixe : envoyée
    setValue(p, 3, 1.06);         // valeur fixe après une approche : envoyée
    assert.deepEqual(p.calls.map((c) => c[0]), ['value', 'target', 'value']);
});

test('valeur refusée par le paramètre (exception) : rien de retenu', () => {
    let fail = true;
    const calls = [];
    const p = { setTargetAtTime: (v) => { if (fail) throw new TypeError('non fini'); calls.push(v); } };
    assert.throws(() => setTarget(p, 0.2, 1, 0.1));
    fail = false;
    setTarget(p, 0.2, 1.1, 0.1);
    assert.deepEqual(calls, [0.2]);
});

// Sons du F-15 et du R44 hors de leur appareil (appelés à chaque image avec un volume nul) : après un premier appel muet,
// les suivants aux mêmes entrées n'envoient plus rien ; un changement d'entrée qui compte, ou le retour du son, renvoie
// les cibles
const quietSound = async (file, name) => {
    globalThis.window ??= { addEventListener() {}, matchMedia: () => ({ matches: false }) };
    globalThis.document ??= { addEventListener() {}, createElement: () => ({}) };
    const Sound = (await import(file))[name];
    const sound = new Sound();
    const sets = [];
    sound._audio = { currentTime: 0 };
    sound._loops = new Proxy({}, { get: (loops, key) => (loops[key] ??= { set: (...args) => sets.push([key, ...args]) }) });
    sound._overspeed = { gain: { setTargetAtTime: (...args) => sets.push(['overspeed', ...args]) } };   // (tonalité de survitesse du R44, lot 14)
    sound.play = (shot) => sets.push(['play', shot]);
    return { sound, sets };
};

test('F-15 muet : un seul envoi tant que régimes et JFS ne changent pas, puis de nouveau au changement', async () => {
    const { sound, sets } = await quietSound('../js/JetSound.js', 'JetSound');
    const state = (n2, jfs = false, speed = 50) => ({ engines: [{ n2, ab: 0 }, { n2, ab: 0 }], jfs, jfsLevel: jfs ? 1 : 0, speed, aoaWarning: false, gearMoving: false });
    sound.update(state(70), 1);            // en vol, son audible
    const audible = sets.length;
    assert.ok(audible > 0);
    sound.update(state(70), 0);            // sortie du F-15 : fondu vers zéro, envoyé
    assert.ok(sets.length > audible);
    assert.ok(sets.slice(audible).every(([, gain]) => gain === 0), 'gains nuls');
    const quiet = sets.length;
    sound.update(state(70, false, 120), 0);   // (vitesse : sans effet à volume nul)
    sound.update(state(70), 0);
    assert.equal(sets.length, quiet, 'mêmes entrées : rien d\'envoyé');
    sound.update(state(60), 0);            // régime changé : nouvelles vitesses de lecture
    assert.ok(sets.length > quiet);
});

test('F-15 muet : le JFS arrêté pendant le silence n\'est pas rejoué au retour du son', async () => {
    const { sound, sets } = await quietSound('../js/JetSound.js', 'JetSound');
    const state = (jfs) => ({ engines: [{ n2: 20, ab: 0 }], jfs, jfsLevel: jfs ? 1 : 0, speed: 0, aoaWarning: false, gearMoving: false });
    sound.update(state(true), 1);
    assert.deepEqual(sets.filter(([k]) => k === 'play').map(([, s]) => s), ['jfs-startup']);
    sound.update(state(false), 0);
    sound.update(state(false), 0);
    sound.update(state(false), 1);
    assert.deepEqual(sets.filter(([k]) => k === 'play').map(([, s]) => s), ['jfs-startup'], 'pas de bruit d\'arrêt rejoué');
});

test('R44 muet : un seul envoi tant que régimes et vitesse ne changent pas', async () => {
    const { sound, sets } = await quietSound('../js/R44Sound.js', 'R44Sound');
    const state = (rotorRpm, speed = 0) => ({ engineRpm: rotorRpm * 6.6625, running: rotorRpm > 240, cranking: false, rotorRpm, load: 0, slap: 0, speed, horn: false });
    sound.update(state(400, 30), 1);
    const audible = sets.length;
    sound.update(state(0), 0);
    assert.ok(sets.length > audible);
    const quiet = sets.length;
    sound.update(state(0), 0);
    sound.update(state(0), 0);
    assert.equal(sets.length, quiet);
    sound.update(state(0, 10), 0);         // vitesse : vitesse de lecture du vent
    assert.ok(sets.length > quiet);
});
