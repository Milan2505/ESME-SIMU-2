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
    // chaque seconde simulée tombe sur une fenêtre de mesure) ; cap : plafond d'images du moment (menu principal : 30)
    const second = (fps, cap = 0) => {
        for (let i = 0; i < fps; i++) {
            clock += 1000 / fps;
            g.adaptResolution(true, cap);
        }
    };
    return { g, second, changes, ratio: () => ratio };
}

// Banc complet : vraie Graphics.setPixelRatio (rappel onPixelRatio) branchée sur le vrai AnomalyMonitor comme dans
// js/sim/Diagnostic.js (changement automatique : compté avec son sens ; changement de réglage : non compté), écran à
// 1,5 point par pixel CSS (ordinateur à 150 %, Mac, iPhone : 5 crans de 0,1 jusqu'au plancher de 1)
async function monitored(hysteresis) {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics, RESOLUTION_RULES } = await import('../js/Graphics.js');
    const { AnomalyMonitor } = await import('../js/AnomalyMonitor.js');
    let clock = 0, ratio = 1.5;
    performance.now = () => clock;
    const changes = [], found = [];
    const monitor = new AnomalyMonitor({ now: () => clock, onAnomaly: (e) => found.push(e) });
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        _quality: { frames: 0, start: 0, goodSeconds: 0, badSeconds: 0, holdUntil: 0, raisedAt: -Infinity, noRaiseUntil: 0, changedAt: -Infinity },
        resolutionRules: hysteresis ? RESOLUTION_RULES.hysteresis : RESOLUTION_RULES.standard,
        autoResolution: true, targetFps: 60, maxPixelRatio: 1.5, _cssSize: { width: 851, height: 985 },
        renderer: { getPixelRatio: () => ratio, setPixelRatio: (r) => { ratio = r; } },
        composer: { setPixelRatio() {} },
        onPixelRatio: (next, previous, automatic) => {
            changes.push({ t: +(clock / 1000).toFixed(1), ratio: +next.toFixed(2), automatic });
            if (automatic) monitor.churn('resolution', Math.sign(next - previous));
        },
    });
    const second = (fps, cap = 0) => {
        for (let i = 0; i < fps; i++) {
            clock += 1000 / fps;
            g.adaptResolution(true, cap);
        }
    };
    return { g, second, changes, found, ratio: () => ratio, types: () => found.map((e) => e.type) };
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

// Rapports « resolution-rafale » du 05 au 10/12/2026 (v590 à v653). Le menu principal est dessiné à 30 i/s au plus
// (MENU_FPS, js/sim/Warmup.js) ; la résolution automatique jugeait ces 30 i/s contre les 60 visées : « trop lent » à
// chaque seconde, un cran de moins toutes les 5 s, plancher atteint en 24 s sur tout écran à 1,5 point par pixel, quel que
// soit l'ordinateur. Mesure avant correction, ce banc : 5 baisses à 4 ; 9,2 ; 14,2 ; 19,3 et 24,4 s, anomalie à 24,4 s
// (rapports des Mac M1, v650 : 28,7 s au menu, 28,3 s au choix de la carte, depuis l'ouverture de la page)
for (const [name, hysteresis] of [['ordinateur', false], ['iPhone / iPad', true]]) {
    test(`menu principal plafonné à 30 i/s, 60 i/s visées (${name}) : la résolution ne baisse pas`, async () => {
        const b = await monitored(hysteresis);
        for (let i = 0; i < 40; i++) b.second(30, 30);
        assert.deepEqual(b.changes, [], 'aucun changement en 40 s de menu');
        assert.equal(b.ratio(), 1.5);
        assert.deepEqual(b.types(), []);
    });
}

