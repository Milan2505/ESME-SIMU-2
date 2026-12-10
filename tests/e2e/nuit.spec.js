// Vol de nuit (lot 15) dans le vrai simulateur :
// - balisage de piste éteint la nuit (tour fermée) et allumé par le pilote (PCL, js/RunwayLights.js) : 3 coups d'alternat
//   (touche N) sur la fréquence de la tour : brillance 2/4 ; 5 coups : 4/4 ; 7 coups : éteint ; autre fréquence : rien ;
// - ciel daté (js/Ephemeris.js, js/NightSky.js) : étoiles du catalogue dessinées, Lune à sa place, lumière de la Lune
//   venue de sa direction quand elle est levée.
// - lumières du paysage (js/GroundLights.js) : fenêtres et lampadaires de la ville réelle (Provence).
// Tests Node : tests/runway-lights.test.js, tests/ephemeris.test.js, tests/ground-lights.test.js.
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { simWait, waitSimSeconds } from './sim-time.js';

const lighting = (page) => page.evaluate(() => window.__sim.night.lighting());
const sky = (page) => page.evaluate(() => window.__sim.night.sky());

test('balisage allumé par le pilote : 3, 5 et 7 coups d\'alternat sur la fréquence de la tour', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { altitudeFt: 1500 });
    // De jour : balisage à pleine valeur (pas de PCL)
    expect((await lighting(page)).lit).toBe(1);
    await page.evaluate(() => window.__sim.setWeather('nuit'));
    await waitSimSeconds(page, 1);
    const off = await lighting(page);
    expect(off.tower, 'fréquence de la tour du terrain le plus proche').toBeTruthy();
    expect(off.lit, 'tour fermée la nuit : balisage éteint').toBe(0);
    expect(off.color, 'feux dessinés noirs (programme gardé)').toBe(0);

    // Autre fréquence : les coups ne comptent pas
    await page.evaluate(() => { window.__sim.avionics.com1.active = 121500; window.__sim.avionics.audio.mic = 'com1'; });
    expect(await page.evaluate(() => window.__sim.night.pressMic())).toBe(false);

    // Fréquence de la tour : 3 coups à la touche N (alternat du clavier) -> 2/4
    await page.evaluate((tower) => { window.__sim.avionics.com1.active = Math.round(parseFloat(tower) * 1000); }, off.tower);
    for (let i = 0; i < 3; i++) await page.keyboard.press('KeyN');
    await simWait(page, () => window.__sim.night.lighting().level === 0.5, null, { sim: 10 });
    const half = await lighting(page);
    expect(half.lit).toBe(0.5);
    expect(half.color).toBeGreaterThan(0);

    // 5 coups -> 4/4, plus brillant
    for (let i = 0; i < 5; i++) await page.evaluate(() => window.__sim.night.pressMic());
    await simWait(page, () => window.__sim.night.lighting().level === 1, null, { sim: 10 });
    expect((await lighting(page)).color).toBeGreaterThan(half.color);

    // 7 coups -> éteint
    for (let i = 0; i < 7; i++) await page.evaluate(() => window.__sim.night.pressMic());
    await simWait(page, () => window.__sim.night.lighting().level === 0, null, { sim: 10 });
    expect((await lighting(page)).color).toBe(0);

    // Retour au jour : balisage à pleine valeur
    await page.evaluate(() => window.__sim.setWeather('jour'));
    expect((await lighting(page)).lit).toBe(1);
    expect(errors).toEqual([]);
});

test('ciel de nuit daté : étoiles dessinées, Lune à sa place et lumière venue d\'elle', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { altitudeFt: 1500 });
    await page.evaluate(() => window.__sim.setWeather('nuit'));
    await waitSimSeconds(page, 2);
    // Mode test : nuit du 10/12/2026 à 22 h (Lune nouvelle, couchée) : lumière de l'ambiance
    const newMoon = await sky(page);
    expect(newMoon.visible).toBe(true);
    expect(newMoon.stars).toBeGreaterThan(800);
    expect(newMoon.drawn, 'étoiles dessinées (programme du shader en service)').toBe(true);
    expect(newMoon.sun.elevation).toBeLessThan(-18);
    expect(newMoon.moon.elevation).toBeLessThan(0);
    expect(newMoon.moon.illuminated).toBeLessThan(0.1);

    // 21/12/2026 à 22 h : Lune gibbeuse (93 %) haute au sud ; la lumière de nuit vient d'elle
    await page.evaluate(() => window.__sim.night.setSkyDate('2026-12-21T21:00:00Z'));
    await waitSimSeconds(page, 1);
    const fullMoon = await sky(page);
    expect(fullMoon.moon.elevation).toBeGreaterThan(65);
    expect(fullMoon.moon.illuminated).toBeGreaterThan(0.9);
    expect(Math.abs(fullMoon.moon.azimuth - 166)).toBeLessThan(5);
    const elevation = Math.asin(fullMoon.light[1]) * 180 / Math.PI;
    expect(Math.abs(elevation - fullMoon.moon.elevation), 'hauteur de la lumière = hauteur de la Lune').toBeLessThan(0.5);
    // (azimut : x = est, z = sud)
    const azimuth = (Math.atan2(fullMoon.light[0], -fullMoon.light[2]) * 180 / Math.PI + 360) % 360;
    expect(Math.abs(azimuth - fullMoon.moon.azimuth)).toBeLessThan(0.5);

    // Le ciel tourne avec le temps simulé (temps sidéral : 0,25° par minute)
    await waitSimSeconds(page, 65);
    const later = await sky(page);
    expect(later.lst - fullMoon.lst).toBeGreaterThan(0.1);
    expect(errors).toEqual([]);
});

test('lumières du paysage : ville réelle de Provence (fenêtres, lampadaires), montrées la nuit seulement', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page, { map: 'provence', altitudeFt: 3000 });
    // (nuage construit après les routes : bâtiments et routes réels, OpenStreetMap)
    await simWait(page, () => (window.__sim.night.landscape().city ?? 0) > 0, null, { sim: 120 });
    const day = await page.evaluate(() => window.__sim.night.landscape());
    expect(day.city, 'fenêtres et lampadaires de toute l\'emprise (plafond de 120 000 hors iPhone)').toBe(120000);
    expect(day.cityShown).toBe(false);
    await page.evaluate(() => window.__sim.setWeather('nuit'));
    expect((await page.evaluate(() => window.__sim.night.landscape())).cityShown).toBe(true);
    await waitSimSeconds(page, 2);
    await page.evaluate(() => window.__sim.setWeather('jour'));
    expect((await page.evaluate(() => window.__sim.night.landscape())).cityShown).toBe(false);
    expect(errors).toEqual([]);
});
