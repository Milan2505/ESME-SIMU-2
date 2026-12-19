// US-149 (critères relus par Milan le 19/12/2026, docs/backlog.md) : à-coups au chargement de la page, iPad v725 / v767.
// Bancs sans navigateur (le reste, au profil de l'iPad, dans tests/e2e/chargement-ipad.spec.js) :
// - piste 1 : vrai enregistreur d'à-coups (installFreezeRecorder, navigateur factice, horloge pilotée) : un trou « hors
//   image » de plus de 100 ms nomme dans ses parts le travail du jeu chronométré pendant le trou (50 ms ou plus :
//   OffFrameWork.js), et le corps du rapport envoyé (ReportRelay.relayBody) les garde ; tranches de fond de FrameBudget
//   chronométrées et nommées d'après leur appelant ;
// - piste 2 : la minuterie du journal n'envoie pas plus de canvas que le budget d'une tranche (FrameBudget.SLICE_MS) par
//   passage, tous finissent envoyés et rendus (CanvasMemory) ; programme de la table du ciel (tTransmittance) compilé et
//   utilisé une première fois hors des images, table jamais dessinée avant, sauf par une image qui dessine la scène
//   (AtmosphereRenderer.prepare, update).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OffFrameWork, WORK_MS, offFrameWork, sliceName } from '../js/OffFrameWork.js';
import { FrameBudget, SLICE_MS, CALM_GAP_MS } from '../js/FrameBudget.js';
import { installFreezeRecorder } from '../js/sim/FreezeRecorder.js';
import { relayBody } from '../js/ReportRelay.js';
import { enableEagerUpload, releaseAfterUpload, uploadWaiting, waitingTextures, releasedTextures } from '../js/CanvasMemory.js';
import { AtmosphereRenderer, PREPARE_WORK } from '../js/AtmosphereRenderer.js';

// Enregistreur installé sur un navigateur factice (comme tests/gel-boite-dialogue.test.js) ; horloge commune à
// performance.now (OffFrameWork de la page la lit aussi)
function recorderBench() {
    const clock = { t: 100_000 };
    Object.defineProperty(globalThis, 'performance', { value: { now: () => clock.t }, configurable: true, writable: true });
    globalThis.window = { addEventListener() {}, confirm: () => true };
    globalThis.document = { hidden: false, addEventListener() {}, getElementById: () => null };
    const S = {
        anomalies: { settle() {}, transition() {}, error() {} }, multiplayer: { players: new Map() }, weapons: { inFlight: [], aaInFlight: [] },
        aircraftType: 'c172', chaseView: false, diagnostic: { anomalyFreezeFrame() {}, anomalyLongTask() {} },
    };
    const setIntervalBefore = globalThis.setInterval;
    globalThis.setInterval = () => 0;
    let recorder;
    try { recorder = installFreezeRecorder(S); } finally { globalThis.setInterval = setIntervalBefore; }
    // Image de 10 ms (menu)
    const frame = () => {
        recorder.freezeFrameStart(clock.t);
        clock.t += 10;
        recorder.lap('rendu');
        recorder.freezeFrameEnd();
    };
    return { clock, recorder, frame };
}

