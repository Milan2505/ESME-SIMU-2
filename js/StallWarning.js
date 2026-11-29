// Avertisseur de décrochage du Cessna 172 et bruit du buffet (vibrations de l'aile avant le décrochage), synthétisés.
// POH 172P (édition 1980 lue par OCR, scan D1251-13 non relu) p. 4-17 : « aural warning is provided by a stall warning horn which sounds between 5 and 10 knots above the
// stall » ; sect. 7 (Stall Warning System) : avertisseur à prise d'air au bord d'attaque, contrôlé avant vol en aspirant
// à l'ouverture (« A sound will confirm that the system is operative ») : un son continu tant que l'incidence est forte,
// pas une voix. Jusqu'au 26/11/2026, c'était l'alarme Airbus (« STALL » vocal puis « cricket », sons du projet
// FlightGear A320-family, asset/sounds/stall_voice, cricket : plus utilisés).
// Timbre de l'anche (fondamentale ~1,6 kHz, harmoniques, léger trémolo) : non relu, choisi à l'oreille. Buffet : bruit
// grave (passe-bas ~70 Hz) dont le niveau suit model.buffet (0 -> 1, RigidBodyModel) ; amplitude bornée, nulle en vol
// normal.

import { sharedAudioContext, audioOutput } from './AudioUnlock.js';

const HORN = { frequency: 1600, detune: 1.012, tremolo: 9, filter: 2200, q: 3 };
const BUFFET = { cutoff: 70, volume: 0.9 };

class StallWarning {
    constructor({ volume = 0.35 } = {}) {
        this.volume = volume;
        this._audio = null;
        this._horn = null;
        this._buffet = null;
    }

    // Le navigateur n'autorise le son qu'après une action du joueur (touche, clic) : appelé à chaque geste ; les nœuds ne
    // sont créés qu'une fois
    unlock() {
        if (!this._audio) {
            try {
                this._build();
            } catch (error) {
                this._audio = null;
                return Promise.reject(error);
            }
        }
        return Promise.resolve();
    }

    _build() {
        const ctx = this._audio = sharedAudioContext();
        const out = audioOutput();
        // Avertisseur : deux ondes en dents de scie un peu désaccordées (anche), filtre passe-bande, trémolo
        this._horn = new GainNode(ctx, { gain: 0 });
        const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: HORN.filter, Q: HORN.q });
        for (const ratio of [1, HORN.detune]) {
            const osc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: HORN.frequency * ratio });
            osc.connect(band);
            osc.start();
        }
        const tremolo = new GainNode(ctx, { gain: 0.85 });
        const lfo = new OscillatorNode(ctx, { type: 'sine', frequency: HORN.tremolo });
        const depth = new GainNode(ctx, { gain: 0.15 });
        lfo.connect(depth).connect(tremolo.gain);
        lfo.start();
        band.connect(tremolo).connect(this._horn).connect(out);
        // Buffet : bruit blanc en boucle (2 s), passe-bas
        const length = ctx.sampleRate * 2;
        const noise = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
        const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: BUFFET.cutoff, Q: 0.7 });
        this._buffet = new GainNode(ctx, { gain: 0 });
        source.connect(low).connect(this._buffet).connect(out);
        source.start();
    }

    // active : avertisseur ; buffet : intensité des vibrations (0 -> 1)
    // (volumes programmés seulement quand ils changent : pas un événement d'automatisation par image)
    update(active, buffet = 0) {
        if (!this._audio) return;
        const now = this._audio.currentTime;
        const horn = active ? this.volume : 0;
        if (horn !== this._hornLevel) {
            this._hornLevel = horn;
            this._horn.gain.setTargetAtTime(horn, now, 0.015);
        }
        const rumble = Math.round(Math.max(0, Math.min(1, buffet)) * 50) / 50 * BUFFET.volume * this.volume * 2;
        if (rumble !== this._buffetLevel) {
            this._buffetLevel = rumble;
            this._buffet.gain.setTargetAtTime(rumble, now, 0.08);
        }
    }
}

export { StallWarning };
