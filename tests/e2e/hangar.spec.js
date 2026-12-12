// Changement d'appareil au hangar (12/12/2026, rapport de Milan : « chargement des avions dans le hangar très lent et il
// rentre parfois dans le sol » ; docs/hangar-enquete.md). Avant : setAircraftType montrait le nouvel appareil à la hauteur
// de l'ancien pendant toute sa préparation (F-15 enfoncé de 1,23 m pendant 3 s au premier choix, R44 de 0,83 m, Cessna
// 1,18 m en l'air en venant du F-15 ; relevé tools/mesure-hangar.mjs du 12/12/2026), et la roulette de nez du Cessna était
// 4,9 cm sous le sol en permanence. Ici, à CHAQUE image dessinée pendant et après chaque changement : point le plus bas de
// l'appareil montré sur le sol du hangar à 1 cm près, un seul appareil montré ; appareil posé : sommet le plus bas exact,
// même tolérance (roulette du Cessna comprise). Puis : variantes de nuit faites en tâche de fond après la remise des
// boutons, et attendues par le départ (bouton Partir : rien de ce travail en vol, cause A bis de docs/images-premier-vol.md)
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

const TOLERANCE = 0.01;   // m

async function openHangar(page, errors) {
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`console : ${message.text()}`); });
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.waitForFunction(() => !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
}

// Sonde dans la page : à chaque dessin (graphics.render enrobé), point le plus bas des maillages visibles de l'appareil
// montré (boîtes des géométries dans le repère du monde : exact pour un appareil à plat, tourné en cap seulement, roues
// immobiles au hangar). Extérieurs des trois appareils : les trois enfants de l'avion qui suivent le cockpit du F-15
// (airframe, jetFrame, heliFrame, dans cet ordre, simulator.js ; même repérage que tools/mesure-hangar.mjs)
function installProbe() {
    const TYPES = ['c172', 'f15', 'r44'];
    const d = window.esmeDebug, ac = d.controls.object;
    const index = ac.children.indexOf(d.jetCockpit.group);
    const frames = ac.children.slice(index + 1, index + 4);
    if (index < 0 || frames.length !== 3 || !frames.every((f) => f.children.filter((x) => x.isSpotLight).length >= 2)) throw new Error('extérieurs des appareils introuvables');
    const spot = d.airport.hangars[0].spot;
    const floor = d.controls.groundHeight(spot.x, spot.z) + 0.05;   // (sol du hangar : 5 cm au-dessus du terrain, js/Airport.js)
    // (boîte d'une pièce tournée hors du cap, hélice arrêtée en biais par exemple : plus basse que la pièce, de 6 cm pour
    // le cône de l'hélice du Cessna, relevé du 12/12/2026 ; une boîte sous la tolérance est revue sommet par sommet)
    const exactLowest = (o) => {
        const p = o.geometry.attributes.position, e = o.matrixWorld.elements;
        let min = Infinity;
        for (let k = 0; k < p.count; k++) min = Math.min(min, e[1] * p.getX(k) + e[5] * p.getY(k) + e[9] * p.getZ(k) + e[13]);
        return min;
    };
    const lowest = (root) => {
        let min = Infinity, name = null;
        root.traverseVisible((o) => {
            if (!o.isMesh || !o.geometry || [o.material].flat().every((m) => !m || m.visible === false)) return;
            if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
            const b = o.geometry.boundingBox, e = o.matrixWorld.elements;
            if (b.isEmpty()) return;
            let y = e[13] + Math.min(e[1] * b.min.x, e[1] * b.max.x) + Math.min(e[5] * b.min.y, e[5] * b.max.y) + Math.min(e[9] * b.min.z, e[9] * b.max.z);
            if (y < floor - 0.01 && o.geometry.attributes.position && !o.isSkinnedMesh) y = exactLowest(o);
            if (y < min) { min = y; name = o.name || o.parent?.name || o.type; }
        });
        return { min, name };
    };
    const samples = window.__hangarSamples = [];
    const render = d.graphics.render;
    d.graphics.render = function (...args) {
        if (ac.visible && window.__sim.phase === 'hangar') {
            ac.updateMatrixWorld(true);
            const shown = frames.map((f, i) => (f.visible ? TYPES[i] : null)).filter(Boolean);
            const low = shown.length === 1 ? lowest(frames[TYPES.indexOf(shown[0])]) : { min: null, name: null };
            samples.push({ shown: shown.join('+'), type: window.__sim.aircraftType, height: low.min == null ? null : low.min - floor, piece: low.name });
        }
        return render.apply(this, args);
    };
    // Sommet le plus bas exact de l'appareil posé (pièces tournées comprises), au-dessus du sol du hangar
    window.__hangarExact = async () => {
        const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
        const THREE = await import(new URL(map.three, location.href).href);
        const v = new THREE.Vector3();
        ac.updateMatrixWorld(true);
        let min = Infinity, piece = null;
        frames[TYPES.indexOf(window.__sim.aircraftType)].traverseVisible((o) => {
            if (!o.isMesh || !o.geometry?.attributes.position || [o.material].flat().every((m) => !m || m.visible === false)) return;
            for (let k = 0; k < o.geometry.attributes.position.count; k++) {
                if (o.getVertexPosition) o.getVertexPosition(k, v); else v.fromBufferAttribute(o.geometry.attributes.position, k);
                v.applyMatrix4(o.matrixWorld);
                if (v.y < min) { min = v.y; piece = o.name || o.parent?.name || o.type; }
            }
        });
        return { height: min - floor, piece };
    };
}

