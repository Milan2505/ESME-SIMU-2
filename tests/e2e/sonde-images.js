// Sonde des images (03/12/2026, images figées du F-15 sur iPhone) : durée de chaque image, et travail WebGL fait pendant
// l'image et entre deux images, compté et chronométré par sorte d'appel, pour attribuer chaque image longue à sa cause :
// - programmes : createProgram, shaderSource, compileShader, attachShader, linkProgram (lancement de la compilation) ;
// - etat-programmes : getProgramParameter, getShaderParameter, getUniformLocation, getActiveUniform… : le premier de ces
//   appels attend la fin de la compilation (sans KHR_parallel_shader_compile, c'est là que la compilation fige l'image) ;
// - textures : texImage2D, texSubImage2D, texStorage2D, generateMipmap… (envoi d'images à la carte graphique) ;
// - tampons : bufferData, bufferSubData (géométries envoyées) ;
// - premier-dessin : dessin fait avec un programme jamais utilisé pour dessiner (le pilote finit alors souvent la
//   compilation ou l'état du programme : compilation différée) ; dessin : tous les autres dessins ;
// - lecture : readPixels, clientWaitSync, finish (attente de la carte graphique).
// Une image = un instant de requestAnimationFrame (tous les rappels de cet instant) ; sa durée vue par le joueur =
// intervalle depuis l'instant précédent (ms). Le travail entre deux images (minuteries, messages, décodage, chargement)
// est compté à part (« avant ») et attribué à l'image qui suit.
// frameProbeInit : injecté avant les scripts de la page (context.addInitScript) ; options : { parallel } (false :
// KHR_parallel_shader_compile caché, comme sur un navigateur qui ne l'a pas). Relevé : window.__images
// (frames, mark(nom) pour poser des repères, since(t) pour lire les images depuis t). Utilisé par tests/e2e/images-iphone.spec.js
// et tools/mesure-images-vol.mjs.
export function frameProbeInit(options = {}) {
    const { parallel = true } = options;
    const now = () => performance.now();
    const CATEGORIES = ['programmes', 'etat-programmes', 'textures', 'tampons', 'premier-dessin', 'dessin', 'lecture'];
    const empty = () => Object.fromEntries(CATEGORIES.map((c) => [c, { n: 0, ms: 0 }]));
    const probe = window.__images = {
        frames: [],           // { t, ms, travail, avant, pendant, phase, vue, avion, programmesNeufs }
        marks: [],            // { t, nom }
        mark(nom) { probe.marks.push({ t: now(), nom }); },
        since(t) { return probe.frames.filter((f) => f.t >= t); },
        parallel,
    };
    let current = empty(), between = empty(), inFrame = false, frameTs = null, frame = null, lastTs = null;
    const add = (category, ms) => {
        const bucket = (inFrame ? current : between)[category];
        bucket.n++;
        bucket.ms += ms;
    };
    const drawnPrograms = new WeakSet();
    let program = null, newPrograms = 0;
    // Image terminée : rangée (ses comptes arrondis)
    const round = (b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v.n).map(([k, v]) => [k, { n: v.n, ms: Math.round(v.ms * 10) / 10 }]));
    function closeFrame() {
        if (!frame) return;
        frame.pendant = round(current);
        frame.programmesNeufs = newPrograms;
        probe.frames.push(frame);
        if (probe.frames.length > 40000) probe.frames.splice(0, 10000);
        current = empty();
        newPrograms = 0;
        frame = null;
    }
    const nativeRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => nativeRaf((ts) => {
        if (ts !== frameTs) {
            closeFrame();
            frameTs = ts;
            let phase = null, vue = null, avion = null;
            try {
                phase = window.__sim?.phase ?? null;
                avion = window.__sim?.aircraftType ?? null;
                vue = window.esmeDebug?.chaseView?.() === false ? 'cabine' : 'exterieure';
            } catch { /* page pas encore prête */ }
            frame = { t: Math.round(ts * 10) / 10, ms: lastTs === null ? 0 : Math.round((ts - lastTs) * 10) / 10, travail: 0, avant: round(between), phase, vue, avion };
            between = empty();
            lastTs = ts;
        }
        const start = now();
        inFrame = true;
        try {
            callback(ts);
        } finally {
            inFrame = false;
            if (frame) frame.travail = Math.round((frame.travail + now() - start) * 10) / 10;
        }
    });

    const CALLS = {
        programmes: ['createProgram', 'createShader', 'shaderSource', 'compileShader', 'attachShader', 'linkProgram'],
        'etat-programmes': ['getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation',
            'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'getUniformBlockIndex', 'getShaderPrecisionFormat'],
        textures: ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexImage2D',
            'compressedTexSubImage2D', 'generateMipmap', 'copyTexSubImage2D', 'copyTexImage2D'],
        tampons: ['bufferData', 'bufferSubData'],
        lecture: ['readPixels', 'clientWaitSync', 'finish'],
    };
    const DRAWS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'];
    for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean)) {
        for (const [category, names] of Object.entries(CALLS)) {
            for (const name of names) {
                const native = proto[name];
                if (typeof native !== 'function') continue;
                proto[name] = function (...args) {
                    const t = now();
                    try { return native.apply(this, args); } finally { add(category, now() - t); }
                };
            }
        }
        const useProgram = proto.useProgram;
        proto.useProgram = function (p) {
            program = p;
            return useProgram.call(this, p);
        };
        for (const name of DRAWS) {
            const native = proto[name];
            if (typeof native !== 'function') continue;
            proto[name] = function (...args) {
                const first = program && !drawnPrograms.has(program);
                if (first) {
                    drawnPrograms.add(program);
                    if (inFrame) newPrograms++;
                }
                const t = now();
                try { return native.apply(this, args); } finally { add(first ? 'premier-dessin' : 'dessin', now() - t); }
            };
        }
        if (!parallel) {
            const getExtension = proto.getExtension, getSupported = proto.getSupportedExtensions;
            proto.getExtension = function (name) { return /parallel_shader_compile/i.test(name) ? null : getExtension.call(this, name); };
            proto.getSupportedExtensions = function () { return (getSupported.call(this) ?? []).filter((n) => !/parallel_shader_compile/i.test(n)); };
        }
    }
}

// Images de plus de `limit` ms parmi `frames` (relevé de la sonde), avec leur cause la plus probable : la sorte d'appel
// WebGL qui a pris le plus de temps pendant l'image ou juste avant, sinon « JavaScript » (travail de l'image hors WebGL)
// ou « hors image » (rien de mesuré : ramasse-miettes, chargement, navigateur)
export function longFrames(frames, limit = 100) {
    return frames.filter((f) => f.ms > limit).map((f) => {
        const gl = {};
        for (const part of [f.avant, f.pendant]) for (const [k, v] of Object.entries(part ?? {})) gl[k] = (gl[k] ?? 0) + v.ms;
        const [top, topMs] = Object.entries(gl).filter(([k]) => k !== 'dessin').sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
        const glMs = Object.values(gl).reduce((a, b) => a + b, 0);
        const cause = topMs >= 20 ? top : f.travail - glMs >= 40 ? 'javascript' : f.travail < f.ms / 2 ? 'hors image' : 'dessin';
        return { ...f, cause };
    });
}