test('US-149 : à-coup hors image de plus de 100 ms nommé par le travail du jeu chronométré pendant le trou, gardé dans le rapport envoyé', () => {
    const b = recorderBench();
    b.frame();
    // Trou de 300 ms : minuterie du journal de 267 ms (WebKit, profil iPad : envoi des canvas), son de 30 ms (sous
    // WORK_MS : pas nommé)
    offFrameWork.run('minuterie du journal', () => { b.clock.t += 267; });
    offFrameWork.run('son', () => { b.clock.t += 30; });
    b.clock.t += 3;
    b.frame();
    // Trou suivant de 120 ms sans travail chronométré : rien de nommé (pas le travail du trou d'avant)
    b.clock.t += 120;
    b.frame();
    const [first, second] = b.recorder.freezeLog;
    assert.equal(first.horsImage, 300);
    assert.deepEqual(first.parts, ['minuterie du journal 267 ms', 'rendu 10 ms']);
    assert.ok(Number.isFinite(first.fin), 'fin de l\'image notée (trou de fin - image - horsImage à fin - image)');
    assert.equal(second.horsImage, 120);
    assert.deepEqual(second.parts, ['rendu 10 ms']);
    // Rapport envoyé au relais : mêmes à-coups, mêmes parts
    const sent = JSON.parse(relayBody({ version: 1, aCoups: b.recorder.freezeLog }));
    assert.deepEqual(sent.aCoups.map((a) => a.parts), [first.parts, second.parts]);
    // Travaux relevés (esmeFreezes().travaux) : seulement ceux de WORK_MS ou plus
    assert.ok(offFrameWork.list().some((w) => w.nom === 'minuterie du journal' && w.ms === 267));
    assert.ok(!offFrameWork.list().some((w) => w.nom === 'son' && w.ms === 30));
});

test('US-149 : écran de chargement : trou hors image nommé aussi par le travail chronométré', () => {
    const b = recorderBench();
    b.frame();
    offFrameWork.run('chargeur kart.obj', () => { b.clock.t += 254; });
    b.recorder.freezeLoadingFrame();
    assert.deepEqual(b.recorder.freezeLog.at(-1).parts, ['chargeur kart.obj 254 ms', 'écran de chargement']);
});

test('US-149 : travaux chronométrés : seuil WORK_MS, un travail dans un autre compté une fois', () => {
    let t = 0;
    const work = new OffFrameWork({ now: () => t });
    work.run('court', () => { t += WORK_MS - 1; });
    work.run('minuterie du journal', () => {
        t += 20;
        work.run('son', () => { t += 40; });
    });
    assert.deepEqual(work.list().map((w) => [w.nom, w.ms]), [['minuterie du journal', 60]]);
    assert.deepEqual(work.within(0, 49).length, 0);
    assert.deepEqual(work.within(49, 109).map((w) => w.nom), ['minuterie du journal']);
});

test('US-149 : tranche de fond de FrameBudget faite d\'un seul tenant chronométrée, pas celle coupée par une image ou une autre tâche', async () => {
    let now = 0, inTask = true;
    const tasks = [], frames = [], slices = [];
    const budget = new FrameBudget({ now: () => now, nextTask: (fn) => tasks.push(fn), nextFrame: (fn) => frames.push(fn),
        onSlice: (start, end) => slices.push(end - start), taskMark: () => { inTask = true; return () => inTask; } });
    // (image, puis reprise au début de l'intervalle qui suit)
    const resume = async (p) => {
        budget.frame();
        for (const fn of frames.splice(0)) fn();
        for (const fn of tasks.splice(0)) fn();
        await p;
    };
    budget.frame();
    // Reprise, 60 ms de travail, fin de tranche : chronométrée
    await resume(budget.afterFrame());
    now += 60;
    const p = budget.nextSlice();
    assert.deepEqual(slices, [60]);
    await resume(p);
    // Reprise, puis attente d'autre chose (autre tâche : la marque est passée) : pas chronométrée
    now += 10;
    inTask = false;
    now += 200;
    const q = budget.afterFrame();
    assert.deepEqual(slices, [60]);
    await resume(q);
    // Reprise, puis une image avant la fin : pas chronométrée
    now += 80;
    budget.frame();
    budget.nextSlice();
    assert.deepEqual(slices, [60]);
});

