// Résolution automatique quand la qualité automatique (FpsGovernor) baisse le préréglage en vol (enquête 2 du 11/12/2026,
// rapport iPad v725, carte Mer, F-15 sur le pont : Moyen automatique, résolution au plancher, puis « Bas »).
// Banc : vraie fenêtre des réglages (js/sim/SettingsUi.js : applySettings, branchement du FpsGovernor sur
// Graphics.onSecond), vrais Settings, vraies méthodes de résolution de Graphics (adaptResolution, setResolution,
// holdResolution, setPixelRatio), vrai AnomalyMonitor branché comme dans js/sim/Diagnostic.js (chaque changement de
// résolution et de préréglage compté). Horloge et images simulées, seconde par seconde ; le reste du jeu (S) est muet.
// Écran de l'iPad du rapport : 1180 × 788 points, rapport de pixels de 1,5 au plus (5 crans de 0,1 jusqu'au plancher de 1),
// hystérésis de l'iPad (baisse après 3 s, remontée après 10 s, 5 s au moins entre deux changements).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const realNow = performance.now;
afterEach(() => { performance.now = realNow; delete globalThis.document; });

// Objet qui accepte tout (lecture, appel, écriture) : parties du jeu sans effet sur la résolution
const mute = new Proxy(function () {}, {
    get: (target, key) => (key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : mute),
    apply: () => mute,
    set: () => true,
});

// fpsOf({ ratio, preset }) : i/s de l'appareil simulé pour la résolution et le préréglage du moment (plafonnés par la
// limite d'images du préréglage, comme drawFrame) ; preset : préréglage de départ, choisi par le jeu
async function bench({ preset, fpsOf }) {
    let clock = 0, ratio = 1.5;
    performance.now = () => clock;
    const element = { addEventListener() {}, showModal() {}, close() {} };
    globalThis.document = { hidden: false, getElementById: () => element, createElement: () => ({ getContext: () => ({}) }) };
    const { Graphics, RESOLUTION_RULES } = await import('../js/Graphics.js');
    const { Settings } = await import('../js/Settings.js');
    const { installSettingsUi } = await import('../js/sim/SettingsUi.js');
    const { AnomalyMonitor } = await import('../js/AnomalyMonitor.js');

    const changes = [], found = [];
    const monitor = new AnomalyMonitor({ now: () => clock, onAnomaly: (e) => found.push(e) });
    const g = Object.create(Graphics.prototype);
    Object.assign(g, {
        _quality: { frames: 0, start: 0, goodSeconds: 0, badSeconds: 0, holdUntil: 0, raisedAt: -Infinity, noRaiseUntil: 0, changedAt: -Infinity },
        resolutionRules: RESOLUTION_RULES.hysteresis,
        autoResolution: true, targetFps: 60, maxPixelRatio: 1.5, _cssSize: { width: 1180, height: 788 },
        renderer: { getPixelRatio: () => ratio, setPixelRatio: (r) => { ratio = r; } },
        composer: { setPixelRatio() {}, renderTarget1: { width: 1, height: 1 } },
        _depthTexture: { image: { width: 1, height: 1 } },
        onPixelRatio: (next) => {
            changes.push({ t: +(clock / 1000).toFixed(1), ratio: +next.toFixed(2) });
            monitor.churn('resolution');
        },
    });
    // (effets du rendu : sans rôle dans la résolution automatique)
    for (const name of ['setAntialias', 'setTemporalAA', 'setShadows', 'setBloom', 'setAtmosphereLevel', 'setLightingLevel', 'setCloudLevel', '_updateCloudResolution']) g[name] = () => {};

    const settings = new Settings({ defaultPreset: preset });
    settings.persist = false;
    settings.buildForm = () => {};
    const presets = [];
    let lastPreset = settings.preset;
    settings.addEventListener('change', () => {
        if (settings.preset === lastPreset) return;
        presets.push({ t: +(clock / 1000).toFixed(1), preset: settings.preset });
        lastPreset = settings.preset;
        monitor.churn('preset');
    });
    const game = { inMenu: false, inHangar: false, choosingSpawn: false };
    const S = new Proxy({ graphics: g, settings, game, TEST_MODE: false, replay: null, showViewLabel() {}, watchNewShaders() {} }, {
        get: (target, key) => (key in target ? target[key] : mute),
        set: (target, key, value) => { target[key] = value; return true; },
    });
    installSettingsUi(S);

    // Une seconde de vol : images au rythme de l'appareil, plafonné par la limite d'images du préréglage (drawFrame :
    // adaptResolution(drawing, limit) à chaque image dessinée)
    const second = () => {
        const cap = settings.values.fps;
        const fps = Math.round(Math.min(fpsOf({ ratio, preset: settings.preset }), cap > 0 ? cap : Infinity));
        for (let i = 0; i < fps; i++) {
            clock += 1000 / fps;
            g.adaptResolution(true, cap);
        }
    };
    return { second, changes, presets, found, settings, ratio: () => ratio, clock: () => clock / 1000 };
}

