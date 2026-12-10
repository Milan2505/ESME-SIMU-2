// Parcours complet (03/12/2026) : tous les écrans du jeu par les vrais boutons, zéro erreur (console, page, boucle
// d'images) à chaque étape (banc : parcours-commun.js).
// - ordinateur : menu principal et ses fenêtres (réglages, météo, masse et centrage, périphériques), initiation,
//   hangar et livrées des trois appareils, vol enregistré, carnet (fin de vol, débriefing, rejeu 3D), profil, Mes vols,
//   multijoueur avec un second joueur simulé (relais local, tests/e2e/relais-local.js) ;
// - chaque carte (Campagne, Ville, Mer, Provence) avec chaque appareil (Cessna, F-15, R44) : départ, vol, hangar ;
// - profil tablette (iPad en paysage, écran tactile) : menu, hangar, vol aux commandes tactiles, tuile PANNES… de la
//   tablette (fenêtre des pannes, lot 11), initiation.
// Le profil iPhone (WebKit) : parcours-iphone.spec.js.
import { test, expect, devices } from '@playwright/test';
import { AIRCRAFT, MAPS, journey, startSecondPlayer, LOADING, simWait, waitPhase, waitSimSeconds } from './parcours-commun.js';
import { startRelay } from './relais-local.js';

test('parcours complet · ordinateur : menus, fenêtres, initiation, hangar, carnet, rejeu, profil, multijoueur', async ({ page }) => {
    const relay = await startRelay();
    try {
        const j = journey(page);
        const { sim, click, press, noErrors } = j;
        await j.open(`&carte=campagne&relais=${encodeURIComponent(relay.url)}`);

        // Fenêtres du menu principal
        await click('#mp-parametres');
        await expect(page.locator('#reglages-dialog')).toBeVisible();
        await click('#reglages-fermer');
        await expect(page.locator('#reglages-dialog')).toBeHidden();
        const weathers = await page.$$eval('#mp-meteo button', (b) => b.length);
        expect(weathers, 'boutons de météo au menu').toBeGreaterThan(1);
        for (let i = weathers - 1; i >= 0; i--) await click(`#mp-meteo button >> nth=${i}`);
        await click('#mp-masse');
        await expect(page.locator('#masse-dialog')).toBeVisible();
        await click('#mc-fermer');
        await expect(page.locator('#masse-dialog')).toBeHidden();
        await click('#mp-peripheriques');
        await expect(page.locator('#peripheriques-dialog')).toBeVisible();
        await click('#periph-fermer');
        await expect(page.locator('#peripheriques-dialog')).toBeHidden();
        await noErrors('fenêtres du menu');

        // Initiation (niveau 1) : la leçon démarre au parking, quelques secondes, retour au menu
        await click('#mp-initiation');
        await expect(page.locator('#initiation-dialog')).toBeVisible();
        await click('#initiation-dialog [data-niveau="1"]');
        await waitPhase(page, 'vol');
        expect(await sim(() => window.__sim.initiation?.active ?? window.esmeDebug.initiation?.active), 'leçon en cours').toBeTruthy();
        await waitSimSeconds(page, 5);
        await noErrors('initiation');
        await j.quitToMenu();

        // Hangar : livrées des trois appareils
        await j.toHangar('campagne');
        for (const type of [...AIRCRAFT].reverse()) await j.liveries(type);

        // Vol du Cessna enregistré : décollage, 40 s de vol, fin du vol, débriefing, rejeu 3D
        await j.chooseAircraft('c172');
        await click('#hangar-partir');
        await waitPhase(page, 'depart');
        await click('#depart-liste button');
        await waitPhase(page, 'vol');
        await sim(() => { window.__sim.setTimeScale(8); window.__sim.setThrottle(1); });
        await simWait(page, () => { const s = window.__sim.state; return s.crashed || s.indicatedSpeed > 55 * 0.5144; }, null, { sim: 720 });
        await sim(() => window.__sim.setInput({ pitch: 0.3 }));
        await simWait(page, () => { const s = window.__sim.state; return s.crashed || !s.onGround; }, null, { sim: 480 });
        await sim(() => window.__sim.setInput({ pitch: 0.05 }));
        await simWait(page, () => window.__sim.flightTime > 40, null, { sim: 480 });
        expect(await sim(() => window.__sim.state.crashed), 'vol enregistré sans crash').toBe(false);
        await sim(() => window.__sim.setTimeScale(1));
        // Profil (bandeau du vol) : pseudo changé
        await press('#profil .menu-titre');
        await page.fill('#profil-pseudo', 'Parcours');
        await press('#profil .menu-titre');
        await noErrors('profil');
        await sim(() => window.__sim.endFlight('parcours'));
        await expect(page.locator('#fin-vol')).toBeVisible();
        await page.waitForFunction(() => window.__sim.lastFlight !== null, null, { timeout: LOADING });
        await click('#fin-vol-debrief');
        const debrief = page.locator('#debriefing-dialog');
        await expect(debrief).toHaveAttribute('data-volet', 'vol');
        await click('#debrief-rejouer');
        await waitPhase(page, 'rejeu');
        await click('#rejeu [data-x="8"]');
        for (const camera of ['libre', 'cabine']) await click(`#rejeu [data-cam="${camera}"]`);
        const t0 = await sim(() => window.__sim.replay.t);
        await simWait(page, (t) => window.__sim.replay.t > t + 3, t0, { sim: 60 });
        await noErrors('rejeu');
        await click('#rejeu-quitter');
        await waitPhase(page, 'vol');
        await j.quitToMenu();

        // Mes vols (menu principal) : le vol est dans le carnet
        await click('#mp-vols');
        await expect(debrief).toBeVisible();
        await expect(debrief).toHaveAttribute('data-volet', 'liste');
        await expect(page.locator('#debrief-liste button', { hasText: 'Débriefing' }).first()).toBeVisible();
        await click('#debrief-fermer');
        await expect(debrief).toBeHidden();
        await noErrors('Mes vols');

        // Multijoueur : partie créée, second joueur simulé qui la rejoint, entrée dans la partie, vol avec lui
        await click('#mp-multi');
        await waitPhase(page, 'carte');
        await click('#carte-liste button[data-carte="campagne"]');
        await click('#carte-continuer');
        await expect(page.locator('#multi-dialog')).toBeVisible();
        await click('#multi-creer');
        await expect.poll(() => sim(() => window.esmeDebug.multiplayer.joined), { timeout: 60_000 }).toBe(true);
        const code = await sim(() => window.esmeDebug.multiplayer.code);
        expect(code).toMatch(/^[A-Z0-9]{6}$/);
        await startSecondPlayer(page, { url: relay.url, code });
        await expect.poll(() => sim(() => window.esmeDebug.multiplayer.players.size), { timeout: 60_000 }).toBe(1);
        await expect(page.locator('#multi-joueurs')).toContainText('Second');
        await click('#multi-entrer');
        await waitPhase(page, 'aerodrome');
        await click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await click('#hangar-partir');
        await waitPhase(page, 'depart');
        await click('#depart-liste button');
        await waitPhase(page, 'vol');
        await expect.poll(() => sim(() => window.esmeDebug.remotePlayers.planes.has('pilote0002')), { timeout: 60_000 }).toBe(true);
        await waitSimSeconds(page, 5);
        await noErrors('vol en multijoueur');
        await j.quitToMenu();
        expect(await sim(() => window.esmeDebug.multiplayer.code), 'partie quittée').toBeFalsy();
        await noErrors('fin du parcours');
    } finally {
        await page.evaluate(() => window.__secondPlayer?.stop()).catch(() => {});
        await relay.close();
    }
});

