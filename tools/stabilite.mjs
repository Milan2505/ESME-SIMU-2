// Diagnostic du clignotement sur la vraie carte graphique (chantier « rendu réaliste ») : caméra fixe 10 s puis vol en
// ligne droite 10 s (100 kt, 600 ft), image relevée à chaque image (tests/e2e/stabilite-sonde.js), en coupant les
// nouveaux effets un par un dans la même page : exposition automatique, nuages volumiques (reprojection temporelle),
// ombre du relief (cascade lointaine), IBL recalculé, occlusion ambiante, table du ciel (atmosphère).
//   node tools/stabilite.mjs [--preset=ultra] [--gpu=intel] [--carte=campagne] [--resolution=auto|1] [--auto] [variante...]
// --resolution : réglage de résolution (auto par défaut, comme un joueur : le pixel ratio peut changer en vol, relevé à
// chaque image) ; --auto : préréglage laissé au jeu (baisse en vol si les i/s restent bas)
import { serve, open, gamePage, ROOT, LAUNCH, CONTEXT } from './mesure-commun.mjs';
import { startFlight } from './captures.mjs';
import { installStabilityProbe, startProbe, stopProbe, analyse } from '../tests/e2e/stabilite-sonde.js';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
// --matrice=<lot> : scénarios du chantier « nuages zéro défaut » joués par le banc (tools/nuages/banc.mjs, mêmes options)
if (option('matrice') !== undefined) process.exit(await (await import('./nuages/banc.mjs')).principal(args));
const preset = option('preset') ?? 'ultra', map = option('carte') ?? 'campagne';
if (option('gpu') === 'intel') LAUNCH.args.push('--force_low_power_gpu');
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(option('dpr') ?? 1.5) });   // (écran de portable : la résolution automatique a de la marge)

// Variantes : ce qu'on coupe (dans la page, sans recharger)
const VARIANTS = {
    tout: '',
    'sans-exposition': 'g.exposure.enabled = false; g.final.uniforms.uAutoExposure.value = 0;',
    'sans-relief': 'd.terrain.updateReliefShadow = function () { this._reliefShadow.box.value.w = 0; };',
    'sans-ibl': 'g.environment.update = () => null; d.scene.environment = null;',
    'sans-ao': 'g.ao.enabled = false; g.final.uniforms.uAO.value = 0;',
    // Résolution automatique qui baisse (vrai chemin : Graphics.adaptResolution, i/s visées hors d'atteinte)
    'baisse-resolution': 'setTimeout(() => { g.targetFps = 100000; }, 5000);',
    // Préréglage automatique qui baisse en vol (vrai chemin : FpsGovernor par Graphics.onSecond), 3 s après le début
    'prereglage-auto': 'setTimeout(() => { for (let i = 0; i < 20; i++) g.onSecond(5, true); }, 7000);',
    cabine: 'if (d.chaseView()) d.toggleView();',
    // Changement de vue (extérieure / cabine) toutes les 2,5 s pendant la mesure : un changement de vue est une coupure
    // (un saut attendu), seuls comptent les allers-retours A-B-A d'une image
    vues: 'setInterval(() => d.toggleView(), 2500);',
    'ibl-fige': 'const u = g.environment.update.bind(g.environment); let t = null; g.environment.update = () => (t ??= u());',
    'resolution-figee': 'g.autoResolution = false;',
    'figee-sans-exposition-ni-ao': 'g.autoResolution = false; g.exposure.enabled = false; g.final.uniforms.uAutoExposure.value = 0; g.ao.enabled = false; g.final.uniforms.uAO.value = 0;',
    'sans-atmosphere': "g.setAtmosphereLevel('coupe');",
};
// --meteo=nom, --hauteur=m : vol dans une autre météo, à une autre hauteur (ex. nuageux à 340 m : dans la nappe et ses trouées)
const SUN = option('soleil') === undefined ? null : Number(option('soleil'));   // --soleil=4 : soleil à 4° devant (coucher)
const WEATHER = option('meteo') ?? null, HEIGHT = Number(option('hauteur') ?? 183);
const OVERRIDES = { resolution: option('resolution') === '1' ? 1 : 'auto' }, AUTO = args.includes('--auto');
const chosen = args.filter((a) => !a.startsWith('--'));
const list = chosen.length ? chosen : Object.keys(VARIANTS);

