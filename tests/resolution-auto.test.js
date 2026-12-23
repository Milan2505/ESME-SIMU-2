// Résolution automatique (Graphics.adaptResolution), hystérésis de l'iPhone et de l'iPad (02/12/2026), et de tout
// téléphone ou tablette depuis le 11/12/2026 : baisse seulement après 3 s d'i/s bas, remontée seulement après 10 s d'i/s
// confortables, jamais plus d'un changement toutes les 5 s. Ordinateur : règles d'avant (4 s, 8 s, pas d'écart minimal).
// Lot 13a (11/12/2026) : remontée gelée sous le plafond d'images, rapport gardé après une baisse du préréglage par le jeu,
// plancher des grands écrans. Horloge et images simulées, seconde par seconde.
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
// js/sim/Diagnostic.js (chaque changement du rapport de pixels compté), écran à 1,5 point par pixel CSS (ordinateur à
// 150 %, Mac, iPhone : 5 crans de 0,1 jusqu'au plancher de 1) ; screen : autre écran (taille CSS, densité de l'écran,
// rapport de pixels au départ ; budget de pixels de Graphics par défaut)
async function monitored(hysteresis, screen = {}) {
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics, RESOLUTION_RULES } = await import('../js/Graphics.js');
    const { AnomalyMonitor } = await import('../js/AnomalyMonitor.js');
    const { width = 851, height = 985, maxPixelRatio = 1.5, pixelBudget } = screen;
    let clock = 0, ratio = screen.ratio ?? maxPixelRatio;
    performance.now = () => clock;
    const changes = [], found = [];
    const monitor = new AnomalyMonitor({ now: () => clock, onAnomaly: (e) => found.push(e) });
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        _quality: { frames: 0, start: 0, goodSeconds: 0, badSeconds: 0, holdUntil: 0, raisedAt: -Infinity, noRaiseUntil: 0, changedAt: -Infinity },
        resolutionRules: hysteresis ? RESOLUTION_RULES.hysteresis : RESOLUTION_RULES.standard,
        autoResolution: true, targetFps: 60, maxPixelRatio, _cssSize: { width, height },
        ...(pixelBudget ? { pixelBudget } : {}),
        renderer: { getPixelRatio: () => ratio, setPixelRatio: (r) => { ratio = r; } },
        // (cible de la scène et texture de profondeur de même taille : Graphics._resizeDepth n'a rien à refaire)
        composer: { setPixelRatio() {}, renderTarget1: { width: 1, height: 1 } },
        _depthTexture: { image: { width: 1, height: 1 } },
        onPixelRatio: (next) => {
            changes.push({ t: +(clock / 1000).toFixed(1), ratio: +next.toFixed(2) });
            monitor.churn('resolution');
        },
    });
    const second = (fps, cap = 0) => {
        for (let i = 0; i < fps; i++) {
            clock += 1000 / fps;
            g.adaptResolution(true, cap);
        }
    };
    return { g, second, changes, found, ratio: () => ratio, types: () => found.map((e) => e.type), now: () => clock };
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

// Réécrit le 11/12/2026 (lot 13a) : avant, la résolution remontait au menu (30 i/s tenus contre le plafond de 30) et
// l'appareil lent payait la descente au début du vol (feuille de route : vol, 90 s de menu, vol : 44 s sous 42 i/s contre
// 25 ; premier vol après 30 s de menu : 25 s contre 0). Maintenant la remontée est gelée tant que le plafond d'images du
// moment est sous les i/s visées (menu à 30 pour 60) ; elle reprend en vol, la baisse reste suivie au menu
test('menu principal : vraie lenteur (20 i/s sous le plafond de 30) toujours suivie, remontée gelée au menu, reprise en vol', async () => {
    const b = await monitored(false);
    // (30 i/s : images de 33,3 ms, les fenêtres de mesure d'une seconde ne tombent pas juste sur les secondes simulées ;
    // d'où une seconde de marge de part et d'autre de chaque seuil)
    b.second(30, 30);
    for (let i = 0; i < 3; i++) b.second(20, 30);
    assert.equal(b.changes.length, 0, '3 s sous 70 % du plafond : pas encore');
    for (let i = 0; i < 2; i++) b.second(20, 30);
    assert.equal(b.changes.length, 1, `4 s : baisse ${JSON.stringify(b.changes)}`);
    assert.ok(b.ratio() < 1.5);
    // 30 i/s au menu pendant 60 s : plafond tenu, mais pas de remontée (elle se jugerait contre 30 i/s, pas contre le vol)
    for (let i = 0; i < 60; i++) b.second(30, 30);
    assert.equal(b.changes.length, 1, JSON.stringify(b.changes));
    // En vol (pas de plafond), 60 i/s tenues : remontée après 8 s confortables
    for (let i = 0; i < 7; i++) b.second(60);
    assert.equal(b.changes.length, 1, JSON.stringify(b.changes));
    for (let i = 0; i < 3; i++) b.second(60);
    assert.equal(b.changes.length, 2, JSON.stringify(b.changes));
    assert.equal(b.ratio(), 1.5);
    // Hors du menu (pas de plafond) : 30 i/s pour 60 visées reste trop lent
    for (let i = 0; i < 6; i++) b.second(30);
    assert.equal(b.changes.length, 3, JSON.stringify(b.changes));
    assert.ok(b.ratio() < 1.5);
});

