// Bruitages : pluie, tonnerre, crash, pneus, ambiance extérieure. Sons des projets FlightGear A320-family, c172p et
// c182s (GPL-2.0) et ambiances de parc de Thimras (CC0), voir asset/sounds/

import { sharedAudioContext, audioOutput, loadSound } from './AudioUnlock.js';
import { releasedAudio } from './MemoryWatch.js';
import { setTarget } from './AudioTarget.js';

// Sons de la météo (pluie, tonnerre) : sur les appareils à mémoire comptée (iPhone, iPad : option lazy), décodés
// seulement quand la météo les demande, et rendus RELEASE_SECONDS après leur dernier usage (~5 Mo à 24 kHz, 9 à 48).
// Ailleurs : tous décodés au chargement, comme avant
const WEATHER_SOUNDS = ['rain', 'rainCockpit', 'thunder1', 'thunder2', 'thunder3'];
const RELEASE_SECONDS = 90;

const LOOPS = {
    rain:          'asset/sounds/rain.wav',
    rainCockpit:   'asset/sounds/rain-windshield.wav',
    rollAsphalt:   'asset/sounds/tires-rolling-asphalt.wav',
    rollGrass:     'asset/sounds/tires-rolling-grass.wav',
    flapMotor:     'asset/sounds/flaps-motor.wav',
    fuelPump:      'asset/sounds/fuel-pump.wav',
    gyro:          'asset/sounds/gyro.wav',
    birds:         'asset/sounds/ambience-birds.wav',
    breeze:        'asset/sounds/ambience-wind.wav',
};
const SHOTS = {
    thunder1: 'asset/sounds/thunder1.wav',
    thunder2: 'asset/sounds/thunder2.wav',
    thunder3: 'asset/sounds/thunder3.wav',
    crash:    'asset/sounds/crash.wav',
    screech:  'asset/sounds/tires-screech.wav',
    flapsStop: 'asset/sounds/flaps-click.wav',
    fuelPumpStop: 'asset/sounds/fuel-pump-end.wav',
};

class SoundEffects {
    constructor({ volume = 0.7, lazy = false } = {}) {
        this.volume = volume;
        this._lazy = new Set(lazy ? WEATHER_SOUNDS : []);
        this._pending = new Map();   // son à la demande en cours de décodage -> promesse
        this._lastUse = new Map();   // son à la demande -> dernier usage (performance.now)
        this._sweepAt = 0;
        this._audio = null;
        this._buffers = null;
        this._loops = {};
        this._levels = {};   // volume demandé pour chaque boucle (gardé si les sons ne sont pas encore chargés)
    }

    // Le navigateur n'autorise le son qu'après une action du joueur (touche, clic). Appelé à chaque geste : si le
    // chargement des sons a échoué (réseau), il est refait au geste suivant (avant : muet pour toute la session)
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
        this._master.connect(audioOutput());

        const all = { ...LOOPS, ...SHOTS };
        const entries = await Promise.all(Object.entries(all).filter(([name]) => !this._lazy.has(name)).map(async ([name, url]) => {
            return [name, await loadSound(this._audio, url)];
        }));
        this._buffers = Object.fromEntries(entries);

