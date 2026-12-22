// Inventaire de la mémoire du simulateur, poste par poste, en octets CALCULÉS (pas estimés à la louche) :
// - carte graphique : chaque allocation WebGL est notée à l'appel qui la fait, à sa taille exacte (texStorage2D,
//   texImage2D, compressedTexImage2D, bufferData, renderbufferStorage[Multisample]), et retirée à sa suppression
//   (deleteTexture, deleteBuffer, deleteRenderbuffer). Une texture attachée à un framebuffer compte comme render target ;
// - tampon d'affichage du canvas WebGL : largeur x hauteur x 4 octets, x échantillons, profondeur, copie présentée ;
// - canvas 2D vivants : largeur x hauteur x 4 octets (un canvas réduit à 1 x 1 par CanvasMemory ne pèse plus rien) ;
// - tampons audio décodés ou créés : longueur x canaux x 4 octets (Web Audio range tout en flottants de 32 bits) ;
// - postes déclarés à part (voix neuronales : coût réel des modèles préparés, voiceModelBytes).
// Pourquoi : sur iPhone / iPad, WebKit tue l'onglet qui dépasse sa limite de mémoire, sans erreur JavaScript (page
// rechargée, « Un problème est survenu de manière répétée »). Ce module donne les chiffres du journal (Journal.js), du
// panneau P et du test e2e WebKit (tests/e2e/iphone.spec.js), contre le budget iPhone (IPHONE_BUDGET).
// Pur : aucun accès au navigateur à l'import (testé au banc Node, tests/memory-inventory.test.js) ; les crochets sur le
// navigateur sont posés par MemoryWatch.js.

const MB = 1048576;

// Constantes WebGL utilisées (valeurs de la norme, identiques en WebGL 1 et 2)
const GL = {
    TEXTURE_2D: 0x0DE1, TEXTURE_CUBE_MAP: 0x8513, TEXTURE_3D: 0x806F, TEXTURE_2D_ARRAY: 0x8C1A,
    TEXTURE_CUBE_MAP_POSITIVE_X: 0x8515, TEXTURE0: 0x84C0, ELEMENT_ARRAY_BUFFER: 0x8893,
};

// Octets par texel des formats internes dimensionnés. Les formats RGB sans alpha comptent comme RGBA : les cartes
// graphiques (Metal sur iPhone et iPad) n'ont pas de format RGB 8 ou 16 bits, elles les rangent en RGBA
const SIZED = {
    0x8229: 1, 0x822B: 2, 0x8051: 4, 0x8058: 4, 0x8C41: 4, 0x8C43: 4, 0x822D: 2, 0x822F: 4, 0x881B: 8, 0x881A: 8,
    0x822E: 4, 0x8230: 8, 0x8815: 16, 0x8814: 16, 0x8C3A: 4, 0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x81A5: 2, 0x81A6: 4,
    0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x84F9: 4, 0x8D48: 1, 0x8234: 2, 0x8236: 4, 0x8D7C: 4, 0x8232: 1, 0x8D8E: 4,
    0x8C3D: 4, 0x8059: 4,
};
// Formats compressés : octets par texel (blocs de 4 x 4 ; S3TC, ETC, ASTC 4x4, BPTC, PVRTC)
const COMPRESSED = {
    0x83F0: 0.5, 0x83F1: 0.5, 0x83F2: 1, 0x83F3: 1, 0x9274: 0.5, 0x9275: 0.5, 0x9276: 0.5, 0x9277: 0.5, 0x9278: 1,
    0x9279: 1, 0x93B0: 1, 0x93D0: 1, 0x8E8C: 1, 0x8E8D: 1, 0x8E8E: 1, 0x8E8F: 1, 0x8D64: 0.5, 0x8C00: 0.5, 0x8C02: 0.25,
    0x8C01: 0.25, 0x8C03: 0.5,
};
// Formats non dimensionnés (WebGL 1, ou internalformat = format) : canaux x octets du type
const CHANNELS = { 0x1908: 4, 0x1907: 4, 0x1909: 1, 0x1906: 1, 0x190A: 2, 0x1903: 1, 0x8227: 2, 0x1902: 1, 0x84F9: 1, 0x8D94: 1 };
const TYPE_BYTES = { 0x1401: 1, 0x1400: 1, 0x140B: 2, 0x8D61: 2, 0x1406: 4, 0x1403: 2, 0x1402: 2, 0x1405: 4, 0x1404: 4 };
const PACKED = { 0x8363: 2, 0x8033: 2, 0x8034: 2, 0x84FA: 4, 0x8C3B: 4, 0x8368: 4, 0x8DAD: 8 };

