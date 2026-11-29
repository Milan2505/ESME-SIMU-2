// Sonde de stabilité de l'image (clignotement) : à chaque image du jeu, copie réduite du canvas (48 × 27, luminance),
// puis écarts entre images successives. Partagée par tests/e2e/stabilite.spec.js (SwiftShader, mode test) et
// tools/stabilite.mjs (vraie carte graphique).
//
// installStabilityProbe(page) : avant le chargement (addInitScript) ; startProbe / stopProbe(page) -> images ;
// analyse(images) -> { mean (écart moyen, 0-255), max, flickers (images isolées : A-B-A), jumps (sauts isolés) }

export const W = 48, H = 27;

export async function installStabilityProbe(page) {
    await page.addInitScript(({ W, H }) => {
        const probe = window.__stability = { on: false, frames: [], times: [] };
        const raf = window.requestAnimationFrame.bind(window);
        let ctx = null;
        // (relevé seulement après le rappel où le jeu a dessiné : compteur d'images de three.js, renderer.info)
        const drawn = () => window.esmeDebug?.renderer?.info.render.frame ?? -1;
        window.requestAnimationFrame = (cb) => raf((t) => {
            const before = drawn();
            cb(t);
            if (!probe.on || drawn() === before) return;
            const view = document.getElementById('ecran');
            if (!view) return;
            ctx ??= Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
            ctx.drawImage(view, 0, 0, W, H);
            const d = ctx.getImageData(0, 0, W, H).data, l = new Array(W * H);
            for (let i = 0; i < W * H; i++) l[i] = Math.round(0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]);
            probe.frames.push(l);
            probe.times.push(Math.round(t));
        });
    }, { W, H });
}

export const startProbe = (page) => page.evaluate(() => { const p = window.__stability; p.frames = []; p.times = []; p.on = true; });
export const stopProbe = (page) => page.evaluate(() => { const p = window.__stability; p.on = false; return { frames: p.frames, times: p.times }; });

const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };

// Image isolée : la n-ième diffère de ses deux voisines, qui se ressemblent (A-B-A) ; saut isolé : écart d'une image
// à la suivante plus de 4 fois la médiane des écarts autour et au-dessus de `jump` (0-255)
export function analyse({ frames: all }, { flicker = 6, jump = 8 } = {}) {
    const frames = all.slice(1);   // (premier relevé de la fenêtre : parfois pris avant le premier dessin complet)
    const d = frames.slice(1).map((f, i) => diff(frames[i], f));
    const flickers = [], jumps = [];
    for (let i = 1; i < frames.length - 1; i++) {
        const a = d[i - 1], b = d[i], c = diff(frames[i - 1], frames[i + 1]);
        if (a > flicker && b > flicker && c < Math.min(a, b) / 3) flickers.push({ image: i, ecart: +a.toFixed(1), voisines: +c.toFixed(1) });
    }
    for (let i = 0; i < d.length; i++) {
        const around = d.slice(Math.max(0, i - 5), i).concat(d.slice(i + 1, i + 6)).sort((x, y) => x - y);
        const median = around[Math.floor(around.length / 2)] ?? 0;
        if (d[i] > jump && d[i] > 4 * median) jumps.push({ image: i + 1, ecart: +d[i].toFixed(1), mediane: +median.toFixed(1) });
    }
    const mean = d.reduce((s, x) => s + x, 0) / Math.max(1, d.length);
    return { images: frames.length, mean: +mean.toFixed(2), max: +Math.max(0, ...d).toFixed(1), flickers, jumps };
}
