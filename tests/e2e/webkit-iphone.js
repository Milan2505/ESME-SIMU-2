// Banc d'essai « iPhone » : WebKit de Playwright, profil devices['iPhone 13'] (écran 390 x 844, densité 3, tactile).
// WebKit de Playwright sous Windows n'est pas Safari sur iPhone ; trois écarts sont corrigés ici, rien d'autre :
// - navigator.maxTouchPoints vaut 0 malgré hasTouch : Device.js ne reconnaîtrait ni l'iPhone ni la tablette (assets
//   d'ordinateur chargés). Ramené à 5, comme un vrai iPhone ;
// - user agent d'iOS 17.5 au lieu de celui d'iOS 15 du profil : comme sur les iPhone d'aujourd'hui, GLTFLoader de
//   three.js décode les textures des GLB par createImageBitmap (Safari 17+ ; avant : éléments <img>) ;
// - pas de Web Audio du tout (AudioContext absent) : un contexte factice le remplace. Il ne joue rien, mais décode
//   vraiment la taille des sons : en-têtes WAV (fmt, data) et FLAC (STREAMINFO), rééchantillonnés à la fréquence du
//   contexte comme le ferait decodeAudioData. L'inventaire mémoire (MemoryInventory.js) compte donc les vrais octets
//   que les sons décodés occuperaient sur l'iPhone.
// Le contexte WebGL 2 de ce WebKit est logiciel (MAX_SAMPLES 8, demi-flottants dessinables) : il ne dit rien des
// contraintes du GPU d'un iPhone ; les plafonds de Graphics.js (memoryLimited) s'appliquent quand même.
import { devices } from '@playwright/test';

export const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

// (le test laisse passer les adresses blob: dans page.route : les textures des GLB en passent par là)
export const iphoneUse = { ...devices['iPhone 13'], browserName: 'webkit', hasTouch: true, userAgent: IPHONE_UA };

