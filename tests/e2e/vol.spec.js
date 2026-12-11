// Bout en bout : le vrai simulateur dans Chromium sans fenêtre (WebGL logiciel, sans réseau : voir playwright.config.js
// et server.js), en mode test (?test=1 : voir simulator.js, TEST_MODE). Un scénario par appareil et par carte : menu
// principal sans erreur console, départ en vol libre par les vrais boutons, 10 s de vol plein gaz, capture d'écran.
import { test, expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

const SCENARIOS = [
    { carte: 'campagne', avion: 'c172' },                          // modèle réaliste (défaut)
    { carte: 'campagne', avion: 'f15' },
    { carte: 'campagne', avion: 'r44' },
    { carte: 'ville', avion: 'c172', modele: 'simplifie' },        // modèle simplifié, choisi au menu Paramètres
    { carte: 'mer', avion: 'f15' },
];

for (const { carte, avion, modele } of SCENARIOS) {
    test(`${carte} · ${avion}${modele ? ` (${modele})` : ''} : menu sans erreur, vol libre, 10 s de vol, capture`, async ({ page }, testInfo) => {
        const errors = [];
        page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
        page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
        // Aucun réseau : tout vient du serveur local (three et mqtt depuis node_modules)
        await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
        // (argument transmis à la page : sans lui, le R44 recevait le plein collectif au lieu de 0,6, voir setThrottle)
        const sim = (expression, arg) => page.evaluate(expression, arg);

        await page.goto(`/?test=1&carte=${carte}`);
        await waitStarted(page);   // chargement jusqu'au menu principal (délai de chargement, sim-time.js)
        await expect(page.locator('#menu-principal')).toBeVisible();
        await expect(page.locator('#mp-version')).toContainText('Version 0.');
        expect(await sim(() => window.__sim.test)).toBe(true);
        expect(await sim(() => window.__sim.map)).toBe(carte);
        expect(errors, 'erreurs console au menu principal').toEqual([]);
        // Modèle de vol du Cessna : réaliste par défaut ; le simplifié se choisit dans Paramètres > Pilotage
        if (modele) {
            await page.click('#mp-parametres');
            await page.selectOption('#reglages-dialog select[name="flightModel"]', JSON.stringify(modele));
            await page.click('#reglages-fermer');
        }

        // Vol libre : carte, aérodrome, hangar (avion), premier départ de la liste (piste ou catapulte, prêt à décoller)
        await page.click('#mp-vol-libre');
        await page.click(`#carte-liste button[data-carte="${carte}"]`);
        await page.click('#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await page.click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        if (avion !== 'c172') {
            await page.click(`#hangar-avions [data-avion="${avion}"]`);
            // Chargement du modèle 3D (F-15, R44) : pas de temps simulé, délai de chargement
            await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), avion, { timeout: LOADING, polling: 250 });
        }
        await page.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.click('#depart-liste button');
        await waitPhase(page, 'vol');
        await sim(() => window.__sim.setTimeScale(4));   // temps accéléré (mode test : même physique, voir simulateStep)
        // Cause d'un éventuel crash, pour le message d'échec
        await sim(() => window.__sim.controls.addEventListener('crash', (e) => { window.__crashReason = `${e.reason} (vitesse ${window.__sim.state.speed.toFixed(1)} m/s, hauteur ${window.__sim.state.altitude.toFixed(1)} m)`; }));
        const start = await sim(() => window.__sim.state);
        expect(start.aircraft).toBe(avion);
        if (avion === 'c172') expect(start.flightModel, 'modèle de vol du Cessna').toBe(modele ?? 'realiste');
        expect(start.crashed).toBe(false);
        expect(start.engineRunning, 'départ sur la piste : moteur tournant').toBe(true);

        // Plein gaz (R44 : collectif levé, l'aide au stationnaire tient l'assiette). Sans carte graphique, les images
        // sont lentes et le temps simulé par image est plafonné (PlaneControls : 0,1 s) : on attend que l'appareil
        // roule vraiment (ou que le R44 ait décollé), puis 10 s de vol de plus, en temps simulé (sim-time.js)
        await sim((a) => window.__sim.setThrottle(a === 'r44' ? 0.6 : 1), avion);
        // 480 s de temps simulé : ancien délai de 120 s réelles à ×4
        await simWait(page, (a) => { const s = window.__sim.state; return s.crashed || (a === 'r44' ? !s.onGround : s.speed > 10); }, avion, { sim: 480 });
        await waitSimSeconds(page, 10);
        const after = await sim(() => window.__sim.state);
        expect(after.crashed, `pas de crash (${await sim(() => window.__crashReason)})`).toBe(false);
        expect(after.loopErrors, 'aucune erreur dans la boucle d\'images').toBe(0);
        if (avion === 'r44') {
            expect(after.onGround, 'le R44 a décollé').toBe(false);
            expect(after.rotorPercent, 'rotor en rotation').toBeGreaterThan(60);
            // Vne du jour (lot 14, E4 ; plaque du POH p. 2-9, js/R44Limits.js) : repère de la bande de vitesse du HUD,
            // moteur en marche (pas de repère moteur coupé) ; près du sol, la plaque donne 120 à 130 KIAS selon la masse
            const limits = after.speedLimits, marks = after.hudSpeedMarks;
            expect(limits?.power, 'Vne du jour calculée').toBeGreaterThanOrEqual(110);
            expect(limits.power).toBeLessThanOrEqual(130);
            expect(limits.autorotation, 'moteur en marche').toBe(false);
            expect(marks?.vne, 'trait VNE du HUD sur la Vne du jour').toBeCloseTo(limits.power, 0);
            expect(marks.vneOff, 'pas de repère moteur coupé').toBeNull();
        } else {
            const moved = Math.hypot(after.position.x - start.position.x, after.position.z - start.position.z);
            expect(moved, 'l\'avion a avancé').toBeGreaterThan(50);
            expect(after.speed).toBeGreaterThan(10);
            // C172 : régime de l'hélice calculé par le modèle de vol (Propulsion.js) et suivi par le compte-tours
            if (avion === 'c172') {
                expect(after.modelRpm, 'hélice entraînée plein gaz').toBeGreaterThan(1800);
                expect(Math.abs(after.rpm - after.modelRpm), 'compte-tours sur le régime du modèle').toBeLessThan(150);
            }
        }
        expect(errors, 'erreurs console pendant le vol').toEqual([]);
        const capture = testInfo.outputPath(`vol-${carte}-${avion}.png`);
        await page.screenshot({ path: capture });
        await testInfo.attach(`vol-${carte}-${avion}`, { path: capture, contentType: 'image/png' });
    });
}

