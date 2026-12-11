// Son du moteur de Cessna 172 : trois boucles enregistrées dans la cabine d'un vrai Cessna 172 (ralenti, point fixe,
// plein gaz), mélangées et accélérées selon le régime (tr/min). Démarreur, mise en route et arrêt : sons FlightGear c172p.
// Sources et licences : asset/sounds/LICENSE.txt
// Fournit aussi le moteur des avions des autres joueurs, placé dans l'espace (distance, gauche/droite).

import { sharedAudioContext, audioOutput, loadSound } from './AudioUnlock.js';
import { setTarget, setValue } from './AudioTarget.js';

// Boucles : régime auquel chacune a été enregistrée (mesuré sur l'enregistrement) et niveau relatif (dB)
const LAYERS = [
    { name: 'idle', url: 'asset/sounds/c172-cabin-idle.wav', rpm: 1083, level: -7 },
    { name: 'runup', url: 'asset/sounds/c172-cabin-runup.wav', rpm: 1716, level: -3 },
    { name: 'full', url: 'asset/sounds/c172-cabin-full.wav', rpm: 2436, level: 0 },
];
const ONE_SHOTS = {
    crank: 'asset/sounds/engine-crank.wav',
    start: 'asset/sounds/engine-start.wav',
    cut: 'asset/sounds/engine-cut.wav',
};
const SOUND_SPEED = 343;   // m/s : effet Doppler (le son monte quand l'avion approche, descend quand il s'éloigne)
const IDLE_RPM = 750, FULL_RPM = 2700;

// Mélange des boucles selon le régime : chacune est accélérée / ralentie pour coller au régime, et pèse d'autant plus
// que son régime d'enregistrement est proche (interpolation en échelle logarithmique entre deux boucles voisines)
function mixLayers(loops, rpm, volume, now, doppler = 1) {
    rpm = Math.max(300, rpm);
    const l = Math.log(rpm);
    for (let i = 0; i < LAYERS.length; i++) {
        const layer = LAYERS[i];
        const below = LAYERS[i - 1], above = LAYERS[i + 1];
        let weight;
        if (l <= Math.log(layer.rpm)) weight = below ? (l - Math.log(below.rpm)) / (Math.log(layer.rpm) - Math.log(below.rpm)) : 1;
        else weight = above ? (Math.log(above.rpm) - l) / (Math.log(above.rpm) - Math.log(layer.rpm)) : 1;
        weight = Math.min(1, Math.max(0, weight));
        // Fondu à puissance constante ; niveau qui monte avec le régime
        const gain = Math.sin(weight * Math.PI / 2) * 10 ** (layer.level / 20) * volume;
        const loop = loops[layer.name];
        // (envoyées seulement si elles changent : même courbe, voir AudioTarget.js)
        setTarget(loop.gain.gain, gain, now, 0.08);
        setTarget(loop.source.playbackRate, Math.min(2.2, Math.max(0.3, rpm / layer.rpm)) * doppler, now, 0.08);
    }
}

// Régime d'un autre joueur, d'après ses gaz (les gaz sont la seule donnée transmise)
function rpmFromThrottle(throttle) {
    return IDLE_RPM + (FULL_RPM - 200 - IDLE_RPM) * throttle;
}

// Les boucles du moteur, branchées sur output ; départ au hasard dans la boucle (deux moteurs ne sonnent pas à l'unisson)
function createLoops(audio, buffers, output) {
    const loops = {};
    for (const { name } of LAYERS) {
        const buffer = buffers[name];
        const source = audio.createBufferSource();
        const gain = audio.createGain();
        source.buffer = buffer;
        source.loop = true;
        gain.gain.value = 0;
        source.connect(gain).connect(output);
        source.start(0, Math.random() * buffer.duration);
        loops[name] = { source, gain };
    }
    return loops;
}

function loadBuffer(audio, url) {
    return loadSound(audio, url);   // Opus ou AAC selon le navigateur (AudioUnlock.js), suivi par l'écran de chargement
}

// Moteur d'un autre joueur
class RemoteEngine {
    constructor(audio, buffers, output, listener) {
        this._audio = audio;
        this._listener = listener;   // position des oreilles du joueur (tableau x, y, z)
        this._panner = new PannerNode(audio, {
            panningModel: 'equalpower', distanceModel: 'inverse',
            refDistance: 25, rolloffFactor: 1.3, maxDistance: 5000,
        });
        this._panner.connect(output);
        this._loops = createLoops(audio, buffers, this._panner);
        this._distance = null;
    }

