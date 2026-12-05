// Sonde des images (03/12/2026, images figées du F-15 sur iPhone) : durée de chaque image, et travail WebGL fait pendant
// l'image et entre deux images, compté et chronométré par sorte d'appel, pour attribuer chaque image longue à sa cause :
// - programmes : createProgram, shaderSource, compileShader, attachShader, linkProgram (lancement de la compilation) ;
// - etat-programmes : getProgramParameter, getShaderParameter, getUniformLocation, getActiveUniform… : le premier de ces
//   appels attend la fin de la compilation (sans KHR_parallel_shader_compile, c'est là que la compilation fige l'image) ;
// - textures : texImage2D, texSubImage2D, texStorage2D, generateMipmap… (envoi d'images à la carte graphique) ;
// - tampons : bufferData, bufferSubData (géométries envoyées) ;
// - premier-dessin : dessin fait avec un programme jamais utilisé pour dessiner (le pilote finit alors souvent la
//   compilation ou l'état du programme : compilation différée) ; dessin : tous les autres dessins ;
// - lecture : readPixels, clientWaitSync, finish, getBufferSubData (attente de la carte graphique ; getBufferSubData :
//   relecture asynchrone de three.js, readRenderTargetPixelsAsync, rendue hors des images) ;
// - minuteries : rappels de setTimeout / setInterval et messages des workers, hors des images (tranches de FrameBudget,
//   chargements, relief construit en arrière-plan).
// Une image = un instant de requestAnimationFrame (tous les rappels de cet instant) ; sa durée = intervalle depuis
// l'instant précédent (ms). Le travail entre deux images (minuteries, messages, décodage, chargement) est compté à part
// (« avant ») et attribué à l'image qui suit. `dessins` : appels de dessin de l'image ; une image sans dessin (dessin
// suspendu le temps d'une compilation, voir js/sim/Warmup.js checkNewShaders) laisse l'écran figé : la durée vue par le
// joueur est alors l'intervalle entre deux images dessinées (visibleFrames).
// Appels lents (plus de SLOW ms) : gardés un à un avec l'objet en cause (programme, source d'une texture) pour être
// nommés à la fin (window.__images.nommer : matière et maillage du programme, texture et sa matière) : `lents`.
// frameProbeInit : injecté avant les scripts de la page (context.addInitScript) ; options : { parallel } (false :
// KHR_parallel_shader_compile caché, comme sur un navigateur qui ne l'a pas). Relevé : window.__images (frames, lents,
// mark(nom) pour poser des repères, since(t) pour lire les images depuis t). Utilisé par tests/e2e/images-vol.spec.js
// (banc images-commun.js).
export function frameProbeInit(options = {}) {
    const { parallel = true } = options;
    const SLOW = 4;   // ms : appel WebGL gardé un à un pour être nommé (minuteries : 16 ms)
    const now = () => performance.now();
    const CATEGORIES = ['programmes', 'etat-programmes', 'textures', 'tampons', 'premier-dessin', 'dessin', 'lecture', 'minuteries'];
    const empty = () => Object.fromEntries(CATEGORIES.map((c) => [c, { n: 0, ms: 0 }]));
    const refs = [];   // objets en cause des appels lents (programmes, sources des textures), nommés à la fin
    const probe = window.__images = {
        frames: [],           // { t, ms, travail, avant, pendant, dessins, phase, vue, avion, programmesNeufs, taille (canvas : largeur x hauteur) }
        marks: [],            // { t, nom }
        lents: [],            // { t (instant de l'image en cours, ou de celle qui suit), cat, ms, ref (indice de refs), info }
        mark(nom) { probe.marks.push({ t: now(), nom }); },
        since(t) { return probe.frames.filter((f) => f.t >= t); },
        parallel,
        // Nom des objets en cause des appels lents (indices de refs) : programme -> maillage et matière qui l'utilisent
        // (sinon nom du programme de three.js et uniformes de son fragment shader : post-traitement, ombre, nuages),
        // source d'une texture -> texture, maillage et matière (sinon sorte et taille de la source)
        // Clé de cache (three.js) des programmes en cause (indices de refs), et ce qui la distingue de la clé la plus proche
        // d'un autre programme de même nom déjà fait : la variante qui a obligé à compiler (lumières, brouillard, ombres…)
        cles(indices) {
            const programs = window.esmeDebug?.renderer?.info.programs ?? [];
            const out = {};
            for (const i of new Set(indices)) {
                const three = programs.find((p) => p.program === refs[i]?.program);
                if (!three || out[three.id]) continue;
                const mine = three.cacheKey.split(',');
                let best = null;
                for (const other of programs) {
                    if (other === three || other.name !== three.name) continue;
                    const theirs = other.cacheKey.split(',');
                    if (theirs.length !== mine.length) continue;
                    const diff = mine.map((v, k) => (v === theirs[k] ? null : `#${k} ${theirs[k].slice(0, 40)} -> ${v.slice(0, 40)}`)).filter(Boolean);
                    if (!best || diff.length < best.length) best = diff;
                }
                out[three.id] = { nom: three.name, ref: i, differe: best ?? 'aucun programme de même nom', cle: three.cacheKey.length > 600 ? `${three.cacheKey.slice(0, 600)}…` : three.cacheKey };
            }
            return Object.values(out);
        },
        nommer(indices) {
            const renderer = window.esmeDebug?.renderer, scene = window.esmeDebug?.scene;
            const gl = renderer?.getContext();
            const byProgram = new Map(), bySource = new Map();
            // (nom de l'objet ou de ses parents, puis sorte d'objet et de géométrie : « aerodromes / InstancedMesh CylinderGeometry »)
            const label = (o) => `${o?.name || o?.parent?.name || o?.parent?.parent?.name || '?'} / ${o?.type ?? '?'} ${o?.geometry?.type ?? ''}`.trim();
            const visitMaterial = (mesh, material) => {
                if (!material || !renderer) return;
                const props = renderer.properties.get(material);
                for (const program of props.programs ? props.programs.values() : [props.currentProgram].filter(Boolean)) {
                    if (program?.program && !byProgram.has(program.program)) byProgram.set(program.program, `${label(mesh)} / ${material.name || material.type}`);
                }
                for (const value of [...Object.values(material), ...Object.values(material.uniforms ?? {}).map((u) => u?.value)]) {
                    if (!value?.isTexture) continue;
                    const source = value.source?.data ?? value.image;
                    if (source && typeof source === 'object' && !bySource.has(source)) bySource.set(source, `${value.name || 'texture'} de ${label(mesh)} / ${material.name || material.type}`);
                }
            };
            scene?.traverse((o) => {
                for (const m of [o.material].flat()) visitMaterial(o, m);
                if (o.customDepthMaterial) visitMaterial(o, o.customDepthMaterial);
            });
            const programs = renderer?.info.programs ?? [];
            const describeProgram = (glProgram) => {
                if (!glProgram) return null;
                if (byProgram.has(glProgram)) return byProgram.get(glProgram);
                const three = programs.find((p) => p.program === glProgram);
                let hint = '';
                try {
                    const sources = (gl.getAttachedShaders(glProgram) ?? []).map((s) => gl.getShaderSource(s) ?? '');
                    const fragment = sources.find((src) => /gl_FragColor|pc_fragColor|out\s+highp\s+vec4|out\s+vec4/.test(src)) ?? sources.at(-1) ?? '';
                    const names = [...fragment.matchAll(/uniform\s+\w+\s+(\w+)\s*(?:\[\s*\w+\s*\])?\s*;/g)].map((m) => m[1])
                        .filter((n) => !/^(isOrthographic|cameraPosition|viewMatrix|toneMappingExposure|opacity|diffuse|emissive|fogColor|fogNear|fogFar|fogDensity|logDepthBufFC|projectionMatrix|modelViewMatrix)$/.test(n));
                    const define = fragment.match(/#define SHADER_NAME (\S+)/)?.[1];
                    hint = `${define ? `${define} ` : ''}${names.slice(0, 5).join(',')}`;
                } catch { /* programme effacé */ }
                return three ? `${three.name} hors scène${hint ? ` (${hint})` : ''}` : `programme ${hint || 'effacé'}`;
            };
            const describeSource = (source) => {
                if (bySource.has(source)) return bySource.get(source);
                const size = source.width ? `${source.width}×${source.height}` : source.byteLength ? `${Math.round(source.byteLength / 1024)} Ko` : '';
                const kind = source.constructor?.name ?? typeof source;
                return `${kind} ${size}${source.src ? ` ${String(source.src).split('/').pop().slice(0, 60)}` : ''}`;
            };
            return indices.map((i) => {
                const ref = refs[i];
                if (!ref) return null;
                // (premier dessin : objet three.js dessiné, utile pour les programmes « hors scène » : ombres, post-traitement)
                if ('program' in ref) {
                    const name = describeProgram(ref.program);
                    return ref.objet && name && !name.startsWith(ref.objet) ? `${name} <- ${ref.objet}` : name;
                }
                if (ref.source) return describeSource(ref.source);
                return null;
            });
        },
    };
    let current = empty(), between = empty(), inFrame = false, frameTs = null, frame = null, lastTs = null, draws = 0;
    const add = (category, ms) => {
        const bucket = (inFrame ? current : between)[category];
        bucket.n++;
        bucket.ms += ms;
    };
    const slow = (cat, ms, ref, info) => {
        refs.push(ref);
        probe.lents.push({ t: inFrame ? Math.round(frameTs * 10) / 10 : null, hors: !inFrame, cat, ms: Math.round(ms * 10) / 10, ref: refs.length - 1, info });
        if (probe.lents.length > 20000) probe.lents.splice(0, 5000);
    };
    const drawnPrograms = new WeakSet();
    const createdAt = new WeakMap();   // programme -> instant de sa création (attachShader) : compilé juste avant, ou bien avant
    // Objet three.js en cours de dessin (renderBufferDirect du renderer du jeu, enveloppé à son premier dessin) : nomme
    // l'objet d'un programme dessiné pour la première fois même quand le programme n'est pas celui de sa matière (passe
    // d'ombre : matière de profondeur ; « hors scène » sinon)
    let drawnObject, hookedRenderer = null;
    const drawnLabel = () => {
        if (!drawnObject) return undefined;
        const [o, material, camera] = drawnObject;
        const path = [];
        for (let n = o?.parent; n && path.length < 4; n = n.parent) if (n.name) path.push(n.name);
        return `${o?.name || '?'}${path.length ? ` (dans ${path.join(' < ')})` : ''} / ${o?.type ?? '?'} ${o?.geometry?.type ?? ''} / ${material?.name || material?.type}${camera?.isOrthographicCamera ? ' (ombre)' : ''}`;
    };
    const hookRenderer = () => {
        const renderer = window.esmeDebug?.renderer;
        if (!renderer || typeof renderer.renderBufferDirect !== 'function') return;
        hookedRenderer = renderer;
        const native = renderer.renderBufferDirect;
        renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
            drawnObject = [object, material, camera];   // (nommé seulement au premier dessin d'un programme : drawnLabel)
            try { return native.call(this, camera, scene, geometry, material, object, group); } finally { drawnObject = undefined; }
        };
    };
    const shaderProgram = new WeakMap();   // shader -> programme (attachShader)
    let program = null, newPrograms = 0;
    let lastCanvas = null;   // (canvas du dernier dessin : taille de l'image rendue, changements de résolution)
    // Image terminée : rangée (ses comptes arrondis)
    const round = (b) => Object.fromEntries(Object.entries(b).filter(([, v]) => v.n).map(([k, v]) => [k, { n: v.n, ms: Math.round(v.ms * 10) / 10 }]));
    function closeFrame() {
        if (!frame) return;
        frame.pendant = round(current);
        frame.programmesNeufs = newPrograms;
        frame.dessins = draws;
        if (lastCanvas) frame.taille = `${lastCanvas.width}x${lastCanvas.height}`;
        probe.frames.push(frame);
        if (probe.frames.length > 40000) probe.frames.splice(0, 10000);
        current = empty();
        newPrograms = 0;
        draws = 0;
        frame = null;
    }
    const nativeRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => nativeRaf((ts) => {
        if (ts !== frameTs) {
            closeFrame();
            frameTs = ts;
            // (appels lents faits entre deux images : rattachés à l'image qui commence)
            for (let i = probe.lents.length - 1; i >= 0 && probe.lents[i].t === null; i--) probe.lents[i].t = Math.round(ts * 10) / 10;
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

    // Minuteries et messages des workers (hors image) : chronométrés, les longs (> 4 SLOW) gardés avec leur origine
    const origin = () => String(new Error().stack ?? '').split('\n').slice(3, 6)
        .map((l) => l.trim().replace(/^at\s+/, '').replace(/https?:\/\/[^/]+\//, '').replace(/\?[^:)]*/, '')).join(' < ').slice(0, 200);
    const timed = (fn, where) => function (...args) {
        if (inFrame) return fn.apply(this, args);
        const t = now();
        try { return fn.apply(this, args); } finally {
            const ms = now() - t;
            add('minuteries', ms);
            if (ms > SLOW * 4) slow('minuteries', ms, null, where);
        }
    };
    for (const name of ['setTimeout', 'setInterval']) {
        const native = window[name].bind(window);
        window[name] = (fn, ...rest) => (typeof fn === 'function' ? native(timed(fn, `${name} ${origin()}`), ...rest) : native(fn, ...rest));
    }
    if (window.Worker) {
        // (même enveloppe pour une même fonction : removeEventListener la retrouve)
        const wrapped = new WeakMap();
        const wrap = (type, fn) => {
            if (type !== 'message' || typeof fn !== 'function') return fn;
            if (!wrapped.has(fn)) wrapped.set(fn, timed(fn, `worker ${origin()}`));
            return wrapped.get(fn);
        };
        const addListener = Worker.prototype.addEventListener, removeListener = Worker.prototype.removeEventListener;
        Worker.prototype.addEventListener = function (type, fn, ...rest) { return addListener.call(this, type, wrap(type, fn), ...rest); };
        Worker.prototype.removeEventListener = function (type, fn, ...rest) { return removeListener.call(this, type, wrap(type, fn), ...rest); };
        const desc = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage');
        if (desc?.set) {
            Object.defineProperty(Worker.prototype, 'onmessage', {
                configurable: true, get() { return desc.get.call(this); },
                set(fn) { desc.set.call(this, typeof fn === 'function' ? timed(fn, `worker ${origin()}`) : fn); },
            });
        }
    }

    const CALLS = {
        programmes: ['createProgram', 'createShader', 'shaderSource', 'compileShader', 'attachShader', 'linkProgram'],
        'etat-programmes': ['getProgramParameter', 'getShaderParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getUniformLocation',
            'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'getUniformBlockIndex', 'getShaderPrecisionFormat'],
        textures: ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'texStorage3D', 'compressedTexImage2D',
            'compressedTexSubImage2D', 'generateMipmap', 'copyTexSubImage2D', 'copyTexImage2D'],
        tampons: ['bufferData', 'bufferSubData'],
        lecture: ['readPixels', 'clientWaitSync', 'finish', 'getBufferSubData'],
    };
    const DRAWS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'];
    // Objet en cause d'un appel lent (programme ; texture : source de l'image ; tampon : taille) et détail
    const subject = (category, name, args) => {
        if (category === 'programmes' || category === 'etat-programmes') {
            const target = args[0];
            return [{ program: shaderProgram.get(target) ?? (target instanceof WebGLProgram ? target : null) }, name];
        }
        if (category === 'textures') {
            const source = [...args].reverse().find((a) => a && typeof a === 'object');
            const size = typeof args[3] === 'number' && typeof args[4] === 'number' ? `${args[3]}×${args[4]}` : '';
            return [source ? { source } : null, `${name} ${size}`.trim()];
        }
        if (category === 'tampons') {
            const data = args[1];
            return [null, `${name} ${typeof data === 'number' ? data : data?.byteLength ?? '?'} o`];
        }
        return [null, name];
    };
    for (const proto of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype].filter(Boolean)) {
        for (const [category, names] of Object.entries(CALLS)) {
            for (const name of names) {
                const native = proto[name];
                if (typeof native !== 'function') continue;
                proto[name] = function (...args) {
                    const t = now();
                    try { return native.apply(this, args); } finally {
                        const ms = now() - t;
                        add(category, ms);
                        if (ms > SLOW) {
                            const [ref, info] = subject(category, name, args);
                            slow(category, ms, ref, info);
                        }
                    }
                };
            }
        }
        const attachShader = proto.attachShader;
        proto.attachShader = function (p, shader) {
            shaderProgram.set(shader, p);
            if (!createdAt.has(p)) createdAt.set(p, now());
            return attachShader.call(this, p, shader);
        };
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
                if (first && !hookedRenderer) hookRenderer();
                if (first) {
                    drawnPrograms.add(program);
                    if (inFrame) newPrograms++;
                }
                if (inFrame) draws++;
                if (this.canvas) lastCanvas = this.canvas;
                const t = now();
                try { return native.apply(this, args); } finally {
                    const ms = now() - t;
                    add(first ? 'premier-dessin' : 'dessin', ms);
                    // (premier dessin d'un programme pendant une image : toujours gardé, pour le nommer même rapide)
                    if (ms > SLOW || (first && inFrame)) slow(first ? 'premier-dessin' : 'dessin', ms, { program, objet: first ? `${drawnLabel() ?? '?'}, programme créé ${createdAt.has(program) ? `${((now() - createdAt.get(program)) / 1000).toFixed(1)} s avant` : 'avant la sonde'}` : undefined }, name);
                }
            };
        }
        if (!parallel) {
            const getExtension = proto.getExtension, getSupported = proto.getSupportedExtensions;
            proto.getExtension = function (name) { return /parallel_shader_compile/i.test(name) ? null : getExtension.call(this, name); };
            proto.getSupportedExtensions = function () { return (getSupported.call(this) ?? []).filter((n) => !/parallel_shader_compile/i.test(n)); };
        }
    }
}

// Cause d'un travail compté (`gl` : ms par sorte d'appel), sur une durée `ms` dont `travail` ms dans les rappels d'image :
// la sorte d'appel qui a pris le plus de temps (20 ms au moins ; dessins ordinaires exclus), sinon « javascript »
// (travail des rappels hors WebGL), sinon « hors image » (rien de mesuré : ramasse-miettes, chargement, navigateur,
// carte graphique), sinon « dessin »
function causeOf(gl, ms, travail) {
    const [top, topMs] = Object.entries(gl).filter(([k]) => k !== 'dessin').sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const glMs = Object.entries(gl).filter(([k]) => k !== 'minuteries').reduce((a, [, v]) => a + v, 0);
    return topMs >= 20 ? top : travail - glMs >= 40 ? 'javascript' : travail < ms / 2 ? 'hors image' : 'dessin';
}

// Travail qui a rempli l'intervalle entre l'image `run[0]` et l'image `run.at(-1)` : rappels des images du début jusqu'à
// l'avant-dernière (pendant, travail), et ce qui s'est passé entre deux images, de la deuxième à la dernière (avant)
function intervalWork(run) {
    const gl = {};
    let travail = 0;
    const put = (part) => { for (const [k, v] of Object.entries(part ?? {})) gl[k] = Math.round(((gl[k] ?? 0) + v.ms) * 10) / 10; };
    run.forEach((f, i) => {
        if (i < run.length - 1) {
            travail += f.travail;
            put(f.pendant);
        }
        if (i > 0) put(f.avant);
    });
    return { gl, travail: Math.round(travail * 10) / 10 };
}

// Images de plus de `limit` ms parmi `frames` (relevé de la sonde : intervalle entre deux rappels d'image), avec le
// travail qui a rempli l'intervalle et sa cause la plus probable (causeOf) ; `debut` : instant de l'image précédente
export function longFrames(frames, limit = 100) {
    const out = [];
    for (let i = 1; i < frames.length; i++) {
        const f = frames[i];
        if (f.ms <= limit) continue;
        const { gl, travail } = intervalWork([frames[i - 1], f]);
        out.push({ ...f, debut: frames[i - 1].t, gl, travail, cause: causeOf(gl, f.ms, travail) });
    }
    return out;
}

// Images vues par le joueur : intervalle entre deux images DESSINÉES (une image sans dessin laisse l'écran figé) ; chaque
// image dessinée porte le travail fait depuis la précédente dessinée (`sautees` : images sans dessin entre les deux ;
// `debut` : instant de la précédente dessinée)
export function visibleFrames(frames) {
    const out = [];
    let start = -1;
    for (let i = 0; i < frames.length; i++) {
        if (!frames[i].dessins) continue;
        if (start >= 0) {
            const run = frames.slice(start, i + 1), f = frames[i];
            const { gl, travail } = intervalWork(run);
            const ms = Math.round((f.t - frames[start].t) * 10) / 10;
            out.push({ ...f, ms, debut: frames[start].t, gl, travail, sautees: run.length - 2, cause: causeOf(gl, ms, travail) });
        }
        start = i;
    }
    return out;
}

// Appels lents (relevé `lents` de la sonde) faits dans l'intervalle d'une image longue (debut, t] : pendant les rappels
// des images de debut (compris) à t (exclu), ou entre deux images jusqu'à t (compris)
export function slowCallsIn(lents, frame) {
    return lents.filter((c) => (c.hors ? c.t > frame.debut && c.t <= frame.t : c.t >= frame.debut && c.t < frame.t));
}