function bytesPerTexel(internal, format, type) {
    if (SIZED[internal]) return SIZED[internal];
    if (COMPRESSED[internal]) return COMPRESSED[internal];
    if (type && PACKED[type]) return PACKED[type];
    const channels = CHANNELS[format ?? internal] ?? CHANNELS[internal] ?? 4;
    return channels * (TYPE_BYTES[type] ?? 1);
}

// Somme des niveaux d'une pile de mipmaps (texStorage2D / 3D : niveaux alloués d'un coup)
function storageBytes(levels, width, height, depth, bpt, faces = 1, depthHalves = false) {
    let bytes = 0;
    for (let level = 0; level < levels; level++) {
        const d = depthHalves ? Math.max(1, depth >> level) : depth;
        bytes += Math.max(1, width >> level) * Math.max(1, height >> level) * d * bpt * faces;
    }
    return bytes;
}

// Tampon d'affichage d'un contexte WebGL : couleur (x échantillons si antialias), profondeur / pochoir, couleur résolue
// (antialias), et la copie présentée au compositeur (double tampon)
function drawingBufferBytes({ width, height, antialias = false, depth = true, stencil = false, samples = 4 }) {
    const pixels = width * height;
    const n = antialias ? samples : 1;
    return pixels * 4 * n + (depth || stencil ? pixels * 4 * n : 0) + (antialias ? pixels * 4 : 0) + pixels * 4;
}

function audioBufferBytes(buffer) {
    return (buffer?.length ?? 0) * (buffer?.numberOfChannels ?? 0) * 4;
}

function canvasBytes(canvas) {
    return (canvas?.width ?? 0) * (canvas?.height ?? 0) * 4;
}

// --- Suivi des allocations d'un contexte WebGL ----------------------------------------------------------------------
// Les fonctions du contexte (cette instance seulement : rien n'est changé pour un autre canvas) sont enveloppées : le
// travail ajouté est une consultation de table par appel, sans effet sur ce qui est dessiné. Un crochet qui échoue ne
// bloque jamais l'appel d'origine
class GLMemoryTracker {
    constructor(gl) {
        this.gl = gl;
        this.textures = new Map();       // WebGLTexture -> { levels: Map, storage, rt, width, height, mip, compressed }
        this.buffers = new Map();        // WebGLBuffer -> octets
        this.renderbuffers = new Map();  // WebGLRenderbuffer -> octets
        this._unit = 0;
        this._boundTextures = new Map(); // (unité * 0x10000 + cible) -> texture liée
        this._boundBuffers = new Map();  // cible -> tampon lié
        this._renderbuffer = null;
        this._wrap();
    }

    _texture(target) {
        const t = target >= GL.TEXTURE_CUBE_MAP_POSITIVE_X && target < GL.TEXTURE_CUBE_MAP_POSITIVE_X + 6 ? GL.TEXTURE_CUBE_MAP : target;
        const texture = this._boundTextures.get(this._unit * 0x10000 + t);
        if (!texture) return null;
        let record = this.textures.get(texture);
        if (!record) this.textures.set(texture, record = { levels: new Map(), storage: 0, rt: false, width: 0, height: 0, mip: 1, compressed: false });
        return record;
    }