const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    const size = Number(option('taille') ?? 320);
    await installStabilityProbe(page, { speckle: size });
    await startFlight(page, server, map, preset, OVERRIDES, AUTO);
    for (const name of list) {
        // (chaque variante dans une page neuve : les coupures ne s'additionnent pas)
        if (name !== list[0]) await startFlight(page, server, map, preset, OVERRIDES, AUTO);
        await page.evaluate(({ code, weather, height, sun }) => {
            if (weather) window.esmeDebug.setWeather(weather);
            if (sun !== null) {
                const rw0 = window.esmeDebug.airport.runways[0];
                window.esmeDebug.graphics.setAtmosphere({ elevation: sun, azimuth: Math.atan2(rw0.direction.x, rw0.direction.z) * 180 / Math.PI + 25, turbidity: 1.8, rayleigh: 1 });
            }
            const d = window.esmeDebug, g = d.graphics, controls = d.controls;
            new Function('d', 'g', code)(d, g);
            const rw = d.airport.runways[0], ground = d.terrain.heightAt(rw.threshold.x, rw.threshold.z);
            const mid = { x: rw.threshold.x + rw.direction.x * rw.length / 2, z: rw.threshold.z + rw.direction.z * rw.length / 2 };
            const state = window.__stabFlight = { moving: false, s: 0 };
            const put = (dt) => {
                if (state.moving) state.s += (height <= 5 ? 20 : 51.4) * dt;   // (au sol : 40 kt, la piste suffit)
                const m = controls.model;
                if (height <= 5) {
                    // Au sol (hauteur 5 m au plus) : sur la piste, à 150 m du seuil, roulage dans l'axe (relief réel sous l'avion)
                    const k = 150 + state.s, x = rw.threshold.x + rw.direction.x * k, z = rw.threshold.z + rw.direction.z * k;
                    m.object.position.set(x, d.terrain.heightAt(x, z) + height, z);
                } else {
                    m.object.position.set(mid.x - rw.direction.x * (3000 - state.s), ground + height, mid.z - rw.direction.z * (3000 - state.s));
                }
                m.object.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, -rw.heading * Math.PI / 180);
                m.onGround = false;
                m.velocity.set(rw.direction.x * (state.moving ? 51.4 : 0.01), 0, rw.direction.z * (state.moving ? 51.4 : 0.01));
                m._angularVelocity?.set(0, 0, 0);
            };
            const after = controls.__stabAfter ??= controls.afterTick;
            controls.afterTick = (dt) => { after?.(dt); put(dt); };
        }, { code: VARIANTS[name], weather: WEATHER, height: HEIGHT, sun: SUN });
        await page.waitForTimeout(4000);
        await startProbe(page);
        await page.waitForTimeout(10000);
        const fixedRaw = await stopProbe(page);
        const fixed = analyse(fixedRaw);
        if (args.includes('--detail')) {
            // Luminance moyenne et densité de pixels autour des plus gros écarts
            const f = fixedRaw.frames, m = f.map((x) => x.reduce((s, v) => s + v, 0) / x.length);
            const d = m.slice(1).map((v, i) => Math.abs(v - m[i]));
            const top = d.map((v, i) => [v, i + 1]).sort((a, b) => b[0] - a[0]).slice(0, 3);
            for (const [, i] of top) console.log(`   image ${i} : luminance ${m.slice(Math.max(0, i - 3), i + 4).map((v) => v.toFixed(1)).join(' ')} | ratio ${fixedRaw.ratios.slice(Math.max(0, i - 3), i + 4).join(' ')}`);
        }
        await page.evaluate(() => { window.__stabFlight.moving = true; });
        await startProbe(page);
        await page.waitForTimeout(10000);
        const flight = analyse(await stopProbe(page));
        const short = (r) => `${r.images} img, écart moyen ${r.mean}, max ${r.max}, A-B-A ${r.flickers.length}, sauts ${r.jumps.length}, ratio changé ${r.ratioChanges} fois, pixels qui sautent ${r.speckle} %`;
        console.log(`${name.padEnd(16)} fixe : ${short(fixed)} | vol : ${short(flight)}`);
        if (fixed.flickers.length + fixed.jumps.length + flight.flickers.length + flight.jumps.length) {
            console.log('   ', JSON.stringify({ fixe: [...fixed.flickers, ...fixed.jumps].slice(0, 4), vol: [...flight.flickers, ...flight.jumps].slice(0, 4) }));
        }
    }
} finally {
    await browser.close();
    server.close();
}