        for (const name of Object.keys(LOOPS)) if (this._buffers[name]) this._startLoop(name);
        for (const [name, level] of Object.entries(this._levels)) this.setLoop(name, level);
    }

    _startLoop(name) {
        const source = this._audio.createBufferSource();
        const gain = this._audio.createGain();
        source.buffer = this._buffers[name];
        source.loop = true;
        gain.gain.value = 0;
        source.connect(gain).connect(this._master);
        source.start(0, Math.random() * source.buffer.duration);
        this._loops[name] = { source, gain };
    }

    // Son à la demande : décodé une fois (rend une promesse), boucle démarrée à son arrivée
    _demand(name) {
        this._lastUse.set(name, performance.now());
        if (this._buffers?.[name] || !this._buffers) return null;
        if (!this._pending.has(name)) {
            this._pending.set(name, loadSound(this._audio, LOOPS[name] ?? SHOTS[name]).then((buffer) => {
                this._pending.delete(name);
                this._buffers[name] = buffer;
                if (LOOPS[name]) {
                    this._startLoop(name);
                    this.setLoop(name, this._levels[name] ?? 0);
                }
                return buffer;
            }, (error) => {
                this._pending.delete(name);
                throw error;
            }));
        }
        return this._pending.get(name);
    }

    // Sons à la demande inutilisés depuis RELEASE_SECONDS : boucle arrêtée, tampon rendu (vérifié toutes les 5 s)
    _sweep() {
        const now = performance.now();
        if (now < this._sweepAt || !this._buffers) return;
        this._sweepAt = now + 5000;
        for (const name of this._lazy) {
            const buffer = this._buffers[name];
            if (!buffer || now - (this._lastUse.get(name) ?? 0) < RELEASE_SECONDS * 1000) continue;
            const loop = this._loops[name];
            if (loop) {
                try { loop.source.stop(); } catch { /* déjà arrêtée */ }
                loop.source.disconnect();
                loop.gain.disconnect();
                delete this._loops[name];
            }
            delete this._buffers[name];
            releasedAudio(buffer);
        }
    }

    // Volume d'une boucle (0 = coupée) ; rate : vitesse de lecture
    setLoop(name, level, rate = 1) {
        this._levels[name] = level;
        if (this._lazy.size) {
            if (this._lazy.has(name) && level > 0) this._demand(name)?.catch(() => { /* réessayé au prochain appel */ });
            this._sweep();
        }
        const loop = this._loops[name];
        if (!loop) return;
        // (appelé à chaque image, le plus souvent avec les mêmes valeurs : envoyées seulement si elles changent, même
        // courbe, voir AudioTarget.js)
        const now = this._audio.currentTime;
        setTarget(loop.gain.gain, level, now, 0.15);
        setTarget(loop.source.playbackRate, rate, now, 0.2);
    }

    // Clic d'un interrupteur ou d'un bouton de la cabine (bruit court et sec, synthétisé)
    // frequency : hauteur du clic (plus bas = plus sourd)
    click(volume = 0.5, frequency = 2400 + Math.random() * 600) {
        if (!this._audio) return;
        const audio = this._audio;
        if (!this._clickBuffer) {
            const length = Math.round(audio.sampleRate * 0.03);
            this._clickBuffer = audio.createBuffer(1, length, audio.sampleRate);
            const data = this._clickBuffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.12));
        }
        const source = audio.createBufferSource();
        const filter = audio.createBiquadFilter();
        const gain = audio.createGain();
        source.buffer = this._clickBuffer;
        filter.type = 'bandpass';
        filter.frequency.value = frequency;
        gain.gain.value = volume;
        source.connect(filter).connect(gain).connect(this._master);
        source.start();
    }

    // "Pschht" de radio : ouverture / fermeture du squelch (tour de contrôle)
    squelch(volume = 0.25, duration = 0.12) {
        if (!this._audio) return;
        const audio = this._audio;
        if (!this._noiseBuffer) {
            const length = Math.round(audio.sampleRate * 0.4);
            this._noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
            const data = this._noiseBuffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        }
        const source = audio.createBufferSource();
        const filter = audio.createBiquadFilter();
        const gain = audio.createGain();
        source.buffer = this._noiseBuffer;
        filter.type = 'bandpass';
        filter.frequency.value = 2200;
        filter.Q.value = 0.8;
        const now = audio.currentTime;
        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
        source.connect(filter).connect(gain).connect(this._master);
        source.start(now, 0, duration + 0.02);
    }

    // Son ponctuel, éventuellement retardé (tonnerre : le son arrive après l'éclair)
    // offset / duration (s) : n'en jouer qu'un extrait, attaque brève et fondu de sortie
    play(name, { volume = 1, delay = 0, rate = 1, offset = 0, duration = null } = {}) {
        if (!this._buffers) return;
        if (this._lazy.has(name) && !this._buffers[name]) {
            // (décodage à la demande : joué à son arrivée, retard compris dans le délai demandé)
            const asked = performance.now();
            this._demand(name)?.then(() => {
                const late = (performance.now() - asked) / 1000;
                this.play(name, { volume, delay: Math.max(0, delay - late), rate, offset, duration });
            }, () => { /* son perdu */ });
            return;
        }
        if (this._lazy.has(name)) this._lastUse.set(name, performance.now());
        const source = this._audio.createBufferSource();
        const gain = this._audio.createGain();
        source.buffer = this._buffers[name];
        source.playbackRate.value = rate;
        source.connect(gain).connect(this._master);
        const start = this._audio.currentTime + delay;
        if (duration === null) {
            gain.gain.value = volume;
            source.start(start, offset);
            return;
        }
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(volume, start + 0.02);
        gain.gain.setTargetAtTime(0, start + duration * 0.4, duration * 0.25);
        source.start(start, offset, duration * 1.6 * rate);
    }
}

export { SoundEffects };