// Secondes de vol jusqu'à la baisse du préréglage par la qualité automatique (60 s au plus)
function untilDrop(b) {
    for (let i = 0; i < 60 && !b.presets.length; i++) b.second();
}

// Changements (résolution et préréglage) dans les 30 s qui suivent l'instant t
const within30 = (b, t) => [...b.changes, ...b.presets].filter((c) => c.t >= t && c.t < t + 30).length;

// Appareil trop lent pour « Haut » à toute résolution (35 i/s), qui tient « Moyen » jusqu'à 1,2 (58 i/s) mais pas au-delà
// (38 i/s) : la qualité automatique passe de Haut à Moyen une fois la résolution au plancher. Avant le 11/12/2026, la
// résolution repartait alors du plafond (1,5, js/sim/SettingsUi.js : setResolution à chaque changement de qualité) et
// redescendait de 3 crans sous 42 i/s : préréglage, remise au plafond et 3 baisses, 5 changements en 30 s, une seconde
// « resolution-rafale » ; images sous 42 i/s pendant cette nouvelle descente
const hautTropLent = ({ ratio, preset }) => (preset === 'haut' ? 35 : ratio <= 1.21 ? 58 : 38);

test('qualité automatique : Haut -> Moyen au plancher, la résolution reste au plancher puis remonte tant que Moyen la tient', async () => {
    const b = await bench({ preset: 'haut', fpsOf: hautTropLent });
    untilDrop(b);
    // (descente jusqu'au plancher, une rafale relevée : appareil vraiment trop lent pour Haut, alerte voulue)
    assert.deepEqual(b.presets.map((p) => p.preset), ['moyen'], 'Haut -> Moyen une fois au plancher');
    assert.equal(b.ratio(), 1, `résolution juste après la baisse du préréglage : ${JSON.stringify(b.changes)}`);
    const dropAt = b.presets[0].t;
    const ratioAtDrop = b.changes.filter((c) => c.t <= dropAt).at(-1)?.ratio;
    assert.equal(ratioAtDrop, 1, `résolution à la baisse du préréglage : ${JSON.stringify(b.changes)}`);
    for (let i = 0; i < 90; i++) b.second();
    const after = b.changes.filter((c) => c.t >= dropAt);
    // Pas de remise au plafond : la résolution part du plancher et remonte d'un cran à la fois
    assert.ok(after.every((c, i) => Math.abs(c.ratio - (i ? after[i - 1].ratio : 1)) < 0.11), `crans d'au plus 0,1 après la baisse : ${JSON.stringify(after)}`);
    assert.ok(Math.max(...after.map((c) => c.ratio)) <= 1.31, `jamais au plafond (Moyen tenu jusqu'à 1,2 seulement) : ${JSON.stringify(after)}`);
    assert.ok(within30(b, dropAt) <= 4, `changements dans les 30 s après la baisse : ${JSON.stringify({ after, presets: b.presets })}`);
    assert.deepEqual(b.found.map((e) => e.type), ['resolution-rafale'], 'une seule rafale : la descente de l\'appareil trop lent pour Haut');
});

