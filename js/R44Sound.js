// Sons du Robinson R44, comme JetSound.js pour le F-15 : enregistrements du projet FlightGear R44 (BaBoOn, GPL-2.0,
// voir asset/sounds/LICENSE.txt), boucles mélangées selon l'état de l'appareil :
// - moteur (Lycoming à pistons) : hauteur selon le régime, plus fort sous charge ; version entendue de la cabine ;
// - rotor : battement des pales (« wop-wop »), hauteur selon le régime du rotor, plus marqué sous forte traction et en
//   descente (claquement des pales dans leur propre sillage) ; version de la cabine ;
// - démarreur (boucle, cabine ou extérieur), vent sur la verrière, klaxon de bas régime rotor (alarme, non étouffé) ;
// - avertisseur de survitesse du rotor (lot 14, E6 ; POH R44 II p. 3-11, relu : modulation aiguë / grave dans le casque
//   quand le rotor approche les 108 %) : synthétisé (aucun enregistrement), non étouffé ;
// - contact rotor-mât (D41 de docs/lot-14-r44.md, décision de Milan du 11/12/2026) : coups sourds, un par tour du rotor
//   (le moyeu qui frappe le mât), avant la rupture du mât ; synthétisés, volume selon l'avertissement du modèle
//   (HeliModel.mastContact, 0 -> 1) ;
// - pales dans la poutre de queue (US-153, décision de Milan du 19/12/2026) : au contact, choc métallique (trois coups de
//   pale, comme les trois marques de l'épave de G-OUEL, AAIB 5/2005 p. 108) et rotor anticouple arraché qui s'emballe
//   puis se tait ; ensuite, rotor déséquilibré : coups sourds, un par tour (comme le contact rotor-mât) ; synthétisés ;
// // - bruits ponctuels : déclic des interrupteurs, portes.
// Fournit aussi les R44 des autres joueurs, placés dans l'espace (distance, gauche/droite, Doppler).

import { sharedAudioContext, audioOutput, loadSound } from './AudioUnlock.js';
import { setTarget } from './AudioTarget.js';
import { seededRandom } from './Random.js';

const DIR = 'asset/sounds/r44/';
const NAMES = ['engine', 'engine-internal', 'rotor', 'rotor-internal', 'starter-inside', 'starter-outside', 'low-rpm-horn',
    'wind', 'click', 'starter', 'door-open', 'door-close'];
const SOUND_SPEED = 343;
const CABIN_CUTOFF = 3200, OUTSIDE_CUTOFF = 20000;
const ENGINE_REF = 2665;              // régime (tr/min) de l'enregistrement du moteur
const ROTOR_REF = 400;                // … du rotor
// Avertisseur de survitesse : deux tons alternés (Hz), cadence (alternances par seconde), volume ; non relus (le POH dit
// seulement « high/low tone » dans le casque)
const OVERSPEED_TONE = { high: 1100, low: 700, rate: 4, gain: 0.25 };
// Coup du moyeu contre le mât : sinusoïde grave amortie et souffle bref, un par tour du rotor à ROTOR_REF (boucle lue à la
// vitesse du régime) ; fréquence (Hz), amortissement (s), volume : non relus (aucun enregistrement, aucune source)
const MAST_KNOCK = { frequency: 70, decay: 0.03, noise: 0.35, gain: 0.9 };
// Pales dans la poutre (US-153) : coups de pale (instants, s ; un passage de pale à ~64 % de régime : 0,117 s), bruit
// métallique (partiels, Hz, et leur amortissement, s), rotor anticouple arraché (sifflement de la boîte qui descend de
// whine[0] à whine[1] Hz en whineTime s) ; volume du choc et des coups du rotor déséquilibré après (part de MAST_KNOCK.gain).
// Valeurs non relues (aucun enregistrement, aucune source). Bruit tiré à graine fixe (seed) : même son à chaque chargement,
// et tests/r44-pales-poutre.test.js qui ne dépend plus du hasard (avec Math.random, il échouait 5 fois sur 100) ; son
// synthétisé par morceaux de chunk s, un par image (boomStrikeSynth)
const BOOM_STRIKE = { hits: [0, 0.117, 0.234], partials: [[180, 0.3], [410, 0.22], [1130, 0.15], [2370, 0.1], [3900, 0.06]],
    noise: 0.08, whine: [420, 60], whineTime: 1.6, length: 2, gain: 1, unbalanced: 0.5, seed: 153, chunk: 0.1 };

