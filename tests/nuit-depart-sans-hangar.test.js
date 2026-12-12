// Variantes de nuit de l'appareil avant un départ en vol qui ne passe pas par le hangar (leçons, Initiation) : relecture du
// 12/12/2026 du chantier du hangar (docs/hangar-enquete.md). Au hangar, les variantes de nuit de l'appareil choisi se font
// en tâche de fond (nightLightsInBackground) ; quitter le hangar avant la fin l'abandonne et démarque l'appareil. Le
// bouton Partir attend la tâche, mais une leçon lancée ensuite du menu (ou en vol) entrait en partie tout de suite
// (enterGame, chemin rapide) : variantes compilées en vol à +3 s (precompileNightLights, cause A bis de
// docs/images-premier-vol.md). Ici : js/sim/WorldLoading.js réel, renderer et scène simulés, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installWorldLoading } from '../js/sim/WorldLoading.js';
import { GameState } from '../js/GameState.js';

// Objet « n'importe quoi » : toute lecture ou tout appel le rend (parties du simulateur sans effet sur ce qu'on vérifie :
// dessin, caméra, décor...). Pas de then (sinon un await le prendrait pour une promesse) ni d'itération
function anything() {
    const proxy = new Proxy(() => {}, {
        get: (_target, key) => (key === 'then' ? undefined : key === Symbol.iterator ? function* () {} : key === Symbol.toPrimitive ? () => 0 : proxy),
        set: () => true,
        apply: () => proxy,
    });
    return proxy;
}

function stubElement() {
    const cache = new Map();
    const element = () => ({ addEventListener() {}, append() {}, classList: { add() {}, remove() {} }, hidden: true, textContent: '', value: 0 });
    return { ...element(), querySelector: (selector) => cache.get(selector) ?? cache.set(selector, element()).get(selector) };
}

// (LoadingScreen : écran et minuterie de rafraîchissement ; minuteries longues, rafraîchissement et délai de 20 s de
// compileScene, sans effet sur la fin du test)
globalThis.document = { getElementById: () => stubElement(), createElement: () => stubElement() };
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
const { setInterval: setIntervalBefore, setTimeout: setTimeoutBefore } = globalThis;
globalThis.setInterval = (fn, ms) => setIntervalBefore(fn, ms).unref();
globalThis.setTimeout = (fn, ms, ...args) => {
    const timer = setTimeoutBefore(fn, ms, ...args);
    return ms >= 1000 ? timer.unref() : timer;
};