// Plafond d'images égal aux i/s visées (préréglage Bas : 30 i/s visées, limite de 30) : rien n'est gelé, la résolution
// remonte comme avant
test('plafond égal aux i/s visées (Bas, 30 i/s) : la remontée n\'est pas gelée', async () => {
    const b = await monitored(false);
    b.g.targetFps = 30;
    b.second(30, 30);
    for (let i = 0; i < 6; i++) b.second(15, 30);
    assert.ok(b.changes.length >= 1, JSON.stringify(b.changes));
    const lowered = b.changes.length;
    for (let i = 0; i < 12; i++) b.second(30, 30);
    assert.equal(b.changes.length, lowered + 1, JSON.stringify(b.changes));
    assert.ok(b.changes.at(-1).ratio > b.changes.at(-2).ratio);
});

// Garde de la règle « à préréglage égal, l'image d'un bon ordinateur ne change pas » : i/s tenues en vol, aucun
// changement, rapport de pixels au plafond ; menu à 30 i/s, ni baisse ni remontée
test('bon ordinateur : i/s tenues en vol, rapport de pixels toujours au plafond', async () => {
    const b = await monitored(false);
    for (let i = 0; i < 20; i++) b.second(30, 30);
    for (let i = 0; i < 120; i++) b.second(60);
    assert.deepEqual(b.changes, []);
    assert.equal(b.ratio(), 1.5);
});

test('simulator.js : le plafond d\'images du moment est transmis à la résolution automatique', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /const limit = game\.inMenu \?/);
    assert.match(source, /graphics\.adaptResolution\(drawing, limit\)/);
});

// Appareil trop lent en vol (25 i/s pour 60 visées ; iPhone en « Ultra », iPad, F-15 : rapports v590 et v640) : la
// résolution descend jusqu'à son plancher, un cran toutes les 5 s ; 5 crans en 20 à 25 s. Le diagnostic le relève
// (« resolution-rafale », plus de 4 changements en 30 s) et doit continuer : c'est son seul signal pour un appareil
// durablement entre 20 et 42 i/s (« chute-ifs » exige moins de 20 i/s, « image-longue » plus de 50 ms). Le correctif du
// menu ne touche pas au détecteur (vérification du 10/12/2026)
for (const [name, hysteresis] of [['ordinateur', false], ['iPhone / iPad', true]]) {
    test(`appareil lent en vol (${name}) : descente jusqu'au plancher en 5 crans, toujours relevée par le diagnostic`, async () => {
        const b = await monitored(hysteresis);
        for (let i = 0; i < 40; i++) b.second(25);
        assert.equal(b.changes.length, 5, JSON.stringify(b.changes));
        assert.equal(b.ratio(), 1);
        assert.deepEqual(b.types(), ['resolution-rafale']);
        assert.deepEqual(b.found[0].valeurs, { changements: 5, secondes: 30, dernier: 'resolution' });
    });
}

