// Banc commun des tests du diagnostic en temps réel (anomalies.spec.js, anomalies-vol.spec.js) : partie lancée par les
// vrais menus, Cessna placé en vol (comme un départ en vol), pilote automatique KAP 140 engagé en mode cap.
// Rend la marque t0 posée après la mise en vol (gels provoqués de anomalies-gel.spec.js ; « aucune alerte » : toute la session, voir alertsAfter).
import { simWait, waitPhase, waitStarted } from './sim-time.js';
import { alertsOf, loadedBench, BENCH_TYPES } from '../helpers/anomalies.js';
import { iphoneInit } from './webkit-iphone.js';

// query : paramètres en plus de test=1 (qualite, relais, proposer…) ; inFlight faux : avion laissé au départ (au sol,
// arrêté), sans placement en vol ni pilote automatique
export async function startFlight(page, { map = 'campagne', query = '', altitudeFt = 4500, inFlight = true } = {}) {
    // (WebKit de Playwright sous Windows : aucun Web Audio, « new Context() » en erreur-js ; contexte factice de
    // webkit-iphone.js, sans écran tactile : appareil « ordinateur » gardé)
    if (page.context().browser()?.browserType().name() === 'webkit') await page.context().addInitScript(iphoneInit, { touch: false });
    // (aucun réseau : tout vient du serveur local ; WebKit fait aussi passer ici les adresses blob: des textures,
    // laissées passer comme dans iphone.spec.js et f15-postcombustion.spec.js : sinon chargement en échec sous WebKit)
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    await page.goto(`/?test=1${query}`);
    await waitStarted(page);
    await page.click('#mp-vol-libre');
    await page.click(`#carte-liste button[data-carte="${map}"]`);
    await page.click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await page.click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await page.click('#hangar-avions [data-avion="c172"]');
    await page.click('#hangar-partir');
    await waitPhase(page, 'depart');
    await page.click('#depart-liste button');
    await waitPhase(page, 'vol');
    if (!inFlight) return markAnomalies(page);
    await page.evaluate((ft) => window.__sim.placeInFlight({ altitudeFt: ft, speedKt: 100, headingDeg: 90 }), altitudeFt);
    // Carte Mer : modèle simplifié, sans KAP 140 (modèle réaliste seulement) : pilote de test dans la page, à chaque pas de
    // physique (ailes à plat, altitude tenue)
    if (map === 'mer') {
        await page.evaluate(() => {
            const controls = window.__sim.controls, before = controls.beforeTick;
            // (altitude tenue : celle du placement, ou window.__testTarget posée par un test)
            const start = window.__sim.state.altitude;
            controls.beforeTick = (dt) => {
                before?.(dt);
                const st = window.__sim.state, clamp = (v, m) => Math.max(-m, Math.min(m, v));
                window.__sim.setInput({ roll: clamp(-st.roll * 2, 0.5), pitch: clamp(0.05 - st.verticalSpeed * 0.05 - (st.altitude - (window.__testTarget ?? start)) * 0.002, 0.3) });
            };
        });
        return markAnomalies(page);
    }
    await simWait(page, () => window.__sim.state.autopilot?.ready, null, { sim: 60 });
    await page.evaluate(() => {
        window.__sim.avionics.hdgBug = 90;
        window.__sim.kapPress('ap');
        window.__sim.kapPress('hdg');
    });
    await simWait(page, () => window.__sim.state.autopilot?.engaged, null, { sim: 10 });
    return markAnomalies(page);
}

// Marque t0 du diagnostic (s, horloge du moniteur : performance.now / 1000 de la page), à poser après la mise en vol
export const markAnomalies = (page) => page.evaluate(() => performance.now() / 1000);

// Banc chargé (tests/helpers/anomalies.js : SwiftShader ou plusieurs simulateurs à la fois)
export const loaded = (testInfo) => loadedBench({ workers: testInfo.config.workers });

// Alertes et graves du diagnostic sur toute la session (tests/helpers/anomalies.js) ; gels et cadence basse (US-155) du banc chargé laissés de côté
// (écrits dans la sortie), sauf judgeFreezes (npm run test:anomalies : temps réel, tous les gels jugés)
export async function alertsAfter(page, testInfo, { judgeFreezes = false } = {}) {
    const entries = await page.evaluate(() => window.__sim.anomalies.entries);
    const gel = judgeFreezes || !loaded(testInfo);
    const set = alertsOf(entries).filter((e) => !gel && BENCH_TYPES.includes(e.type));
    if (set.length) console.log(`gels et cadence basse du banc chargé, laissés de côté : ${describeEntries(set)}`);
    return alertsOf(entries, { gel });
}

// Anomalies notées, en texte court (messages d'échec)
export const describeEntries = (entries) => entries.map((e) => `${e.type} (${e.gravite}, ×${e.fois}) ${JSON.stringify(e.valeurs)}`).join(' ; ');

// Message d'échec d'une alerte inattendue (US-010, 15/12/2026) : les entrées, puis, s'il y a un « pas-manques », ce que
// le jeu a relevé lui-même autour (esmeFreezes, js/sim/FreezeRecorder.js : à-coups de plus de 100 ms et tâches longues,
// secondes depuis l'ouverture de la page comme t). Départage la cause sans rejouer : « image » (temps passé dans la boucle
// du jeu, par partie : rendu, vol…) = gel du jeu ; « horsImage » sans tâche longue = la page n'a pas tourné entre deux
// images (navigateur ou poste tenus ailleurs : charge extérieure). Les relevés des échecs de 2026 étaient perdus
// (traces écrasées par les rejeux), d'où ce message
export async function explainEntries(page, entries) {
    const text = describeEntries(entries);
    const missed = entries.filter((e) => e.type === 'pas-manques');
    if (!missed.length) return text;
    const from = Math.min(...missed.map((e) => e.t)) - 60, to = Math.max(...missed.map((e) => e.derniere)) + 1;
    const freezes = await page.evaluate(() => window.esmeFreezes?.() ?? null).catch(() => null);
    if (!freezes) return `${text} ; à-coups illisibles`;
    const near = (list) => list.filter((a) => a.at >= Math.floor(from) && a.at <= Math.ceil(to));
    const coups = near(freezes.aCoups).map((a) => `${a.at} s : image ${a.image} ms, hors image ${a.horsImage} ms${a.parts.length ? ` (${a.parts.join(', ')})` : ''}`);
    const longues = near(freezes.tachesLongues).map((a) => `${a.at} s : ${a.ms} ms`);
    return `${text} ; pas-manques à t = ${missed.map((e) => `${e.t}-${e.derniere} s`).join(', ')} ; à-coups : ${coups.join(' ; ') || 'aucun'} ; tâches longues : ${longues.join(' ; ') || 'aucune'}`;
}