test('US-149 : tranche de fond nommée d\'après son appelant (Chromium et WebKit)', () => {
    const chromium = 'Error\n    at frameBudget.onSlice (http://localhost:1/js/OffFrameWork.js:80:5)\n    at FrameBudget._endSlice (http://localhost:1/js/FrameBudget.js:50:3)\n'
        + '    at FrameBudget.nextSlice (http://localhost:1/js/FrameBudget.js:60:3)\n    at Scenery._placeTrees (http://localhost:1/js/Scenery.js:400:9)';
    const webkit = 'onSlice@http://localhost:1/js/OffFrameWork.js:80:5\n_endSlice@http://localhost:1/js/FrameBudget.js:50:3\nnextSlice@http://localhost:1/js/FrameBudget.js:60:3\n'
        + 'buildCabin@http://localhost:1/js/C172Model.js:300:7';
    assert.equal(sliceName(chromium), 'chargeur Scenery.js _placeTrees');
    assert.equal(sliceName(webkit), 'chargeur C172Model.js buildCabin');
    assert.equal(sliceName('nextSlice@http://localhost:1/js/FrameBudget.js:60:3\nwarmUp@http://localhost:1/js/sim/Warmup.js:330:5'), 'préchauffage');
    assert.equal(sliceName('rien'), 'tranche de fond');
});

// Textures dessinées sur canvas (CanvasMemory), envoi factice : chaque envoi avance l'horloge de son coût
class FakeCanvas { constructor(w) { this.width = this.height = w; } }
function fakeTexture(name, cost) {
    const listeners = new Map();
    return {
        name, cost, userData: {}, image: new FakeCanvas(1024), onUpdate: null,
        addEventListener: (type, fn) => listeners.set(type, fn), removeEventListener: (type) => listeners.delete(type),
    };
}

test('US-149 : la minuterie du journal n\'envoie pas plus de canvas que le budget d\'une tranche par passage ; tous finissent envoyés et rendus', () => {
    globalThis.HTMLCanvasElement = FakeCanvas;
    enableEagerUpload();
    let t = 0;
    const sent = [];
    const renderer = {
        getContext: () => ({ isContextLost: () => false }),
        initTexture(texture) {
            t += texture.cost;
            sent.push(texture.name);
            texture.onUpdate?.(texture);   // (three.js : onUpdate après l'envoi, canvas rendu)
        },
    };
    const releasedBefore = releasedTextures();
    // Tableau du Cessna et sol d'un aérodrome (coûts de WebKit au profil de l'iPad : 33 à 52 ms ; sol 2 ms ×3)
    const textures = [fakeTexture('tableau-planches', 50), fakeTexture('tableau-cadrans', 42), fakeTexture('tableau-facade', 33),
        fakeTexture('sol-1', 2), fakeTexture('sol-2', 2), fakeTexture('sol-3', 2)];
    for (const texture of textures) releaseAfterUpload(texture);
    assert.equal(waitingTextures(), textures.length);
    const passes = [];
    while (waitingTextures() && passes.length < 10) {
        const start = t;
        const count = uploadWaiting(renderer, { budgetMs: SLICE_MS, now: () => t });
        passes.push({ count, ms: t - start });
    }
    // Un canvas de plus de SLICE_MS par passage ; les petits ensemble tant que le budget n'est pas dépassé
    assert.deepEqual(passes.map((p) => p.count), [1, 1, 1, 3]);
    for (const p of passes) assert.ok(p.count === 1 || p.ms - 2 <= SLICE_MS, `passage de ${p.count} canvas en ${p.ms} ms`);
    assert.deepEqual(sent, textures.map((tx) => tx.name));
    // Mémoire rendue comme avant : chaque canvas réduit à 1 x 1 après son envoi
    assert.equal(releasedTextures() - releasedBefore, textures.length);
    assert.ok(textures.every((tx) => tx.image.width === 1 && tx.userData.canvasReleased));
});

// Moteur de rendu factice pour la table du ciel : compileAsync rend une promesse tenue par le test, render compté
function atmosphereBench() {
    let ready;
    const program = { firstUse: 0, getUniforms() { this.firstUse++; }, getAttributes() {} };
    const renderer = {
        target: null, renders: 0, compiled: [],
        getRenderTarget() { return this.target; },
        setRenderTarget(target) { this.target = target; },
        compileAsync(scene, camera) {
            this.compiled.push({ scene, camera, target: this.target });
            return new Promise((resolve) => { ready = resolve; });
        },
        properties: { get: () => ({ currentProgram: program }) },
        render() { this.renders++; },
        get autoClear() { return true; }, set autoClear(v) { /* sans effet */ },
    };
    const atmosphere = new AtmosphereRenderer(renderer, { halfFloat: true });
    return { renderer, atmosphere, program, compiled: () => ready() };
}

