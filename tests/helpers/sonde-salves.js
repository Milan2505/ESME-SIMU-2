// Banc des salves de scintillement (US-157, tests/sonde-scintillement.test.js) : la vraie sonde de l'image et le vrai
// moniteur, d'avant US-157 (copies de 3afa912 dans tests/helpers/us157-avant/) ou d'aujourd'hui (js/), branchés l'un sur
// l'autre comme dans le jeu, sur un faux contexte WebGL 2 dont chaque barrière (fenceSync) passe LAG images après sa pose.
// Avant US-157, la relecture était celle de three.js 0.174 (WebGLRenderer.readRenderTargetPixelsAsync et probeAsync,
// transcrits ici : nouveau tampon, barrière, flush, minuteur de 4 ms qui consulte la barrière, lecture puis suppression) ;
// le minuteur tourne entre deux images. LAG 0 : relecture finie avant l'image suivante (cadence basse : carte graphique
// en avance) ; LAG 2 : 2 images sur 3 relues par l'ancienne sonde, le taux mesuré sur le banc (US-155 § 5 : 1 114
// relectures de 4 images pour environ 6 660 images).
// Image : chaque ligne de la vignette porte la luminance lumaOf(numéro de l'image), codée sur 8 bits comme par le shader
// (L / (1 + L)) et décodée par la sonde.
import { OutputProbePass as NewProbe, COLS, ROWS } from '../../js/OutputProbe.js';
import { AnomalyMonitor as NewMonitor } from '../../js/AnomalyMonitor.js';
import { OutputProbePass as OldProbe } from './us157-avant/OutputProbe.js';
import { AnomalyMonitor as OldMonitor } from './us157-avant/AnomalyMonitor.js';

const encode = (L) => Math.round(255 * L / (1 + L));

// (nanOf(numéro de l'image) : toutes ses cases NaN)
function fake(lag, lumaOf, nanOf = () => false) {
    const timers = [];
    let current = null;
    const gl = {
        PIXEL_PACK_BUFFER: 0x88EB, STREAM_READ: 0x88E1, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
        SYNC_GPU_COMMANDS_COMPLETE: 0x9117, SYNC_STATUS: 0x9114, SIGNALED: 0x9119, UNSIGNALED: 0x9118,
        SYNC_FLUSH_COMMANDS_BIT: 0x1, ALREADY_SIGNALED: 0x911A, TIMEOUT_EXPIRED: 0x911B, CONDITION_SATISFIED: 0x911C,
        WAIT_FAILED: 0x911D,
        frame: 0, bound: null, canvas: { addEventListener() {}, removeEventListener() {} },
        isContextLost: () => false,
        createBuffer: () => ({ data: null }),
        deleteBuffer() {},
        bindBuffer(target, buffer) { gl.bound = buffer; },
        bufferData(target, size) { gl.bound.data = new Uint8Array(size); },
        flush() {},
        // (cible liée : lignes dessinées, numéro de l'image de chacune ; case : luminance, NaN selon nanOf, jamais aberrante,
        // plus forte luminance = luminance ; octets r, g, b, a écrits d'un coup, petit-boutiste)
        readPixels(x, y, width, height) {
            const buffer = gl.bound;
            const words = new Uint32Array(buffer.data.buffer, buffer.data.byteOffset, buffer.data.length / 4);
            for (let r = 0; r < height / ROWS; r++) {
                const v = encode(lumaOf(current.rows[r]));
                words.fill((v | (nanOf(current.rows[r]) ? 255 << 8 : 0) | (v << 24)) >>> 0, r * COLS * ROWS, (r + 1) * COLS * ROWS);
            }
            buffer.snapshot = buffer.data.slice();
        },
        fenceSync: () => ({ at: gl.frame }),
        deleteSync() {},
        _done: (sync) => gl.frame - sync.at >= lag,
        getSyncParameter: (sync) => (gl._done(sync) ? gl.SIGNALED : gl.UNSIGNALED),
        clientWaitSync: (sync) => (gl._done(sync) ? gl.CONDITION_SATISFIED : gl.TIMEOUT_EXPIRED),
        getBufferSubData(target, offset, dst) { dst.set(gl.bound.snapshot.subarray(0, dst.length)); },
    };
    const renderer = {
        domElement: gl.canvas,
        getContext: () => gl,
        getRenderTarget: () => current,
        setRenderTarget(target) { current = target; },
        render() { if (current) (current.rows ??= [])[current.viewport.y / ROWS] = gl.frame; },
        // (three.js 0.174, transcrit ; setTimeout(probe, 4) : minuteur tenu ici, joué entre deux images)
        async readRenderTargetPixelsAsync(target, x, y, width, height, buffer) {
            const previous = current;
            current = target;
            const glBuffer = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glBuffer);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, buffer.byteLength, gl.STREAM_READ);
            gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
            current = previous;
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            await new Promise((resolve, reject) => {
                const probe = () => {
                    switch (gl.clientWaitSync(sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0)) {
                        case gl.WAIT_FAILED: reject(); break;
                        case gl.TIMEOUT_EXPIRED: timers.push(probe); break;
                        default: resolve();
                    }
                };
                timers.push(probe);
            });
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glBuffer);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buffer);
            gl.deleteBuffer(glBuffer);
            gl.deleteSync(sync);
            return buffer;
        },
    };
    return { gl, renderer, timers };
}