// Boucle d'un tour de rotor (60 / ROTOR_REF s) qui commence par un coup sourd (contact rotor-mât)
function mastKnockBuffer(audio) {
    const rate = audio.sampleRate, length = Math.round(rate * 60 / ROTOR_REF);
    const buffer = audio.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    const { frequency, decay, noise } = MAST_KNOCK;
    for (let i = 0; i < length; i++) {
        const t = i / rate;
        data[i] = Math.exp(-t / decay) * Math.sin(2 * Math.PI * frequency * t) + noise * Math.exp(-t / (decay / 4)) * (Math.random() * 2 - 1);
    }
    return buffer;
}

// Choc des pales dans la poutre (US-153) : coups de pale (bruit et partiels métalliques amortis), puis sifflement du rotor
// anticouple arraché qui descend et s'éteint. Synthèse par morceaux : step(n) calcule les n échantillons suivants et rend
// vrai une fois le son fini (R44Sound la répartit sur les images, BOOM_STRIKE.chunk par image). Chaque partiel est un
// oscillateur amorti du second ordre, y(n+1) = 2 r cos ω y(n) - r² y(n-1) (exact au calcul flottant près), commun aux
// trois coups (somme de solutions de la même récurrence : chaque coup ajoute ses deux premières valeurs à son départ) ;
// enveloppes par produit ; bruit d'un coup plus tiré une fois tombé sous 1e-7. Avant (relecture du 19/12/2026) : tout le
// son d'un coup au chargement du R44, sur le fil principal (y compris en vol, quand un R44 d'un autre joueur arrive), une
// exponentielle et un sinus par échantillon, par coup et par partiel : ~110 ms à 48 kHz. Même son (écart < 1e-4 :
// tests/r44-pales-poutre.test.js)
function boomStrikeSynth(audio, random = seededRandom(BOOM_STRIKE.seed)) {
    const rate = audio.sampleRate, length = Math.round(rate * BOOM_STRIKE.length);
    const buffer = audio.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    const { hits, partials, noise, whine, whineTime } = BOOM_STRIKE;
    // Partiels : level 0,35 e^(-u/d) sin 2π f u pour chaque coup (u = t - at ; un coup sonne dès t ≥ at)
    const count = partials.length, strikes = hits.length;
    const c = new Float64Array(count), r2 = new Float64Array(count), previous = new Float64Array(count), current = new Float64Array(count);
    partials.forEach(([f, d], j) => {
        const r = Math.exp(-1 / (rate * d));
        c[j] = 2 * r * Math.cos(2 * Math.PI * f / rate);
        r2[j] = r * r;
    });
    const start = new Int32Array(strikes), envelope = new Float64Array(strikes);
    hits.forEach((at, k) => {
        let i = Math.max(0, Math.ceil(at * rate) - 1);
        while (i / rate - at < 0) i++;
        start[k] = i;
    });
    // (coup k qui commence à l'échantillon i : ses partiels ajoutés aux oscillateurs, son bruit)
    const begin = (k, i) => {
        const level = 1 - 0.2 * k, u0 = i / rate - hits[k];
        envelope[k] = level * Math.exp(-u0 / noise);
        partials.forEach(([f, d], j) => {
            const value = (u) => level * 0.35 * Math.exp(-u / d) * Math.sin(2 * Math.PI * f * u);
            previous[j] += value(u0 - 1 / rate);
            current[j] += value(u0);
        });
    };
    const noiseStep = Math.exp(-1 / (rate * noise));
    // Sifflement : fréquence f0 e^(-t/τ), phase 2π f0 τ (1 - e^(-t/τ)) ; signe du sinus (onde carrée), éteint à whineTime
    const tau = whineTime / Math.log(whine[0] / whine[1]), whineStep = Math.exp(-1 / (rate * tau)), whineTurns = whine[0] * tau;
    const whineEnd = Math.min(length, Math.ceil(whineTime * rate));
    let whineDecay = 1, next = 0;
    const step = (samples) => {
        const end = Math.min(length, next + samples);
        for (let i = next; i < end; i++) {
            let v = 0;
            for (let k = 0; k < strikes; k++) {
                if (i < start[k]) continue;
                if (i === start[k]) begin(k, i);
                const e = envelope[k];
                if (e < 1e-7) continue;
                v += e * (random() * 2 - 1);
                envelope[k] = e * noiseStep;
            }
            for (let j = 0; j < count; j++) {
                const y = current[j];
                v += y;
                current[j] = c[j] * y - r2[j] * previous[j];
                previous[j] = y;
            }
            if (i < whineEnd) {
                // (signe de sin(2π x), x = f0 τ (1 - e^(-t/τ)) ≥ 0 : + sur la première moitié de chaque tour, - sur la seconde)
                const t = i / rate, turn = whineTurns * (1 - whineDecay), part = turn - Math.floor(turn);
                v += 0.3 * (1 - t / whineTime) * (part === 0 || part === 0.5 ? 0 : part < 0.5 ? 1 : -1) * Math.min(1, t / 0.05);
                whineDecay *= whineStep;
            }
            data[i] = v / 3;
        }
        next = end;
        return next >= length;
    };
    return { buffer, step };
}
// Tout le son d'un coup (tests, mesures)
function boomStrikeBuffer(audio, random) {
    const synth = boomStrikeSynth(audio, random);
    synth.step(Infinity);
    return synth.buffer;
}