// Réécrit le 11/12/2026 (lot 13a) : l'hystérésis ne valait que pour iPhone et iPad (options memoryLimited, autres options
// vides) ; elle vaut maintenant pour tout téléphone ou tablette (Android : même raison, chaque cran refait les cibles de
// rendu ; sans effet sur l'image). Ordinateur : aucune option, règles d'avant. Depuis US-184 (23/12/2026), les options
// par appareil sont dans Graphics.deviceGraphicsOptions : même règle, jugée sur la fonction et son appel par simulator.js
test('simulator.js : hystérésis sur iPhone et iPad, et sur tout téléphone ou tablette', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(new URL('../simulator.js', import.meta.url), 'utf8');
    assert.match(source, /new Graphics\([^;]*deviceGraphicsOptions\(\{ memoryLimited: memoryLimited\(\), iphone: memoryLimitedPhone\(\), mobile: isPhone\(\) \|\| isTablet\(\) \}\)\);/);
    globalThis.document ??= { hidden: false, createElement: () => ({ getContext: () => ({}) }) };
    const { deviceGraphicsOptions } = await import('../js/Graphics.js');
    for (const iphone of [true, false]) assert.equal(deviceGraphicsOptions({ memoryLimited: true, iphone, mobile: true }).resolutionHysteresis, true, iphone ? 'iPhone' : 'iPad');
    assert.equal(deviceGraphicsOptions({ memoryLimited: false, mobile: true }).resolutionHysteresis, true, 'téléphone ou tablette Android');
    assert.equal(deviceGraphicsOptions({ memoryLimited: false, mobile: false }).resolutionHysteresis, false, 'ordinateur');
});

// Baisse du préréglage par la qualité automatique (FpsGovernor, js/sim/SettingsUi.js), lot 13a du 11/12/2026 : la
// résolution, déjà au plancher, y reste (setResolution('auto', { keep: true })) et ne remonte pas pendant 15 s, le temps
// de juger le nouveau préréglage au même rapport de pixels. Avant : remise au plafond, puis 5 crans de descente (environ
// 22 s de plus sous 42 i/s sur un appareil que le jeu venait de juger trop lent). Le choix du joueur (sans keep) remet
// toujours au plafond (tests/e2e/resolution-auto.spec.js)
test('baisse du préréglage par le jeu : rapport de pixels gardé, pas de remontée pendant 15 s', async () => {
    const b = await monitored(false);
    for (let i = 0; i < 40; i++) b.second(25);
    assert.equal(b.ratio(), 1, 'au plancher');
    const lowered = b.changes.length;
    b.g.setResolution('auto', { keep: true });
    assert.equal(b.ratio(), 1, 'pas de retour au plafond');
    assert.equal(b.changes.length, lowered);
    // Nouveau préréglage plus léger : 60 i/s tenues ; rien pendant 15 s, puis remontée normale
    for (let i = 0; i < 14; i++) b.second(60);
    assert.equal(b.changes.length, lowered, JSON.stringify(b.changes));
    for (let i = 0; i < 3; i++) b.second(60);
    assert.equal(b.changes.length, lowered + 1, JSON.stringify(b.changes));
    assert.ok(Math.abs(b.ratio() - 1.1) < 1e-9);
    // Réglage choisi par le joueur : retour au plafond tout de suite, comme avant
    b.g.setResolution('auto');
    assert.equal(b.ratio(), 1.5);
});

test('keep : rapport de pixels ramené au plafond s\'il le dépasse, résolution fixe quittée pour le plafond', async () => {
    const b = await monitored(false, { ratio: 1.5 });
    b.g._cssSize = { width: 1707, height: 1067 };   // (fenêtre agrandie : plafond du budget, 1,08)
    b.g.setResolution('auto', { keep: true });
    assert.ok(Math.abs(b.ratio() - b.g._autoMaxRatio()) < 1e-9 && b.ratio() < 1.5, String(b.ratio()));
    b.g.setResolution(0.75);
    b.g.setResolution('auto', { keep: true });
    assert.equal(b.ratio(), b.g._autoMaxRatio(), 'pas de rapport automatique à garder');
});

