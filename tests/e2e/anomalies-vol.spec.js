// Diagnostic en temps réel : aucune fausse alerte sur 10 min de vol normal, par carte et par préréglage
// (npm run test:anomalies, playwright.anomalies.config.js ; pas dans check:full : 20 vols de 10 min en temps réel, ~75 min).
// Cessna placé en vol, pilote automatique KAP 140 en mode cap, un virage de 90° par minute ; temps réel (×1) : les
// détecteurs de performance (images, i/s, tâches longues, fuite de mémoire) ne jugent qu'à cette vitesse. Attendu :
// aucune anomalie de gravité alerte ou grave ; les informations (image de plus de 50 ms sur un poste qui fait tourner
// trois simulateurs) sont comptées et affichées, pas refusées.
import { test, expect } from '@playwright/test';
import { startFlight, describeEntries, alertsAfter } from './anomalies-commun.js';
import { waitSimSeconds } from './sim-time.js';

const MAPS = { campagne: 4500, ville: 4500, mer: 3000, provence: 6500 };
const PRESETS = ['tresbas', 'bas', 'moyen', 'haut', 'ultra'];
const MINUTES = Number(process.env.ESME_ANOMALIES_MINUTES ?? 10);

for (const [map, altitudeFt] of Object.entries(MAPS)) {
    for (const preset of PRESETS) {
        test(`${map}, ${preset} : ${MINUTES} min de vol sans fausse alerte`, async ({ page }, testInfo) => {
            const errors = [];
            page.on('pageerror', (error) => errors.push(error.message));
            const t0 = await startFlight(page, { map, query: `&qualite=${preset}`, altitudeFt });
            let heading = 90;
            for (let minute = 0; minute < MINUTES; minute++) {
                await waitSimSeconds(page, 60);
                heading = (heading + 90) % 360;
                await page.evaluate((h) => { window.__sim.avionics.hdgBug = h; }, heading);
                const state = await page.evaluate(() => window.__sim.state);
                expect(state.crashed, `crash à la minute ${minute + 1}`).toBe(false);
                // (toujours en vol : un avion remis au départ après un crash, posé sur le pont, ne vole plus)
                expect(state.onGround, `au sol à la minute ${minute + 1}`).toBe(false);
                expect(state.altitude, `altitude à la minute ${minute + 1}`).toBeGreaterThan(altitudeFt * 0.3048 * 0.6);
            }
            const entries = await page.evaluate(() => window.__sim.anomalies.entries);
            const cost = await page.evaluate(() => window.__sim.anomalies.cost());
            const info = entries.filter((e) => e.gravite === 'info');
            console.log(`${map} ${preset} : ${entries.length} anomalie(s), dont ${info.length} information(s) ${describeEntries(info)} ; coût ${cost.total.toFixed(3)} ms/image`);
            // (depuis la mise en vol ; gels toujours jugés ici : temps réel, carte graphique, US-135)
            const alerts = await alertsAfter(page, testInfo, t0, { judgeFreezes: true });
            expect(alerts, describeEntries(alerts)).toEqual([]);
            expect(errors).toEqual([]);
        });
    }
}
