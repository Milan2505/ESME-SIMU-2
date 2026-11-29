// Menus qui suivent le menu principal (carte, aérodrome avec l'écran de chargement, hangar, départ, vol) : durée de
// chaque passage par les vrais boutons, et plus longue image pendant chacun (et 1,5 s après). Joueur ordinaire (voir
// mesure-commun.mjs), tout chargé d'abord. Vérifie qu'une modification du menu principal ne les dégrade pas.
//   node tools/mesure-menus-suivants.mjs <copie> <étiquette> [--profile=dossier]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, waitLoaded, out } from './mesure-commun.mjs';

const [copy, tag, ...rest] = process.argv.slice(2);
const profile = rest.find((a) => a.startsWith('--profile='))?.slice(10);
const server = await serve(resolve(copy));
const browser = await open(profile && resolve(profile));
const result = { tag, steps: [] };
try {
    const page = await gamePage(browser.context);
    await page.addInitScript(() => {
        const m = window.__m = { raf: [] };
        const loop = () => { m.raf.push(performance.now()); requestAnimationFrame(loop); };
        requestAnimationFrame(loop);
    });
    await page.goto(server.url);
    const phase = (p) => page.waitForFunction((x) => window.__sim?.phase === x, p, { timeout: 300_000, polling: 50 });
    await phase('menu');
    await waitLoaded(page);
    await page.waitForTimeout(3000);
    const step = async (name, action, target) => {
        const t0 = await page.evaluate(() => performance.now());
        await action();
        await phase(target);
        const t1 = await page.evaluate(() => performance.now());
        await page.waitForTimeout(1500);
        const worst = await page.evaluate(([a, b]) => {
            const r = window.__m.raf.filter((t) => t >= a && t <= b);
            let w = 0;
            for (let i = 1; i < r.length; i++) w = Math.max(w, r[i] - r[i - 1]);
            return Math.round(w);
        }, [t0, t1 + 1500]);
        result.steps.push({ name, ms: Math.round(t1 - t0), worstFrameMs: worst });
    };
    await step('menu -> carte', () => page.click('#mp-vol-libre'), 'carte');
    await step('carte -> aérodrome (écran de chargement)', async () => { await page.click('#carte-liste button[data-carte="campagne"]'); await page.click('#carte-continuer'); }, 'aerodrome');
    await step('aérodrome -> hangar', () => page.click('#aerodrome-liste button'), 'hangar');
    await step('hangar -> départ', () => page.click('#hangar-partir'), 'depart');
    await step('départ -> vol', () => page.click('#depart-liste button'), 'vol');
    result.errors = await page.evaluate(() => window.esmeFreezes().erreurs.length);
} finally {
    await browser.close();
    server.close();
}
writeFileSync(out('results', `menus-${tag}.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result));
