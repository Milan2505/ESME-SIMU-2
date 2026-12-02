// Objets transparents des cabines face aux nuages volumiques (02/12/2026) : pour chaque appareil, en cabine, face à un
// nuage (cote) et dedans (dans), liste des objets transparents sans écriture de profondeur (absents de la profondeur de
// la scène : la passe des nuages les recouvre comme s'ils étaient au fond) et captures (page entière) dans l'état du jeu,
// puis avec ces objets passés après les nuages (Overlay.js, comme le HUD du F-15), pour comparer.
//   node tools/cabine-transparents.mjs [--avions=c172,r44,f15] [--vues=cote,dans] [--essai]
// --essai : sans la seconde capture (état du jeu seulement). Sortie : test-results/cabine-transparents/
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { startFlight, shoot, VIEWS } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const AIRCRAFT = (option('avions') ?? 'c172,r44,f15').split(',');
const PLACES = (option('vues') ?? 'cote,dans').split(',');
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const OUT = resolve(ROOT, 'test-results/cabine-transparents');
mkdirSync(OUT, { recursive: true });

const server = await serve(ROOT);
const browser = await open();
const report = {};
try {
    for (const aircraft of AIRCRAFT) {
        for (const place of PLACES) {
            const page = await gamePage(browser.context);
            await startFlight(page, server, 'provence', 'ultra', {}, false, 60, aircraft);
            const view = { map: 'provence', cabin: true, place: { cloud: place }, cover: 60 };
            await shoot(page, `${aircraft}-${place}`, view, resolve(OUT, `${aircraft}-${place}-vue.jpg`));
            // (avion posé en l'air à vitesse nulle : l'alarme de décrochage teinterait les bords en rouge)
            await page.evaluate(() => Object.defineProperty(window.esmeDebug.graphics.final.uniforms.uAlarm, 'value', { get: () => 0, set: () => {} }));
            await page.waitForTimeout(1500);
            const list = await page.evaluate(() => {
                const d = window.esmeDebug, out = [];
                // (cabine : tout ce qui est attaché à l'avion piloté et vu de l'intérieur)
                d.controls.model.object.traverse((o) => {
                    if (!o.isMesh || !o.visible) return;
                    let shown = true;
                    for (let p = o; p; p = p.parent) if (!p.visible) shown = false;
                    if (!shown) return;
                    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
                        if (m?.transparent && !m.depthWrite) out.push({ name: o.name || o.parent?.name || '(sans nom)', type: m.type, opacity: +(m.opacity ?? 1).toFixed(2), overlay: o.layers.mask === 1 << 5 });
                    }
                });
                return out;
            });
            report[`${aircraft}-${place}`] = list;
            await page.screenshot({ path: resolve(OUT, `${aircraft}-${place}-jeu.png`) });
            if (!args.includes('--essai')) {
                await page.evaluate(async () => {
                    const { markOverlay } = await import('/js/Overlay.js');
                    window.esmeDebug.controls.model.object.traverse((o) => {
                        if (!o.isMesh) return;
                        const ms = Array.isArray(o.material) ? o.material : [o.material];
                        if (ms.some((m) => m?.transparent && !m.depthWrite)) markOverlay(o);
                    });
                });
                await page.waitForTimeout(1500);
                await page.screenshot({ path: resolve(OUT, `${aircraft}-${place}-apres-nuages.png`) });
            }
            console.log(`${aircraft} ${place} : ${list.length} transparents sans profondeur (${list.filter((x) => x.overlay).length} déjà après les nuages)`);
            for (const x of list) console.log(`   ${x.overlay ? '[après les nuages] ' : ''}${x.name} · ${x.type} · opacité ${x.opacity}`);
            await page.close();
        }
    }
} finally {
    writeFileSync(resolve(OUT, 'liste.json'), JSON.stringify(report, null, 2));
    await browser.close();
    server.close();
}
