// Sonde du rendu (chantier « rendu réaliste ») : un point de vue de tools/captures.mjs, puis une expression évaluée dans
// la page et une seconde capture, pour isoler un défaut (objet caché, réglage changé…).
//   node tools/sonde-rendu.mjs <vue> "<expression JS évaluée dans la page>" [--preset=ultra]
// Captures : test-results/sonde/<vue>-avant.jpg et -apres.jpg
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { VIEWS, startFlight, shoot } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const [view, expression] = args.filter((a) => !a.startsWith('--'));
const preset = option('preset') ?? 'ultra';
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const dir = resolve(ROOT, 'test-results/sonde');
mkdirSync(dir, { recursive: true });
const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    page.on('pageerror', (e) => console.log('erreur :', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`${m.type()} : ${m.text()}`); });
    await startFlight(page, server, VIEWS[view].map, preset);
    await shoot(page, view, VIEWS[view], resolve(dir, `${view}-avant.jpg`));
    if (expression) {
        console.log('->', await page.evaluate(expression));
        await page.waitForTimeout(1500);
        await page.locator('#ecran').screenshot({ path: resolve(dir, `${view}-apres.jpg`), type: 'jpeg', quality: 85 });
    }
} finally {
    await browser.close();
    server.close();
}
