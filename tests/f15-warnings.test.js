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

// --- US-183 (V1, décision de Milan du 22/12/2026) : voix d'alarme livrée en fichiers son ------------------------------
// Avant : les phrases sans enregistrement du F-15 étaient calculées en vol par la voix Piper en_GB-jenny_dioco-medium
// (RadioVoices.synthesize : modèle de 60 Mo dans le fichier, ~60 à 130 Mo réels, chargé à chaque vol en F-15). Maintenant :
// fichiers calculés une fois par tools/alarmes-f15-voix.mjs, même texte, même voix, même débit, même niveau.
const { readFileSync, existsSync } = await import('node:fs');
const { PHRASES, VOICE_KEYS, ALARM_VOICE, VOICE_RATE, VOICE_RMS, VOICE_PEAK, RECORDED, voiceFile } = await import('../js/F15Phrases.js');
const root = new URL('../', import.meta.url);

// Échantillons d'un WAV PCM 16 bits mono (en-tête de 44 octets, celui de tools/alarmes-f15-voix.mjs)
function readWav(path) {
    const b = readFileSync(new URL(path, root));
    assert.equal(b.toString('ascii', 0, 4), 'RIFF');
    assert.equal(b.readUInt16LE(20), 1, 'PCM');
    const channels = b.readUInt16LE(22), rate = b.readUInt32LE(24), bits = b.readUInt16LE(34);
    const samples = new Float32Array((b.length - 44) / 2);
    for (let i = 0; i < samples.length; i++) samples[i] = b.readInt16LE(44 + i * 2) / 32767;
    return { channels, rate, bits, samples };
}

test('voix d\'alarme du F-15 : chaque phrase sans enregistrement a son fichier son, même texte et même voix que le jeu, au niveau de la voix calculée', () => {
    const manifest = JSON.parse(readFileSync(new URL('tools/alarmes-f15-voix.json', root), 'utf8'));
    assert.deepEqual(manifest.voix, ALARM_VOICE, 'fichiers calculés avec la voix d\'alarme du jeu (modèle, locuteur, débit)');
    assert.deepEqual(VOICE_KEYS, Object.keys(PHRASES).filter((k) => !RECORDED[k]));
    assert.equal(VOICE_KEYS.length, 12);
    for (const key of VOICE_KEYS) {
        const entry = manifest.fichiers[key];
        assert.ok(entry, `${key} : fichier calculé`);
        assert.equal(entry.texte, PHRASES[key].text, `${key} : même phrase que le jeu (sinon : node tools/alarmes-f15-voix.mjs)`);
        for (const ext of ['wav', 'ogg', 'm4a']) assert.ok(existsSync(new URL(`asset/sounds/f15/${voiceFile(key)}.${ext}`, root)), `${key}.${ext}`);
        const { channels, rate, bits, samples } = readWav(`asset/sounds/f15/${voiceFile(key)}.wav`);
        assert.deepEqual([channels, rate, bits], [1, 22050, 16], `${key} : mono 16 bits à la fréquence du modèle`);
        const duration = samples.length / rate;
        assert.ok(Math.abs(duration - entry.duree_s) < 0.01, `${key} : durée ${duration}`);
        assert.ok(duration > 0.3 && duration < 5, `${key} : ${duration} s de parole`);
        let peak = 0, sum = 0;
        for (const v of samples) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
        const rms = Math.sqrt(sum / samples.length);
        assert.ok(peak <= VOICE_PEAK + 1e-4, `${key} : crête ${peak}`);
        assert.ok(rms <= VOICE_RMS + 1e-4 && (rms > VOICE_RMS * 0.98 || peak > VOICE_PEAK - 1e-3), `${key} : niveau efficace ${rms}, crête ${peak}`);
    }
});

// État de vol d'un F-15 qui pique vers le sol (PULL UP), réacteurs en marche, sans dégâts
function diving() {
    return {
        powered: true, airborne: true, crashed: false, position: { x: 0, y: 300, z: 0 }, velocity: { x: 0, y: -120, z: -150 },
        ground: () => 0, wheelHeight: 0, speed: 190, g: 1, mass: 15000, mach: 0.6, gear: 0, speedbrake: 0, canopy: 0,
        fuelKg: 5000, engines: [{ running: true, n2: 95 }, { running: true, n2: 95 }], systemWarnings: {}, jfsLow: false,
        damage: { fire: [0, 0], engines: [100, 100], tail: 0, wings: [0, 0], structure: 100 },
    };
}

test('alarme du F-15 en vol : aucune phrase calculée par la voix de synthèse (aucun modèle chargé pour les alarmes)', () => {
    let calls = 0;
    const voices = { synthesize: async () => { calls++; return null; }, mode: 'neural', status: { state: 'ready' } };
    const w = new F15Warnings({ voices });
    for (let i = 0; i < 40; i++) w.update(0.1, diving());
    assert.equal(w.alarms.pullUp, true, 'PULL UP allumé');
    assert.equal(calls, 0, 'RadioVoices.synthesize jamais appelé');
});

test('phrase d\'alarme sans enregistrement : son fichier joué, au même débit, dans la bande du casque', async () => {
    const { SAMPLE_FILES } = await import('../js/F15Warnings.js');
    for (const key of VOICE_KEYS) assert.ok(SAMPLE_FILES.includes(voiceFile(key)), `${voiceFile(key)} chargé avec les sons du F-15`);
    const started = [];
    const node = () => ({ connect: (n) => n, gain: { value: 1 } });
    const ctx = {
        state: 'running',
        createBufferSource: () => {
            const s = { playbackRate: { value: 1 }, connect(n) { s.to = n; return n; }, start() { started.push(s); }, stop() {} };
            return s;
        },
        createGain: () => { const g = node(); g.connect = (n) => { g.to = n; return n; }; return g; },
    };
    const w = new F15Warnings();
    w._audio = ctx;
    w._out = node();
    w._voiceIn = node();
    const buffer = { duration: 1.2 };
    w._samples.set(voiceFile('pullUp'), buffer);
    w._say('pullUp');
    assert.equal(started.length, 1, 'une lecture');
    assert.equal(started[0].buffer, buffer, 'fichier de la phrase');
    assert.equal(started[0].playbackRate.value, VOICE_RATE);
    assert.equal(started[0].to.to, w._voiceIn, 'par le gain, dans la bande du casque');
    assert.equal(w._speaking.key, 'pullUp');
});