    // position : Vector3 (monde) ; volume : 0 -> 1 ; delta : temps depuis la dernière image (s)
    // rpm : régime réel (tr/min) s'il est connu (sinon déduit des gaz) ; moteur arrêté ou presque : silence
    update(position, throttle, volume, delta, rpm = null) {
        const now = this._audio.currentTime;
        const listener = this._listener;
        setTarget(this._panner.positionX, position.x, now, 0.05);
        setTarget(this._panner.positionY, position.y, now, 0.05);
        setTarget(this._panner.positionZ, position.z, now, 0.05);

        // Doppler : d'après la vitesse à laquelle la distance change
        const distance = Math.hypot(position.x - listener[0], position.y - listener[1], position.z - listener[2]);
        let doppler = 1;
        if (this._distance !== null && delta > 0) {
            const closing = (this._distance - distance) / delta;
            doppler = Math.min(1.3, Math.max(0.75, SOUND_SPEED / (SOUND_SPEED - Math.max(-150, Math.min(150, closing)))));
        }
        this._distance = distance;
        const running = rpm === null ? 1 : Math.min(1, Math.max(0, (rpm - 150) / 450));
        mixLayers(this._loops, rpm === null ? rpmFromThrottle(throttle) : rpm, volume * running, now, doppler);
    }

    dispose() {
        for (const { source } of Object.values(this._loops)) source.stop();
        this._panner.disconnect();
    }
}

const CABIN_CUTOFF = 1800;     // Hz : passe-bas en cabine
const OUTSIDE_CUTOFF = 20000;

class EngineSound {
    constructor({ volume = 1.4 } = {}) {
        this.volume = volume;
        this._audio = null;
        this._loops = null;
        this._buffers = null;
        this._listenerPosition = [0, 0, 0];
    }

    // Le navigateur n'autorise le son qu'après une action du joueur (touche, clic). Appelé à chaque geste : si le
    // chargement des sons a échoué (réseau), il est refait au geste suivant (avant, le moteur restait muet pour la session)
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
        // Les enregistrements de cabine sont surtout des graves (80-90 % de l'énergie sous 200 Hz), presque inaudibles
        // sur des haut-parleurs d'ordinateur : on relève les médiums (harmoniques de l'échappement, de l'hélice),
        // puis un limiteur évite la saturation à plein gaz et au démarrage
        const body = new BiquadFilterNode(this._audio, { type: 'peaking', frequency: 350, Q: 0.8, gain: 7 });
        const presence = new BiquadFilterNode(this._audio, { type: 'highshelf', frequency: 1200, gain: 5 });
        // En cabine : passe-bas qui étouffe le moteur (aigus coupés par la carlingue, voir setCabin)
        this._muffle = new BiquadFilterNode(this._audio, { type: 'lowpass', frequency: this._cabin ? CABIN_CUTOFF : OUTSIDE_CUTOFF, Q: 0.5 });
        const limiter = new DynamicsCompressorNode(this._audio, { threshold: -10, knee: 6, ratio: 12, attack: 0.003, release: 0.15 });
        this._master.connect(this._muffle).connect(body).connect(presence).connect(limiter).connect(audioOutput());