class Loop {
    constructor(audio, buffer, output) {
        this.source = audio.createBufferSource();
        this.gain = audio.createGain();
        this.source.buffer = buffer;
        this.source.loop = true;
        this.gain.gain.value = 0;
        this.source.connect(this.gain).connect(output);
        this.source.start(0, Math.random() * buffer.duration);
    }

    // (envoyés seulement s'ils changent : même courbe, voir AudioTarget.js)
    set(gain, rate, now, time = 0.1) {
        setTarget(this.gain.gain, gain, now, time);
        setTarget(this.source.playbackRate, Math.max(0.05, rate), now, time);
    }

    stop() {
        this.source.stop();
    }
}

// Mélange : gains et vitesses de lecture des boucles
function mix({ engineRpm = 0, running = false, rotorRpm = 0, load = 0.4, slap = 0, cabin = false }) {
    const engine = Math.min(1, engineRpm / ENGINE_REF);
    const rotor = Math.min(1.2, rotorRpm / ROTOR_REF);
    const engineGain = (running ? 0.35 + 0.55 * engine * (0.6 + 0.4 * load) : 0.12 * engine);
    const rotorGain = Math.min(1, rotor * rotor * 1.1) * (0.55 + 0.35 * load + 0.5 * slap);
    return {
        engine: { gain: cabin ? 0 : engineGain * 0.8, rate: 0.35 + 0.7 * engine },
        engineInside: { gain: cabin ? engineGain * 0.7 : 0, rate: 0.35 + 0.7 * engine },
        rotor: { gain: cabin ? 0 : rotorGain, rate: 0.2 + 0.85 * rotor },
        rotorInside: { gain: cabin ? rotorGain * 0.75 : 0, rate: 0.2 + 0.85 * rotor },
    };
}

// R44 d'un autre joueur
class RemoteR44 {
    constructor(audio, buffers, output, listener) {
        this._audio = audio;
        this._listener = listener;
        this._panner = new PannerNode(audio, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 25, rolloffFactor: 1.1, maxDistance: 6000 });
        this._panner.connect(output);
        this._loops = { engine: new Loop(audio, buffers.engine, this._panner), rotor: new Loop(audio, buffers.rotor, this._panner) };
        this._distance = null;
    }

    // position : Vector3 ; throttle : collectif (0 -> 1) ; rpm : régime moteur (tr/min), ou null
    update(position, throttle, volume, delta, rpm = null) {
        const now = this._audio.currentTime;
        const l = this._listener;
        setTarget(this._panner.positionX, position.x, now, 0.05);
        setTarget(this._panner.positionY, position.y, now, 0.05);
        setTarget(this._panner.positionZ, position.z, now, 0.05);
        const distance = Math.hypot(position.x - l[0], position.y - l[1], position.z - l[2]);
        let doppler = 1;
        if (this._distance !== null && delta > 0) {
            const closing = (this._distance - distance) / delta;
            doppler = Math.min(1.5, Math.max(0.7, SOUND_SPEED / (SOUND_SPEED - Math.max(-150, Math.min(150, closing)))));
        }
        this._distance = distance;
        const engineRpm = rpm ?? (throttle > 0 ? ENGINE_REF : 0);
        const m = mix({ engineRpm, running: engineRpm > 500, rotorRpm: engineRpm / 6.6625, load: throttle });
        this._loops.engine.set(m.engine.gain * volume, m.engine.rate * doppler, now);
        this._loops.rotor.set(m.rotor.gain * volume * 1.2, m.rotor.rate * doppler, now);
    }

    dispose() {
        for (const loop of Object.values(this._loops)) loop.stop();
        this._panner.disconnect();
    }
}