// Rapport iPad v725 (session fiy74m357ctp) : Moyen automatique, i/s sous 42 à toute résolution (descente de 5 crans en
// 24 s depuis la fin de l'écran de chargement, rafale à 41,4 s de l'ouverture de la page), puis « Bas » (30 i/s au plus,
// 30 visés). Les 35 i/s mesurés au plancher en Moyen tiennent déjà les 30 visés en Bas : la résolution repart du plafond
// d'un coup, comme avant le 11/12/2026 (un seul changement, image nette tout de suite, pas de remontée cran par cran)
const ipadV725 = ({ preset }) => (preset === 'moyen' ? 35 : 45);

test('qualité automatique, iPad du rapport v725 : Moyen -> Bas, i/s qui tiennent la cible de Bas : plafond d\'un coup, une seule rafale', async () => {
    const b = await bench({ preset: 'moyen', fpsOf: ipadV725 });
    untilDrop(b);
    assert.deepEqual(b.presets.map((p) => p.preset), ['bas']);
    const dropAt = b.presets[0].t;
    assert.equal(b.ratio(), 1.5, `plafond dès la baisse du préréglage : ${JSON.stringify(b.changes)}`);
    for (let i = 0; i < 90; i++) b.second();
    const after = b.changes.filter((c) => c.t >= dropAt);
    assert.deepEqual(after.map((c) => c.ratio), [1.5], `un seul changement après la baisse : ${JSON.stringify(after)}`);
    assert.deepEqual(b.found.map((e) => e.type), ['resolution-rafale'], 'la rafale de la descente seulement');
});

// Appareil qui ne tient pas la cible de Bas au plancher de Moyen (25 i/s mesurés, 30 visés en Bas, critère de remontée :
// 27) : résolution gardée au plancher à la baisse du préréglage, puis remontée tant que Bas le permet (30 i/s jusqu'à 1,2)
const tresLent = ({ ratio, preset }) => (preset === 'moyen' ? 25 : ratio <= 1.21 ? 30 : 22);

test('qualité automatique : Moyen -> Bas, i/s sous la cible de Bas : résolution gardée au plancher, remontée cran par cran', async () => {
    const b = await bench({ preset: 'moyen', fpsOf: tresLent });
    untilDrop(b);
    assert.deepEqual(b.presets.map((p) => p.preset), ['bas']);
    const dropAt = b.presets[0].t;
    assert.equal(b.ratio(), 1, `résolution juste après la baisse du préréglage : ${JSON.stringify(b.changes)}`);
    for (let i = 0; i < 90; i++) b.second();
    const after = b.changes.filter((c) => c.t >= dropAt);
    assert.ok(after.length >= 2 && after.every((c, i) => Math.abs(c.ratio - (i ? after[i - 1].ratio : 1)) < 0.11), `crans d'au plus 0,1 : ${JSON.stringify(after)}`);
    assert.ok(within30(b, dropAt) <= 4, JSON.stringify({ after, presets: b.presets }));
    assert.deepEqual(b.found.map((e) => e.type), ['resolution-rafale'], 'la rafale de la descente seulement');
});

// Réglage de qualité changé par le joueur (préréglage choisi) : la résolution repart de son plafond, comme avant
test('préréglage choisi par le joueur : la résolution repart du plafond, comme avant', async () => {
    const b = await bench({ preset: 'haut', fpsOf: () => 30 });
    for (let i = 0; i < 30; i++) b.second();
    assert.equal(b.ratio(), 1);
    b.settings.applyPreset('moyen', { auto: false });
    assert.equal(b.ratio(), 1.5, 'choix du joueur : plafond');
});
