// Série de mesures avant / après de l'arrivée au menu principal (tools/mesure-menu.mjs), lancements alternés, puis
// tableau. Personne d'autre ne doit charger le processeur ni la carte graphique pendant la série.
//   node tools/mesure-menu-serie.mjs <nom>=<version> [<nom>=<version>...] [--runs=3] [--modes=froid,chaud] [--trace]
// <version> : une version git (extraite par git archive dans test-results/mesure-menu/copies/<nom>, node_modules relié
// par une jonction) ou « . » (la copie de travail telle quelle). Modes : froid = profil du navigateur neuf (première
// visite) ; chaud = profil gardé et déjà servi une fois (joueur qui revient : caches des shaders chauds).
//   node tools/mesure-menu-serie.mjs --tableau [préfixe]   (tableau seul, des résultats déjà là)
// Colonnes : images > 50 ms dans les 30 s (toutes / fil principal bloqué >= 40 ms / autres : fil principal libre), pire
// image, menu affiché (ms depuis l'ouverture), première image 3D derrière lui, fin du chargement en arrière-plan.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, out, OUT, freePort, verrouGpu } from './mesure-commun.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

function table(prefix = 'S-') {
    const dir = resolve(OUT, 'results');
    const rows = [];
    for (const f of readdirSync(dir).filter((n) => n.startsWith(prefix) && /-\d+\.json$/.test(n)).sort()) {
        const r = JSON.parse(readFileSync(resolve(dir, f), 'utf8'));
        const main = r.long.filter((l) => l.main >= 40), other = r.long.filter((l) => l.main < 40);
        rows.push({
            lancement: f.slice(prefix.length, -5), '>50 ms': r.long.length, 'fil bloqué': main.length, 'fil libre': other.length,
            'pire (ms)': r.worst, 'pire fil bloqué': Math.max(0, ...main.map((l) => l.ms)), 'menu (ms)': r.menuShownMs, 'images 3D au menu': r.framesAtMenu ?? '-',
            '1re image 3D (+ms)': r.firstImageAfterMenuMs, 'chargé (ms)': r.loadedMs, erreurs: r.errorList.length + r.pageErrors.length,
            détail: r.long.map((l) => `${l.at}:${l.ms}/${l.main}`).join(' '),
        });
    }
    console.table(rows.map(({ détail, ...x }) => x));
    for (const r of rows) console.log(r.lancement, '|', r.détail);
}

if (args[0] === '--tableau') {
    table(args[1]);
    process.exit(0);
}

// (verrou de la carte graphique pour toute la série : les mesures lancées une par processus en héritent)
await verrouGpu();

const copies = args.filter((a) => !a.startsWith('--')).map((a) => {
    const [name, ref] = a.split('=');
    if (ref === '.') return { name, dir: ROOT };
    const dir = out('copies', name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const archive = out('copies', `${name}.tar`);
    execFileSync('git', ['-C', ROOT, 'archive', '--format=tar', '-o', archive, ref]);
    // (Windows : tar du système ; celui de Git Bash, premier dans le PATH sous bash, prend « C: » pour un hôte distant)
    const tar = process.platform === 'win32' ? resolve(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar';
    execFileSync(tar, ['-xf', archive.replace(/\\/g, '/'), '-C', dir.replace(/\\/g, '/')], { shell: false });
    rmSync(archive);
    symlinkSync(resolve(ROOT, 'node_modules'), resolve(dir, 'node_modules'), 'junction');
    return { name, dir };
});
const runs = Number(option('runs') ?? 3);
const modes = (option('modes') ?? 'froid,chaud').split(',');
const node = (script, ...rest) => {
    try {
        return execFileSync(process.execPath, [resolve(ROOT, 'tools', script), ...rest], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim().split('\n').pop();
    } catch (error) {
        return `ÉCHEC ${error.message.split('\n')[0]}`;
    }
};
for (const mode of modes) {
    const profiles = {}, ports = {};
    if (mode === 'chaud') {
        for (const c of copies) {
            // (même port à chaque lancement : même origine, donc même localStorage, comme un joueur qui revient)
            ports[c.name] = await freePort();
            profiles[c.name] = out('profils', c.name);
            rmSync(profiles[c.name], { recursive: true, force: true });
            console.log('profil servi une fois :', c.name, node('mesure-menu.mjs', c.dir, `amorce-${c.name}`, '--seconds=20', `--profile=${profiles[c.name]}`, `--port=${ports[c.name]}`).slice(0, 120));
        }
    }
    for (let i = 1; i <= runs; i++) {
        for (const c of copies) {
            const tag = `S-${c.name}-${mode}-${i}`;
            const line = node('mesure-menu.mjs', c.dir, tag, ...(args.includes('--trace') ? ['--trace'] : []),
                ...(profiles[c.name] ? [`--profile=${profiles[c.name]}`, `--port=${ports[c.name]}`] : []));
            console.log(tag, line.slice(0, 400));
        }
    }
}
table();
if (!existsSync(resolve(OUT, 'results'))) process.exit(1);