    _wrap() {
        const gl = this.gl;
        const wrap = (name, hook) => {
            const original = gl[name];
            if (typeof original !== 'function') return;
            const bound = original.bind(gl);
            gl[name] = (...args) => {
                try { hook(args); } catch { /* jamais bloquer le rendu */ }
                return bound(...args);
            };
        };
        // Appels fréquents (plusieurs par objet dessiné) : enveloppes directes, sans tableau d'arguments
        const fast = (name, make) => {
            const original = gl[name];
            if (typeof original === 'function') gl[name] = make(original);
        };
        const self = this;
        fast('activeTexture', (original) => function (unit) { self._unit = unit - GL.TEXTURE0; return original.call(gl, unit); });
        fast('bindTexture', (original) => function (target, texture) {
            self._boundTextures.set(self._unit * 0x10000 + target, texture);
            return original.call(gl, target, texture);
        });
        fast('bindBuffer', (original) => function (target, buffer) { self._boundBuffers.set(target, buffer); return original.call(gl, target, buffer); });
        fast('bindRenderbuffer', (original) => function (target, renderbuffer) { self._renderbuffer = renderbuffer; return original.call(gl, target, renderbuffer); });
        wrap('deleteTexture', ([texture]) => { this.textures.delete(texture); });
        wrap('texStorage2D', ([target, levels, internal, width, height]) => {
            const r = this._texture(target);
            if (!r) return;
            const faces = target === GL.TEXTURE_CUBE_MAP ? 6 : 1;
            Object.assign(r, { storage: storageBytes(levels, width, height, 1, bytesPerTexel(internal), faces), width, height,
                compressed: Boolean(COMPRESSED[internal]) });
        });
        wrap('texStorage3D', ([target, levels, internal, width, height, depth]) => {
            const r = this._texture(target);
            if (!r) return;
            Object.assign(r, { storage: storageBytes(levels, width, height, depth, bytesPerTexel(internal), 1, target === GL.TEXTURE_3D), width, height });
        });
        wrap('texImage2D', (args) => {
            const [target, level, internal] = args;
            const r = this._texture(target);
            if (!r) return;
            let width, height, format, type;
            if (args.length >= 8) [, , , width, height, , format, type] = args;
            else {
                [, , , format, type] = args;
                const source = args[5];
                width = source?.naturalWidth || source?.videoWidth || source?.width || 0;
                height = source?.naturalHeight || source?.videoHeight || source?.height || 0;
            }
            r.levels.set(target * 32 + level, width * height * bytesPerTexel(internal, format, type));
            if (level === 0) Object.assign(r, { width, height });
        });
        wrap('texImage3D', ([target, level, internal, width, height, depth, , format, type]) => {
            const r = this._texture(target);
            if (!r) return;
            r.levels.set(target * 32 + level, width * height * depth * bytesPerTexel(internal, format, type));
        });
        wrap('compressedTexImage2D', ([target, level, internal, width, height]) => {
            const r = this._texture(target);
            if (!r) return;
            r.levels.set(target * 32 + level, Math.ceil(width / 4) * Math.ceil(height / 4) * 16 * (COMPRESSED[internal] ?? 1));
            r.compressed = true;
        });
        wrap('copyTexImage2D', ([target, level, internal, , , width, height]) => {
            const r = this._texture(target);
            if (r) r.levels.set(target * 32 + level, width * height * bytesPerTexel(internal));
        });
        // Mipmaps calculés après texImage2D (WebGL 1, ou sans texStorage) : un tiers de plus
        wrap('generateMipmap', ([target]) => {
            const r = this._texture(target);
            if (r && !r.storage) r.mip = 4 / 3;
        });
        const attach = (texture) => {
            const r = texture && this.textures.get(texture);
            if (r) r.rt = true;
            else if (texture) this.textures.set(texture, { levels: new Map(), storage: 0, rt: true, width: 0, height: 0, mip: 1, compressed: false });
        };
        wrap('framebufferTexture2D', ([, , , texture]) => attach(texture));
        wrap('framebufferTextureLayer', ([, , texture]) => attach(texture));

        wrap('deleteBuffer', ([buffer]) => { this.buffers.delete(buffer); });
        wrap('bufferData', ([target, data, , srcOffset, length]) => {
            const buffer = this._boundBuffers.get(target);
            if (!buffer) return;
            let bytes = 0;
            if (typeof data === 'number') bytes = data;
            else if (data) {
                const element = data.BYTES_PER_ELEMENT ?? 1;
                bytes = length ? length * element : data.byteLength - (srcOffset ?? 0) * element;
            }
            this.buffers.set(buffer, bytes);
        });

        wrap('deleteRenderbuffer', ([renderbuffer]) => { this.renderbuffers.delete(renderbuffer); });
        wrap('renderbufferStorage', ([, internal, width, height]) => {
            if (this._renderbuffer) this.renderbuffers.set(this._renderbuffer, width * height * bytesPerTexel(internal));
        });
        wrap('renderbufferStorageMultisample', ([, samples, internal, width, height]) => {
            if (this._renderbuffer) this.renderbuffers.set(this._renderbuffer, width * height * bytesPerTexel(internal) * Math.max(1, samples));
        });
    }

