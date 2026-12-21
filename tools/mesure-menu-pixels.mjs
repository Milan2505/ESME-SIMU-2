// Preuve pixel à pixel du menu principal (chantier « images du menu ») : même image avant / après une modification.
//   node tools/mesure-menu-pixels.mjs capture <copie> <fichier.png> [instant s=100] [attente après chargement s=6]
//   node tools/mesure-menu-pixels.mjs compare <a.png> <b.png> [différences.png]
//   node tools/mesure-menu-pixels.mjs zoom <sortie.png> <x> <y> <largeur> <hauteur> <facteur> <a.png> <b.png> ...
// capture : joueur ordinaire sur la vraie carte graphique (voir mesure-commun.mjs), qualité Haut (PRESET=... sinon),
// résolution fixée à celle de l'écran (la résolution automatique varie selon les i/s), Math.random à graine, tout
// chargé, puis temps du jeu figé (toutes les THREE.Clock : instant donné, delta nul : survol, nuages, animations arrêtés
// au même instant), capture de la page. compare : pixels différents (écart max d'un canal), image des différences en
// rouge sur l'image assombrie. Les fichiers relatifs vont dans test-results/mesure-menu/captures/.
import { readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { chromium, serve, open, gamePage, waitLoaded, out, verrouGpu } from './mesure-commun.mjs';

const [command, ...args] = process.argv.slice(2);
const file = (f) => (isAbsolute(f) ? f : out('captures', f));

if (command === 'capture') {
    const [copy, png, at = '100', settle = '6'] = args;
    const server = await serve(resolve(copy));
    const browser = await open();
    try {
        const page = await gamePage(browser.context);
        await page.addInitScript((preset) => {
            try { localStorage.setItem('esme-fs-reglages', JSON.stringify({ version: 6, preset, auto: false, values: { resolution: 1.5 } })); } catch { /* */ }
        }, process.env.PRESET ?? 'haut');
        await page.goto(server.url);
        await page.waitForFunction(() => window.__sim?.phase === 'menu', null, { timeout: 300_000, polling: 200 });
        await waitLoaded(page);
        await page.waitForTimeout(Number(settle) * 1000);
        await page.evaluate(async (t) => {
            const { Clock } = await import('three');
            Clock.prototype.getDelta = function () { this.elapsedTime = t; this.oldTime = performance.now(); return 0; };
            Clock.prototype.getElapsedTime = function () { return t; };
        }, Number(at));
        await page.waitForTimeout(4000);
        await page.screenshot({ path: file(png) });
        const info = await page.evaluate(() => ({ programs: window.esmeDebug.renderer.info.programs.length, errors: window.esmeFreezes().erreurs.length,
            calls: window.esmeDebug.renderer.info.render.calls, triangles: window.esmeDebug.renderer.info.render.triangles }));
        console.log(JSON.stringify({ out: file(png), ...info }));
    } finally {
        await browser.close();
        server.close();
    }
} else if (command === 'compare') {
    const [a, b, diffOut] = args;
    await verrouGpu();   // (verrou commun de la carte graphique, comme open())
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const toUrl = (f) => `data:image/png;base64,${readFileSync(file(f)).toString('base64')}`;
        const r = await page.evaluate(async ([ua, ub]) => {
            const load = (u) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = u; });
            const [ia, ib] = await Promise.all([load(ua), load(ub)]);
            if (ia.width !== ib.width || ia.height !== ib.height) return { sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height] };
            const w = ia.width, h = ia.height;
            const get = (img) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
            const da = get(ia), db = get(ib);
            let diff = 0, maxd = 0, sum = 0;
            const box = [w, h, -1, -1];
            const c = new OffscreenCanvas(w, h), x = c.getContext('2d'), img = x.createImageData(w, h);
            for (let i = 0; i < da.length; i += 4) {
                const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
                if (d > 0) {
                    diff++; sum += d;
                    const px = (i / 4) % w, py = Math.floor(i / 4 / w);
                    box[0] = Math.min(box[0], px); box[1] = Math.min(box[1], py); box[2] = Math.max(box[2], px); box[3] = Math.max(box[3], py);
                }
                if (d > maxd) maxd = d;
                img.data[i] = d ? 255 : da[i] * 0.3; img.data[i + 1] = d ? 0 : da[i + 1] * 0.3; img.data[i + 2] = d ? 0 : da[i + 2] * 0.3; img.data[i + 3] = 255;
            }
            x.putImageData(img, 0, 0);
            const blob = await c.convertToBlob();
            const buf = new Uint8Array(await blob.arrayBuffer());
            let bin = ''; for (const v of buf) bin += String.fromCharCode(v);
            return { width: w, height: h, pixels: w * h, differentPixels: diff, maxChannelDiff: maxd, meanDiffOfDifferent: diff ? +(sum / diff).toFixed(2) : 0,
                box: diff ? box : null, png: btoa(bin) };
        }, [toUrl(a), toUrl(b)]);
        if (diffOut && r.png) writeFileSync(file(diffOut), Buffer.from(r.png, 'base64'));
        delete r.png;
        console.log(JSON.stringify({ a, b, ...r }));
    } finally {
        await browser.close();
    }
} else if (command === 'zoom') {
    // Même zone de plusieurs captures, agrandie (pixels nets), côte à côte : pour regarder des différences
    const [png, x, y, w, h, k, ...inputs] = args;
    await verrouGpu();   // (verrou commun de la carte graphique, comme open())
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        const data = await page.evaluate(async ([urls, x, y, w, h, k]) => {
            const imgs = await Promise.all(urls.map((u) => new Promise((done) => { const i = new Image(); i.onload = () => done(i); i.src = u; })));
            const c = new OffscreenCanvas(imgs.length * w * k + (imgs.length - 1) * 8, h * k), g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.fillStyle = '#f0f'; g.fillRect(0, 0, c.width, c.height);
            imgs.forEach((img, i) => g.drawImage(img, x, y, w, h, i * (w * k + 8), 0, w * k, h * k));
            const buf = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
            let bin = ''; for (const v of buf) bin += String.fromCharCode(v);
            return btoa(bin);
        }, [inputs.map((f) => `data:image/png;base64,${readFileSync(file(f)).toString('base64')}`), ...[x, y, w, h, k].map(Number)]);
        writeFileSync(file(png), Buffer.from(data, 'base64'));
        console.log(file(png));
    } finally {
        await browser.close();
    }
} else {
    throw new Error('usage : capture <copie> <fichier.png> [instant] [attente] | compare <a.png> <b.png> [différences.png]');
}
