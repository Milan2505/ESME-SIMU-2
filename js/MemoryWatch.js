// Crochets de l'inventaire mémoire (MemoryInventory.js) sur le navigateur : importé EN PREMIER par simulator.js, pour
// voir chaque canvas 2D et chaque tampon audio dès leur création. Le contexte WebGL du jeu est suivi par attachGL
// (juste après la création du moteur de rendu). Rien n'est changé à ce qui est dessiné ou joué : chaque crochet note
// l'objet, puis appelle la fonction d'origine.
import { GLMemoryTracker, WeakTally, canvasBytes, audioBufferBytes, drawingBufferBytes, inventory } from './MemoryInventory.js';

const canvases = new WeakTally(canvasBytes);
const audio = new WeakTally(audioBufferBytes);
const extras = new Map();   // poste déclaré à part (voix) -> octets
let tracker = null, glContext = null;

(function install() {
    for (const Canvas of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) {
        const original = Canvas?.prototype?.getContext;
        if (typeof original !== 'function') continue;
        Canvas.prototype.getContext = function (type, ...rest) {
            const context = original.call(this, type, ...rest);
            if (context && (type === '2d' || type === 'bitmaprenderer')) canvases.add(this);
            return context;
        };
    }
    const Base = globalThis.BaseAudioContext ?? globalThis.AudioContext ?? globalThis.webkitAudioContext;
    const proto = Base?.prototype;
    if (proto && typeof proto.decodeAudioData === 'function') {
        const decode = proto.decodeAudioData;
        proto.decodeAudioData = function (data, success, failure) {
            const ok = success ? (buffer) => { audio.add(buffer); success(buffer); } : undefined;
            const result = decode.call(this, data, ok, failure);
            result?.then?.((buffer) => audio.add(buffer), () => { /* erreur rendue à l'appelant */ });
            return result;
        };
    }
    if (proto && typeof proto.createBuffer === 'function') {
        const create = proto.createBuffer;
        proto.createBuffer = function (...args) {
            const buffer = create.apply(this, args);
            if (buffer?.length > 1) audio.add(buffer);
            return buffer;
        };
    }
})();

function attachGL(gl) {
    if (!gl || glContext === gl) return;
    glContext = gl;
    tracker = new GLMemoryTracker(gl);
}

// Contexte perdu : ses ressources ne comptent plus (three.js les recrée au retour)
function contextLost() {
    tracker?.reset();
}

// Poste déclaré à part : name -> octets (0 : retiré)
function setExtra(name, bytes) {
    if (bytes > 0) extras.set(name, bytes);
    else extras.delete(name);
}

// Tampon audio rendu par le jeu (sons d'une météo, d'un appareil quitté) : retiré du compte tout de suite
function releasedAudio(buffer) {
    audio.remove(buffer);
}

function drawingBuffer() {
    if (!glContext || glContext.isContextLost?.()) return 0;
    const attributes = glContext.getContextAttributes?.() ?? {};
    return drawingBufferBytes({ width: glContext.drawingBufferWidth, height: glContext.drawingBufferHeight,
        antialias: attributes.antialias, depth: attributes.depth, stencil: attributes.stencil });
}

// Inventaire de l'instant (octets par poste, total)
function snapshot() {
    let voices = 0;
    for (const bytes of extras.values()) voices += bytes;
    return inventory({ gl: tracker?.summary(), drawingBuffer: drawingBuffer(), canvas2d: canvases.total(), audio: audio.total(), voices });
}

// Plus gros éléments de chaque poste (diagnostic : window.__sim.memoryDetail(), esmeFreezes().journal)
function details(n = 8) {
    const mb = (bytes) => Math.round(bytes / 1048576 * 10) / 10;
    return {
        textures: (tracker?.top(n) ?? []).map((t) => `${t.taille}${t.rt ? ' (RT)' : ''} ${mb(t.octets)} Mo`),
        canvas: canvases.top(n).map(({ object, bytes }) => `${object.width}x${object.height}${object.id ? ` #${object.id}` : ''} ${mb(bytes)} Mo`),
        sons: audio.top(n).map(({ object, bytes }) => `${object.duration?.toFixed(1)} s x${object.numberOfChannels} à ${object.sampleRate} Hz ${mb(bytes)} Mo`),
    };
}

export { attachGL, contextLost, setExtra, releasedAudio, snapshot, details };
