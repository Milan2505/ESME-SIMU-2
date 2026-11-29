// Sonde : délai entre l'affichage du menu principal et la première image 3D derrière lui, et images de plus de 50 ms
// dans les 15 s qui suivent, avec des images à la cadence de l'écran, ou à 30 images/s au plus (--raf30 : écran à
// 30 Hz, mode économie d'énergie, machine qui ne dessine pas plus vite que la limite du menu : aucune image sautée par
// la limite d'images du menu, voir afterIdleFrame dans simulator.js).
//   node tools/sonde-premiere-image.mjs [<copie>] [--raf30] [--profile=dossier]
// Même navigateur que les mesures (tools/mesure-commun.mjs : vraie carte graphique, joueur ordinaire). Résultat à la
// console.
import { resolve } from 'node:path';
import { ROOT, open, serve, gamePage } from './mesure-commun.mjs';

const args = process.argv.slice(2);
const copy = resolve(args.find((a) => !a.startsWith('--')) ?? ROOT);
const profile = args.find((a) => a.startsWith('--profile='))?.slice(10);
const server = await serve(copy);
const browser = await open(profile && resolve(profile));
try {
    const page = await gamePage(browser.context);
    await page.addInitScript((raf30) => {
        if (raf30) {
            // (une image de l'écran sur deux, au plus une toutes les 33 ms)
            // (même décision pour tous les rappels d'une même image de l'écran : t identique)
            const native = window.requestAnimationFrame.bind(window);
            let last = -Infinity;
            window.requestAnimationFrame = (fn) => {
                const step = (t) => {
                    if (t !== last && t - last < 32) return native(step);
                    last = t;
                    fn(t);
                };
                return native(step);
            };
        }
        const m = window.__p = { menuAt: null, first: null, raf: [] };
        const loop = (t) => {
            const now = performance.now(), r = window.esmeDebug?.renderer?.info.render.frame ?? -1;
            m.raf.push(now);
            if (m.menuAt === null && window.__sim?.phase === 'menu' && !document.getElementById('menu-principal')?.hidden) {
                m.menuAt = now;
                m.r0 = r;
            }
            if (m.first === null && m.menuAt !== null && r > m.r0) m.first = now;
            requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
    }, args.includes('--raf30'));
    await page.goto(server.url);
    await page.waitForFunction(() => window.__p.menuAt !== null && performance.now() > window.__p.menuAt + 15000, null, { timeout: 300000, polling: 200 });
    const r = await page.evaluate(() => {
        const m = window.__p, raf = m.raf.filter((t) => t >= m.menuAt - 1);
        const long = raf.slice(1).map((t, i) => [Math.round(raf[i] - m.menuAt), Math.round(t - raf[i])]).filter(([, d]) => d > 50);
        return { menuAt: Math.round(m.menuAt), premiereImage: m.first === null ? null : Math.round(m.first - m.menuAt), long };
    });
    console.log(JSON.stringify({ raf30: args.includes('--raf30'), menuAffiche: r.menuAt, premiereImageApresMenu: r.premiereImage,
        imagesPlus50: r.long.length, detail: r.long.map(([a, d]) => `${a}:${d}`).join(' ') }));
} finally {
    await browser.close();
    server.close();
}
