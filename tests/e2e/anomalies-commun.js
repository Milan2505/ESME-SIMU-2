// Banc commun des tests du diagnostic en temps réel (anomalies.spec.js, anomalies-vol.spec.js) : partie lancée par les
// vrais menus, Cessna placé en vol (comme un départ en vol), pilote automatique KAP 140 engagé en mode cap.
import { simWait, waitPhase, waitStarted } from './sim-time.js';

// query : paramètres en plus de test=1 (qualite, relais, proposer…) ; inFlight faux : avion laissé au départ (au sol,
// arrêté), sans placement en vol ni pilote automatique
export async function startFlight(page, { map = 'campagne', query = '', altitudeFt = 4500, inFlight = true } = {}) {
    await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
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
    if (!inFlight) return;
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
        return;
    }
    await simWait(page, () => window.__sim.state.autopilot?.ready, null, { sim: 60 });
    await page.evaluate(() => {
        window.__sim.avionics.hdgBug = 90;
        window.__sim.kapPress('ap');
        window.__sim.kapPress('hdg');
    });
    await simWait(page, () => window.__sim.state.autopilot?.engaged, null, { sim: 10 });
}

// Anomalies notées, en texte court (messages d'échec)
export const describeEntries = (entries) => entries.map((e) => `${e.type} (${e.gravite}, ×${e.fois}) ${JSON.stringify(e.valeurs)}`).join(' ; ');