// Chaque carte, chaque appareil : départ, vol, retour au hangar
for (const map of MAPS) {
    test(`parcours complet · carte ${map} : Cessna, F-15 et R44`, async ({ page }) => {
        const j = journey(page);
        await j.open('&carte=campagne');
        await j.toHangar(map);
        for (const type of AIRCRAFT) {
            await j.departAndFly(type);
            await j.backToHangar();
        }
        await j.noErrors(`carte ${map}`);
    });
}

// Profil tablette : iPad en paysage, écran tactile (Device.js : tablette), dans Chromium
test.describe('profil tablette', () => {
    const { defaultBrowserType, ...ipad } = devices['iPad Pro 11 landscape'];
    void defaultBrowserType;
    test.use({ ...ipad });
    test('parcours complet · tablette : menu, hangar, vol aux commandes tactiles, pannes, initiation', async ({ page }) => {
        const j = journey(page, { touch: true });
        const { sim, click, noErrors } = j;
        await j.open('&carte=campagne');
        expect(await sim(() => document.documentElement.classList.contains('tablette')), 'interface tablette').toBe(true);
        await click('#mp-parametres');
        await click('#reglages-fermer');
        await j.toHangar('campagne');
        await j.liveries('c172');
        await j.departAndFly('c172');
        await expect(page.locator('#tactile')).toBeVisible();
        // Tablette : SOL > AVION > PANNES… ouvre la fenêtre des pannes (lot 11)
        await click('#tablette-ui [data-principal="sol"]');
        await click('#tablette-ui [data-categorie="avion"]');
        await click('#tablette-ui [data-tuile="pannes"]');
        await expect(page.locator('#pannes-dialog')).toBeVisible();
        await expect(page.locator('#pannes-dialog .pannes-ligne[data-panne="alternator"]')).toBeVisible();
        await click('#pannes-fermer');
        await expect(page.locator('#pannes-dialog')).toBeHidden();
        await noErrors('tablette : pannes');
        await j.backToHangar();
        await j.departAndFly('r44');
        await j.quitToMenu();
        await click('#mp-initiation');
        await click('#initiation-dialog [data-niveau="1"]');
        await waitPhase(page, 'vol');
        await waitSimSeconds(page, 5);
        await j.quitToMenu();
        await noErrors('tablette');
    });
});
