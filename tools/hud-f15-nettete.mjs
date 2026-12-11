// Netteté du HUD du F-15 sur les gros plans de tools/hud-f15.mjs --zoom (11/12/2026) : intérieur du verre (sans les
// montants), « vert » de la symbologie = G - (R + B) / 2 par pixel ; netteté = moyenne de |gradient du vert| ; contraste =
// 99,5e centile du vert - médiane ; étalement = pixels à vert moyen (entre 25 et 60 % du contraste : bords flous, halo,
// traînée) pour 100 pixels à vert fort (au-dessus de 60 %). En plus, image agrandie ×3 des deux gros plans côte à côte.
//   node tools/hud-f15-nettete.mjs <avant.png> <après.png> [comparaison.png]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// (décodeur PNG de Playwright : fichier de son paquet, hors de ses exports, lu par son chemin)
const { PNG } = require(fileURLToPath(new URL('../node_modules/playwright-core/lib/utilsBundle.js', import.meta.url)));
const [avant, apres, sortie] = process.argv.slice(2);
if (!avant || !apres) throw new Error('usage : node tools/hud-f15-nettete.mjs <avant.png> <après.png> [comparaison.png]');
const ZONE = { x0: 40, x1: 160, y0: 8, y1: 212 };   // (intérieur du verre dans le gros plan HUD_CLIP de hud-f15.mjs)

function mesure(file) {
    const png = PNG.sync.read(readFileSync(file));
    const green = (x, y) => {
        const i = (y * png.width + x) * 4, d = png.data;
        return d[i + 1] - (d[i] + d[i + 2]) / 2;
    };
    const values = [];
    let gradient = 0, n = 0;
    for (let y = ZONE.y0; y < ZONE.y1; y++) {
        for (let x = ZONE.x0; x < ZONE.x1; x++) {
            const g = green(x, y);
            values.push(g);
            gradient += Math.hypot(green(x + 1, y) - g, green(x, y + 1) - g);
            n++;
        }
    }
    const sorted = [...values].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)], peak = sorted[Math.floor(sorted.length * 0.995)];
    const contrast = peak - median;
    let mid = 0, strong = 0;
    for (const v of values) {
        const t = (v - median) / contrast;
        if (t > 0.6) strong++;
        else if (t > 0.25) mid++;
    }
    return { png, nettete: gradient / n, contraste: contrast, etalement: 100 * mid / Math.max(1, strong), forts: strong };
}

const a = mesure(avant), b = mesure(apres);
const fmt = (m) => `netteté ${m.nettete.toFixed(2)}, contraste ${m.contraste.toFixed(0)}, étalement ${m.etalement.toFixed(0)} %, pixels forts ${m.forts}`;
console.log(`avant : ${fmt(a)}`);
console.log(`après : ${fmt(b)}`);
if (sortie) {
    const k = 3, w = a.png.width, h = a.png.height;
    const out = new PNG({ width: (2 * w + 4) * k, height: h * k });
    out.data.fill(255);
    [a.png, b.png].forEach((png, j) => {
        for (let y = 0; y < h * k; y++) {
            for (let x = 0; x < w * k; x++) {
                const s = (Math.floor(y / k) * png.width + Math.floor(x / k)) * 4, o = (y * out.width + x + j * (w + 4) * k) * 4;
                png.data.copy(out.data, o, s, s + 4);
            }
        }
    });
    writeFileSync(sortie, PNG.sync.write(out));
    console.log(`comparaison (avant | après, ×${k}) : ${sortie}`);
}
