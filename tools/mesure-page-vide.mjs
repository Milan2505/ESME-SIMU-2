// Référence hors du jeu : page WebGL vide (un canvas plein écran effacé à chaque image) ouverte comme le jeu (mêmes
// options de Chromium et de fenêtre que tools/mesure-menu.mjs) : images de plus de 50 ms, arrêt du fil principal pendant
// chacune, et présentations de la fenêtre (DXGI Present) de plus de 50 ms relevées dans la trace Chrome. Un trou
// d'image qu'on retrouve ici ne vient pas du jeu. Au plus 60 images dessinées par seconde, comme le jeu (qualité Haut).
//   node tools/mesure-page-vide.mjs [secondes=30] [--profile=dossier]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { open, tracer, out } from './mesure-commun.mjs';

const args = process.argv.slice(2);
const SECONDS = Number(args.find((a) => /^\d+$/.test(a)) ?? 30);
const profile = args.find((a) => a.startsWith('--profile='))?.slice(10);
const HTML = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#000"><canvas id=c style="width:100vw;height:100vh;display:block"></canvas><script>
const c = document.getElementById('c'); c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
const gl = c.getContext('webgl2'); const m = window.__m = { raf: [], beat: [] };
let drawnAt = -1e9;   // (au plus 60 images dessinées par seconde, comme le jeu en qualité Haut)
const loop = (t) => { m.raf.push(performance.now()); if (t - drawnAt >= 1000 / 61) { drawnAt = t; gl.clearColor(Math.sin(t / 500) * 0.5 + 0.5, 0.3, 0.4, 1); gl.clear(gl.COLOR_BUFFER_BIT); } requestAnimationFrame(loop); };
requestAnimationFrame(loop);
let last = performance.now(); const ch = new MessageChannel();
ch.port1.onmessage = () => { const now = performance.now(); if (now - last > 30) m.beat.push([last, now - last]); last = now; setTimeout(() => ch.port2.postMessage(0), 4); };
ch.port2.postMessage(0);</script>`;
const browser = await open(profile && resolve(profile));
let result;
try {
    const page = browser.context.pages()[0] ?? await browser.context.newPage();
    await page.route('http://localhost:9/vide.html', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: HTML }));
    const stop = await tracer(browser.context, page, ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'gpu', 'blink.user_timing']);
    await page.goto('http://localhost:9/vide.html');
    await page.waitForTimeout(SECONDS * 1000);
    const r = await page.evaluate(() => {
        const m = window.__m, iv = [];
        for (let i = 1; i < m.raf.length; i++) iv.push([m.raf[i - 1], m.raf[i] - m.raf[i - 1]]);
        return { frames: m.raf.length, long: iv.filter((x) => x[1] > 50).map(([t, d]) => ({ at: Math.round(t), ms: Math.round(d),
            main: Math.round(Math.max(0, ...m.beat.filter(([s, g]) => s < t + d && s + g > t).map(([s, g]) => Math.min(t + d, s + g) - Math.max(t, s)))) })) };
    });
    const file = out('traces', 'page-vide.json');
    await stop(file);
    const t = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'));
    const ev = t.traceEvents ?? t;
    const nav = ev.find((e) => e.name === 'navigationStart') ?? ev.find((e) => e.ts);
    const presents = ev.filter((e) => /Present/.test(e.name) && e.dur > 50000).map((e) => ({ at: Math.round((e.ts - nav.ts) / 1000), ms: Math.round(e.dur / 1000), name: e.name }));
    result = { seconds: SECONDS, ...r, slowPresents: presents };
} finally {
    await browser.close();
}
writeFileSync(out('results', `page-vide-${Date.now()}.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result));