// Script injecté avant ceux de la page (context.addInitScript) ; { touch: false } (WebKit ordinateur, anomalies-commun.js) :
// Web Audio factice seulement, écran non tactile gardé
export function iphoneInit({ touch = true } = {}) {
    if (touch) try { Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5, configurable: true }); } catch { /* déjà défini */ }
    if (window.AudioContext || window.webkitAudioContext) return;

    const t0 = performance.now();
    const param = (value = 0) => {
        const p = { value, defaultValue: value, minValue: -3.4e38, maxValue: 3.4e38 };
        for (const name of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime',
            'setValueCurveAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) p[name] = function (v) { if (name === 'setValueAtTime') this.value = v; return this; };
        return p;
    };
    // Nœud factice : connect / disconnect, paramètres créés à la première lecture, autres propriétés gardées
    function fakeNode(context, options = {}) {
        const listeners = new Map();
        const store = {
            context, numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, maxChannelCount: 2,
            connect: (target) => target, disconnect() {},
            start(when = 0, offset = 0, duration) {
                if (store.loop) return;
                const length = duration ?? (store.buffer ? store.buffer.duration - offset : 0);
                const rate = store.playbackRate?.value || 1;
                setTimeout(() => {
                    const event = new Event('ended');
                    store.onended?.(event);
                    for (const fn of listeners.get('ended') ?? []) fn(event);
                }, Math.max(0, (when - context.currentTime + length / rate) * 1000));
            },
            stop() {},
            addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
            removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
            getFloatFrequencyData() {}, getByteFrequencyData() {}, getFloatTimeDomainData() {}, getByteTimeDomainData() {},
            setPosition() {}, setOrientation() {}, setPeriodicWave() {},
            port: { postMessage() {}, onmessage: null, start() {}, close() {} },
        };
        const proxy = new Proxy(store, {
            get(target, key) {
                if (key in target) return target[key];
                if (typeof key !== 'string' || key === 'then') return undefined;
                target[key] = param(0);   // gain, frequency, Q, detune, playbackRate, threshold, positionX…
                return target[key];
            },
            set(target, key, value) { target[key] = value; return true; },
        });
        for (const [key, value] of Object.entries(options)) {
            if (typeof value === 'number' && !['channelCount'].includes(key)) proxy[key].value = value;
            else store[key] = value;
        }
        return proxy;
    }
    class FakeAudioBuffer {
        constructor({ numberOfChannels = 1, length = 1, sampleRate = 48000 } = {}) {
            Object.assign(this, { numberOfChannels, length, sampleRate, duration: length / sampleRate });
            this._data = [];
        }
        getChannelData(channel) { return (this._data[channel] ??= new Float32Array(this.length)); }
        copyFromChannel() {}
        copyToChannel() {}
    }
    // Taille du son décodé : WAV (chunks fmt et data) ou FLAC (bloc STREAMINFO), sinon refus (comme un format inconnu)
    function soundInfo(arrayBuffer) {
        const v = new DataView(arrayBuffer);
        const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
        if (v.byteLength >= 12 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
            let o = 12, channels = 0, rate = 0, bits = 16;
            while (o + 8 <= v.byteLength) {
                const id = tag(o), size = v.getUint32(o + 4, true);
                if (id === 'fmt ') { channels = v.getUint16(o + 10, true); rate = v.getUint32(o + 12, true); bits = v.getUint16(o + 22, true); }
                if (id === 'data' && channels) return { channels, rate, frames: Math.floor(size / (channels * bits / 8)) };
                o += 8 + size + (size % 2);
            }
        }
        if (v.byteLength >= 42 && tag(0) === 'fLaC') {
            const o = 8 + 10;   // corps du bloc STREAMINFO, après tailles des blocs et des trames
            const rate = (v.getUint8(o) << 12) | (v.getUint8(o + 1) << 4) | (v.getUint8(o + 2) >> 4);
            const channels = ((v.getUint8(o + 2) >> 1) & 7) + 1;
            const frames = (v.getUint8(o + 3) & 0x0f) * 2 ** 32 + v.getUint32(o + 4);
            return { channels, rate, frames };
        }
        // Ogg Opus (lot 8, tools/sons.mjs) : voies et délai de l'encodeur dans OpusHead, fin dans la position (granule,
        // à 48 kHz) de la dernière page
        if (v.byteLength >= 64 && tag(0) === 'OggS' && tag(28) === 'Opus' && tag(32) === 'Head') {
            const channels = v.getUint8(37), preSkip = v.getUint16(38, true);
            for (let o = v.byteLength - 27; o >= 0; o--) {
                if (tag(o) !== 'OggS') continue;
                const granule = v.getUint32(o + 6, true) + v.getUint32(o + 10, true) * 2 ** 32;
                return { channels, rate: 48000, frames: Math.max(0, granule - preSkip) };
            }
        }
        // MP4 AAC (.m4a, lot 8) : durée de la liste d'édition (moov/trak/edts/elst, en unités de mvhd), sinon mdhd ;
        // fréquence = échelle de temps de mdhd ; voies dans l'entrée mp4a de stsd
        if (v.byteLength >= 16 && tag(4) === 'ftyp') {
            const find = (start, end, path) => {
                for (let o = start; o + 8 <= end;) {
                    const size = v.getUint32(o) || end - o;
                    if (tag(o + 4) === path[0]) return path.length === 1 ? o : find(o + 8, o + size, path.slice(1));
                    o += size;
                }
                return -1;
            };
            const moov = find(0, v.byteLength, [ 'moov' ]);
            if (moov >= 0) {
                const moovEnd = moov + v.getUint32(moov);
                const mvhd = find(moov + 8, moovEnd, [ 'mvhd' ]);
                const movieScale = v.getUint32(mvhd + 8 + (v.getUint8(mvhd + 8) === 1 ? 20 : 12));
                const mdhd = find(moov + 8, moovEnd, [ 'trak', 'mdia', 'mdhd' ]);
                const long = v.getUint8(mdhd + 8) === 1;
                const rate = v.getUint32(mdhd + 8 + (long ? 20 : 12));
                let frames = long ? v.getUint32(mdhd + 8 + 24) * 2 ** 32 + v.getUint32(mdhd + 8 + 28) : v.getUint32(mdhd + 8 + 16);
                const elst = find(moov + 8, moovEnd, [ 'trak', 'edts', 'elst' ]);
                if (elst >= 0 && v.getUint8(elst + 8) === 0) {
                    let total = 0;
                    for (let i = 0, n = v.getUint32(elst + 12); i < n; i++) total += v.getUint32(elst + 16 + i * 12);
                    frames = Math.round(total * rate / movieScale);
                }
                const stsd = find(moov + 8, moovEnd, [ 'trak', 'mdia', 'minf', 'stbl', 'stsd' ]);
                const channels = stsd >= 0 ? v.getUint16(stsd + 16 + 24) : 2;
                return { channels, rate, frames };
            }
        }
        return null;
    }
    class FakeAudioContext {
        constructor(options = {}) {
            this.sampleRate = options.sampleRate ?? 48000;
            this.state = 'suspended';
            this.destination = fakeNode(this, { maxChannelCount: 2 });
            this.listener = fakeNode(this);
            this.audioWorklet = { addModule: () => Promise.reject(new Error('AudioWorklet factice')) };
            this.baseLatency = 0.01;
            this.outputLatency = 0.02;
        }
        get currentTime() { return (performance.now() - t0) / 1000; }
        resume() { this.state = 'running'; return Promise.resolve(); }
        suspend() { this.state = 'suspended'; return Promise.resolve(); }
        close() { this.state = 'closed'; return Promise.resolve(); }
        addEventListener() {}
        removeEventListener() {}
        createBuffer(numberOfChannels, length, sampleRate) { return new FakeAudioBuffer({ numberOfChannels, length, sampleRate }); }
        decodeAudioData(data, success, failure) {
            const info = soundInfo(data);
            if (!info) {
                const error = new DOMException('format inconnu (contexte audio factice)', 'EncodingError');
                failure?.(error);
                return Promise.reject(error);
            }
            const length = Math.ceil(info.frames * this.sampleRate / info.rate);
            const buffer = new FakeAudioBuffer({ numberOfChannels: info.channels, length, sampleRate: this.sampleRate });
            success?.(buffer);
            return Promise.resolve(buffer);
        }
        createMediaStreamSource() { throw new DOMException('pas de micro (contexte audio factice)', 'NotSupportedError'); }
        createPeriodicWave() { return {}; }
    }
    for (const name of ['Gain', 'BufferSource', 'BiquadFilter', 'Oscillator', 'Panner', 'StereoPanner', 'DynamicsCompressor',
        'Analyser', 'Convolver', 'WaveShaper', 'ChannelMerger', 'ChannelSplitter', 'Delay', 'ConstantSource', 'MediaElementSource']) {
        FakeAudioContext.prototype[`create${name}`] = function (...args) { return fakeNode(this, typeof args[0] === 'object' ? {} : {}); };
    }
    const nodeClass = () => function (context, options) { return fakeNode(context, options ?? {}); };
    for (const name of ['GainNode', 'AudioBufferSourceNode', 'BiquadFilterNode', 'OscillatorNode', 'PannerNode', 'StereoPannerNode',
        'DynamicsCompressorNode', 'AnalyserNode', 'ConvolverNode', 'WaveShaperNode', 'DelayNode', 'ConstantSourceNode', 'AudioWorkletNode']) {
        window[name] = nodeClass();
    }
    window.AudioBuffer = FakeAudioBuffer;
    window.BaseAudioContext = FakeAudioContext;
    window.AudioContext = FakeAudioContext;
    window.OfflineAudioContext = FakeAudioContext;
}
