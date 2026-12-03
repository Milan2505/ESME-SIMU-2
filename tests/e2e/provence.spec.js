// Carte « Provence » (lot 7) de bout en bout, par les vrais boutons du menu : la carte n'est téléchargée que si on la
// choisit (aucune requête vers data/provence/ sur la carte Campagne), départs du Cessna à LFMA en piste 14 et en piste 32
// (relief réel sous la plateforme, roulage, décollage), puis départ en vol au-dessus de la Sainte-Victoire : 2 min de vol
// tenu par le KAP 140 (ailes à plat, altitude tenue), sans erreur. Altitudes du sol relevées dans le jeu à LFMA et au
// Pic des Mouches, contre l'AIP et l'IGN. Poids téléchargé de la carte noté dans le rapport (annotations).
// Même cadre que vol.spec.js (?test=1, sans réseau : tout est servi par tests/e2e/server.js).
import { test, expect } from '@playwright/test';
import { LOADING, simWait, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';

const KT = 0.514444, FT = 0.3048;

// Ouvre le jeu sur la carte Campagne, puis choisit la Provence (Vol libre > carte > Continuer : la page se recharge et
// revient au choix de l'aérodrome). Rend les erreurs de la console et le relevé des téléchargements de data/provence/
async function openProvence(page) {
    const errors = [];
    const provence = { campagne: 0, requests: 0, bytes: 0, gzip: 0 };
    let choosing = false;
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('response', async (response) => {
        if (!new URL(response.url()).pathname.includes('/data/provence/')) return;
        if (!choosing) provence.campagne++;
        provence.requests++;
        provence.bytes += Number(response.headers()['content-length'] ?? 0);
        if (response.headers()['content-encoding'] === 'gzip') provence.gzip++;
    });
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    expect(provence.campagne, 'carte Campagne : rien de la Provence téléchargé').toBe(0);
    choosing = true;
    await page.click('#mp-vol-libre');
    await page.click('#carte-liste button[data-carte="provence"]');
    await page.click('#carte-continuer');
    await page.waitForURL(/carte=provence/, { timeout: LOADING });
    await waitPhase(page, 'aerodrome');
    expect(await page.evaluate(() => window.__sim.map)).toBe('provence');
    expect(await page.evaluate(() => window.__sim.provence?.loaded), 'relief et sol réels chargés').toBe(true);
    // Fichiers .bin servis en gzip comme par GitHub Pages (tests/e2e/server.js ; Content-Length = taille compressée) :
    // aucun essai raté (« réponse incomplète », rapport iPhone v587), contenu vérifié par son empreinte
    const net = await page.evaluate(() => window.esmeNet.summary());
    expect(provence.gzip, 'batiments.bin et lignes.bin servis en gzip').toBeGreaterThanOrEqual(2);
    expect(net.attemptsFailed, 'aucun essai raté au chargement').toEqual([]);
    expect(net.failures).toEqual([]);
    expect(net.hashed, 'corps encodés vérifiés par leur empreinte').toBeGreaterThanOrEqual(2);
    return { errors, provence };
}

// Aérodrome (seul : LFMA) -> hangar -> choix du départ (bouton dont le libellé contient `label`)
async function depart(page, label) {
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.locator('#depart-liste button', { hasText: label }).click();
    await waitPhase(page, 'vol');
}

const state = (page) => page.evaluate(() => window.__sim.state);

// Plein gaz, manche tiré à 55 kt indiqués, montée de 15 s : l'avion roule sur la piste réelle puis décolle
async function takeOff(page) {
    await page.evaluate(() => window.__sim.setTimeScale(4));
    await waitSimSeconds(page, 1);   // (cap et altitude des instruments mis à jour au premier pas)
    const start = await state(page);
    await page.evaluate(() => window.__sim.setThrottle(1));
    await simWait(page, (kt) => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > kt; }, 55 * KT, { sim: 600 });
    const rolled = await state(page);
    await page.evaluate(() => window.__sim.setInput({ pitch: 0.3 }));
    await simWait(page, () => { const s = window.__sim.state; return s.crashed || !s.onGround; }, null, { sim: 300 });
    await page.evaluate(() => window.__sim.setInput({ pitch: 0.1 }));
    const airborne = await state(page);
    await waitSimSeconds(page, 15);
    const after = await state(page);
    await page.evaluate(() => window.__sim.setInput({ pitch: 0 }));
    return { start, rolled, airborne, after };
}