        const urls = [...LAYERS.map(({ name, url }) => [name, url]), ...Object.entries(ONE_SHOTS)];
        const entries = await Promise.all(urls.map(async ([name, url]) => [name, await loadBuffer(this._audio, url)]));
        this._buffers = Object.fromEntries(entries);
        // Ratés (givrage du carburateur, fonte, alimentation faible) : gain intercalé, creux brefs (voir update)
        this._rough = this._audio.createGain();
        this._rough.connect(this._master);
        this._loops = createLoops(this._audio, this._buffers, this._rough);
        // Démarreur : boucle à part, entendue seulement pendant que la clé est sur START
        this._crank = this._audio.createGain();
        this._crank.gain.value = 0;
        this._crank.connect(this._master);
        const crank = this._audio.createBufferSource();
        crank.buffer = this._buffers.crank;
        crank.loop = true;
        crank.connect(this._crank);
        crank.start();
    }

    // Caméra en cabine (moteur étouffé) ou à l'extérieur ; transition douce
    setCabin(inside) {
        if (inside === this._cabin) return;
        this._cabin = inside;
        if (this._muffle) this._muffle.frequency.setTargetAtTime(inside ? CABIN_CUTOFF : OUTSIDE_CUTOFF, this._audio.currentTime, 0.1);
    }

    // Moteur d'un autre joueur (null tant que le son n'est pas débloqué par une action du joueur)
    createRemote() {
        return this._buffers ? new RemoteEngine(this._audio, this._buffers, this._master, this._listenerPosition) : null;
    }

    // Oreilles du joueur : position et orientation de la caméra
    setListener(camera) {
        if (!this._audio) return;
        const listener = this._audio.listener;
        const now = this._audio.currentTime;
        const e = camera.matrixWorld.elements;
        this._listenerPosition.splice(0, 3, e[12], e[13], e[14]);
        if (!listener.positionX) {
            // Firefox : ancienne interface
            listener.setPosition(e[12], e[13], e[14]);
            listener.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
            return;
        }
        // (caméra immobile : rien d'envoyé, voir AudioTarget.js)
        setValue(listener.positionX, e[12], now);
        setValue(listener.positionY, e[13], now);
        setValue(listener.positionZ, e[14], now);
        setValue(listener.forwardX, -e[8], now);
        setValue(listener.forwardY, -e[9], now);
        setValue(listener.forwardZ, -e[10], now);
        setValue(listener.upX, e[4], now);
        setValue(listener.upY, e[5], now);
        setValue(listener.upZ, e[6], now);
    }

    // Son ponctuel (mise en route, arrêt), au volume de la cabine ou de l'extérieur
    _play(name, volume) {
        if (!this._buffers || volume <= 0) return;
        const source = this._audio.createBufferSource();
        const gain = this._audio.createGain();
        source.buffer = this._buffers[name];
        gain.gain.value = volume;
        source.connect(gain).connect(this._master);
        source.start();
    }

    // Le moteur démarre / s'arrête (événements 'start' / 'stop' des systèmes)
    playStart(volume = 1) { this._play('start', volume); }
    playStop(volume = 1) { this._play('cut', 0.8 * volume); }

    // rpm : régime moteur (hélice) ; volume : 0 -> 1 (plus faible en cabine qu'à l'extérieur, par ex.) ;
    // running : moteur tournant (sinon : démarreur ou hélice entraînée par le vent) ; cranking : clé sur START ;
    // roughness : moteur qui tourne mal (0 -> 1, Systems.roughness) : ratés (creux brefs) et régime qui tremble
    update(rpm, volume = 1, { running = true, cranking = false, roughness = 0 } = {}) {
        if (!this._loops) return;
        const now = this._audio.currentTime;
        // Moteur arrêté : les boucles s'éteignent avec le régime (hélice qui ralentit), pas de son de combustion.
        // Le niveau y glisse en douceur (~2 s à l'arrêt, plus vite à la mise en route) plutôt que de chuter d'un coup
        const target = running ? 1 : Math.min(1, Math.max(0, (rpm - 150) / 500)) * 0.35;
        const delta = this._lastUpdate === undefined ? 0 : Math.min(0.1, now - this._lastUpdate);
        this._lastUpdate = now;
        // Son coupé (choix du départ, crash) : pas de fondu, sinon un départ moteur éteint ferait entendre la fin de l'ancien
        const current = volume <= 0 ? target : this._combustion ?? target;
        this._combustion = current + (target - current) * (1 - Math.exp(-delta / (target < current ? 0.7 : 0.15)));
        if (running && roughness > 0) {
            // Raté : une explosion manquée, le son retombe ~0,1 s ; plus souvent quand le moteur tourne plus mal
            if (now >= (this._nextMiss ?? 0) && Math.random() < roughness * 6 * delta) {
                const depth = 0.15 + 0.4 * (1 - roughness), length = 0.06 + 0.1 * Math.random();
                // (gain des ratés : jamais réglé par setTarget, rien à oublier dans AudioTarget)
                this._rough.gain.cancelScheduledValues(now);
                this._rough.gain.setValueAtTime(depth, now);
                this._rough.gain.linearRampToValueAtTime(1, now + length);
                this._nextMiss = now + length;
            }
            rpm *= 1 + 0.05 * roughness * (Math.random() - 0.5);
        }
        mixLayers(this._loops, rpm, volume * this._combustion, now);
        setTarget(this._crank.gain, cranking && !running ? 0.9 * Math.min(1, volume * 1.4) : 0, now, 0.03);
    }
}

export { EngineSound };