class R44Sound {
    constructor({ volume = 1 } = {}) {
        this.volume = volume;
        this._audio = null;
        this._buffers = null;
        this._loops = null;
        this._listenerPosition = [0, 0, 0];
        this._cabin = false;
        this._quiet = null;   // entrées de l'appel muet précédent (voir update)
    }

    unlock() {
        if (this._buffers) return Promise.resolve();
        this._loading ??= this._load().catch((error) => {
            this._loading = null;
            throw error;
        });
        return this._loading;
    }

    async _load() {
        this._audio = sharedAudioContext();
        this._master = this._audio.createGain();
        this._master.gain.value = this.volume;
        this._muffle = new BiquadFilterNode(this._audio, { type: 'lowpass', frequency: this._cabin ? CABIN_CUTOFF : OUTSIDE_CUTOFF, Q: 0.5 });
        const limiter = new DynamicsCompressorNode(this._audio, { threshold: -10, knee: 6, ratio: 12, attack: 0.003, release: 0.15 });
        this._master.connect(this._muffle).connect(limiter).connect(audioOutput());
        this._alarm = this._audio.createGain();          // klaxon : pas étouffé
        this._alarm.connect(audioOutput());
        // Avertisseur de survitesse : ton dont la fréquence saute entre high et low (onde carrée lente sur la fréquence)
        this._overspeed = this._audio.createGain();
        this._overspeed.gain.value = 0;
        const { high, low, rate } = OVERSPEED_TONE;
        const tone = new OscillatorNode(this._audio, { type: 'sine', frequency: (high + low) / 2 });
        const swing = new OscillatorNode(this._audio, { type: 'square', frequency: rate / 2 });
        const depth = new GainNode(this._audio, { gain: (high - low) / 2 });
        swing.connect(depth).connect(tone.frequency);
        tone.connect(this._overspeed).connect(this._alarm);
        tone.start();
        swing.start();
        const entries = await Promise.all(NAMES.map(async (name) => [name, await loadSound(this._audio, `${DIR}${name}.wav`)]));
        this._buffers = Object.fromEntries(entries);
        const b = this._buffers;
        this._loops = {
            engine: new Loop(this._audio, b.engine, this._master),
            engineInside: new Loop(this._audio, b['engine-internal'], this._master),
            rotor: new Loop(this._audio, b.rotor, this._master),
            rotorInside: new Loop(this._audio, b['rotor-internal'], this._master),
            starterInside: new Loop(this._audio, b['starter-inside'], this._master),
            starterOutside: new Loop(this._audio, b['starter-outside'], this._master),
            wind: new Loop(this._audio, b.wind, this._master),
            horn: new Loop(this._audio, b['low-rpm-horn'], this._alarm),
            mastKnock: new Loop(this._audio, mastKnockBuffer(this._audio), this._master),
        };
        // (choc des pales dans la poutre : synthétisé par morceaux aux images suivantes, voir update et _synthesizeBoomStrike)
        this._boomSynth = boomStrikeSynth(this._audio);
    }

    setCabin(inside) {
        if (inside === this._cabin) return;
        this._cabin = inside;
        if (this._muffle) this._muffle.frequency.setTargetAtTime(inside ? CABIN_CUTOFF : OUTSIDE_CUTOFF, this._audio.currentTime, 0.1);
    }

    createRemote() {
        return this._buffers ? new RemoteR44(this._audio, this._buffers, this._master, this._listenerPosition) : null;
    }

    setListener(camera) {
        const e = camera.matrixWorld.elements;
        this._listenerPosition.splice(0, 3, e[12], e[13], e[14]);
    }

