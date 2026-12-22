// Sonde de l'image rendue (diagnostic en temps réel, AnomalyMonitor.js, 03/12/2026) : passe du post-traitement placée
// juste avant la passe finale (Graphics.js), qui lit l'image en lumière linéaire (avant tone mapping, après lissage
// temporel, nuages et halo) et la réduit dans la carte graphique à une vignette de COLS × ROWS cases. Chaque case :
// luminance moyenne de 4 × 4 points (comprimée L / (1 + L) pour tenir en 8 bits), présence d'un NaN, d'une valeur
// aberrante (luminance > ABERRANT ou infinie), plus forte luminance. GROUP images consécutives sont écrites l'une
// au-dessus de l'autre dans la même cible, puis copiées d'un coup dans un tampon de lecture (readPixels vers un
// PIXEL_PACK_BUFFER, suivi d'une barrière fenceSync) ; résultat lu quelques images plus tard.
// Relecture (US-157, 19/12/2026, docs/recherches/US-155-cadence-basse.md § 5) : la relecture de three.js
// (readRenderTargetPixelsAsync, toutes les 4 images) coûtait ~3,1 ms par vignette au F-15 sur Provence (Chromium, carte
// Intel : getBufferSubData, 8,5 s par minute de vol, US-155) : nouveau tampon à chaque relecture, flush forcé, barrière
// consultée toutes les 4 ms par un minuteur, lecture dans ce minuteur. Chromium, de crrev 7cc1fc6 (main #1635266,
// 22/05/2026) à crrev a5925e0 (#1759706, 02/12/2026), dont le Chromium 160 de Playwright, fait attendre le processus GPU
// à TOUTE lecture getBufferSubData, barrière passée ou non (copie de lecture abandonnée, mesuré : ~1,6 à 3 ms par
// lecture dans les deux cas) : le coût est un aller-retour par lecture, quelle que soit sa taille.
// D'où : GROUP = 32 images par lecture (8 fois moins de lectures qu'avant, toutes les images sondées, consécutives) ;
// RING tampons créés une fois (anneau), aucun flush ; barrière consultée au plus une fois par image, au début de l'image
// (beginFrame, au début de Graphics.render) ; tampon lu à l'image qui suit celle où sa barrière a été vue passée
// (Chromium corrigé : copie de lecture servie sans aller-retour ; WebKit : carte graphique déjà passée).
// Anneau plein (carte graphique en retard) : chaque image est sautée tant qu'il l'est (skippedFrames ; images non
// consécutives : le scintillement n'est pas jugé à travers). Coût : un dessin de 576 points par image et une lecture de 72 Ko toutes les GROUP images.
import { Matrix4, RGBAFormat, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { THRESHOLDS } from './AnomalyThresholds.js';

// (GROUP : 32 images par relecture, 4 avant US-157 : une relecture coûte le même aller-retour quelle que soit sa taille,
// voir l'en-tête ; toutes les images restent sondées)
const COLS = 32, ROWS = 18, GROUP = 32;
const RING = 3;                       // tampons de lecture (un groupe toutes les GROUP images, barrière passée en 1 à 3)
const BYTES = COLS * ROWS * GROUP * 4;
const ABERRANT = THRESHOLDS.output.aberrant;

const FRAGMENT = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uCells;
uniform float uAberrant;
varying vec2 vUv;
void main() {
    vec2 cell = floor(vUv * uCells);
    vec2 size = vec2(textureSize(tSource, 0));
    float sum = 0.0, n = 0.0, peak = 0.0, nan = 0.0, bad = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
        // (point exact de l'image, sans filtrage : une valeur infinie pondérée par zéro donnerait un faux NaN)
        vec2 uv = (cell + (vec2(float(x), float(y)) + 0.5) / 4.0) / uCells;
        vec3 c = texelFetch(tSource, ivec2(uv * size), 0).rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // (NaN et infini lus sur les bits du nombre : isnan, isinf et x != x sont supprimés par certains compilateurs, HLSL
        // de Direct3D notamment, qui supposent qu'un calcul ne donne jamais NaN ; exposant tout à un : infini ou NaN)
        uint bits = floatBitsToUint(l);
        bool special = (bits & 0x7f800000u) == 0x7f800000u;
        if (special && (bits & 0x007fffffu) != 0u) { nan = 1.0; continue; }
        if (special || abs(l) > uAberrant) { bad = 1.0; peak = max(peak, uAberrant); continue; }
        l = max(l, 0.0);
        sum += l;
        n += 1.0;
        peak = max(peak, l);
    }
    float mean = n > 0.0 ? sum / n : 0.0;
    gl_FragColor = vec4(mean / (1.0 + mean), nan, bad, peak / (1.0 + peak));
}`;

// Balayage complet (tests et enquêtes : scan) : chaque point de l'image, sans réduction. r : NaN, g : infini, b : valeur
// aberrante (> uAberrant), a : luminance comprimée L / (1 + L)
const SCAN_FRAGMENT = /* glsl */ `
uniform sampler2D tSource;
uniform float uAberrant;
void main() {
    vec3 c = texelFetch(tSource, ivec2(gl_FragCoord.xy), 0).rgb;
    float nan = 0.0, inf = 0.0, l = 0.0;
    for (int i = 0; i < 3; i++) {
        uint bits = floatBitsToUint(c[i]);
        if ((bits & 0x7f800000u) == 0x7f800000u) {
            if ((bits & 0x007fffffu) != 0u) nan = 1.0; else inf = 1.0;
        }
    }
    if (nan == 0.0 && inf == 0.0) l = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0);
    gl_FragColor = vec4(nan, inf, l > uAberrant ? 1.0 : 0.0, l / (1.0 + l));
}`;

class OutputProbePass extends Pass {
    constructor() {
        super();
        this.needsSwap = false;
        this.enabled = true;
        this.target = new WebGLRenderTarget(COLS, ROWS * GROUP, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false });
        this.target.texture.generateMipmaps = false;
        this.material = new ShaderMaterial({
            uniforms: { tSource: { value: null }, uCells: { value: new Vector2(COLS, ROWS) }, uAberrant: { value: ABERRANT } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: FRAGMENT,
            depthTest: false, depthWrite: false,
        });
        this.quad = new FullScreenQuad(this.material);
        this.index = 0;                // numéro de l'image sondée
        this._row = 0;
        this._meta = [];               // par ligne du groupe : { index, turn, judged }
        this._buffer = new Uint8Array(BYTES);
        this._gl = null;               // contexte des tampons de lecture
        this._free = null;             // tampons de lecture libres (null : anneau à créer)
        this._queue = [];              // relectures en cours, dans l'ordre : { buffer, sync, index, seen, rows, meta, flushes }
        this._flushes = [];            // attentes de flush() : groupe en cours terminé à l'image suivante
        this._collected = false;       // relectures déjà traitées pour cette image (beginFrame)
        this._onLost = () => this._dropReadback();
        this.skippedFrames = 0;        // images sautées, ni sondées ni relues (anneau plein : une par image tant qu'il l'est)
        this._lastCamera = new Matrix4();
        this._hasCamera = false;
        this.camera = null;            // caméra du jeu (rotation d'une image à l'autre)
        this.groundHeight = null;      // (x, z) -> hauteur du sol (m) : défilement du sol (simulator.js)
        this.judged = () => true;      // scintillement jugé pour cette image (simulator.js : vol ou menu, sans saut de caméra)
        this.onFrame = null;           // ({ luma, nan, aberrant, peak, index, turn, judged, at, apres }) pour chaque image relue
        // (datation : () -> { t (ms), contexte } pris à chaque image sondée, rendu avec elle dans at ; apres : images
        // dessinées depuis, jusqu'à GROUP + 2 et plus : l'anomalie relevée garde l'instant et le contexte de l'image fautive)
        this.stamp = null;
        this.reads = 0;
        this.framesRead = 0;           // images relues (GROUP par relecture)
        this.readMs = 0;               // ms passées dans getBufferSubData (attente du processus GPU, à part de cpu)
        this.errors = 0;
        this.cpu = 0;                  // ms passées côté processeur, hors relecture (coût mesuré, tests/e2e/anomalies.spec.js)
        this._scans = [];              // balayages complets demandés (scan), faits à l'image suivante
    }

    // Mouvement de la caméra depuis l'image précédente (°) : rotation, ou défilement du sol (déplacement rapporté à la
    // hauteur au-dessus du sol), le plus grand des deux. Un passage bas et rapide fait défiler vagues et relief d'une image à
    // l'autre sans rotation : mouvement réel, pas scintillement (carte Mer, 187 kt à 50 ft, 03/12/2026)
    // Rotation complète de la caméra, roulis autour de l'axe de visée compris (US-182, rapport n° 9 : en tonneau, la caméra
    // du F-15 tournait de 1,3 à 2,3° par image quand l'angle entre deux axes de visée, seul mesuré jusque-là, lisait 0,2 à
    // 0,5° : le bord de l'image qui tourne, arceau, soleil, horizon, était jugé comme une alternance ;
    // docs/recherches/US-182-scintillement-pc.md)
    _turn() {
        const camera = this.camera;
        if (!camera) return 0;
        const m = camera.matrixWorld.elements, p = this._lastCamera.elements;
        let turn = 0;
        if (this._hasCamera) {
            // (angle de la rotation qui mène d'une orientation à l'autre, R_après · R_avant^T : cos = (trace - 1) / 2, trace
            // = somme des produits scalaires des axes x, y, z de la caméra, ramenés à l'unité ; jamais moins que l'angle
            // entre les deux axes de visée, -z de la caméra, gardé pour les rotations infimes, où l'arc cosinus de la trace
            // perd en précision)
            const axis = (e, i) => Math.hypot(e[i], e[i + 1], e[i + 2]) || 1;
            const cos = (i) => (m[i] * p[i] + m[i + 1] * p[i + 1] + m[i + 2] * p[i + 2]) / (axis(m, i) * axis(p, i));
            const dot = cos(8), trace = cos(0) + cos(4) + dot;
            turn = Math.max(Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))), Math.acos(Math.min(1, Math.max(-1, dot)))) * 180 / Math.PI;
            const moved = Math.hypot(m[12] - p[12], m[13] - p[13], m[14] - p[14]);
            const ground = this.groundHeight?.(m[12], m[14]);
            const height = Math.max(1, m[13] - (Number.isFinite(ground) ? ground : 0));
            turn = Math.max(turn, Math.atan(moved / height) * 180 / Math.PI);
        }
        this._lastCamera.copy(camera.matrixWorld);
        this._hasCamera = true;
        return turn;
    }

    // Balayage complet de la prochaine image (lecture synchrone : tests et enquêtes seulement, jamais en jeu) ->
    // { width, height, nan, inf, aberrant, peak (luminance la plus forte, finie), where: [x, y depuis le haut] des 8 premiers
    // points NaN ou infinis, brightest: [x, y] }
    scan() {
        return new Promise((resolve) => this._scans.push(resolve));
    }

    _scan(renderer, readBuffer) {
        const { width, height } = readBuffer;
        const target = new WebGLRenderTarget(width, height, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false });
        const material = new ShaderMaterial({
            uniforms: { tSource: { value: readBuffer.texture }, uAberrant: { value: ABERRANT } },
            vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: SCAN_FRAGMENT, depthTest: false, depthWrite: false,
        });
        const quad = new FullScreenQuad(material);
        const pixels = new Uint8Array(width * height * 4);
        const previous = renderer.getRenderTarget();
        try {
            renderer.setRenderTarget(target);
            quad.render(renderer);
            renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
        } finally {
            renderer.setRenderTarget(previous);
            target.dispose();
            material.dispose();
            quad.dispose();
        }
        let nan = 0, inf = 0, aberrant = 0, best = 0, brightest = null;
        const where = [];
        for (let i = 0; i < width * height; i++) {
            const o = i * 4, x = i % width, y = height - 1 - Math.floor(i / width);
            if (pixels[o] > 127) nan++;
            if (pixels[o + 1] > 127) inf++;
            if (pixels[o + 2] > 127) aberrant++;
            if ((pixels[o] > 127 || pixels[o + 1] > 127) && where.length < 8) where.push([x, y]);
            if (pixels[o + 3] > best) { best = pixels[o + 3]; brightest = [x, y]; }
        }
        const c = Math.min(best / 255, 0.999);
        return { width, height, nan, inf, aberrant, peak: c / (1 - c), where, brightest };
    }

    // Groupe en cours terminé à la prochaine image sondée (copie de ses seules lignes), puis attente de sa lecture : la
    // promesse est tenue quand chaque image sondée jusque-là, et celle qui suit l'appel, est passée à onFrame (fin de
    // parcours des tests de bout en bout : window.__sim.anomalies.probeFlush) ; tenue aussi si la relecture échoue ou est
    // abandonnée : contexte perdu pendant l'attente, que le groupe soit encore en cours ou déjà envoyé (copie et barrière
    // posées, lecture en attente), à l'événement webglcontextlost ou à la première image sondée contexte perdu, au plus
    // tard ; dispose ; sonde coupée ou contexte déjà perdu : tout de suite (rien ne sera relu avant son retour)
    flush() {
        if (!this.onFrame || this._gl?.isContextLost()) return Promise.resolve();
        return new Promise((resolve) => this._flushes.push(resolve));
    }

    // Début d'image (au début de Graphics.render, avant le dessin de la scène) : barrière la plus ancienne consultée, ou vignette
    // prête lue. Appelé aussi par la passe elle-même quand personne ne l'a fait pour cette image
    beginFrame(renderer) {
        if (!this.onFrame) return;
        const start = performance.now();
        let excluded = 0;
        try {
            excluded = this._collect(renderer.getContext(), this.index + 1);
        } finally {
            this.cpu += performance.now() - start - excluded;
        }
    }

    // -> ms à ne pas compter dans cpu : attente de la relecture (readMs), décodage des vignettes et onFrame (détecteurs,
    // comptés à part par Diagnostic.js) ; le décodage n'est donc compté nulle part (comme avant US-157, où il se faisait
    // dans le rappel de la relecture)
    // current : numéro de l'image en cours de dessin (apres)
    _collect(gl, current) {
        this._collected = true;
        const slot = this._queue[0];
        if (!slot || gl.isContextLost()) return 0;
        if (slot.seen === null) {
            // (au moins une image entière dessinée depuis la barrière ; une consultation par image au plus : WebKit
            // demande l'état au processus GPU à chaque consultation, Chromium ne le rafraîchit qu'une fois par tâche)
            if (this.index - slot.index < 1) return 0;
            if (gl.getSyncParameter(slot.sync, gl.SYNC_STATUS) === gl.SIGNALED) slot.seen = this.index;
            return 0;
        }
        if (this.index <= slot.seen) return 0;
        this._queue.shift();
        let ok = true;
        const read = performance.now();
        try {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this._buffer);
        } catch {
            ok = false;
        } finally {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
            gl.deleteSync(slot.sync);
            slot.sync = null;
            this._free.push(slot.buffer);
        }
        const wait = performance.now() - read;
        this.readMs += wait;
        if (!ok) {
            this.errors++;
            for (const resolve of slot.flushes) resolve();
            return wait;
        }
        this.reads++;
        const start = performance.now();
        for (let r = 0; r < slot.rows; r++) {
            const frame = { ...decode(this._buffer, r), ...slot.meta[r], apres: current - slot.meta[r].index };
            this.last = frame;
            this.framesRead++;
            this.onFrame?.(frame);
        }
        for (const resolve of slot.flushes) resolve();
        return wait + performance.now() - start;
    }

    // Anneau de tampons de lecture (créé une fois par contexte ; contexte perdu : tampons et barrières abandonnés)
    _ring(gl) {
        if (this._free && this._gl === gl) return this._free;
        if (this._gl !== gl) gl.canvas?.addEventListener?.('webglcontextlost', this._onLost);
        this._gl = gl;
        this._queue = [];
        this._free = [];
        for (let i = 0; i < RING; i++) {
            const buffer = gl.createBuffer();
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
            gl.bufferData(gl.PIXEL_PACK_BUFFER, BYTES, gl.STREAM_READ);
            this._free.push(buffer);
        }
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        return this._free;
    }

    _dropReadback() {
        const flushes = this._queue.flatMap((slot) => slot.flushes).concat(this._flushes);
        this._free = null;
        this._queue = [];
        this._flushes = [];
        this._row = 0;
        for (const resolve of flushes) resolve();
    }

    render(renderer, writeBuffer, readBuffer) {
        if (this._scans.length) {
            const result = this._scan(renderer, readBuffer);
            for (const resolve of this._scans.splice(0)) resolve(result);
        }
        if (!this.onFrame) return;
        const start = performance.now();
        let excluded = 0;
        try {
            excluded = this._probe(renderer, readBuffer);
        } finally {
            this.cpu += performance.now() - start - excluded;
        }
    }

    _probe(renderer, readBuffer) {
        const index = ++this.index;
        const turn = this._turn();
        const gl = renderer.getContext();
        const excluded = this._collected ? 0 : this._collect(gl, index);
        this._collected = false;
        if (gl.isContextLost()) {
            // (groupe en cours et relectures envoyées perdus, comme à l'événement webglcontextlost, sans l'attendre :
            // attentes de flush() tenues, qu'elles soient sur le groupe en cours ou déjà rattachées à un groupe envoyé ;
            // anneau recréé au retour du contexte)
            this._dropReadback();
            return excluded;
        }
        const free = this._ring(gl);
        if (this._row === 0 && !free.length) {   // (anneau plein : image sautée, le groupe suivant commence plus tard)
            this.skippedFrames++;
            return excluded;
        }
        this.material.uniforms.tSource.value = readBuffer.texture;
        const previous = renderer.getRenderTarget();
        this.target.viewport.set(0, this._row * ROWS, COLS, ROWS);
        this.target.scissor.set(0, this._row * ROWS, COLS, ROWS);
        this.target.scissorTest = true;
        renderer.setRenderTarget(this.target);
        this.quad.render(renderer);
        this._meta[this._row] = { index, turn, judged: this.judged(), at: this.stamp?.() ?? null };
        // (groupe terminé : GROUP lignes, ou moins si flush() l'attend)
        if (++this._row < GROUP && !this._flushes.length) {
            renderer.setRenderTarget(previous);
            return excluded;
        }
        const rows = this._row;
        this._row = 0;
        // (copie dans le tampon de lecture, dans la file de la carte graphique : la cible peut resservir dès l'image
        // suivante ; tampon délié aussitôt, sinon toute lecture synchrone faite ensuite, readRenderTargetPixels du jeu ou
        // des tests, échouerait sans bruit et rendrait des zéros)
        const buffer = free.pop();
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
        // (tampon redéfini avant chaque copie, comme three.js : Chromium 160 garde la copie de lecture d'un tampon lu par
        // le chemin lent, puis écrit « READ-usage buffer was written, then fenced, but written again before being read
        // back » à chaque barrière suivante ; 256 messages, puis plus aucun message WebGL sur la console pour la page,
        // mesuré le 19/12/2026. Redéfini seulement une fois lu : aucune relecture en cours sur ce tampon)
        gl.bufferData(gl.PIXEL_PACK_BUFFER, BYTES, gl.STREAM_READ);
        gl.readPixels(0, 0, COLS, ROWS * rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        renderer.setRenderTarget(previous);
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        this._queue.push({ buffer, sync, index, seen: null, rows, meta: this._meta.slice(0, rows), flushes: this._flushes.splice(0) });
        return excluded;
    }

    dispose() {
        const gl = this._gl;
        if (gl && this._free && !gl.isContextLost()) {
            for (const slot of this._queue) {
                gl.deleteSync(slot.sync);
                gl.deleteBuffer(slot.buffer);
            }
            for (const buffer of this._free) gl.deleteBuffer(buffer);
        }
        gl?.canvas?.removeEventListener?.('webglcontextlost', this._onLost);
        this._dropReadback();
        this.target.dispose();
        this.material.dispose();
        this.quad.dispose();
    }
}

// Ligne r du groupe relu -> luminances (linéaires), cases avec NaN, cases aberrantes, plus forte luminance
function decode(buffer, r) {
    const luma = new Float32Array(COLS * ROWS);
    let nan = 0, aberrant = 0, peak = 0;
    const cells = [];   // (cases touchées, 8 premières : colonne, ligne depuis le haut)
    for (let i = 0; i < COLS * ROWS; i++) {
        const o = (r * COLS * ROWS + i) * 4;
        const c = Math.min(buffer[o] / 255, 0.999);
        luma[i] = c / (1 - c);
        if (buffer[o + 1] > 127) nan++;
        if (buffer[o + 2] > 127) aberrant++;
        if ((buffer[o + 1] > 127 || buffer[o + 2] > 127) && cells.length < 8) cells.push([i % COLS, ROWS - 1 - Math.floor(i / COLS)]);
        const p = Math.min(buffer[o + 3] / 255, 0.999);
        peak = Math.max(peak, p / (1 - p));
    }
    return { luma, nan, aberrant, peak: aberrant ? ABERRANT : peak, cells };
}

export { OutputProbePass, decode, COLS, ROWS, GROUP };