test('Provence · carte choisie au menu, chargée seulement alors ; décollage de LFMA en piste 14', async ({ page }, testInfo) => {
    const { errors, provence } = await openProvence(page);
    // Altitudes du sol relevées dans le jeu : plateforme de LFMA (AIP : seuils 14 à 103,9 m, 32 à 109,7 m ; plateforme
    // du jeu plane à 107 m) et Pic des Mouches (IGN 1 008,9 m au point d'OpenStreetMap, 1 011 m au sommet)
    const ground = await page.evaluate(() => {
        const sim = window.__sim, { worldOf } = sim.provence;
        const [rw14, rw32] = [...sim.airport.runways].sort((a, b) => a.name.localeCompare(b.name));
        const pic = worldOf(43.5390, 5.6450);
        const aix = worldOf(43.5265, 5.4474);   // (cours Mirabeau)
        return { names: [rw14.name, rw32.name], headings: [rw14.heading, rw32.heading], length: rw14.length,
            lfma: sim.heightAt(rw14.threshold.x, rw14.threshold.z), lfmaFar: sim.heightAt(rw32.threshold.x, rw32.threshold.z),
            pic: sim.heightAt(pic.x, pic.z), aix: sim.heightAt(aix.x, aix.z), tiles: sim.provence.tiles };
    });
    testInfo.annotations.push({ type: 'sol', description: JSON.stringify(ground) });
    expect(ground.names).toEqual(['14', '32']);
    expect(ground.headings[0]).toBeCloseTo(145.65, 1);
    expect(ground.length).toBe(1604);
    expect(ground.lfma).toBeGreaterThan(103);
    expect(ground.lfma).toBeLessThan(111);
    expect(ground.lfmaFar).toBeCloseTo(ground.lfma, 1);
    expect(ground.pic, 'Pic des Mouches').toBeGreaterThan(985);
    expect(ground.pic, 'Pic des Mouches').toBeLessThan(1015);
    expect(ground.aix, 'Aix, cours Mirabeau (IGN 186,8 m)').toBeGreaterThan(165);
    expect(ground.aix).toBeLessThan(205);
    await depart(page, 'Piste 14');
    const { start, rolled, airborne, after } = await takeOff(page);
    expect(start.onGround, 'posé sur la piste').toBe(true);
    expect(start.heading).toBeGreaterThan(140);
    expect(start.heading).toBeLessThan(151);
    expect(start.altitude - ground.lfma, 'roues sur la plateforme réelle').toBeLessThan(3);
    expect(start.altitude - ground.lfma).toBeGreaterThan(0);
    expect(Math.hypot(rolled.position.x - start.position.x, rolled.position.z - start.position.z), 'roulage sur la piste').toBeGreaterThan(80);
    expect(after.crashed, 'pas de crash').toBe(false);
    expect(after.onGround, 'en l\'air').toBe(false);
    expect(after.altitude - airborne.altitude, 'l\'avion monte').toBeGreaterThan(5);
    // Altimètre calé au QNH sur la piste : altitude de LFMA lue (±60 ft : position de l'antenne, QNH du jour)
    expect(Math.abs(start.altimeter / FT - ground.lfma / FT - 3), 'altimètre au QNH : altitude du terrain').toBeLessThan(60);
    expect(after.loopErrors, 'aucune erreur dans la boucle d\'images').toBe(0);
    await page.screenshot({ path: testInfo.outputPath('provence-14.png') });
    testInfo.annotations.push({ type: 'téléchargé', description: `${provence.requests} fichiers de data/provence/, ${(provence.bytes / 1048576).toFixed(2)} Mo` });
    expect(provence.bytes / 1048576, 'poids téléchargé de la carte (≤ 30 Mo)').toBeLessThan(30);
    expect(errors, 'erreurs console').toEqual([]);
});