// prepare : appareil du départ préparé à la première entrée par le vrai prepareAircraft (extérieur et cabine, variantes de
// nuit comprises : comme prepareCurrentAircraft de simulator.js) ; sinon rien
function setup({ prepare = false } = {}) {
    const scene = new THREE.Scene();
    const aircraft = new THREE.Group();
    scene.add(aircraft);
    // (comme simulator.js : phares sur la carrosserie de l'appareil, airframe, elle-même dans l'avion)
    const airframe = new THREE.Group();
    const landingLight = new THREE.SpotLight(), taxiLight = new THREE.SpotLight();
    landingLight.visible = taxiLight.visible = false;
    const cockpit = new THREE.Group();
    airframe.add(landingLight, taxiLight);
    aircraft.add(airframe, cockpit);
    for (let i = 0; i < 4; i++) airframe.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const body = airframe.children.find((child) => child.isMesh);
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    aircraft.visible = false;   // (menu principal : avion caché, voir openMainMenu)

    // Renderer : chaque compile relevée (feux de l'appareil comptés seulement s'ils sont visibles avec tous leurs parents,
    // comme WebGLRenderer.compile, qui les prend par traverseVisible)
    const shown = (object) => { for (let o = object; o; o = o.parent) if (!o.visible) return false; return true; };
    const compiles = [], draws = [];
    const properties = new WeakMap();
    const renderer = {
        info: { programs: [] },
        getRenderTarget: () => null,
        setRenderTarget() {},
        properties: { get: (key) => properties.get(key) ?? properties.set(key, {}).get(key) },
        compile(_object, _camera, target) {
            compiles.push({ type: S.aircraftType, lightsCounted: shown(landingLight) && shown(taxiLight), scene: target, screen: S.game.screen, frozen: S.game.choosingSpawn });
            renderer.info.programs.push({ isReady: () => true });
        },
        compileAsync: () => Promise.resolve(),
        // (premier dessin hors de l'écran, drawOnce : appareil dessiné si visible avec tous ses parents)
        render() { draws.push({ aircraftDrawn: shown(body) }); },
    };
    const base = {
        scene, aircraft, renderer, landingLight, taxiLight,
        camera: new THREE.PerspectiveCamera(),
        aircraftLights: { castLights: [], update() {} },
        cockpit: { cabinLight: null, group: cockpit, update() {} },
        weather: { night: 0 },
        shaderWarmup: false,   // (sinon precompileNightLights, en vol, ne ferait jamais rien)
        aircraftType: 'c172',
        game: new GameState(),
        airport: { list: [], update() {}, updateHangars() {} },
        prepareAircraft: prepare ? () => wl.prepareAircraft([airframe, cockpit], 8000) : async () => {},
    };
    const S = new Proxy(base, {
        get: (target, key) => (key in target ? target[key] : anything()),
        set: (target, key, value) => { target[key] = value; return true; },
    });
    S.game.menu();
    const wl = installWorldLoading(S);
    return { S, wl, compiles, draws };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

// Appareil choisi au hangar, puis hangar quitté (retour au choix de l'aérodrome, puis menu) avant la fin de la tâche de
// fond : appareil démarqué. waitJob : la tâche a vu l'abandon (sinon : leçon lancée tout de suite après)
async function abandonInHangar(S, wl, { waitJob }) {
    S.game.hangar();
    S.aircraft.visible = true;
    const job = wl.nightLightsInBackground();
    S.game.leaveHangar();
    S.game.menu();
    S.aircraft.visible = false;
    if (waitJob) {
        await job;
        assert.ok(!wl.nightLightsState().compiled.includes('c172'), 'tâche du hangar abandonnée : Cessna démarqué');
    }
}

for (const waitJob of [true, false]) {
    test(`leçon lancée du menu après un hangar quitté avant la fin des variantes de nuit (${waitJob ? 'tâche close' : 'tâche pas encore close'}) : variantes faites avant le vol, feux de l'appareil comptés`, async () => {
        const { S, wl, compiles } = setup();
        await wl.enterGame(() => {});   // (première entrée : préchauffage du monde, vol libre)
        await abandonInHangar(S, wl, { waitJob });
        compiles.length = 0;
        let atStart = null;
        await wl.enterGame(() => {
            atStart = { ...wl.nightLightsState(), visible: S.aircraft.visible, screen: S.game.screen };
        }, { flight: true });
        await settle();
        assert.ok(atStart, 'leçon lancée');
        assert.ok(atStart.compiled.includes('c172'), `variantes de nuit du Cessna faites au départ de la leçon (${JSON.stringify(atStart)})`);
        assert.equal(atStart.running, false);
        assert.equal(atStart.pending, 0);
        assert.ok(compiles.length > 0, 'variantes compilées avant la leçon');
        assert.ok(compiles.every((c) => c.lightsCounted), "feux de l'appareil visibles à chaque compilation");
        assert.equal(atStart.visible, false, "visibilité de l'avion remise comme avant (menu : caché)");
        assert.equal(atStart.screen, 'menu', 'état du jeu remis comme avant');
        // En vol : rien à compiler pour cet appareil (precompileNightLights, phase « vol », 3 s après)
        compiles.length = 0;
        wl.precompileNightLights(0);
        wl.precompileNightLights(10000);
        assert.equal(compiles.length, 0, 'rien de compilé en vol');
    });
}

test('leçon lancée en vol (autre appareil) : variantes de nuit du Cessna faites physique arrêtée, état du vol remis', async () => {
    const { S, wl, compiles } = setup();
    S.aircraftType = 'f15';
    await wl.enterGame(() => {});
    S.game.closeMenu();   // (départ choisi : en vol)
    S.game.fly();
    S.aircraft.visible = true;
    S.aircraftType = 'c172';   // (Lessons.js : setAircraftType('c172') avant enterGame)
    let screen = null;
    await wl.enterGame(() => { screen = S.game.screen; }, { flight: true });
    assert.ok(compiles.some((c) => c.type === 'c172'), 'variantes du Cessna compilées');
    assert.ok(compiles.every((c) => c.frozen), `physique arrêtée pendant la compilation (choix du départ) : ${JSON.stringify(compiles.map((c) => [c.type, c.screen]))}`);
    assert.equal(screen, 'vol', 'état du vol remis avant la leçon');
    assert.ok(wl.nightLightsState().compiled.includes('c172'));
});

test('départ en vol, variantes déjà faites : leçon lancée tout de suite, sans écran de chargement', async () => {
    const { S, wl, compiles } = setup();
    await wl.enterGame(() => {});
    S.aircraft.visible = true;
    await wl.precompileNightLightsNow();
    S.aircraft.visible = false;
    assert.ok(wl.nightLightsState().compiled.includes('c172'));
    compiles.length = 0;
    let started = false;
    const entering = wl.enterGame(() => { started = true; }, { flight: true });
    assert.equal(started, true, 'lancée sans attendre');
    await entering;
    assert.equal(compiles.length, 0);
});

test('vol libre (vers le choix de l\'aérodrome puis le hangar) : pas de variantes de nuit à l\'entrée (faites au hangar)', async () => {
    const { S, wl, compiles } = setup();
    await wl.enterGame(() => {});
    await abandonInHangar(S, wl, { waitJob: true });
    compiles.length = 0;
    let started = false;
    const entering = wl.enterGame(() => { started = true; });
    assert.equal(started, true, 'lancée sans attendre');
    await entering;
    assert.equal(compiles.length, 0);
});

// Écran de chargement, première entrée en partie (relecture du 12/12/2026, docs/hangar-enquete.md, « Reste ») : l'avion
// y est caché (openMainMenu ; warmUpWorld remet la visibilité d'avant). prepareAircraft compilait les variantes de nuit
// de l'appareil du départ sans ses feux (WebGLRenderer.compile ne prend que les lumières visibles : variantes du jour) et
// le marquait fait : ses vraies variantes n'étaient jamais compilées (ni au hangar, ni avant une leçon, ni en vol), image
// figée possible à la première nuit de la partie. Et son premier dessin (drawOnce) ne le dessinait pas
const markedWithoutLights = (S, wl, compiles) => wl.nightLightsState().compiled.includes(S.aircraftType)
    && !compiles.some((c) => c.type === S.aircraftType && c.lightsCounted);

test('écran de chargement, appareil du départ caché : jamais marqué fait sans que ses feux aient compté ; dessiné une fois', async () => {
    const { S, wl, compiles, draws } = setup({ prepare: true });
    await wl.enterGame(() => {});   // (Vol libre : préchauffage, appareil du départ préparé, puis choix de l'aérodrome)
    assert.equal(S.aircraft.visible, false, 'avion toujours caché après le chargement (menu)');
    assert.ok(compiles.every((c) => c.lightsCounted), `aucune variante de nuit compilée feux de l'appareil cachés : ${JSON.stringify(compiles.map((c) => [c.type, c.lightsCounted]))}`);
    assert.ok(!markedWithoutLights(S, wl, compiles), "Cessna marqué fait sans qu'aucune compilation ait compté ses feux");
    assert.ok(draws.some((d) => d.aircraftDrawn), "premier dessin de l'appareil fait sous l'écran de chargement (drawOnce)");
    // Hangar ensuite (appareil montré) : variantes faites en tâche de fond, feux comptés
    compiles.length = 0;
    S.game.hangar();
    S.aircraft.visible = true;
    await wl.nightLightsInBackground();
    assert.ok(wl.nightLightsState().compiled.includes('c172'), 'Cessna fait au hangar');
    assert.ok(compiles.length > 0 && compiles.every((c) => c.lightsCounted), "variantes compilées au hangar, feux de l'appareil comptés");
});

test('leçon lancée du menu dès la première entrée : variantes de nuit faites appareil montré, avant le vol', async () => {
    const { S, wl, compiles } = setup({ prepare: true });
    let atStart = null;
    await wl.enterGame(() => { atStart = { ...wl.nightLightsState(), visible: S.aircraft.visible }; }, { flight: true });
    await settle();
    assert.ok(atStart?.compiled.includes('c172'), `Cessna fait au départ de la leçon (${JSON.stringify(atStart)})`);
    assert.ok(compiles.some((c) => c.lightsCounted), "variantes de nuit compilées feux de l'appareil comptés");
    assert.ok(compiles.every((c) => c.lightsCounted), "aucune compilation feux de l'appareil cachés");
    assert.equal(atStart.visible, false, "visibilité de l'avion remise comme avant (menu : caché)");
    compiles.length = 0;
    wl.precompileNightLights(0);
    wl.precompileNightLights(10000);
    assert.equal(compiles.length, 0, 'rien de compilé en vol');
});

test('en vol, avion caché (precompileNightLights) : rien compilé, rien marqué ; repris quand il est montré', async () => {
    const { S, wl, compiles } = setup();
    await wl.enterGame(() => {});
    S.game.closeMenu();
    S.game.fly();
    S.aircraft.visible = false;
    wl.precompileNightLights(0);
    wl.precompileNightLights(10000);
    assert.equal(compiles.length, 0, 'rien de compilé avion caché');
    assert.ok(!wl.nightLightsState().compiled.includes('c172'));
    S.aircraft.visible = true;
    wl.precompileNightLights(20000);   // (3 s après les premières images : voir precompileNightLights)
    for (let i = 0; i < 20; i++) wl.precompileNightLights(30000 + i);
    assert.ok(wl.nightLightsState().compiled.includes('c172'));
    assert.equal(wl.nightLightsState().pending, 0);
    assert.ok(compiles.length > 0 && compiles.every((c) => c.lightsCounted), 'compilé avion montré, feux comptés');
});

test('file de nuit commencée en vol puis interrompue (menu) : finie avant la leçon, rien laissé pour le vol', async () => {
    const { S, wl, compiles } = setup();
    await wl.enterGame(() => {});
    S.game.closeMenu();
    S.game.fly();
    S.aircraft.visible = true;
    wl.precompileNightLights(0);
    wl.precompileNightLights(10000);   // (file construite, un pas fait)
    assert.ok(wl.nightLightsState().pending > 0, 'file commencée, pas finie');
    S.game.menu();
    S.aircraft.visible = false;
    let started = false;
    await wl.enterGame(() => { started = true; }, { flight: true });
    assert.equal(started, true);
    assert.equal(wl.nightLightsState().pending, 0, 'file finie avant le vol');
    S.game.closeMenu();
    S.game.fly();
    S.aircraft.visible = true;
    const before = compiles.length;
    for (let i = 0; i < 10; i++) wl.precompileNightLights(20000 + i);
    assert.equal(compiles.length, before, 'rien compilé en vol');
});
