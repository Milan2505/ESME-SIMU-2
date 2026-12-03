// Diagnostic continu (AnomalyMonitor, erreur-webgl : gl.getError toutes les 5 s, simulator.js) et erreur WebGL
// INVALID_VALUE (1281) en Ultra quand le soleil change plusieurs fois (relevée de temps en temps le 03/12/2026 par
// e2e/reflet-mer.spec.js, appel fautif non trouvé). Cartes Mer et Campagne, préréglage Ultra : 4 tours de 6 hauteurs du
// soleil face à la caméra. Attendu :
// - chaque erreur WebGL que Chromium écrit dans la console (« GL_INVALID_VALUE », « WebGL: INVALID_VALUE ») est relevée par
//   le diagnostic (entrée erreur-webgl, code 1281, comptée dans fois) ;
// - une INVALID_VALUE provoquée exprès au milieu (gl.pixelStorei(PACK_ALIGNMENT, 3)) est relevée dans les 5 s qui suivent,
//   pendant les changements du soleil (rien d'autre ne lit gl.getError avant le diagnostic) ;
// - aucune erreur WebGL due au jeu (sans celle provoquée) : le relevé dit lesquelles et la fonction de WebGL en cause.
import { test, expect } from '@playwright/test';
import { startFlight } from './anomalies-commun.js';
import { waitSimSeconds } from './sim-time.js';

const ELEVATIONS = [1, 3, 6, 10, 20, 35];
const INVALID_VALUE = 1281;

// Erreurs erreur-webgl de code 1281 relevées (fois compris)
const counted = (page) => page.evaluate((code) => window.__sim.anomalies.entries
    .filter((e) => e.type === 'erreur-webgl' && e.valeurs.code === code).reduce((n, e) => n + e.fois, 0), INVALID_VALUE);

async function turnSun(page, rounds) {
    for (let round = 0; round < rounds; round++) {
        for (const elevation of ELEVATIONS) {
            await page.evaluate((el) => {
                const { graphics, camera } = window.esmeDebug;
                const d = camera.getWorldDirection(camera.position.clone());
                const sky = graphics.sky?.material?.uniforms;
                graphics.setAtmosphere({ elevation: el, azimuth: Math.atan2(d.x, d.z) * 180 / Math.PI, turbidity: sky?.turbidity.value ?? 1.8,
                    mie: 10, rayleigh: sky?.rayleigh.value ?? 1 }, undefined, graphics.sunStrength);
            }, elevation);
            await waitSimSeconds(page, 0.5);
        }
    }
}

for (const map of ['mer', 'campagne']) {
    test(`${map}, ultra : soleil changé plusieurs fois, chaque erreur WebGL relevée par le diagnostic`, async ({ page }) => {
        const glLog = [];
        page.on('console', (m) => { if (/INVALID_|GL_INVALID|WebGL: /.test(m.text())) glLog.push(m.text().slice(0, 300)); });
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await startFlight(page, { map, query: '&qualite=ultra', altitudeFt: 3000 });
        expect(await page.evaluate(() => window.__sim.preset)).toBe('ultra');
        // (le diagnostic lit gl.getError toutes les THRESHOLDS.webgl.every s, en temps réel)
        const every = await page.evaluate(() => window.__sim.anomalies.thresholds.webgl.every);
        const settle = () => page.waitForTimeout(every * 1000 + 1500);
        await turnSun(page, 2);
        await settle();
        const fromGame = await counted(page);
        const consoleGame = glLog.filter((m) => /INVALID_VALUE/.test(m)).length;
        // Erreur provoquée, puis encore des changements du soleil
        await page.evaluate(() => { const gl = window.esmeDebug.renderer.getContext(); gl.pixelStorei(gl.PACK_ALIGNMENT, 3); });
        await turnSun(page, 2);
        await settle();
        const after = await counted(page);
        const entries = await page.evaluate(() => window.__sim.anomalies.entries.filter((e) => e.type === 'erreur-webgl'));
        glLog.length && test.info().annotations.push({ type: 'console WebGL', description: glLog.slice(0, 20).join('\n') });
        console.log(`${map} ultra : INVALID_VALUE du jeu relevées ${fromGame} (console : ${consoleGame}), après l'erreur provoquée ${after} ; entrées ${JSON.stringify(entries.map((e) => ({ code: e.valeurs.code ?? e.valeurs.message, fois: e.fois })))}${glLog.length ? `\n  console : ${glLog.slice(0, 8).join('\n  ')}` : ''}`);
        // Chaque INVALID_VALUE écrite par Chromium avant l'erreur provoquée est relevée (Chromium en écrit au plus une par
        // appel fautif ; le diagnostic, au moins une par période de lecture où il y en a eu)
        if (consoleGame > 0) expect(fromGame, 'erreurs du jeu relevées par le diagnostic').toBeGreaterThan(0);
        expect(after, 'erreur provoquée relevée').toBeGreaterThan(fromGame);
        // Le jeu lui-même : aucune erreur WebGL
        expect(fromGame, `INVALID_VALUE du jeu (console : ${glLog.slice(0, 3).join(' | ')})`).toBe(0);
        expect(errors).toEqual([]);
    });
}
