// iPhone (WebKit, profil iPhone 13 : projet 'webkit-iphone' de playwright.config.js, banc webkit-iphone.js). Sur iPhone,
// WebKit tue sans erreur JavaScript l'onglet qui dépasse sa limite de mémoire (« Un problème est survenu de manière
// répétée ») : ce test joue le parcours d'un joueur et relève à chaque étape la mémoire calculée par le jeu lui-même
// (window.__sim.memory : MemoryInventory.js, chaque allocation WebGL, canvas 2D et son décodé comptés), contre le budget
// iPhone (IPHONE_BUDGET). Chargement, menu, carte, hangar, départ et vol du C172 puis du F-15 (5 min de vol en tout, en
// temps simulé, accéléré), retour au hangar, changement de carte (rechargement de la page), hangar de la nouvelle carte.
// Aucune perte du contexte WebGL tolérée, aucune erreur de page. Relevé joint au rapport (memoire-iphone.json).
// Carte « Provence » (lot 7, second test) : chargement de la carte (relief et sol réels), départ du C172 à LFMA et vol,
// départ du F-15 et vol, chaque étape sous le même budget (relevé : memoire-iphone-provence.json).
// Carte « Provence » au préréglage Moyen (US-184, troisième test) : rapport de pixels imposé à 1,5, F-15 en vol réaliste
// (pilote commun), puis R44 ; poste « cibles de rendu et tampon d'affichage » sous ses 32 Mo à chaque étape
// (relevé : memoire-iphone-provence-moyen.json).
import { test, expect } from '@playwright/test';
import { LOADING, waitPhase, waitSimSeconds, waitStarted } from './sim-time.js';
import { iphoneInit } from './webkit-iphone.js';
import { volRealiste, texteResume } from '../helpers/vol-realiste.js';

const MB = 1048576;
const FLIGHT = { c172: 150, f15: 150 };   // s de temps simulé : 5 min de vol en tout

// Banc du parcours : page iPhone sans réseau, relevé de la mémoire à chaque étape (check), départ et vol (departAndFly).
// postes : postes du budget jugés (tous par défaut) ; pixelRatio : rapport de pixels exigé à chaque relevé (aucun par défaut)
async function iphoneRun(page, context, testInfo, report = 'memoire-iphone.json', { postes = null, pixelRatio = null } = {}) {
    await context.addInitScript(iphoneInit);
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror : ${error.message}`));
    page.on('crash', () => errors.push('page plantée'));
    // Aucun réseau : tout vient du serveur local (les adresses blob: des textures des GLB passent aussi par ici)
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    const sim = (expression, arg) => page.evaluate(expression, arg);
    // (clics par le DOM : sur l'écran tactile émulé, un vrai toucher dépend de la mise en page du téléphone)
    const click = (selector) => page.evaluate((s) => document.querySelector(s).click(), selector);

    const steps = [];
    async function check(step) {
        const r = await sim(() => ({ memory: window.__sim.memory(), over: window.__sim.overBudget(), lost: window.__sim.contextEvents.slice(),
            phase: window.__sim.phase, aircraft: window.__sim.aircraftType, map: window.__sim.map, detail: window.__sim.memoryDetail(6),
            pixelRatio: window.__sim.graphicsCaps().pixelRatio }));
        const mb = Object.fromEntries(Object.entries(r.memory).map(([k, v]) => [k, Math.round(v / MB * 10) / 10]));
        steps.push({ step, phase: r.phase, aircraft: r.aircraft, map: r.map, pixelRatio: r.pixelRatio, mb, plusGros: r.detail });
        console.log(`[iPhone] ${step.padEnd(28)} ${String(mb.total).padStart(6)} Mo  textures ${mb.textures} · géom ${mb.geometries} · RT ${mb.renderTargets}`
            + ` · affichage ${mb.drawingBuffer} · canvas ${mb.canvas2d} · sons ${mb.audio} · voix ${mb.voices} · rapport ${r.pixelRatio}`);
        await testInfo.attach(report, { body: JSON.stringify(steps, null, 1), contentType: 'application/json' }).catch(() => {});
        expect(r.lost, `${step} : aucune perte du contexte WebGL`).toEqual([]);
        if (r.over.length) console.log(`[iPhone] plus gros éléments : ${JSON.stringify(r.detail)}`);
        if (pixelRatio !== null) expect(r.pixelRatio, `${step} : rapport de pixels imposé`).toBe(pixelRatio);
        const over = postes ? r.over.filter((o) => postes.includes(o.poste)) : r.over;
        expect(over.map((o) => `${o.poste} ${Math.round(o.octets / MB * 10) / 10} Mo > ${Math.round(o.max / MB)} Mo`), `${step} : sous le budget iPhone`).toEqual([]);
        expect(errors, `${step} : aucune erreur de page`).toEqual([]);
    }
    async function chooseAircraft(type) {
        if (await sim(() => window.__sim.aircraftType) === type) return;
        await click(`#hangar-avions [data-avion="${type}"]`);
        await page.waitForFunction((a) => window.__sim.aircraftType === a && !document.querySelector('#hangar-avions button:disabled'), type, { timeout: LOADING, polling: 250 });
    }
    async function departAndFly(type) {
        await chooseAircraft(type);
        await click('#hangar-partir');
        await waitPhase(page, 'depart');
        await check(`départ ${type}`);
        await click('#depart-liste button');
        await waitPhase(page, 'vol');
        await sim(() => { window.__sim.setTimeScale(16); window.__sim.setThrottle(1); });
        // Vol relevé toutes les 50 s simulées
        for (let t = 0; t < FLIGHT[type]; t += 50) {
            await waitSimSeconds(page, Math.min(50, FLIGHT[type] - t));
            await check(`vol ${type} ${Math.min(t + 50, FLIGHT[type])} s`);
        }
        await sim(() => window.__sim.setTimeScale(1));
        await click('#retour-hangar');
        await waitPhase(page, 'hangar');
        await check(`hangar après ${type}`);
    }
    return { sim, click, check, chooseAircraft, departAndFly };
}

