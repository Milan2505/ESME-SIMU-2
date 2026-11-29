// Programmes WebGL du menu principal : pour chacun, quand il est créé et quand il sert la première fois (premier usage :
// three.js lit son état et ses uniformes, ce qui attend sa compilation), et si ce premier usage a lieu pendant le dessin
// d'une image (ce qu'il faut éviter) ou hors du dessin (préparation du menu, voir holdUncompiled dans simulator.js) ;
// textures envoyées à la carte graphique pendant le dessin (taille, source, durée).
// Joueur ordinaire sur la vraie carte graphique (voir mesure-commun.mjs).
//   node tools/mesure-menu-programmes.mjs <copie> [secondes=20]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, out } from './mesure-commun.mjs';

const [copy = '.', seconds = '20'] = process.argv.slice(2);
const server = await serve(resolve(copy));
const browser = await open();
let result;
try {
    const page = await gamePage(browser.context);
    await page.addInitScript(() => {
        const log = window.__programs = [];
        let drawing = 0, menuAt = null;
        const hook = () => {
            const renderer = window.esmeDebug?.renderer;
            if (!renderer) return requestAnimationFrame(hook);
            const render = renderer.render;
            renderer.render = function (...args) {
                drawing++;
                try { return render.apply(this, args); } finally { drawing--; }
            };
            const wrap = (program) => {
                if (program.__wrapped) return;
                program.__wrapped = true;
                const entry = { name: program.name, created: performance.now(), shadow: /DEPTH_PACKING/.test(program.cacheKey ?? ''), key: program.cacheKey ?? '' };
                log.push(entry);
                const get = program.getUniforms;
                program.getUniforms = function () {
                    if (entry.firstUse === undefined) {
                        const t0 = performance.now();
                        const value = get.call(this);
                        entry.firstUse = t0;
                        entry.firstUseMs = +(performance.now() - t0).toFixed(1);
                        entry.inRender = drawing > 0;
                        return value;
                    }
                    return get.call(this);
                };
            };
            // Textures envoyées pendant le dessin d'une image (après l'affichage du menu) : taille, source, durée
            const gl = renderer.getContext(), uploads = window.__uploads = [];
            for (const name of ['texImage2D', 'texSubImage2D']) {
                const original = gl[name];
                gl[name] = function (...args) {
                    const t0 = performance.now();
                    const value = original.apply(this, args);
                    const source = args.find((a) => a && typeof a === 'object' && 'width' in a && !(a instanceof ArrayBuffer) && !ArrayBuffer.isView(a));
                    if (drawing > 0 && window.__menuAt !== undefined) {
                        uploads.push({ at: Math.round(t0 - window.__menuAt), ms: +(performance.now() - t0).toFixed(1), fn: name,
                            size: source ? `${source.width}x${source.height}` : String(args[3]) + 'x' + String(args[4]),
                            kind: source?.constructor?.name ?? 'données', src: (source?.src ?? source?.currentSrc ?? '').slice(-60), source });
                    }
                    return value;
                };
            }
            const list = renderer.info.programs;
            if (list) {
                list.forEach(wrap);
                const push = list.push;
                list.push = function (...items) { items.forEach(wrap); return push.apply(this, items); };
            }
        };
        requestAnimationFrame(hook);
        const watch = () => {
            if (menuAt === null && window.__sim?.phase === 'menu' && !document.getElementById('menu-principal')?.hidden) window.__menuAt = menuAt = performance.now();
            requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
    });
    await page.goto(server.url);
    await page.waitForFunction(() => window.__menuAt !== undefined, null, { timeout: 300_000, polling: 100 });
    await page.waitForTimeout(Number(seconds) * 1000);
    result = await page.evaluate(() => window.__programs.map((p) => ({ ...p, created: Math.round(p.created - window.__menuAt),
        firstUse: p.firstUse === undefined ? null : Math.round(p.firstUse - window.__menuAt) })));
    // (à qui appartient chaque image envoyée pendant le dessin : matière et objet de la scène qui l'utilisent)
    result.uploads = await page.evaluate(() => {
        const owners = new Map();
        window.esmeDebug.scene.traverse((o) => {
            for (const m of [o.material, o.customDepthMaterial].flat().filter(Boolean)) {
                const values = [...Object.entries(m), ...Object.entries(m.uniforms ?? {}).map(([k, u]) => [k, u?.value])];
                for (const [key, v] of values) {
                    if (v?.isTexture && v.image) owners.set(v.image, `${o.type} « ${o.name} » ${m.type} « ${m.name} ».${key}`);
                }
            }
        });
        return window.__uploads.map(({ source, ...u }) => ({ ...u, owner: owners.get(source) ?? '?' }));
    });
} finally {
    await browser.close();
    server.close();
}
writeFileSync(out('results', 'programmes.json'), JSON.stringify({ programs: result, uploads: result.uploads }, null, 1));
const late = result.filter((p) => p.inRender && p.firstUse > 0);
console.log(`${result.length} programmes ; premier usage pendant le dessin après l'affichage du menu : ${late.length}`);
for (const p of late) console.log(`  ${p.firstUse} ms (créé à ${p.created}) ${p.firstUseMs} ms ${p.name} ${p.key.slice(0, 80)}`);
console.log(`textures envoyées pendant le dessin après l'affichage du menu : ${result.uploads.length}`);
for (const u of result.uploads.filter((x) => x.ms >= 1)) console.log(`  ${u.at} ms ${u.ms} ms ${u.fn} ${u.size} ${u.kind} ${u.src} ${u.owner}`);