    // Contexte perdu : toutes ses ressources sont perdues avec lui (three.js les recrée au retour)
    reset() {
        this.textures.clear();
        this.buffers.clear();
        this.renderbuffers.clear();
        this._boundTextures.clear();
        this._boundBuffers.clear();
        this._renderbuffer = null;
    }

    summary() {
        let textures = 0, renderTargets = 0, compressed = 0, geometries = 0, textureCount = 0;
        for (const r of this.textures.values()) {
            let bytes = r.storage;
            if (!bytes) {
                for (const level of r.levels.values()) bytes += level;
                bytes *= r.mip;
            }
            if (r.rt) renderTargets += bytes;
            else {
                textures += bytes;
                textureCount++;
                if (r.compressed) compressed += bytes;
            }
        }
        for (const bytes of this.buffers.values()) geometries += bytes;
        for (const bytes of this.renderbuffers.values()) renderTargets += bytes;
        return { textures, renderTargets, geometries, compressed, textureCount, bufferCount: this.buffers.size };
    }

    // Textures les plus lourdes (diagnostic) : [{ taille, octets, rt }]
    top(n = 10) {
        return [...this.textures.values()].map((r) => {
            let bytes = r.storage;
            if (!bytes) { for (const level of r.levels.values()) bytes += level; bytes *= r.mip; }
            return { taille: `${r.width}x${r.height}`, octets: Math.round(bytes), rt: r.rt };
        }).sort((a, b) => b.octets - a.octets).slice(0, n);
    }
}

// --- Objets suivis par référence faible (canvas 2D, tampons audio) -------------------------------------------------
// Un objet ramassé par le ramasse-miettes disparaît de lui-même du compte
class WeakTally {
    constructor(bytesOf) {
        this.bytesOf = bytesOf;
        this._refs = [];
        this._seen = new WeakSet();
        this._canRef = typeof WeakRef === 'function';
    }

    add(object) {
        if (!object || this._seen.has(object)) return;
        this._seen.add(object);
        this._refs.push(this._canRef ? new WeakRef(object) : { deref: () => object });
        if (this._refs.length > 4096) this.total();   // (élagage)
    }

    // Objet qu'on sait libéré (tampon audio rendu) : retiré du compte sans attendre le ramasse-miettes
    remove(object) {
        if (!object) return;
        this._refs = this._refs.filter((ref) => ref.deref() !== object);
        this._seen.delete(object);
    }

    total() {
        let bytes = 0;
        const alive = [];
        for (const ref of this._refs) {
            const object = ref.deref();
            if (!object) continue;
            alive.push(ref);
            bytes += this.bytesOf(object);
        }
        this._refs = alive;
        return bytes;
    }

    get count() {
        return this._refs.length;
    }

    // Objets vivants, les plus lourds d'abord (diagnostic)
    top(n = 10) {
        return this._refs.map((ref) => ref.deref()).filter(Boolean).map((object) => ({ object, bytes: this.bytesOf(object) }))
            .sort((a, b) => b.bytes - a.bytes).slice(0, n);
    }
}

// --- Inventaire et budget --------------------------------------------------------------------------------------------
const CATEGORIES = {
    textures: 'textures', geometries: 'géométries', renderTargets: 'render targets', drawingBuffer: "tampon d'affichage",
    canvas2d: 'canvas 2D', audio: 'sons décodés', voices: 'voix (modèles)',
};

