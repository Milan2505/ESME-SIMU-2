// US-157 (sonde de l'image du diagnostic sans relecture bloquante, docs/backlog.md) : la sonde (js/OutputProbe.js) lit
// sa vignette sans jamais attendre la carte graphique. Faux contexte WebGL 2 : chaque barrière (fenceSync) passe
// LAG images après sa pose ; chaque appel est noté (pendant une image ou hors image, sur quel tampon, barrière déjà vue
// passée ou non). Constat du rejeu US-155 (docs/recherches/US-155-cadence-basse.md § 4) : la relecture de three.js
// (readRenderTargetPixelsAsync : nouveau tampon à chaque relecture, flush forcé, barrière consultée toutes les 4 ms par
// un minuteur, getBufferSubData dans ce minuteur) coûtait ~3,1 ms par relecture au F-15 sur Provence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OutputProbePass, COLS, ROWS, GROUP } from '../js/OutputProbe.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Faux contexte : constantes de WebGL 2, tampons, barrières, lecture des pixels de la cible liée (valeur d'une case =
// numéro de l'image qui a dessiné cette ligne du groupe, modulo 200). Perte du contexte (lose, puis restore) : comme
// dans un navigateur, tampons et barrières créés avant la perte ne valent plus rien (barrière jamais SIGNALED, tampon
// inutilisable) ; tout usage est noté dans stale. live : tampons et barrières créés et pas encore supprimés
function fakeGl({ lag, nanFrames = new Set() }) {
    const calls = [];
    const gl = {
        PIXEL_PACK_BUFFER: 0x88EB, STREAM_READ: 0x88E1, RGBA: 0x1908, UNSIGNED_BYTE: 0x1401,
        SYNC_GPU_COMMANDS_COMPLETE: 0x9117, SYNC_STATUS: 0x9114, SIGNALED: 0x9119, UNSIGNALED: 0x9118,
        SYNC_FLUSH_COMMANDS_BIT: 0x1, ALREADY_SIGNALED: 0x911A, TIMEOUT_EXPIRED: 0x911B, CONDITION_SATISFIED: 0x911C,
        WAIT_FAILED: 0x911D,
        frame: 0, inFrame: false, lost: false, bound: null, renderer: null, calls,
        generation: 0, stale: [], live: { buffers: new Set(), syncs: new Set() },
        canvas: { listeners: {}, addEventListener(type, f) { (this.listeners[type] ??= []).push(f); } },
        isContextLost() { return this.lost; },
        lose() { this.lost = true; },
        restore() {
            this.lost = false;
            this.generation++;
            this.live.buffers.clear();
            this.live.syncs.clear();
            this.bound = null;
        },
        // (objet de l'ancien contexte : usage noté, sans effet)
        _valid(object, op) {
            if (!object || object.gen === this.generation) return true;
            this.stale.push(op);
            return false;
        },
        createBuffer() {
            const b = { data: null, gen: this.generation };
            this.live.buffers.add(b);
            calls.push({ op: 'createBuffer', inFrame: this.inFrame });
            return b;
        },
        deleteBuffer(buffer) {
            calls.push({ op: 'deleteBuffer' });
            if (this._valid(buffer, 'deleteBuffer')) this.live.buffers.delete(buffer);
        },
        bindBuffer(target, buffer) { if (this._valid(buffer, 'bindBuffer')) this.bound = buffer; },
        bufferData(target, size) {
            this.bound.data = new Uint8Array(size);
            this.bound.shadow = false;
            calls.push({ op: 'bufferData', inFrame: this.inFrame });
        },
        // (copies de lecture de Chromium 160 : allouée à la barrière qui suit une écriture, rendue seulement par bufferData,
        // le chemin rapide de getBufferSubData étant perdu ; déjà allouée à une barrière : avertissement sur la console)
        unfenced: new Set(), shadowWarnings: 0,
        flush() { calls.push({ op: 'flush', inFrame: this.inFrame }); },
        readPixels(x, y, w, h, format, type, offset) {
            assert.equal(offset, 0);
            const target = this.renderer.getRenderTarget();
            assert.ok(target?.rows, 'readPixels : cible de la sonde liée');
            const buffer = this.bound;
            for (let r = 0; r < GROUP; r++) {
                buffer.data.fill(target.rows[r] % 200, r * COLS * ROWS * 4, (r + 1) * COLS * ROWS * 4);
                // (cases NaN et aberrantes : seulement pour les images de nanFrames)
                for (let i = r * COLS * ROWS; i < (r + 1) * COLS * ROWS; i++) {
                    buffer.data[i * 4 + 1] = nanFrames.has(target.rows[r]) ? 255 : 0;
                    buffer.data[i * 4 + 2] = 0;
                }
            }
            buffer.fence = null;
            buffer.snapshot = buffer.data.slice();
            calls.push({ op: 'readPixels', inFrame: this.inFrame });
            this.lastWritten = buffer;
            this.unfenced.add(buffer);
        },
        fenceSync() {
            const sync = { at: this.frame, seen: false, buffer: this.lastWritten, gen: this.generation };
            this.live.syncs.add(sync);
            if (this.lastWritten) this.lastWritten.fence = sync;
            for (const b of this.unfenced) {
                if (b.shadow) this.shadowWarnings++;
                b.shadow = true;
            }
            this.unfenced.clear();
            calls.push({ op: 'fenceSync', inFrame: this.inFrame });
            return sync;
        },
        deleteSync(sync) { if (this._valid(sync, 'deleteSync')) this.live.syncs.delete(sync); },
        _status(sync) {
            const done = this.frame - sync.at >= lag;
            if (done) sync.seen = true;
            return done;
        },
        getSyncParameter(sync, pname) {
            assert.equal(pname, this.SYNC_STATUS);
            calls.push({ op: 'getSyncParameter', inFrame: this.inFrame });
            if (!this._valid(sync, 'getSyncParameter')) return null;
            return this._status(sync) ? this.SIGNALED : this.UNSIGNALED;
        },
        clientWaitSync(sync, flags, timeout) {
            assert.equal(timeout, 0);
            calls.push({ op: 'clientWaitSync', inFrame: this.inFrame });
            return this._status(sync) ? this.CONDITION_SATISFIED : this.TIMEOUT_EXPIRED;
        },
        getBufferSubData(target, offset, dst) {
            const buffer = this.bound;
            const fence = buffer.fence;
            calls.push({ op: 'getBufferSubData', inFrame: this.inFrame, fenced: Boolean(fence), seen: Boolean(fence?.seen),
                seenBefore: Boolean(fence?.seen && fence.seenFrame < this.frame) });
            dst.set(buffer.snapshot.subarray(0, dst.length));
        },
    };
    // (image où la barrière a été vue passée pour la première fois)
    const status = gl._status.bind(gl);
    gl._status = (sync) => {
        const wasSeen = sync.seen;
        const done = status(sync);
        if (done && !wasSeen) sync.seenFrame = gl.frame;
        return done;
    };
    return gl;
}

