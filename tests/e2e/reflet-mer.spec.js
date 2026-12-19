// Reflet du soleil sur la mer (carte Mer, js/Terrain.js, _waterMaterial) : balayage de CHAQUE point de l'image en lumière
// linéaire (window.__sim.anomalies.scanImage : passe de la sonde OutputProbe.js, avant la passe finale), soleil bas face à
// la caméra (le reflet est alors dans le champ, sous l'horizon), préréglages Bas et Ultra, à 3 000 ft et à 300 ft.
// Attendu : aucun point NaN ni infini, luminance bornée (sous le maximum des demi-flottants, 65 504). Le 03/12/2026, un NaN
// d'une seule case de la vignette avait été relevé une fois sur la carte Mer en Bas (diagnostic en temps réel).
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { waitSimSeconds } from './sim-time.js';

const ELEVATIONS = [1, 3, 6, 10, 20, 35];   // hauteur du soleil (°)
const HEIGHTS_FT = [3000, 300];

for (const preset of ['bas', 'ultra']) {
    test(`mer, ${preset} : reflet du soleil bas sans NaN ni infini (chaque point de l'image)`, async ({ page }) => {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await startFlight(page, { map: 'mer', query: `&qualite=${preset}`, altitudeFt: 3000 });
        expect(await page.evaluate(() => window.__sim.preset)).toBe(preset);
        // Aucune pièce éclairée à normale nulle : normalize(0) donne NaN au point de l'image qui tombe sur ce sommet (nervures
        // d'emplanture du Cessna avant le 03/12/2026 : un point NaN de temps en temps, sur l'aile, en vue extérieure)
        const zeroNormals = await page.evaluate(() => {
            const out = [];
            window.esmeDebug.scene.traverse((o) => {
                const n = o.geometry?.attributes?.normal, materials = [o.material].flat();
                if (!o.isMesh || !n || materials.every((m) => !m || m.isMeshBasicMaterial || m.isShaderMaterial)) return;
                let zero = 0;
                for (let i = 0; i < n.count; i++) if (n.getX(i) === 0 && n.getY(i) === 0 && n.getZ(i) === 0) zero++;
                if (zero) { const names = []; for (let q = o; q; q = q.parent) if (q.name) names.push(q.name); out.push(`${names.join(' < ') || o.type} : ${zero} / ${n.count}`); }
            });
            return out;
        });
        expect(zeroNormals, 'pièces à normale nulle').toEqual([]);
        const report = [];
        for (const feet of HEIGHTS_FT) {
            await page.evaluate((ft) => window.__sim.placeInFlight({ altitudeFt: ft, speedKt: 100, headingDeg: 90 }), feet);
            // (pilote de test : altitude tenue autour de celle du moment)
            await page.evaluate(() => { window.__testTarget = window.__sim.state.altitude; });
            await waitSimSeconds(page, 2);
            for (const elevation of ELEVATIONS) {
                // Soleil dans l'axe de la caméra, à la hauteur voulue (ciel et éclairage recalculés)
                await page.evaluate((el) => {
                    const { graphics, camera } = window.esmeDebug;
                    const d = camera.getWorldDirection(camera.position.clone());
                    const azimuth = Math.atan2(d.x, d.z) * 180 / Math.PI;
                    const sky = graphics.sky?.material?.uniforms;
                    graphics.setAtmosphere({ elevation: el, azimuth, turbidity: sky?.turbidity.value ?? 1.8, mie: 10, rayleigh: sky?.rayleigh.value ?? 1 }, undefined, graphics.sunStrength);
                }, elevation);
                await waitSimSeconds(page, 1);
                // 8 images (vagues qui bougent) : le pire de chacune
                let worst = { nan: 0, inf: 0, aberrant: 0, peak: 0 };
                for (let i = 0; i < 8; i++) {
                    const scan = await page.evaluate(() => window.__sim.anomalies.scanImage());
                    if (scan.nan + scan.inf > worst.nan + worst.inf || (!worst.where && scan.peak > worst.peak)) worst = scan;
                    worst = { ...worst, peak: Math.max(worst.peak, scan.peak) };
                }
                report.push({ ft: feet, soleil: elevation, ...worst });
            }
        }
        console.log(`mer ${preset} : ${report.map((r) => `${r.ft} ft, soleil ${r.soleil}° : NaN ${r.nan}, infini ${r.inf}, aberrant ${r.aberrant}, crête ${r.peak.toFixed(1)}${r.where?.length ? ` en ${JSON.stringify(r.where)}` : ''}`).join(' ; ')}`);
        for (const r of report) {
            expect(r.nan, `NaN à ${r.ft} ft, soleil ${r.soleil}°`).toBe(0);
            expect(r.inf, `infini à ${r.ft} ft, soleil ${r.soleil}°`).toBe(0);
            expect(r.aberrant, `valeur aberrante à ${r.ft} ft, soleil ${r.soleil}°`).toBe(0);
            expect(r.width * r.height, 'image entière balayée').toBeGreaterThan(100_000);
        }
        // (sonde de la vignette d'accord avec le balayage : ni NaN ni valeur aberrante relevés ; dernières images relues
        // d'abord, la vignette étant lue par groupes de 32 : US-157)
        await page.evaluate(() => window.__sim.anomalies.probeFlush());
        const output = await page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'sortie-nan' || e.type === 'sortie-aberrante'));
        expect(output.map((e) => e.type)).toEqual([]);
        expect(errors).toEqual([]);
    });
}