test('menu principal : vraie lenteur (20 i/s sous le plafond de 30) toujours suivie, remontée à 30 i/s', async () => {
    const b = await monitored(false);
    // (30 i/s : images de 33,3 ms, les fenêtres de mesure d'une seconde ne tombent pas juste sur les secondes simulées ;
    // d'où une seconde de marge de part et d'autre de chaque seuil)
    b.second(30, 30);
    for (let i = 0; i < 3; i++) b.second(20, 30);
    assert.equal(b.changes.length, 0, '3 s sous 70 % du plafond : pas encore');
    for (let i = 0; i < 2; i++) b.second(20, 30);
    assert.equal(b.changes.length, 1, `4 s : baisse ${JSON.stringify(b.changes)}`);
    assert.ok(b.ratio() < 1.5);
    assert.equal(b.changes[0].automatic, true);
    // 30 i/s au menu : le plafond est tenu, la résolution remonte (2 s d'attente puis 8 s confortables)
    for (let i = 0; i < 7; i++) b.second(30, 30);
    assert.equal(b.changes.length, 1, JSON.stringify(b.changes));
    for (let i = 0; i < 5; i++) b.second(30, 30);
    assert.equal(b.changes.length, 2, JSON.stringify(b.changes));
    assert.equal(b.ratio(), 1.5);
    // Hors du menu (pas de plafond) : 30 i/s pour 60 visées reste trop lent
    for (let i = 0; i < 6; i++) b.second(30);
    assert.equal(b.changes.length, 3, JSON.stringify(b.changes));
    assert.ok(b.ratio() < 1.5);
});

test('simulator.js : le plafond d\'images du moment est transmis à la résolution automatique', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /const limit = game\.inMenu \?/);
    assert.match(source, /graphics\.adaptResolution\(drawing, limit\)/);
});

// Appareil trop lent en vol (25 i/s pour 60 visées, iPhone ou iPad en « Ultra », F-15 : rapports v590 et v640) : la
// résolution descend jusqu'à son plancher, un cran toutes les 5 s, comme prévu ; 5 crans en 20 à 25 s. Le diagnostic
// comptait cette descente d'un seul tenant comme une rafale (« plus de 4 changements en 30 s ») alors que la résolution
// n'oscille pas. Mesure avant correction, ce banc : anomalie à 24,4 s (ordinateur) et 23,4 s (iPhone / iPad)
for (const [name, hysteresis] of [['ordinateur', false], ['iPhone / iPad', true]]) {
    test(`appareil lent (${name}) : descente jusqu'au plancher en 5 crans, pas de rafale au diagnostic`, async () => {
        const b = await monitored(hysteresis);
        for (let i = 0; i < 40; i++) b.second(25);
        assert.equal(b.changes.length, 5, JSON.stringify(b.changes));
        assert.equal(b.ratio(), 1);
        assert.ok(b.changes.at(-1).t - b.changes[0].t < 30, 'les 5 crans tiennent dans la fenêtre de 30 s du diagnostic');
        assert.ok(b.changes.every((c) => c.automatic));
        assert.deepEqual(b.types(), [], 'descente d\'un seul tenant : pas une rafale');
    });
}

test('va-et-vient de la résolution (baisses, remontée, rechute) : rafale toujours relevée', async () => {
    // 2 baisses, 9 s confortables (remontée), puis de nouveau lent : la remontée était de trop
    const b = await monitored(false);
    b.second(100);
    for (let i = 0; i < 9; i++) b.second(25);     // baisses à 5 et ~10 s
    assert.equal(b.changes.length, 2, JSON.stringify(b.changes));
    for (let i = 0; i < 10; i++) b.second(100);   // remontée
    assert.equal(b.changes.length, 3, JSON.stringify(b.changes));
    for (let i = 0; i < 11; i++) b.second(25);    // rechute : 2 baisses de plus
    assert.equal(b.changes.length, 5, JSON.stringify(b.changes));
    assert.ok(b.changes.at(-1).t - b.changes[0].t < 30, JSON.stringify(b.changes));
    assert.deepEqual(b.types(), ['resolution-rafale']);
    assert.equal(b.found[0].valeurs.changements, 5);
});

test('réglage changé (Graphics.setResolution) : changement annoncé comme non automatique', async () => {
    const b = await monitored(false);
    b.second(100);
    for (let i = 0; i < 4; i++) b.second(25);
    assert.equal(b.changes.length, 1);
    assert.equal(b.changes[0].automatic, true);
    b.g.setResolution('auto');   // (réglage de qualité changé : la résolution repart du plafond)
    assert.equal(b.ratio(), 1.5);
    assert.equal(b.changes.length, 2);
    assert.equal(b.changes[1].automatic, false);
});

test('simulator.js : hystérésis sur iPhone et iPad (options memoryLimited de Graphics)', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /memoryLimited\(\) \? \{[^}]*resolutionHysteresis: true[^}]*\} : \{\}/);
});
