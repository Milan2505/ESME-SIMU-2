// Résolution automatique (Graphics.adaptResolution), hystérésis de l'iPhone et de l'iPad (02/12/2026) : baisse seulement
// après 3 s d'i/s bas, remontée seulement après 10 s d'i/s confortables, jamais plus d'un changement toutes les 5 s.
// Ordinateur : règles d'avant (4 s, 8 s, pas d'écart minimal). Horloge et images simulées, seconde par seconde.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const realNow = performance.now;
afterEach(() => { performance.now = realNow; delete globalThis.document; });

async function bench(hysteresis) {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics, RESOLUTION_RULES } = await import('../js/Graphics.js');
    let clock = 0, ratio = 1.6;
    performance.now = () => clock;
    const changes = [];
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        _quality: { frames: 0, start: 0, goodSeconds: 0, badSeconds: 0, holdUntil: 0, raisedAt: -Infinity, noRaiseUntil: 0, changedAt: -Infinity },
        resolutionRules: hysteresis ? RESOLUTION_RULES.hysteresis : RESOLUTION_RULES.standard,
        autoResolution: true, targetFps: 60, maxPixelRatio: 3, pixelBudget: 0.9e6, _cssSize: { width: 844, height: 390 },
        renderer: { getPixelRatio: () => ratio },
        setPixelRatio(r) { ratio = r; changes.push({ t: clock / 1000, ratio: +r.toFixed(2) }); },
    });
    // Une seconde de jeu à fps images par seconde (durées entières : 100 i/s confortables, 25 i/s bas pour 60 visées ;
    // chaque seconde simulée tombe sur une fenêtre de mesure)
    const second = (fps) => {
        for (let i = 0; i < fps; i++) {
            clock += 1000 / fps;
            g.adaptResolution(true);
        }
    };
    return { g, second, changes, ratio: () => ratio };
}

test('iPhone / iPad : baisse après 3 s d\'i/s bas, pas avant', async () => {
    const b = await bench(true);
    b.second(100);                      // (première seconde mesurée)
    b.second(25); b.second(25);        // 2 s basses : rien
    assert.equal(b.changes.length, 0);
    b.second(25);                      // 3e seconde basse : baisse d'un cran
    assert.equal(b.changes.length, 1);
    assert.ok(b.ratio() < 1.6);
    // Une seconde basse isolée ne suffit pas
    const c = await bench(true);
    for (const fps of [100, 25, 25, 100, 25, 25, 100, 25]) c.second(fps);
    assert.equal(c.changes.length, 0, 'jamais 3 s basses de suite');
});

test('iPhone / iPad : remontée après 10 s confortables, pas avant', async () => {
    const b = await bench(true);
    b.second(100);
    for (let i = 0; i < 3; i++) b.second(25);   // baisse (t = 4 s)
    assert.equal(b.changes.length, 1);
    b.second(100);                               // attente de mesure (2 s après la baisse) : seconde non comptée
    for (let i = 0; i < 9; i++) b.second(100);   // 9 s confortables : rien
    assert.equal(b.changes.length, 1, JSON.stringify(b.changes));
    b.second(100);                               // 10e : remontée d'un cran (t = 15 s)
    assert.equal(b.changes.length, 2, JSON.stringify(b.changes));
    assert.ok(b.changes[1].ratio > b.changes[0].ratio);
    assert.equal(b.changes[1].t, 15);
});

test("iPhone / iPad : jamais plus d'un changement toutes les 5 s", async () => {
    const b = await bench(true);
    b.second(100);
    for (let i = 0; i < 40; i++) b.second(25);  // i/s toujours bas : baisses jusqu'au plancher
    assert.ok(b.changes.length >= 3, JSON.stringify(b.changes));
    for (let i = 1; i < b.changes.length; i++) assert.ok(b.changes[i].t - b.changes[i - 1].t >= 5, JSON.stringify(b.changes));
    // I/s qui alternent (3 s basses, 3 s confortables) : jamais deux changements à moins de 5 s
    const c = await bench(true);
    c.second(100);
    for (let k = 0; k < 10; k++) {
        for (let i = 0; i < 3; i++) c.second(25);
        for (let i = 0; i < 3; i++) c.second(100);
    }
    for (let i = 1; i < c.changes.length; i++) assert.ok(c.changes[i].t - c.changes[i - 1].t >= 5, JSON.stringify(c.changes));
});

test('ordinateur : règles d\'avant (baisse après 4 s, remontée après 8 s)', async () => {
    const { RESOLUTION_RULES } = await import('../js/Graphics.js');
    assert.deepEqual(RESOLUTION_RULES.standard, { low: 4, high: 8, minInterval: 0 });
    assert.deepEqual(RESOLUTION_RULES.hysteresis, { low: 3, high: 10, minInterval: 5000 });
    const b = await bench(false);
    b.second(100);
    for (let i = 0; i < 3; i++) b.second(25);
    assert.equal(b.changes.length, 0, '3 s : pas encore');
    b.second(25);
    assert.equal(b.changes.length, 1, '4 s : baisse');
});

test('simulator.js : hystérésis sur iPhone et iPad (options memoryLimited de Graphics)', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /memoryLimited\(\) \? \{[^}]*resolutionHysteresis: true[^}]*\} : \{\}/);
});