test('hangar : appareil posé sur le sol à chaque image, à chaque changement (C172, F-15, R44)', async ({ page }) => {
    const errors = [];
    await openHangar(page, errors);
    await page.evaluate(installProbe);
    const initial = await page.evaluate(() => window.__hangarExact());
    expect(Math.abs(initial.height), `Cessna au hangar : sommet le plus bas à ${(initial.height * 100).toFixed(1)} cm du sol (${initial.piece})`).toBeLessThanOrEqual(TOLERANCE);
    for (const type of ['f15', 'r44', 'c172', 'r44', 'f15', 'c172']) {
        await page.evaluate(() => { window.__hangarSamples.length = 0; });
        await page.click(`#hangar-avions [data-avion="${type}"]`);
        await page.waitForFunction((t) => window.__sim.aircraftType === t && !document.querySelector('#hangar-avions button:disabled')
            && !window.esmeDebug.nightLights().running, type, { timeout: LOADING, polling: 100 });
        // (quelques images de plus, appareil posé)
        await page.waitForFunction((n) => window.__hangarSamples.length >= n, (await page.evaluate(() => window.__hangarSamples.length)) + 10, { timeout: LOADING, polling: 100 });
        const samples = await page.evaluate(() => window.__hangarSamples.slice());
        expect(samples.length, `${type} : images dessinées`).toBeGreaterThan(10);
        const several = samples.filter((s) => s.shown.includes('+'));
        expect(several, `${type} : deux appareils montrés à la fois`).toEqual([]);
        const wrong = samples.filter((s) => s.height != null && Math.abs(s.height) > TOLERANCE);
        expect(wrong.slice(0, 5).map((s) => `${s.shown} ${(s.height * 100).toFixed(1)} cm (${s.piece})`),
            `${type} : appareil sous le sol ou en l'air (${wrong.length} images sur ${samples.length})`).toEqual([]);
        expect(samples.at(-1).shown, `${type} : appareil montré à la fin`).toBe(type);
        const exact = await page.evaluate(() => window.__hangarExact());
        expect(Math.abs(exact.height), `${type} posé : sommet le plus bas à ${(exact.height * 100).toFixed(1)} cm du sol (${exact.piece})`).toBeLessThanOrEqual(TOLERANCE);
    }
    expect(errors).toEqual([]);
});