test('iPhone : parcours complet sous le budget mémoire, sans perte de contexte', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-iphone', 'parcours iPhone : projet webkit-iphone seulement');
    const { sim, click, check, departAndFly } = await iphoneRun(page, context, testInfo);
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    // Tout ce qui se charge derrière le menu (avion, aérodromes, sons, instruments) : relevé une fois tout prêt
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    expect(await sim(() => document.documentElement.classList.contains('telephone')), 'reconnu comme téléphone (Device.js)').toBe(true);
    const caps = await sim(() => window.__sim.graphicsCaps());
    console.log(`[iPhone] rendu : ${JSON.stringify(caps)}`);
    expect(caps.maxSamples, 'MSAA plafonné sur iPhone').toBeLessThanOrEqual(2);
    expect(caps.skyCube, 'cubemap du ciel réduite sur iPhone').toBe(256);
    await check('menu (chargement fini)');

    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await check('choix de la carte');
    await click('#carte-liste button[data-carte="campagne"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await check('hangar');

    await departAndFly('c172');
    await departAndFly('f15');

    // Changement de carte : retour au menu, autre carte (la page se recharge : tout est rendu), hangar de la Ville
    await click('#hangar-menu');
    await waitPhase(page, 'menu');
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="ville"]');
    await Promise.all([page.waitForNavigation({ waitUntil: 'load', timeout: LOADING }), click('#carte-continuer')]);
    // (la page rechargée reprend d'elle-même le vol libre : choix de l'aérodrome de la nouvelle carte)
    await page.waitForFunction(() => window.esmeStarted === true, null, { timeout: LOADING, polling: 250 });
    await waitPhase(page, 'aerodrome');
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    expect(await sim(() => window.__sim.map)).toBe('ville');
    await check('Ville : après rechargement');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await check('Ville : hangar');
});

// Carte « Provence » (lot 7) : choisie au menu (rechargement de la page), relief et sol réels téléchargés ; C172 au départ
// de LFMA puis F-15, vols de 2 min 30 s chacun : chaque étape sous le budget iPhone, sans perte de contexte
test('iPhone : carte Provence (chargement, C172 et F-15 au départ de LFMA) sous le budget mémoire', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-iphone', 'parcours iPhone : projet webkit-iphone seulement');
    const { sim, click, check, departAndFly } = await iphoneRun(page, context, testInfo, 'memoire-iphone-provence.json');
    await page.goto('/?test=1&carte=campagne');
    await waitStarted(page);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    await check('Campagne : menu');
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="provence"]');
    await Promise.all([page.waitForNavigation({ waitUntil: 'load', timeout: LOADING }), click('#carte-continuer')]);
    await page.waitForFunction(() => window.esmeStarted === true, null, { timeout: LOADING, polling: 250 });
    await waitPhase(page, 'aerodrome');
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    expect(await sim(() => window.__sim.map)).toBe('provence');
    expect(await sim(() => window.__sim.provence?.loaded), 'relief et sol réels chargés').toBe(true);
    await check('Provence : après chargement');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await check('Provence : hangar LFMA');
    await departAndFly('c172');
    await departAndFly('f15');
});

