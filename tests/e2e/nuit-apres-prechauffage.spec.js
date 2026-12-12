// Variantes de nuit précompilées (WorldLoading.js, keepCurrentPrograms) pour une matière encore jamais dessinée : objet
// caché présent dans la scène quand la file de nuit est faite, arrivé hors de la surveillance des nouveaux objets
// (checkNewShaders : objet passager, ou arrivé après la fin de la fenêtre de surveillance). Relecture du 05/12/2026 :
// son état de rendu était vidé sauf `programs`, où se trouvait le programme de nuit ; de nuit, le premier dessin de
// l'objet trouvait ce programme sans les uniformes de la matière et three.js 0.174 (getProgram) levait « Cannot set
// properties of undefined (setting 'clippingPlanes') » à chaque image
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitStarted, waitSimSeconds } from './sim-time.js';

// Précompilation de nuit dans la scène dérivée (son propre état de rendu three.js) : getProgram relie les uniformes des
// lumières de chaque matière (directionalLights, ombres…) aux tableaux de l'état de rendu de la compilation, en place dans
// l'objet uniforms. Sans les remettre (keepCurrentPrograms), les matières déjà dessinées gardaient de jour les lumières
// et les ombres figées de la compilation de nuit : sol et avion assombris (nuages-rendu.spec.js, dessus.png : 16 % de
// pixels différents, 05/12/2026). Après la file de nuit, chaque matière éclairée de la scène dessinée en vol doit lire les
// lumières de l'état de rendu du jeu, celles d'une matière neuve dessinée dans la même scène
test('après la précompilation de nuit, les matières dessinées de jour lisent les lumières du jeu', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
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
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    await page.waitForFunction(() => {
        const night = window.esmeDebug.nightLights();
        return night.compiled.includes(window.__sim.aircraftType) && night.pending === 0;
    }, null, { timeout: LOADING, polling: 250 });
    // Matière éclairée neuve, dessinée après la file de nuit : témoin de l'état de rendu du jeu
    await sim(async () => {
        const THREE = await import('three');
        const { camera, scene } = window.esmeDebug;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: 0x808080 }));
        mesh.userData.transient = true;
        camera.getWorldDirection(mesh.position).multiplyScalar(40).add(camera.getWorldPosition(new THREE.Vector3()));
        scene.add(mesh);
        window.__temoin = mesh;
    });
    await waitSimSeconds(page, 2);
    const state = await sim(() => {
        const { renderer, scene } = window.esmeDebug;
        const reference = renderer.properties.get(window.__temoin.material).uniforms?.directionalLights?.value;
        const stale = [];
        let checked = 0;
        scene.traverseVisible((object) => {
            if (!object.isMesh || !object.layers.isEnabled(0) || object === window.__temoin) return;
            for (const material of [object.material].flat()) {
                const properties = renderer.properties.get(material);
                if (!properties.currentProgram || !properties.needsLights || !properties.uniforms?.directionalLights) continue;
                checked++;
                if (properties.uniforms.directionalLights.value !== reference) stale.push(`${object.name || object.type} (${material.name || material.type})`);
            }
        });
        return { hasReference: Array.isArray(reference), checked, stale: [...new Set(stale)].slice(0, 20), staleCount: stale.length };
    });
    expect(state.hasReference, 'témoin dessiné').toBe(true);
    expect(state.checked, 'matières éclairées relevées').toBeGreaterThan(20);
    expect(state.stale, `matières aux lumières de la compilation de nuit (${state.staleCount} sur ${state.checked})`).toEqual([]);
    expect(errors).toEqual([]);
});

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
    // (variantes de nuit faites en tâche de fond après la remise des boutons depuis le 12/12/2026 : attendues ici)
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled')
        && !window.esmeDebug.nightLights().running, null, { timeout: LOADING, polling: 250 });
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