test('hangar : variantes de nuit en tâche de fond après la remise des boutons, finies avant le départ', async ({ page }) => {
    const errors = [];
    await openHangar(page, errors);
    // F-15 choisi (premier chargement), puis Partir dès les boutons rendus : le départ attend la fin des variantes de nuit
    await page.click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 50 });
    const atButtons = await page.evaluate(() => window.esmeDebug.nightLights());
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    const atDeparture = await page.evaluate(() => window.esmeDebug.nightLights());
    // (sans l'attente, la tâche de fond est abandonnée en quittant le hangar : F-15 retiré des appareils faits)
    expect(atDeparture.running, 'variantes de nuit encore en cours au choix du départ').toBe(false);
    expect(atDeparture.compiled, `variantes de nuit du F-15 faites avant le départ (aux boutons rendus : ${JSON.stringify(atButtons)})`).toContain('f15');
    expect(atDeparture.pending).toBe(0);
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    expect(errors).toEqual([]);
});

// Leçon lancée après un hangar quitté avant la fin des variantes de nuit (relecture du 12/12/2026) : la tâche de fond est
// abandonnée hors du hangar (appareil démarqué), et l'Initiation ne passe ni par le hangar ni par Partir. Avant la
// correction, la leçon partait sans les variantes de nuit du Cessna, compilées en vol à +3 s (cause A bis de
// docs/images-premier-vol.md) ; maintenant, faites derrière l'écran de chargement (enterGame avec flight)
test("hangar quitté avant la fin des variantes de nuit, puis Initiation : variantes du Cessna faites avant le vol", async ({ page }) => {
    const errors = [];
    await page.addInitScript(() => { try { localStorage.setItem('avion', 'r44'); } catch { /* */ } });   // (appareil du départ : R44)
    await openHangar(page, errors);
    await page.waitForFunction(() => window.__sim.aircraftType === 'r44' && !window.esmeDebug.nightLights().running, null, { timeout: LOADING, polling: 250 });
    expect((await page.evaluate(() => window.esmeDebug.nightLights())).compiled).not.toContain('c172');
    // Cessna choisi, puis retour au choix de l'aérodrome dès les boutons rendus (à l'image près : tâche de fond pas finie)
    await page.evaluate(() => new Promise((resolve) => {
        document.querySelector('#hangar-avions [data-avion="c172"]').click();
        const watch = () => {
            const back = document.getElementById('hangar-aerodromes');
            if (window.__sim.aircraftType === 'c172' && !back.disabled && !document.querySelector('#hangar-avions button:disabled')) {
                back.click();
                resolve();
            } else requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
    }));
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-menu');
    await waitPhase(page, 'menu');
    await page.waitForFunction(() => !window.esmeDebug.nightLights().running, null, { timeout: LOADING, polling: 100 });
    expect((await page.evaluate(() => window.esmeDebug.nightLights())).compiled, 'tâche du hangar abandonnée : Cessna démarqué').not.toContain('c172');
    await page.click('#mp-initiation');
    await page.click('#initiation-dialog [data-niveau="1"]');
    await page.waitForFunction(() => window.__sim.phase === 'vol' && window.__sim.initiation.active, null, { timeout: LOADING, polling: 250 });
    const atStart = await page.evaluate(() => window.esmeDebug.nightLights());
    expect(atStart.compiled, `variantes de nuit du Cessna faites au départ de la leçon (${JSON.stringify(atStart)})`).toContain('c172');
    expect(atStart.pending).toBe(0);
    // En vol, au-delà des 3 s d'attente de precompileNightLights : rien à compiler pour le Cessna
    await waitSimSeconds(page, 5);
    const later = await page.evaluate(() => window.esmeDebug.nightLights());
    expect(later.pending, 'aucune variante de nuit compilée en vol').toBe(0);
    expect(later.compiled).toContain('c172');
    expect(errors).toEqual([]);
});
