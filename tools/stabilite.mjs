// Diagnostic du clignotement sur la vraie carte graphique (chantier « rendu réaliste ») : caméra fixe 10 s puis vol en
// ligne droite 10 s (100 kt, 600 ft), image relevée à chaque image (tests/e2e/stabilite-sonde.js), en coupant les
// nouveaux effets un par un dans la même page : exposition automatique, nuages volumiques (reprojection temporelle),
// ombre du relief (cascade lointaine), IBL recalculé, occlusion ambiante, table du ciel (atmosphère).
//   node tools/stabilite.mjs [--preset=ultra] [--gpu=intel] [--carte=campagne] [variante...]
import { serve, open, gamePage, ROOT, LAUNCH, CONTEXT } from './mesure-commun.mjs';
import { startFlight } from './captures.mjs';
import { installStabilityProbe, startProbe, stopProbe, analyse } from '../tests/e2e/stabilite-sonde.js';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const preset = option('preset') ?? 'ultra', map = option('carte') ?? 'campagne';
if (option('gpu') === 'intel') LAUNCH.args.push('--force_low_power_gpu');
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

// Variantes : ce qu'on coupe (dans la page, sans recharger)
const VARIANTS = {
    tout: '',
    'sans-exposition': 'g.exposure.enabled = false; g.final.uniforms.uAutoExposure.value = 0;',
    'sans-nuages3d': "d.clouds.setStyle('leger', g.setCloudLevel?.('leger') ?? false);",
    'sans-relief': 'd.terrain.updateReliefShadow = function () { this._reliefShadow.box.value.w = 0; };',
    'sans-ibl': 'g.environment.update = () => null; d.scene.environment = null;',
    'sans-ao': 'g.ao.enabled = false; g.final.uniforms.uAO.value = 0;',
    'sans-atmosphere': "g.setAtmosphereLevel('coupe');",
};
const chosen = args.filter((a) => !a.startsWith('--'));
const list = chosen.length ? chosen : Object.keys(VARIANTS);

const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    await installStabilityProbe(page);
    await startFlight(page, server, map, preset);
    for (const name of list) {
        // (chaque variante dans une page neuve : les coupures ne s'additionnent pas)
        if (name !== list[0]) await startFlight(page, server, map, preset);
        await page.evaluate(({ code }) => {
            const d = window.esmeDebug, g = d.graphics, controls = d.controls;
            new Function('d', 'g', code)(d, g);
            const rw = d.airport.runways[0], ground = d.terrain.heightAt(rw.threshold.x, rw.threshold.z);
            const mid = { x: rw.threshold.x + rw.direction.x * rw.length / 2, z: rw.threshold.z + rw.direction.z * rw.length / 2 };
            const state = window.__stabFlight = { moving: false, s: 0 };
            const put = (dt) => {
                if (state.moving) state.s += 51.4 * dt;
                const m = controls.model;
                m.object.position.set(mid.x - rw.direction.x * (3000 - state.s), ground + 183, mid.z - rw.direction.z * (3000 - state.s));
                m.object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -rw.heading * Math.PI / 180);
                m.onGround = false;
                m.velocity.set(rw.direction.x * (state.moving ? 51.4 : 0.01), 0, rw.direction.z * (state.moving ? 51.4 : 0.01));
                m._angularVelocity?.set(0, 0, 0);
            };
            const after = controls.__stabAfter ??= controls.afterTick;
            controls.afterTick = (dt) => { after?.(dt); put(dt); };
        }, { code: VARIANTS[name] });
        await page.waitForTimeout(4000);
        await startProbe(page);
        await page.waitForTimeout(10000);
        const fixed = analyse(await stopProbe(page));
        await page.evaluate(() => { window.__stabFlight.moving = true; });
        await startProbe(page);
        await page.waitForTimeout(10000);
        const flight = analyse(await stopProbe(page));
        const short = (r) => `${r.images} img, écart moyen ${r.mean}, max ${r.max}, A-B-A ${r.flickers.length}, sauts ${r.jumps.length}`;
        console.log(`${name.padEnd(16)} fixe : ${short(fixed)} | vol : ${short(flight)}`);
        if (fixed.flickers.length + fixed.jumps.length + flight.flickers.length + flight.jumps.length) {
            console.log('   ', JSON.stringify({ fixe: [...fixed.flickers, ...fixed.jumps].slice(0, 4), vol: [...flight.flickers, ...flight.jumps].slice(0, 4) }));
        }
    }
} finally {
    await browser.close();
    server.close();
}
