// Relevés de diagnostic (F9, js/Diagnostic.js) :
//   node tools/diagnostic.mjs lire [fichier.json]   résumé d'un relevé (par défaut : le plus récent du dossier
//                                                    Téléchargements) et ses images extraites dans test-results/diagnostic/
//   node tools/diagnostic.mjs essai [--preset=ultra] relevé fait ici, sur la vraie carte graphique (F-15 au-dessus des
//                                                    nuages, Provence), enregistré puis lu comme ci-dessus
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { startFlight, shoot } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const OUT = resolve(ROOT, 'test-results/diagnostic');

function latest() {
    const dir = join(homedir(), 'Downloads');
    const files = readdirSync(dir).filter((f) => /^esme-diagnostic-.*\.json$/.test(f)).map((f) => join(dir, f));
    return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

export function read(file) {
    const report = JSON.parse(readFileSync(file, 'utf8'));
    const dir = join(OUT, basename(file, '.json'));
    mkdirSync(dir, { recursive: true });
    const save = (name, url) => writeFileSync(join(dir, name), Buffer.from(url.split(',')[1], 'base64'));
    report.captures.forEach((shot, i) => {
        save(`capture${i}.png`, shot.image);
        if (shot.clouds) {
            for (const kind of ['march', 'resolved']) {
                save(`capture${i}-nuages-${kind}-couleur.png`, shot.clouds[kind].color);
                save(`capture${i}-nuages-${kind}-alpha.png`, shot.clouds[kind].alpha);
            }
        }
    });
    const { captures, frames, journal, ...rest } = report;
    writeFileSync(join(dir, 'resume.json'), JSON.stringify({ ...rest, frames: frames.slice(0, 5), images: report.images }, null, 2));
    console.log(JSON.stringify({ version: report.version, poste: report.poste, rendu: report.rendu, images: report.images,
        reglages: { preset: report.reglages.preset, auto: report.reglages.auto, resolution: report.reglages.valeurs.resolution, taa: report.reglages.valeurs.taa, nuages: report.reglages.valeurs.cloudRender } }, null, 2));
    console.log(`captures et images des nuages : ${dir} (${captures.length} captures)`);
    return dir;
}

async function trial() {
    Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
    const server = await serve(ROOT);
    const browser = await open();
    try {
        const page = await gamePage(browser.context);
        await startFlight(page, server, 'provence', option('preset') ?? 'ultra', { resolution: 'auto' }, false, 100, 'f15');
        await shoot(page, 'diagnostic', { map: 'provence', cabin: false, place: { cloud: 'dessus' }, cover: 100 }, resolve(OUT, 'vue.jpg'));
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.keyboard.press('F9')]);
        mkdirSync(OUT, { recursive: true });
        const file = join(OUT, download.suggestedFilename());
        copyFileSync(await download.path(), file);
        read(file);
    } finally {
        await browser.close();
        server.close();
    }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (args[0] === 'essai') await trial();
    else {
        const file = args[1] ?? latest();
        if (!file) throw new Error('aucun relevé esme-diagnostic-*.json dans Téléchargements');
        read(file);
    }
}