// Faux rendu : cible liée, lignes du groupe dessinées (numéro de l'image), relecture asynchrone transcrite de three.js
// 0.174 (WebGLRenderer.readRenderTargetPixelsAsync et probeAsync : ce que faisait la sonde avant US-157)
function fakeRenderer(gl) {
    let current = null;
    const renderer = {
        domElement: gl.canvas,
        getContext: () => gl,
        getRenderTarget: () => current,
        setRenderTarget(target) { current = target; },
        render() {
            if (!current) return;
            current.rows ??= [];
            current.rows[current.viewport.y / ROWS] = gl.frame;
        },
        async readRenderTargetPixelsAsync(target, x, y, width, height, buffer) {
            const glBuffer = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glBuffer);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, buffer.byteLength, gl.STREAM_READ);
            const previous = current;
            current = target;
            gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
            current = previous;
            const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
            gl.flush();
            await new Promise((resolve, reject) => {
                const probe = () => {
                    const r = gl.clientWaitSync(sync, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
                    if (r === gl.WAIT_FAILED) reject(new Error('échec'));
                    else if (r === gl.TIMEOUT_EXPIRED) setTimeout(probe, 4);
                    else resolve();
                };
                setTimeout(probe, 4);
            });
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, glBuffer);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buffer);
            gl.deleteBuffer(glBuffer);
            gl.deleteSync(sync);
            return buffer;
        },
    };
    gl.renderer = renderer;
    return renderer;
}

