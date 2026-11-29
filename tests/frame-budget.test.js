// Travail de fond par tranches entre les images (js/FrameBudget.js) : horloge et attentes simulées
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameBudget, SLICE_MS, FRAME_MS } from '../js/FrameBudget.js';

// Page simulée : horloge réglée à la main, tâches et images en file, reprises notées
function bench({ hidden = false } = {}) {
    let now = 0;
    const tasks = [], frames = [], log = [];
    const budget = new FrameBudget({
        now: () => now,
        nextTask: (fn) => tasks.push(fn),
        nextFrame: (fn) => frames.push(fn),
        hidden: () => hidden,
    });
    return {
        budget, log, tasks, frames,
        advance: (ms) => { now += ms; },
        get now() { return now; },
        // Image : début noté par le budget, puis ce qui l'attendait reprend
        frame() {
            budget.frame();
            for (const fn of frames.splice(0)) fn();
        },
        runTask: () => tasks.shift()?.(),
    };
}

test('une tranche dure au plus SLICE_MS', () => {
    const b = bench();
    b.frame();
    assert.equal(b.budget.overBudget(), false);
    b.advance(SLICE_MS);
    assert.equal(b.budget.overBudget(), false);
    b.advance(0.5);
    assert.equal(b.budget.overBudget(), true);
    assert.equal(b.budget.pause() instanceof Promise, true);
});

test('peu après une image : la tranche suivante reprend dans une nouvelle tâche', async () => {
    const b = bench();
    b.frame();
    b.advance(2);
    let resumed = false;
    b.budget.nextSlice().then(() => { resumed = true; });
    assert.equal(b.tasks.length, 1);
    assert.equal(b.frames.length, 0);
    b.runTask();
    await Promise.resolve();
    assert.equal(resumed, true);
    assert.equal(b.budget.overBudget(), false);   // (nouvelle tranche)
});

test('plus de FRAME_MS depuis le début de l\'image : la tranche suivante attend l\'image d\'après', async () => {
    const b = bench();
    b.frame();
    b.advance(FRAME_MS + 1);
    let resumed = false;
    b.budget.nextSlice().then(() => { resumed = true; });
    assert.equal(b.tasks.length, 0);
    assert.equal(b.frames.length, 1);
    b.frame();
    await Promise.resolve();
    assert.equal(resumed, true);
});

test('afterFrame attend toujours l\'image suivante (morceau qui ne se découpe pas)', () => {
    const b = bench();
    b.frame();
    b.budget.afterFrame();
    assert.equal(b.frames.length, 1);
    assert.equal(b.tasks.length, 0);
});

test('page cachée (pas d\'images) : rien n\'attend une image', () => {
    const b = bench({ hidden: true });
    b.frame();
    b.advance(FRAME_MS * 3);
    b.budget.nextSlice();
    b.budget.afterFrame();
    assert.equal(b.frames.length, 0);
    assert.equal(b.tasks.length, 2);
});

test('boucle découpée : même résultat, jamais plus de FRAME_MS + SLICE_MS de travail entre deux images', async () => {
    const b = bench();
    b.frame();
    let frameStart = b.now, worst = 0, done = 0;
    const work = (async () => {
        for (let i = 0; i < 200; i++) {
            b.advance(1);   // (1 ms de travail par élément)
            done++;
            worst = Math.max(worst, b.now - frameStart);
            await b.budget.pause();
        }
    })();
    // Le navigateur : tâches en attente d'abord, sinon une image (5 ms de dessin)
    for (let k = 0; k < 2000 && done < 200; k++) {
        await Promise.resolve();
        if (b.tasks.length) b.runTask();
        else {
            b.advance(5);
            frameStart = b.now;
            b.frame();
        }
        await Promise.resolve();
    }
    await work;
    assert.equal(done, 200);
    assert.ok(worst <= FRAME_MS + SLICE_MS + 1, `travail entre deux images : ${worst} ms`);
});

test('plusieurs travaux de fond : à leur reprise après FRAME_MS, ils attendent l\'image d\'après (29/11/2026)', async () => {
    const b = bench();
    b.frame();
    // Trois travaux finissent leur tranche tôt dans l'image : chacun reprendra dans une nouvelle tâche
    const resumed = [];
    for (const name of ['a', 'b', 'c']) {
        b.advance(1);
        b.budget.nextSlice().then(() => resumed.push(name));
    }
    assert.equal(b.tasks.length, 3);
    // Le premier repris travaille jusqu'à dépasser FRAME_MS depuis le début de l'image
    b.runTask();
    await Promise.resolve();
    assert.deepEqual(resumed, ['a']);
    b.advance(FRAME_MS);
    // Les deux autres, à leur tour : trop tard dans cette image, ils attendent la suivante
    b.runTask();
    b.runTask();
    await Promise.resolve();
    assert.deepEqual(resumed, ['a']);
    assert.equal(b.frames.length, 2);
    b.frame();
    await Promise.resolve();
    assert.deepEqual(resumed, ['a', 'b', 'c']);
});

test('oneByFrame : une reprise par image, dans l\'ordre d\'arrivée (29/11/2026)', async () => {
    const b = bench();
    b.frame();
    const order = [];
    for (const name of ['a', 'b', 'c']) b.budget.oneByFrame().then(() => order.push(name));
    for (let i = 1; i <= 3; i++) {
        b.frame();
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(order, ['a', 'b', 'c'].slice(0, i));
    }
});

test('reprise au début d\'une image : retardée d\'une image si d\'autres tâches ont pris plus de FRAME_MS avant elle', async () => {
    const page = { frames: [] };
    let now = 0;
    const budget = new FrameBudget({ now: () => now, nextTask: (fn) => fn(), nextFrame: (fn) => page.frames.push(fn) });
    const frame = (busy = 0) => {
        budget.frame();
        now += busy;   // (tâches d'autres travaux entre l'image et notre tour)
        for (const fn of page.frames.splice(0)) fn();
    };
    frame();
    let resumed = false;
    budget.afterFrame().then(() => { resumed = true; });
    frame(FRAME_MS + 2);
    await Promise.resolve();
    assert.equal(resumed, false);
    frame(1);
    await Promise.resolve();
    assert.equal(resumed, true);
});

test('setSpread(false) : décodages en attente libérés tout de suite, plus d\'attente ensuite (hors du menu)', async () => {
    const b = bench();
    b.frame();
    const order = [];
    for (const name of ['a', 'b', 'c']) b.budget.oneByFrame().then(() => order.push(name));
    b.budget.setSpread(false);
    await Promise.resolve();
    assert.deepEqual(order, ['a', 'b', 'c']);
    let now = false;
    b.budget.oneByFrame().then(() => { now = true; });
    await Promise.resolve();
    assert.equal(now, true);
});