// Lancement, première visite (profil neuf) : l'écran de chargement couvre le menu principal dès la première image de la
// page, jusqu'à ce que le fond 3D du menu soit dessiné et sa préparation finie (menuCover dans simulator.js) ; ensuite il
// disparaît, le menu répond, et le marqueur « esme-menu-vu » est posé. Joueur qui revient (même profil, page rechargée) :
// pas d'écran, menu tout de suite, comme avant ce chantier
test('lancement : écran de chargement jusqu\'aux premières images du menu, première visite seulement', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    // Relevé à chaque image : écran du lancement à la première image, puis images 3D déjà dessinées quand il disparaît
    await page.addInitScript(() => {
        const r = window.__cover = { first: null, shownAt: null };
        const loop = () => {
            const screen = document.getElementById('chargement');
            if (screen) {
                // (affiché à l'écran : ni caché ni masqué par la feuille de style, voir html.menu-vu)
                r.first ??= getComputedStyle(screen).display !== 'none' && screen.classList.contains('demarrage');
                if (r.shownAt === null && screen.hidden && window.esmeDebug) r.shownAt = window.esmeDebug.renderer.info.render.frame;
            }
            if (r.shownAt === null) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    });
    const started = async () => {
        await waitStarted(page);
        // (relevé de l'image où l'écran a disparu : celle d'après le retrait, pas encore passée au premier coup d'œil)
        await page.waitForFunction(() => window.__cover.shownAt !== null, null, { timeout: LOADING, polling: 100 });
        return page.evaluate(() => ({ ...window.esmeDebug.menuCover(), ...window.__cover, seen: localStorage.getItem('esme-menu-vu'),
            inert: document.getElementById('menu-principal').inert, hidden: document.getElementById('chargement').hidden }));
    };

    // Première visite
    await page.goto('/?test=1');
    const cover = await started();
    expect(cover.first, 'écran de chargement affiché dès la première image').toBe(true);
    expect(cover.active).toBe(false);
    expect(cover.hidden, 'écran du lancement retiré au menu').toBe(true);
    expect(cover.inert, 'menu principal utilisable').toBe(false);
    expect(['prêt', 'délai maximal']).toContain(cover.reason);
    // (délai maximal : filet seulement, jamais atteint d'ordinaire ; le menu s'affiche alors, prêt ou non)
    if (cover.reason === 'prêt') {
        expect(cover.firstDraw, 'fond 3D du menu dessiné avant son affichage').not.toBeNull();
        expect(cover.shownAt, 'images 3D dessinées sous l\'écran').toBeGreaterThanOrEqual(1);
        expect(cover.seen, 'marqueur de la première visite posé').toBe('1');
    }
    await expect(page.locator('#mp-vol-libre')).toBeFocused();

    // Joueur qui revient : marqueur présent (posé d'office si la première visite a fini au délai maximal)
    await page.evaluate(() => localStorage.setItem('esme-menu-vu', '1'));
    await page.reload();
    const back = await started();
    expect(back.first, 'pas d\'écran du lancement').toBe(false);
    expect(back.active).toBe(false);
    expect(back.reason, 'menu jamais couvert').toBeNull();
    expect(back.hidden).toBe(true);
    expect(back.inert, 'menu principal utilisable').toBe(false);
    await expect(page.locator('#menu-principal')).toBeVisible();
});