// Carte « Provence » au préréglage Moyen, rapport de pixels imposé à 1,5 (US-184, critères relus par Milan le 23/12/2026 :
// le cas d'un iPhone qui tient sa cadence ; le banc WebKit logiciel, ~10 i/s, ferait descendre la résolution automatique à
// son plancher, 1,0, où les cibles liées à la taille de l'image pèsent 2,25 fois moins). Poste jugé : « cibles de rendu et
// tampon d'affichage » (32 Mo, IPHONE_BUDGET inchangé) ; le total en Moyen (≤ 400 Mo au départ du R44 après le F-15) est le
// critère d'US-177. Avant US-184 : 53,4 Mo au menu et 59,3 Mo en vol au rapport 1,5 (ombres de 1024 du soleil et de l'avion,
// MSAA 2, profondeurs des cubes du ciel et du ping-pong du PMREM : voir la carte US-184) ; ombre fine coupée : 22,1 et
// 28,1 ; ombre fine à 512 (décision de Milan du 23/12/2026) : ~29,6 calculé en vol. Sur iPhone, seules les coupes
// acceptées par Milan : MSAA coupé, ombre du soleil et ombre fine de l'avion à 512 en Moyen (nuages volumiques gardés à un
// point par pixel CSS) ; gains invisibles (tous les appareils) : cubes sans profondeur, ping-pong du PMREM libéré,
// profondeur des ombres en 16 bits. Préréglage demandé : Haut, que l'iPhone plafonne à Moyen (décision de Milan du
// 23/12/2026, Settings.js maxPreset). Vol : le vol réaliste du pilote commun (tests/helpers/vol-realiste.js), décollage
// de LFMA, 120 s de temps simulé à ×4, relevé toutes les 20 s ; puis hangar, R44 choisi, départ
test('iPhone : carte Provence au préréglage Moyen, rapport de pixels 1,5, F-15 en vol réaliste puis R44 : cibles de rendu sous 32 Mo', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-iphone', 'parcours iPhone : projet webkit-iphone seulement');
    const RATIO = 1.5;
    const { sim, click, check, chooseAircraft } = await iphoneRun(page, context, testInfo, 'memoire-iphone-provence-moyen.json', { postes: ['renderTargets'], pixelRatio: RATIO });
    await page.goto('/?test=1&carte=provence&qualite=haut');
    await waitStarted(page);
    // (résolution fixe : celle que choisirait un joueur, même chemin que le réglage « Résolution » ; la résolution
    // automatique ne la change plus)
    await sim((ratio) => window.esmeDebug.graphics.setResolution(ratio), RATIO);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    expect(await sim(() => window.__sim.map)).toBe('provence');
    expect(await sim(() => window.__sim.preset), 'Haut demandé, Moyen appliqué : iPhone plafonné à Moyen').toBe('moyen');
    expect(await sim(() => window.__sim.settings.notice)).toMatch(/limité à Moyen sur votre téléphone/);
    expect(await sim(() => window.__sim.settings.presetChoices().find(([key]) => key === 'ultra')[1])).toBe('Ultra (limité à Moyen sur votre téléphone)');
    await check('Provence Moyen : menu');
    // Coupes acceptées sur iPhone, et seulement elles (Moyen : MSAA 2 et ombres 1024 demandés)
    const caps = await sim(() => window.__sim.graphicsCaps());
    console.log(`[iPhone] rendu : ${JSON.stringify(caps)}`);
    expect(caps.detailShadow, 'ombre fine de l\'avion gardée sur iPhone').toBe(true);
    expect(caps.detailShadowSize, 'ombre fine de l\'avion à 512 en Moyen sur iPhone').toBe(512);
    expect(caps.sceneSamples, 'MSAA coupé en Moyen sur iPhone').toBe(0);
    expect(caps.sunShadowSize, 'ombre du soleil à 512 en Moyen sur iPhone').toBe(512);
    expect(caps.skyCubeDepth, 'cubemap du ciel sans profondeur').toBe(false);
    expect(caps.cloudScale, 'nuages volumiques à un point par pixel CSS (demi-résolution refusée)').toBeCloseTo(1 / RATIO, 5);
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="provence"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await check('Provence Moyen : hangar LFMA');
    await chooseAircraft('f15');
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await check('départ f15');
    // (départ en piste, comme ouvrirPartieF15 : le pilote décolle)
    await sim(() => {
        const buttons = [...document.querySelectorAll('#depart-liste button')];
        (buttons.find((b) => /Piste/.test(b.textContent)) ?? buttons[0]).click();
    });
    await waitPhase(page, 'vol');
    const vol = await volRealiste(page, { duree: 120, vitesseTemps: 4, intervalleReleve: 20,
        releve: (_, ligne) => check(`f15 vol réaliste : ${ligne.phase}, t ${Math.round(ligne.t)} s, ${Math.round(ligne.agl)} m sol`) });
    await check('f15 fin du vol réaliste');
    testInfo.annotations.push({ type: 'vol réaliste', description: texteResume(vol.resume) });
    expect(vol.resume.crash, 'vol réaliste sans crash').toBe(false);
    await sim(() => window.__sim.setTimeScale(1));
    await click('#retour-hangar');
    await waitPhase(page, 'hangar');
    await check('hangar après f15');
    await chooseAircraft('r44');
    await check('r44 choisi après le f15');
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await check('départ r44 après le f15');
});