// Budget de pixels sur grand écran (lot 13a, 11/12/2026) : au-delà de 2,1 Mpx CSS, le plancher automatique descend à
// √(budget / surface), jamais sous 0,75 ; le plafond reste celui d'avant. Avant, plancher et plafond valaient 1 sur ces
// écrans (2560 × 1440 à 100 %, ultralarge, 4K à 150 %) : la résolution automatique ne pouvait rien, seul le préréglage
// tombait. Sous le budget (iPad, portables à 125-150 %, téléphones) : rien ne change
test('grand écran : plafond inchangé sur toutes les tailles d\'écran', async () => {
    const b = await monitored(false);
    const sizes = [[844, 390], [1280, 720], [1366, 768], [1366, 1024], [1440, 696], [1707, 960], [1920, 1080], [1920, 1200],
        [2560, 1080], [2560, 1440], [3440, 1440], [3840, 1600], [3840, 2160], [5120, 1440]];
    for (const maxPixelRatio of [0.8, 1, 1.25, 1.5, 2, 3]) {
        for (const pixelBudget of [undefined, 0.9e6]) {
            for (const [width, height] of sizes) {
                Object.assign(b.g, { maxPixelRatio, _cssSize: { width, height } });
                if (pixelBudget) b.g.pixelBudget = pixelBudget; else delete b.g.pixelBudget;
                const before = Math.max(Math.min(1, maxPixelRatio), Math.min(maxPixelRatio, Math.sqrt((pixelBudget ?? 2.1e6) / (width * height))));
                assert.equal(b.g._autoMaxRatio(), before, `${width} × ${height}, densité ${maxPixelRatio}, budget ${pixelBudget ?? 'ordinateur'}`);
                assert.ok(b.g._autoMinRatio() <= b.g._autoMaxRatio());
                if (width * height <= 2.1e6) assert.equal(b.g._autoMinRatio(), Math.min(1, maxPixelRatio), `${width} × ${height} : plancher d'avant`);
            }
        }
    }
});

test('grand écran : plancher abaissé au-delà de 2,1 Mpx CSS seulement', async () => {
    const floor = async (width, height, maxPixelRatio, pixelBudget) => (await monitored(false, { width, height, maxPixelRatio, pixelBudget })).g._autoMinRatio();
    assert.ok(Math.abs(await floor(2560, 1440, 1) - Math.sqrt(2.1e6 / (2560 * 1440))) < 1e-12);   // ~0,755
    assert.ok(Math.abs(await floor(2560, 1440, 1.5) - 0.7548) < 1e-3);                          // (4K à 150 %)
    assert.equal(await floor(3440, 1440, 1), 0.75);       // ultralarge : √(2,1 / 4,95) = 0,65, borné à 0,75
    assert.equal(await floor(3840, 2160, 1), 0.75);
    assert.equal(await floor(1366, 1024, 2), 1);          // iPad : sous le budget
    assert.equal(await floor(1920, 1080, 1), 1);
    assert.equal(await floor(1440, 696, 1.5), 1);         // (fenêtre des tests e2e)
    assert.equal(await floor(844, 390, 3, 0.9e6), 1);     // téléphone
});

test('grand écran 2560 × 1440 à 100 % : appareil lent jusqu\'au nouveau plancher, bon ordinateur au plafond', async () => {
    const good = await monitored(false, { width: 2560, height: 1440, maxPixelRatio: 1 });
    for (let i = 0; i < 120; i++) good.second(60);
    assert.deepEqual(good.changes, []);
    assert.equal(good.ratio(), 1);
    const slow = await monitored(false, { width: 2560, height: 1440, maxPixelRatio: 1 });
    let atFloor = null;
    slow.g.onSecond = (fps, floor) => { atFloor = floor; };
    for (let i = 0; i < 5; i++) slow.second(25);
    assert.equal(atFloor, false, 'résolution encore réglable : le préréglage attend');
    for (let i = 0; i < 30; i++) slow.second(25);
    assert.deepEqual(slow.changes.map((c) => c.ratio), [0.9, 0.8, 0.75]);
    assert.ok(Math.abs(slow.ratio() - slow.g._autoMinRatio()) < 1e-9);
    assert.equal(atFloor, true, 'au plancher : le préréglage peut baisser');
});

test('grand écran : fenêtre rapetissée sous le budget, rapport de pixels ramené au plancher d\'avant', async () => {
    const b = await monitored(false, { width: 2560, height: 1440, maxPixelRatio: 1, ratio: 0.8 });
    b.g.composer.setSize = () => {};
    b.g.setSize(1920, 1080);
    assert.equal(b.ratio(), 1);
    // Rapetissée en restant au-delà du budget : rapport gardé
    const c = await monitored(false, { width: 3440, height: 1440, maxPixelRatio: 1, ratio: 0.8 });
    c.g.composer.setSize = () => {};
    c.g.setSize(2560, 1440);
    assert.equal(c.ratio(), 0.8);
});