test('Provence · décollage de LFMA en piste 32', async ({ page }, testInfo) => {
    const { errors } = await openProvence(page);
    await depart(page, 'Piste 32');
    const { start, rolled, after } = await takeOff(page);
    expect(start.heading).toBeGreaterThan(320);
    expect(start.heading).toBeLessThan(331);
    expect(Math.hypot(rolled.position.x - start.position.x, rolled.position.z - start.position.z), 'roulage sur la piste').toBeGreaterThan(80);
    expect(after.crashed, 'pas de crash').toBe(false);
    expect(after.onGround, 'en l\'air').toBe(false);
    expect(after.loopErrors).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('provence-32.png') });
    expect(errors, 'erreurs console').toEqual([]);
});

test('Provence · 2 min de vol au-dessus de la Sainte-Victoire', async ({ page }, testInfo) => {
    const { errors } = await openProvence(page);
    await depart(page, 'Sainte-Victoire');
    // Vitesse (100 kt indiqués) et trim de croisière du départ en vol, gardés après la remise au départ (audit du
    // 30/11/2026, bugs 24 et 37 : écrasés par controls.reset, trim nul)
    // (vitesse vraie : l'indiquée n'est calculée qu'au premier pas de la physique ; 100 kt indiqués à 4 500 ft ≈ 107 kt vrais)
    const placed = await page.evaluate(() => ({ tas: window.__sim.model.airspeed / 0.514444, trim: window.__sim.model.trim * 180 / Math.PI }));
    expect(placed.tas).toBeGreaterThan(100);
    expect(placed.tas).toBeLessThan(115);
    expect(placed.trim).toBeCloseTo(14, 0);
    await page.evaluate(() => window.__sim.setTimeScale(4));
    const start = await state(page);
    expect(start.onGround, 'départ en vol').toBe(false);
    expect(start.altitude / FT).toBeGreaterThan(4400);
    // KAP 140 : en marche une fois son test fini ; AP (ailes à plat, ROL) puis ALT (altitude tenue)
    await simWait(page, () => window.__sim.state.autopilot.ready, null, { sim: 60 });
    await page.evaluate(() => { window.__sim.kapPress('ap'); window.__sim.kapPress('alt'); });
    const samples = [];
    for (let t = 0; t < 120; t += 4) {
        await waitSimSeconds(page, 4);
        samples.push(await page.evaluate(() => {
            const s = window.__sim.state;
            return { altitude: s.altitude, ground: window.__sim.heightAt(s.position.x, s.position.z), x: s.position.x, crashed: s.crashed };
        }));
    }
    const end = await state(page);
    testInfo.annotations.push({ type: 'survol', description: JSON.stringify(samples.map((s) => [Math.round(s.x), Math.round(s.altitude), Math.round(s.ground)])) });
    await page.screenshot({ path: testInfo.outputPath('provence-sainte-victoire.png') });
    expect(end.crashed, 'pas de crash').toBe(false);
    expect(Math.max(...samples.map((s) => s.ground)), 'survol du relief réel : la crête dépasse 800 m').toBeGreaterThan(800);
    expect(Math.min(...samples.map((s) => s.altitude - s.ground)), 'au-dessus du relief').toBeGreaterThan(50);
    expect(end.position.x - start.position.x, '2 min vers l\'est (~6 km)').toBeGreaterThan(4500);
    expect(end.loopErrors).toBe(0);
    expect(errors, 'erreurs console').toEqual([]);
});

// Multijoueur : la carte Provence n'a qu'un aérodrome (LFMA), Wardog y est impossible (l'équipe bleue, seule à tenir un
// terrain, gagnerait chaque manche dès son début) : modes Wardog grisés, vol libre imposé ; Campagne : Wardog permis
test('Provence · multijoueur : Wardog indisponible sur cette carte, permis sur Campagne', async ({ page }) => {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.click('#mp-multi');
    await page.click('#carte-liste button[data-carte="campagne"]');
    await page.click('#carte-continuer');
    const wardog = page.locator('#multi-modes button[data-mode="wardog"]');
    await expect(wardog).toBeEnabled();
    await wardog.click();
    await expect(wardog).toHaveClass(/actif/);
    await page.click('#multi-cartes button[data-carte="provence"]');
    await expect(wardog).toBeDisabled();
    await expect(page.locator('#multi-modes button[data-mode="libre"]')).toHaveClass(/actif/);
    await expect(page.locator('#multi-mode-aide')).toContainText('Wardog indisponible');
    await page.click('#multi-cartes button[data-carte="campagne"]');
    await expect(wardog).toBeEnabled();
});