test('US-149 : programme de la table du ciel compilé et utilisé hors des images ; table pas dessinée avant, sauf par une image qui dessine la scène', async () => {
    const b = atmosphereBench();
    b.atmosphere.setLevel('leger');
    // Compilation lancée dès le niveau posé, pour la cible de la table (même variante que son dessin)
    assert.equal(b.renderer.compiled.length, 1);
    assert.equal(b.renderer.compiled[0].scene, b.atmosphere.quad);
    assert.equal(b.renderer.compiled[0].target, b.atmosphere.target);
    assert.equal(b.renderer.target, null, 'cible rendue');
    assert.equal(b.atmosphere.pending, true);
    // Images avant la fin de la compilation : rien de dessiné (ni compilé ni utilisé dans l'image)
    b.atmosphere.update(100);
    b.atmosphere.update(100);
    assert.equal(b.renderer.renders, 0);
    assert.equal(b.program.firstUse, 0);
    // Compilation finie : premier usage fait hors des images (suite de la promesse), puis la table se dessine à l'image suivante
    b.compiled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(b.program.firstUse, 1);
    assert.equal(b.atmosphere.ready, true);
    assert.equal(b.atmosphere.pending, false);
    b.atmosphere.update(100);
    assert.equal(b.renderer.renders, 1);
    // Une image qui dessine la scène avant la fin : la table est dessinée quand même (jamais de ciel sans elle)
    const c = atmosphereBench();
    c.atmosphere.setLevel('complet');
    c.atmosphere.update(100, { force: true });
    assert.equal(c.renderer.renders, 1);
    c.compiled();
});

test('US-149 : premier usage du programme de la table du ciel chronométré et nommé (à-coup hors image qu\'il remplit nommé)', async () => {
    const b = atmosphereBench();
    // (premier usage lent : getProgramInfoLog d'un navigateur neuf, 977 et 985 ms sous Chromium au profil iPad)
    // (horloge de l'OffFrameWork de la page tenue par le test : premier usage de WORK_MS + 10 ms)
    const slow = WORK_MS + 10;
    const clock = { t: 1e6 };
    const nowBefore = offFrameWork.now;
    offFrameWork.now = () => clock.t;
    b.program.getUniforms = function () {
        this.firstUse++;
        clock.t += slow;
    };
    const before = offFrameWork.works.length;
    try {
        b.atmosphere.setLevel('leger');
        b.compiled();
        await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
        offFrameWork.now = nowBefore;
    }
    assert.equal(b.program.firstUse, 1);
    const works = offFrameWork.works.slice(before).filter((w) => w.nom === PREPARE_WORK);
    assert.equal(works.length, 1, 'premier usage gardé dans les travaux chronométrés');
    assert.equal(PREPARE_WORK, 'préchauffage table du ciel');
    assert.equal(works[0].ms, slow);
    // L'à-coup dont le trou le contient le nomme (même chemin que les autres travaux : OffFrameWork.within)
    assert.deepEqual(offFrameWork.within(works[0].debut - 5, works[0].fin + 5).map((w) => w.nom), [PREPARE_WORK]);
});

test('US-149 : page calme (FrameBudget.calmFor) : images d\'affilée à moins de CALM_GAP_MS, remise à zéro par un intervalle plus long', () => {
    let now = 0;
    const budget = new FrameBudget({ now: () => now, nextTask() {}, nextFrame() {} });
    for (let i = 0; i < 60; i++) { now += 16; budget.frame(); }
    assert.equal(budget.calmFor(), 59 * 16);   // (calme depuis la première image)
    now += CALM_GAP_MS;   // (un intervalle de CALM_GAP_MS : le chargement tient le fil principal)
    budget.frame();
    assert.equal(budget.calmFor(), 0);
    now += 16;
    budget.frame();
    assert.equal(budget.calmFor(), 16);
});