// Boucle de jeu simulée : à chaque image, début d'image (Graphics.render) puis passe de la sonde ; entre deux images,
// le temps passe (minuteurs, toutes les 4 images)
async function fly(frames, { lag, gap = 6 }) {
    const gl = fakeGl({ lag });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    const seen = [];
    probe.onFrame = (frame) => seen.push({ index: frame.index, luma: frame.luma[0], inFrame: gl.inFrame });
    const readBuffer = { texture: {}, width: 640, height: 360 };
    for (let i = 1; i <= frames; i++) {
        gl.frame = i;
        gl.inFrame = true;
        probe.beginFrame?.(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
        // (minuteurs entre les images : ceux de la relecture de three.js tournaient là)
        if (gap && i % 4 === 0) await sleep(gap);
    }
    // (barrières toutes passées : aucun minuteur d'attente laissé en vie après le test)
    gl.frame = 1e9;
    await sleep(20);
    // (images sondées pas encore relues : groupes en file et groupe en cours)
    const pending = probe._queue.reduce((n, slot) => n + slot.rows, 0) + probe._row;
    probe.dispose();
    return { gl, probe, seen, pending };
}

test('US-157 : sonde de l\'image sans relecture bloquante (tampons réutilisés, barrière vue passée une image avant la lecture, ni flush ni minuteur)', async () => {
    const FRAMES = 5 * GROUP;
    const { gl, probe, seen } = await fly(FRAMES, { lag: 2 });
    const of = (op) => gl.calls.filter((c) => c.op === op);
    const reads = of('getBufferSubData');
    for (const r of reads) {
        assert.ok(r.inFrame, 'getBufferSubData dans l\'image (début d\'image), jamais dans un minuteur entre deux images');
        assert.ok(r.fenced && r.seenBefore, 'getBufferSubData seulement sur un tampon dont la barrière a été vue passée à une image précédente');
    }
    assert.ok(reads.length >= FRAMES / GROUP - 1, `relectures : ${reads.length}`);
    // (une relecture coûte un aller-retour quelle que soit sa taille, Chromium 160 : 32 images par relecture, 4 avant)
    assert.ok(GROUP >= 32, `images par relecture : ${GROUP}`);
    assert.ok(of('createBuffer').length <= 4, `tampons de lecture créés une fois (anneau) : ${of('createBuffer').length}`);
    // (tampon redéfini avant chaque copie : pas de copie de lecture gardée par Chromium d'une lecture à l'autre)
    assert.ok(of('bufferData').length <= reads.length + 4, `tampon redéfini une fois par copie : ${of('bufferData').length}`);
    assert.equal(of('flush').length, 0, 'aucun flush forcé par la sonde');
    assert.equal(gl.shadowWarnings, 0, 'aucun « READ-usage buffer was written, then fenced, but written again » (Chromium 160)');
    // (créations et suppressions équilibrées : barrière supprimée à chaque lecture, tampons et barrières en cours au dispose)
    assert.equal(gl.live.syncs.size, 0, `barrières jamais supprimées : ${gl.live.syncs.size}`);
    assert.equal(gl.live.buffers.size, 0, `tampons jamais supprimés après dispose : ${gl.live.buffers.size}`);
    assert.ok(of('getSyncParameter').concat(of('clientWaitSync')).every((c) => c.inFrame), 'barrière consultée dans l\'image seulement');
    assert.ok(of('getSyncParameter').length + of('clientWaitSync').length <= FRAMES, 'au plus une consultation de barrière par image');
    // Détection intacte : chaque image sondée relue, dans l'ordre, avec sa propre vignette (aucun groupe sauté)
    assert.equal(probe.errors, 0);
    const indexes = seen.map((s) => s.index);
    assert.deepEqual(indexes, Array.from({ length: indexes.length }, (_, i) => i + 1), 'images relues consécutives, dans l\'ordre');
    assert.ok(indexes.length >= FRAMES - 2 * GROUP, `images relues : ${indexes.length} sur ${FRAMES}`);
    for (const s of seen) {
        const c = Math.min((s.index % 200) / 255, 0.999);
        assert.ok(Math.abs(s.luma - c / (1 - c)) < 1e-6, `vignette de l'image ${s.index} : la sienne`);
    }
});

test('US-157 : barrière lente (carte graphique en retard de 3 groupes) : images sautées sans lecture bloquante, images relues dans l\'ordre', async () => {
    const { gl, probe, seen, pending } = await fly(10 * GROUP, { lag: 3 * GROUP + 10, gap: 0 });
    // (compteur en images, pas en groupes : chaque image sondée est relue, sautée ou encore en attente)
    assert.ok(probe.skippedFrames > 0, 'anneau plein : images sautées');
    assert.equal(probe.framesRead + probe.skippedFrames + pending, probe.index, `images relues ${probe.framesRead}, sautées ${probe.skippedFrames}, en attente ${pending}, sondées ${probe.index}`);
    const reads = gl.calls.filter((c) => c.op === 'getBufferSubData');
    assert.ok(reads.length > 0);
    assert.ok(reads.every((r) => r.inFrame && r.seenBefore));
    assert.equal(probe.errors, 0);
    const indexes = seen.map((s) => s.index);
    assert.deepEqual(indexes, [...indexes].sort((a, b) => a - b));
    // (groupes entiers : GROUP images consécutives par vignette relue)
    for (let i = 0; i < indexes.length; i += GROUP) assert.equal(indexes[i + GROUP - 1] - indexes[i], GROUP - 1);
});

test('US-157 : contexte WebGL perdu puis rendu : relectures en cours abandonnées, anneau recréé, sonde qui repart', async () => {
    const gl = fakeGl({ lag: 2 });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    const seen = [];
    probe.onFrame = (frame) => seen.push(frame.index);
    const readBuffer = { texture: {}, width: 640, height: 360 };
    const frame = (i) => {
        gl.frame = i;
        gl.inFrame = true;
        probe.beginFrame?.(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
    };
    try {
        // (perte juste après la copie du deuxième groupe : sa relecture est en cours, barrière pas encore vue passée)
        const L = 2 * GROUP + 1;
        for (let i = 1; i <= L; i++) frame(i);
        await sleep(20);
        const before = seen.length;
        assert.ok(before > 0);
        assert.ok(probe._queue.length > 0, 'relecture en cours au moment de la perte');
        gl.lose();
        for (let i = L + 1; i <= L + 4; i++) frame(i);
        for (const f of gl.canvas.listeners.webglcontextlost ?? []) f();
        gl.restore();
        const created = gl.calls.filter((c) => c.op === 'createBuffer').length;
        for (let i = L + 5; i <= L + 4 * GROUP; i++) frame(i);
        assert.ok(gl.calls.filter((c) => c.op === 'createBuffer').length > created, 'anneau recréé après le retour du contexte');
        assert.ok(seen.length >= before + 2 * GROUP, `sonde repartie : ${seen.length - before} images relues après le retour`);
        assert.ok(gl.calls.filter((c) => c.op === 'getBufferSubData').every((r) => r.seenBefore));
        assert.equal(probe.errors, 0);
        // (aucun tampon ni barrière de l'ancien contexte touché après son retour : une barrière de l'ancien contexte n'est
        // jamais SIGNALED, la sonde attendrait sans fin)
        assert.deepEqual(gl.stale, [], `objets de l'ancien contexte utilisés : ${gl.stale.join(', ')}`);
    } finally {
        // (barrières toutes passées : aucun minuteur d'attente laissé en vie après le test)
        gl.frame = 1e9;
        await sleep(20);
        probe.dispose();
    }
    assert.deepEqual(gl.stale, [], `dispose : objets de l'ancien contexte utilisés : ${gl.stale.join(', ')}`);
    assert.equal(gl.live.syncs.size + gl.live.buffers.size, 0, 'dispose : tampons et barrières du contexte rendu supprimés');
});

// Fin de parcours des tests de bout en bout (US-157) : flush() termine le groupe en cours à l'image suivante et attend sa
// lecture ; une fois la promesse tenue, chaque image sondée jusque-là (et celle qui suit l'appel) est passée à onFrame
// (window.__sim.anomalies.probeFlush, tests/e2e/reflet-mer, f15-postcombustion, prereglages-vol)
test('US-157 : flush() : groupe en cours terminé et relu, toutes les images sondées jusque-là passées aux détecteurs', async () => {
    const gl = fakeGl({ lag: 2 });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    const seen = [];
    probe.onFrame = (frame) => seen.push(frame.index);
    const readBuffer = { texture: {}, width: 640, height: 360 };
    let i = 0;
    const frame = () => {
        gl.frame = ++i;
        gl.inFrame = true;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
    };
    try {
        for (let k = 0; k < GROUP + 5; k++) frame();
        let done = false;
        const asked = i;
        probe.flush().then(() => { done = true; });
        for (let k = 0; k < 20 && !done; k++) {
            frame();
            await sleep(0);
        }
        assert.ok(done, 'flush tenu en quelques images');
        assert.deepEqual(seen, Array.from({ length: asked + 1 }, (_, k) => k + 1), `images relues : ${seen.length}, sondées à l'appel : ${asked}`);
        // (puis la sonde repart par groupes entiers, sans trou)
        for (let k = 0; k < 3 * GROUP; k++) frame();
        assert.deepEqual(seen.slice(0, asked + 1 + GROUP), Array.from({ length: asked + 1 + GROUP }, (_, k) => k + 1), 'groupes suivants consécutifs');
        assert.equal(probe.errors, 0);
        // (contexte perdu pendant l'attente : promesse tenue quand même, aucun test bloqué)
        let after = false;
        probe.flush().then(() => { after = true; });
        gl.lose();
        for (const f of gl.canvas.listeners.webglcontextlost ?? []) f();
        await sleep(0);
        assert.ok(after, 'flush tenu à la perte du contexte');
    } finally {
        gl.frame = 1e9;
        probe.dispose();
    }
    // (sonde coupée, ?sonde=0 : rien à attendre)
    const idle = new OutputProbePass();
    await idle.flush();
    idle.dispose();
});

// flush() jamais en attente sans fin (relecteur de US-157) : relecture en échec (getBufferSubData qui lève) : promesse tenue,
// erreur comptée ; contexte déjà perdu à l'appel : tenue tout de suite, sans attendre son retour ni une image ; contexte
// perdu après l'appel, avant l'événement webglcontextlost : tenue à l'image suivante
test('US-157 : flush() tenu sur une relecture en échec, et tout de suite quand le contexte est perdu', async () => {
    const gl = fakeGl({ lag: 2 });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    probe.onFrame = () => {};
    const readBuffer = { texture: {}, width: 640, height: 360 };
    let i = 0;
    const frame = () => {
        gl.frame = ++i;
        gl.inFrame = true;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
    };
    const read = gl.getBufferSubData;
    try {
        for (let k = 0; k < 5; k++) frame();
        // (relecture en échec)
        gl.getBufferSubData = () => { throw new Error('lecture impossible'); };
        let failed = false;
        probe.flush().then(() => { failed = true; });
        for (let k = 0; k < 10 && !failed; k++) {
            frame();
            await sleep(0);
        }
        assert.ok(failed, 'flush tenu sur une relecture en échec');
        assert.equal(probe.errors, 1, 'relecture en échec comptée');
        gl.getBufferSubData = read;
        // (contexte perdu, événement reçu : flush demandé ensuite, tenu sans image ni retour du contexte)
        for (let k = 0; k < 5; k++) frame();
        gl.lose();
        for (const f of gl.canvas.listeners.webglcontextlost ?? []) f();
        let lost = false;
        probe.flush().then(() => { lost = true; });
        await sleep(0);
        assert.ok(lost, 'flush demandé contexte perdu : tenu tout de suite');
        // (contexte perdu après l'appel, événement pas encore reçu : tenu à l'image suivante)
        gl.restore();
        for (let k = 0; k < 5; k++) frame();
        let later = false;
        probe.flush().then(() => { later = true; });
        gl.lose();
        frame();
        await sleep(0);
        assert.ok(later, 'flush tenu à l\'image qui suit la perte, sans attendre l\'événement');
    } finally {
        gl.getBufferSubData = read;
        gl.frame = 1e9;
        probe.dispose();
    }
});

// flush() dont le groupe est déjà envoyé (copie et barrière posées, lecture en attente) quand le contexte est perdu :
// tenu à l'image suivante, sans l'événement webglcontextlost (troisième relecture de US-157 : il ne l'était qu'à
// l'événement ou au dispose)
test('US-157 : flush() : groupe envoyé, contexte perdu, images sans événement : promesse tenue', async () => {
    const gl = fakeGl({ lag: 2 });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    probe.onFrame = () => {};
    const readBuffer = { texture: {}, width: 640, height: 360 };
    let i = 0;
    const frame = () => {
        gl.frame = ++i;
        gl.inFrame = true;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
    };
    try {
        for (let k = 0; k < 5; k++) frame();
        let done = false;
        probe.flush().then(() => { done = true; });
        const fences = gl.calls.filter((c) => c.op === 'fenceSync').length;
        frame();
        assert.equal(gl.calls.filter((c) => c.op === 'fenceSync').length, fences + 1, 'groupe envoyé à l\'image qui suit flush()');
        await sleep(0);
        assert.ok(!done, 'lecture du groupe en attente (barrière pas encore passée)');
        gl.lose();
        for (let k = 0; k < 5 && !done; k++) {
            frame();
            await sleep(0);
        }
        assert.ok(done, 'flush tenu à l\'image qui suit la perte, sans l\'événement webglcontextlost');
        assert.equal(gl.canvas.listeners.webglcontextlost?.length, 1, '(événement jamais envoyé ici)');
    } finally {
        gl.frame = 1e9;
        probe.dispose();
    }
});

// Coût (US-157) : l'attente de getBufferSubData (aller-retour au processus GPU, Chromium 160) est comptée à part (readMs),
// jamais dans cpu (coût de la sonde côté processeur, borné par tests/e2e/anomalies.spec.js). Horloge factice : seule la
// lecture prend du temps (7 ms)
test('US-157 : attente de la relecture comptée dans readMs, hors de cpu', async (t) => {
    let clock = 1000;
    t.mock.method(performance, 'now', () => clock);
    const gl = fakeGl({ lag: 2 });
    const read = gl.getBufferSubData;
    gl.getBufferSubData = function (...args) { clock += 7; return read.apply(this, args); };
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    probe.onFrame = () => {};
    const readBuffer = { texture: {}, width: 640, height: 360 };
    for (let i = 1; i <= 4 * GROUP; i++) {
        gl.frame = i;
        gl.inFrame = true;
        probe.beginFrame(renderer);
        probe.render(renderer, null, readBuffer);
        gl.inFrame = false;
    }
    gl.frame = 1e9;
    probe.dispose();
    assert.ok(probe.reads >= 2, `relectures : ${probe.reads}`);
    assert.equal(probe.readMs, 7 * probe.reads, 'attente de chaque lecture dans readMs');
    assert.equal(probe.cpu, 0, `attente comptée dans cpu : ${probe.cpu} ms`);
});

// Datation (US-157) : une image fautive n'est relevée qu'à la lecture de son groupe, jusqu'à 34 images plus tard. L'entrée
// garde l'instant, la phase et le contexte de l'image fautive (pris par la sonde à chaque image : stamp), pas ceux de
// l'heure de lecture, et dit de combien d'images elle a été relevée après ; l'instantané le dit aussi
test('US-157 : anomalie relevée après la lecture du groupe datée de l\'image fautive (instant, phase, contexte) ; instantané qui le dit', async (t) => {
    const { AnomalyMonitor } = await import('../js/AnomalyMonitor.js');
    const { instantSnapshot } = await import('../js/Diagnostic.js');
    const BAD = GROUP + 1;                // (première image du deuxième groupe : relevée le plus tard)
    const gl = fakeGl({ lag: 2, nanFrames: new Set([BAD]) });
    const renderer = fakeRenderer(gl);
    const probe = new OutputProbePass();
    const ms = (frame) => frame * 16;
    const found = [];
    const monitor = new AnomalyMonitor({ now: () => ms(gl.frame), context: () => ({ phase: 'menu', image: gl.frame }), onAnomaly: (e) => found.push({ ...e, lueA: gl.frame }) });
    probe.stamp = () => ({ t: ms(gl.frame), contexte: { phase: gl.frame <= BAD ? 'vol' : 'menu', image: gl.frame } });
    probe.onFrame = (frame) => monitor.output(frame);
    const readBuffer = { texture: {}, width: 640, height: 360 };
    // (horloge du calendrier arrêtée : date de l'entrée comparée à la milliseconde près)
    const NOW = Date.UTC(2026, 11, 19, 12);
    t.mock.timers.enable({ apis: ['Date'], now: NOW });
    try {
        for (let i = 1; i <= 4 * GROUP; i++) {
            gl.frame = i;
            gl.inFrame = true;
            probe.beginFrame(renderer);
            probe.render(renderer, null, readBuffer);
            gl.inFrame = false;
        }
    } finally {
        gl.frame = 1e9;
        probe.dispose();
    }
    const nan = found.find((e) => e.type === 'sortie-nan');
    assert.ok(nan, `sortie-nan relevée : ${found.map((e) => e.type)}`);
    assert.ok(nan.lueA - BAD >= GROUP, `relevée ${nan.lueA - BAD} images après (lecture du groupe)`);
    assert.equal(nan.t, Math.round(ms(BAD) / 100) / 10, `instant de l'image fautive (${ms(BAD)} ms), pas de la lecture (${ms(nan.lueA)} ms)`);
    assert.equal(nan.contexte.image, BAD, 'contexte de l\'image fautive');
    assert.equal(nan.contexte.phase, 'vol', 'phase de l\'image fautive');
    assert.equal(nan.imagesApres, nan.lueA - BAD, 'nombre d\'images entre l\'image fautive et la lecture');
    // (date de l'image fautive : celle de la lecture moins l'écart, ~35 images de 16 ms ; arrondi du calendrier : 1 ms)
    const le = Date.parse(nan.le);
    assert.ok(Math.abs(NOW - (ms(nan.lueA) - ms(BAD)) - le) <= 1, `date de l'image fautive : ${nan.le}, lecture : ${new Date(NOW).toISOString()}`);

    // Instantané (copie prise à l'image de la lecture, promesse depuis US-155) : il dit de combien d'images après l'image
    // fautive (copie de l'image refusée ici, sans canvas sous Node : instantané gardé avec son erreur)
    const saved = {};
    const globals = { screen: { width: 1920, height: 1080 }, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720, outerWidth: 1280, document: { fullscreenElement: null },
        createImageBitmap: () => Promise.reject(new Error('pas de copie sous Node')) };
    for (const [k, v] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
    try {
        const shotRenderer = { domElement: { toDataURL: () => 'data:image/png;base64,', width: 640, height: 360 }, getPixelRatio: () => 1,
            capabilities: { isWebGL2: true, maxTextureSize: 4096 }, getContext: () => ({ getExtension: () => null, getParameter: () => 'faux', RENDERER: 1, VENDOR: 2 }) };
        const shot = await instantSnapshot({ renderer: shotRenderer, graphics: {}, settings: { preset: 'bas', values: {} } }, nan);
        assert.match(shot.note ?? '', new RegExp(`image relevée ${nan.imagesApres} images après l'image fautive`));
    } finally {
        for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
    }
});

// Libellés et banc (relecteur de US-157) : compteur des images sautées nommé en images (API de test, banc mesure-vol) ;
// tools/mesure-vol.mjs : avertissements WebGL comptés pendant la mesure seulement, --essai-relecture qui redéfinit son
// tampon avant chaque copie (sinon Chromium 160 écrit l'avertissement que la sonde évite, 256 messages au plus par page)
test('US-157 : « images sautées » (API de test, mesure-vol) ; mesure-vol : avertissements pendant la mesure, essai de relecture sans avertissement', async () => {
    const { readFileSync } = await import('node:fs');
    const diagnostic = readFileSync(new URL('../js/sim/Diagnostic.js', import.meta.url), 'utf8');
    assert.match(diagnostic, /imagesSautees: S\.graphics\.probe\.skippedFrames/);
    const bench = readFileSync(new URL('../tools/mesure-vol.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(bench, /groupes sautés|\bsautés\b/, 'libellé « groupes sautés » : ce sont des images');
    assert.match(bench, /imagesSautees: \(p\.skippedFrames \?\? 0\) - p0\.skipped/);
    const handler = bench.slice(bench.indexOf("page.on('console'"), bench.indexOf("page.on('console'") + 300);
    assert.match(handler, /if \(!glWarnings\.on\) return;/, 'avertissements comptés pendant la mesure seulement');
    // (compte ouvert au début de la mesure, fermé à sa fin, avant --essai-relecture : ses avertissements ne sont pas comptés)
    const on = bench.indexOf('glWarnings.on = true;'), wait = bench.indexOf('await page.waitForTimeout(SECONDS * 1000);', on);
    const off = bench.indexOf('glWarnings.on = false;', wait), essai = bench.indexOf("args.includes('--essai-relecture') ? await page.evaluate");
    assert.ok(on > 0 && wait > on && essai > wait, 'mesure-vol : début de la mesure, attente, --essai-relecture');
    assert.ok(off > wait && off < essai, 'avertissements WebGL plus comptés après la mesure (glWarnings.on = false avant --essai-relecture)');
    const write = bench.slice(bench.indexOf('const write = () => {'), bench.indexOf('const read = () => {'));
    assert.ok(write.includes('gl.bufferData(P, BYTES, gl.STREAM_READ);') && write.indexOf('gl.bufferData') < write.indexOf('gl.readPixels'),
        '--essai-relecture : tampon redéfini avant chaque copie');
});

// Mesure sur un vrai appareil (iPhone de Milan, critère de US-157 : cadence avec et sans la sonde) : ?sonde=0 coupe la
// sonde pour toute la partie, hors mode test aussi ; Graphics.render lit la vignette prête avant le dessin de la scène
test('US-157 : ?sonde=0 coupe la sonde (mesure sur l\'iPhone) ; vignette lue au début de Graphics.render', async () => {
    const { readFileSync } = await import('node:fs');
    const diagnostic = readFileSync(new URL('../js/sim/Diagnostic.js', import.meta.url), 'utf8');
    assert.match(diagnostic, /if \(new URLSearchParams\(location\.search\)\.get\('sonde'\) !== '0'\) S\.graphics\.probe\.onFrame = /);
    const graphics = readFileSync(new URL('../js/Graphics.js', import.meta.url), 'utf8');
    const render = graphics.slice(graphics.indexOf('\n    render() {'));
    assert.match(render.slice(0, 300), /this\.probe\.beginFrame\(this\.composer\.renderer\);/);
});