// Voix neuronales (Piper dans ONNX Runtime, fil de calcul de RadioVoices.js) : coût réel en mémoire, pas la taille des
// fichiers .onnx comptée jusqu'au 22/12/2026, 2,7 fois moins (US-183, V4). Relevé de tools/memoire-cibles.mjs --voix
// (Chromium de Playwright, Windows, 22/12/2026 ; mémoire privée des processus de rendu, page avec le fil de calcul seul : 86 Mo) :
// premier modèle 332 Mo (ONNX Runtime et phonétiseur compris), chaque modèle suivant 1,0 à 1,7 fois son fichier (moyenne
// 1,32), première phrase calculée par le fil +100 Mo (données d'espeak-ng et tampons de calcul : 69 à 131 Mo mesurés sur
// trois relevés des 21 et 22/12/2026, une fois par fil, quel que soit le nombre de voix). Tout est rendu à l'arrêt du fil
// (100 à 105 Mo). WebKit : ~400 Mo par
// modèle relevés sur iPhone (RadioVoices.js), non relu au même banc.
// files : octets du fichier de chaque modèle préparé ; spoken : au moins une phrase calculée par ce fil
const VOICE_RUNTIME = 252 * MB, VOICE_PER_FILE = 1.32, VOICE_FIRST_PHRASE = 100 * MB;
function voiceModelBytes({ files = [], spoken = false } = {}) {
    if (!files.length && !spoken) return 0;
    return Math.round(VOICE_RUNTIME + files.reduce((sum, bytes) => sum + bytes * VOICE_PER_FILE, 0) + (spoken ? VOICE_FIRST_PHRASE : 0));
}

// gl : résumé d'un GLMemoryTracker ; drawingBuffer, canvas2d, audio, voices : octets
function inventory({ gl = {}, drawingBuffer = 0, canvas2d = 0, audio = 0, voices = 0 } = {}) {
    const inv = {
        textures: gl.textures ?? 0, geometries: gl.geometries ?? 0, renderTargets: gl.renderTargets ?? 0,
        drawingBuffer, canvas2d, audio, voices,
    };
    inv.total = Object.values(inv).reduce((a, b) => a + b, 0);
    inv.compressedTextures = gl.compressed ?? 0;
    return inv;
}

// Budget iPhone (octets), à chaque étape du jeu. Apple ne publie aucune limite ; celle de WebKit dépend de l'appareil et
// de la pression mémoire (« non relu » : ordres de grandeur rapportés, voir docs/archive/feuille-de-route.md) : onglets tués
// vers 1,4 à 2 Go sur iPhone de 3-4 Go (WebKit 291677, three.js « Memory limit crash on iOS 26 »), ~430 à 500 Mo
// atteints sans mal sur les plus petits. Le budget vise le bas de cette fourchette : 400 Mo pour l'inventaire ci-dessus,
// plus ~150 Mo de tas JavaScript et les copies côté processeur de three.js, hors inventaire
const IPHONE_BUDGET = {
    total: 400 * MB,
    textures: 200 * MB,
    canvas2d: 64 * MB,
    audio: 32 * MB,
    renderTargets: 32 * MB,   // render targets et tampon d'affichage réunis
    voices: 0,                // aucune voix neuronale chargée d'office sur iPhone
};

// Postes qui dépassent : [{ poste, octets, max }]
function overBudget(inv, budget = IPHONE_BUDGET) {
    const over = [];
    const check = (name, bytes, max) => { if (max !== undefined && bytes > max) over.push({ poste: name, octets: bytes, max }); };
    check('total', inv.total, budget.total);
    check('textures', inv.textures, budget.textures);
    check('canvas2d', inv.canvas2d, budget.canvas2d);
    check('audio', inv.audio, budget.audio);
    check('renderTargets', inv.renderTargets + inv.drawingBuffer, budget.renderTargets);
    check('voices', inv.voices, budget.voices);
    return over;
}

const toMB = (bytes) => Math.round(bytes / MB * 10) / 10;

// En Mo arrondis au dixième, pour le journal et les rapports
function inventoryMB(inv) {
    return Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, toMB(v)]));
}

// Une ligne lisible : « 412 Mo : textures 180 · géométries 63 · … »
function formatInventory(inv) {
    const mb = (v) => `${Math.round(v / MB)}`;
    const parts = Object.entries(CATEGORIES).filter(([k]) => inv[k] > 0).map(([k, label]) => `${label} ${mb(inv[k])}`);
    return `${mb(inv.total)} Mo : ${parts.join(' · ')}`;
}

export {
    MB, GL, bytesPerTexel, storageBytes, drawingBufferBytes, audioBufferBytes, canvasBytes, GLMemoryTracker, WeakTally,
    CATEGORIES, inventory, IPHONE_BUDGET, overBudget, inventoryMB, formatInventory, toMB, voiceModelBytes,
};
