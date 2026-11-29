// Sonde du tampon de l'écran (clignotement : canvas présenté vide) : pour chaque image, les opérations WebGL qui touchent
// le tampon de l'écran (framebuffer par défaut) : effacements, dessins, et la pile d'appel du premier effacement d'une
// image sans dessin final. Même point de vue que tools/captures.mjs ; 15 s relevées.
//   node tools/sonde-ecran.mjs <vue> [--preset=ultra]
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { VIEWS, startFlight, shoot } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [view] = args.filter((a) => !a.startsWith('--'));
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    await page.addInitScript(() => {
        const log = window.__screen = { on: true, frames: [], current: null, bad: [] };
        const proto = WebGL2RenderingContext.prototype;
        const fbo = new WeakMap();
        const wrap = (name, kind) => {
            const original = proto[name];
            proto[name] = function (...a) {
                if (!fbo.get(this) && log.current) {
                    log.current[kind]++;
                    if (kind === 'clear' && !log.current.stack) log.current.stack = new Error().stack.split('\n').slice(2, 9).join(' | ');
                }
                return original.apply(this, a);
            };
        };
        const bind = proto.bindFramebuffer;
        proto.bindFramebuffer = function (target, fb) {
            if (target === this.FRAMEBUFFER || target === this.DRAW_FRAMEBUFFER) fbo.set(this, fb);
            return bind.call(this, target, fb);
        };
        wrap('clear', 'clear');
        for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) wrap(n, 'draw');
        wrap('blitFramebuffer', 'draw');
        const raf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (cb) => raf((t) => {
            const frame = log.current = { t: Math.round(t), clear: 0, draw: 0, stack: null };
            try { cb(t); } finally {
                log.current = null;
                if (frame.clear || frame.draw) {
                    log.frames.push(frame);
                    if (frame.clear > 0 && frame.draw === 0) log.bad.push(frame);
                }
            }
        });
    });
    await startFlight(page, server, VIEWS[view].map, option('preset') ?? 'ultra');
    await page.evaluate(() => { window.__screen.frames = []; window.__screen.bad = []; });
    await shoot(page, view, VIEWS[view], `${ROOT}/test-results/sonde-ecran.jpg`);
    await page.waitForTimeout(8000);
    const r = await page.evaluate(() => {
        const s = window.__screen;
        const counts = {};
        for (const f of s.frames) { const k = `${f.clear} effacement(s), ${f.draw} dessin(s)`; counts[k] = (counts[k] ?? 0) + 1; }
        return { images: s.frames.length, sortes: counts, sansDessin: s.bad.slice(0, 5) };
    });
    console.log(JSON.stringify(r, null, 1));
} finally {
    await browser.close();
    server.close();
}