// Vol de frames images : kind 'avant' (sonde et moniteur de 3afa912) ou 'apres' (js/, every : flickerEvery imposé) ->
// { relues (images passées au moniteur), alerte : image en cours de dessin à la première alerte « scintillement » (lecture
// comprise), jugee : numéro de l'image relue qui l'a déclenchée }
async function vol({ kind, lag, lumaOf, frames, every }) {
    const { gl, renderer, timers } = fake(lag, lumaOf);
    const probe = kind === 'avant' ? new OldProbe() : new NewProbe();
    let alerte = null, jugee = null, relues = 0, last = null;
    const onAnomaly = (e) => {
        if (e.type !== 'scintillement' || alerte !== null) return;
        alerte = gl.frame;
        jugee = last;
    };
    const monitor = kind === 'avant' ? new OldMonitor({ now: () => 1e5, onAnomaly }) : new NewMonitor({ now: () => 1e5, onAnomaly });
    if (every !== undefined) monitor.flickerEvery = every;
    probe.onFrame = (frame) => {
        relues++;
        last = frame.index;
        monitor.output(frame);
    };
    const readBuffer = { texture: {}, width: 640, height: 360 };
    for (let i = 1; i <= frames && alerte === null; i++) {
        gl.frame = i;
        probe.beginFrame?.(renderer);
        probe.render(renderer, null, readBuffer);
        // (entre deux images : minuteurs de three.js, puis promesses)
        for (const timer of timers.splice(0)) timer();
        for (let k = 0; k < 8; k++) await null;
    }
    probe.dispose();
    return { relues, alerte, jugee };
}

// Salve d'alternance 0,3 / 0,6 de n images à partir de l'image start, sur un vol calme (0,4)
const salve = (start, n) => (i) => (i >= start && i < start + n ? (i % 2 ? 0.3 : 0.6) : 0.4);
const START = 101;
const OFFSETS = Array.from({ length: 12 }, (_, k) => k);   // (2 cycles de l'ancienne sonde au banc : 4 relues, 2 sautées)

// Salve de n images : décalages (sur 12) alertés
async function alertees(variante, n) {
    let count = 0;
    for (const o of OFFSETS) if ((await vol({ ...variante, lumaOf: salve(START + o, n), frames: START + o + n + 45 })).alerte !== null) count++;
    return count;
}

// Plus courte salve alertée sur au moins un décalage
async function plusCourte(variante, max = 80) {
    for (let n = 1; n <= max; n++) if (await alertees(variante, n)) return n;
    return null;
}

// Alternance qui dure : délais (images depuis son début) de l'alerte, lecture comprise, et de l'image qui la déclenche
async function delais(variante) {
    const alerte = [], jugee = [];
    for (const o of OFFSETS) {
        const r = await vol({ ...variante, lumaOf: salve(START + o, 1e6), frames: START + o + 200 });
        alerte.push(r.alerte - (START + o));
        jugee.push(r.jugee - (START + o));
    }
    return { alerte, jugee };
}

// Part des images relues sur un vol calme de 300 images
async function relues(variante) {
    return (await vol({ ...variante, lumaOf: () => 0.4, frames: 300 })).relues;
}

export { fake, vol, alertees, plusCourte, delais, relues, OFFSETS };