    play(name, volume = 1) {
        if (!this._buffers?.[name] || volume <= 0) return;
        const source = this._audio.createBufferSource();
        const gain = this._audio.createGain();
        source.buffer = this._buffers[name];
        gain.gain.value = volume;
        source.connect(gain).connect(this._master);
        source.start();
    }

    // Pales dans la poutre de queue (US-153) : choc et rotor anticouple arraché, une fois au contact ; volume 0 -> 1
    boomStrike(volume = 1) {
        if (volume <= 0) return;
        this._synthesizeBoomStrike(Infinity);   // (pas encore fini : la fin tout de suite ; en pratique, fini bien avant)
        if (!this._boomStrike) return;
        const source = this._audio.createBufferSource();
        const gain = this._audio.createGain();
        source.buffer = this._boomStrike;
        gain.gain.value = volume * BOOM_STRIKE.gain;
        source.connect(gain).connect(this._master);
        source.start();
    }

    // state : { engineRpm, running, cranking, rotorRpm, load (0 -> 1), slap (0 -> 1), speed (m/s), horn, overspeed,
    // mast (contact rotor-mât, 0 -> 1), boom (poutre coupée : rotor déséquilibré, US-153) } ;
    // volume 0 -> 1
    // Choc des pales dans la poutre : seconds s de son de plus synthétisées (boomStrikeSynth) ; prêt une fois fini
    _synthesizeBoomStrike(seconds) {
        if (!this._boomSynth) return;
        if (!this._boomSynth.step(Math.ceil(seconds * this._audio.sampleRate))) return;
        this._boomStrike = this._boomSynth.buffer;
        this._boomSynth = null;
    }

    update(state, volume = 1) {
        if (!this._loops) return;
        this._synthesizeBoomStrike(BOOM_STRIKE.chunk);   // (un morceau par image, même muet)
        // Muet (hors du R44 : à chaque image, volume nul) : tous les gains visés sont nuls, les vitesses ne dépendent que
        // des régimes et de la vitesse (vent). Mêmes entrées qu'à l'appel muet précédent : mêmes cibles, rien à envoyer
        const quiet = this._quiet;
        if (volume === 0 && quiet && quiet.engineRpm === state.engineRpm && quiet.rotorRpm === state.rotorRpm && quiet.speed === state.speed) return;
        this._quiet = null;
        const now = this._audio.currentTime;
        const m = mix({ ...state, cabin: this._cabin });
        for (const name of ['engine', 'engineInside', 'rotor', 'rotorInside']) this._loops[name].set(m[name].gain * volume, m[name].rate, now);
        const crank = state.cranking && !state.running ? volume : 0;
        this._loops.starterInside.set(this._cabin ? crank * 0.6 : 0, 1, now, 0.05);
        this._loops.starterOutside.set(this._cabin ? 0 : crank * 0.7, 1, now, 0.05);
        this._loops.wind.set(Math.min(0.5, (state.speed ?? 0) / 120) * volume * (this._cabin ? 0.7 : 0.4), 0.8 + (state.speed ?? 0) / 150, now, 0.3);
        // Klaxon de bas régime : son continu tant que l'alarme dure (cabine ou dehors : on l'entend)
        this._loops.horn.set(state.horn && volume > 0 ? 0.55 : 0, 1, now, 0.02);
        // Survitesse du rotor (R44Systems.warnings.overspeed)
        setTarget(this._overspeed.gain, state.overspeed && volume > 0 ? OVERSPEED_TONE.gain : 0, now, 0.02);
        // Contact rotor-mât (HeliModel.mastContact) : un coup par tour du rotor
        // (poutre coupée : rotor déséquilibré, mêmes coups plus faibles ; US-153)
        const mast = Math.max(0, Math.min(1, state.mast ?? 0), state.boom ? BOOM_STRIKE.unbalanced : 0);
        this._loops.mastKnock.set(mast * MAST_KNOCK.gain * volume, (state.rotorRpm ?? 0) / ROTOR_REF, now, 0.03);
        // (retenu une fois tout envoyé : une valeur refusée en chemin sera renvoyée)
        if (volume === 0) this._quiet = { engineRpm: state.engineRpm, rotorRpm: state.rotorRpm, speed: state.speed };
    }
}

export { R44Sound, BOOM_STRIKE, boomStrikeBuffer, boomStrikeSynth };
