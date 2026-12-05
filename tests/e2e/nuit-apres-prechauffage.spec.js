// Variantes de nuit précompilées (WorldLoading.js, keepCurrentPrograms) pour une matière encore jamais dessinée : objet
// caché présent dans la scène quand la file de nuit est faite, arrivé hors de la surveillance des nouveaux objets
// (checkNewShaders : objet passager, ou arrivé après la fin de la fenêtre de surveillance). Relecture du 05/12/2026 :
// son état de rendu était vidé sauf `programs`, où se trouvait le programme de nuit ; de nuit, le premier dessin de
// l'objet trouvait ce programme sans les uniformes de la matière et three.js 0.174 (getProgram) levait « Cannot set
// properties of undefined (setting 'clippingPlanes') » à chaque image
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitStarted, waitSimSeconds } from './sim-time.js';

test('objet caché pendant la précompilation de nuit, montré de nuit : dessiné sans erreur', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text()}`); });
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    const sim = (expression, arg) => page.evaluate(expression, arg);
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');

    // Étiquette cachée, matière neuve jamais dessinée, ajoutée avant le choix d'un autre appareil (file de nuit du hangar)
    await sim(async () => {
        const THREE = await import('three');
        const material = new THREE.SpriteMaterial({ color: 0xff00ff, depthTest: false });
        const sprite = new THREE.Sprite(material);
        sprite.name = 'essai-etiquette';
        sprite.visible = false;
        sprite.userData.transient = true;   // (hors de la surveillance des nouveaux objets, checkNewShaders : jamais compilé avant la file de nuit)
        sprite.scale.setScalar(4);
        window.esmeDebug.scene.add(sprite);
        window.__essaiEtiquette = sprite;
    });
    await page.click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    const compiled = await sim(() => {
        const properties = window.esmeDebug.renderer.properties.get(window.__essaiEtiquette.material);
        return { lights: window.esmeDebug.nightLights(), programs: properties.programs?.size ?? 0 };
    });
    expect(compiled.lights.compiled, 'file de nuit du F-15 faite au hangar').toContain('f15');
    expect(compiled.programs, 'variante de nuit de l\'étiquette précompilée').toBeGreaterThan(0);

    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await sim(() => window.__sim.setWeather('nuit'));
    await waitSimSeconds(page, 1);
    // Étiquette montrée devant la caméra, de nuit
    await sim(() => {
        const { camera } = window.esmeDebug;
        const sprite = window.__essaiEtiquette;
        camera.getWorldDirection(sprite.position).multiplyScalar(30).add(camera.getWorldPosition(camera.position.clone()));
        sprite.visible = true;
    });
    await waitSimSeconds(page, 2);
    const state = await sim(() => {
        const properties = window.esmeDebug.renderer.properties.get(window.__essaiEtiquette.material);
        return { drawn: !!properties.currentProgram, loopErrors: window.__sim.errors.map((e) => `${e.partie} : ${e.message}`) };
    });
    expect(state.loopErrors, 'boucle d\'images sans erreur').toEqual([]);
    expect(state.drawn, 'étiquette dessinée').toBe(true);
    expect(errors).toEqual([]);
});
